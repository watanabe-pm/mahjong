/**
 * MAJAN LEAGUE 日程調整・戦績 — Google Apps Script（スプレッドシートに紐づけて使う）
 *
 * 日程調整（answers シート）
 *   GET  : {ok, rows}
 *   POST : {action:"save", id?, name, a:{d1226:"o"|"t"|"x", ...}, cmt, key}
 *          {action:"delete", id, key}
 *
 * 戦績（games / config / log シート）
 *   GET  ?view=results : {ok, config, games}
 *   POST : {action:"game.save", id?, newId?, date, players:[{name, pt}×4], key}
 *          {action:"game.delete", id, key}
 *          {action:"game.rename", from, to, key} … 全シーズンの戦績と日程調整の名前を変える
 *     id    … 編集のときに付ける、半荘の id
 *     newId … 新規のときに付ける、ブラウザが作る id。送り直しても二重に登録されない
 *     pt    … 最終ポイント（ウマ・オカ・飛び賞込み、0.1単位、4人の合計は0）
 *
 * 候補日を変えるときは DATE_KEYS と、common.js の DATES を同じ並びで揃えてください。
 * 戦績の合言葉はコードに書かず、スクリプト プロパティ GAMES_PASSCODE に設定します。
 */

/* ===== 設定 ===== */
const DATE_KEYS = ['d1226', 'd1227', 'd1228', 'd1229', 'd1230', 'd1231'];
// 日程調整の書き込みに合言葉を必須にする場合はここに設定（空文字なら合言葉なし）
const PASSCODE = '';

/* ===== シート ===== */
const ANSWERS = {
  name: 'answers',
  headers: ['id', 'name'].concat(DATE_KEYS, ['comment', 'updatedAt'])
};
const GAMES = {
  name: 'games',
  headers: [
    'id', 'season', 'date',
    'p1_name', 'p1_pt', 'p2_name', 'p2_pt', 'p3_name', 'p3_pt', 'p4_name', 'p4_pt',
    'created_at', 'updated_at'
  ]
};
const CONFIG = { name: 'config', headers: ['key', 'value'] };
const LOG = { name: 'log', headers: ['at', 'action', 'id', 'before', 'after'] };

const CONFIG_DEFAULTS = {
  season: '2026',
  season_name: 'MAJAN LEAGUE SEASON 2026',
  schedule_open: 'TRUE',
  schedule_title: '年末麻雀大会',
  next_date: ''
};
const MARKS = ['o', 't', 'x'];
const SEATS = [1, 2, 3, 4];
const TIME_FORMAT = 'yyyy-MM-dd HH:mm:ss';

/* ===== 入口 ===== */

function doGet(e) {
  try {
    const view = e && e.parameter && e.parameter.view;
    return json_(view === 'results' ? results_() : answers_());
  } catch (err) {
    return json_(serverError_(err));
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return json_(fail_('busy'));
  }
  try {
    return json_(handle_(JSON.parse((e && e.postData && e.postData.contents) || '{}')));
  } catch (err) {
    return json_(serverError_(err));
  } finally {
    lock.releaseLock();
  }
}

function handle_(body) {
  const action = String(body.action);
  // 戦績は専用の合言葉で守る（日程調整の PASSCODE とは別）
  const error = /^game\./.test(action) ? checkGamesKey_(body.key) : checkAnswersKey_(body.key);
  if (error) return fail_(error);

  switch (action) {
    case 'save': return saveAnswer_(body);
    case 'delete': return deleteAnswer_(body);
    case 'game.save': return saveGame_(body);
    case 'game.delete': return deleteGame_(body);
    case 'game.rename': return renamePlayer_(body);
    default: return fail_('action');
  }
}

/** 初回に手動実行すると、足りないシートと見出し行を作ります（既存のデータは変えません） */
function setup() {
  [ANSWERS, GAMES, LOG].forEach(openSheet_);
  const config = openSheet_(CONFIG);
  if (config.getLastRow() > 1) return;
  const rows = Object.keys(CONFIG_DEFAULTS).map((k) => [k, CONFIG_DEFAULTS[k]]);
  config.getRange(2, 1, rows.length, 2).setNumberFormat('@').setValues(rows);
}

/* ===== 合言葉 ===== */

function checkAnswersKey_(key) {
  return PASSCODE && key !== PASSCODE ? 'passcode' : '';
}

function checkGamesKey_(key) {
  const passcode = PropertiesService.getScriptProperties().getProperty('GAMES_PASSCODE');
  const expected = String(passcode || '').trim();
  // 合言葉が未設定のときは、誰でも書ける状態にせず拒否する
  if (!expected) return 'nopasscode';
  return String(key == null ? '' : key).trim() === expected ? '' : 'passcode';
}

/* ===== 日程調整 ===== */

function answers_() {
  return { ok: true, rows: readAnswers_(openSheet_(ANSWERS)) };
}

function saveAnswer_(body) {
  const name = clean_(body.name, 20);
  const cmt = clean_(body.cmt, 120);
  const a = body.a || {};
  if (!name) return fail_('name');
  if (DATE_KEYS.some((k) => MARKS.indexOf(a[k]) < 0)) return fail_('marks');

  const sh = openSheet_(ANSWERS);
  let id = body.id ? String(body.id) : '';
  const rowNo = findRow_(sh, id);
  if (id && rowNo < 0) return fail_('notfound');
  if (!id) {
    if (readAnswers_(sh).some((r) => r.name === name)) return fail_('duplicate');
    id = Utilities.getUuid();
  }
  const row = [id, safe_(name)].concat(DATE_KEYS.map((k) => a[k]), [safe_(cmt), Date.now()]);
  if (rowNo < 0) sh.appendRow(row);
  else sh.getRange(rowNo, 1, 1, row.length).setValues([row]);
  return { ok: true, id: id, rows: readAnswers_(sh) };
}

function deleteAnswer_(body) {
  const sh = openSheet_(ANSWERS);
  const rowNo = findRow_(sh, String(body.id || ''));
  if (rowNo > 0) sh.deleteRow(rowNo);
  return { ok: true, rows: readAnswers_(sh) };
}

function readAnswers_(sh) {
  return readRows_(sh, ANSWERS).map((r) => {
    const a = {};
    DATE_KEYS.forEach((k) => {
      const mark = String(r[k]);
      a[k] = MARKS.indexOf(mark) >= 0 ? mark : '';
    });
    return {
      id: String(r.id),
      name: String(r.name),
      a: a,
      cmt: String(r.comment || ''),
      updatedAt: Number(r.updatedAt) || 0
    };
  }).sort((x, y) => x.updatedAt - y.updatedAt);
}

/* ===== 戦績 ===== */

function results_() {
  return { ok: true, config: readConfig_(), games: readGames_() };
}

function saveGame_(body) {
  const players = cleanPlayers_(body.players);
  const error = checkGame_(players, body.date);
  if (error) return fail_(error);
  // 新規登録は newId の行を作る。通信エラー後の送り直しなら、同じ行を上書きする
  const id = String(body.id || body.newId || '');
  if (!body.id && !/^[A-Za-z0-9_-]{8,64}$/.test(id)) return fail_('id');

  const sh = openSheet_(GAMES);
  const rowNo = findRow_(sh, id);
  if (body.id && rowNo < 0) return fail_('notfound');

  const before = rowNo > 0 ? readRow_(sh, GAMES, rowNo) : null;
  const now = format_(new Date(), TIME_FORMAT);
  const game = {
    id: id,
    season: before ? text_(before.season) : readConfig_().season,
    date: body.date,
    created_at: before ? text_(before.created_at) : now,
    updated_at: now
  };
  SEATS.forEach((n, i) => {
    game['p' + n + '_name'] = safe_(players[i].name);
    game['p' + n + '_pt'] = players[i].pt;
  });
  log_(before ? 'update' : 'create', id, before, game);
  writeGame_(sh, rowNo, game);
  return Object.assign(results_(), { id: id });
}

function deleteGame_(body) {
  const sh = openSheet_(GAMES);
  const id = String(body.id || '');
  const rowNo = findRow_(sh, id);
  if (rowNo > 0) {
    log_('delete', id, readRow_(sh, GAMES, rowNo), null);
    sh.deleteRow(rowNo);
  }
  return results_();
}

// 名前を変える。すでにいる名前には変えられない（2人の成績が混ざると元に戻せないため）
function renamePlayer_(body) {
  const from = clean_(body.from, 20);
  const to = clean_(body.to, 20);
  if (!from || !to) return fail_('name');

  const columns = [[GAMES, SEATS.map((n) => 'p' + n + '_name')], [ANSWERS, ['name']]];
  const cells = [];
  columns.forEach(([def, headers]) => {
    const sh = openSheet_(def);
    readAllRows_(sh, def).forEach((row, i) => headers.forEach((h) => {
      cells.push({ sh: sh, row: i + 2, col: def.headers.indexOf(h) + 1, name: text_(row[h]) });
    }));
  });
  if (cells.some((c) => c.name === to)) return fail_('duplicate');
  const targets = cells.filter((c) => c.name === from);
  if (!targets.length) return fail_('noname');

  log_('rename', '', { name: from }, { name: to });
  targets.forEach((c) => c.sh.getRange(c.row, c.col, 1, 1).setValues([[safe_(to)]]));
  return results_();
}

// rowNo が負なら末尾に足す
function writeGame_(sh, rowNo, game) {
  let target = rowNo;
  if (target < 0) {
    target = sh.getLastRow() + 1;
    if (target > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 1);
  }
  // ポイント以外は文字列のまま保存する（日付や数字に勝手に変換されないように）
  const formats = GAMES.headers.map((h) => (/_pt$/.test(h) ? '0.0' : '@'));
  const values = GAMES.headers.map((h) => game[h]);
  sh.getRange(target, 1, 1, values.length).setNumberFormats([formats]).setValues([values]);
}

function cleanPlayers_(list) {
  return (Array.isArray(list) ? list : []).map((p) => ({
    name: clean_(p && p.name, 20),
    pt: p ? p.pt : null
  }));
}

// 画面側の scoring.js の validateGame と同じチェック。問題があれば error コード
function checkGame_(players, date) {
  const names = players.map((p) => p.name);
  if (players.length !== SEATS.length || names.some((n, i) => !n || names.indexOf(n) !== i)) return 'players';

  // 0.1 単位の整数にして検算する
  const isPoint = (v) => Number.isFinite(v) && Math.abs(v * 10 - Math.round(v * 10)) < 1e-6;
  const sum10 = players.reduce((s, p) => s + Math.round(p.pt * 10), 0);
  if (!players.every((p) => isPoint(p.pt)) || sum10 !== 0) return 'total';

  return isDate_(date) ? '' : 'date';
}

function readGames_() {
  const sh = findSheet_(GAMES);
  if (!sh) return [];
  return readRows_(sh, GAMES).map((r) => ({
    id: String(r.id),
    season: text_(r.season),
    date: dateText_(r.date),
    players: SEATS.map((n) => ({
      name: text_(r['p' + n + '_name']),
      pt: number_(r['p' + n + '_pt'])
    })),
    created_at: text_(r.created_at),
    updated_at: text_(r.updated_at)
  }));
}

function readConfig_() {
  const config = Object.assign({}, CONFIG_DEFAULTS);
  const sh = findSheet_(CONFIG);
  if (sh) {
    readRows_(sh, CONFIG).forEach((r) => {
      config[String(r.key).trim()] = text_(r.value);
    });
  }
  config.season = config.season || CONFIG_DEFAULTS.season;
  config.next_date = dateText_(config.next_date);
  config.schedule_open = config.schedule_open.toUpperCase() === 'TRUE';
  return config;
}

// 変更の記録。書き換えの前に残すので、消えても log シートから復元できる
function log_(action, id, before, after) {
  const dump = (o) => (o ? JSON.stringify(o) : '');
  openSheet_(LOG).appendRow([format_(new Date(), TIME_FORMAT), action, id, dump(before), dump(after)]);
}

/* ===== シートの読み書き ===== */

// シートがなければ null。games は見出しが違えば止める（列がずれたまま読み書きしないように）
function findSheet_(def) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(def.name);
  if (sh && def === GAMES && sh.getLastRow() > 0) {
    const headers = sh.getRange(1, 1, 1, def.headers.length).getValues()[0];
    if (headers.join() !== def.headers.join()) {
      throw new Error('games シートの見出しが違います。シートを削除して setup を実行してください');
    }
  }
  return sh;
}

// シートがなければ見出し行を付けて作る
function openSheet_(def) {
  const sh = findSheet_(def) || SpreadsheetApp.getActiveSpreadsheet().insertSheet(def.name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(def.headers);
    sh.setFrozenRows(1);
  }
  return sh;
}

// 見出しをキーにした行の一覧（先頭の列が空の行は除く）
function readRows_(sh, def) {
  return readAllRows_(sh, def).filter((r) => r[def.headers[0]]);
}

// 空の行も含めた一覧（i 番目がシートの i + 2 行目）
function readAllRows_(sh, def) {
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, def.headers.length).getValues()
    .map((row) => toObject_(def, row));
}

function readRow_(sh, def, rowNo) {
  return toObject_(def, sh.getRange(rowNo, 1, 1, def.headers.length).getValues()[0]);
}

function toObject_(def, row) {
  const o = {};
  def.headers.forEach((h, i) => { o[h] = row[i]; });
  return o;
}

// id の行番号。なければ -1
function findRow_(sh, id) {
  const n = sh.getLastRow();
  if (!id || n < 2) return -1;
  const i = sh.getRange(2, 1, n - 1, 1).getValues().findIndex((r) => String(r[0]) === id);
  return i < 0 ? -1 : i + 2;
}

/* ===== 値の変換 ===== */

function clean_(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// = + - @ で始まる文字列が数式として解釈されないようにする
function safe_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function format_(date, pattern) {
  return Utilities.formatDate(date, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), pattern);
}

// セルの値を文字列にする（safe_ が付けた ' は外す）
function text_(v) {
  if (v == null) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return format_(v, TIME_FORMAT);
  return String(v).replace(/^'(?=[=+\-@])/, '').trim();
}

// 手入力で日付型や 2026/1/5 になっていても YYYY-MM-DD に揃える
function dateText_(v) {
  const s = text_(v);
  const m = /^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})( \d\d:\d\d:\d\d)?$/.exec(s);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : s;
}

function number_(v) {
  return v === '' || isNaN(Number(v)) ? null : Number(v);
}

function isDate_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/* ===== 応答 ===== */

function fail_(error) {
  return { ok: false, error: error };
}

function serverError_(err) {
  return { ok: false, error: 'server', message: String(err) };
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
