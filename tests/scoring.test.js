"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../js/scoring.js");

const game = (pts, extra = {}) => ({
  id: "g",
  season: "2026",
  date: "2026-12-28",
  players: pts.map((pt, i) => ({ name: "ABCD"[i], pt })),
  ...extra,
});
const ranks = (g) => S.rankGame(g).map((p) => p.rank);

test("順位はポイントの高い順で、入力の順に返す", () => {
  const g = game([-33, 45, -17, 5]);
  assert.deepEqual(ranks(g), [4, 1, 3, 2]);
  assert.deepEqual(
    S.rankGame(g).map((p) => p.pt10),
    [-330, 450, -170, 50],
  );
});

test("同ポイントは同順位", () => {
  assert.deepEqual(ranks(game([22.5, 22.5, -15, -30])), [1, 1, 3, 4]);
  assert.deepEqual(ranks(game([40, 5, -22.5, -22.5])), [1, 2, 3, 3]);
  assert.deepEqual(ranks(game([0, 0, 0, 0])), [1, 1, 1, 1]);
});

test("入力チェック", () => {
  const ok = game([45, 5, -17, -33]);
  const v = S.validateGame;
  const named = (name) => ({
    ...ok,
    players: ok.players.map((p, i) => (i ? p : { ...p, name })),
  });
  assert.equal(v(ok), null);
  assert.equal(v(game([22.5, 22.5, -15, -30])), null);
  assert.equal(v(game([40, -13.3, -13.3, -13.4])), null);
  assert.equal(v(game([46, 5, -17, -33])), "total");
  assert.equal(v(game([45.05, 4.95, -17, -33])), "total");
  assert.equal(v(game(["45", 5, -17, -33])), "total");
  assert.equal(v(game([null, 0, 0, 0])), "total");
  assert.equal(v(game([NaN, 0, 0, 0])), "total");
  assert.equal(v(game([100, 50, 50, 800])), "total"); // 以前の形式（持ち点）
  assert.equal(v({ ...ok, players: ok.players.slice(1) }), "players");
  assert.equal(v(named(" ")), "players");
  assert.equal(v(named("B ")), "players");
  assert.equal(v({ ...ok, date: "2026/12/28" }), "date");
  assert.equal(v({ ...ok, date: "2026-02-30" }), "date");
});

test("集計：今シーズンの正しい半荘だけを数える", () => {
  const list = S.aggregate(
    [
      game([-33, 45, -17, 5], { id: "g2", date: "2026-12-29" }),
      game([62, 6, -15, -53], { id: "g1" }),
      game([45, 5, -17, -33], { season: "2025" }),
      game([99, 5, -17, -33]),
    ],
    { season: "2026" },
  );
  const a = list.find((x) => x.name === "A");
  assert.deepEqual(a, { name: "A", total10: 290, count: 2 });
});

test("選べるシーズン：新しい順で、半荘のない今シーズンも入る", () => {
  const list = ["2026", "2025", "2026", ""].map((season) => ({ season }));
  assert.deepEqual(S.seasons(list, { season: "2027" }), [
    "2027",
    "2026",
    "2025",
  ]);
  assert.deepEqual(S.seasons([], { season: "2026" }), ["2026"]);
});

test("新しい順：日付、登録時刻、登録順の逆", () => {
  const g = (id, date, created_at) => ({ id, date, created_at });
  const list = [
    g("a", "2026-12-28", "2026-12-28 20:00:00"),
    g("b", "2026-12-29", "2026-12-29 20:00:00"),
    g("c", "2026-12-29", "2026-12-29 21:00:00"),
    g("d", "2026-12-29", "2026-12-29 21:00:00"),
  ];
  assert.deepEqual(
    S.newestFirst(list).map((x) => x.id),
    ["d", "c", "b", "a"],
  );
  assert.equal(list[0].id, "a"); // 元の配列は変えない
});

test("開催日ごとに分ける：どちらも新しい順", () => {
  const g = (id, date, created_at) => ({ id, date, created_at });
  const days = S.gamesByDate([
    g("a", "2026-12-28", "1"),
    g("b", "2026-12-29", "2"),
    g("c", "2026-12-28", "3"),
  ]);
  assert.deepEqual(
    days.map(([date, games]) => [date, games.map((x) => x.id)]),
    [
      ["2026-12-29", ["b"]],
      ["2026-12-28", ["c", "a"]],
    ],
  );
  assert.deepEqual(S.gamesByDate([]), []);
});

test("順位表：誤りのある半荘しかなければ空", () => {
  const config = { season: "2026" };
  const bad = game([99, 5, -17, -33]);
  assert.deepEqual(S.standings([bad], config), []);
  const list = S.standings([bad, game([-33, 45, -17, 5])], config);
  assert.deepEqual(
    list.map((x) => [x.rank, x.name, x.total10]),
    [
      [1, "B", 450],
      [2, "D", 50],
      [3, "C", -170],
      [4, "A", -330],
    ],
  );
});

test("5人以上でも全員が集計に入る", () => {
  const g = (names) => ({
    ...game([45, 5, -17, -33]),
    players: names.map((name, i) => ({ name, pt: [45, 5, -17, -33][i] })),
  });
  const list = S.aggregate([g([..."ABCD"]), g([..."EFGH"]), g([..."AEIJ"])]);
  assert.equal(list.length, 10);
});

test("順位表：差と同ポイント", () => {
  const s = S.rankTotals([
    { name: "b", total10: 880, count: 1 },
    { name: "c", total10: -126, count: 1 },
    { name: "a", total10: 1523, count: 1 },
    { name: "d", total10: 880, count: 1 },
  ]);
  const col = (k) => s.map((x) => x[k]);
  assert.deepEqual(col("name"), ["a", "b", "d", "c"]);
  assert.deepEqual(col("rank"), [1, 2, 2, 4]);
  assert.deepEqual(col("diff10"), [null, 643, 643, 1006]);
  assert.deepEqual(S.rankTotals([]), []);
});

test("BEST日", () => {
  const dates = [{ k: "x" }, { k: "y" }, { k: "z" }];
  const rows = [
    { a: { x: "o", y: "t", z: "x" } },
    { a: { x: "", y: "t", z: "x" } },
  ];
  assert.deepEqual(S.bestDates([], dates), [false, false, false]);
  assert.deepEqual(S.bestDates(rows, dates), [true, true, false]);
});

test("pt の表示", () => {
  assert.equal(S.formatPt(450), "+45");
  assert.equal(S.formatPt(225), "+22.5");
  assert.equal(S.formatPt(-134), "−13.4");
  assert.equal(S.formatPt(-330), "−33");
  assert.equal(S.formatPt(0), "0");
});
