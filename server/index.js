import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCard } from "./parse.js";
import { dueHistogram, isOpen, nextSchedule, readSchedule, todayISO, writeSchedule } from "./schedule.js";
import { createStore } from "./store.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const publicDir = join(root, "public");
const CONCURRENCY = 8;

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

async function mapLimit(items, limit, fn) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await fn(items[index]);
    }
  });
  await Promise.all(workers);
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

export function createHandler(store) {
  const fileCache = new Map();
  const writeSeq = new Map();
  let seq = 0;
  let inFlight = null;

  async function refreshPuzzles() {
    let entries;
    try {
      entries = await store.list();
    } catch (error) {
      console.error(`Cannot list cards (${store.type}): ${error.message}`);
      return [];
    }

    const startSeq = seq;
    const fresh = new Map();
    const toFetch = [];
    for (const entry of entries) {
      const cached = entry.version ? fileCache.get(entry.name) : null;
      if (cached && cached.version === entry.version) {
        fresh.set(entry.name, cached.card);
      } else {
        toFetch.push(entry);
      }
    }

    await mapLimit(toFetch, CONCURRENCY, async (entry) => {
      let markdown;
      try {
        markdown = await store.read(entry.name);
      } catch (error) {
        console.error(`Cannot read ${entry.name}: ${error.message}`);
        return;
      }
      const card = parseCard(markdown, entry.name);
      if (!card) {
        console.error(`Skipped ${entry.name}`);
      } else {
        card.file = entry.name;
        card.schedule = readSchedule(markdown);
      }
      fresh.set(entry.name, card);
      if (entry.version && (writeSeq.get(entry.name) || 0) <= startSeq) {
        fileCache.set(entry.name, { version: entry.version, card });
      }
    });

    const currentNames = new Set(entries.map((entry) => entry.name));
    for (const name of fileCache.keys()) {
      if (!currentNames.has(name) && (writeSeq.get(name) || 0) <= startSeq) {
        fileCache.delete(name);
      }
    }

    const puzzles = [];
    for (const entry of entries) {
      const card = fresh.get(entry.name);
      if (card) puzzles.push(card);
    }

    const today = todayISO();
    puzzles.sort((a, b) => {
      const ao = isOpen(a.schedule, today) ? 0 : 1;
      const bo = isOpen(b.schedule, today) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      const ad = a.schedule?.due || "9999-99-99";
      const bd = b.schedule?.due || "9999-99-99";
      if (ad !== bd) return ad < bd ? -1 : 1;
      return b.added.localeCompare(a.added) || Number(b.id) - Number(a.id);
    });
    return puzzles;
  }

  function loadPuzzles() {
    if (!inFlight) {
      inFlight = refreshPuzzles().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  }

  return async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/puzzles" && req.method === "GET") {
      const puzzles = await loadPuzzles();
      send(res, 200, JSON.stringify({ puzzles: puzzles.map((puzzle) => view(puzzle)) }));
      return;
    }
    const review = url.pathname.match(/^\/api\/puzzles\/([^/]+)\/review$/);
    if (review && req.method === "POST") {
      const puzzles = await loadPuzzles();
      const puzzle = puzzles.find((item) => item.id === decodeURIComponent(review[1]));
      if (!puzzle) {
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
      const schedule = nextSchedule(base, body.response, today, dueHistogram(puzzles, puzzle.id, today));
      const marker = ++seq;
      writeSeq.set(puzzle.file, marker);
      try {
        const currentMarkdown = await store.read(puzzle.file);
        const updatedMarkdown = writeSchedule(currentMarkdown, schedule);
        const { version } = await store.write(puzzle.file, updatedMarkdown);
        const updatedCard = parseCard(updatedMarkdown, puzzle.file);
        if (updatedCard && version) {
          updatedCard.file = puzzle.file;
          updatedCard.schedule = readSchedule(updatedMarkdown);
          fileCache.set(puzzle.file, { version, card: updatedCard });
        } else {
          fileCache.delete(puzzle.file);
        }
        inFlight = null;
      } catch (error) {
        console.error(`Cannot write ${puzzle.file}: ${error.message}`);
        send(res, 500, JSON.stringify({ error: "could not save" }));
        return;
      }
      send(res, 200, JSON.stringify({ schedule, open: isOpen(schedule, today) }));
      return;
    }
    const detail = url.pathname.match(/^\/api\/puzzles\/([^/]+)$/);
    if (detail && req.method === "GET") {
      const puzzles = await loadPuzzles();
      const puzzle = puzzles.find((item) => item.id === decodeURIComponent(detail[1]));
      if (!puzzle) {
        send(res, 404, JSON.stringify({ error: "missing" }));
        return;
      }
      const { file: _file, ...card } = puzzle;
      send(res, 200, JSON.stringify({ ...card, ...view(puzzle) }));
      return;
    }
    if (url.pathname === "/api/health") {
      const puzzles = await loadPuzzles();
      send(res, 200, JSON.stringify({ ok: true, puzzles: puzzles.length }));
      return;
    }
    serveStatic(req, res);
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let store;
  try {
    store = createStore(process.env);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  const port = Number(process.env.PORT || 8080);
  createServer(createHandler(store)).listen(port, "0.0.0.0", () => {
    console.log(`Lithium listening on ${port} (${store.type})`);
  });
}
