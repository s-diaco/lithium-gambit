import { createReadStream, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCard } from "./parse.js";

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
  for (const name of names) {
    const card = parseCard(readFileSync(join(cardsDir, name), "utf8"), name);
    if (card) puzzles.push(card);
    else console.error(`Skipped ${name}`);
  }
  puzzles.sort((a, b) => b.added.localeCompare(a.added) || Number(b.id) - Number(a.id));
  cache = { key, puzzles };
  return puzzles;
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

createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/puzzles") {
    const puzzles = loadPuzzles().map(({ id, added, userColor, userMoves }) => ({
      id,
      added,
      userColor,
      userMoves,
    }));
    send(res, 200, JSON.stringify({ puzzles }));
    return;
  }
  const detail = url.pathname.match(/^\/api\/puzzles\/([^/]+)$/);
  if (detail) {
    const puzzle = loadPuzzles().find((item) => item.id === decodeURIComponent(detail[1]));
    if (!puzzle) {
      send(res, 404, JSON.stringify({ error: "missing" }));
      return;
    }
    send(res, 200, JSON.stringify(puzzle));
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
