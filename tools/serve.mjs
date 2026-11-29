// Enkel lokal webserver for utvikling (ES-moduler og fetch fungerer ikke fra file://).
// Bruk: node tools/serve.mjs [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const rot = resolve(import.meta.dirname, "..");
const port = +(process.argv[2] ?? 8080);
const typer = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg" };

createServer(async (req, res) => {
  let sti = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (sti.endsWith("/")) sti += "index.html";
  const fil = normalize(join(rot, sti));
  if (!fil.startsWith(rot)) { res.writeHead(403).end(); return; }
  try {
    const data = await readFile(fil);
    res.writeHead(200, { "Content-Type": (typer[extname(fil)] ?? "application/octet-stream") + "; charset=utf-8", "Cache-Control": "no-store" });
    res.end(data);
  } catch { res.writeHead(404).end("Ikke funnet"); }
}).listen(port, () => console.log(`MGØY: http://localhost:${port}`));
