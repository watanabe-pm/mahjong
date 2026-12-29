// 成績：シーズンの切り替え・順位表・対局履歴
(() => {
  "use strict";
  const { $, esc, isoLabel, GAME_ERR } = App;

  const state = {
    config: {},
    games: [],
    season: "", // 選んで見ているシーズン（空なら今シーズン）
    open: new Set(), // 開いている開催日（自動更新で閉じないように覚える）
  };

  /* ----- シーズン ----- */
  function render() {
    const seasons = Scoring.seasons(state.games, state.config);
    if (!seasons.includes(state.season)) state.season = "";
    const season = state.season || Scoring.currentSeason(state.config);
    const select = $("season");
    // 選んでいる途中で閉じないように、選択肢が変わったときだけ作り直す
    if ([...select.options].map((o) => o.value).join() !== seasons.join())
      select.innerHTML = seasons
        .map((s) => `<option value="${esc(s)}">SEASON ${esc(s)}</option>`)
        .join("");
    select.value = season;
    select.disabled = false;
    $("rank").innerHTML = App.rankRows(state.games, { season });
    renderHistory(season);
  }

  function showSeason(season) {
    const current = Scoring.currentSeason(state.config);
    state.season = season === current ? "" : season;
    state.open.clear();
    render();
  }

  /* ----- 対局履歴 ----- */
  function renderPlayer({ rank, name, pt10 }) {
    const pt = pt10 === null ? "–" : Scoring.formatPt(pt10);
    const minus = pt10 < 0 ? " minus" : "";
    return `<li><span class="grank">${rank}</span><span class="gname">${esc(name)}</span><span class="gpt${minus}">${pt}</span></li>`;
  }

  function renderGame(g) {
    const error = Scoring.validateGame(g);
    const players = error
      ? g.players.map(({ name, pt }) => ({
          rank: "–",
          name,
          pt10: pt === null ? null : Scoring.to10(pt),
        }))
      : Scoring.rankGame(g).sort((a, b) => a.rank - b.rank);
    const warn = error
      ? `<p class="gwarn">データに誤りがあるため集計していません（${esc(GAME_ERR[error])}）</p>`
      : "";
    return `<div class="game" role="button" tabindex="0" data-id="${esc(g.id)}" aria-label="この半荘を編集する">${warn}<ol>${players.map(renderPlayer).join("")}</ol></div>`;
  }

  // その日の順位表。正しい半荘が1つもなければ出さない
  function renderDayTotal(games) {
    const valid = games.filter((g) => !Scoring.validateGame(g));
    if (!valid.length) return "";
    const rows = App.rankRows(valid, { season: valid[0].season });
    return `<div class="table-card daytotal"><table class="rank"><caption>DAILY RANKING</caption><thead><tr><th>順位</th><th class="name">名前</th><th>ポイント</th><th>差</th><th>試合</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function renderDay([date, games]) {
    const bad = games.some(Scoring.validateGame)
      ? `<span class="bad">データに誤りあり</span>`
      : "";
    const open = state.open.has(date) ? " open" : "";
    return `<details class="day" data-date="${esc(date)}"${open}><summary><b>${esc(isoLabel(date))}</b><small>${games.length}半荘</small>${bad}</summary>${renderDayTotal(games)}<div class="games">${games.map(renderGame).join("")}</div></details>`;
  }

  function renderHistory(season) {
    const days = new Map();
    for (const g of Scoring.newestFirst(
      Scoring.seasonGames(state.games, { season }),
    )) {
      if (!days.has(g.date)) days.set(g.date, []);
      days.get(g.date).push(g);
    }
    $("history").innerHTML =
      [...days].map(renderDay).join("") ||
      `<p class="none">まだ対局の記録はありません。</p>`;
  }

  function update({ config, games }) {
    state.config = config;
    state.games = games;
    render();
  }

  // 過去のシーズンを見ていたら、今シーズンに戻す
  function showCurrentSeason() {
    if (state.season) showSeason("");
  }

  // onSelect には、選ばれた半荘を渡す
  function init({ onSelect }) {
    $("season").addEventListener("change", ({ target }) =>
      showSeason(target.value),
    );

    const selectFromEvent = (e) => {
      const el = e.target.closest(".game");
      if (!el) return;
      e.preventDefault();
      const game = state.games.find((g) => g.id === el.dataset.id);
      if (game) onSelect(game);
    };
    $("history").addEventListener("click", selectFromEvent);
    $("history").addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") selectFromEvent(e);
    });
    // toggle は親に伝わらないので、キャプチャで受ける
    $("history").addEventListener(
      "toggle",
      ({ target }) => {
        // 描き直しで消えた要素の toggle は無視する
        if (!target.isConnected) return;
        if (target.open) state.open.add(target.dataset.date);
        else state.open.delete(target.dataset.date);
      },
      true,
    );
  }

  window.ResultsHistory = { init, update, showCurrentSeason };
})();
