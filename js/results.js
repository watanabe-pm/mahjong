// 成績：対局履歴と記録の入力
(() => {
  "use strict";
  const { $, esc, isoLabel, storage, setMsg, showConfirm } = App;

  const SEATS = [0, 1, 2, 3];
  const TABS = ["history", "record"];
  const KEY_STORAGE = "mj-games-key";
  const TEXT = {
    ...App.TEXT,
    sending: "送信中…",
    saved: "記録しました。",
    alreadySaved: "さきほどの半荘は保存できていました。",
    updated: "更新しました。",
    renamed: "名前を変更しました。",
  };
  const ERR = {
    ...App.ERR,
    nopasscode:
      "合言葉がまだ設定されていません（GAS のスクリプト プロパティ）。",
    players: "4人の名前を、重ならないように入力してください。",
    total: "ポイントの合計が0になっていません。",
    date: "開催日を入力してください。",
    name: "名前を入力してください。",
    duplicate: "同じ名前の人がすでにいます。",
    noname: "その名前は見つかりません。ページを開き直してください。",
    action: "この操作にはまだ対応していません（GAS の再デプロイが必要です）。",
    notfound: "その半荘は削除されています。対局履歴を確認してください。",
  };

  const state = {
    config: {},
    games: [],
    season: "", // 選んで見ているシーズン（空なら今シーズン）
    loaded: false,
    answerNames: [], // 日程調整の回答者（名前の候補に使う）
    added: [], // 追加したが、まだ記録には使っていない名前
    panel: "", // 名前のパネル："add"（追加）/ "edit"（編集）/ ""（閉じている）
    renaming: "", // 編集する名前（"" はまだ選んでいない）
    open: new Set(), // 対局履歴で開いている開催日（自動更新で閉じないように覚える）
    editing: null, // 編集中の半荘 id
    newId: "", // 新規登録に使う id（保存できるまで変えない）
    sent: false, // newId を一度でも送ったか
    auto: -1, // ポイントを自動計算している行
    seq: 0, // 保存のたびに増やし、古い読み込み結果を捨てる
    busy: false,
  };

  /* ----- 小道具 ----- */
  const pad2 = (v) => String(v).padStart(2, "0");

  function makeId() {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    return `g_${[...bytes].map((v) => pad2(v.toString(16))).join("")}`;
  }

  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  /* ----- タブ ----- */
  function showTab(name) {
    for (const t of TABS) {
      $(`tab-${t}`).setAttribute("aria-selected", String(t === name));
      $(`panel-${t}`).hidden = t !== name;
    }
  }

  /* ----- シーズン ----- */
  function renderSeason() {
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
    renderSeason();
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
      ? `<p class="gwarn">データに誤りがあるため集計していません（${esc(ERR[error])}）</p>`
      : "";
    return `<div class="game" role="button" tabindex="0" data-id="${esc(g.id)}" aria-label="この半荘を編集する">${warn}<ol>${players.map(renderPlayer).join("")}</ol></div>`;
  }

  function renderDay([date, games]) {
    const bad = games.some(Scoring.validateGame)
      ? `<span class="bad">データに誤りあり</span>`
      : "";
    const open = state.open.has(date) ? " open" : "";
    return `<details class="day" data-date="${esc(date)}"${open}><summary><b>${esc(isoLabel(date))}</b><small>${games.length}半荘</small>${bad}</summary><div class="games">${games.map(renderGame).join("")}</div></details>`;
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

  /* ----- 記録フォーム ----- */
  const nameInput = (i) => $(`n${i}`);
  const pointInput = (i) => $(`s${i}`);
  const isPointInput = (el) => el.id.startsWith("s");
  const getKey = () => $("key").value.trim();

  function renderPlayerInputs() {
    $("players").innerHTML = SEATS.map((i) => {
      const who = `${i + 1}人目`;
      return `<div class="prow">
        <input type="text" id="n${i}" data-i="${i}" readonly placeholder="上から選ぶ" aria-label="${who}の名前" />
        <button type="button" class="sign" data-i="${i}" aria-label="${who}のプラスマイナスを切り替える">±</button>
        <input type="text" class="point" id="s${i}" data-i="${i}" inputmode="decimal" maxlength="6" placeholder="0" aria-label="${who}のポイント" />
        <span class="pinfo" id="i${i}"></span>
      </div>`;
    }).join("");
  }

  // 入力欄の文字をポイントにする。空なら null、読めなければ NaN
  function pointOf(i) {
    const s = pointInput(i)
      .value.normalize("NFKC")
      .replace(/[−ー―‐–▲△]/g, "-")
      .trim();
    if (!s) return null;
    return /^[+-]?\d{1,3}(\.\d)?$/.test(s) ? Number(s) : NaN;
  }

  function readGame() {
    return {
      date: $("date").value,
      players: SEATS.map((i) => ({
        name: nameInput(i).value.trim(),
        pt: pointOf(i),
      })),
    };
  }

  // 3人分が入ったら、残り1人を自動で計算する（打ち込めば上書きできる）。
  // focused は入力中の行（その行は自動計算しない）
  function fillAuto(focused = -1) {
    if (state.auto >= 0 && state.auto !== focused)
      pointInput(state.auto).value = "";
    state.auto = -1;
    const pts = SEATS.map(pointOf);
    const blanks = SEATS.filter((i) => pts[i] === null);
    if (blanks.length !== 1 || blanks[0] === focused) return;
    const sum10 = Scoring.sum10(pts);
    if (Number.isNaN(sum10)) return;
    state.auto = blanks[0];
    pointInput(state.auto).value = String(-sum10 / 10);
  }

  function toggleSign(i) {
    const v = pointOf(i);
    const unreadable = Number.isNaN(v);
    let text = "";
    if (v === null) text = "-";
    else if (!unreadable) text = String(-v || 0);
    pointInput(i).value = text;
    fillAuto(i);
    renderPreview();
    if (v === null || unreadable) pointInput(i).focus();
  }

  const knownNames = () =>
    new Set(
      [
        ...state.games.flatMap((g) => g.players.map((p) => p.name)),
        ...state.answerNames,
        ...state.added,
      ].filter(Boolean),
    );

  const nameButtons = () => [...$("names").children];

  // 名前のボタン。入力中にフォーカスを失わないように、顔ぶれが変わったときだけ作り直す
  function renderNames() {
    const names = [...knownNames()].sort((a, b) => a.localeCompare(b, "ja"));
    const shown = nameButtons().map((b) => b.dataset.name);
    if (JSON.stringify(shown) === JSON.stringify(names)) return;
    $("names").innerHTML = names
      .map(
        (n) => `<button type="button" data-name="${esc(n)}">${esc(n)}</button>`,
      )
      .join("");
  }

  // 選んだ名前は空いているいちばん上の行に入れる。選択済みなら外す（ポイントは残す）
  function toggleName(name) {
    const names = SEATS.map((i) => nameInput(i).value.trim());
    const seat = names.indexOf(name);
    const target = seat >= 0 ? seat : names.indexOf("");
    if (target < 0) return;
    nameInput(target).value = seat >= 0 ? "" : name;
    renderPreview();
  }

  /* ----- 名前の追加・編集 ----- */
  const setNameMsg = (t) => ($("namemsg").textContent = t);

  // mode は "add" / "edit"、"" で閉じる。編集は、直す名前（renaming）を選ぶと入力欄が出る
  function showPanel(mode, renaming = "") {
    state.panel = mode;
    state.renaming = renaming;
    const typing = mode === "add" || !!renaming;
    $("addname").setAttribute("aria-expanded", String(mode === "add"));
    $("editname").setAttribute("aria-expanded", String(mode === "edit"));
    $("pickhint").textContent =
      mode === "edit"
        ? "直す名前をタップしてください。"
        : "タップすると上の行から順に入り、もう一度タップすると外れます。";
    $("namepanel").hidden = !typing;
    $("newnamelabel").textContent = renaming
      ? `「${renaming}」の新しい名前`
      : "追加する名前";
    $("renamehint").hidden = !renaming;
    $("newname").value = renaming;
    $("nameok").textContent = renaming ? "変更する" : "追加する";
    setNameMsg("");
    renderPreview();
    if (typing) $("newname").focus();
  }

  function addName(name) {
    if (!knownNames().has(name)) state.added.push(name);
    renderNames();
    // すでにいる名前なら、その名前を選ぶだけにする
    if (!SEATS.some((i) => nameInput(i).value === name)) toggleName(name);
    showPanel("");
  }

  async function renameName(from, to) {
    if (to === from) {
      showPanel("");
      return;
    }
    if (knownNames().has(to)) {
      setNameMsg(ERR.duplicate);
      return;
    }
    const replace = (n) => (n === from ? to : n);
    const saved =
      state.answerNames.includes(from) ||
      state.games.some((g) => g.players.some((p) => p.name === from));
    if (saved) {
      if (!checkKey(setNameMsg)) return;
      const payload = { action: "game.rename", from, to };
      if (!(await send(payload, setNameMsg))) return;
    }
    state.answerNames = state.answerNames.map(replace);
    state.added = state.added.map(replace);
    for (const i of SEATS) nameInput(i).value = replace(nameInput(i).value);
    renderNames();
    showPanel("");
    setNameMsg(TEXT.renamed);
  }

  function submitName() {
    if (state.busy) return;
    const name = $("newname").value.trim();
    if (!name) setNameMsg(ERR.name);
    else if (state.renaming) renameName(state.renaming, name);
    else addName(name);
  }

  // 合計・順位・保存ボタンを更新する
  function renderPreview() {
    const { players } = readGame();
    const pts = players.map((p) => p.pt);
    const sum10 = Scoring.sum10(pts.map((v) => v || 0));
    const complete = pts.every(Number.isFinite) && sum10 === 0;
    const ranked = complete ? Scoring.rankGame({ players }) : null;

    players.forEach(({ pt }, i) => {
      const isAuto = i === state.auto;
      $(`i${i}`).innerHTML = [
        Number.isNaN(pt) && "数字で入力（例：-17）",
        isAuto && "自動計算",
        ranked && `<b>${ranked[i].rank}位</b>`,
      ]
        .filter(Boolean)
        .join("　");
      pointInput(i).classList.toggle("auto", isAuto);
    });

    // 4人そろったら、選んでいない名前は押せなくする（名前の編集中は、どれでも選べる）
    const picked = players.map((p) => p.name);
    for (const b of nameButtons()) {
      const on = picked.includes(b.dataset.name);
      b.setAttribute("aria-pressed", String(on));
      b.disabled =
        state.busy ||
        (state.panel !== "edit" && !on && !picked.includes(""));
      b.classList.toggle("target", b.dataset.name === state.renaming);
    }
    for (const id of ["addname", "editname", "nameok", "namecancel"])
      $(id).disabled = state.busy || !state.loaded;

    const rest = sum10 === 0 ? "未入力があります" : "0になるように入力";
    $("total").innerHTML = complete
      ? "合計 0 <b>OK</b>"
      : `合計 ${Scoring.formatPt(sum10)}（${rest}）`;
    $("save").disabled = state.busy || !state.loaded || !complete;
    $("cyes").disabled = state.busy;
  }

  // game を渡すと編集、null で新規。keep なら名前と開催日を残す（続けて入力する用）
  function setForm(game, { keep = false } = {}) {
    state.editing = game ? game.id : null;
    state.newId = makeId();
    state.sent = false;
    state.auto = -1;
    if (!keep) $("date").value = game ? game.date : today();
    for (const i of SEATS) {
      if (!keep) nameInput(i).value = game ? game.players[i].name : "";
      pointInput(i).value = game ? (game.players[i].pt ?? "") : "";
    }
    $("ftitle").textContent = game ? "半荘を編集する" : "半荘を記録する";
    $("save").textContent = game ? "更新する" : "記録する";
    $("cancel").hidden = !game;
    $("del").hidden = !game;
    showConfirm(false);
    renderPreview();
  }

  function startEdit(id) {
    const game = state.games.find((g) => g.id === id);
    if (!game || state.busy) return;
    setForm(game);
    setMsg("");
    showTab("record");
    $("form").scrollIntoView({ block: "center" });
  }

  // 合言葉が空なら知らせて false
  function checkKey(show = setMsg) {
    if (getKey()) return true;
    show(TEXT.noKey);
    $("key").focus();
    return false;
  }

  /* ----- 通信 ----- */
  function accept(d) {
    state.config = d.config || {};
    state.games = Array.isArray(d.games) ? d.games : [];
    state.loaded = true;
    renderSeason();
    renderNames();
    renderPreview();
  }

  async function load() {
    if (state.busy) return;
    const { seq } = state;
    const d = await App.getResults();
    if (seq !== state.seq) return;
    accept(d);
    // 通信エラーに見えても保存できていた場合
    if (state.sent && state.games.some((g) => g.id === state.newId)) {
      setForm(null, { keep: true });
      setMsg(TEXT.alreadySaved);
    }
  }

  async function loadAnswerNames() {
    try {
      state.answerNames = (await App.getAnswers()).map((r) => r.name);
      renderNames();
      renderPreview();
    } catch {
      // 名前の候補が減るだけなので何もしない
    }
  }

  // 成功したら true。失敗したら理由を show で表示する
  async function send(payload, show = setMsg) {
    const key = getKey();
    state.busy = true;
    state.seq += 1;
    renderPreview();
    show(TEXT.sending);
    let error = TEXT.network;
    try {
      const d = await App.post({ ...payload, key });
      error = d.ok ? "" : ERR[d.error] || TEXT.saveFailed;
      if (d.ok) {
        storage.set(KEY_STORAGE, key);
        accept(d);
      }
    } catch {
      // TEXT.network を表示する
    }
    state.busy = false;
    show(error);
    renderPreview();
    return !error;
  }

  async function save() {
    if (state.busy || $("save").disabled) return;
    const game = readGame();
    const error = Scoring.validateGame(game);
    if (error) {
      setMsg(ERR[error]);
      return;
    }
    if (!checkKey()) return;
    const { editing, newId } = state;
    if (!editing) state.sent = true;
    const target = editing ? { id: editing } : { newId };
    if (await send({ action: "game.save", ...game, ...target })) {
      // 新しい半荘は今シーズンに入るので、履歴の表示も今シーズンに戻す
      if (!editing && state.season) showSeason("");
      setForm(null, { keep: !editing });
      setMsg(editing ? TEXT.updated : TEXT.saved);
    }
  }

  async function remove() {
    if (!state.editing || state.busy || !checkKey()) return;
    if (await send({ action: "game.delete", id: state.editing })) {
      setForm(null);
      setMsg(TEXT.deleted);
    }
  }

  /* ----- イベント ----- */
  for (const t of TABS)
    $(`tab-${t}`).addEventListener("click", () => showTab(t));

  $("season").addEventListener("change", ({ target }) =>
    showSeason(target.value),
  );

  const editFromEvent = (e) => {
    const el = e.target.closest(".game");
    if (!el) return;
    e.preventDefault();
    startEdit(el.dataset.id);
  };
  $("history").addEventListener("click", editFromEvent);
  $("history").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") editFromEvent(e);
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

  $("names").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (state.panel === "edit") showPanel("edit", b.dataset.name);
    else toggleName(b.dataset.name);
  });
  for (const [id, mode] of [
    ["addname", "add"],
    ["editname", "edit"],
  ])
    $(id).addEventListener("click", () =>
      showPanel(state.panel === mode ? "" : mode),
    );
  $("nameok").addEventListener("click", submitName);
  $("namecancel").addEventListener("click", () => showPanel(""));
  // Enter で半荘が記録されないようにする（変換を確定する Enter は無視）
  $("newname").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!e.isComposing) submitName();
  });
  $("players").addEventListener("input", ({ target }) => {
    if (isPointInput(target)) fillAuto(Number(target.dataset.i));
    renderPreview();
  });
  // 空にしたまま離れたら、自動計算に戻す
  $("players").addEventListener("change", ({ target }) => {
    if (!isPointInput(target) || target.value.trim()) return;
    fillAuto();
    renderPreview();
  });
  $("players").addEventListener("click", (e) => {
    const b = e.target.closest("button.sign");
    if (b) toggleSign(Number(b.dataset.i));
  });

  $("cancel").addEventListener("click", () => {
    if (state.busy) return;
    setForm(null);
    setMsg("");
  });
  $("del").addEventListener("click", () => showConfirm(true));
  $("cno").addEventListener("click", () => showConfirm(false));
  $("cyes").addEventListener("click", remove);
  $("form").addEventListener("submit", (e) => {
    e.preventDefault();
    save();
  });

  /* ----- 初期化 ----- */
  renderPlayerInputs();
  $("key").value = storage.get(KEY_STORAGE);
  setForm(null);
  showTab(location.hash === "#record" ? "record" : "history");
  App.start(load);
  if (App.configured) loadAnswerNames();
})();
