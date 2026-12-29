// 全ページ共通の設定と小道具
(() => {
  "use strict";

  /* ===== 設定 ===== */
  // GASを「ウェブアプリ」としてデプロイしたときのURL（…/exec で終わるもの）を貼り付ける
  const GAS_URL =
    "https://script.google.com/macros/s/AKfycbyk3B7deFWWmgVrd376fouLXK0UYZ-kmS9nKJUuLRv3dG89_pVXSBWFDV_pgVN3foT1qw/exec";
  // Code.gs の PASSCODE（日程調整の合言葉）を設定した場合は true にする
  const NEED_PASSCODE = false;
  // 候補日（Code.gs の DATE_KEYS と同じ並び・同じキーにする）
  const DATES = [
    { k: "d1226", m: 12, d: 26, w: "土" },
    { k: "d1227", m: 12, d: 27, w: "日" },
    { k: "d1228", m: 12, d: 28, w: "月" },
    { k: "d1229", m: 12, d: 29, w: "火" },
    { k: "d1230", m: 12, d: 30, w: "水" },
    { k: "d1231", m: 12, d: 31, w: "木" },
  ];
  /* ================ */

  const REFRESH_MS = 30000;
  const MARKS = ["o", "t", "x"];

  const TEXT = {
    loadFailed: "読み込めませんでした。時間をおいて開き直してください。",
    notConfigured: "設定がまだです：common.js の GAS_URL を設定してください。",
    saveFailed: "保存できませんでした。もう一度押してください。",
    network: "通信に失敗しました。電波を確認してもう一度押してください。",
    deleted: "削除しました。",
    noKey: "合言葉を入力してください。",
  };
  // サーバー（Code.gs）が返す error コード → 表示文（画面ごとのものは各ファイルで足す）
  const ERR = {
    passcode: "合言葉が違います。",
    busy: "混み合っています。少し待ってからもう一度押してください。",
  };

  // 半荘の誤り（Scoring.validateGame と Code.gs が返すコード）→ 表示文
  const GAME_ERR = {
    players: "4人の名前を、重ならないように入力してください。",
    total: "ポイントの合計が0になっていません。",
    date: "開催日を入力してください。",
  };

  /* ----- 画面 ----- */
  const ESC_MAP = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  const setStatus = (t) => ($("status").textContent = t);
  const setMsg = (t) => ($("msg").textContent = t);
  const showConfirm = (on) => $("confirm").classList.toggle("on", on);

  /* ----- 日付 ----- */
  const dateLabel = (x) => `${x.m}/${x.d}`;
  const dayLabel = (x) => `${dateLabel(x)}（${x.w}）`;

  // "2026-12-28" → "12/28（月）"
  function isoLabel(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return String(iso);
    const day = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
    return dayLabel({ m: +m[2], d: +m[3], w: "日月火水木金土"[day] });
  }

  // 日付のプレート
  const dateTile = (x, cls = "") =>
    `<span class="${`tile ${cls}`.trim()}"><b>${dateLabel(x)}</b><small>${x.w}</small></span>`;

  /* ----- ランキングの表（ホームと成績で使う） ----- */
  const RANK_HEAD = `<thead><tr><th>順位</th><th class="name">名前</th><th>ポイント</th><th>差</th><th>試合</th></tr></thead>`;

  function rankRow(s) {
    const diff = s.diff10 === null ? "—" : Scoring.formatAbs(s.diff10);
    const minus = s.total10 < 0 ? " minus" : "";
    return `<tr class="${s.rank === 1 ? "top" : ""}"><td class="num">${s.rank}</td><td class="name">${esc(s.name)}</td><td class="num pt${minus}">${Scoring.formatPt(s.total10)}</td><td class="num">${diff}</td><td class="num">${s.count}</td></tr>`;
  }

  // Scoring.standings の結果を表にする
  function rankTable(standings, caption = "") {
    const rows =
      standings.map(rankRow).join("") ||
      `<tr class="empty"><td colspan="5">まだ対局の記録はありません。</td></tr>`;
    const title = caption && `<caption>${esc(caption)}</caption>`;
    return `<table class="rank">${title}${RANK_HEAD}<tbody>${rows}</tbody></table>`;
  }

  /* ----- 保存領域 ----- */
  const storage = {
    get(k) {
      try {
        return localStorage.getItem(k) || "";
      } catch {
        return "";
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, v);
      } catch {}
    },
  };

  /* ----- 通信 ----- */
  const configured =
    /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(GAS_URL);

  async function request(url, options) {
    const res = await fetch(url, options);
    if (!res.ok) throw new Error(`http ${res.status}`);
    return res.json();
  }

  async function get(query) {
    const d = await request(`${GAS_URL}?${query}t=${Date.now()}`);
    if (!d.ok) throw new Error(d.error);
    return d;
  }

  // 日程調整の回答
  const getAnswers = async () => normalizeRows((await get("")).rows);
  // 戦績（{ config, games }）
  const getResults = () => get("view=results&");

  // Content-Type を付けない（text/plain になる）ことで、GASが扱えないプリフライトを避ける
  const post = (payload) =>
    request(GAS_URL, { method: "POST", body: JSON.stringify(payload) });

  // 日程調整の回答を整える
  function normalizeRows(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((v) => v && v.id)
      .map((v) => {
        const src = v.a && typeof v.a === "object" ? v.a : {};
        const mark = (k) => (MARKS.includes(src[k]) ? src[k] : "");
        return {
          id: String(v.id),
          name: String(v.name || "（名前なし）"),
          cmt: String(v.cmt || ""),
          a: Object.fromEntries(DATES.map((x) => [x.k, mark(x.k)])),
        };
      });
  }

  // 最初の読み込みと、30秒ごと・タブに戻ったときの読み直し。
  // load が失敗したとき、最初の1回だけ failedText を出す
  function start(load, failedText = TEXT.loadFailed) {
    if (!configured) {
      setStatus(TEXT.notConfigured);
      return;
    }
    const run = async (quiet) => {
      try {
        await load();
        setStatus("");
      } catch {
        if (!quiet) setStatus(failedText);
      }
    };
    const refresh = () => {
      if (!document.hidden) run(true);
    };
    run(false);
    setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
  }

  window.App = {
    NEED_PASSCODE,
    DATES,
    MARKS,
    TEXT,
    ERR,
    GAME_ERR,
    $,
    esc,
    setMsg,
    showConfirm,
    dateLabel,
    dayLabel,
    isoLabel,
    dateTile,
    rankTable,
    storage,
    configured,
    getAnswers,
    getResults,
    post,
    normalizeRows,
    start,
  };
})();
