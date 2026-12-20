// Terrengdata rundt kamerastedet: høyde, skog og bygninger.
//
// Kilder (hentes fra nettet når brukeren ber om det, og lagres i nettleseren):
//   høyde      – Kartverkets terrengmodell (DTM 1 m, WCS fra Geonorge, samplet til et 15 m-rutenett).
//                Utenfor Norge, eller hvis Kartverket ikke svarer: Mapzen/AWS «Terrarium»-fliser.
//   skog, hus  – OpenStreetMap via Overpass API (polygoner med høyde fra tagger, ellers antatt). Flere
//                Overpass-servere spørres samtidig, og den første som svarer brukes.
//
// Alt lagres i ENU-koordinater (ø = meter mot øst, n = meter mot nord, origo = kamerastedet) og roteres til
// simulatorens lokale koordinater (x = side, z = framover) med kompassretningen til klokka 12 (settRetning).
// Høyder oppgis i forhold til bakken ved kamerastedet, slik at «y = 0» er der observatøren ligger.

const RAD = Math.PI / 180;
const M_PER_GRAD = 111320;
const NØKKEL = "mgoy.terrengdata";
import { hentData, lagreData, slettData } from "./lager.js";
const FLISE_ZOOM = 13;
const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://z.overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const KARTVERKET_WCS = "https://wcs.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-25833";
/** Skog og bygninger hentes innenfor denne radiusen (m) – lenger ut er det bare høyde. */
export const HINDRING_RADIUS = 1500;
const ER_FLATE = { vann: true, myr: true };
const BUCKET = 60; // m: oppdeling av hindringer for rask oppslag
const R_JORD = 6371000, REFRAKSJON = 0.13;

export class Terrengmodell {
  /**
   * lat/lon = kamerasted, radius (m), celle (m), høyder = Float32Array (N×N, rad 0 = nord) i absolutt høyde (m o.h.),
   * hindringer = [{t: "skog"|"bygg"|"vann"|"myr", h, p: [[ø, n], …]}] (vann og myr er flater på bakken, ikke hindringer)
   */
  constructor({ lat, lon, radius, celle, høyder, hindringer = [], kilde = {} }) {
    this.lat = lat; this.lon = lon; this.radius = radius; this.celle = celle;
    this.N = Math.round(2 * radius / celle) + 1;
    this.høyder = høyder;
    this.osm = hindringer;      // fra OpenStreetMap (lagres med modellen)
    this.egne = [];             // bygg brukeren har lagt inn under Kalibrer ③ (lagres for seg)
    this.hindringer = hindringer.filter((q) => !ER_FLATE[q.t]);
    this.flater = hindringer.filter((q) => ER_FLATE[q.t]); // vann og myr: bestemmer nedslagene
    this.kilde = kilde;
    this.retning = 0;
    this.kos = 1; this.sin = 0;
    this.kø = 0; this.kn = 0;   // kamerastedet i forhold til modellens sentrum (ENU, m)
    this.h0 = this.absHøyde(0, 0);
    this.bygIndeks();
  }

  /**
   * Egne bygg (fra kalibreringen: hjørner i kartet og veggens høyde i bildet). liste = [{t: "bygg", h, p: [[ø, n], …],
   * materiale, navn}] i ENU rundt kamerastedet. De kommer i tillegg til husene fra OpenStreetMap.
   */
  settEgne(liste) {
    this.egne = liste.map((q) => ({ ...q, egen: true }));
    this.hindringer = [...this.osm.filter((q) => !ER_FLATE[q.t]), ...this.egne];
    this._skisse = null;
    this.bygIndeks();
  }

  /** Kamerastedet kan ligge litt utenfor sentrum (posisjonen er justert etter at terrenget ble lastet ned). */
  settKamera(lat, lon) {
    this.kø = (lon - this.lon) * M_PER_GRAD * Math.cos(this.lat * RAD);
    this.kn = (lat - this.lat) * M_PER_GRAD;
    this.h0 = this.absHøyde(this.kø, this.kn);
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
  tilENU(x, z) { return [x * this.kos + z * this.sin + this.kø, -x * this.sin + z * this.kos + this.kn]; }
  fraENU(ø, n) { ø -= this.kø; n -= this.kn; return [ø * this.kos - n * this.sin, ø * this.sin + n * this.kos]; }

  /** Bakkens høyde (m) i lokale (x, z) over bakken ved kamerastedet. */
  høyde(x, z) {
    const [ø, n] = this.tilENU(x, z);
    return this.absHøyde(ø, n) - this.h0;
  }

  /** Høyden (m) på det som står på bakken i lokale (x, z): hus og skog. 0 hvis ingenting. */
  hindring(x, z) { return this.hindringVed(x, z)?.h ?? 0; }

  /** Det høyeste huset/skogflaten i lokale (x, z): {t: "bygg"|"skog", h}, eller null. */
  hindringVed(x, z) {
    if (!this.hindringer.length) return null;
    const [ø, n] = this.tilENU(x, z);
    const liste = this.bøtter.get(this.bøtteNøkkel(ø, n));
    if (!liste) return null;
    let best = null;
    for (const i of liste) {
      const q = this.hindringer[i];
      if ((!best || q.h > best.h) && ø >= q.min[0] && ø <= q.maks[0] && n >= q.min[1] && n <= q.maks[1] && punktIPolygon(ø, n, q.p)) best = q;
    }
    return best;
  }

  /** Overflaten (bakke + hus/skog) i lokale (x, z). */
  overflate(x, z) { return this.høyde(x, z) + this.hindring(x, z); }

  /** Vann eller myr (fra OpenStreetMap) i lokale (x, z): "vann" | "myr" | null. */
  flateVed(x, z) {
    if (!this.flater.length) return null;
    const [ø, n] = this.tilENU(x, z);
    for (const i of this.flatebøtter.get(this.bøtteNøkkel(ø, n)) ?? []) {
      const q = this.flater[i];
      if (ø >= q.min[0] && ø <= q.maks[0] && n >= q.min[1] && n <= q.maks[1] && punktIPolygon(ø, n, q.p)) return q.t;
    }
    return null;
  }

  bøtteNøkkel(ø, n) { return Math.floor(ø / BUCKET) * 100000 + Math.floor(n / BUCKET); }
  bygIndeks() {
    this.bøtter = this.indeks(this.hindringer);
    this.flatebøtter = this.indeks(this.flater ?? []);
  }
  indeks(liste) {
    const bøtter = new Map();
    liste.forEach((q, i) => {
      q.min = [Infinity, Infinity]; q.maks = [-Infinity, -Infinity];
      for (const [ø, n] of q.p) { q.min[0] = Math.min(q.min[0], ø); q.min[1] = Math.min(q.min[1], n); q.maks[0] = Math.max(q.maks[0], ø); q.maks[1] = Math.max(q.maks[1], n); }
      for (let a = Math.floor(q.min[0] / BUCKET); a <= Math.floor(q.maks[0] / BUCKET); a++)
        for (let b = Math.floor(q.min[1] / BUCKET); b <= Math.floor(q.maks[1] / BUCKET); b++) {
          const k = a * 100000 + b;
          if (!bøtter.has(k)) bøtter.set(k, []);
          bøtter.get(k).push(i);
        }
    });
    return bøtter;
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

  /**
   * Som silhuett(), men med punktet som danner horisonten: {a (rad), d (m), ø, n (ENU rundt modellens sentrum),
   * h (m o.h.)}, eller null når horisonten er flat (ingenting over øyehøyde).
   */
  silhuettPunkt(θ, kamH, { medHindringer = false } = {}) {
    const sx = Math.sin(θ), sz = Math.cos(θ);
    let maks = 0, best = null;
    for (let d = 15, steg = 8; d <= this.radius; d += steg, steg = Math.min(30, steg * 1.03)) {
      const x = sx * d, z = sz * d;
      const høyde = medHindringer ? this.overflate(x, z) : this.høyde(x, z);
      const a = Math.atan2(høyde - kamH - d * d / (2 * R_JORD) * (1 - REFRAKSJON), d);
      if (a > maks) { maks = a; best = { a, d, x, z }; }
    }
    if (!best) return null;
    const [ø, n] = this.tilENU(best.x, best.z);
    return { a: best.a, d: best.d, ø, n, h: this.absHøyde(ø, n) };
  }

  /** ENU-punkt (rundt modellens sentrum) -> lat/lon. */
  tilLatLon(ø, n) { return { lat: this.lat + n / M_PER_GRAD, lon: this.lon + ø / (M_PER_GRAD * Math.cos(this.lat * RAD)) }; }

  /** Antall hus og skogflater (fra OpenStreetMap). */
  get antall() {
    let h = 0, s = 0;
    for (const q of this.osm) if (q.t === "bygg") h++; else if (q.t === "skog") s++;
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
    const mpp = Math.max(5, Math.round(this.radius / 300)), W = Math.round(2 * this.radius / mpp) + 1;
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
    for (const q of this.flater) { bane(q.p); g.fillStyle = q.t === "vann" ? "rgba(90,140,190,.75)" : "rgba(120,110,70,.45)"; g.fill(); }
    for (const q of this.hindringer) if (q.t === "skog") { bane(q.p); g.fillStyle = "rgba(40,95,45,.55)"; g.fill(); }
    for (const q of this.hindringer) if (q.t === "bygg") { bane(q.p); g.fillStyle = q.egen ? "#8c3b2e" : "#4a4a48"; g.fill(); g.strokeStyle = "#111"; g.lineWidth = 0.6; g.stroke(); }
    return (this._skisse = { lerret: c, meterPerPiksel: mpp, N: W });
  }

  // --- lagring ---
  tilJSON() {
    const H = new Int16Array(this.høyder.length);
    for (let i = 0; i < H.length; i++) H[i] = Math.round(this.høyder[i] * 10);
    return {
      v: 1, lat: this.lat, lon: this.lon, radius: this.radius, celle: this.celle, kilde: this.kilde,
      høyder: base64(new Uint8Array(H.buffer)),
      hindringer: this.osm.map((q) => ({ t: q.t, h: q.h, p: q.p.map(([a, b]) => [Math.round(a * 10) / 10, Math.round(b * 10) / 10]) })),
    };
  }
  static fraJSON(d) {
    if (!d || d.v !== 1) return null;
    const b = fraBase64(d.høyder), H16 = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1);
    const høyder = new Float32Array(H16.length);
    for (let i = 0; i < H16.length; i++) høyder[i] = H16[i] / 10;
    return new Terrengmodell({ ...d, høyder });
  }
  // Lagres i IndexedDB (lager.js); eldre lagring i localStorage flyttes dit første gang den hentes.
  async lagre(id) {
    const ok = await lagreData(`${NØKKEL}.${id}`, this.tilJSON());
    if (ok) try { localStorage.removeItem(`${NØKKEL}.${id}`); } catch {}
    return ok;
  }
  static async hent(id) {
    const k = `${NØKKEL}.${id}`;
    const d = await hentData(k);
    if (d) { try { return Terrengmodell.fraJSON(d); } catch { return null; } }
    let gammel = null;
    try { gammel = JSON.parse(localStorage.getItem(k)); } catch {}
    if (!gammel) return null;
    let m = null;
    try { m = Terrengmodell.fraJSON(gammel); } catch { return null; }
    if (m && await lagreData(k, gammel)) try { localStorage.removeItem(k); } catch {}
    return m;
  }
  static slett(id) { slettData(`${NØKKEL}.${id}`); try { localStorage.removeItem(`${NØKKEL}.${id}`); } catch {} }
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
/**
 * fliser = [[ø0, n0, ø1, n1], …] (m rundt (lat, lon)): skog og bygninger hentes bare der. Uten fliser: innenfor
 * HINDRING_RADIUS. medSkog/medBygg velger hva som hentes.
 */
export async function hentTerreng(lat, lon, { radius = 3000, celle = 15, framdrift = () => {}, medHindringer = true, medSkog = true, medBygg = true, fliser = null } = {}) {
  framdrift("Henter høydedata fra Kartverket …");
  let høyder = null, høydekilde = "kartverket";
  try { høyder = await hentHøyderKartverket(lat, lon, radius, celle); }
  catch { høyder = null; }
  if (!høyder) {
    framdrift("Kartverket svarte ikke – henter høydedata fra Terrarium …");
    høyder = await hentHøyder(lat, lon, radius, celle); høydekilde = "terrarium";
  }
  let hindringer = [], hindringerFeil = null;
  const hva = { skog: medHindringer && medSkog, bygg: medHindringer && medBygg };
  if (fliser && !fliser.length) hva.skog = hva.bygg = false;
  if (hva.skog || hva.bygg) {
    framdrift(hva.skog && hva.bygg ? "Henter skog og bygninger …" : hva.skog ? "Henter skog og vegetasjon …" : "Henter bygninger …");
    try { hindringer = await hentHindringer(lat, lon, Math.min(radius, HINDRING_RADIUS), framdrift, { fliser, ...hva }); }
    catch (e) { hindringerFeil = String(e.message ?? e); }
  }
  return new Terrengmodell({ lat, lon, radius, celle, høyder, hindringer,
    kilde: { hentet: Date.now(), høyde: høydekilde, hindringerFeil, fliser, skog: hva.skog, bygg: hva.bygg } });
}

/** Hent skog og bygninger på nytt til en modell som mangler dem (høydene beholdes). */
export async function hentHindringerTil(modell, framdrift = () => {}) {
  framdrift("Henter skog og bygninger …");
  const k = modell.kilde ?? {};
  const h = await hentHindringer(modell.lat, modell.lon, Math.min(modell.radius, HINDRING_RADIUS), framdrift,
    { fliser: k.fliser ?? null, skog: k.skog ?? true, bygg: k.bygg ?? true });
  const ny = new Terrengmodell({ lat: modell.lat, lon: modell.lon, radius: modell.radius, celle: modell.celle, høyder: modell.høyder,
    hindringer: h, kilde: { ...modell.kilde, hindringerFeil: null, hindringerHentet: Date.now() } });
  ny.kø = modell.kø; ny.kn = modell.kn; ny.h0 = modell.h0;
  ny.settRetning(modell.retning);
  return ny;
}

/**
 * Høyder fra Kartverkets terrengmodell (WCS, GeoTIFF med 32-bits flyttall). Rutenettets punkter ligger i
 * pikselsentrene: bbox går en halv celle utenfor ytterste punkt. Returnerer null hvis området (delvis)
 * ligger utenfor Kartverkets data.
 */
async function hentHøyderKartverket(lat, lon, radius, celle) {
  const N = Math.round(2 * radius / celle) + 1, m = (N - 1) / 2;
  const dLat = (m + 0.5) * celle / M_PER_GRAD, dLon = (m + 0.5) * celle / (M_PER_GRAD * Math.cos(lat * RAD));
  const bbox = [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => v.toFixed(7)).join(",");
  const url = `${KARTVERKET_WCS}?service=WCS&request=GetCoverage&version=1.0.0&coverage=nhm_dtm_topo_25833` +
    `&crs=EPSG:4326&bbox=${bbox}&width=${N}&height=${N}&format=GeoTIFF&interpolation=bilinear`;
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 30000);
  try {
    const svar = await fetch(url, { signal: ctrl.signal });
    if (!svar.ok || !/tiff/i.test(svar.headers.get("content-type") ?? "")) return null;
    const tif = lesTiff(await svar.arrayBuffer());
    if (tif.W !== N || tif.H !== N) return null;
    let mangler = 0;
    for (const v of tif.data) if (!Number.isFinite(v) || v < -500 || v > 9000) mangler++;
    if (mangler > N * N * 0.02) return null; // utenfor Norge (eller hull i dataene): bruk Terrarium
    if (mangler) for (let i = 0; i < tif.data.length; i++) { const v = tif.data[i]; if (!Number.isFinite(v) || v < -500 || v > 9000) tif.data[i] = 0; }
    return tif.data; // rad 0 = nord, som rutenettet
  } finally { clearTimeout(t); }
}

/** Minimal TIFF-leser: ukomprimert, én kanal, 32-bits flyttall, i striper eller fliser. */
function lesTiff(ab) {
  const dv = new DataView(ab), le = dv.getUint8(0) === 0x49;
  const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
  const ifd = u32(4), n = u16(ifd), T = {}, str = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8, 16: 8 };
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12, tag = u16(e), typ = u16(e + 2), ant = u32(e + 4);
    const off = (str[typ] ?? 1) * ant <= 4 ? e + 8 : u32(e + 8);
    const les = (k) => typ === 3 ? u16(off + 2 * k) : typ === 4 ? u32(off + 4 * k) : typ === 12 ? dv.getFloat64(off + 8 * k, le) : dv.getUint8(off + k);
    T[tag] = ant === 1 ? les(0) : Array.from({ length: Math.min(ant, 100000) }, (_, k) => les(k));
  }
  const W = T[256], H = T[257];
  if ((T[259] ?? 1) !== 1 || T[258] !== 32 || T[339] !== 3) throw new Error("Ukjent TIFF-format");
  const ut = new Float32Array(W * H);
  const flis = T[322] != null, tw = flis ? T[322] : W, th = flis ? T[323] : (T[278] ?? H);
  const offs = [].concat(flis ? T[324] : T[273]), nx = Math.ceil(W / tw);
  offs.forEach((o, t) => {
    const x0 = (t % nx) * tw, y0 = Math.floor(t / nx) * th;
    for (let j = 0; j < th && y0 + j < H; j++) for (let i = 0; i < tw && x0 + i < W; i++)
      ut[(y0 + j) * W + x0 + i] = dv.getFloat32(o + 4 * (j * tw + i), le);
  });
  return { W, H, data: ut };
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
  const N = Math.round(2 * radius / celle) + 1, m = (N - 1) / 2;
  const dLat = radius * 1.1 / M_PER_GRAD, dLon = radius * 1.1 / (M_PER_GRAD * Math.cos(lat * RAD));
  // Store områder: grovere fliser så antallet holder seg nede
  let z = FLISE_ZOOM, a, b, x0, x1, y0, y1;
  for (;; z--) {
    a = flisKoordinat(lat + dLat, lon - dLon, z); b = flisKoordinat(lat - dLat, lon + dLon, z);
    x0 = Math.floor(a.x); x1 = Math.floor(b.x); y0 = Math.floor(a.y); y1 = Math.floor(b.y);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 36 || z <= 9) break;
  }
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 36) throw new Error("For stort område");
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

async function hentHindringer(lat, lon, radius, framdrift = () => {}, { fliser = null, skog = true, bygg = true } = {}) {
  const kosL = Math.cos(lat * RAD);
  // Område: valgte fliser (hver for seg i spørringen), ellers en firkant rundt kamerastedet
  const firkanter = fliser?.length ? fliser : [[-radius * 1.05, -radius * 1.05, radius * 1.05, radius * 1.05]];
  const bbx = firkanter.map(([ø0, n0, ø1, n1]) =>
    [lat + n0 / M_PER_GRAD, lon + ø0 / (M_PER_GRAD * kosL), lat + n1 / M_PER_GRAD, lon + ø1 / (M_PER_GRAD * kosL)].map((v) => v.toFixed(6)).join(","));
  const deler = [];
  for (const bb of bbx) {
    if (bygg) deler.push(`way["building"](${bb});`);
    if (skog) deler.push(`way["natural"="wood"](${bb});way["landuse"="forest"](${bb});way["natural"="scrub"](${bb});`
      + `relation["natural"="wood"](${bb});relation["landuse"="forest"](${bb});`
      + `way["natural"~"^(water|wetland)$"](${bb});relation["natural"~"^(water|wetland)$"](${bb});`);
  }
  const q = `[out:json][timeout:90];(${deler.join("")});out geom tags;`;
  const iFliser = fliser?.length ? (p) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [ø, n] of p) { a = Math.min(a, ø); b = Math.min(b, n); c = Math.max(c, ø); d = Math.max(d, n); }
    return fliser.some(([ø0, n0, ø1, n1]) => a <= ø1 && c >= ø0 && b <= n1 && d >= n0);
  } : null;
  const rad = fliser?.length ? Math.max(...fliser.flat().map(Math.abs)) : radius;
  // Overpass-serverne er ofte fulle («at capacity») eller nede. Spør alle samtidig, bruk første gyldige svar
  // og avbryt resten. Svarer ingen, prøves det på nytt to ganger med litt pause.
  let siste = null;
  for (let forsøk = 0; forsøk < 3; forsøk++) {
    if (forsøk) { framdrift(`Skog og bygninger: serverne er opptatt – prøver igjen (${forsøk + 1}/3) …`); await new Promise((r) => setTimeout(r, 4000 * forsøk)); }
    const kontroller = OVERPASS.map(() => new AbortController());
    const t = setTimeout(() => kontroller.forEach((c) => c.abort()), 75000);
    try {
      const data = await Promise.any(OVERPASS.map(async (url, i) => {
        // Lange spørringer (mange fliser) sendes som POST
        const svar = q.length > 1500
          ? await fetch(url, { method: "POST", body: new URLSearchParams({ data: q }), signal: kontroller[i].signal })
          : await fetch(`${url}?data=${encodeURIComponent(q)}`, { signal: kontroller[i].signal });
        if (!svar.ok) throw new Error(`Overpass ${svar.status}`);
        const d = await svar.json(); // feilsider kommer som HTML/XML og feiler her
        if (!Array.isArray(d?.elements) || /runtime error/i.test(d?.remark ?? "")) throw new Error("Overpass: ugyldig svar");
        return d;
      }));
      const ut = tilHindringer(data, lat, lon, rad);
      return iFliser ? ut.filter((h) => iFliser(h.p)) : ut;
    } catch (e) {
      siste = e instanceof AggregateError ? e.errors.at(-1) : e;
    } finally { clearTimeout(t); kontroller.forEach((c) => c.abort()); }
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
    const tg = e.tags ?? {}, bygg = !!tg.building, kratt = tg.natural === "scrub";
    const flate = !bygg && (tg.natural === "water" ? "vann" : tg.natural === "wetland" ? "myr" : null);
    const t = bygg ? "bygg" : flate ?? "skog";
    const h = flate ? 0 : bygg ? (tall(tg.height) ?? (tall(tg["building:levels"]) != null ? tall(tg["building:levels"]) * 3 + 1 : 7)) : (tall(tg.height) ?? (kratt ? 3 : 15));
    if (e.type === "way" && e.geometry) lagre(t, h, ring(e.geometry));
    else if (e.type === "relation") {
      for (const mem of e.members ?? []) if (mem.role === "outer" && mem.geometry) {
        const p = ring(mem.geometry);
        // Delte ytterringer er ikke sluttet – hopp over, de gir en feil flate
        const f = mem.geometry[0], l = mem.geometry.at(-1);
        if (p && Math.abs(f.lat - l.lat) < 1e-7 && Math.abs(f.lon - l.lon) < 1e-7) lagre(t, h, p);
      }
    }
  }
  // Begrens størrelsen på lagringen
  let punkter = ut.reduce((s, q) => s + q.p.length, 0);
  const rang = { bygg: 0, skog: 1, vann: 2, myr: 3 };
  if (punkter > 40000) { ut.sort((a, b) => rang[a.t] - rang[b.t]); while (punkter > 40000) punkter -= ut.pop().p.length; }
  return ut;
}
