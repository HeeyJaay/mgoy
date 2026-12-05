// Enkel lokal webserver for utvikling (ES-moduler og fetch fungerer ikke fra file://).
// Bruk: node tools/serve.mjs [port]
//
// API (bare lokalt – finnes ikke på GitHub Pages, der faller appen tilbake til nettleserlagring):
//   GET /api/forbedringer  -> lista i data/forbedringer.json ([] hvis fila mangler)
//   PUT /api/forbedringer  -> erstatter lista (JSON-array)
import { createServer } from "node:http";
import { readFile, writeFile, rename } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const rot = resolve(import.meta.dirname, "..");
const port = +(process.argv[2] ?? 8080);
const FORBEDRINGER = join(rot, "data", "forbedringer.json");
const MAKS_BODY = 1024 * 1024;
const typer = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg" };

const json = (res, status, data) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
};

async function lesBody(req) {
  let størrelse = 0;
  const biter = [];
  for await (const bit of req) {
    størrelse += bit.length;
    if (størrelse > MAKS_BODY) throw new Error("for stor");
    biter.push(bit);
  }
  return Buffer.concat(biter).toString("utf8");
}

async function forbedringerApi(req, res) {
  if (req.method === "GET") {
    try { json(res, 200, JSON.parse(await readFile(FORBEDRINGER, "utf8"))); }
    catch (e) { if (e.code === "ENOENT") json(res, 200, []); else json(res, 500, { feil: String(e.message) }); }
    return;
  }
  if (req.method === "PUT") {
    try {
      const liste = JSON.parse(await lesBody(req));
      if (!Array.isArray(liste) || !liste.every((f) => f && typeof f.id === "string" && typeof f.tekst === "string")) {
        json(res, 400, { feil: "forventet en liste med {id, tekst, …}" });
        return;
      }
      const tmp = `${FORBEDRINGER}.tmp`;
      await writeFile(tmp, JSON.stringify(liste, null, 2) + "\n", "utf8");
      await rename(tmp, FORBEDRINGER);
      json(res, 200, { ok: true, antall: liste.length });
    } catch (e) { json(res, 400, { feil: String(e.message) }); }
    return;
  }
  res.writeHead(405, { Allow: "GET, PUT" }).end();
}

createServer(async (req, res) => {
  let sti = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (sti === "/api/forbedringer") { await forbedringerApi(req, res); return; }
  if (sti.endsWith("/")) sti += "index.html";
  const fil = normalize(join(rot, sti));
  if (!fil.startsWith(rot)) { res.writeHead(403).end(); return; }
  try {
    const data = await readFile(fil);
    res.writeHead(200, { "Content-Type": (typer[extname(fil)] ?? "application/octet-stream") + "; charset=utf-8", "Cache-Control": "no-store" });
    res.end(data);
  } catch { res.writeHead(404).end("Ikke funnet"); }
}).listen(port, () => console.log(`MGØY: http://localhost:${port}`));
