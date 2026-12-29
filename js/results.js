// 成績ページ：タブと通信。画面の中身は results-history.js と results-record.js にある
(() => {
  "use strict";
  const { $ } = App;

  const TABS = ["history", "record"];

  let busy = false; // 送信中か
  let seq = 0; // 送信のたびに増やし、古い読み込み結果を捨てる

  function showTab(name) {
    for (const t of TABS) {
      $(`tab-${t}`).setAttribute("aria-selected", String(t === name));
      $(`panel-${t}`).hidden = t !== name;
    }
  }

  /* ----- 通信 ----- */
  function accept(d) {
    const data = {
      config: d.config || {},
      games: Array.isArray(d.games) ? d.games : [],
    };
    ResultsHistory.update(data);
    ResultsRecord.update(data);
  }

  async function load() {
    if (busy) return;
    const started = seq;
    const d = await App.getResults();
    if (started === seq) accept(d);
  }

  // 成功したら ""、失敗したら error コード（通信エラーは "network"）
  async function post(payload) {
    busy = true;
    seq += 1;
    try {
      const d = await App.post(payload);
      if (!d.ok) return d.error || "unknown";
      accept(d);
      return "";
    } catch {
      return "network";
    } finally {
      busy = false;
    }
  }

  function startEdit(game) {
    if (!ResultsRecord.edit(game)) return;
    showTab("record");
    $("form").scrollIntoView({ block: "center" });
  }

  /* ----- 初期化 ----- */
  for (const t of TABS)
    $(`tab-${t}`).addEventListener("click", () => showTab(t));
  ResultsHistory.init({ onSelect: startEdit });
  ResultsRecord.init({ post, onCreated: ResultsHistory.showCurrentSeason });
  showTab(location.hash === "#record" ? "record" : "history");
  App.start(load);
})();
