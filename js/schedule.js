// 日程調整：回答の一覧と入力
(() => {
  "use strict";

  // 設定（GAS_URL・NEED_PASSCODE・DATES）は common.js にある
  const {
    NEED_PASSCODE,
    DATES,
    MARKS,
    $,
    esc,
    setMsg,
    showConfirm,
    dateLabel,
    dayLabel,
    isoLabel,
    configured,
    storage,
  } = App;

  const SYM = { o: "○", t: "△", x: "×" };
  const PLAYERS_PER_TABLE = 4;
  const KEY_STORAGE = "mj-key";

  const TEXT = {
    ...App.TEXT,
    loadFailed:
      "回答データを読み込めませんでした。時間をおいて開き直してください。",
    saved: "保存しました。ありがとうございます！",
  };
  const ERR = {
    ...App.ERR,
    name: "名前を入力してください。",
    marks: "すべての候補日に ○△× を選んでください。",
    duplicate:
      "同じ名前の回答があります。表の名前をタップして編集してください。",
    notfound: "その回答は削除されています。表を確認してください。",
  };

  /* ----- 小道具 ----- */
  const dayClass = (w) => (w === "土" ? "sat" : w === "日" ? "sun" : "");
  const emptyPick = () => Object.fromEntries(DATES.map((x) => [x.k, ""]));

  /* ----- 状態 ----- */
  const state = {
    rows: [], // { id, name, cmt, a: { [dateKey]: "o" | "t" | "x" | "" } }
    editing: null, // 編集中の回答 id
    pick: emptyPick(), // フォームで選んでいる ○△×
    newId: null, // 直前に保存した回答 id（一度だけ強調表示する）
    busy: false,
    config: { schedule_open: true }, // 最後に読めた設定
  };

  /* ----- 集計 ----- */
  const countMark = (k, v) => state.rows.filter((r) => r.a[k] === v).length;

  const bestFlags = () => Scoring.bestDates(state.rows, DATES);

  /* ----- 表の描画 ----- */
  function renderHead() {
    const best = bestFlags();
    const cols = DATES.map((x, i) => {
      const cls = ["tile", dayClass(x.w), best[i] && "best"]
        .filter(Boolean)
        .join(" ");
      return `<th><span class="${cls}"><b>${dateLabel(x)}</b><small>${x.w}</small></span><span class="besttag">${best[i] ? "BEST" : ""}</span></th>`;
    });
    $("head").innerHTML =
      `<th class="name">名前</th>${cols.join("")}<th>コメント</th>`;
  }

  function renderRow(r) {
    const marks = DATES.map((x) => {
      const v = r.a[x.k];
      return v
        ? `<td class="mark m-${v}">${SYM[v]}</td>`
        : `<td class="mark">–</td>`;
    });
    const cls = r.id === state.newId ? "row new" : "row";
    return `<tr class="${cls}" data-id="${esc(r.id)}" tabindex="0"><td class="name">${esc(r.name)}</td>${marks.join("")}<td class="cmt">${esc(r.cmt)}</td></tr>`;
  }

  function renderBody() {
    $("body").innerHTML = state.rows.length
      ? state.rows.map(renderRow).join("")
      : `<tr class="empty"><td colspan="${DATES.length + 2}">まだ回答はありません。下のフォームから最初の回答をどうぞ。</td></tr>`;
  }

  function renderSum() {
    const cols = DATES.map((x) => {
      const o = countMark(x.k, "o");
      return `<td><span class="c"><b class="m-o">○${o}</b></span><span class="c">△${countMark(x.k, "t")} ×${countMark(x.k, "x")}</span><span class="c">${Math.floor(o / PLAYERS_PER_TABLE)}卓分</span></td>`;
    });
    $("sum").innerHTML =
      `<td class="name">集計（${state.rows.length}人）</td>${cols.join("")}<td></td>`;
  }

  function renderTable() {
    renderHead();
    renderBody();
    renderSum();
    // 強調は一度だけ（自動更新のたびにアニメーションが再生されないように）
    state.newId = null;
  }

  /* ----- フォーム ----- */
  function renderDates() {
    $("dates").innerHTML = DATES.map((x) => {
      const buttons = MARKS.map(
        (v) =>
          `<button type="button" class="${v}" data-k="${x.k}" data-v="${v}" aria-pressed="${state.pick[x.k] === v}" aria-label="${SYM[v]}">${SYM[v]}</button>`,
      ).join("");
      return `<div class="drow"><span class="dl">${dayLabel(x)}</span><div class="seg" role="group" aria-label="${dateLabel(x)}">${buttons}</div></div>`;
    }).join("");
  }

  const getKey = () => (NEED_PASSCODE ? $("key").value.trim() : "");

  // row を渡すと編集モード、null で新規入力モード
  function setFormMode(row) {
    state.editing = row ? row.id : null;
    state.pick = { ...emptyPick(), ...(row ? row.a : {}) };
    $("name").value = row ? row.name : "";
    $("cmt").value = row ? row.cmt : "";
    $("ftitle").textContent = row
      ? `${row.name} さんの回答を編集`
      : "出欠を入力する";
    $("save").textContent = row ? "更新する" : "回答する";
    $("cancel").hidden = !row;
    $("del").hidden = !row;
    showConfirm(false);
    renderDates();
  }

  function startEdit(id) {
    const row = state.rows.find((r) => r.id === id);
    if (!row) return;
    setFormMode(row);
    setMsg("");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    $("form").scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
  }

  // 入力に問題があれば { msg, focus } を返す
  function validate(name) {
    if (!name) return { msg: ERR.name, focus: "name" };
    if (DATES.some((x) => !state.pick[x.k])) return { msg: ERR.marks };
    if (!state.editing && state.rows.some((r) => r.name === name))
      return { msg: ERR.duplicate };
    if (NEED_PASSCODE && !getKey()) return { msg: TEXT.noKey, focus: "key" };
    return null;
  }

  /* ----- 受付中かどうか ----- */
  // config の schedule_open が FALSE なら、表とフォームの代わりにお知らせを出す
  function renderOpen(config) {
    const open = config.schedule_open;
    $("title").textContent =
      open && config.schedule_title
        ? `${config.schedule_title} 日程調整`
        : "日程調整";
    $("closednote").textContent = config.next_date
      ? `次回の開催日は ${isoLabel(config.next_date)} です。`
      : "次の日程調整が始まると、ここで回答できます。";
    $("closed").hidden = open;
    $("answers").hidden = !open;
    $("formband").hidden = !open;
  }

  /* ----- 通信 ----- */
  async function load() {
    if (state.busy) return;
    // 設定だけ読めないときは、回答できるように受付中として扱う
    const results = App.getResults().catch(() => null);
    state.rows = await App.getAnswers();
    const d = await results;
    renderTable();
    if (d) state.config = d.config;
    renderOpen(state.config);
  }

  function setBusy(on) {
    state.busy = on;
    $("save").disabled = on;
    $("cyes").disabled = on;
  }

  async function send(payload, okText) {
    setBusy(true);
    try {
      const d = await App.post({ ...payload, key: getKey() });
      if (!d.ok) {
        setMsg(ERR[d.error] || TEXT.saveFailed);
        return false;
      }
      state.rows = App.normalizeRows(d.rows);
      state.newId = d.id || null;
      renderTable();
      setMsg(okText);
      if (NEED_PASSCODE) storage.set(KEY_STORAGE, getKey());
      return true;
    } catch {
      setMsg(TEXT.network);
      return false;
    } finally {
      setBusy(false);
    }
  }

  /* ----- イベント ----- */
  $("dates").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-k]");
    if (!b) return;
    const { k, v } = b.dataset;
    state.pick[k] = state.pick[k] === v ? "" : v;
    renderDates();
  });

  const editFromEvent = (e) => {
    const tr = e.target.closest("tr.row");
    if (tr) startEdit(tr.dataset.id);
  };
  $("body").addEventListener("click", editFromEvent);
  $("body").addEventListener("keydown", (e) => {
    if (e.key === "Enter") editFromEvent(e);
  });

  $("cancel").addEventListener("click", () => {
    setFormMode(null);
    setMsg("");
  });
  $("del").addEventListener("click", () => {
    $("ctext").textContent = `${$("name").value} さんの回答を削除しますか？`;
    showConfirm(true);
  });
  $("cno").addEventListener("click", () => showConfirm(false));
  $("cyes").addEventListener("click", async () => {
    if (!state.editing || state.busy) return;
    if (await send({ action: "delete", id: state.editing }, TEXT.deleted))
      setFormMode(null);
  });

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.busy) return;
    const name = $("name").value.trim();
    const problem = validate(name);
    if (problem) {
      setMsg(problem.msg);
      if (problem.focus) $(problem.focus).focus();
      return;
    }
    const payload = {
      action: "save",
      name,
      a: { ...state.pick },
      cmt: $("cmt").value.trim(),
    };
    if (state.editing) payload.id = state.editing;
    if (await send(payload, TEXT.saved)) setFormMode(null);
  });

  /* ----- 初期化 ----- */
  if (NEED_PASSCODE) {
    $("keywrap").hidden = false;
    $("key").value = storage.get(KEY_STORAGE);
  }
  renderDates();
  renderTable();

  $("save").disabled = !configured;
  App.start(load, TEXT.loadFailed);
})();
