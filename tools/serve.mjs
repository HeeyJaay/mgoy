// Enkel lokal webserver for utvikling (ES-moduler og fetch fungerer ikke fra file://).
// Bruk: node tools/serve.mjs [port] [--https]
//
// --https: starter i tillegg en HTTPS-server på port + 363 (8080 -> 8443) med et selvsignert sertifikat,
// så appen kan åpnes fra andre enheter i nettverket, f.eks. Meta Quest-nettleseren (WebXR krever HTTPS).
// Sertifikatet lages med openssl første gang og lagres i tools/sertifikat/ (holdes utenfor git).
// Nettleseren advarer om sertifikatet – godta advarselen én gang. Windows-brannmuren må slippe gjennom porten.
//
// API (bare lokalt – finnes ikke på GitHub Pages, der faller appen tilbake til nettleserlagring):
//   GET /api/forbedringer  -> lista i data/forbedringer.json ([] hvis fila mangler)
//   PUT /api/forbedringer  -> erstatter lista (JSON-array)
import { createServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, resolve } from "node:path";

const rot = resolve(import.meta.dirname, "..");
const argumenter = process.argv.slice(2);
const port = +(argumenter.find((a) => /^\d+$/.test(a)) ?? 8080);
const medHttps = argumenter.includes("--https");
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

async function håndter(req, res) {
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
}

createServer(håndter).listen(port, () => console.log(`MGØY: http://localhost:${port}`));

if (medHttps) {
  const ipLokale = Object.values(networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal).map((n) => n.address);
  const { nøkkel, sertifikat } = await lagSertifikat(ipLokale);
  const httpsPort = port + 363;
  createHttpsServer({ key: nøkkel, cert: sertifikat }, håndter).listen(httpsPort, () => {
    console.log(`MGØY (HTTPS): https://localhost:${httpsPort}`);
    for (const ip of ipLokale) console.log(`  fra Quest/nettbrett: https://${ip}:${httpsPort}`);
  });
}

/** Selvsignert sertifikat for localhost og maskinens IP-adresser (lages på nytt hvis IP-ene endres). */
async function lagSertifikat(ip) {
  const mappe = join(rot, "tools", "sertifikat");
  const nøkkelFil = join(mappe, "nokkel.pem"), sertFil = join(mappe, "sertifikat.pem"), ipFil = join(mappe, "ip.txt");
  const navn = ["localhost", "127.0.0.1", ...ip].join(",");
  if (!existsSync(sertFil) || !existsSync(ipFil) || (await readFile(ipFil, "utf8")) !== navn) {
    await mkdir(mappe, { recursive: true });
    const san = ["DNS:localhost", "IP:127.0.0.1", ...ip.map((a) => `IP:${a}`)].join(",");
    const kandidater = ["openssl", "C:\\Program Files\\Git\\usr\\bin\\openssl.exe", "C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe"];
    let ok = false;
    for (const exe of kandidater) {
      try {
        execFileSync(exe, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "825",
          "-keyout", nøkkelFil, "-out", sertFil, "-subj", "/CN=MGOY lokal", "-addext", `subjectAltName=${san}`], { stdio: "ignore" });
        ok = true; break;
      } catch {}
    }
    if (!ok) { console.error("Fant ikke openssl – installer Git for Windows eller OpenSSL for å bruke --https."); process.exit(1); }
    await writeFile(ipFil, navn, "utf8");
    console.log("Laget nytt selvsignert sertifikat i tools/sertifikat/");
  }
  return { nøkkel: await readFile(nøkkelFil), sertifikat: await readFile(sertFil) };
}
