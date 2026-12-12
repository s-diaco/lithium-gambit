import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHandler } from "./index.js";
import { createLocalStore, createStore, createWebdavStore, parsePropfind } from "./store.js";

const SAMPLE_CARD = `---
Date Added: "2026-12-11"
---
PGN:
\`\`\`
[SetUp "1"]
[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]

1. Qh5 Nc6 2. Bc4 Nf6 3. Qxf7#
\`\`\`
`;

const SECOND_CARD = `---
Date Added: "2026-12-10"
---
PGN:
\`\`\`
[SetUp "1"]
[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]

1. Qh5 Nc6 *
\`\`\`
<!--SR:!2026-12-01,2,250-->
`;

function xmlEscape(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function startMockWebdav(initialFiles, { basePath = "/dav/spaces/storage-1$space-1/Obsidian%20Vault/Chess/flashcards", expectedAuth = "" } = {}) {
  const files = new Map();
  let etagCounter = 1;
  for (const [name, content] of Object.entries(initialFiles)) {
    files.set(name, { content, etag: `"etag-${etagCounter++}"` });
  }
  const counts = { PROPFIND: 0, GET: 0, PUT: 0 };
  const lastPutHeaders = {};

  const encodedBase = basePath.replaceAll("$", "%24").replace(/\/+$/, "");

  const server = createServer((req, res) => {
    if (expectedAuth && req.headers.authorization !== expectedAuth) {
      res.writeHead(401, { "www-authenticate": 'Basic realm="OpenCloud"' });
      res.end("Unauthorized");
      return;
    }

    const reqPath = new URL(req.url, "http://localhost").pathname;
    const normalizedReq = reqPath.replaceAll("%24", "$").replace(/\/+$/, "");
    const normalizedBase = basePath.replaceAll("%24", "$").replace(/\/+$/, "");

    if (req.method === "PROPFIND" && normalizedReq === normalizedBase) {
      counts.PROPFIND += 1;
      const itemsXml = [...files.entries()]
        .map(([name, entry]) => {
          const href = `${encodedBase}/${encodeURIComponent(name)}`;
          return `<d:response>
  <d:href>${xmlEscape(href)}</d:href>
  <d:propstat>
    <d:prop>
      <d:getetag>${xmlEscape(entry.etag)}</d:getetag>
      <d:resourcetype/>
    </d:prop>
    <d:status>HTTP/1.1 200 OK</d:status>
  </d:propstat>
</d:response>`;
        })
        .join("\n");

      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<d:multistatus xmlns:d="DAV:">
<d:response>
  <d:href>${xmlEscape(encodedBase)}/</d:href>
  <d:propstat>
    <d:prop>
      <d:getetag>&quot;folder-etag&quot;</d:getetag>
      <d:resourcetype><d:collection/></d:resourcetype>
    </d:prop>
    <d:status>HTTP/1.1 200 OK</d:status>
  </d:propstat>
</d:response>
${itemsXml}
</d:multistatus>`;
      res.writeHead(207, { "content-type": "application/xml; charset=utf-8" });
      res.end(xml);
      return;
    }

    if (normalizedReq.startsWith(`${normalizedBase}/`)) {
      const encodedName = reqPath.slice(reqPath.lastIndexOf("/") + 1);
      const name = decodeURIComponent(encodedName);

      if (req.method === "GET") {
        counts.GET += 1;
        const entry = files.get(name);
        if (!entry) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", etag: entry.etag });
        res.end(entry.content);
        return;
      }

      if (req.method === "PUT") {
        counts.PUT += 1;
        Object.assign(lastPutHeaders, req.headers);
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          const etag = `"etag-${etagCounter++}"`;
          files.set(name, { content: body, etag });
          res.writeHead(204, { etag });
          res.end();
        });
        return;
      }
    }

    res.writeHead(404);
    res.end("Not found");
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}${basePath}`,
        files,
        counts,
        lastPutHeaders,
        setFile(name, content) {
          files.set(name, { content, etag: `"etag-${etagCounter++}"` });
        },
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

test("parsePropfind handles OpenCloud space URLs, entities, collections, and non-md files", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <D:multistatus xmlns:D="DAV:">
    <D:response>
      <D:href>/dav/spaces/abc%24def/Obsidian%20Vault/Chess/flashcards/</D:href>
      <D:propstat>
        <D:prop>
          <D:getetag>&quot;dir-etag&quot;</D:getetag>
          <D:resourcetype><D:collection/></D:resourcetype>
        </D:prop>
        <D:status>HTTP/1.1 200 OK</D:status>
      </D:propstat>
    </D:response>
    <D:response>
      <D:href>/dav/spaces/abc%24def/Obsidian%20Vault/Chess/flashcards/subfolder/</D:href>
      <D:propstat>
        <D:prop>
          <D:resourcetype><D:collection/></D:resourcetype>
        </D:prop>
        <D:status>HTTP/1.1 200 OK</D:status>
      </D:propstat>
    </D:response>
    <D:response>
      <D:href>/dav/spaces/abc%24def/Obsidian%20Vault/Chess/flashcards/chess%20puzzle%203127738.md</D:href>
      <D:propstat>
        <D:prop>
          <D:getetag>&quot;etag-1&quot;</D:getetag>
          <D:resourcetype/>
        </D:prop>
        <D:status>HTTP/1.1 200 OK</D:status>
      </D:propstat>
      <D:propstat>
        <D:prop><D:missing/></D:prop>
        <D:status>HTTP/1.1 404 Not Found</D:status>
      </D:propstat>
    </D:response>
    <D:response>
      <D:href>/dav/spaces/abc%24def/Obsidian%20Vault/Chess/flashcards/A%20&amp;%20B.md</D:href>
      <D:propstat>
        <D:prop>
          <D:getlastmodified>Sat, 12 Dec 2026 08:00:00 GMT</D:getlastmodified>
          <D:resourcetype/>
        </D:prop>
        <D:status>HTTP/1.1 200 OK</D:status>
      </D:propstat>
    </D:response>
    <D:response>
      <D:href>/dav/spaces/abc%24def/Obsidian%20Vault/Chess/flashcards/notes.txt</D:href>
      <D:propstat>
        <D:prop>
          <D:getetag>"txt-etag"</D:getetag>
          <D:resourcetype/>
        </D:prop>
        <D:status>HTTP/1.1 200 OK</D:status>
      </D:propstat>
    </D:response>
  </D:multistatus>`;

  const entries = parsePropfind(xml, "https://cloud.faryad.top/dav/spaces/abc$def/Obsidian Vault/Chess/flashcards");
  assert.deepEqual(entries, [
    { name: "chess puzzle 3127738.md", version: '"etag-1"' },
    { name: "A & B.md", version: "Sat, 12 Dec 2026 08:00:00 GMT" },
  ]);
});

test("createStore chooses WebDAV over local and validates required config", () => {
  const dav = createStore({
    WEBDAV_URL: "https://cloud.faryad.top/dav/spaces/a$b/flashcards",
    WEBDAV_USER: "diaco",
    WEBDAV_TOKEN: "secret",
    CARDS_DIR: "/cards",
  });
  assert.equal(dav.type, "webdav");

  const davWithPassword = createStore({
    WEBDAV_URL: "https://cloud.faryad.top/dav/spaces/a$b/flashcards",
    WEBDAV_USER: "diaco",
    WEBDAV_PASSWORD: "secret",
  });
  assert.equal(davWithPassword.type, "webdav");

  const local = createStore({ CARDS_DIR: "/tmp/cards" });
  assert.equal(local.type, "local");

  assert.throws(() => createStore({}), /WEBDAV_URL or CARDS_DIR/);
  assert.throws(
    () => createStore({ WEBDAV_URL: "https://cloud.faryad.top/dav/spaces/a$b/flashcards", WEBDAV_USER: "diaco" }),
    /WEBDAV_TOKEN/,
  );
});

test("local store lists, reads, writes, handles trailing slash, and blocks traversal", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lithium-local-"));
  try {
    writeFileSync(join(dir, "chess puzzle 1.md"), SAMPLE_CARD, "utf8");
    writeFileSync(join(dir, "ignore.txt"), "hello", "utf8");

    const store = createLocalStore(`${dir}/`);
    const list = await store.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].name, "chess puzzle 1.md");
    assert.ok(list[0].version.length > 0);

    const content = await store.read("chess puzzle 1.md");
    assert.equal(content, SAMPLE_CARD);

    const updated = `${SAMPLE_CARD}<!--SR:!2026-12-15,4,270-->\n`;
    const written = await store.write("chess puzzle 1.md", updated);
    assert.ok(written.version.length > 0);
    assert.equal(await store.read("chess puzzle 1.md"), updated);

    await assert.rejects(() => store.read("../outside.md"), /Invalid card filename/);
    await assert.rejects(() => store.write("sub/file.md", "x"), /Invalid card filename/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("WebDAV store authenticates, reads, writes, and integrates with HTTP API caching", async () => {
  const expectedAuth = `Basic ${Buffer.from("diaco:app-token-123").toString("base64")}`;
  const dav = await startMockWebdav(
    {
      "chess puzzle 3127738.md": SAMPLE_CARD,
      "chess puzzle 42.md": SECOND_CARD,
      "README.txt": "ignored",
    },
    { expectedAuth },
  );

  const store = createWebdavStore({
    url: dav.url,
    user: "diaco",
    token: "app-token-123",
  });

  const appServer = createServer(createHandler(store));
  await new Promise((resolve) => appServer.listen(0, "127.0.0.1", resolve));
  const appUrl = `http://127.0.0.1:${appServer.address().port}`;

  try {
    // First load: 1 PROPFIND + 2 GETs
    const res1 = await fetch(`${appUrl}/api/puzzles`);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.puzzles.length, 2);
    assert.equal(dav.counts.PROPFIND, 1);
    assert.equal(dav.counts.GET, 2);

    // Second load with unchanged ETags: 1 PROPFIND + 0 extra GETs
    const res2 = await fetch(`${appUrl}/api/puzzles`);
    assert.equal(res2.status, 200);
    assert.equal(dav.counts.PROPFIND, 2);
    assert.equal(dav.counts.GET, 2);

    // Review puzzle 3127738: reads latest file and writes updated markdown via WebDAV PUT
    const reviewRes = await fetch(`${appUrl}/api/puzzles/3127738/review`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ response: "good" }),
    });
    assert.equal(reviewRes.status, 200);
    const reviewBody = await reviewRes.json();
    assert.equal(reviewBody.open, false);
    assert.equal(dav.counts.PUT, 1);
    assert.equal(dav.lastPutHeaders["content-type"], "text/markdown; charset=utf-8");

    const savedOnServer = dav.files.get("chess puzzle 3127738.md").content;
    assert.match(savedOnServer, /<!--SR:!\d{4}-\d{2}-\d{2},3,250-->/);

    // Subsequent list uses the ETag returned by PUT: 0 extra GETs
    const getsAfterReview = dav.counts.GET;
    const res3 = await fetch(`${appUrl}/api/puzzles`);
    const body3 = await res3.json();
    const updatedPuzzle = body3.puzzles.find((p) => p.id === "3127738");
    assert.equal(updatedPuzzle.open, false);
    assert.equal(updatedPuzzle.due, reviewBody.schedule.due);
    assert.equal(dav.counts.GET, getsAfterReview);

    // External edit on OpenCloud changes one file's ETag: only that 1 file is re-fetched
    dav.setFile("chess puzzle 42.md", `${SECOND_CARD.replace("2026-12-01", "2027-01-01")}`);
    const res4 = await fetch(`${appUrl}/api/puzzles`);
    const body4 = await res4.json();
    assert.equal(body4.puzzles.find((p) => p.id === "42").due, "2027-01-01");
    assert.equal(dav.counts.GET, getsAfterReview + 1);

    // Health endpoint reports puzzle count
    const healthRes = await fetch(`${appUrl}/api/health`);
    assert.deepEqual(await healthRes.json(), { ok: true, puzzles: 2 });

    // Path traversal is rejected by WebDAV store
    await assert.rejects(() => store.read("../secret.md"), /Invalid card filename/);
  } finally {
    await new Promise((done) => appServer.close(done));
    await dav.close();
  }
});
