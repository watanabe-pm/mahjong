// 順位・集計・BEST日判定だけを行う純粋関数（DOM・通信には触らない）
// 入力されるのは最終ポイント（ウマ・オカ・飛び賞込み）。
// 計算は0.1pt単位の整数（名前の末尾が 10 のもの）で行う
((root) => {
  "use strict";

  const SEATS = 4;
  const MARK_POINT = { o: 2, t: 1, x: 0 };
  const DEFAULT_SEASON = "2026";

  const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  /* ----- ポイント ----- */
  const to10 = (pt) => Math.round(pt * 10);
  const sum10 = (pts) => pts.reduce((s, v) => s + to10(v), 0);

  // 0.1pt 単位までの数か
  const isPoint = (v) =>
    Number.isFinite(v) && Math.abs(v * 10 - to10(v)) < 1e-6;

  // 小数は必要なときだけ：450 → "45"、225 → "22.5"
  const formatAbs = (v10) =>
    (Math.abs(v10) / 10).toFixed(v10 % 10 === 0 ? 0 : 1);

  // 450 → "+45"、-225 → "−22.5"
  const formatPt = (v10) =>
    (v10 > 0 ? "+" : v10 < 0 ? "−" : "") + formatAbs(v10);

  /* ----- 半荘 ----- */
  function isDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ""));
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }

  // 問題があれば error コード（GAS と同じ）、なければ null
  function validateGame({ players, date }) {
    if (!Array.isArray(players) || players.length !== SEATS) return "players";
    const names = players.map((p) => String(p.name ?? "").trim());
    if (names.some((n) => !n) || new Set(names).size !== SEATS)
      return "players";
    const pts = players.map((p) => p.pt);
    if (!pts.every(isPoint) || sum10(pts) !== 0) return "total";
    return isDate(date) ? null : "date";
  }

  // 4人分の { name, rank, pt10 }（入力の順）。順位はポイントの高い順で、同ポイントは同順位
  function rankGame({ players }) {
    const list = players.map((p) => ({
      name: String(p.name).trim(),
      pt10: to10(p.pt),
    }));
    return list.map((p) => ({
      ...p,
      rank: 1 + list.filter((o) => o.pt10 > p.pt10).length,
    }));
  }

  const currentSeason = (config) =>
    String((config && config.season) || DEFAULT_SEASON);

  // 今シーズンの半荘
  function seasonGames(games, config) {
    const season = currentSeason(config);
    return games.filter((g) => String(g.season) === season);
  }

  // 選べるシーズン（新しい順）。今シーズンは、まだ半荘がなくても入れる
  function seasons(games, config) {
    const all = games.map((g) => String(g.season ?? "")).filter(Boolean);
    return [...new Set([currentSeason(config), ...all])].sort((a, b) =>
      compare(b, a),
    );
  }

  // 新しい順。同じ時刻なら、あとから登録したほうが先
  const newestFirst = (games) =>
    [...games]
      .reverse()
      .sort(
        (a, b) =>
          compare(b.date, a.date) || compare(b.created_at, a.created_at),
      );

  // 開催日ごとに分けた [date, games] の配列（どちらも新しい順）
  function gamesByDate(games) {
    const days = new Map();
    for (const g of newestFirst(games)) {
      if (!days.has(g.date)) days.set(g.date, []);
      days.get(g.date).push(g);
    }
    return [...days];
  }

  /* ----- ランキング ----- */
  // 今シーズンの名前ごとの { name, total10, count }。シートの手直しで不正になった半荘は
  // 数えない（画面側では validateGame で見つけて知らせる）
  function aggregate(games, config) {
    const map = new Map();
    for (const g of seasonGames(games, config)) {
      if (validateGame(g)) continue;
      for (const { name, pt10 } of rankGame(g)) {
        if (!map.has(name)) map.set(name, { name, total10: 0, count: 0 });
        const s = map.get(name);
        s.total10 += pt10;
        s.count += 1;
      }
    }
    return [...map.values()];
  }

  // ポイントの高い順に並べ、rank と diff10（1つ上の順位との差。1位は null）を付ける
  function rankTotals(totals) {
    const sorted = [...totals].sort(
      (a, b) => b.total10 - a.total10 || compare(a.name, b.name),
    );
    return sorted.map((s) => {
      const above = sorted.filter((o) => o.total10 > s.total10);
      const prev = above[above.length - 1];
      return {
        ...s,
        rank: above.length + 1,
        diff10: prev ? prev.total10 - s.total10 : null,
      };
    });
  }

  // config.season のシーズンの順位表
  const standings = (games, config) => rankTotals(aggregate(games, config));

  /* ----- 日程調整 ----- */
  // いちばん点が高い日（○=2点・△=1点）を true にした配列
  function bestDates(rows, dates) {
    const scores = dates.map((x) =>
      rows.reduce((s, r) => s + (MARK_POINT[r.a[x.k]] ?? 0), 0),
    );
    const max = Math.max(0, ...scores);
    return scores.map((s) => max > 0 && s === max);
  }

  const api = {
    to10,
    sum10,
    formatAbs,
    formatPt,
    validateGame,
    rankGame,
    currentSeason,
    seasonGames,
    seasons,
    newestFirst,
    gamesByDate,
    aggregate,
    rankTotals,
    standings,
    bestDates,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Scoring = api;
})(globalThis);
