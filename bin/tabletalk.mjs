#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decide, llmStatus } from "../server/llm.mjs";
import { isLocalOrigin } from "../server/origin.mjs";
import { resolveStaticPath } from "../server/paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

const port = Number(arg("--port", process.env.PORT || "4173"));
const host = arg("--host", "127.0.0.1");

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 200_000) {
        reject(new Error("Body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url || "/", `http://${host}`);
  } catch {
    send(res, 400, "Bad request");
    return;
  }
  if (url.pathname === "/api/status" && req.method === "GET") {
    send(res, 200, JSON.stringify(llmStatus()), { "content-type": "application/json; charset=utf-8" });
    return;
  }
  if (url.pathname === "/api/decide" && req.method === "POST") {
    if (!isLocalOrigin(req.headers.origin)) {
      send(res, 403, JSON.stringify({ error: "Decision requests must come from the local Tabletalk page." }), {
        "content-type": "application/json; charset=utf-8",
      });
      return;
    }
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const action = await decide(body);
      send(res, 200, JSON.stringify(action), { "content-type": "application/json; charset=utf-8" });
    } catch {
      send(res, 400, JSON.stringify({ error: "Could not read the decision request." }), {
        "content-type": "application/json; charset=utf-8",
      });
    }
    return;
  }

  if (!fs.existsSync(dist)) {
    send(res, 503, "Tabletalk is not built yet. Run npm run build, then npm start.");
    return;
  }

  let relative;
  try {
    relative = decodeURIComponent(url.pathname);
  } catch {
    send(res, 400, "Bad request");
    return;
  }
  const file = resolveStaticPath(dist, relative);
  if (!file) {
    send(res, 403, "Forbidden");
    return;
  }
  fs.readFile(file, (error, data) => {
    if (error) {
      fs.readFile(path.join(dist, "index.html"), (fallbackError, html) => {
        if (fallbackError) send(res, 404, "Not found");
        else send(res, 200, html, { "content-type": "text/html; charset=utf-8" });
      });
      return;
    }
    send(res, 200, data, { "content-type": types[path.extname(file)] || "application/octet-stream" });
  });
});

server.listen(port, host, () => {
  const address = server.address();
  const actual = typeof address === "object" && address ? address.port : port;
  console.log(`Tabletalk is on http://${host}:${actual}`);
  console.log(`Watch a match: http://${host}:${actual}/?seed=42`);
});
