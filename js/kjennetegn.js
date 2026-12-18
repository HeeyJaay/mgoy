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
// Bildepunkter lagres relativt til bildestørrelsen (u, v i 0–1), kartpunkter som [lat, lon]. Lagres per bilde.

const NØKKEL = "mgoy.kjennetegn";
const nyId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const RAD = Math.PI / 180, M_PER_GRAD = 111320;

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
  nyDekning(navn, materiale = "tre") { const d = { id: nyId(), navn, materiale, poly: [], avstand: null }; this.dekninger.push(d); this.lagre(); return d; }

  finn(id) { return this.linjer.find((x) => x.id === id) ?? this.bygg.find((x) => x.id === id) ?? this.dekninger.find((x) => x.id === id) ?? null; }
  type(id) { return this.linjer.some((x) => x.id === id) ? "linje" : this.bygg.some((x) => x.id === id) ? "bygg" : this.dekninger.some((x) => x.id === id) ? "dekning" : null; }
  fjern(id) {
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
  return D * (Math.tan(p.elevasjon(topp[1])) - Math.tan(p.elevasjon(fot[1])));
}

/** Takets høyde over takfoten (m), målt fra det høyeste punktet i takomrisset (0 = flatt tak). */
export function takHøyde(kj, b, p, lokal, vegg) {
  if (!b.tak?.length || !lokal || !p?.kalibrert) return 0;
  const m = kj.merkedeHjørner(b, p).filter((q) => q.fot);
  if (!m.length) return 0;
  const D = m.reduce((s, q) => { const [lat, lon] = b.kart[q.i], l = lokal(lat, lon); return s + p.dybde(l.x, l.z); }, 0) / m.length;
  const fotY = m.reduce((s, q) => s + q.fot[1], 0) / m.length;
  const øverst = Math.min(...b.tak.map((q) => q[1] * p.høyde));
  const h = D * (Math.tan(p.elevasjon(øverst)) - Math.tan(p.elevasjon(fotY)));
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
export function dekningerFor(kj, p, oppsett) {
  if (!p?.kalibrert) return [];
  const lokal = lokalFra(oppsett), ut = [];
  for (const d of kj.dekninger) {
    if (d.poly.length < 3) continue;
    const poly = d.poly.map(([u, v]) => [u * p.bredde, v * p.høyde]);
    let dybde = d.avstand ? () => d.avstand : null;
    if (!dybde) {
      // De to laveste hjørnene ligger normalt der dekningen står på bakken
      const bunn = [...poly].sort((a, b) => b[1] - a[1]).slice(0, 2);
      dybde = dybdeFn(bunn.map(([x, y]) => { const r = p.tilBakke(x, y - 1, { utenDekning: true }); return r ? [x, p.panorama ? r.r : r.avstand] : null; }));
    }
    if (dybde) ut.push({ id: d.id, navn: d.navn, materiale: d.materiale, poly, dybde });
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
    if (dybde) ut.push({ id: b.id, navn: b.navn, materiale: b.materiale, poly, dybde, bygg: true });
  }
  return ut;
}
