// Kjennetegn som kobler bildet til kartet (Kalibrer ③), og dekning i bildet.
//
//  linje   – noe langt og tydelig (trelinje, vei, gjerde, åkerkant): tegnes som en strek i bildet og som en strek
//            i kartet. Punktene trenger ikke svare til hverandre; tilpasningen (tilpasning.js) legger kartstreken
//            oppå bildestreken.
//  bygg    – hjørnene trykkes i kartet; i bildet trykkes først foten (der veggen møter bakken) ved hvert hjørne, så
//            toppen av veggen ved de samme hjørnene, og til slutt (valgfritt) takets omriss om det er skråtak.
//            Foten gir kalibreringen faste punkter, toppen gir veggens høyde. Bygget blir da et
//            hinder for siktelinjer og kuler (også når det mangler i OpenStreetMap), og flaten mellom fot og topp
//            blir en dekning i bildet.
//  dekning – omrisset av noe i bildet som skjuler det som er bak (hus, vegg, busker), med materiale. Fiender,
//            sporlys og nedslag bak dekningen skjules, og kuler som treffer den, gir nedslag og skademerker i den.
//            En dekning kan også males (pensel/spray, «malt»): da er den en maske over bildet (lagret som PNG i
//            IndexedDB), og avstanden til hvert malt punkt er der malingen møter bakken rett under.
// Bildepunkter lagres relativt til bildestørrelsen (u, v i 0–1), kartpunkter som [lat, lon]. Lagres per bilde.

const NØKKEL = "mgoy.kjennetegn";
const nyId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const RAD = Math.PI / 180, M_PER_GRAD = 111320;
import { hentData, lagreData, slettData } from "./lager.js";

export class Kjennetegn {
  constructor() {
    this.linjer = []; this.bygg = []; this.dekninger = [];
    this.bildeId = null;
    this.versjon = 0; // øker ved hver endring (for mellomlagring av utregninger)
  }

  last(bildeId) {
    this.bildeId = bildeId;
    let d = null;
    try { d = JSON.parse(localStorage.getItem(`${NØKKEL}.${bildeId}`)); } catch {}
    this.linjer = d?.linjer ?? []; this.bygg = d?.bygg ?? []; this.dekninger = d?.dekninger ?? [];
    this.utelatt = d?.utelatt ?? []; // punkter som ikke skal brukes i tilpasningen
    this.versjon++;
  }
  lagre() {
    this.versjon++;
    try { localStorage.setItem(`${NØKKEL}.${this.bildeId}`, JSON.stringify({ linjer: this.linjer, bygg: this.bygg, dekninger: this.dekninger, utelatt: this.utelatt })); } catch {}
  }

  nyLinje(navn) { const l = { id: nyId(), navn, bilde: [], kart: [] }; this.linjer.push(l); this.lagre(); return l; }
  nyttBygg(navn, materiale = "tre") {
    const b = { id: nyId(), navn, kart: [], fot: [], topp: [], tak: [], høyde: null, materiale, dekker: true };
    this.bygg.push(b); this.lagre(); return b;
  }
  nyDekning(navn, materiale = "tre", type = null, malt = false) {
    const t = DEKNINGSTYPER[type] ?? null;
    const d = { id: nyId(), navn, materiale: t?.materiale ?? materiale, type: t ? type : null, innsyn: t?.innsyn ?? 0, gjennom: t?.gjennom ?? 0, poly: [], avstand: null };
    if (malt) d.malt = true;
    this.dekninger.push(d); this.lagre(); return d;
  }

  finn(id) { return this.linjer.find((x) => x.id === id) ?? this.bygg.find((x) => x.id === id) ?? this.dekninger.find((x) => x.id === id) ?? null; }
  type(id) { return this.linjer.some((x) => x.id === id) ? "linje" : this.bygg.some((x) => x.id === id) ? "bygg" : this.dekninger.some((x) => x.id === id) ? "dekning" : null; }
  fjern(id) {
    if (this.dekninger.some((x) => x.id === id && x.malt)) slettMaske(id);
    this.linjer = this.linjer.filter((x) => x.id !== id);
    this.bygg = this.bygg.filter((x) => x.id !== id);
    this.dekninger = this.dekninger.filter((x) => x.id !== id);
    this.lagre();
  }
  get antall() { return this.linjer.length + this.bygg.length + this.dekninger.length; }

  /** Hjørner i bygget som er merket i bildet ({i, fot, topp} i bildepiksler). */
  merkedeHjørner(b, p) {
    const ut = [];
    for (let i = 0; i < b.kart.length; i++) {
      const f = b.fot[i], t = b.topp[i];
      ut.push({ i, fot: f ? [f[0] * p.bredde, f[1] * p.høyde] : null, topp: t ? [t[0] * p.bredde, t[1] * p.høyde] : null });
    }
    return ut;
  }
}

/** lat/lon -> lokale meter {x, z} gitt et kartoppsett (kamerasted og retning). */
export function lokalFra(oppsett) {
  if (!oppsett?.klar) return null;
  return (lat, lon) => oppsett.tilLokal(lat, lon);
}

/** Veggens høyde (m) ut fra fot og topp i bildet på avstand D (dybde). */
function veggHøyde(p, fot, topp, D) {
  return D * (Math.tan(p.vinkler(topp[0], topp[1]).e) - Math.tan(p.vinkler(fot[0], fot[1]).e));
}

/** Takets høyde over takfoten (m), målt fra det høyeste punktet i takomrisset (0 = flatt tak). */
export function takHøyde(kj, b, p, lokal, vegg) {
  if (!b.tak?.length || !lokal || !p?.kalibrert) return 0;
  const m = kj.merkedeHjørner(b, p).filter((q) => q.fot);
  if (!m.length) return 0;
  const D = m.reduce((s, q) => { const [lat, lon] = b.kart[q.i], l = lokal(lat, lon); return s + p.dybde(l.x, l.z); }, 0) / m.length;
  const tanFot = m.reduce((s, q) => s + Math.tan(p.vinkler(q.fot[0], q.fot[1]).e), 0) / m.length;
  const tanTopp = Math.max(...b.tak.map((q) => Math.tan(p.vinkler(q[0] * p.bredde, q[1] * p.høyde).e)));
  const h = D * (tanTopp - tanFot);
  return Math.max(0, Math.min(25, h - vegg));
}

/**
 * Byggets høyde: oppgitt, ellers målt i bildet (snitt over hjørnene med både fot og topp), ellers 6 m.
 * Returnerer {h, målt: true|false}.
 */
export function byggHøyde(kj, b, p, lokal) {
  if (b.høyde) return { h: b.høyde, målt: false, oppgitt: true };
  const hs = [];
  if (lokal && p?.kalibrert) {
    for (const m of kj.merkedeHjørner(b, p)) {
      if (!m.fot || !m.topp) continue;
      const [lat, lon] = b.kart[m.i], q = lokal(lat, lon), D = p.dybde(q.x, q.z);
      if (D > 1) hs.push(veggHøyde(p, m.fot, m.topp, D));
    }
  }
  const ok = hs.filter((h) => h > 0.5 && h < 60);
  return ok.length ? { h: ok.reduce((a, b) => a + b, 0) / ok.length, målt: true } : { h: 6, målt: false };
}

/** Byggets grunnflate i lokale meter (to hjørner = én fasade: forlenges 8 m bort fra oss). */
export function grunnflate(b, lokal) {
  const q = b.kart.map(([lat, lon]) => lokal(lat, lon));
  if (q.length < 2) return null;
  if (q.length === 2) {
    const [a, c] = q, dx = c.x - a.x, dz = c.z - a.z, l = Math.hypot(dx, dz) || 1;
    let nx = -dz / l, nz = dx / l;
    const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2;
    if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; } // bort fra oss
    return [a, c, { x: c.x + nx * 8, z: c.z + nz * 8 }, { x: a.x + nx * 8, z: a.z + nz * 8 }];
  }
  if (q.length === 3) return [q[0], q[1], q[2], { x: q[0].x + q[2].x - q[1].x, z: q[0].z + q[2].z - q[1].z }];
  return q;
}

/** Egne bygg som hindringer for terrengmodellen (ENU rundt modellens sentrum). */
export function byggSomHindringer(kj, p, oppsett, dem) {
  const lokal = lokalFra(oppsett);
  if (!lokal || !dem) return [];
  const cosL = Math.cos(dem.lat * RAD);
  const ut = [];
  for (const b of kj.bygg) {
    if (b.kart.length < 2) continue;
    const fl = grunnflate(b, lokal);
    if (!fl) continue;
    // lokale meter -> lat/lon -> ENU rundt terrengmodellens sentrum
    const pk = fl.map((q) => { const g = oppsett.fraLokal(q.x, q.z); return [(g.lon - dem.lon) * M_PER_GRAD * cosL, (g.lat - dem.lat) * M_PER_GRAD]; });
    const h = byggHøyde(kj, b, p, lokal).h;
    ut.push({ t: "bygg", h: h + 0.5 * takHøyde(kj, b, p, lokal, h), p: pk, materiale: b.materiale, navn: b.navn, id: b.id });
  }
  return ut;
}

/** Stykkevis lineær dybde over bildekolonnen fra punkter [[x, D], …]. */
function dybdeFn(pk) {
  pk = pk.filter((q) => q && Number.isFinite(q[1]) && q[1] > 0.5).sort((a, b) => a[0] - b[0]);
  if (!pk.length) return null;
  if (pk.length === 1) return () => pk[0][1];
  return (x) => {
    if (x <= pk[0][0]) return pk[0][1];
    for (let i = 1; i < pk.length; i++) if (x <= pk[i][0]) { const [x0, d0] = pk[i - 1], [x1, d1] = pk[i]; return d0 + (d1 - d0) * (x - x0) / Math.max(1e-6, x1 - x0); }
    return pk.at(-1)[1];
  };
}

/**
 * Dekningene klare for perspektivet: [{id, navn, materiale, poly (bildepiksler), dybde(x)}]. Bygg med fot og topp
 * merket ved minst to hjørner gir en dekning av fasaden (fot langs bakken, topp av veggen).
 */
/**
 * Typer dekning og vegetasjon som tegnes i bildet. innsyn = hvor mye man ser gjennom (0–1: det bak vises så mye),
 * gjennom = sjansen for at en kule går gjennom uten å stoppe.
 */
export const DEKNINGSTYPER = {
  skog: { navn: "Skog / tett vegetasjon", materiale: "vegetasjon", innsyn: 0.1, gjennom: 0.5, farge: "#2fa84a" },
  kratt: { navn: "Busker / kratt", materiale: "vegetasjon", innsyn: 0.35, gjennom: 0.8, farge: "#9be04a" },
  gress: { navn: "Høyt gress / siv / åker", materiale: "vegetasjon", innsyn: 0.6, gjennom: 0.97, farge: "#f0dc50" },
  hus: { navn: "Hus / vegg", materiale: "tre", innsyn: 0, gjennom: 0, farge: "#ff5a3c" },
  stein: { navn: "Stein / jordvoll", materiale: "stein", innsyn: 0, gjennom: 0, farge: "#b4b4b4" },
  gjerde: { navn: "Gjerde / nett", materiale: "metall", innsyn: 0.75, gjennom: 0.9, farge: "#b8b8ff" },
  kjøretøy: { navn: "Kjøretøy", materiale: "metall", innsyn: 0, gjennom: 0, farge: "#ff9a3c" },
};

// ---------------------------------------------------------------- malte dekninger (pensel / spray)
const MASKE_MAKS = 1600; // lengste side av masken i piksler (bildet skaleres ned til dette)
const masker = new Map(); // dekningsid -> {lerret, b, h, s (bildepiksler per maskepiksel), klar, alfa, bunn, midt}
let maskeLastet = () => {};
const maskeNøkkel = (id) => `mgoy.maske.${id}`;
/** Kalles når en lagret maske er ferdig lastet (så dekningene kan bygges på nytt og tegnes). */
export function vedMaskeLastet(f) { maskeLastet = f; }

/**
 * Masken til en malt dekning, eller null mens den lastes fra IndexedDB. Fargen er typens farge; alfa > 0 = dekket.
 */
export function maskeFor(d, p) {
  const s = Math.max(1, Math.max(p.bredde, p.høyde) / MASKE_MAKS), b = Math.ceil(p.bredde / s), h = Math.ceil(p.høyde / s);
  let m = masker.get(d.id);
  if (m && (m.b !== b || m.h !== h)) { masker.delete(d.id); m = null; }
  if (m) return m.klar ? m : null;
  const lerret = document.createElement("canvas");
  lerret.width = b; lerret.height = h;
  m = { lerret, b, h, s, klar: false, alfa: null, bunn: null, midt: null };
  masker.set(d.id, m);
  hentData(maskeNøkkel(d.id)).then(async (blob) => {
    if (blob) { try { const bm = await createImageBitmap(blob); lerret.getContext("2d").drawImage(bm, 0, 0, b, h); bm.close?.(); } catch {} }
    m.klar = true; lesMaske(m); maskeLastet();
  });
  return null;
}
/** Tom maske, klar med en gang (for en ny malt dekning). */
export function nyMaske(d, p) {
  masker.delete(d.id);
  const m = maskeFor(d, p) ?? masker.get(d.id);
  m.klar = true; lesMaske(m);
  return m;
}
/** Les masken inn i tabeller: alfa per maskepiksel, nederste malte rad per kolonne (-1 = tom) og midtpunktet. */
export function lesMaske(m) {
  const { b, h } = m, data = m.lerret.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, b, h).data;
  const alfa = new Uint8Array(b * h), bunn = new Int32Array(b).fill(-1);
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) {
    if (data[(y * b + x) * 4 + 3] > 40) { alfa[y * b + x] = 1; bunn[x] = y; if (((x ^ y) & 7) === 0) { sx += x; sy += y; n++; } }
  }
  m.alfa = alfa; m.bunn = bunn; m.midt = n ? [sx / n * m.s, sy / n * m.s] : null;
  m.tom = !bunn.some((y) => y >= 0);
}
/** Lagre masken (etter et penselstrøk). */
export function lagreMaske(d, m) {
  lesMaske(m);
  d.maskeV = (d.maskeV ?? 0) + 1;
  m.lerret.toBlob((blob) => { if (blob) lagreData(maskeNøkkel(d.id), blob); }, "image/png");
}
export function slettMaske(id) { masker.delete(id); slettData(maskeNøkkel(id)); }

/** Dekningen klar for perspektivet: treff i masken, og dybden der malingen under punktet møter bakken. */
function malteFlate(d, m, p) {
  const { b, h, s, alfa, bunn } = m;
  const kol = (x) => { let mx = Math.floor(x / s); if (p.omløp) mx = ((mx % b) + b) % b; return mx >= 0 && mx < b ? mx : -1; };
  const inne = (x, y) => { const mx = kol(x), my = Math.floor(y / s); return mx >= 0 && my >= 0 && my < h && alfa[my * b + mx] === 1; };
  const buf = new Map();
  const vedFot = (mx, fy) => {
    const k = mx * 65536 + fy;
    if (buf.has(k)) return buf.get(k);
    const r = p.tilBakke((mx + 0.5) * s, (fy + 0.6) * s, { utenDekning: true });
    const D = r ? (p.panorama ? r.r : r.avstand) : Infinity;
    buf.set(k, D);
    return D;
  };
  const dybde = (x, y) => {
    const mx = kol(x);
    if (mx < 0) return Infinity;
    let my;
    if (y == null) { my = bunn[mx]; if (my < 0) return Infinity; }
    else {
      my = Math.floor(y / s);
      if (my < 0 || my >= h || alfa[my * b + mx] !== 1) return Infinity;
      while (my + 1 < h && alfa[(my + 1) * b + mx] === 1) my++; // ned til der malingen slutter (bakken)
    }
    return vedFot(mx, my);
  };
  const ds = [];
  for (let mx = 0; mx < b; mx += Math.max(1, Math.floor(b / 60))) if (bunn[mx] >= 0) { const D = vedFot(mx, bunn[mx]); if (Number.isFinite(D)) ds.push(D); }
  if (!ds.length) return null;
  ds.sort((a, c) => a - c);
  return { id: d.id, navn: d.navn, materiale: d.materiale, poly: [], malt: true, maske: m, inne, dybde, snitt: ds[ds.length >> 1],
    innsyn: d.innsyn ?? 0, gjennom: d.gjennom ?? 0 };
}

export function dekningerFor(kj, p, oppsett) {
  if (!p?.kalibrert) return [];
  const lokal = lokalFra(oppsett), ut = [];
  for (const d of kj.dekninger) {
    if (d.malt) { const m = maskeFor(d, p); const f = m?.alfa && !m.tom ? malteFlate(d, m, p) : null; if (f) ut.push(f); continue; }
    if (d.poly.length < 3) continue;
    const poly = d.poly.map(([u, v]) => [u * p.bredde, v * p.høyde]);
    let dybde = d.avstand ? () => d.avstand : null;
    if (!dybde) {
      // De to laveste hjørnene ligger normalt der dekningen står på bakken
      const bunn = [...poly].sort((a, b) => b[1] - a[1]).slice(0, 2);
      dybde = dybdeFn(bunn.map(([x, y]) => { const r = p.tilBakke(x, y - 1, { utenDekning: true }); return r ? [x, p.panorama ? r.r : r.avstand] : null; }));
    }
    if (dybde) ut.push({ id: d.id, navn: d.navn, materiale: d.materiale, poly, dybde, innsyn: d.innsyn ?? 0, gjennom: d.gjennom ?? 0 });
  }
  for (const b of kj.bygg) {
    if (b.dekker === false) continue;
    const m = kj.merkedeHjørner(b, p).filter((q) => q.fot && q.topp);
    if (m.length < 2) continue;
    // Nederst: føttene fra venstre mot høyre. Øverst: veggtoppene og takomrisset fra høyre mot venstre.
    const tak = (b.tak ?? []).map(([u, v]) => [u * p.bredde, v * p.høyde]);
    const poly = [...m.map((q) => q.fot).sort((a, c) => a[0] - c[0]), ...[...m.map((q) => q.topp), ...tak].sort((a, c) => c[0] - a[0])];
    let dybde = null;
    if (lokal) dybde = dybdeFn(m.map((q) => { const [lat, lon] = b.kart[q.i], l = lokal(lat, lon); return [q.fot[0], p.dybde(l.x, l.z)]; }));
    if (!dybde) dybde = dybdeFn(m.map((q) => { const r = p.tilBakke(q.fot[0], q.fot[1] - 1, { utenDekning: true }); return r ? [q.fot[0], p.panorama ? r.r : r.avstand] : null; }));
    if (dybde) ut.push({ id: b.id, navn: b.navn, materiale: b.materiale, poly, dybde, bygg: true, innsyn: 0, gjennom: 0 });
  }
  return ut;
}
