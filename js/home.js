// ホーム：開催予定カードとランキング
(() => {
  "use strict";
  const { DATES, $, esc, dateLabel, dayLabel, isoLabel } = App;

  /* ----- 開催予定カード ----- */
  // rows が null なら回答を読めていない
  function scheduleCard(config, rows) {
    const best = rows ? Scoring.bestDates(rows, DATES) : [];
    const tiles = DATES.map(
      (x, i) =>
        `<span class="tile${best[i] ? " best" : ""}"><b>${dateLabel(x)}</b><small>${x.w}</small></span>`,
    );
    const bestText = DATES.filter((_, i) => best[i])
      .map(dayLabel)
      .join("・");
    const note = [
      rows && `回答 ${rows.length}人`,
      bestText && `いまの BEST：<b>${bestText}</b>`,
    ].filter(Boolean);
    return `<h2 class="plain">${esc(config.schedule_title || "日程調整")}</h2>
      <div class="tiles">${tiles.join("")}</div>
      <p class="note">${note.join("／")}</p>
      <a class="btn primary" href="schedule.html">出欠を入力する</a>`;
  }

  function renderEvent(config, rows) {
    let html = "";
    if (config.schedule_open) html = scheduleCard(config, rows);
    else if (config.next_date)
      html = `<p class="nextdate">次回 ${esc(isoLabel(config.next_date))}</p>`;
    $("event").innerHTML = html && `<p class="eyebrow">NEXT</p>${html}`;
    $("event").hidden = !html;
  }

  /* ----- ランキング ----- */
  function rankRow(s) {
    const diff = s.diff10 === null ? "—" : Scoring.formatAbs(s.diff10);
    const minus = s.total10 < 0 ? " minus" : "";
    return `<tr class="${s.rank === 1 ? "top" : ""}"><td class="num">${s.rank}</td><td class="name">${esc(s.name)}</td><td class="num pt${minus}">${Scoring.formatPt(s.total10)}</td><td class="num">${diff}</td><td class="num">${s.count}</td></tr>`;
  }

  function renderRanking(config, games) {
    const list = Scoring.standings(Scoring.aggregate(games, config));
    $("season").textContent = config.season_name || "ランキング";
    $("rank").innerHTML =
      list.map(rankRow).join("") ||
      `<tr class="empty"><td colspan="5">まだ対局の記録はありません。</td></tr>`;
  }

  App.start(async () => {
    // 並行して読む。回答が読めなくてもランキングは出す
    const answers = App.getAnswers().catch(() => null);
    const { config, games } = await App.getResults();
    renderRanking(config, games);
    renderEvent(config, await answers);
  });
})();
