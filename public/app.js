const $ = (id) => document.getElementById(id);
const themeKey = "lithium-gambit-theme";
const icon = (name) => `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

const state = {
  loaded: false,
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
  const color = ch === ch.toLowerCase() ? "b" : "w";
  return `<span class="piece" style="background-image:url(/pieces/cburnett/${color}${ch.toUpperCase()}.svg)" aria-hidden="true"></span>`;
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

// Analyze always opens the puzzle's starting position: the position right
// after the opponent's opening move, where the user's first move is due.
function lichessUrl() {
  const fen = state.puzzle?.steps[0]?.fenAfter;
  if (!fen) return null;
  const color = state.puzzle.userColor === "w" ? "white" : "black";
  return `https://lichess.org/analysis/standard/${fen.replaceAll(" ", "_")}?color=${color}`;
}

function squares() {
  const black = state.puzzle?.userColor === "b";
  const files = black ? "hgfedcba" : "abcdefgh";
  const ranks = black ? "12345678" : "87654321";
  const cells = [];
  for (const rank of ranks) for (const file of files) cells.push(file + rank);
  return cells;
}

function soonestLater() {
  return state.list
    .filter((item) => !item.open && item.due)
    .sort((a, b) => a.due.localeCompare(b.due))[0] || null;
}

function renderIdle() {
  const idle = $("idle");
  if (state.puzzle) {
    idle.hidden = true;
    idle.innerHTML = "";
    return;
  }
  let mark = "inbox";
  let title = "Pick a puzzle";
  let text = "Choose a note from the list to start.";
  let action = "";
  if (!state.loaded) {
    mark = "clock";
    title = "Loading puzzles";
    text = "Fetching your notes.";
  } else if (!state.list.length) {
    title = "No puzzle notes";
    text = "Add notes named \u201cchess puzzle &lt;id&gt;.md\u201d to the folder.";
  } else if (!state.list.some((item) => item.open)) {
    const later = soonestLater();
    mark = "check";
    title = "All caught up";
    text = later ? `Next review on ${escapeHtml(later.due)}.` : "Nothing is due right now.";
    if (later) {
      action = `<button class="btn btn-primary" type="button" data-practice="${escapeHtml(later.id)}">${icon("zap")}<span class="label">Practice one anyway</span></button>`;
    }
  }
  idle.hidden = false;
  idle.innerHTML = `<div class="idle-card"><span class="idle-mark">${icon(mark)}</span><strong>${title}</strong><p>${text}</p>${action}</div>`;
}

function renderBoard() {
  const board = $("board");
  const fen = displayFen();
  board.classList.toggle("idle-board", !fen);
  if (!fen) {
    board.innerHTML = squares()
      .map((square) => {
        const dark = (square.charCodeAt(0) - 97 + Number(square[1])) % 2 === 0;
        return `<span class="sq ${dark ? "dark" : "light-sq"}" aria-hidden="true"></span>`;
      })
      .join("");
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
  const analyze = $("analyze");
  const url = lichessUrl();
  analyze.hidden = !url;
  if (url) analyze.href = url;
  else analyze.removeAttribute("href");
  for (const id of ["hint", "retry", "easy", "next"]) $(id).hidden = !puzzle;
  if (!puzzle) {
    $("eyebrow").innerHTML = "";
    $("title").textContent = "Nothing due";
    $("status").textContent = "Due and new notes show up here.";
    return;
  }
  const done = state.cursor >= puzzle.steps.length;
  $("eyebrow").innerHTML = `<span class="side ${puzzle.userColor}"></span>${puzzle.userColor === "w" ? "White to play" : "Black to play"}`;
  $("title").textContent = puzzle.id;
  const status = $("status");
  const text = done ? "Solved" : state.status;
  const kind = state.statusKind;
  status.className = `status ${kind}`;
  const mark = done ? icon("check") : kind === "good" ? icon("check") : kind === "bad" ? icon("x") : text ? icon("lightbulb") : "";
  status.innerHTML = text ? `${mark}<span>${escapeHtml(text)}</span>` : "";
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
          const kind = !item.due ? "new" : item.open ? "due" : "later";
          const badge = { new: icon("sparkle"), due: icon("inbox"), later: icon("clock") }[kind];
          const meta = item.due ? (item.open ? `Due · ${item.due}` : item.due) : "New";
          return `<button class="note${active}" type="button" data-id="${escapeHtml(item.id)}"><span class="badge ${kind}">${badge}</span><span class="text"><strong>${escapeHtml(item.id)}</strong><small>${escapeHtml(meta)}</small></span>${icon("chevron-right").replace('class="i"', 'class="i chev"')}</button>`;
        })
        .join("")
    : `<p class="empty">${icon("inbox")}${state.list.length ? "Nothing in this filter." : "No puzzle notes in the folder."}</p>`;
}

function render() {
  renderBoard();
  renderIdle();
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
  const dark = document.documentElement.dataset.theme === "dark";
  $("theme").innerHTML = icon(dark ? "sun" : "moon");
  $("theme").title = dark ? "Light theme" : "Dark theme";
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
  $("idle").addEventListener("click", (event) => {
    const id = event.target.closest("[data-practice]")?.dataset.practice;
    if (id) openPuzzle(id);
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
    if (event.key === "a") {
      const url = lichessUrl();
      if (url) window.open(url, "_blank", "noopener");
    }
  });
  bindBoard();
  const response = await fetch("/api/puzzles");
  const body = await response.json();
  state.list = body.puzzles;
  state.loaded = true;
  render();
  const open = state.list.find((item) => item.open);
  if (open) await openPuzzle(open.id);
  else render();
}

boot();
