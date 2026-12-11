import { createReadStream, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCard } from "./parse.js";
import { dueHistogram, isOpen, nextSchedule, readSchedule, todayISO, writeSchedule } from "./schedule.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const publicDir = join(root, "public");
const cardsDir = process.env.CARDS_DIR;
const port = Number(process.env.PORT || 8080);

if (!cardsDir) {
  console.error("CARDS_DIR is required");
  process.exit(1);
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

let cache = { key: "", puzzles: [] };

function loadPuzzles() {
  let names = [];
  try {
    names = readdirSync(cardsDir).filter((name) => name.endsWith(".md"));
  } catch (error) {
    console.error(`Cannot read ${cardsDir}: ${error.message}`);
    return [];
  }
  let key = String(names.length);
  for (const name of names) {
    key += `:${statSync(join(cardsDir, name)).mtimeMs}`;
  }
  if (key === cache.key) return cache.puzzles;

  const puzzles = [];
  const today = todayISO();
  for (const name of names) {
    const markdown = readFileSync(join(cardsDir, name), "utf8");
    const card = parseCard(markdown, name);
    if (!card) {
      console.error(`Skipped ${name}`);
      continue;
    }
    card.file = name;
    card.schedule = readSchedule(markdown);
    puzzles.push(card);
  }
  puzzles.sort((a, b) => {
    const ao = isOpen(a.schedule, today) ? 0 : 1;
    const bo = isOpen(b.schedule, today) ? 0 : 1;
    if (ao !== bo) return ao - bo;
    const ad = a.schedule?.due || "9999-99-99";
    const bd = b.schedule?.due || "9999-99-99";
    if (ad !== bd) return ad < bd ? -1 : 1;
    return b.added.localeCompare(a.added) || Number(b.id) - Number(a.id);
  });
  cache = { key, puzzles };
  return puzzles;
}

function view(puzzle, today = todayISO()) {
  return {
    id: puzzle.id,
    added: puzzle.added,
    userColor: puzzle.userColor,
    userMoves: puzzle.userMoves,
    due: puzzle.schedule?.due || null,
    open: isOpen(puzzle.schedule, today),
  };
}

function cardFile(puzzle) {
  const file = join(cardsDir, puzzle.file);
  if (puzzle.file.includes("..") || !file.startsWith(cardsDir + sep)) return null;
  return file;
}

function sanitizeSchedule(schedule) {
  if (schedule == null) return null;
  if (typeof schedule !== "object") return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(schedule.due || "")) return undefined;
  const interval = Math.round(Number(schedule.interval));
  const ease = Math.round(Number(schedule.ease));
  if (!Number.isFinite(interval) || !Number.isFinite(ease)) return undefined;
  return {
    due: schedule.due,
    interval: Math.min(500, Math.max(1, interval)),
    ease: Math.min(1000, Math.max(130, ease)),
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 10000) reject(new Error("body too large"));
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "content-type": type,
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  });
  res.end(body);
}

function serveStatic(req, res) {
  const url = new URL(req.url, "http://localhost");
  const path = normalize(url.pathname === "/" ? "index.html" : url.pathname).replace(/^[/\\]+/, "");
  if (!path || path.startsWith("..") || path.includes(`..${sep}`)) {
    send(res, 404, "Not found", "text/plain");
    return;
  }
  const file = join(publicDir, path);
  if (!file.startsWith(publicDir + sep)) {
    send(res, 404, "Not found", "text/plain");
    return;
  }
  const stream = createReadStream(file);
  stream.on("error", () => send(res, 404, "Not found", "text/plain"));
  stream.on("open", () => {
    res.writeHead(200, {
      "content-type": mime[extname(file)] || "application/octet-stream",
      "x-content-type-options": "nosniff",
    });
  });
  stream.pipe(res);
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/puzzles" && req.method === "GET") {
    send(res, 200, JSON.stringify({ puzzles: loadPuzzles().map((puzzle) => view(puzzle)) }));
    return;
  }
  const review = url.pathname.match(/^\/api\/puzzles\/([^/]+)\/review$/);
  if (review && req.method === "POST") {
    const puzzle = loadPuzzles().find((item) => item.id === decodeURIComponent(review[1]));
    const file = puzzle && cardFile(puzzle);
    if (!file) {
      send(res, 404, JSON.stringify({ error: "missing" }));
      return;
    }
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      send(res, 400, JSON.stringify({ error: "bad request" }));
      return;
    }
    const base = Object.hasOwn(body, "schedule") ? sanitizeSchedule(body.schedule) : puzzle.schedule;
    if (base === undefined || !["easy", "good", "hard"].includes(body.response)) {
      send(res, 400, JSON.stringify({ error: "bad request" }));
      return;
    }
    const today = todayISO();
    const schedule = nextSchedule(base, body.response, today, dueHistogram(loadPuzzles(), puzzle.id, today));
    try {
      writeFileSync(file, writeSchedule(readFileSync(file, "utf8"), schedule));
    } catch (error) {
      console.error(`Cannot write ${puzzle.file}: ${error.message}`);
      send(res, 500, JSON.stringify({ error: "could not save" }));
      return;
    }
    cache.key = "";
    send(res, 200, JSON.stringify({ schedule, open: isOpen(schedule, today) }));
    return;
  }
  const detail = url.pathname.match(/^\/api\/puzzles\/([^/]+)$/);
  if (detail && req.method === "GET") {
    const puzzle = loadPuzzles().find((item) => item.id === decodeURIComponent(detail[1]));
    if (!puzzle) {
      send(res, 404, JSON.stringify({ error: "missing" }));
      return;
    }
    const { file: _file, ...card } = puzzle;
    send(res, 200, JSON.stringify({ ...card, ...view(puzzle) }));
    return;
  }
  if (url.pathname === "/api/health") {
    send(res, 200, JSON.stringify({ ok: true, puzzles: loadPuzzles().length }));
    return;
  }
  serveStatic(req, res);
}).listen(port, "0.0.0.0", () => {
  console.log(`Lithium listening on ${port}`);
});
