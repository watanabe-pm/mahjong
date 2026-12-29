"use strict";
// Code.gs を、スプレッドシートを真似た簡易モックの上で動かすテスト
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = fs.readFileSync(path.join(__dirname, "../gas/Code.gs"), "utf8");

function makeSheet() {
  const rows = [];
  const formats = [];
  let maxRows = 3;
  // 書式が文字列(@)でないセルは、日付らしい文字列を日付型に変える
  const put = (r, c, v, f) => {
    rows[r] ??= [];
    if (typeof v === "string") {
      if (v.startsWith("'")) v = v.slice(1);
      else if (f !== "@" && /^\d{4}-\d{2}-\d{2}$/.test(v))
        v = new Date(`${v}T00:00:00Z`);
    }
    rows[r][c] = v;
  };
  return {
    rows,
    getLastRow: () => rows.length,
    getMaxRows: () => maxRows,
    insertRowsAfter: (_, n) => (maxRows += n),
    setFrozenRows() {},
    appendRow(v) {
      const r = rows.length;
      maxRows = Math.max(maxRows, r + 1);
      v.forEach((x, c) => put(r, c, x));
    },
    deleteRow(n) {
      rows.splice(n - 1, 1);
      formats.splice(n - 1, 1);
    },
    getRange(r, c, h, w) {
      if (r + h - 1 > maxRows && h === 1) throw new Error("範囲外");
      maxRows = Math.max(maxRows, r + h - 1);
      const each = (fn) => {
        for (let i = 0; i < h; i++)
          for (let j = 0; j < w; j++) fn(i, j, r - 1 + i, c - 1 + j);
      };
      const setF = (a, b, f) => ((formats[a] ??= [])[b] = f);
      const range = {
        getValues: () =>
          Array.from({ length: h }, (_, i) =>
            Array.from({ length: w }, (_, j) => rows[r - 1 + i]?.[c - 1 + j] ?? ""),
          ),
        setValues(v) {
          each((i, j, a, b) => put(a, b, v[i][j], formats[a]?.[b]));
          return range;
        },
        setNumberFormats(f) {
          each((i, j, a, b) => setF(a, b, f[i][j]));
          return range;
        },
        setNumberFormat(f) {
          each((i, j, a, b) => setF(a, b, f));
          return range;
        },
      };
      return range;
    },
  };
}

function boot({ passcode = "pon" } = {}) {
  const sheets = {};
  let n = 0;
  const ctx = vm.createContext({
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (k) => sheets[k] || null,
        insertSheet: (k) => (sheets[k] = makeSheet()),
        getSpreadsheetTimeZone: () => "UTC",
      }),
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} }),
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => passcode }),
    },
    Utilities: {
      getUuid: () => `uuid-${++n}`,
      formatDate: (d, _, f) =>
        d.toISOString().replace("T", " ").slice(0, f.length),
    },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (text) => ({ setMimeType: () => JSON.parse(text) }),
    },
  });
  vm.runInContext(SRC, ctx);
  return {
    sheets,
    setup: () => ctx.setup(),
    get: (parameter) => ctx.doGet(parameter && { parameter }),
    post: (body) => ctx.doPost({ postData: { contents: JSON.stringify(body) } }),
  };
}

let seq = 0;
const save = (extra = {}) => ({
  newId: `g_test_${++seq}`.padEnd(12, "0"),
  action: "game.save",
  key: "pon",
  date: "2026-12-28",
  players: [
    { name: "たろう", pt: 62 },
    { name: "はなこ", pt: 6 },
    { name: "じろう", pt: -15 },
    { name: "さぶろう", pt: -53 },
  ],
  ...extra,
});
const named = (name) =>
  save().players.map((p, i) => (i ? p : { ...p, name }));

test("日程調整は今までどおり（合言葉なし）", () => {
  const g = boot();
  assert.deepEqual(g.get(), { ok: true, rows: [] });
  const a = Object.fromEntries(
    [26, 27, 28, 29, 30, 31].map((d) => [`d12${d}`, "o"]),
  );
  const r = g.post({ action: "save", name: "たろう", a, cmt: "" });
  assert.equal(r.ok, true);
  assert.equal(g.get().rows.length, 1);
  assert.equal(g.post({ action: "save", name: "たろう", a }).error, "duplicate");
  assert.equal(g.post({ action: "delete", id: r.id }).rows.length, 0);
  assert.equal(g.post({ action: "x" }).error, "action");
});

test("setup 前でも戦績を読める。setup は2回実行してもよい", () => {
  const g = boot();
  const r = g.get({ view: "results" });
  assert.deepEqual(r.games, []);
  assert.equal(r.config.season, "2026");
  g.setup();
  const size = g.sheets.config.rows.length;
  g.setup();
  assert.equal(g.sheets.config.rows.length, size);
  assert.equal(g.get({ view: "results" }).config.schedule_open, true);
});

test("保存・編集・削除と log", () => {
  const g = boot();
  g.setup();
  const r = g.post(save());
  assert.equal(r.ok, true);
  assert.equal(r.games[0].date, "2026-12-28");
  assert.equal(r.games[0].season, "2026");
  assert.equal(r.games[0].players[3].pt, -53);
  const e = g.post(save({ id: r.id, date: "2026-12-29" }));
  assert.equal(e.games.length, 1);
  assert.equal(e.games[0].date, "2026-12-29");
  assert.equal(e.games[0].created_at, r.games[0].created_at);
  assert.equal(
    g.post({ action: "game.delete", key: "pon", id: r.id }).games.length,
    0,
  );
  assert.deepEqual(
    g.sheets.log.rows.slice(1).map((x) => x[1]),
    ["create", "update", "delete"],
  );
  assert.match(g.sheets.log.rows[3][3], /たろう/);
  assert.equal(g.post(save({ id: r.id })).error, "notfound");
});

test("名前の変更：全シーズンの戦績だけを変え、日程調整には触らない", () => {
  const g = boot();
  g.setup();
  const a = Object.fromEntries(
    [26, 27, 28, 29, 30, 31].map((d) => [`d12${d}`, "o"]),
  );
  g.post({ action: "save", name: "たろう", a, cmt: "" });
  g.post(save());
  g.post(save());
  g.sheets.games.rows[1][1] = "2025";
  g.sheets.games.rows.splice(2, 0, []); // 途中に空行があっても行がずれない
  const rename = (from, to, key = "pon") =>
    g.post({ action: "game.rename", from, to, key });

  assert.equal(rename("たろう", "太郎", "x").error, "passcode");
  assert.equal(rename("たろう", " ").error, "name");
  assert.equal(rename("たろう", "はなこ").error, "duplicate");
  assert.equal(rename("だれか", "太郎").error, "noname");

  const before = g.get({ view: "results" }).games;
  const r = rename("たろう", "太郎");
  assert.deepEqual(
    r.games,
    before.map((x) => ({
      ...x,
      players: x.players.map((p, i) => (i ? p : { ...p, name: "太郎" })),
    })),
  );
  assert.equal(r.games.length, 2);
  assert.equal(g.get().rows[0].name, "たろう");
  assert.equal(g.sheets.log.rows.at(-1)[1], "rename");
  assert.equal(rename("太郎", "=1").games[0].players[0].name, "=1");
});

test("同じ newId の送り直しは二重登録にならない", () => {
  const g = boot();
  g.post(save({ newId: "g_abcdefgh" }));
  const r = g.post(save({ newId: "g_abcdefgh", date: "2026-12-30" }));
  assert.equal(r.games.length, 1);
  assert.equal(r.games[0].date, "2026-12-30");
  assert.equal(g.post(save({ newId: "=1+1" })).error, "id");
  assert.equal(g.post(save({ newId: undefined })).error, "id");
});

test("シートの行数を超えても追加できる", () => {
  const g = boot();
  for (let i = 0; i < 6; i++) assert.equal(g.post(save()).ok, true);
  assert.equal(g.get({ view: "results" }).games.length, 6);
});

test("合言葉", () => {
  assert.equal(boot().post(save({ key: "x" })).error, "passcode");
  assert.equal(boot().post(save({ key: undefined })).error, "passcode");
  assert.equal(
    boot().post({ action: "game.delete", id: "a" }).error,
    "passcode",
  );
  assert.equal(boot({ passcode: null }).post(save()).error, "nopasscode");
  assert.equal(boot().post(save({ action: "game.x" })).error, "action");
});

test("入力チェック", () => {
  const err = (x) => boot().post(save(x)).error;
  assert.equal(err({ players: [] }), "players");
  assert.equal(err({ players: named(" ") }), "players");
  assert.equal(err({ players: named("はなこ ") }), "players");
  const p = save().players;
  assert.equal(err({ players: [{ ...p[0], pt: 63 }, ...p.slice(1)] }), "total");
  assert.equal(err({ players: [{ ...p[0], pt: "62" }, ...p.slice(1)] }), "total");
  assert.equal(err({ date: "2026-02-30" }), "date");
});

test("0.1 単位のポイントを保存できる", () => {
  const p = save().players;
  const r = boot().post(
    save({ players: [40, -13.3, -13.3, -13.4].map((pt, i) => ({ ...p[i], pt })) }),
  );
  assert.equal(r.games[0].players[3].pt, -13.4);
});

test("games の見出しが違うときは読み書きを止め、作り直せば戻る", () => {
  const g = boot();
  g.setup();
  g.sheets.games.rows[0] = ["id", "season", "date", "p1_name", "p1_score"];
  assert.equal(g.get({ view: "results" }).error, "server");
  assert.equal(g.post(save()).error, "server");
  assert.throws(() => g.setup(), /見出し/);
  assert.equal(g.sheets.games.rows.length, 1);
  assert.equal(g.get().ok, true); // 日程調整には影響しない
  delete g.sheets.games;
  g.setup();
  assert.equal(g.post(save()).ok, true);
});

test("answers 以外を消して setup しても、回答は残る", () => {
  const g = boot();
  g.setup();
  const a = Object.fromEntries(
    [26, 27, 28, 29, 30, 31].map((d) => [`d12${d}`, "t"]),
  );
  const { id } = g.post({ action: "save", name: "たろう", a, cmt: "=1" });
  g.post(save());
  const before = JSON.stringify(g.sheets.answers.rows);
  for (const k of ["games", "config", "log"]) delete g.sheets[k];
  g.setup();
  assert.equal(JSON.stringify(g.sheets.answers.rows), before);
  assert.deepEqual(g.get({ view: "results" }).games, []);
  const r = g.post({ action: "save", id, name: "じろう", a, cmt: "" });
  assert.deepEqual(
    r.rows.map((x) => [x.name, x.a.d1226]),
    [["じろう", "t"]],
  );
  assert.equal(
    g.post({ action: "save", id: "none", name: "x", a }).error,
    "notfound",
  );
  assert.equal(g.post({ action: "save", name: " ", a }).error, "name");
  assert.equal(g.post({ action: "save", name: "x", a: {} }).error, "marks");
});

test("config の手直し（日付型・真偽値・空欄）", () => {
  const g = boot();
  g.setup();
  const set = (k, v) =>
    (g.sheets.config.rows.find((r) => r[0] === k)[1] = v);
  set("next_date", new Date("2026-12-28T00:00:00Z"));
  set("schedule_open", false);
  set("season", "");
  const { config } = g.get({ view: "results" });
  assert.equal(config.next_date, "2026-12-28");
  assert.equal(config.schedule_open, false);
  assert.equal(config.season, "2026");
});

test("数式のような名前もそのままの文字で戻る", () => {
  const r = boot().post(save({ players: named("=1+1") }));
  assert.equal(r.games[0].players[0].name, "=1+1");
});

test("シートの手直し（日付型・空のポイント）でも読める", () => {
  const g = boot();
  g.post(save());
  const row = g.sheets.games.rows[1];
  row[2] = new Date("2026-12-30T00:00:00Z");
  row[4] = "";
  const game = g.get({ view: "results" }).games[0];
  assert.equal(game.date, "2026-12-30");
  assert.equal(game.players[0].pt, null);
  row[2] = "2027/1/5";
  assert.equal(g.get({ view: "results" }).games[0].date, "2027-01-05");
});
