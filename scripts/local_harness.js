#!/usr/bin/env node
// Local test harness for the prototype with the REAL multiplayer backend.
// Serves prototype/public statically and proxies /api/mp to the deployed
// Vercel endpoint, so diagnostics can run the LOCAL (fixed) mod against the
// production netcode: MP_BASE=http://localhost:8788 python3 scripts/...
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 8788);
const PUB = path.join(__dirname, "..", "prototype", "public");
const UP = new URL(process.env.MP_UPSTREAM || "https://prototype-five-pi-32.vercel.app");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".bin": "application/octet-stream", ".glb": "model/gltf-binary",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".ico": "image/x-icon",
};

function proxy(req, res) {
  const url = UP.origin + req.url;
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    const headers = { "content-type": req.headers["content-type"] || "application/json" };
    if (body.length) headers["content-length"] = body.length;
    const up = (UP.protocol === "https:" ? https : http).request(url, { method: req.method, headers }, (r) => {
      res.writeHead(r.statusCode, { "content-type": r.headers["content-type"] || "application/json" });
      r.pipe(res);
    });
    up.on("error", (e) => { res.writeHead(502); res.end(JSON.stringify({ error: String(e) })); });
    if (body.length) up.write(body);
    up.end();
  });
}

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/api/")) return proxy(req, res);
  let p = decodeURIComponent(u.pathname);
  if (p === "/" || p === "") p = "/index.html";
  const file = path.join(PUB, path.normalize(p).replace(/^([.][.][/\\])+/, ""));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("not found: " + p); }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
}).listen(PORT, () => console.log(`harness on http://localhost:${PORT} (api -> ${UP.origin})`));
