const PATHS = {
  p: '<path d="M20 7.5a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4zM13.2 32.2h13.6l-1.6-7.4a7.4 7.4 0 0 0-10.4 0z"/><rect x="11" y="32.4" width="18" height="3.2" rx="1"/>',
  r: '<path d="M11 13h4.2v3.4h3.2V13H22v3.4h3.2V13H29v16.6H11z"/><rect x="10" y="31.2" width="20" height="3.4" rx="1"/>',
  n: '<path d="M30 32.2 27.2 26l2.2.6c5.6-3.6 6.4-11.2 1.6-15.2-1.6 2.6-3.6 3.2-5.6 2.2.8-3.2-1.2-6.2-4.2-7-1.2 3.2-4.2 5.4-6.6 8.2-2.2 2.6-3.2 5.6-2 8.6l-2.8 3.2 4.2-.4 2.4 5.4z"/><rect x="11" y="32.4" width="18" height="3.2" rx="1"/>',
  b: '<circle cx="20" cy="8.2" r="2.3"/><path d="M16.2 13.2a5.2 5.2 0 0 1 7.6 0l3.4 13.2H12.8z"/><path d="M12 28.2h16l1.6 4.2H10.4z"/>',
  q: '<path d="M9.5 16.5 12.8 9l3.4 5.6L20 6.5l3.8 8.1L27.2 9l3.3 7.5-2.2 12.2H11.7z"/><rect x="10.2" y="30.2" width="19.6" height="3.2" rx="1"/><rect x="11.4" y="33.6" width="17.2" height="2.4" rx="1"/>',
  k: '<path d="M18.2 5.2h3.6V8h3.2v3.6h-3.2v3.2h-3.6v-3.2H15V8h3.2z"/><path d="M13.2 17.2h13.6l2.2 11.2H11z"/><rect x="10.4" y="29.6" width="19.2" height="3" rx="1"/><rect x="11.2" y="33" width="17.6" height="2.6" rx="1"/>',
};

const $ = (id) => document.getElementById(id);
const themeKey = "lithium-gambit-theme";

const state = {
  list: [],
  filter: "open",
  query: "",
  puzzle: null,
  base: null,
  review: null,
  reviewTicket: 0,
  missed: false,
  cursor: 0,
  selected: null,
  last: null,
  busy: false,
  status: "",
  statusKind: "",
  promo: null,
  drag: null,
};

function pieceMarkup(ch) {
  const type = ch.toLowerCase();
  const color = ch === type ? "b" : "w";
  const stroke = color === "w" ? ' stroke="#9aa3c4" stroke-width="1.2"' : "";
  return `<svg class="piece ${color}" viewBox="0 0 40 40" fill="currentColor"${stroke} aria-hidden="true">${PATHS[type]}</svg>`;
}

function fenPieces(fen) {
  const map = {};
  fen.split(" ")[0].split("/").forEach((row, rank) => {
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) file += Number(ch);
      else {
        map["abcdefgh"[file] + (8 - rank)] = ch;
        file += 1;
      }
    }
  });
  return map;
}

function step() {
  return state.puzzle?.steps[state.cursor] || null;
}

function displayFen() {
  const { puzzle, cursor } = state;
  if (!puzzle) return null;
  if (cursor >= puzzle.steps.length) return puzzle.steps.at(-1).fenAfter;
  return puzzle.steps[cursor].fenBefore;
}

function squares() {
  const black = state.puzzle?.userColor === "b";
  const files = black ? "hgfedcba" : "abcdefgh";
  const ranks = black ? "12345678" : "87654321";
  const cells = [];
  for (const rank of ranks) for (const file of files) cells.push(file + rank);
  return cells;
}

function renderBoard() {
  const board = $("board");
  const fen = displayFen();
  if (!fen) {
    board.innerHTML = "";
    return;
  }
  const pieces = fenPieces(fen);
  const current = step();
  const legal = current?.actor === "user" ? current.legal : [];
  const targets = new Set(legal.filter((move) => move.from === state.selected).map((move) => move.to));
  const captures = new Set(
    legal.filter((move) => move.from === state.selected && pieces[move.to]).map((move) => move.to),
  );
  board.innerHTML = squares()
    .map((square) => {
      const file = square.charCodeAt(0) - 97;
      const rank = Number(square[1]);
      const dark = (file + rank) % 2 === 0;
      const classes = ["sq", dark ? "dark" : "light-sq"];
      if (state.selected === square) classes.push("selected");
      if (state.last && (state.last.from === square || state.last.to === square)) classes.push("last");
      const piece = pieces[square] ? pieceMarkup(pieces[square]) : "";
      const marker = captures.has(square) ? '<i class="ring"></i>' : targets.has(square) ? '<i class="dot"></i>' : "";
      const coord =
        square[1] === (state.puzzle.userColor === "b" ? "8" : "1") || square[0] === (state.puzzle.userColor === "b" ? "h" : "a")
          ? `<span class="coord">${square[0] === (state.puzzle.userColor === "b" ? "h" : "a") ? square[1] : ""}${square[1] === (state.puzzle.userColor === "b" ? "8" : "1") ? square[0] : ""}</span>`
          : "";
      return `<button class="${classes.join(" ")}" type="button" data-square="${square}" aria-label="${square}">${piece}${marker}${coord}</button>`;
    })
    .join("");
}

function renderLine() {
  const played = state.puzzle ? state.puzzle.steps.slice(0, state.cursor) : [];
  $("line").innerHTML = played
    .map((item) => `<li class="${item.actor}">${item.san}</li>`)
    .join("");
}

function renderChrome() {
  const puzzle = state.puzzle;
  const open = state.list.filter((item) => item.open).length;
  $("count").textContent = state.list.length ? `${open} due` : "No notes";
  $("easy").disabled = state.review === "easy";
  if (!puzzle) {
    $("eyebrow").textContent = "";
    $("title").textContent = "Nothing due";
    $("status").textContent = "Due and new notes show up here.";
    return;
  }
  const done = state.cursor >= puzzle.steps.length;
  $("eyebrow").textContent = puzzle.userColor === "w" ? "White to play" : "Black to play";
  $("title").textContent = puzzle.id;
  const status = $("status");
  status.className = `status ${state.statusKind}`;
  const left = puzzle.steps.slice(state.cursor).filter((item) => item.actor === "user").length;
  status.textContent = done ? "Solved" : state.status || `${left} to find`;
  $("hint").disabled = done;
  $("retry").disabled = state.cursor === 0;
}

function visibleNotes() {
  const query = state.query.trim();
  return state.list.filter((item) => {
    if (query && !item.id.includes(query)) return false;
    if (state.filter === "open") return item.open;
    if (state.filter === "later") return !item.open;
    return true;
  });
}

function renderList() {
  const notes = visibleNotes();
  $("list").innerHTML = notes.length
    ? notes
        .map((item) => {
          const active = state.puzzle?.id === item.id ? " active" : "";
          const meta = item.due || "New";
          return `<button class="note${active}" type="button" data-id="${item.id}"><span><strong>${item.id}</strong><small>${meta}</small></span></button>`;
        })
        .join("")
    : `<p class="empty">${state.list.length ? "Nothing in this filter." : "No puzzle notes in the folder."}</p>`;
}

function render() {
  renderBoard();
  renderLine();
  renderChrome();
  renderList();
  const promo = $("promo");
  if (!state.promo) {
    promo.hidden = true;
    promo.innerHTML = "";
    return;
  }
  promo.hidden = false;
  const color = state.puzzle.userColor;
  promo.innerHTML = state.promo.options
    .map((move) => {
      const ch = color === "w" ? move.promotion.toUpperCase() : move.promotion;
      return `<button type="button" data-promo="${move.promotion}">${pieceMarkup(ch)}</button>`;
    })
    .join("");
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function advanceOpponents() {
  state.busy = true;
  while (step()?.actor === "opp") {
    await wait(240);
    state.last = { from: step().from, to: step().to };
    state.cursor += 1;
    render();
  }
  state.busy = false;
  if (state.puzzle && state.cursor >= state.puzzle.steps.length) grade(state.missed ? "hard" : "good");
}

async function openPuzzle(id) {
  const response = await fetch(`/api/puzzles/${encodeURIComponent(id)}`);
  if (!response.ok) return;
  state.puzzle = await response.json();
  state.base = state.puzzle.schedule ? { ...state.puzzle.schedule } : null;
  state.review = null;
  state.reviewTicket = 0;
  state.missed = false;
  state.cursor = 0;
  state.selected = null;
  state.last = null;
  state.status = "";
  state.statusKind = "";
  state.promo = null;
  render();
  await advanceOpponents();
}

function attempt(from, to, promotion = null) {
  const current = step();
  if (!current || current.actor !== "user" || state.busy) return;
  const options = current.legal.filter((move) => move.from === from && move.to === to);
  if (!options.length) {
    state.selected = null;
    state.missed = true;
    state.status = "Not that one";
    state.statusKind = "bad";
    $("board").classList.remove("shake");
    void $("board").offsetWidth;
    $("board").classList.add("shake");
    render();
    grade("hard");
    return;
  }
  if (!promotion && options.length > 1) {
    state.promo = { from, to, options };
    render();
    return;
  }
  const chosen = options.find((move) => (move.promotion || null) === (promotion || options[0].promotion || null)) || options[0];
  if (chosen.san !== current.san) {
    state.promo = null;
    state.selected = null;
    state.missed = true;
    state.status = "Not that one";
    state.statusKind = "bad";
    $("board").classList.remove("shake");
    void $("board").offsetWidth;
    $("board").classList.add("shake");
    render();
    grade("hard");
    return;
  }
  state.promo = null;
  state.selected = null;
  state.status = "";
  state.statusKind = "";
  state.last = { from: chosen.from, to: chosen.to };
  state.cursor += 1;
  render();
  advanceOpponents();
}

function nextOpen() {
  const current = state.puzzle?.id;
  const following = state.list.findIndex((item) => item.id === current);
  const later = state.list.slice(following + 1).find((item) => item.open);
  const earlier = state.list.find((item) => item.open && item.id !== current);
  const pick = later || earlier;
  if (pick) openPuzzle(pick.id);
}

const reviewName = { hard: "Hard", good: "Good", easy: "Easy" };

async function grade(response) {
  if (!state.puzzle || state.busy) return;
  if (response !== "easy" && state.review) return;
  if (response === "easy" && state.review === "easy") return;
  const ticket = ++state.reviewTicket;
  state.review = response;
  const result = await fetch(`/api/puzzles/${encodeURIComponent(state.puzzle.id)}/review`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ response, schedule: state.base }),
  });
  if (ticket !== state.reviewTicket) return;
  if (!result.ok) {
    state.review = null;
    state.status = "Could not save the review";
    state.statusKind = "bad";
    renderChrome();
    return;
  }
  const body = await result.json();
  state.puzzle.schedule = body.schedule;
  const item = state.list.find((note) => note.id === state.puzzle.id);
  if (item) {
    item.due = body.schedule.due;
    item.open = body.open;
  }
  state.status = `${reviewName[response]} · ${body.schedule.due}`;
  state.statusKind = response === "hard" ? "bad" : "good";
  render();
}

function bindBoard() {
  const board = $("board");
  board.addEventListener("pointerdown", (event) => {
    const square = event.target.closest("[data-square]")?.dataset.square;
    if (!square || state.busy || step()?.actor !== "user") return;
    const pieces = fenPieces(displayFen());
    const piece = pieces[square];
    const own = piece && (piece === piece.toUpperCase() ? "w" : "b") === state.puzzle.userColor;
    if (!own) {
      if (state.selected) attempt(state.selected, square);
      return;
    }
    state.selected = square;
    state.promo = null;
    render();
    const ghost = document.createElement("div");
    ghost.className = "drag-piece";
    ghost.innerHTML = pieceMarkup(piece);
    document.body.append(ghost);
    const moveGhost = (point) => {
      ghost.style.left = `${point.clientX}px`;
      ghost.style.top = `${point.clientY}px`;
    };
    moveGhost(event);
    state.drag = { from: square, x: event.clientX, y: event.clientY, ghost };
    const move = (point) => moveGhost(point);
    const up = (point) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      ghost.remove();
      const moved = Math.hypot(point.clientX - state.drag.x, point.clientY - state.drag.y);
      const target = document.elementFromPoint(point.clientX, point.clientY)?.closest("[data-square]")?.dataset.square;
      state.drag = null;
      if (moved > 8 && target && target !== square) attempt(square, target);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
}

function applyTheme(theme) {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  $("theme").textContent = document.documentElement.dataset.theme === "dark" ? "Light" : "Dark";
}

async function boot() {
  const saved = localStorage.getItem(themeKey);
  applyTheme(saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : ""));
  $("theme").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "" : "dark";
    localStorage.setItem(themeKey, next);
    applyTheme(next);
  });
  $("query").addEventListener("input", (event) => {
    state.query = event.target.value;
    renderList();
  });
  document.querySelectorAll(".filters button").forEach((button) => {
    button.addEventListener("click", () => {
      state.filter = button.dataset.filter;
      document.querySelectorAll(".filters button").forEach((item) => {
        item.setAttribute("aria-pressed", String(item === button));
      });
      renderList();
    });
  });
  $("list").addEventListener("click", (event) => {
    const id = event.target.closest("[data-id]")?.dataset.id;
    if (id) openPuzzle(id);
  });
  $("promo").addEventListener("click", (event) => {
    const piece = event.target.closest("[data-promo]")?.dataset.promo;
    if (!piece || !state.promo) return;
    const { from, to } = state.promo;
    attempt(from, to, piece);
  });
  $("easy").addEventListener("click", () => grade("easy"));
  $("hint").addEventListener("click", () => {
    const current = step();
    if (!current) return;
    state.status = current.san;
    state.statusKind = "";
    renderChrome();
  });
  $("retry").addEventListener("click", () => {
    if (state.puzzle) openPuzzle(state.puzzle.id);
  });
  $("next").addEventListener("click", nextOpen);
  window.addEventListener("keydown", (event) => {
    if (event.target.matches("input") || event.metaKey || event.ctrlKey) return;
    if (event.key === "ArrowRight") nextOpen();
    if (event.key === "h") $("hint").click();
    if (event.key === "r") $("retry").click();
  });
  bindBoard();
  const response = await fetch("/api/puzzles");
  const body = await response.json();
  state.list = body.puzzles;
  render();
  const open = state.list.find((item) => item.open);
  if (open) await openPuzzle(open.id);
  else render();
}

boot();
