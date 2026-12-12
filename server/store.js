import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";

const PROPFIND_BODY = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:getetag/>
    <d:getlastmodified/>
    <d:resourcetype/>
  </d:prop>
</d:propfind>`;

const REQUEST_TIMEOUT_MS = 15000;

function isSafeFilename(name) {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("\0") &&
    name !== "." &&
    name !== ".."
  );
}

function decodeXmlEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (match, entity) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

function matchTag(xml, localName) {
  const re = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${localName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z_][\\w.-]*:)?${localName}>`);
  const match = xml.match(re);
  return match ? match[1] : null;
}

function matchAllTags(xml, localName) {
  const re = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${localName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z_][\\w.-]*:)?${localName}>`, "g");
  return [...xml.matchAll(re)].map((match) => match[1]);
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizePathForCompare(pathname) {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed
    .split("/")
    .map((segment) => safeDecode(segment))
    .join("/");
}

export function parsePropfind(xml, baseUrl) {
  const base = new URL(baseUrl);
  let basePath = normalizePathForCompare(base.pathname);
  const responses = [];

  for (const responseXml of matchAllTags(xml, "response")) {
    const rawHref = matchTag(responseXml, "href");
    if (!rawHref) continue;

    const href = decodeXmlEntities(rawHref.trim());
    let itemUrl;
    try {
      itemUrl = new URL(href, base);
    } catch {
      continue;
    }

    const propstats = matchAllTags(responseXml, "propstat");
    const okPropstats = propstats.filter((ps) => {
      const status = matchTag(ps, "status");
      return !status || /\b200\b/.test(status);
    });
    const propXml = (okPropstats.length ? okPropstats : [responseXml]).join("\n");

    const resourceType = matchTag(propXml, "resourcetype") || "";
    const isCollection = /<(?:[A-Za-z_][\w.-]*:)?collection\b/.test(resourceType) || itemUrl.pathname.endsWith("/");
    responses.push({ itemUrl, propXml, isCollection });
  }

  // Prefer the root collection's own href if the server canonicalized the path prefix.
  const rootResponse = responses.find(
    (entry) => entry.isCollection && normalizePathForCompare(entry.itemUrl.pathname).toLowerCase() === basePath.toLowerCase(),
  );
  if (rootResponse) {
    basePath = normalizePathForCompare(rootResponse.itemUrl.pathname);
  }

  const entries = [];
  for (const { itemUrl, propXml, isCollection } of responses) {
    if (isCollection) continue;

    const itemPath = normalizePathForCompare(itemUrl.pathname);
    if (itemPath === basePath) continue;

    const rawSegments = itemUrl.pathname.split("/").filter(Boolean);
    if (!rawSegments.length) continue;

    const parentPath = normalizePathForCompare(itemUrl.pathname.slice(0, itemUrl.pathname.lastIndexOf("/")));
    if (parentPath !== basePath) continue;

    const name = safeDecode(rawSegments.at(-1));
    if (!isSafeFilename(name) || !name.endsWith(".md")) continue;

    const rawEtag = matchTag(propXml, "getetag");
    const rawLastMod = matchTag(propXml, "getlastmodified");
    const version = rawEtag
      ? decodeXmlEntities(rawEtag.trim())
      : rawLastMod
        ? decodeXmlEntities(rawLastMod.trim())
        : "";

    entries.push({ name, version });
  }

  return entries;
}

export function createLocalStore(cardsDir) {
  const rootDir = resolve(cardsDir);
  const rootPrefix = rootDir.endsWith(sep) ? rootDir : rootDir + sep;

  function resolveFile(name) {
    if (!isSafeFilename(name)) return null;
    const file = join(rootDir, name);
    if (!file.startsWith(rootPrefix)) return null;
    return file;
  }

  return {
    type: "local",
    async list() {
      const names = readdirSync(rootDir).filter((name) => name.endsWith(".md"));
      const entries = [];
      for (const name of names) {
        const file = resolveFile(name);
        if (!file) continue;
        const stat = statSync(file);
        if (!stat.isFile()) continue;
        entries.push({ name, version: String(stat.mtimeMs) });
      }
      return entries;
    },
    async read(name) {
      const file = resolveFile(name);
      if (!file) throw new Error(`Invalid card filename: ${name}`);
      return readFileSync(file, "utf8");
    },
    async write(name, content) {
      const file = resolveFile(name);
      if (!file) throw new Error(`Invalid card filename: ${name}`);
      writeFileSync(file, content, "utf8");
      const stat = statSync(file);
      return { version: String(stat.mtimeMs) };
    },
  };
}

export function createWebdavStore({ url, user = "", token = "", timeoutMs = REQUEST_TIMEOUT_MS }) {
  const baseUrl = new URL(url);
  if (!baseUrl.pathname.endsWith("/")) {
    baseUrl.pathname += "/";
  }

  const authHeaders = {};
  if (user && token) {
    const encoded = Buffer.from(`${user}:${token}`, "utf8").toString("base64");
    authHeaders.authorization = `Basic ${encoded}`;
  } else if (token) {
    authHeaders.authorization = `Bearer ${token}`;
  }

  function fileUrl(name) {
    if (!isSafeFilename(name)) throw new Error(`Invalid card filename: ${name}`);
    return new URL(encodeURIComponent(name), baseUrl);
  }

  async function request(targetUrl, options = {}) {
    return fetch(targetUrl, {
      ...options,
      headers: {
        ...authHeaders,
        ...options.headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  return {
    type: "webdav",
    async list() {
      const res = await request(baseUrl, {
        method: "PROPFIND",
        headers: {
          depth: "1",
          "content-type": "application/xml; charset=utf-8",
        },
        body: PROPFIND_BODY,
      });
      if (!res.ok) {
        throw new Error(`WebDAV PROPFIND failed: ${res.status} ${res.statusText}`);
      }
      const xml = await res.text();
      return parsePropfind(xml, res.url || baseUrl);
    },
    async read(name) {
      const res = await request(fileUrl(name), {
        method: "GET",
        headers: {
          "cache-control": "no-cache",
        },
      });
      if (!res.ok) {
        throw new Error(`WebDAV GET ${name} failed: ${res.status} ${res.statusText}`);
      }
      return res.text();
    },
    async write(name, content) {
      const res = await request(fileUrl(name), {
        method: "PUT",
        headers: {
          "content-type": "text/markdown; charset=utf-8",
        },
        body: content,
      });
      if (!res.ok) {
        const detail = (await res.text().catch(() => "")).slice(0, 200);
        throw new Error(`WebDAV PUT ${name} failed: ${res.status} ${res.statusText}${detail ? `: ${detail}` : ""}`);
      }
      return { version: (res.headers.get("etag") || res.headers.get("oc-etag") || "").trim() };
    },
  };
}

export function createStore(env = process.env) {
  const webdavUrl = (env.WEBDAV_URL || "").trim();
  if (webdavUrl) {
    const user = (env.WEBDAV_USER || "").trim();
    const token = (env.WEBDAV_TOKEN || env.WEBDAV_PASSWORD || "").trim();
    if (user && !token) {
      throw new Error("WEBDAV_TOKEN (or WEBDAV_PASSWORD) is required when WEBDAV_USER is set");
    }
    return createWebdavStore({ url: webdavUrl, user, token });
  }
  const cardsDir = (env.CARDS_DIR || "").trim();
  if (cardsDir) {
    return createLocalStore(cardsDir);
  }
  throw new Error("Either WEBDAV_URL or CARDS_DIR is required");
}
