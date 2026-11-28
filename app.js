(() => {
  "use strict";

  /* ===== 設定 ===== */
  // GASを「ウェブアプリ」としてデプロイしたときのURL（…/exec で終わるもの）を貼り付ける
  const GAS_URL =
    "https://script.google.com/macros/s/AKfycbyk3B7deFWWmgVrd376fouLXK0UYZ-kmS9nKJUuLRv3dG89_pVXSBWFDV_pgVN3foT1qw/exec";
  // Code.gs の PASSCODE を設定した場合は true にする（入力欄に合言葉が表示される）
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

  const MARKS = ["o", "t", "x"];
  const SYM = { o: "○", t: "△", x: "×" };
  const POINT = { o: 2, t: 1, x: 0 };
  const PLAYERS_PER_TABLE = 4;
  const REFRESH_MS = 30000;
  const KEY_STORAGE = "mj-key";

  const TEXT = {
    loadFailed:
      "回答データを読み込めませんでした。時間をおいて開き直してください。",
    notConfigured:
      "設定がまだです：app.js の GAS_URL にGASのURLを貼り付けてください。",
    notConfiguredSend: "GAS_URL が設定されていません（README参照）。",
    saveFailed: "保存できませんでした。もう一度押してください。",
    network: "通信に失敗しました。電波を確認してもう一度押してください。",
    saved: "保存しました。ありがとうございます！",
    deleted: "削除しました。",
    noKey: "合言葉を入力してください。",
  };
  // サーバー（Code.gs）が返す error コード → 表示文
  const ERR = {
    passcode: "合言葉が違います。",
    name: "名前を入力してください。",
    marks: "すべての候補日に ○△× を選んでください。",
    duplicate:
      "同じ名前の回答があります。表の名前をタップして編集してください。",
    notfound: "その回答は削除されています。表を確認してください。",
    busy: "混み合っています。少し待ってからもう一度押してください。",
  };

  /* ----- 小道具 ----- */
  const $ = (id) => document.getElementById(id);
  const ESC_MAP = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  const isMark = (v) => MARKS.includes(v);
  const dateLabel = (x) => `${x.m}/${x.d}`;
  const dayClass = (w) => (w === "土" ? "sat" : w === "日" ? "sun" : "");
  const emptyPick = () => Object.fromEntries(DATES.map((x) => [x.k, ""]));
  const configured =
    /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(GAS_URL);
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

  /* ----- 状態 ----- */
  const state = {
    rows: [], // { id, name, cmt, a: { [dateKey]: "o" | "t" | "x" | "" } }
    editing: null, // 編集中の回答 id
    pick: emptyPick(), // フォームで選んでいる ○△×
    newId: null, // 直前に保存した回答 id（一度だけ強調表示する）
    busy: false,
  };

  /* ----- 集計 ----- */
  const countMark = (k, v) => state.rows.filter((r) => r.a[k] === v).length;

  function bestFlags() {
    const scores = DATES.map((x) =>
      state.rows.reduce((s, r) => s + (POINT[r.a[x.k]] ?? 0), 0),
    );
    const max = Math.max(...scores);
    return scores.map((s) => max > 0 && s === max);
  }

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
      return `<div class="drow"><span class="dl">${dateLabel(x)}（${x.w}）</span><div class="seg" role="group" aria-label="${dateLabel(x)}">${buttons}</div></div>`;
    }).join("");
  }

  const setMsg = (t) => ($("msg").textContent = t);
  const setStatus = (t) => ($("status").textContent = t);
  const getKey = () => (NEED_PASSCODE ? $("key").value.trim() : "");
  const showConfirm = (on) => $("confirm").classList.toggle("on", on);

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

  /* ----- 通信 ----- */
  function normalizeRows(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((v) => v && v.id)
      .map((v) => {
        const src = v.a && typeof v.a === "object" ? v.a : {};
        return {
          id: String(v.id),
          name: String(v.name || "（名前なし）"),
          cmt: String(v.cmt || ""),
          a: Object.fromEntries(
            DATES.map((x) => [x.k, isMark(src[x.k]) ? src[x.k] : ""]),
          ),
        };
      });
  }

  async function request(payload) {
    // Content-Type を付けない（text/plain になる）ことで、GASが扱えないプリフライトを避ける
    const res = payload
      ? await fetch(GAS_URL, { method: "POST", body: JSON.stringify(payload) })
      : await fetch(`${GAS_URL}?t=${Date.now()}`);
    if (!res.ok) throw new Error(`http ${res.status}`);
    return res.json();
  }

  async function load({ quiet = false } = {}) {
    try {
      const d = await request();
      if (!d.ok) throw new Error(d.error);
      state.rows = normalizeRows(d.rows);
      renderTable();
      setStatus("");
    } catch {
      if (!quiet) setStatus(TEXT.loadFailed);
    }
  }

  function setBusy(on) {
    state.busy = on;
    $("save").disabled = on;
    $("cyes").disabled = on;
  }

  async function send(payload, okText) {
    if (!configured) {
      setMsg(TEXT.notConfiguredSend);
      return false;
    }
    setBusy(true);
    try {
      const d = await request({ ...payload, key: getKey() });
      if (!d.ok) {
        setMsg(ERR[d.error] || TEXT.saveFailed);
        return false;
      }
      state.rows = normalizeRows(d.rows);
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

  if (!configured) {
    setStatus(TEXT.notConfigured);
    $("save").disabled = true;
  } else {
    const refresh = () => {
      if (!state.busy && !document.hidden) load({ quiet: true });
    };
    load();
    setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
  }
})();
