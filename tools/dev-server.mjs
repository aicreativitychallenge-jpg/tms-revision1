// Local test server: serves /site and runs the API with a local folder for data.
// Usage:  TEACHER_PASSWORD=test node tools/dev-server.mjs   then open http://localhost:8888
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.LOCAL_STORE_DIR ||= path.join(root, ".local-data");
process.env.TEACHER_PASSWORD ||= "test";
const { default: api } = await import(path.join(root, "netlify/functions/api.mjs"));
const PORT = Number(process.env.PORT || 8888);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname.startsWith("/api/")) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await api(new Request(url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  let p = path.join(root, "site", decodeURIComponent(url.pathname));
  if (!p.startsWith(path.join(root, "site"))) { res.writeHead(403); return res.end(); }
  try {
    if ((await fs.stat(p)).isDirectory()) p = path.join(p, "index.html");
    res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream" });
    res.end(await fs.readFile(p));
  } catch { res.writeHead(404); res.end("Not found"); }
}).listen(PORT, () => console.log(`TMS dev server on http://localhost:${PORT}  (teacher password: ${process.env.TEACHER_PASSWORD})`));
