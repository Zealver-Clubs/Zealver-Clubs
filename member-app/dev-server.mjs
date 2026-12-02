// Runs the member app on this computer: node dev-server.mjs  → http://localhost:4321
// Serves public/ and the api/ functions the same way Vercel does. Reads settings from .env.local if present.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const envFile = process.env.ENV_FILE || path.join(dir, ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
const port = Number(process.env.PORT || 4321);

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (url.pathname.startsWith("/api/")) {
      const name = url.pathname.slice(5).replace(/[^a-z-]/g, "");
      const file = path.join(dir, "api", name + ".js");
      if (!fs.existsSync(file)) { res.statusCode = 404; return res.end("not found"); }
      const mod = await import(pathToFileURL(file).href);
      return await mod.default(req, res);
    }
    let file = path.join(dir, "public", decodeURIComponent(url.pathname));
    if (!file.startsWith(path.join(dir, "public"))) { res.statusCode = 403; return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) file = path.join(dir, "public", "index.html");
    res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e); res.statusCode = 500; res.end("error");
  }
}).listen(port, () => console.log(`Zealver member app: http://localhost:${port}  (${process.env.ZOHO_REFRESH_TOKEN ? "Zoho: " + (process.env.ZOHO_API_BASE || "sandbox") : "demo mode"})`));
