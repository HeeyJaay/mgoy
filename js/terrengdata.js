// Terrengdata rundt kamerastedet: høyde, skog og bygninger.
//
// Kilder (hentes fra nettet når brukeren ber om det, og lagres i nettleseren):
//   høyde      – Mapzen/AWS «Terrarium»-fliser (åpne høydedata, ca. 10 m oppløsning i Norge)
//   skog, hus  – OpenStreetMap via Overpass API (polygoner med høyde fra tagger, ellers antatt)
//
// Alt lagres i ENU-koordinater (ø = meter mot øst, n = meter mot nord, origo = kamerastedet) og roteres til
// simulatorens lokale koordinater (x = side, z = framover) med kompassretningen til klokka 12 (settRetning).
// Høyder oppgis i forhold til bakken ved kamerastedet, slik at «y = 0» er der observatøren ligger.

const RAD = Math.PI / 180;
const M_PER_GRAD = 111320;
const NØKKEL = "mgoy.terrengdata";
const FLISE_ZOOM = 13;
const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const BUCKET = 60; // m: oppdeling av hindringer for rask oppslag
const R_JORD = 6371000, REFRAKSJON = 0.13;

export class Terrengmodell {
  /**
   * lat/lon = kamerasted, radius (m), celle (m), høyder = Float32Array (N×N, rad 0 = nord) i absolutt høyde (m o.h.),
   * hindringer = [{t: "skog"|"bygg", h, p: [[ø, n], …]}]
   */
  constructor({ lat, lon, radius, celle, høyder, hindringer = [], kilde = {} }) {
    this.lat = lat; this.lon = lon; this.radius = radius; this.celle = celle;
    this.N = Math.round(2 * radius / celle) + 1;
    this.høyder = høyder;
    this.hindringer = hindringer;
    this.kilde = kilde;
    this.retning = 0;
    this.kos = 1; this.sin = 0;
    this.h0 = this.absHøyde(0, 0);
    this.bygIndeks();
  }

  settRetning(grader) {
    this.retning = grader;
    this.kos = Math.cos(grader * RAD); this.sin = Math.sin(grader * RAD);
  }

  /** Absolutt høyde (m o.h.) i ENU-punktet (ø, n), bilineært. Utenfor modellen: nærmeste kant. */
  absHøyde(ø, n) {
    const N = this.N, m = (N - 1) / 2;
    let fi = ø / this.celle + m, fj = m - n / this.celle;
    fi = Math.max(0, Math.min(N - 1.001, fi)); fj = Math.max(0, Math.min(N - 1.001, fj));
    const i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j, H = this.høyder;
    const k = j * N + i;
    return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + N] * (1 - a) + H[k + N + 1] * a) * b;
  }

  /** Lokale meter (x = side, z = framover) -> ENU. */
  tilENU(x, z) { return [x * this.kos + z * this.sin, -x * this.sin + z * this.kos]; }
  fraENU(ø, n) { return [ø * this.kos - n * this.sin, ø * this.sin + n * this.kos]; }

  /** Bakkens høyde (m) i lokale (x, z) over bakken ved kamerastedet. */
  høyde(x, z) {
    const [ø, n] = this.tilENU(x, z);
    return this.absHøyde(ø, n) - this.h0;
  }

  /** Høyden (m) på det som står på bakken i lokale (x, z): hus og skog. 0 hvis ingenting. */
  hindring(x, z) {
    if (!this.hindringer.length) return 0;
    const [ø, n] = this.tilENU(x, z);
    const liste = this.bøtter.get(this.bøtteNøkkel(ø, n));
    if (!liste) return 0;
    let maks = 0;
    for (const i of liste) {
      const q = this.hindringer[i];
      if (q.h > maks && ø >= q.min[0] && ø <= q.maks[0] && n >= q.min[1] && n <= q.maks[1] && punktIPolygon(ø, n, q.p)) maks = q.h;
    }
    return maks;
  }

  /** Overflaten (bakke + hus/skog) i lokale (x, z). */
  overflate(x, z) { return this.høyde(x, z) + this.hindring(x, z); }

  bøtteNøkkel(ø, n) { return Math.floor(ø / BUCKET) * 100000 + Math.floor(n / BUCKET); }
  bygIndeks() {
    this.bøtter = new Map();
    this.hindringer.forEach((q, i) => {
      q.min = [Infinity, Infinity]; q.maks = [-Infinity, -Infinity];
      for (const [ø, n] of q.p) { q.min[0] = Math.min(q.min[0], ø); q.min[1] = Math.min(q.min[1], n); q.maks[0] = Math.max(q.maks[0], ø); q.maks[1] = Math.max(q.maks[1], n); }
      for (let a = Math.floor(q.min[0] / BUCKET); a <= Math.floor(q.maks[0] / BUCKET); a++)
        for (let b = Math.floor(q.min[1] / BUCKET); b <= Math.floor(q.maks[1] / BUCKET); b++) {
          const k = a * 100000 + b;
          if (!this.bøtter.has(k)) this.bøtter.set(k, []);
          this.bøtter.get(k).push(i);
        }
    });
  }

  /**
   * Høydevinkelen (rad) til horisonten/silhuetten i lokal retning θ (rad, + = høyre for klokka 12), sett fra
   * øyet på høyde kamH over bakken. Tar med jordkrumning. Aldri lavere enn den flate horisonten (0).
   */
  silhuett(θ, kamH, { medHindringer = true } = {}) {
    const sx = Math.sin(θ), sz = Math.cos(θ);
    let maks = 0;
    for (let d = 15, steg = 8; d <= this.radius; d += steg, steg = Math.min(30, steg * 1.03)) {
      const x = sx * d, z = sz * d;
      const høyde = medHindringer ? this.overflate(x, z) : this.høyde(x, z);
      const a = Math.atan2(høyde - kamH - d * d / (2 * R_JORD) * (1 - REFRAKSJON), d);
      if (a > maks) maks = a;
    }
    return maks;
  }

  /** Antall hus og skogflater. */
  get antall() {
    let h = 0, s = 0;
    for (const q of this.hindringer) q.t === "bygg" ? h++ : s++;
    return { bygg: h, skog: s };
  }

  /** Høydeforskjell (min, maks) i modellen i meter. */
  get høydespenn() {
    let lo = Infinity, hi = -Infinity;
    for (const v of this.høyder) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return [lo - this.h0, hi - this.h0];
  }

  /**
   * Bilde av terrenget sett ovenfra (nord opp), 5 m per piksel: skygge for relieff, skog, bygninger og vann.
   * Brukes i skissen. Returnerer {lerret, meterPerPiksel}.
   */
  skisseBilde() {
    if (this._skisse) return this._skisse;
    const mpp = 5, W = Math.round(2 * this.radius / mpp) + 1;
    const c = document.createElement("canvas"); c.width = c.height = W;
    const g = c.getContext("2d"), bilde = g.createImageData(W, W), d = bilde.data;
    const m = (W - 1) / 2, [lo, hi] = this.høydespenn;
    const sol = [-0.6, 0.6, 0.55]; // lys fra nordvest, oppe
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const ø = (i - m) * mpp, n = (m - j) * mpp;
      const z = this.absHøyde(ø, n), zx = this.absHøyde(ø + 8, n) - this.absHøyde(ø - 8, n), zn = this.absHøyde(ø, n + 8) - this.absHøyde(ø, n - 8);
      const nl = Math.hypot(zx / 16, zn / 16, 1), nx = -zx / 16 / nl, ny = -zn / 16 / nl, nz = 1 / nl;
      const lys = Math.max(0.25, Math.min(1.15, nx * sol[0] + ny * sol[1] + nz * sol[2]) * 1.15);
      const t = hi > lo ? (z - this.h0 - lo) / (hi - lo) : 0.5;
      const r = (150 + 70 * t) * lys, gr = (175 + 40 * t) * lys, b = (120 + 70 * t) * lys;
      const k = (j * W + i) * 4;
      d[k] = r; d[k + 1] = gr; d[k + 2] = b; d[k + 3] = 255;
    }
    g.putImageData(bilde, 0, 0);
    const bane = (p) => { g.beginPath(); p.forEach(([ø, n], i) => { const x = ø / mpp + m, y = m - n / mpp; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
    for (const q of this.hindringer) if (q.t === "skog") { bane(q.p); g.fillStyle = "rgba(40,95,45,.55)"; g.fill(); }
    for (const q of this.hindringer) if (q.t === "bygg") { bane(q.p); g.fillStyle = "#4a4a48"; g.fill(); g.strokeStyle = "#111"; g.lineWidth = 0.6; g.stroke(); }
    return (this._skisse = { lerret: c, meterPerPiksel: mpp, N: W });
  }

  // --- lagring ---
  tilJSON() {
    const H = new Int16Array(this.høyder.length);
    for (let i = 0; i < H.length; i++) H[i] = Math.round(this.høyder[i] * 10);
    return {
      v: 1, lat: this.lat, lon: this.lon, radius: this.radius, celle: this.celle, kilde: this.kilde,
      høyder: base64(new Uint8Array(H.buffer)),
      hindringer: this.hindringer.map((q) => ({ t: q.t, h: q.h, p: q.p.map(([a, b]) => [Math.round(a * 10) / 10, Math.round(b * 10) / 10]) })),
    };
  }
  static fraJSON(d) {
    if (!d || d.v !== 1) return null;
    const b = fraBase64(d.høyder), H16 = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1);
    const høyder = new Float32Array(H16.length);
    for (let i = 0; i < H16.length; i++) høyder[i] = H16[i] / 10;
    return new Terrengmodell({ ...d, høyder });
  }
  lagre(id) { try { localStorage.setItem(`${NØKKEL}.${id}`, JSON.stringify(this.tilJSON())); return true; } catch { return false; } }
  static hent(id) {
    try { return Terrengmodell.fraJSON(JSON.parse(localStorage.getItem(`${NØKKEL}.${id}`))); } catch { return null; }
  }
  static slett(id) { try { localStorage.removeItem(`${NØKKEL}.${id}`); } catch {} }
}

function punktIPolygon(x, y, p) {
  let inne = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inne = !inne;
  }
  return inne;
}
function base64(bytes) {
  let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fraBase64(t) { const s = atob(t), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }

// ---------------------------------------------------------------------------------------------
// Henting

/**
 * Hent terrengdata rundt (lat, lon). framdrift(tekst) kalles underveis. Høyde er påkrevd; skog og bygninger er
 * valgfrie (mangler Overpass, får man bare høyde). Kaster feil bare hvis høydedata ikke kan hentes.
 */
export async function hentTerreng(lat, lon, { radius = 1500, celle = 15, framdrift = () => {}, medHindringer = true } = {}) {
  framdrift("Henter høydedata …");
  const høyder = await hentHøyder(lat, lon, radius, celle);
  let hindringer = [], hindringerFeil = null;
  if (medHindringer) {
    framdrift("Henter skog og bygninger …");
    try { hindringer = await hentHindringer(lat, lon, radius); }
    catch (e) { hindringerFeil = String(e.message ?? e); }
  }
  return new Terrengmodell({ lat, lon, radius, celle, høyder, hindringer, kilde: { hentet: Date.now(), hindringerFeil } });
}

function flisKoordinat(lat, lon, z) {
  const n = 2 ** z, s = Math.sin(lat * RAD);
  return { x: (lon + 180) / 360 * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

function lastBilde(url, ms = 20000) {
  return new Promise((ok, feil) => {
    const im = new Image(); im.crossOrigin = "anonymous";
    const t = setTimeout(() => { im.src = ""; feil(new Error("Tidsavbrudd ved henting av høydedata")); }, ms);
    im.onload = () => { clearTimeout(t); ok(im); };
    im.onerror = () => { clearTimeout(t); feil(new Error("Klarte ikke å hente høydedata")); };
    im.src = url;
  });
}

async function hentHøyder(lat, lon, radius, celle) {
  const N = Math.round(2 * radius / celle) + 1, m = (N - 1) / 2, z = FLISE_ZOOM;
  const dLat = radius * 1.1 / M_PER_GRAD, dLon = radius * 1.1 / (M_PER_GRAD * Math.cos(lat * RAD));
  const a = flisKoordinat(lat + dLat, lon - dLon, z), b = flisKoordinat(lat - dLat, lon + dLon, z);
  const x0 = Math.floor(a.x), x1 = Math.floor(b.x), y0 = Math.floor(a.y), y1 = Math.floor(b.y);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 16) throw new Error("For stort område");
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
  const mosaikk = new Float32Array(W * H), tmp = document.createElement("canvas");
  tmp.width = tmp.height = 256;
  const tg = tmp.getContext("2d", { willReadFrequently: true });
  const jobber = [];
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    jobber.push(lastBilde(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`).then((im) => ({ tx, ty, im })));
  }
  for (const { tx, ty, im } of await Promise.all(jobber)) {
    tg.clearRect(0, 0, 256, 256); tg.drawImage(im, 0, 0);
    const px = tg.getImageData(0, 0, 256, 256).data;
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
      const k = (j * 256 + i) * 4;
      mosaikk[((ty - y0) * 256 + j) * W + (tx - x0) * 256 + i] = px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
    }
  }
  const ut = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const n = (m - j) * celle, ø = (i - m) * celle;
    const f = flisKoordinat(lat + n / M_PER_GRAD, lon + ø / (M_PER_GRAD * Math.cos(lat * RAD)), z);
    const fx = Math.max(0, Math.min(W - 1.001, (f.x - x0) * 256 - 0.5)), fy = Math.max(0, Math.min(H - 1.001, (f.y - y0) * 256 - 0.5));
    const ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, k = iy * W + ix;
    ut[j * N + i] = (mosaikk[k] * (1 - u) + mosaikk[k + 1] * u) * (1 - v) + (mosaikk[k + W] * (1 - u) + mosaikk[k + W + 1] * u) * v;
  }
  return ut;
}

async function hentHindringer(lat, lon, radius) {
  const dLat = radius * 1.05 / M_PER_GRAD, dLon = radius * 1.05 / (M_PER_GRAD * Math.cos(lat * RAD));
  const bb = `${lat - dLat},${lon - dLon},${lat + dLat},${lon + dLon}`;
  const q = `[out:json][timeout:25];(way["building"](${bb});way["natural"="wood"](${bb});way["landuse"="forest"](${bb});` +
    `relation["natural"="wood"](${bb});relation["landuse"="forest"](${bb}););out geom tags;`;
  let siste = null;
  for (const url of OVERPASS) {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 28000);
    try {
      const svar = await fetch(`${url}?data=${encodeURIComponent(q)}`, { signal: ctrl.signal });
      if (!svar.ok) throw new Error(`Overpass ${svar.status}`);
      return tilHindringer(await svar.json(), lat, lon, radius);
    } catch (e) { siste = e; } finally { clearTimeout(t); }
  }
  throw new Error(`Fikk ikke tak i skog og bygninger (${siste?.message ?? "ukjent feil"})`);
}

function tilHindringer(data, lat, lon, radius) {
  const kos = Math.cos(lat * RAD), ut = [];
  const ring = (geom) => {
    const p = []; let sist = null;
    for (const g of geom) {
      const q = [(g.lon - lon) * M_PER_GRAD * kos, (g.lat - lat) * M_PER_GRAD];
      if (!sist || Math.hypot(q[0] - sist[0], q[1] - sist[1]) >= 3) { p.push(q); sist = q; }
    }
    return p.length >= 3 ? p : null;
  };
  const lagre = (t, h, p) => {
    if (!p || p.every(([a, b]) => Math.abs(a) > radius * 1.3 || Math.abs(b) > radius * 1.3)) return; // helt utenfor modellen
    ut.push({ t, h, p });
  };
  const tall = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
  for (const e of data.elements ?? []) {
    const tg = e.tags ?? {}, bygg = !!tg.building;
    const h = bygg ? (tall(tg.height) ?? (tall(tg["building:levels"]) != null ? tall(tg["building:levels"]) * 3 + 1 : 7)) : (tall(tg.height) ?? 15);
    if (e.type === "way" && e.geometry) lagre(bygg ? "bygg" : "skog", h, ring(e.geometry));
    else if (e.type === "relation") {
      for (const mem of e.members ?? []) if (mem.role === "outer" && mem.geometry) {
        const p = ring(mem.geometry);
        // Delte ytterringer er ikke sluttet – hopp over, de gir en feil flate
        const f = mem.geometry[0], l = mem.geometry.at(-1);
        if (p && Math.abs(f.lat - l.lat) < 1e-7 && Math.abs(f.lon - l.lon) < 1e-7) lagre("skog", h, p);
      }
    }
  }
  // Begrens størrelsen på lagringen
  let punkter = ut.reduce((s, q) => s + q.p.length, 0);
  if (punkter > 40000) { ut.sort((a, b) => (a.t === "bygg" ? 0 : 1) - (b.t === "bygg" ? 0 : 1)); while (punkter > 40000) punkter -= ut.pop().p.length; }
  return ut;
}
