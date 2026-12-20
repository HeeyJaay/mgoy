// UI: faner, scenetegning, kalibrering og knappepanel. Inngangsmodul.
import { Terreng, Perspektiv } from "./terreng.js";
import { Kommandobuss } from "./kommandoer.js";
import { Skytter } from "./skytter.js";
import { loggLinje, eksporter, formaterTid } from "./aar.js";
import { Lyd } from "./lyd.js";
import { Vapen, PLASSER } from "./vapen.js";
import { Terrengmodell, hentTerreng, hentHindringerTil, HINDRING_RADIUS } from "./terrengdata.js";
import { horisontFraPunkter } from "./kalibrering.js";
import { startForbedringer } from "./forbedringer.js";
import { Fiender, tegnStartlinje } from "./fiender.js";
import { lastVåpenmodell } from "./modell3d.js";
import { Grunnpunkter } from "./grunnpunkter.js";
import { Kartoppsett, KartVisning, lesKoordinater } from "./kart.js";
import { VR } from "./vr.js";
import { VÅPEN, AKTIVT, velgVåpen, velgAmmo } from "./ballistikk.js";
import { AMMO } from "./granater.js";
import { Kjennetegn, DEKNINGSTYPER, dekningerFor, byggSomHindringer, byggHøyde, takHøyde, lokalFra, maskeFor, nyMaske, lagreMaske, vedMaskeLastet } from "./kjennetegn.js";
import { tilpass } from "./tilpasning.js";
import { Scenario, FIENDETYPER, midt } from "./scenario.js";
import { VEGGMATERIALER, MATERIALER, FUKTIGHET, settFuktighet } from "./nedslag.js";
import { forvarm as forvarmPartikler } from "./partikler.js";
import { syFiler, panoramaSomJpeg } from "./panorama.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const doktrine = await (await fetch("data/doktrine.json")).json();
const buss = new Kommandobuss(doktrine);
const terreng = new Terreng();
const grunnpunkter = new Grunnpunkter();
const kartoppsett = new Kartoppsett();
const kjennetegn = new Kjennetegn();
const scenario = new Scenario();
let vr = null, vrStøttet = false; // VR-modulen (settes opp lenger ned)
const lyd = new Lyd();
const våpen = new Vapen({
  perspektiv: () => terreng.perspektiv, lyd, underlag: (x, z) => terreng.bakkefarge(x, z),
  bildefarge: (x, y, z) => { const q = terreng.perspektiv?.punkt(x, y, z); return q ? terreng.farge(q.x, q.y) : null; },
  dis: () => { const p = terreng.perspektiv; return p ? terreng.farge(p.xC, p.horisontY - 6, 4) : null; },
});
const fiender = new Fiender({
  lyd,
  grunn: (x, z) => terreng.perspektiv?.grunnY(x, z) ?? 0,
  underlag: (x, z) => terreng.bakkefarge(x, z),
  dis: () => { const p = terreng.perspektiv; return p ? terreng.farge(p.xC, p.horisontY - 6, 4) : null; },
  påTreff: (soldat, igjen) => {
    leggTilLogg(formaterTid(performance.now() - buss.start), soldat.kjøretøy
      ? `Kjøretøy satt ut av spill (${soldat.type === "pansret" ? "pansret" : "lett"})`
      : `Treff – soldat nede (${igjen} igjen)`, "fiende");
    oppdaterFiendeStatus();
    skytter?.soldatFalt(soldat);
  },
});

const tilstand = {
  modus: "terreng",
  // Pensel for malte dekninger (⑧): verktøy, størrelse i skjermpiksler, siste punkt i strøket, angre-bilder, peker
  pensel: { verktøy: "pensel", str: 40, sist: null, angre: [], peker: null },
  kalSteg: "kart",
  refAvstand: 300,
  testpunkt: null,      // {x, y} i bildepiksler
  visLinjer: true,
  mm: { retning: 12, avstand: doktrine.målmelding.avstand.standard, hva: doktrine.målmelding.måltyper[0].id },
  boble: null,          // {tekst, til}
  // Scenario-redigering (Oppsett): valgt gruppe, og hva som tegnes nå: {id, hvor: "bilde"|"kart", hva: "linje"|"rute"}
  sc: { valgt: null, tegner: null, kart: false, linjeA: null },
  zoom: { z: 1, cx: null, cy: null }, // forstørrelse under Kalibrer og Oppsett
  lupe: null,           // {sx, sy, bx, by} mens et punkt plasseres (skjerm- og bildepunkt)
  // Kalibrer ③: kjennetegnet som tegnes nå. fase: linje-bilde | linje-kart | bygg-kart | bygg-bilde | dekning-bilde
  kj: { id: null, fase: null, hjørne: 0, del: "fot" },
  kalRes: null,         // siste tilpasning til kartet
  kikkert: { på: false, zoom: 4, cx: 0, cy: 0 },      // cx, cy = bildepunktet midt i kikkerten
  // «Se rundt»: utsnittet følger musa (hodet). mål = der blikket er på vei, cx/cy = der det er nå.
  blikk: { på: true, zoom: 1.5, cx: null, cy: null, målX: null, målY: null, hintVist: false },
  hånd: null,           // pekehånd: {bx, by, t0, ned} (bildepunkt den peker mot)
  gp: { valgt: null, klokke: 12, avstand: 100, pekt: null, vis: [], visTil: 0 }, // målangivelse fra grunnpunkt
  // Skisse: kart ovenfra med grunnpunktene. plasser = {id, hvor: "bilde"|"skisse"} mens et grunnpunkt plasseres.
  skisse: { på: false, maksM: null, plasser: null },
  // HK416 (nr. 2 dekker mens MG-en lader): sikte = rødpunktet i CSS-piksler på lerretet
  rifle: { på: false, mag: 30, byttTil: 0, sikte: null, rekyl: 0 },
  // Panorama: midten av utsnittet (bildepiksler) når man ikke ser rundt i Øv (Kalibrer, Øv uten «Se rundt»)
  pano: { cx: null, cy: null },
  kart: { velgSted: false, plasserGp: null }, // plasserGp: grunnpunkt som plasseres med neste trykk i kartet
  visSilhuett: true,    // terrenglinja fra høydedata under Kalibrer
  refGp: null,          // grunnpunkt (fra kartet) som brukes som kjent avstand i Kalibrer ②
};

// ---------------------------------------------------------------- canvas/visning
const lerret = $("#scene");
const g = lerret.getContext("2d");
const fit = { s: 1, ox: 0, oy: 0, b: 0, h: 0 }; // bilde -> CSS-piksler (hele bildet tilpasset lerretet)
let vis = fit;                                   // gjeldende visning (= fit, eller forstørret i kikkert)
const KIKKERT_ZOOM = [2, 4, 8, 12];
const kikkertAktiv = () => tilstand.kikkert.på && tilstand.modus === "øv" && !!terreng.bilde;
const blikkAktiv = () => tilstand.blikk.på && tilstand.modus === "øv" && !!terreng.bilde && !kikkertAktiv();
const erPanorama = () => !!terreng.perspektiv?.panorama;
const omløp = () => !!terreng.perspektiv?.omløp;
/** Forstørrelse (zoom) under Kalibrer (ikke kartet) og Oppsett, når bildet vises. */
const zoombar = () => !!terreng.bilde && (tilstand.modus === "kalibrer" || tilstand.modus === "oppsett") && !kartAktivt() && !skisseAktiv();
const zoomAktiv = () => zoombar() && tilstand.zoom.z > 1.001;
function oppdaterVis() {
  if (zoomAktiv()) {
    const zm = tilstand.zoom, s = fit.s * zm.z;
    if (zm.cx === null) { const c = erPanorama() ? panoSenter() : { x: terreng.bilde.width / 2, y: terreng.bilde.height / 2 }; zm.cx = c.x; zm.cy = c.y; }
    const c = begrensBlikk(zm.cx, zm.cy, s); zm.cx = c.x; zm.cy = c.y;
    vis = { s, ox: fit.b / 2 - c.x * s, oy: fit.h / 2 - c.y * s, b: fit.b, h: fit.h };
  } else if (kikkertAktiv()) {
    const k = tilstand.kikkert, s = fit.s * k.zoom;
    vis = { s, ox: fit.b / 2 - k.cx * s, oy: fit.h / 2 - k.cy * s, b: fit.b, h: fit.h };
  } else if (blikkAktiv()) {
    const bl = tilstand.blikk, s = fit.s * bl.zoom;
    if (bl.cx === null) {
      const pc = erPanorama() ? panoSenter() : { x: terreng.bilde.width / 2, y: terreng.bilde.height / 2 };
      bl.cx = bl.målX = pc.x; bl.cy = bl.målY = pc.y;
    }
    const c = begrensBlikk(bl.cx, bl.cy, s);
    vis = { s, ox: fit.b / 2 - c.x * s, oy: fit.h / 2 - c.y * s, b: fit.b, h: fit.h };
  } else if (erPanorama()) {
    const c = begrensBlikk(panoSenter().x, panoSenter().y, fit.s);
    vis = { s: fit.s, ox: fit.b / 2 - c.x * fit.s, oy: fit.h / 2 - c.y * fit.s, b: fit.b, h: fit.h };
  } else vis = fit;
  // Midten av utsnittet i bildepiksler (for omløp i 360°-panorama)
  vis.cx = (vis.b / 2 - vis.ox) / vis.s;
}
/** Panorama: midten av utsnittet når man ikke ser rundt. Starter på klokka 12, litt under horisonten. */
function panoSenter() {
  const pa = tilstand.pano, p = terreng.perspektiv;
  if (pa.cx === null) { pa.cx = p.xC; pa.cy = p.horisontY + 0.18 * fit.h / (fit.s || 1); }
  return { x: pa.cx, y: pa.cy };
}
/** Hold blikkets senter slik at utsnittet ikke går utenfor bildet (360°-panorama går rundt sideveis). */
function begrensBlikk(cx, cy, s) {
  const { width: B, height: H } = terreng.bilde;
  const hx = fit.b / 2 / s, hy = fit.h / 2 / s;
  return {
    x: omløp() ? cx : B <= 2 * hx ? B / 2 : Math.max(hx, Math.min(B - hx, cx)),
    y: H <= 2 * hy ? H / 2 : Math.max(hy, Math.min(H - hy, cy)),
  };
}
/** Skjermrektangelet bildet dekker (360°-panorama: hele bredden). */
function ramme() {
  const { width: B, height: H } = terreng.bilde;
  const topp = vis.oy, bunn = vis.oy + H * vis.s;
  return omløp() ? { venstre: 0, høyre: vis.b, topp, bunn } : { venstre: vis.ox, høyre: vis.ox + B * vis.s, topp, bunn };
}
let skitten = true;
const tegnPåNytt = () => { skitten = true; };

function tilpassStørrelse() {
  const r = lerret.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  lerret.width = Math.round(r.width * dpr);
  lerret.height = Math.round(r.height * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  fit.b = r.width; fit.h = r.height;
  if (terreng.bilde) {
    const { width: iw, height: ih } = terreng.bilde;
    fit.s = Math.min(r.width / iw, r.height / ih);
    // Panorama: vis ca. 100° i bredden (eller hele bildet om det er smalere)
    if (terreng.perspektiv?.panorama) fit.s = Math.max(fit.s, r.width / (terreng.perspektiv.f * 100 * Math.PI / 180));
    fit.ox = (r.width - iw * fit.s) / 2;
    fit.oy = (r.height - ih * fit.s) / 2;
  }
  oppdaterVis();
  tegnPåNytt();
}
new ResizeObserver(tilpassStørrelse).observe(lerret);

/** Bildepunkt -> skjerm. I 360°-panorama velges kopien av punktet nærmest midten av utsnittet. */
const tilSkjerm = (x, y) => {
  if (omløp()) { const B = terreng.bilde.width; x += B * Math.round((vis.cx - x) / B); }
  return { x: vis.ox + x * vis.s, y: vis.oy + y * vis.s };
};
const tilBildekoord = (ev) => {
  oppdaterVis();
  const r = lerret.getBoundingClientRect();
  return { x: (ev.clientX - r.left - vis.ox) / vis.s, y: (ev.clientY - r.top - vis.oy) / vis.s };
};

/** Zoom til z (1–10) med skjermpunktet (sx, sy) fast (standard: midten). */
function zoomTil(z, sx = fit.b / 2, sy = fit.h / 2) {
  oppdaterVis();
  const zm = tilstand.zoom, bx = (sx - vis.ox) / vis.s, by = (sy - vis.oy) / vis.s;
  zm.z = Math.max(1, Math.min(10, z));
  if (zm.z <= 1.001) { zm.z = 1; zm.cx = zm.cy = null; }
  else { const s = fit.s * zm.z; zm.cx = bx - (sx - fit.b / 2) / s; zm.cy = by - (sy - fit.h / 2) / s; }
  oppdaterSceneknapper(); tegnPåNytt();
}
$("#zoom-inn").addEventListener("click", () => zoomTil(tilstand.zoom.z * 1.6));
$("#zoom-ut").addEventListener("click", () => zoomTil(tilstand.zoom.z / 1.6));

/**
 * Dekning (tegnet i bildet) og egne bygg (Kalibrer ③) holdes i takt med kalibreringen: dekningene får dybde
 * gjennom perspektivet, og byggene legges inn i terrengmodellen som hindringer.
 */
let kjNøkkel = "";
function sikreKjennetegn() {
  const p = terreng.perspektiv;
  if (!p) return;
  const n = [kjennetegn.versjon, p.horisontY, p.helning, p.kamerahøyde, p.fovGrader, p.senterU, kartoppsett.retning, kartoppsett.lat, kartoppsett.lon, p.dem?.h0 ?? "-"].join("|");
  if (n === kjNøkkel) return;
  kjNøkkel = n;
  p.dekninger = [];
  if (p.dem) { p.dem.settEgne(byggSomHindringer(kjennetegn, p, kartoppsett, p.dem)); silhuettBuf = null; }
  p.dekninger = dekningerFor(kjennetegn, p, kartoppsett);
}

function løkke() {
  steg(performance.now());
  if (skitten) { skitten = false; tegn(); }
  requestAnimationFrame(løkke);
}

/** Oppdater simulatoren til tiden nå. Kalles også fra VR-løkka (der står nettleserens vanlige løkke stille). */
function steg(nå) {
  if (steg.sist === nå) return;
  steg.sist = nå;
  sikreKjennetegn();
  if (scenario.kjører && !scenario.kjører.ferdig) scenario.oppdater(nå);
  if (våpen.oppdater(nå)) skitten = true;
  if (fiender.oppdater(nå, våpen.skudd)) skitten = true;
  if (fiender.soldater.length && nå - (løkke.statusT ?? 0) > 500) { løkke.statusT = nå; oppdaterFiendeStatus(); }
  if (nå - (løkke.ammoT ?? 0) > 150) { løkke.ammoT = nå; oppdaterAmmo(); }
  const rf = tilstand.rifle;
  if (rf.på && (rf.rekyl > 0.01 || (rf.byttTil && nå >= rf.byttTil))) {
    rf.rekyl *= 0.82; skitten = true;
    if (rf.byttTil && nå >= rf.byttTil) { rf.byttTil = 0; rf.mag = 30; }
  }
  if (tilstand.boble && performance.now() > tilstand.boble.til) { tilstand.boble = null; skitten = true; }
  if (blikkAktiv()) {
    // Hodet glir mot der musa peker
    const bl = tilstand.blikk, dx = bl.målX - bl.cx, dy = bl.målY - bl.cy;
    if (Math.abs(dx) > 0.3 || Math.abs(dy) > 0.3) { bl.cx += dx * 0.14; bl.cy += dy * 0.14; skitten = true; }
  }
  if (tilstand.hånd) {
    skitten = true;
    if (!tilstand.hånd.ned && nå - tilstand.hånd.t0 > HÅND_HOLD_MS) tilstand.hånd.ned = nå;
    if (tilstand.hånd.ned && nå - tilstand.hånd.ned > HÅND_MS) tilstand.hånd = null;
  }
  if (tilstand.gp.vis.length && nå > tilstand.gp.visTil) { tilstand.gp.vis = []; skitten = true; }
}

/** Tegn bakgrunnsbildet (360°-panorama: gjentatt sideveis). */
function tegnBilde() {
  const bw = terreng.bilde.width * vis.s, bh = terreng.bilde.height * vis.s;
  if (omløp()) {
    for (let k = Math.floor(-vis.ox / bw); vis.ox + k * bw < vis.b; k++) g.drawImage(terreng.bilde, vis.ox + k * bw, vis.oy, bw, bh);
  } else g.drawImage(terreng.bilde, vis.ox, vis.oy, bw, bh);
}

/** Skjermposisjonene (x) bildet tegnes i – flere når et 360°-panorama går rundt. */
function bildekopier() {
  const bw = terreng.bilde.width * vis.s;
  if (!omløp()) return [vis.ox];
  const ut = [];
  for (let k = Math.floor(-vis.ox / bw); vis.ox + k * bw < vis.b; k++) ut.push(vis.ox + k * bw);
  return ut;
}
/** Tegn en maske (malt dekning) over bildet på skjermen. */
function tegnMaske(c, m) {
  for (const ox of bildekopier()) c.drawImage(m.lerret, ox, vis.oy, m.b * m.s * vis.s, m.h * m.s * vis.s);
}
let flateLerret = null;
/** Malt dekning: bildet tegnes på nytt bare der det er malt (spray gir hull, så det bak skimtes). */
function tegnMaskeflate(d) {
  const t = (flateLerret ??= document.createElement("canvas"));
  if (t.width !== lerret.width || t.height !== lerret.height) { t.width = lerret.width; t.height = lerret.height; }
  const c = t.getContext("2d"), dpr = lerret.width / Math.max(1, fit.b);
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = "source-over"; c.clearRect(0, 0, t.width, t.height);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  tegnMaske(c, d.maske);
  c.globalCompositeOperation = "source-in";
  const bw = terreng.bilde.width * vis.s, bh = terreng.bilde.height * vis.s;
  for (const ox of bildekopier()) c.drawImage(terreng.bilde, ox, vis.oy, bw, bh);
  c.globalCompositeOperation = "source-over";
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1 - (d.innsyn ?? 0);
  g.drawImage(t, 0, 0);
  g.restore();
}

/** Bildet innenfor en dekning tegnes på nytt oppå det som er bak den. */
function tegnDekningsflate(d) {
  if (d.malt) { tegnMaskeflate(d); return; }
  g.save();
  g.beginPath();
  d.poly.forEach(([x, y], i) => { const q = tilSkjerm(x, y); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); });
  g.closePath(); g.clip();
  g.globalAlpha = 1 - (d.innsyn ?? 0); // delvis innsyn: det som er bak, skimtes gjennom
  tegnBilde();
  g.restore();
}

/**
 * Fiender, nedslag, skademerker og sporlys tegnes i lag etter dybde: det som er bak en dekning (hus, vegg, busker
 * tegnet under Kalibrer ③) tegnes først, så tegnes bildet av dekningen oppå, og så det som er foran.
 */
function tegnScenelag(v) {
  const p = v.p, D = p.dekninger ?? [];
  if (!D.length) { fiender.tegn(v); våpen.tegnScene(v); return; }
  const snitt = (d) => { if (d.snitt != null) return d.snitt; const xs = d.poly.map((q) => q[0]); return d.dybde((Math.min(...xs) + Math.max(...xs)) / 2); };
  const sortert = D.map((d) => ({ d, m: snitt(d) })).sort((a, b) => b.m - a.m).map((o) => o.d);
  const bånd = (x, z) => {
    const q = p.punkt(x, p.grunnY(x, z), z);
    if (!q) return sortert.length;
    const dd = p.dybde(x, z);
    let b = 0;
    for (let j = 0; j < sortert.length; j++) if (dd <= sortert[j].dybde(q.x, q.y) + 0.3) b = j + 1;
    return b;
  };
  for (let k = 0; k <= sortert.length; k++) {
    const f = (x, z) => bånd(x, z) === k;
    fiender.tegn(v, f); våpen.tegnScene(v, f);
    if (k < sortert.length) tegnDekningsflate(sortert[k]);
  }
}

function tegn() {
  oppdaterVis();
  sikreKjennetegn();
  g.fillStyle = "#111";
  g.fillRect(0, 0, vis.b, vis.h);
  if (!terreng.bilde) {
    g.fillStyle = "#bbb"; g.font = "600 22px system-ui"; g.textAlign = "center";
    g.fillText("Velg et terrengbilde i panelet →", vis.b / 2, vis.h / 2);
    return;
  }
  const p = terreng.perspektiv;
  if (skisseAktiv()) {
    tegnSkisse(p);
    if (tilstand.boble) tegnBoble(tilstand.boble.tekst);
    return;
  }
  tegnBilde();

  const R = ramme();
  g.save();
  g.beginPath();
  g.rect(R.venstre, R.topp, R.høyre - R.venstre, R.bunn - R.topp);
  g.clip();

  if (tilstand.modus === "kalibrer") {
    if (tilstand.visLinjer && p.kalibrert) tegnRutenett(p);
    tegnHorisont(p);
    if (p.ref && p.kamH == null) tegnRefpunkt(p);
    const st = tilstand.kalSteg;
    if (st === "overlay" && p.dem && p.kalibrert) tegnHøydeoverlay(p);
    if (p.dem && ["horisont", "overlay", "kontroll", "grunnpunkter", "tilpass"].includes(st)) tegnSilhuett(p);
    if (st === "kontroll" && tilstand.testpunkt) tegnTestpunkt(p);
    if (st === "grunnpunkter") tegnGrunnpunkter(p, grunnpunkter.liste.filter((gp) => p.kalibrert || grunnpunkter.harBilde(gp)), tilstand.skisse.plasser?.id ?? null);
    if (st === "kjennetegn") { tegnKjennetegn(p); tegnAvvik(p); }
    if (st === "tilpass" || st === "kontroll") tegnAvvik(p);
  }
  if ((tilstand.modus === "øv" || tilstand.modus === "oppsett") && p.kalibrert) {
    const v = { g, p, tilSkjerm, s: vis.s, nå: performance.now(), ramme: erPanorama() ? { ...R, bunn: Math.min(R.bunn, vis.h) } : null };
    if (tilstand.modus === "oppsett") tegnScenarioIBilde(v); // i Øv vises ikke startlinjer og ruter
    tegnScenelag(v);
    if (!kikkertAktiv()) våpen.tegnVåpen(v);
    if (tilstand.modus === "øv" && tilstand.gp.vis.length) tegnGrunnpunkter(p, tilstand.gp.vis.map((id) => grunnpunkter.finn(id)).filter(Boolean), tilstand.gp.valgt);
  }
  g.restore();
  if (tilstand.lupe) tegnLupe(tilstand.lupe);
  if (tilstand.hånd && tilstand.modus === "øv" && !kikkertAktiv()) tegnHånd(tilstand.hånd);
  if (tilstand.rifle.på && tilstand.modus === "øv" && !kikkertAktiv()) tegnRifle();

  if (kikkertAktiv() && p.kalibrert) tegnKikkert(p);
  if (tilstand.boble) tegnBoble(tilstand.boble.tekst);
}

/** En (rettet) vannrett bilderad v over den synlige delen av bildet, som skjermpunkter – skrå når bildet heller. */
function radPåSkjerm(p, v, n = 32) {
  const R = ramme(), venstre = Math.max(R.venstre, 0), høyre = Math.min(R.høyre, vis.b);
  return p.linje(v, (venstre - vis.ox) / vis.s, (høyre - vis.ox) / vis.s, n).map(([x, y]) => [vis.ox + x * vis.s, vis.oy + y * vis.s]);
}
/** En loddrett linje (konstant rettet kolonne u) fra raden v0 og ned til bunnen av bildet, som skjermpunkter. */
function kolonnePåSkjerm(p, u, v0) {
  return [p.fraRett(u, v0), p.fraRett(u, p.høyde)].map(([x, y]) => [vis.ox + x * vis.s, vis.oy + y * vis.s]);
}
function strekPunkter(pkt) { g.beginPath(); pkt.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }

function tegnHorisont(p) {
  const R = ramme(), pkt = radPåSkjerm(p, p.horisontY);
  const aktiv = tilstand.kalSteg === "horisont";
  g.strokeStyle = "#000"; g.lineWidth = aktiv ? 7 : 5;
  strekPunkter(pkt);
  g.strokeStyle = "#ffd400"; g.lineWidth = aktiv ? 3 : 2;
  g.setLineDash(aktiv ? [] : [12, 8]);
  strekPunkter(pkt); g.setLineDash([]);
  const hel = p.harHelning ? ` · helning ${komma(p.helning, 1)}°` : "";
  merkelapp((p.kamH != null ? "Horisont (flat mark på øyehøyde)" : "Horisont") + hel, pkt[0][0] + 10, pkt[0][1] - 8, "left");
  // Panorama: markér klokka 12
  if (p.panorama) {
    const x = tilSkjerm(p.xC, 0).x;
    g.strokeStyle = "#000"; g.lineWidth = 5; g.beginPath(); g.moveTo(x, R.topp); g.lineTo(x, R.bunn); g.stroke();
    g.strokeStyle = "#ffd400"; g.lineWidth = 2; g.setLineDash([10, 6]); g.stroke(); g.setLineDash([]);
    merkelapp("Klokka 12", x + 8, Math.max(R.topp, 0) + 24, "left");
  }
}

// Terrenglinja: der høydedata (og hus/skog) skulle møtt himmelen, sett fra kamerastedet. Ligger den feil i bildet,
// flytter du horisonten (loddrett) eller dreier retningen (sideveis).
let silhuettBuf = null;
function silhuettVinkel(p, θ) {
  const dem = p.dem, h = p.kamerahøyde, nøkkel = `${dem.retning}|${h}|${dem.hindringer.length}`;
  if (silhuettBuf?.dem !== dem || silhuettBuf.nøkkel !== nøkkel) silhuettBuf = { dem, nøkkel, a: new Float32Array(1441).fill(NaN) };
  const i = (θ / RAD + 180) * 4, i0 = Math.floor(i), f = i - i0;
  const hent = (k) => {
    k = ((k % 1440) + 1440) % 1440;
    if (Number.isNaN(silhuettBuf.a[k])) silhuettBuf.a[k] = dem.silhuett(((k / 4) - 180) * RAD, h);
    return silhuettBuf.a[k];
  };
  return hent(i0) * (1 - f) + hent(i0 + 1) * f;
}
function tegnSilhuett(p) {
  if (!tilstand.visSilhuett || p.kamerahøyde == null || !kartoppsett.harSted) return;
  const R = ramme(), venstre = Math.max(R.venstre, 0), høyre = Math.min(R.høyre, vis.b);
  const pkt = [];
  for (let sx = venstre; sx <= høyre; sx += 3) {
    const xi = (sx - vis.ox) / vis.s, θ = p.asimut(xi); // xi er her den rettede kolonnen
    if (!p.panorama && Math.abs(θ) > 1.45) continue;
    const ε = silhuettVinkel(p, θ);
    const yb = p.horisontY - (p.type === "equirekt" ? p.f * ε : p.type === "sylinder" ? p.f * Math.tan(ε) : p.f * Math.tan(ε) / Math.cos(θ));
    const [x, y] = p.fraRett(xi, yb);
    pkt.push([vis.ox + x * vis.s, vis.oy + y * vis.s]);
  }
  if (pkt.length < 2) return;
  const strek = () => { g.beginPath(); pkt.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  g.lineJoin = "round";
  g.strokeStyle = "#000"; g.lineWidth = 5; strek();
  g.strokeStyle = "#00d5ff"; g.lineWidth = 2.5; strek();
  const m = pkt[Math.floor(pkt.length / 2)];
  if (tilstand.kalSteg === "horisont" || tilstand.kalSteg === "overlay") tegnTopper(p, venstre, høyre);
  else merkelapp("Terrenglinje (høydedata)", Math.max(venstre + 10, m[0] - 80), Math.max(R.topp + 20, m[1] - 10), "left", 14);
}

/** Toppene i horisonten: lokale maksimum i silhuetten, med høyde over havet, avstand og navn fra Kartverket. */
let toppBuf = null;
const stedsnavn = new Map();
function topperI(p) {
  const dem = p.dem, h = p.kamerahøyde, nøkkel = `${dem.retning}|${h}|${dem.kø}|${dem.kn}|${p.xC}|${p.fovGrader}`;
  if (toppBuf?.dem === dem && toppBuf.nøkkel === nøkkel) return toppBuf.topper;
  // Silhuetten i 0,25°-steg over bildets bredde
  const θa = p.omløp ? -Math.PI : Math.max(-1.45, p.asimut(0)), θb = p.omløp ? Math.PI : Math.min(1.45, p.asimut(p.bredde));
  const N = Math.max(2, Math.round((θb - θa) / RAD * 4)), a = [];
  for (let i = 0; i <= N; i++) a.push(silhuettVinkel(p, θa + (θb - θa) * i / N));
  const kand = [];
  const V = 16; // ±4°
  for (let i = 1; i < N; i++) {
    if (a[i] <= 0.004) continue;
    let topp = true, lo = Infinity;
    for (let k = Math.max(0, i - V); k <= Math.min(N, i + V); k++) { if (a[k] > a[i]) { topp = false; break; } lo = Math.min(lo, a[k]); }
    if (topp && a[i] - lo > 0.15 * RAD) kand.push(i);
  }
  const topper = [];
  for (const i of kand.sort((x, y) => a[y] - a[x]).slice(0, 8)) {
    const θ = θa + (θb - θa) * i / N, sp = dem.silhuettPunkt(θ, h);
    if (sp && sp.d > 150) topper.push({ θ, ...sp, ...dem.tilLatLon(sp.ø, sp.n) });
  }
  toppBuf = { dem, nøkkel, topper };
  for (const t of topper) hentToppnavn(t);
  return topper;
}
function hentToppnavn(t) {
  const k = `${t.lat.toFixed(3)},${t.lon.toFixed(3)}`;
  if (stedsnavn.has(k)) { t.navn = stedsnavn.get(k); return; }
  stedsnavn.set(k, null);
  const r = Math.round(Math.min(1500, Math.max(400, t.d * 0.15)));
  fetch(`https://api.kartverket.no/stedsnavn/v1/punkt?nord=${t.lat.toFixed(5)}&ost=${t.lon.toFixed(5)}&koordsys=4258&radius=${r}&utkoordsys=4258&treffPerSide=50&side=1`)
    .then((s) => (s.ok ? s.json() : null))
    .then((j) => {
      const høyder = /^(ås|fjell|topp|haug|høyde|berg|kolle|nut|tind|egg|rygg|knaus|hammar|fjellområde|utsiktspunkt)/i;
      const n = (j?.navn ?? []).filter((x) => høyder.test(x.navneobjekttype ?? "")).sort((a, b) => a.meterFraPunkt - b.meterFraPunkt)[0];
      const navn = n?.stedsnavn?.[0]?.skrivemåte ?? null;
      stedsnavn.set(k, navn);
      if (navn) { t.navn = navn; tegnPåNytt(); }
    }).catch(() => {});
}
function tegnTopper(p, venstre, høyre) {
  if (!kartoppsett.harSted) return;
  const brukt = []; // etiketter som er tegnet (høyeste topp først), så de ikke overlapper
  for (const t of [...topperI(p)].sort((a, b) => b.a - a.a)) {
    const ui = p.xForVinkel(t.θ / RAD);
    const yb = p.horisontY - (p.type === "equirekt" ? p.f * t.a : p.type === "sylinder" ? p.f * Math.tan(t.a) : p.f * Math.tan(t.a) / Math.cos(t.θ));
    const [xi, yi] = p.fraRett(ui, yb), sx = vis.ox + xi * vis.s, sy = vis.oy + yi * vis.s;
    if (sx < venstre || sx > høyre) continue;
    g.fillStyle = "#00d5ff"; g.strokeStyle = "#000"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(sx, sy - 3); g.lineTo(sx - 6, sy - 13); g.lineTo(sx + 6, sy - 13); g.closePath(); g.fill(); g.stroke();
    const km = t.d >= 1000 ? `${komma(t.d / 1000, 1)} km` : `${Math.round(t.d / 10) * 10} m`;
    const tekst = `${t.navn ? `${t.navn} ` : ""}${Math.round(t.h)} moh · ${km}`, b = tekst.length * 7 + 10;
    let ly = sy - 20;
    while (brukt.some((e) => Math.abs(e.x - sx) < (e.b + b) / 2 && Math.abs(e.y - ly) < 18)) ly -= 18;
    brukt.push({ x: sx, y: ly, b });
    merkelapp(tekst, sx, ly, "center", 13);
  }
}

// ---------------------------------------------------------------- ⑦ høydeoverlay: høydekurver og avstandsbuer fra terrengdata
let overlayBuf = null;
function høydeoverlayData(p) {
  const dem = p.dem, h = p.kamerahøyde;
  const nøkkel = [p.horisontY, p.helning, h, p.fovGrader, p.xC, p.type, p.bredde, dem.retning, dem.kø, dem.kn, dem.h0].join("|");
  if (overlayBuf?.dem === dem && overlayBuf.nøkkel === nøkkel) return overlayBuf;
  const Nθ = 150, Nd = 170, maksD = Math.min(dem.radius * 0.95, 5000), minD = 6;
  const θs = [], ds = [];
  for (let i = 0; i < Nθ; i++) θs.push(p.omløp ? -Math.PI + 2 * Math.PI * i / (Nθ - 1) : Math.max(-1.45, Math.min(1.45, p.asimut(p.bredde * i / (Nθ - 1)))));
  for (let k = 0; k < Nd; k++) ds.push(minD * (maksD / minD) ** (k / (Nd - 1)));
  const X = new Float32Array(Nθ * Nd), Y = new Float32Array(Nθ * Nd), H = new Float32Array(Nθ * Nd), V = new Uint8Array(Nθ * Nd);
  for (let i = 0; i < Nθ; i++) {
    const sθ = Math.sin(θs[i]), cθ = Math.cos(θs[i]);
    let minY = Infinity;
    for (let k = 0; k < Nd; k++) {
      const o = i * Nd + k, x = sθ * ds[k], z = cθ * ds[k], gy = dem.høyde(x, z);
      const q = p.punkt(x, gy - ds[k] * ds[k] * 6.8e-8, z); // jordkrumning (med refraksjon)
      H[o] = gy + dem.h0;
      if (!q) continue;
      X[o] = q.x; Y[o] = q.y;
      V[o] = q.y < minY - 0.2 ? 1 : 0; // synlig når punktet ligger over alt som er nærmere (i bildet)
      minY = Math.min(minY, q.y);
    }
  }
  // Høydekurver (marching squares) i (retning, avstand)-rutenettet, bare der alle fire hjørner er synlige
  const [lo, hi] = [Math.min(...H), Math.max(...H)];
  const ekv = hi - lo > 250 ? 10 : 5;
  const kurver = [];
  const kant = (a, b, nivå) => { const t = (nivå - H[a]) / (H[b] - H[a]); return [X[a] + (X[b] - X[a]) * t, Y[a] + (Y[b] - Y[a]) * t]; };
  for (let nivå = Math.ceil(lo / ekv) * ekv; nivå <= hi; nivå += ekv) {
    for (let i = 0; i < Nθ - 1; i++) for (let k = 0; k < Nd - 1; k++) {
      const a = i * Nd + k, b = (i + 1) * Nd + k, c = (i + 1) * Nd + k + 1, d = i * Nd + k + 1;
      if (!(V[a] && V[b] && V[c] && V[d])) continue;
      const s = (H[a] >= nivå) | ((H[b] >= nivå) << 1) | ((H[c] >= nivå) << 2) | ((H[d] >= nivå) << 3);
      if (s === 0 || s === 15) continue;
      const e = [];
      if ((s & 1) !== ((s >> 1) & 1)) e.push(kant(a, b, nivå));
      if (((s >> 1) & 1) !== ((s >> 2) & 1)) e.push(kant(b, c, nivå));
      if (((s >> 2) & 1) !== ((s >> 3) & 1)) e.push(kant(c, d, nivå));
      if (((s >> 3) & 1) !== (s & 1)) e.push(kant(d, a, nivå));
      for (let m = 0; m + 1 < e.length; m += 2) kurver.push([e[m][0], e[m][1], e[m + 1][0], e[m + 1][1], nivå]);
    }
  }
  // Avstandsbuer langs terrenget
  const buer = [];
  for (const D of [50, 100, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 4000]) {
    if (D > maksD) break;
    let k = 0; while (k < Nd - 2 && ds[k + 1] < D) k++;
    const t = (D - ds[k]) / (ds[k + 1] - ds[k]), bit = [];
    let del = [];
    for (let i = 0; i < Nθ; i++) {
      const a = i * Nd + k, b = a + 1;
      if (V[a] && V[b]) del.push([X[a] + (X[b] - X[a]) * t, Y[a] + (Y[b] - Y[a]) * t]);
      else if (del.length) { bit.push(del); del = []; }
    }
    if (del.length) bit.push(del);
    buer.push({ D, bit });
  }
  overlayBuf = { dem, nøkkel, kurver, buer, ekv };
  return overlayBuf;
}
function tegnHøydeoverlay(p) {
  const o = høydeoverlayData(p), a = tilstand.overlayStyrke ?? 0.7;
  g.save();
  g.globalAlpha = a; g.lineCap = "round";
  const tykk = o.ekv * 5;
  for (const tykke of [false, true]) {
    g.beginPath();
    for (const [x1, y1, x2, y2, nivå] of o.kurver) {
      if ((nivå % tykk === 0) !== tykke) continue;
      const q1 = tilSkjerm(x1, y1), q2 = tilSkjerm(x2, y2);
      g.moveTo(q1.x, q1.y); g.lineTo(q2.x, q2.y);
    }
    g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = tykke ? 3.6 : 2.4; g.stroke();
    g.strokeStyle = tykke ? "#ff7a00" : "#ffb347"; g.lineWidth = tykke ? 2 : 1.1; g.stroke();
  }
  g.setLineDash([7, 5]);
  for (const { D, bit } of o.buer) {
    for (const del of bit) {
      if (del.length < 2) continue;
      g.beginPath(); del.forEach(([x, y], i) => { const q = tilSkjerm(x, y); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); });
      g.strokeStyle = "#000"; g.lineWidth = 3; g.stroke();
      g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke();
    }
    const lengst = bit.reduce((b, d) => (d.length > (b?.length ?? 0) ? d : b), null);
    if (lengst?.length > 4) { const m = lengst[Math.floor(lengst.length / 2)], q = tilSkjerm(m[0], m[1]); g.setLineDash([]); merkelapp(D >= 1000 ? `${komma(D / 1000, 1)} km` : `${D} m`, q.x, q.y - 4, "center", 12); g.setLineDash([7, 5]); }
  }
  g.setLineDash([]);
  // Etikett på noen tykke kurver
  let sist = -1e9;
  for (const [x1, y1, , , nivå] of o.kurver) {
    if (nivå % tykk !== 0) continue;
    const q = tilSkjerm(x1, y1);
    if (Math.abs(q.x - sist) < 160) continue;
    sist = q.x;
    g.globalAlpha = Math.min(1, a + 0.2);
    merkelapp(`${nivå} moh`, q.x, q.y - 3, "center", 11);
  }
  g.restore();
}
function visOverlayStatus() {
  const p = terreng.perspektiv, el = $("#overlay-status");
  if (!p) return;
  if (!p.dem) { el.textContent = "Last ned terrengdata i ④ for å se høydekurvene."; return; }
  if (!p.kalibrert) { el.textContent = "Beregn kalibreringen i ⑤ først."; return; }
  const o = høydeoverlayData(p);
  el.textContent = `Høydekurver hver ${o.ekv}. m (tykk hver ${o.ekv * 5}. m). Kamerahøyde ${komma(p.kamerahøyde, 2)} m, helning ${komma(p.helning, 2)}°, `
    + `klokka 12 = ${komma(kartoppsett.retning ?? 0, 1)}°, posisjon ${kartoppsett.lat.toFixed(6)}, ${kartoppsett.lon.toFixed(6)}.`;
}
$("#overlay-styrke").addEventListener("input", (e) => {
  tilstand.overlayStyrke = +e.target.value / 100;
  $("#overlay-styrke-verdi").textContent = `${e.target.value} %`;
  tegnPåNytt();
});
$$("[data-fin]").forEach((b) => b.addEventListener("click", () => {
  const p = terreng.perspektiv, [hva, a, c] = b.dataset.fin.split(":"), v = +a;
  if (!p) return;
  if (!p.kalibrert && hva !== "hel") { visHint("Beregn kalibreringen i ⑤ først", 2000); return; }
  settTilpasset(true); // finjusteringen skal ikke overstyres av den enkle utregningen
  if (hva === "hel") {
    p.helning = Math.max(-15, Math.min(15, Math.round((p.helning + v) * 100) / 100));
    p.lagre(terreng.bildeId); kjNøkkel = "";
    visHint(`Helning ${komma(p.helning, 2)}°`, 1000);
  }
  else if (hva === "retn") settKartRetning((kartoppsett.retning ?? 0) + v);
  else if (hva === "hor") { p.horisontY += v * Math.max(1, p.høyde / 1000); p.lagre(terreng.bildeId); }
  else if (hva === "kamh") { p.kamH = Math.max(0.2, Math.round((p.kamerahøyde + v) * 100) / 100); p.kamHAuto = false; p.ref = null; p.lagre(terreng.bildeId); synkKamH(); }
  else if (hva === "pos") {
    if (!kartoppsett.klar) return;
    const q = kartoppsett.fraLokal(v, +c);
    settKartSted(q.lat, q.lon, false);
  }
  oppdaterKalStatus(); visOverlayStatus(); tegnPåNytt();
}));

function tegnRefpunkt(p) {
  const q = tilSkjerm(p.ref.x, p.ref.y);
  sikte(q.x, q.y, "#ffd400");
  merkelapp(`${p.ref.avstand} m`, q.x + 18, q.y - 14, "left");
}

function tegnRutenett(p) {
  g.lineWidth = 1.5;
  g.font = "600 14px system-ui";
  // Avstandslinjer (vannrette)
  const R = ramme(), høyre = Math.min(R.høyre, vis.b), venstre = Math.max(R.venstre, 0);
  let forrigeY = Infinity;
  for (const d of [50, 100, 150, 200, 300, 400, 500, 600, 800, 1000]) {
    const y = tilSkjerm(0, p.yForAvstand(d)).y;
    if (y > R.bunn || y < R.topp) continue;
    if (forrigeY - y < 16) continue; // for tett mot horisonten – hopp over
    forrigeY = y;
    g.strokeStyle = "rgba(255,255,255,.55)";
    const pkt = radPåSkjerm(p, p.yForAvstand(d), 8);
    strekPunkter(pkt);
    const [hx, hy] = pkt[pkt.length - 1];
    merkelapp(`${d} m`, Math.min(høyre, hx) - 8, hy - 4, "right", 14);
  }
  // Klokkeretninger (loddrette linjer – konstant retning på flat mark). Panorama: hele runden.
  const yTopp = tilSkjerm(0, p.horisontY).y;
  for (const kl of p.panorama ? [6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5] : [9, 10, 11, 12, 1, 2, 3]) {
    const v = kl === 6 ? 180 : Perspektiv.vinkelForKlokke(kl);
    if (!p.panorama && Math.abs(v) >= 89) continue;
    const x = tilSkjerm(p.xForVinkel(v), 0).x;
    if (x < venstre || x > høyre) continue;
    g.strokeStyle = kl === 12 ? "rgba(255,212,0,.8)" : "rgba(255,255,255,.45)";
    g.setLineDash([6, 6]);
    if (p.harHelning) {
      const pkt = kolonnePåSkjerm(p, p.xForVinkel(v), p.horisontY);
      strekPunkter(pkt); g.setLineDash([]);
      merkelapp(`kl. ${kl}`, pkt[0][0], pkt[0][1] - 8, "center", 14);
      continue;
    }
    g.beginPath(); g.moveTo(x, yTopp); g.lineTo(x, R.bunn); g.stroke();
    g.setLineDash([]);
    merkelapp(`kl. ${kl}`, x, yTopp - 8, "center", 14);
  }
}

function tegnTestpunkt(p) {
  const { x, y } = tilstand.testpunkt;
  const b = p.tilBakke(x, y);
  const q = tilSkjerm(x, y);
  if (!b) { sikte(q.x, q.y, "#ff5050"); merkelapp(p.underHorisont(x, y) ? "Bak skytteren – utenfor sektoren" : "Over horisonten", q.x + 18, q.y - 14, "left"); return; }
  // Målskive 1 × 1,8 m, skalert etter avstand
  const m = p.skalaVed(b.sideavvik, b.avstand) * vis.s;
  const bb = 1 * m, hh = 1.8 * m;
  g.fillStyle = "#e8dcb5"; g.strokeStyle = "#000"; g.lineWidth = 1;
  g.fillRect(q.x - bb / 2, q.y - hh, bb, hh); g.strokeRect(q.x - bb / 2, q.y - hh, bb, hh);
  g.fillStyle = "#000";
  g.beginPath(); g.arc(q.x, q.y - hh * 0.62, Math.max(1, bb * 0.18), 0, Math.PI * 2); g.fill();
  sikte(q.x, q.y, "#00e5ff");
  const kl = Perspektiv.klokke(p.vinkler(x, y).θ / RAD);
  const side = Math.round(b.sideavvik);
  if (b.på === "dekning") {
    merkelapp(`${Math.round(p.panorama ? b.r : b.avstand)} m · kl. ${kl} · ${side === 0 ? "midt" : `${Math.abs(side)} m ${side < 0 ? "venstre" : "høyre"}`}`, q.x + 18, q.y + 26, "left");
    const mat = VEGGMATERIALER.find((m) => m.id === b.dekning?.materiale)?.navn ?? "dekning";
    merkelapp(`treffer «${b.dekning?.navn ?? "dekning"}» (${mat.toLowerCase()})`, q.x + 18, q.y + 46, "left", 14);
    return;
  }
  merkelapp(`${b.utenfor ? "≈ " : ""}${Math.round(p.panorama ? b.r : b.avstand)} m · kl. ${kl} · ${side === 0 ? "midt" : `${Math.abs(side)} m ${side < 0 ? "venstre" : "høyre"}`}`, q.x + 18, q.y + 26, "left");
  if (p.dem) {
    const g = p.grunnY(b.sideavvik, b.avstand), dh = Math.round(g);
    const høyde = `${dh === 0 ? "samme høyde som deg" : `${Math.abs(dh)} m ${dh < 0 ? "lavere" : "høyere"} enn deg`}`;
    const tekst = b.utenfor ? "utenfor høydedataene – grovt anslag"
      : b.på ? `${b.på === "bygg" ? `treffer veggen på ${b.hinder?.navn ? `«${b.hinder.navn}»` : "en bygning"}` : "treffer skogkanten"}, ${komma(Math.max(0, b.y - g), 1)} m over bakken`
      : høyde;
    merkelapp(tekst, q.x + 18, q.y + 46, "left", 14);
  }
}

function sikte(x, y, farge) {
  g.lineWidth = 5; g.strokeStyle = "#000";
  const kryss = () => { g.beginPath(); g.arc(x, y, 12, 0, Math.PI * 2);
    g.moveTo(x - 20, y); g.lineTo(x - 5, y); g.moveTo(x + 5, y); g.lineTo(x + 20, y);
    g.moveTo(x, y - 20); g.lineTo(x, y - 5); g.moveTo(x, y + 5); g.lineTo(x, y + 20); g.stroke(); };
  kryss(); g.lineWidth = 2.5; g.strokeStyle = farge; kryss();
}

function merkelapp(tekst, x, y, just = "left", str = 17) {
  g.font = `700 ${str}px system-ui`; g.textAlign = just; g.textBaseline = "alphabetic";
  g.lineWidth = 4; g.strokeStyle = "rgba(0,0,0,.85)"; g.strokeText(tekst, x, y);
  g.fillStyle = "#fff"; g.fillText(tekst, x, y);
}

// Kikkert: rund ramme, sikteskala i streker (6400 per runde) og forstørrelse.
function tegnKikkert(p) {
  const cx = fit.b / 2, cy = fit.h / 2, r = Math.min(fit.b, fit.h) * 0.47;
  g.save();
  // Mørkt utenfor linsa, myk kant innenfor
  g.fillStyle = "#050505";
  g.beginPath(); g.rect(0, 0, fit.b, fit.h); g.arc(cx, cy, r, 0, Math.PI * 2, true); g.fill("evenodd");
  const kant = g.createRadialGradient(cx, cy, r * 0.82, cx, cy, r);
  kant.addColorStop(0, "rgba(0,0,0,0)"); kant.addColorStop(1, "rgba(0,0,0,.75)");
  g.fillStyle = kant; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  // Sikteskala: streker horisontalt og loddrett, merke hver 5., lang hver 10.
  const pxPerStrek = p.f * vis.s * (2 * Math.PI / 6400);
  g.strokeStyle = "rgba(0,0,0,.85)"; g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(cx - r, cy); g.lineTo(cx - 6, cy); g.moveTo(cx + 6, cy); g.lineTo(cx + r, cy);
  g.moveTo(cx, cy + 6); g.lineTo(cx, cy + r * 0.6);
  if (pxPerStrek * 5 > 6) {
    for (let i = 5; i * pxPerStrek < r; i += 5) {
      const l = i % 10 === 0 ? 9 : 5;
      for (const sx of [-1, 1]) { g.moveTo(cx + sx * i * pxPerStrek, cy - l); g.lineTo(cx + sx * i * pxPerStrek, cy + l); }
      if (i * pxPerStrek < r * 0.6) { g.moveTo(cx - l, cy + i * pxPerStrek); g.lineTo(cx + l, cy + i * pxPerStrek); }
    }
  }
  g.stroke();
  if (pxPerStrek * 10 > 18) {
    g.fillStyle = "rgba(0,0,0,.85)"; g.font = "600 11px system-ui"; g.textAlign = "center"; g.textBaseline = "top";
    for (let i = 10; i * pxPerStrek < r * 0.9; i += 10) for (const sx of [-1, 1]) g.fillText(String(i), cx + sx * i * pxPerStrek, cy + 11);
  }
  // Forstørrelse og avstand midt i kikkerten
  const b = p.tilBakke(tilstand.kikkert.cx, tilstand.kikkert.cy);
  merkelapp(`${tilstand.kikkert.zoom}×${b ? ` · ${Math.round(b.r / 10) * 10} m` : ""}`, cx, cy - r + 26, "center", 16);
  g.restore();
}

// Grunnpunkter: markør og navn. valgt = id som framheves.
function tegnGrunnpunkter(p, liste, valgt) {
  for (const gp of liste) {
    const b = grunnpunkter.bildepunkt(gp, p);
    if (!b) continue;
    const q = tilSkjerm(b.x, b.y);
    const er = gp.id === valgt;
    if (!grunnpunkter.harBilde(gp)) {
      // Bare plassert i skissen: vis hvor skissen sier det er (stiplet), til det plasseres i bildet
      g.setLineDash([4, 4]); g.lineWidth = 2; g.strokeStyle = er ? "#ffd400" : "#fff";
      g.beginPath(); g.arc(q.x, q.y, 9, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      merkelapp(`${gp.navn} (fra skissen)`, q.x + 14, q.y - 8, "left", 14);
      continue;
    }
    g.lineWidth = 4; g.strokeStyle = "#000";
    g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(q.x, q.y - 26); g.stroke();
    g.lineWidth = 2; g.strokeStyle = er ? "#ffd400" : "#fff";
    g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(q.x, q.y - 26); g.stroke();
    g.fillStyle = er ? "#ffd400" : "#fff"; g.strokeStyle = "#000"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(q.x, q.y - 26); g.lineTo(q.x + 14, q.y - 21); g.lineTo(q.x, q.y - 16); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.arc(q.x, q.y, 4, 0, Math.PI * 2); g.fill(); g.stroke();
    merkelapp(gp.navn, q.x + 18, q.y - 14, "left", 15);
  }
}

// Pekehånd: nr. 2s høyre arm kommer inn nederst og peker med flat, loddrett hånd
// (tommel opp, lillefinger ned) mot punktet. Animeres ut og inn.
const HÅND_UT_MS = 260, HÅND_MS = 320, HÅND_HOLD_MS = 4000;
function tegnHånd(h) {
  const nå = performance.now();
  let ext = Math.min(1, (nå - h.t0) / HÅND_UT_MS);
  if (h.ned) ext = Math.max(0, 1 - (nå - h.ned) / HÅND_MS);
  ext = ext * ext * (3 - 2 * ext);
  if (ext <= 0) return;
  const W = fit.b, H = fit.h, U = Math.min(W, H);
  const T = tilSkjerm(h.bx, h.by);
  const S = { x: W * 0.7, y: H + U * 0.12 };                   // skulderen, under bildekanten
  let dx = T.x - S.x, dy = T.y - S.y;
  const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  let vx = dy, vy = -dx; if (vy > 0) { vx = -vx; vy = -vy; }  // «opp» på tvers av armen
  const L = Math.min(l * 0.8, U * 1.0) * ext;                  // armlengde (til fingertuppene)
  const hl = U * 0.17, hp = U * 0.082;                         // håndas lengde og høyde
  const P = (u, v, o = S) => [o.x + dx * u + vx * v, o.y + dy * u + vy * v];
  const vrist = { x: S.x + dx * (L - hl), y: S.y + dy * (L - hl) };
  g.save();
  g.lineJoin = "round";
  // Erme (kamuflasje) som smalner mot vristen
  const w0 = U * 0.12, w1 = U * 0.058;
  const erme = [P(0, w0), P(L - hl, w1), P(L - hl, -w1), P(0, -w0)];
  const gr = g.createLinearGradient(...P(0, w0), ...P(0, -w0));
  gr.addColorStop(0, "#66704a"); gr.addColorStop(0.5, "#4f5a37"); gr.addColorStop(1, "#343c24");
  g.fillStyle = gr; g.strokeStyle = "#1c2114"; g.lineWidth = 2;
  g.beginPath(); erme.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
  // Kamuflasjeflekker
  g.save(); g.clip();
  g.fillStyle = "rgba(40,48,28,.55)";
  for (let i = 0; i < 9; i++) {
    const [x, y] = P((L - hl) * ((i * 0.37) % 1), (((i * 0.61) % 1) - 0.5) * w0 * 1.4);
    g.beginPath(); g.ellipse(x, y, U * 0.03, U * 0.014, Math.atan2(dy, dx), 0, Math.PI * 2); g.fill();
  }
  g.restore();
  // Mansjett
  g.fillStyle = "#3a4229";
  g.beginPath(); [P(-U * 0.012, w1 * 1.08, vrist), P(U * 0.01, w1 * 1.02, vrist), P(U * 0.01, -w1 * 1.02, vrist), P(-U * 0.012, -w1 * 1.08, vrist)]
    .forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
  // Hånda sett fra siden: flat og loddrett, fingrene strakt mot målet, tommelen øverst
  const hånd = [
    [0, hp * 0.46], [hl * 0.42, hp * 0.5], [hl * 0.97, hp * 0.3], [hl, hp * 0.16],
    [hl * 0.96, hp * 0.02], [hl * 0.88, -hp * 0.3], [hl * 0.8, -hp * 0.46], [hl * 0.45, -hp * 0.55], [0, -hp * 0.5],
  ].map(([u, v]) => P(u, v, vrist));
  const hg = g.createLinearGradient(...P(0, hp * 0.5, vrist), ...P(0, -hp * 0.55, vrist));
  hg.addColorStop(0, "#e0b08a"); hg.addColorStop(0.6, "#c99470"); hg.addColorStop(1, "#9c6e4f");
  g.fillStyle = hg; g.strokeStyle = "#5c3d2a"; g.lineWidth = 1.6;
  g.beginPath(); hånd.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
  // Fingerskiller
  g.strokeStyle = "rgba(92,61,42,.55)"; g.lineWidth = 1.2;
  for (const v of [0.18, -0.12, -0.32]) {
    g.beginPath(); g.moveTo(...P(hl * 0.5, hp * v, vrist)); g.lineTo(...P(hl * (0.9 - Math.abs(v) * 0.2), hp * v * 0.9, vrist)); g.stroke();
  }
  // Tommel langs oversiden
  const tommel = [P(hl * 0.08, hp * 0.44, vrist), P(hl * 0.3, hp * 0.66, vrist), P(hl * 0.56, hp * 0.62, vrist), P(hl * 0.5, hp * 0.48, vrist)];
  g.fillStyle = "#d6a47e"; g.strokeStyle = "#5c3d2a"; g.lineWidth = 1.6;
  g.beginPath(); tommel.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

// Skytteren ligger til høyre for nr. 2, utenfor bildet – boblen vises i høyre kant.
function tegnBoble(tekst) {
  tekst = `Skytter: ${tekst}`;
  g.font = "700 20px system-ui"; g.textAlign = "center"; g.textBaseline = "middle";
  const b = g.measureText(tekst).width + 28, h = 40;
  const høyreKant = Math.min(fit.b, fit.b - fit.ox) - 12;
  const x = høyreKant - b / 2, y = Math.max(fit.oy, 0) + 34;
  g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 3;
  g.beginPath(); g.roundRect(x - b / 2, y - h / 2, b, h, 10); g.fill(); g.stroke();
  g.fillStyle = "#000"; g.fillText(tekst, x, y);
}

// ---------------------------------------------------------------- skisse (kart ovenfra)
// Egen stilling nederst på midten, avstandsringer og klokkeretninger. Grunnpunkter vises der skissen
// sier de er (fylt) eller der bildet sier de er (hul). I Øv vises valgt grunnpunkt med klokke rundt
// seg (12 = rett bort fra oss) og punktet en målangivelse fra det peker på.
const skisseAktiv = () => tilstand.skisse.på && !!terreng.perspektiv?.kalibrert &&
  (tilstand.modus === "øv" || tilstand.modus === "oppsett" || (tilstand.modus === "kalibrer" && tilstand.kalSteg === "grunnpunkter"));

function skisseMål() {
  const p = terreng.perspektiv;
  let maks = tilstand.skisse.maksM;
  if (!maks) {
    const d = grunnpunkter.liste.map((gp) => grunnpunkter.skissepunkt(gp, p)).filter(Boolean).map((q) => Math.hypot(q.x, q.z));
    maks = Math.max(300, Math.ceil(Math.max(0, ...d) * 1.2 / 100) * 100);
  }
  const O = { x: fit.b / 2, y: fit.h - 46 };
  const sk = Math.min((fit.h - 100) / maks, (fit.b - 40) / (2 * maks * 0.87)); // klokka 10–2 får alltid plass
  return { maks, O, sk, til: (x, z) => ({ x: O.x + x * sk, y: O.y - z * sk }), fra: (X, Y) => ({ x: (X - O.x) / sk, z: (O.y - Y) / sk }) };
}

function tegnSkisse(p) {
  const S = skisseMål(), { O, sk, maks, til } = S;
  g.fillStyle = "#f2eedf"; g.fillRect(0, 0, fit.b, fit.h);
  if (p.dem) { // relieff, skog og hus fra terrengdata, dreid så klokka 12 peker oppover
    const sb = p.dem.skisseBilde(), ψ = p.dem.retning * RAD, s = sk * sb.meterPerPiksel, m = (sb.N - 1) / 2;
    g.save();
    g.setTransform(s * Math.cos(ψ), -s * Math.sin(ψ), s * Math.sin(ψ), s * Math.cos(ψ),
      O.x - s * m * (Math.cos(ψ) + Math.sin(ψ)), O.y + s * m * (Math.sin(ψ) - Math.cos(ψ)));
    g.translate(-p.dem.kø / sb.meterPerPiksel, p.dem.kn / sb.meterPerPiksel); // kamerastedet kan ligge utenfor sentrum
    g.imageSmoothingEnabled = true;
    g.globalAlpha = 0.7;
    g.drawImage(sb.lerret, 0, 0);
    g.restore();
  }
  // Bildeutsnittet (det kameraet ser)
  const halv = p.fovGrader / 2 * Math.PI / 180;
  g.fillStyle = "rgba(120,150,90,.14)";
  g.beginPath(); g.moveTo(O.x, O.y); g.arc(O.x, O.y, maks * sk, -Math.PI / 2 - halv, -Math.PI / 2 + halv); g.closePath(); g.fill();
  // Avstandsringer
  const steg = maks <= 300 ? 50 : maks <= 1200 ? 100 : 200;
  g.lineWidth = 1; g.font = "600 12px system-ui"; g.textAlign = "left"; g.textBaseline = "middle";
  for (let d = steg; d <= maks + 1e-6; d += steg) {
    const viktig = d % (steg * 2) === 0 || steg === 200;
    g.strokeStyle = viktig ? "rgba(60,60,50,.45)" : "rgba(60,60,50,.2)";
    g.beginPath(); g.arc(O.x, O.y, d * sk, Math.PI, 2 * Math.PI); g.stroke();
    if (viktig) { g.fillStyle = "#555"; g.fillText(`${d} m`, O.x + 4, O.y - d * sk - 7); }
  }
  // Klokkeretninger 9–3
  g.textAlign = "center";
  for (let kl = -3; kl <= 3; kl++) {
    const a = kl * Math.PI / 6, e = til(Math.sin(a) * maks, Math.cos(a) * maks);
    g.strokeStyle = kl === 0 ? "rgba(60,60,50,.45)" : "rgba(60,60,50,.2)";
    g.setLineDash(kl === 0 ? [] : [5, 5]);
    g.beginPath(); g.moveTo(O.x, O.y); g.lineTo(e.x, e.y); g.stroke();
    g.setLineDash([]);
    const t = til(Math.sin(a) * maks * 1.04, Math.cos(a) * maks * 1.04);
    g.fillStyle = "#333"; g.font = "700 14px system-ui"; g.fillText(String(kl <= 0 ? 12 + kl : kl), t.x, Math.min(t.y, O.y - 8));
  }
  // Egen stilling
  g.fillStyle = "#1f4d8f"; g.strokeStyle = "#000"; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(O.x, O.y - 12); g.lineTo(O.x - 9, O.y + 6); g.lineTo(O.x + 9, O.y + 6); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = "#1f4d8f"; g.font = "700 13px system-ui"; g.fillText("Egen stilling", O.x, O.y + 22);

  // Skytterens sikte
  const sik = skytter?.sikte;
  if (sik && tilstand.modus === "øv") {
    const q = til(sik.avstand * Math.sin(sik.vinkel), sik.avstand * Math.cos(sik.vinkel));
    g.strokeStyle = "#c00"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(q.x - 7, q.y); g.lineTo(q.x + 7, q.y); g.moveTo(q.x, q.y - 7); g.lineTo(q.x, q.y + 7); g.stroke();
  }

  // Scenario: startlinjer og ruter
  if (tilstand.modus === "oppsett") tegnScenarioISkisse(S);
  // Fiender og kjøretøy som er ute
  if (tilstand.modus === "øv") {
    for (const s of [...fiender.soldater, ...fiender.kjøretøy]) {
      if (!s.synlig) continue;
      const q = til(s.x, s.z);
      g.fillStyle = s.levende ? "#c00" : "#777"; g.strokeStyle = "#000"; g.lineWidth = 1;
      if (s.kjøretøy) { g.fillRect(q.x - 6, q.y - 4, 12, 8); g.strokeRect(q.x - 6, q.y - 4, 12, 8); }
      else { g.beginPath(); g.arc(q.x, q.y, 3.5, 0, Math.PI * 2); g.fill(); g.stroke(); }
    }
  }

  // Grunnpunkter
  const valgt = tilstand.modus === "øv" ? tilstand.gp.valgt : tilstand.skisse.plasser?.id;
  for (const gp of grunnpunkter.liste) {
    const sp = grunnpunkter.skissepunkt(gp, p);
    if (!sp) continue;
    const q = til(sp.x, sp.z), er = gp.id === valgt, fylt = grunnpunkter.harSkisse(gp);
    // Avvik mellom skisse og bilde
    if (fylt && grunnpunkter.harBilde(gp)) {
      const r = p.tilBakke(gp.u * p.bredde, gp.v * p.høyde);
      if (r && Math.hypot(r.sideavvik - sp.x, r.avstand - sp.z) > 5) {
        const b = til(r.sideavvik, r.avstand);
        g.strokeStyle = "rgba(180,60,20,.7)"; g.setLineDash([3, 3]); g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
        g.strokeStyle = "rgba(180,60,20,.8)"; g.beginPath(); g.arc(b.x, b.y, 4, 0, Math.PI * 2); g.stroke();
      }
    }
    g.lineWidth = 2; g.strokeStyle = "#000";
    g.fillStyle = er ? "#ffd400" : fylt ? "#8c3b2e" : "#f2eedf";
    g.beginPath(); g.arc(q.x, q.y, 7, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = "#111"; g.font = "700 14px system-ui"; g.textAlign = "left"; g.textBaseline = "middle";
    g.fillText(`${gp.navn}`, q.x + 11, q.y - 1);
    g.fillStyle = "#555"; g.font = "500 12px system-ui";
    g.fillText(`${Math.round(Math.hypot(sp.x, sp.z) / 10) * 10} m${fylt ? "" : " (fra bildet)"}`, q.x + 11, q.y + 13);
    if (er && tilstand.modus === "øv") tegnGpKlokke(S, sp);
  }
  g.textBaseline = "alphabetic";
}

/** Klokke rundt valgt grunnpunkt (12 = bort fra oss) og punktet valgt klokke/avstand peker på. */
function tegnGpKlokke(S, sp) {
  const { til, sk } = S, q = til(sp.x, sp.z);
  const l = Math.hypot(sp.x, sp.z) || 1, ux = sp.x / l, uz = sp.z / l;
  const r = Math.max(30, tilstand.gp.avstand * sk);
  const retning = (kl) => { const θ = (kl % 12) * Math.PI / 6; return { x: Math.sin(θ) * uz + Math.cos(θ) * ux, z: -Math.sin(θ) * ux + Math.cos(θ) * uz }; };
  g.strokeStyle = "rgba(200,150,0,.8)"; g.lineWidth = 1.5;
  g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#7a5a00"; g.font = "700 12px system-ui"; g.textAlign = "center"; g.textBaseline = "middle";
  for (const kl of [12, 3, 6, 9]) {
    const d = retning(kl), t = { x: q.x + d.x * (r + 11), y: q.y - d.z * (r + 11) };
    g.fillText(String(kl), t.x, t.y);
  }
  if (!tilstand.gp.avstand) { // ved grunnpunktet: bare en ring rundt det
    g.strokeStyle = "#c00"; g.lineWidth = 2.5;
    g.beginPath(); g.arc(q.x, q.y, Math.max(8, doktrine.grunnpunkt.ved_m * sk), 0, Math.PI * 2); g.stroke();
    return;
  }
  const d = retning(tilstand.gp.klokke), m = { x: q.x + d.x * tilstand.gp.avstand * sk, y: q.y - d.z * tilstand.gp.avstand * sk };
  g.strokeStyle = "#c00"; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(m.x, m.y); g.stroke();
  g.fillStyle = "#c00"; g.beginPath(); g.arc(m.x, m.y, 5, 0, Math.PI * 2); g.fill();
}

let skisseDra = null;
function skissePunkt(ev) {
  const r = lerret.getBoundingClientRect();
  return { X: ev.clientX - r.left, Y: ev.clientY - r.top };
}
function treffGrunnpunkt(X, Y, S) {
  const p = terreng.perspektiv;
  let best = null, bestD = 16;
  for (const gp of grunnpunkter.liste) {
    const sp = grunnpunkter.skissepunkt(gp, p);
    if (!sp) continue;
    const q = S.til(sp.x, sp.z), d = Math.hypot(q.x - X, q.y - Y);
    if (d < bestD) { best = gp; bestD = d; }
  }
  return best;
}
function skisseNed(ev) {
  const S = skisseMål(), { X, Y } = skissePunkt(ev), m = S.fra(X, Y);
  if (tilstand.modus === "oppsett") { skisseScenarioNed(ev, m); return; }
  const treff = treffGrunnpunkt(X, Y, S);
  if (tilstand.modus === "øv") { if (treff) velgGrunnpunkt(treff.id); return; }
  // Kalibrer ②
  if (m.z < 5) { visHint("Grunnpunktet må ligge foran egen stilling", 1800); return; }
  const pl = tilstand.skisse.plasser;
  if (pl?.hvor === "skisse") {
    grunnpunkter.settSkisse(pl.id, m.x, m.z);
    visHint(`«${grunnpunkter.finn(pl.id)?.navn}» plassert i skissen`, 1800);
    tilstand.skisse.plasser = null;
  } else if (treff) {
    lerret.setPointerCapture(ev.pointerId);
    skisseDra = { id: treff.id, flyttet: false, x: X, y: Y };
    return;
  } else {
    const felt = $("#gp-navn");
    const navn = felt.value.trim() || `Grunnpunkt ${grunnpunkter.liste.length + 1}`;
    grunnpunkter.leggTilSkisse(navn, m.x, m.z);
    felt.value = "";
    visHint(`«${navn}» lagt til i skissen (${Math.round(Math.hypot(m.x, m.z))} m) – plasser det i bildet med 📷`, 2500);
  }
  visGrunnpunktliste(); visGrunnpunktvalg(); settHint(); tegnPåNytt();
}
function skisseFlytt(ev) {
  const { X, Y } = skissePunkt(ev);
  if (skisseDra.linje) { const m = skisseMål().fra(X, Y); if (m.z > 5) { skisseDra.linje.b = { x: m.x, z: m.z }; tegnPåNytt(); } return; }
  if (Math.hypot(X - skisseDra.x, Y - skisseDra.y) > 4) skisseDra.flyttet = true;
  if (!skisseDra.flyttet) return;
  const m = skisseMål().fra(X, Y);
  if (m.z < 5) return;
  grunnpunkter.settSkisse(skisseDra.id, m.x, m.z, false);
  tegnPåNytt();
}
function skisseOpp() {
  if (skisseDra.linje) { skisseDra = null; linjeFerdig(); return; }
  if (skisseDra.flyttet) { grunnpunkter.lagre(); visGrunnpunktliste(); visGrunnpunktvalg(); }
  skisseDra = null;
}
function settSkisse(på) {
  tilstand.skisse.på = på;
  if (på && tilstand.kikkert.på) settKikkert(false);
  oppdaterSceneknapper(); settHint(); tegnPåNytt();
}

// ---------------------------------------------------------------- pekerhendelser
let drar = false, panoDra = null;
/** Hold panoramautsnittet innenfor bildet loddrett (og sideveis når det ikke går rundt). */
function begrensPano() {
  const pa = tilstand.pano, c = begrensBlikk(pa.cx, pa.cy, fit.s);
  pa.cx = c.x; pa.cy = c.y;
}
/** Snu i panoramaet: grader (+ = høyre). Gjelder utsnittet som vises nå. */
function snuPano(grader) {
  const p = terreng.perspektiv; if (!p?.panorama) return;
  const dx = p.f * grader * Math.PI / 180;
  if (blikkAktiv()) { const bl = tilstand.blikk; bl.målX = (bl.målX ?? bl.cx) + dx; if (!omløp()) { const c = begrensBlikk(bl.målX, bl.målY, fit.s * bl.zoom); bl.målX = c.x; } }
  else if (kikkertAktiv()) settKikkertSenter(tilstand.kikkert.cx + dx, tilstand.kikkert.cy);
  else { panoSenter(); tilstand.pano.cx += dx; begrensPano(); }
  tegnPåNytt();
}
$("#pano-venstre").addEventListener("click", () => snuPano(-30));
$("#pano-høyre").addEventListener("click", () => snuPano(30));
// Zoom under Kalibrer/Oppsett: musehjul, 🔍-knappene eller knip med to fingre; dra med høyre museknapp (eller to
// fingre) for å flytte utsnittet.
const pekere = new Map();
let knip = null, zoomDra = null;
function startKnip() {
  const [a, b] = [...pekere.values()];
  oppdaterVis();
  const r = lerret.getBoundingClientRect(), mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
  knip = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: tilstand.zoom.z, bx: (mx - vis.ox) / vis.s, by: (my - vis.oy) / vis.s };
  drar = false; tilstand.lupe = null; zoomDra = null;
}
function flyttKnip() {
  const [a, b] = [...pekere.values()], zm = tilstand.zoom;
  const r = lerret.getBoundingClientRect(), mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
  zm.z = Math.max(1, Math.min(10, knip.z0 * Math.hypot(a.x - b.x, a.y - b.y) / knip.d0));
  const s = fit.s * zm.z;
  zm.cx = knip.bx - (mx - fit.b / 2) / s; zm.cy = knip.by - (my - fit.h / 2) / s;
  if (zm.z <= 1.001) { zm.z = 1; zm.cx = zm.cy = null; }
  oppdaterSceneknapper(); tegnPåNytt();
}
function startZoomDra(ev) {
  lerret.setPointerCapture(ev.pointerId);
  zoomDra = { x: ev.clientX, y: ev.clientY, cx: tilstand.zoom.cx, cy: tilstand.zoom.cy };
}
lerret.addEventListener("pointerdown", (ev) => {
  if (!terreng.bilde) return;
  if (ev.pointerType === "touch") {
    pekere.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pekere.size === 2 && zoombar()) { startKnip(); return; }
  }
  if (skisseAktiv()) { skisseNed(ev); return; }
  if (tilstand.modus === "oppsett") { oppsettNed(ev); return; }
  if (tilstand.modus === "øv") {
    if (kikkertAktiv()) startPanorering(ev);
    else if (tilstand.rifle.på && ev.button === 0) skytRifle(ev);
    else startBlikk(ev);
    return;
  }
  if (tilstand.modus !== "kalibrer") return;
  lerret.setPointerCapture(ev.pointerId);
  if (ev.pointerType === "mouse" && ev.button === 2) {
    if (zoomAktiv()) { startZoomDra(ev); return; }
    if (erPanorama()) { panoDra = { x: ev.clientX, y: ev.clientY, ...panoSenter() }; return; }
  }
  drar = true;
  håndterPeker(ev, true);
});
lerret.addEventListener("pointermove", (ev) => {
  if (pekere.has(ev.pointerId)) pekere.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (knip) { if (pekere.size >= 2) flyttKnip(); return; }
  if (zoomDra) {
    const zm = tilstand.zoom, s = fit.s * zm.z;
    zm.cx = zoomDra.cx - (ev.clientX - zoomDra.x) / s; zm.cy = zoomDra.cy - (ev.clientY - zoomDra.y) / s;
    tegnPåNytt(); return;
  }
  if (panoDra) { const pa = tilstand.pano; pa.cx = panoDra.cx - (ev.clientX - panoDra.x) / vis.s; pa.cy = panoDra.cy - (ev.clientY - panoDra.y) / vis.s; begrensPano(); tegnPåNytt(); }
  if (tilstand.kj.fase === "dekning-male" && tilstand.modus === "kalibrer" && tilstand.kalSteg === "kjennetegn") {
    const r = lerret.getBoundingClientRect();
    tilstand.pensel.peker = { x: ev.clientX - r.left, y: ev.clientY - r.top };
    if (!drar) tegnPåNytt();
  }
  if (drar) håndterPeker(ev, false);
  if (linjeDrar) flyttLinje(ev);
  if (panorering) panorer(ev);
  if (blikkDra) draBlikk(ev);
  if (tilstand.rifle.på) { const r = lerret.getBoundingClientRect(); tilstand.rifle.sikte = { x: ev.clientX - r.left, y: ev.clientY - r.top }; tegnPåNytt(); }
  if (skisseDra) skisseFlytt(ev);
});
// Høyre museknapp brukes til å se rundt – ingen kontekstmeny over bildet
lerret.addEventListener("contextmenu", (ev) => ev.preventDefault());
const slipp = (ev) => {
  pekere.delete(ev.pointerId);
  if (knip) { if (pekere.size < 2) knip = null; return; }
  if (zoomDra) { zoomDra = null; return; }
  if (drar && tilstand.lupe && ev.type === "pointerup") { const l = tilstand.lupe; tilstand.lupe = null; drar = false; bildepunktSatt({ x: l.bx, y: l.by }); terreng.perspektiv.lagre(terreng.bildeId); return; }
  tilstand.lupe = null;
  if (drar && tilstand.kj.fase === "dekning-male" && tilstand.modus === "kalibrer") { drar = false; malSlutt(); return; }
  if (panoDra) { panoDra = null; return; } if (skisseDra) { skisseOpp(ev); return; } if (blikkDra) { avsluttBlikk(ev); return; } if (panorering) { avsluttPanorering(ev); return; } if (linjeDrar) { avsluttLinje(); return; } if (drar) { drar = false; terreng.perspektiv.lagre(terreng.bildeId); oppdaterKalStatus(); } };
lerret.addEventListener("pointerup", slipp);
lerret.addEventListener("pointercancel", slipp);

function håndterPeker(ev, første) {
  const p = terreng.perspektiv;
  const b = tilBildekoord(ev);
  if (!p.omløp) b.x = Math.max(0, Math.min(p.bredde, b.x));
  b.y = Math.max(0, Math.min(p.høyde, b.y));
  switch (tilstand.kalSteg) {
    case "horisont":
      p.horisontY = p.horisontGjennom(b.x, b.y);
      settTilpasset(true); // manuell justering skal ikke overstyres
      break;
    case "ref":
      if (!p.underHorisont(b.x, b.y, 2)) { if (første) visHint("Punktet må være under horisonten", 1800); return; }
      p.ref = { x: b.x, y: b.y, avstand: tilstand.refAvstand };
      p.kamH = null; p.kamHAuto = true; synkKamH(); // uten kart: kamerahøyden regnes ut fra horisonten og avstanden
      if (tilstand.refGp) { grunnpunkter.settBilde(tilstand.refGp, b.x, b.y, p); visGrunnpunktliste(); }
      break;
    case "kontroll":
      tilstand.testpunkt = b;
      break;
    case "grunnpunkter":
    case "kjennetegn": {
      if (tilstand.kalSteg === "kjennetegn" && tilstand.kj.fase === "dekning-male") { mal(b, første, ev); return; }
      // Lupa viser hvor punktet havner mens fingeren er nede – punktet settes når du slipper
      if (tilstand.kalSteg === "kjennetegn" && !kjBildefase()) return;
      const r = lerret.getBoundingClientRect();
      tilstand.lupe = { sx: ev.clientX - r.left, sy: ev.clientY - r.top, bx: b.x, by: b.y };
      break;
    }
  }
  oppdaterKalStatus();
  tegnPåNytt();
}

/** Et punkt i bildet er valgt (sluppet) under Kalibrer ② eller ③. */
function bildepunktSatt(b) {
  const p = terreng.perspektiv;
  if (tilstand.kalSteg === "kjennetegn") { kjBildepunkt(b); return; }
  switch (tilstand.kalSteg) {
    case "grunnpunkter": {
      if (!p.underHorisont(b.x, b.y, 2)) { visHint("Trykk på foten av gjenstanden (under horisonten)", 1800); return; }
      const pl = tilstand.skisse.plasser;
      settTilpasset(false);
      if (pl?.hvor === "bilde") {
        grunnpunkter.settBilde(pl.id, b.x, b.y, p);
        visHint(`«${grunnpunkter.finn(pl.id)?.navn}» plassert i bildet`, 1800);
        tilstand.skisse.plasser = null;
        visGrunnpunktliste(); visGrunnpunktvalg();
        autoKalibrer();
        break;
      }
      const felt = $("#gp-navn");
      const navn = felt.value.trim() || `Grunnpunkt ${grunnpunkter.liste.length + 1}`;
      grunnpunkter.leggTil(navn, b.x, b.y, p);
      felt.value = "";
      visGrunnpunktliste(); visGrunnpunktvalg();
      visHint(`«${navn}» lagt til`, 1500);
      break;
    }
  }
  oppdaterKalStatus();
  tegnPåNytt();
}

// «Se rundt» (Øv): hold inne høyre museknapp og dra for å snu hodet (på berøringsskjerm: dra med
// fingeren). Venstre klikk / trykk uten å dra peker med flat hånd mot punktet («Så i lendet»).
let blikkDra = null;
function startBlikk(ev) {
  lerret.setPointerCapture(ev.pointerId);
  const bl = tilstand.blikk;
  const mus = ev.pointerType === "mouse";
  blikkDra = { x: ev.clientX, y: ev.clientY, cx: bl.cx, cy: bl.cy, flyttet: false, mus, høyre: mus && ev.button === 2 };
}
function draBlikk(ev) {
  const dx = ev.clientX - blikkDra.x, dy = ev.clientY - blikkDra.y;
  if (Math.hypot(dx, dy) > 8) blikkDra.flyttet = true;
  if (!blikkDra.flyttet || !blikkAktiv()) return;
  const bl = tilstand.blikk, s = fit.s * bl.zoom;
  let c;
  if (blikkDra.høyre) c = begrensBlikk(blikkDra.cx + dx / s, blikkDra.cy + dy / s, s);      // snu hodet dit musa går
  else if (!blikkDra.mus) c = begrensBlikk(blikkDra.cx - dx / s, blikkDra.cy - dy / s, s);  // berøring: dra bildet
  else return;
  bl.cx = bl.målX = c.x; bl.cy = bl.målY = c.y;
  tegnPåNytt();
}
function avsluttBlikk(ev) {
  const { flyttet, høyre } = blikkDra;
  blikkDra = null;
  if (!høyre && !flyttet) pek(tilBildekoord(ev));
}

/** Pek med flat hånd mot bildepunktet b og si «Så i lendet». */
function pek(b) {
  const p = terreng.perspektiv;
  if (!p?.kalibrert) return;
  const nå = performance.now();
  tilstand.hånd = { bx: b.x, by: b.y, t0: nå, ned: null };
  const vinkel = p.vinkler(b.x, b.y).θ;
  const bakke = p.tilBakke(b.x, b.y);
  buss.send({ type: "så_i_lendet", vinkel: +vinkel.toFixed(4), ...(bakke ? { avstand: Math.round(p.panorama ? bakke.r : bakke.avstand) } : {}) });
  // Foreslå grunnpunktene nærmest der vi pekte
  tilstand.gp.pekt = { x: b.x, y: b.y };
  visGrunnpunktvalg();
  const nære = grunnpunkter.nærmest(b.x, b.y, p).slice(0, 3).map((n) => n.gp.id);
  tilstand.gp.vis = nære; tilstand.gp.visTil = nå + HÅND_HOLD_MS;
  $("#gp-seksjon")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  tegnPåNytt();
}

// Kikkert: dra for å se rundt, trykk for å sentrere, musehjul for å zoome.
let panorering = null;
function settKikkertSenter(x, y) {
  const b = terreng.bilde, k = tilstand.kikkert;
  k.cx = omløp() ? x : Math.max(0, Math.min(b.width, x));
  k.cy = Math.max(0, Math.min(b.height, y));
  tegnPåNytt();
}
function startPanorering(ev) {
  lerret.setPointerCapture(ev.pointerId);
  panorering = { x: ev.clientX, y: ev.clientY, cx: tilstand.kikkert.cx, cy: tilstand.kikkert.cy, flyttet: false };
}
function panorer(ev) {
  const dx = ev.clientX - panorering.x, dy = ev.clientY - panorering.y;
  if (Math.hypot(dx, dy) > 6) panorering.flyttet = true;
  if (panorering.flyttet) settKikkertSenter(panorering.cx - dx / vis.s, panorering.cy - dy / vis.s);
}
function avsluttPanorering(ev) {
  if (!panorering.flyttet && ev) { const b = tilBildekoord(ev); settKikkertSenter(b.x, b.y); }
  panorering = null;
}
lerret.addEventListener("wheel", (ev) => {
  if (zoombar()) {
    ev.preventDefault();
    const r = lerret.getBoundingClientRect();
    zoomTil(tilstand.zoom.z * (ev.deltaY < 0 ? 1.2 : 1 / 1.2), ev.clientX - r.left, ev.clientY - r.top);
    return;
  }
  if (skisseAktiv()) {
    ev.preventDefault();
    const sk = tilstand.skisse;
    sk.maksM = Math.max(100, Math.min(3000, Math.round((sk.maksM ?? skisseMål().maks) * (ev.deltaY < 0 ? 0.85 : 1.18))));
    tegnPåNytt();
    return;
  }
  if (blikkAktiv()) {
    ev.preventDefault();
    const bl = tilstand.blikk;
    bl.zoom = Math.max(1, Math.min(3, +(bl.zoom * (ev.deltaY < 0 ? 1.15 : 0.87)).toFixed(2)));
    tegnPåNytt();
    return;
  }
  if (!kikkertAktiv()) return;
  ev.preventDefault();
  const k = tilstand.kikkert;
  k.zoom = Math.max(2, Math.min(16, Math.round(k.zoom * (ev.deltaY < 0 ? 1.25 : 0.8) * 2) / 2));
  oppdaterKikkertKnapper();
  tegnPåNytt();
}, { passive: false });

function settKikkert(på) {
  const k = tilstand.kikkert, p = terreng.perspektiv;
  k.på = på;
  if (på && p?.kalibrert) {
    // Start der skytteren sikter, ellers midt i bildet litt under horisonten
    const s = skytter?.sikte;
    const q = s ? p.punkt(s.avstand * Math.sin(s.vinkel), 0, s.avstand * Math.cos(s.vinkel)) : null;
    if (q) settKikkertSenter(q.x, q.y); else settKikkertSenter(p.xC, p.horisontY + (p.høyde - p.horisontY) * 0.15);
  }
  oppdaterKikkertKnapper();
  if (på) visHint("Dra for å se rundt · trykk for å sentrere · hjul/knapp for zoom", 3500); else settHint();
  tegnPåNytt();
}
function oppdaterKikkertKnapper() {
  const k = tilstand.kikkert;
  $("#kikkert").classList.toggle("aktiv", k.på);
  $("#kikkert").textContent = k.på ? "🔭 Lukk kikkert" : "🔭 Kikkert";
  $("#kikkert-zoom").hidden = !k.på;
  $("#kikkert-zoom").textContent = `${k.zoom}×`;
}
$("#kikkert").addEventListener("click", () => settKikkert(!tilstand.kikkert.på));
$("#kikkert-zoom").addEventListener("click", () => {
  const k = tilstand.kikkert;
  k.zoom = KIKKERT_ZOOM.find((z) => z > k.zoom) ?? KIKKERT_ZOOM[0];
  oppdaterKikkertKnapper();
  tegnPåNytt();
});

// Startlinje for en scenariogruppe (Oppsett): trykk og dra på bakken i bildet (eller i kartet ovenfra).
let linjeDrar = false;
function bakkepunkt(ev) {
  const b = tilBildekoord(ev), r = terreng.perspektiv.tilBakke(b.x, b.y);
  return r && r.avstand <= 2500 ? { x: r.sideavvik, z: r.avstand } : null;
}
function startLinje(ev) {
  const a = bakkepunkt(ev);
  if (!a) { visHint("Linja må ligge på bakken (under horisonten)", 1800); return; }
  const gr = scenario.finn(tilstand.sc.tegner?.id);
  if (!gr) return;
  lerret.setPointerCapture(ev.pointerId);
  linjeDrar = true;
  gr.linje = { a, b: a };
  tegnPåNytt();
}
function flyttLinje(ev) {
  const b = bakkepunkt(ev), gr = scenario.finn(tilstand.sc.tegner?.id);
  if (b && gr?.linje) { gr.linje.b = b; tegnPåNytt(); }
}
function avsluttLinje() {
  linjeDrar = false;
  linjeFerdig();
}
function linjeFerdig() {
  const gr = scenario.finn(tilstand.sc.tegner?.id);
  tilstand.sc.tegner = null;
  if (gr?.linje) {
    const { a, b } = gr.linje;
    if (Math.hypot(a.x - b.x, a.z - b.z) < 2) { const d = Math.hypot(a.x, a.z) || 1; gr.linje = { a: { x: a.x - 5 * a.z / d, z: a.z + 5 * a.x / d }, b: { x: a.x + 5 * a.z / d, z: a.z - 5 * a.x / d } }; }
    const m = midt(gr.linje);
    visHint(`Startlinje for «${gr.navn}» satt (ca. ${Math.round(Math.hypot(m.x, m.z))} m)`, 2200);
  }
  scenario.lagre(); visScenario(); settHint(); tegnPåNytt();
}

let hintTimer;
function visHint(tekst, ms = 0) {
  const el = $("#hint");
  el.textContent = tekst; el.hidden = !tekst;
  clearTimeout(hintTimer);
  if (ms) hintTimer = setTimeout(() => settHint(), ms);
}
function settHint() {
  const h = {
    horisont: "Blå linje = horisonten fra høydedataene, med toppene · dra eller bruk ▲ ▼ ◀ ▶ til den passer med bildet",
    ref: "Trykk på et punkt med kjent avstand",
    kontroll: "Trykk i bildet for å kontrollere avstand",
    grunnpunkter: "Velg et grunnpunkt i lista og trykk på foten av det i bildet – eller skriv navn og trykk for et nytt",
    kart: kartoppsett.harSted ? "Trykk i kartet eller dra 📷 for å flytte egen posisjon" : "Trykk i kartet der du står (eller skriv inn GPS-posisjon)",
    kartpunkter: tilstand.kart.plasserGp ? `Trykk i kartet der «${grunnpunkter.finn(tilstand.kart.plasserGp)?.navn}» ligger` : "Velg et punkt i lista – eller skriv navn og trykk i kartet for et punkt bare i kartet",
    sektor: "Trykk på en rute i kartet for å ta med eller fjerne skog og bygninger der",
    tilpass: "Trykk «Beregn og tilpass» – strekene viser avviket for hvert punkt",
    overlay: "Juster til høydekurvene følger terrenget i bildet",
  };
  const sct = tilstand.sc.tegner;
  if (tilstand.modus === "oppsett" && sct) {
    const n = scenario.finn(sct.id)?.navn ?? "";
    if (kartAktivt() && sct.hva === "linje") { visHint(tilstand.sc.linjeA ? `Trykk der startlinja til «${n}» slutter` : `Trykk i kartet der startlinja til «${n}» begynner`); return; }
    visHint(sct.hva === "linje" ? `Trykk og dra på bakken for startlinja til «${n}»` : `Trykk punkt for punkt der «${n}» skal gå – trykk «Ferdig» i lista når ruta er tegnet`); return;
  }
  if (tilstand.modus === "kalibrer" && tilstand.kalSteg === "kjennetegn") { visHint(kjHint()); return; }
  if (kikkertAktiv()) { visHint(""); return; }
  const pl = tilstand.skisse.plasser, plNavn = pl && grunnpunkter.finn(pl.id)?.navn;
  if (pl && tilstand.modus === "kalibrer") {
    visHint(pl.hvor === "bilde" ? `Trykk der «${plNavn}» står i bildet (foten)` : `Trykk der «${plNavn}» ligger i skissen`); return;
  }
  if (skisseAktiv() && tilstand.modus === "kalibrer") { visHint("Trykk i skissen for nytt grunnpunkt · dra et grunnpunkt for å flytte det"); return; }
  if (skisseAktiv() && tilstand.modus === "oppsett") { visHint("Velg «✏ Startlinje» eller «〰 Rute» på en gruppe og tegn her"); return; }
  if (tilstand.modus === "oppsett") { visHint(""); return; }
  if (skisseAktiv()) { visHint("Trykk på et grunnpunkt for å velge det"); return; }
  visHint(tilstand.modus === "kalibrer" && terreng.bilde ? h[tilstand.kalSteg] : "");
}

// ---------------------------------------------------------------- faner/modus
function settModus(m) {
  if (m !== "terreng" && !terreng.bilde) return;
  if ((m === "øv" || m === "oppsett") && !terreng.perspektiv.kalibrert) { m = "kalibrer"; }
  if (m !== "kalibrer") tilstand.kj = { id: null, fase: null, hjørne: 0, del: "fot" };
  if (m !== "oppsett") {
    tilstand.sc.tegner = null; tilstand.sc.linjeA = null; tilstand.sc.kart = false;
    $("#sc-kart").classList.remove("aktiv"); $("#sc-kart").textContent = "🗺 Kart";
  }
  tilstand.lupe = null;
  tilstand.modus = m;
  if (m === "oppsett") { visScenario(); setTimeout(tegnPlassOvenfra, 0); }
  if (m === "øv") visScenarioØv();
  $$(".fane[data-modus]").forEach((f) => f.setAttribute("aria-selected", String(f.dataset.modus === m)));
  $$(".panel section").forEach((s) => s.classList.toggle("aktiv", s.dataset.panel === m));
  oppdaterSceneknapper();
  if (m === "øv" && tilstand.blikk.på && !tilstand.blikk.hintVist) {
    tilstand.blikk.hintVist = true;
    setTimeout(() => visHint("Hold høyre museknapp og dra for å se rundt · venstreklikk i bildet for å peke («Så i lendet»)", 4000), 0);
  }
  oppdaterFaner();
  oppdaterKart();
  settHint();
  tegnPåNytt();
}
function oppdaterSceneknapper() {
  const øv = tilstand.modus === "øv", gpSteg = tilstand.modus === "kalibrer" && tilstand.kalSteg === "grunnpunkter";
  const op = tilstand.modus === "oppsett";
  const pano = erPanorama() && (øv || op || (tilstand.modus === "kalibrer" && !kartAktivt())) && !tilstand.skisse.på && !tilstand.kikkert.på;
  $("#sceneknapper").hidden = !(øv || gpSteg || pano || op || zoombar());
  $("#skisse").hidden = !(øv || gpSteg || op);
  $("#zoom-inn").hidden = $("#zoom-ut").hidden = !zoombar();
  $("#zoom-ut").disabled = tilstand.zoom.z <= 1.001;
  $("#pano-venstre").hidden = $("#pano-høyre").hidden = !pano;
  // VR: i Øv. Under forhåndsvisningen vises bare knappen for å lukke den.
  const iVR = !!vr?.forhånd;
  if (!øv && iVR) vr.stopp();
  $("#vr").hidden = !øv;
  $("#vr").textContent = iVR ? "✕ Lukk VR" : vrStøttetTekst();
  $("#vr").classList.toggle("aktiv", iVR);
  $("#se-rundt").hidden = !øv || tilstand.skisse.på;
  $("#hk416").hidden = !øv || tilstand.skisse.på;
  $("#kikkert").hidden = !øv || tilstand.skisse.på;
  if (!øv || tilstand.skisse.på) $("#kikkert-zoom").hidden = true;
  else $("#kikkert-zoom").hidden = !tilstand.kikkert.på;
  $("#skisse").classList.toggle("aktiv", tilstand.skisse.på);
  $("#skisse").textContent = tilstand.skisse.på ? "📷 Bilde" : "🗺 Skisse";
  if (iVR && øv) for (const b of $$("#sceneknapper .knapp")) if (b.id !== "vr") b.hidden = true;
}
function settKalSteg(steg) {
  if (steg === "kontroll" && !terreng.perspektiv.kalibrert) { visHint("Velg kamerahøyde og plasser grunnpunkter i bildet først", 2600); steg = "grunnpunkter"; }
  if (steg !== "kartpunkter") tilstand.kart.plasserGp = null;
  if (steg !== "kjennetegn") tilstand.kj = { id: null, fase: null, hjørne: 0, del: "fot" };
  if (KARTSTEG.includes(steg)) tilstand.zoom = { z: 1, cx: null, cy: null };
  tilstand.kart.velgSted = false;
  tilstand.kalSteg = steg;
  if (steg === "kjennetegn") visKjennetegn();
  // Tilpasningen (beregn, avvik per punkt) vises både i ⑤ Beregn og ⑨ Kontroll
  const tpPlass = steg === "tilpass" ? "#tp-plass-beregn" : steg === "kontroll" ? "#tp-plass-kontroll" : null;
  if (tpPlass) $(tpPlass).append($("#tp-blokk"));
  $("#tp-blokk").hidden = !tpPlass;
  if (tpPlass) { $("#tp-fov-valg").hidden = terreng.perspektiv?.type === "equirekt"; visTilpasning(); }
  if (steg === "kartpunkter") { visKartGpListe(); velgNesteKartpunkt(); }
  if (steg === "sektor") { if (!kartoppsett.harSted) visHint("Sett egen posisjon (①) først", 2500); sikreSektorruter(); visSektor(); }
  if (steg === "overlay") visOverlayStatus();
  oppdaterSceneknapper();
  $$("[data-steg]").forEach((b) => b.classList.toggle("valgt", b.dataset.steg === steg));
  $$("[data-stegpanel]").forEach((p) => p.classList.toggle("aktiv", p.dataset.stegpanel === steg));
  if (steg === "ref") visRefKart();
  if (steg === "grunnpunkter") visGpKalStatus();
  synkHorisontKontroller();
  oppdaterKart();
  settHint();
  tegnPåNytt();
}
const KARTSTEG = ["kart", "kartpunkter", "sektor"];
/** ③: velg det første punktet som er merket i bildet, men ikke plassert i kartet. */
function velgNesteKartpunkt() {
  if (!kartoppsett.harSted) return;
  const gp = grunnpunkter.liste.find((q) => grunnpunkter.harBilde(q) && !grunnpunkter.harKart(q));
  tilstand.kart.plasserGp = gp?.id ?? null;
  visKartGpListe(); settHint();
}
function oppdaterFaner() {
  const harBilde = !!terreng.bilde;
  $('.fane[data-modus="kalibrer"]').disabled = !harBilde;
  $('.fane[data-modus="øv"]').disabled = !(harBilde && terreng.perspektiv.kalibrert);
  $('.fane[data-modus="oppsett"]').disabled = !(harBilde && terreng.perspektiv.kalibrert);
}
$$(".fane[data-modus]").forEach((f) => f.addEventListener("click", () => settModus(f.dataset.modus)));
$$("[data-steg]").forEach((b) => b.addEventListener("click", () => settKalSteg(b.dataset.steg)));
$$("[data-gå-steg]").forEach((b) => b.addEventListener("click", () => settKalSteg(b.dataset.gåSteg)));
$$("[data-modus-gå]").forEach((b) => b.addEventListener("click", () => settModus(b.dataset.modusGå)));

function vrStøttetTekst() { return vrStøttet ? "🥽 VR" : "🥽 360°"; }

// ---------------------------------------------------------------- terreng-panel
function nyttTerreng() {
  tilstand.testpunkt = null;
  Object.assign(tilstand.blikk, { cx: null, cy: null, målX: null, målY: null });
  Object.assign(tilstand.gp, { valgt: null, pekt: null, vis: [] });
  Object.assign(tilstand.skisse, { maksM: null, plasser: null });
  Object.assign(tilstand.pano, { cx: null, cy: null });
  Object.assign(tilstand.kikkert, { cx: 0, cy: 0 });
  tilstand.hånd = null;
  tilstand.zoom = { z: 1, cx: null, cy: null };
  tilstand.kj = { id: null, fase: null, hjørne: 0, del: "fot" };
  tilstand.sc = { valgt: null, tegner: null, kart: false, linjeA: null };
  fiender.fjern(); scenario.stopp(); våpen.skader.fjern();
  kjennetegn.last(terreng.bildeId);
  scenario.last(terreng.bildeId);
  kjNøkkel = "";
  grunnpunkter.last(terreng.bildeId, terreng.standardGrunnpunkter ?? []);
  kartoppsett.last(terreng.bildeId, standardKart());
  tilstand.kart.velgSted = false; tilstand.kart.plasserGp = null; tilstand.refGp = null;
  synkKartKontroller();
  kobleTerreng();
  visGrunnpunktliste(); visGrunnpunktvalg();
  tilpassStørrelse();
  synkKalKontroller();
  synkKamH();
  oppdaterKalStatus();
  settModus("kalibrer");
  settKalSteg(terreng.perspektiv.kalibrert ? "kontroll" : "kart");
}
async function fraFil(ev) {
  const fil = ev.target.files?.[0];
  ev.target.value = "";
  if (!fil) return;
  try { await terreng.lastFil(fil); nyttTerreng(); }
  catch (e) { console.error(e); visHint("Klarte ikke å lese bildet", 2500); }
}
let sydd = null;
async function syPanorama(ev) {
  const filer = [...(ev.target.files ?? [])];
  ev.target.value = "";
  if (!filer.length) return;
  const boks = $("#sy-status"), tekst = boks.querySelector(".sy-tekst"), linje = boks.querySelector(".sy-linje > div");
  boks.hidden = false; boks.querySelector(".sy-knapper").hidden = true; boks.classList.remove("feil");
  if (filer.length < 2) { tekst.textContent = "Velg minst to bilder samtidig (hold inne for å merke flere)."; boks.classList.add("feil"); return; }
  if (filer.length > 12) { tekst.textContent = "Velg høyst 12 bilder."; boks.classList.add("feil"); return; }
  filer.sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name));
  $("#sy-filer").disabled = true;
  try {
    const r = await syFiler(filer, { fremdrift: (t, a) => { tekst.textContent = t; linje.style.width = `${Math.round(a * 100)}%`; } });
    if (r.feil) { tekst.textContent = r.feil; boks.classList.add("feil"); return; }
    const c = document.createElement("canvas");
    c.width = r.bredde; c.height = r.høyde;
    c.getContext("2d").putImageData(new ImageData(r.data, r.bredde, r.høyde), 0, 0);
    let h = 0;
    for (const f of filer) for (const t of `${f.name}:${f.size};`) h = (Math.imul(h, 31) + t.charCodeAt(0)) | 0;
    const id = `sydd:${(h >>> 0).toString(36)}`;
    sydd = { lerret: c, r, navn: `panorama-${new Date().toISOString().slice(0, 10)}.jpg` };
    const rp = r.rapport;
    const deler = [
      `Ferdig: ${rp.brukt.length} bilder, ${Math.round(r.fov)}° bredt.`,
      `Hvert bilde dekker ${rp.fovEnkelt.toFixed(1).replace(".", ",")}°${rp.exif ? " (brennvidde fra bildene, finjustert)" : " (regnet ut fra overlappen)"}.`,
    ];
    if (rp.kamera) deler.push(`Kamera: ${rp.kamera}.`);
    if (rp.utelatt.length) deler.push(`Utelatt (fant ikke overlapp): ${rp.utelatt.join(", ")}.`);
    deler.push(r.gps ? "GPS fra bildene." : "Ingen GPS i bildene – sett plassen på kartet.");
    if (r.retning == null) deler.push("Ingen kompassretning – sett klokka 12 på kartet.");
    tekst.textContent = deler.join(" ");
    linje.style.width = "100%";
    boks.querySelector(".sy-knapper").hidden = false;
    terreng.settSydd(c, r, id);
    nyttTerreng();
  } catch (e) {
    console.error(e);
    tekst.textContent = "Klarte ikke å sy bildene sammen (for lite minne eller ukjent bildeformat?).";
    boks.classList.add("feil");
  } finally { $("#sy-filer").disabled = false; }
}
$("#sy-filer").addEventListener("change", syPanorama);
$("#sy-lagre").addEventListener("click", async () => {
  if (!sydd) return;
  const blob = await panoramaSomJpeg(sydd.lerret, sydd.r);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = sydd.navn;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
$("#kamera").addEventListener("change", fraFil);
$("#opplasting").addEventListener("change", fraFil);
$("#demo").addEventListener("click", () => { terreng.lastDemo(); nyttTerreng(); });
$("#demo-pano").addEventListener("click", () => { terreng.lastDemoPanorama(); nyttTerreng(); });

// ---------------------------------------------------------------- kalibrer-panel
const AVST = doktrine.målmelding.avstand;
const begrens = (v) => Math.max(AVST.min, Math.min(AVST.maks, v));

function settRefAvstand(v) {
  tilstand.refAvstand = begrens(v);
  tilstand.refGp = null; velg("#ref-kart", null);
  $("#ref-avstand").textContent = `${tilstand.refAvstand} m`;
  $$("#ref-hurtig .knapp").forEach((b) => b.classList.toggle("valgt", +b.dataset.v === tilstand.refAvstand));
  const p = terreng.perspektiv;
  if (p?.ref) { p.ref.avstand = tilstand.refAvstand; p.lagre(terreng.bildeId); }
  oppdaterKalStatus(); tegnPåNytt();
}
for (const v of [100, 200, 300, 400, 500]) {
  const b = knapp(`${v}`, () => settRefAvstand(v)); b.dataset.v = v;
  $("#ref-hurtig").append(b);
}
$("#ref-minus").addEventListener("click", () => settRefAvstand(tilstand.refAvstand - AVST.steg));
$("#ref-pluss").addEventListener("click", () => settRefAvstand(tilstand.refAvstand + AVST.steg));

function flyttHorisont(dy) {
  const p = terreng.perspektiv; if (!p) return;
  settTilpasset(true);
  p.horisontY = Math.max(0, Math.min(p.høyde, p.horisontY + dy / vis.s));
  p.lagre(terreng.bildeId); oppdaterKalStatus(); tegnPåNytt();
}
$("#horisont-opp").addEventListener("click", () => flyttHorisont(-2));
$("#horisont-ned").addEventListener("click", () => flyttHorisont(2));

$("#fov").addEventListener("input", (e) => {
  terreng.perspektiv.fovGrader = +e.target.value;
  $("#fov-verdi").textContent = `${e.target.value}°`;
  terreng.perspektiv.lagre(terreng.bildeId);
  if (erPanorama()) tilpassStørrelse(); // brennvidden endres med panoramaets bredde
  oppdaterKalStatus(); tegnPåNytt();
});
$("#bildetype").addEventListener("change", (e) => {
  terreng.byttType(e.target.value);
  nyttTerreng();
  settKalSteg("kart");
});
$("#sett-klokke12").addEventListener("click", () => {
  const p = terreng.perspektiv; if (!p?.panorama) return;
  let u = (blikkAktiv() ? tilstand.blikk.cx : panoSenter().x) / p.bredde;
  if (p.omløp) u -= Math.floor(u);
  const før = p.xC;
  p.senterU = Math.max(0, Math.min(1, u));
  if (kartoppsett.retning != null) {
    // Klokka 12 flyttes i bildet: kompassretningen til klokka 12 dreies like mye
    let d = (p.xC - før) / p.f * 180 / Math.PI;
    d -= 360 * Math.round(d / 360);
    settKartRetning(kartoppsett.retning + d);
  }
  p.lagre(terreng.bildeId);
  visHint("Klokka 12 satt midt i bildet", 1800);
  oppdaterKalStatus(); tegnPåNytt();
});
$("#vis-linjer").addEventListener("change", (e) => { tilstand.visLinjer = e.target.checked; tegnPåNytt(); });

function synkKalKontroller() {
  const p = terreng.perspektiv;
  $("#bildetype").value = p.type;
  $("#pano-klokke").hidden = !p.panorama;
  $("#fov-glider").hidden = p.type === "equirekt";
  $("#fov-navn").textContent = p.panorama ? "Panoramaets bredde" : "Kameraets synsfelt";
  $("#fov").min = p.panorama ? 60 : 20;
  $("#fov").max = p.panorama ? 360 : 100;
  $("#fov").step = p.panorama ? 5 : 1;
  $("#fov").value = p.fovGrader;
  $("#fov-verdi").textContent = `${Math.round(p.fovGrader)}°`;
  settRefAvstand(p.ref?.avstand ?? tilstand.refAvstand);
}

function oppdaterKalStatus() {
  const el = $("#kal-status"), p = terreng.perspektiv;
  oppdaterFaner();
  if (!p) { el.textContent = ""; return; }
  if (!p.kalibrert && !p.ref) { el.className = "status"; el.textContent = "Ikke kalibrert ennå – velg kamerahøyde og plasser grunnpunkter i bildet (① og ②)."; return; }
  if (!p.kalibrert) { el.className = "status adv"; el.textContent = "Referansepunktet ligger over horisonten – flytt det."; return; }
  const h = p.kamerahøyde;
  const fornuftig = h > 0.3 && h < 50; // liggende/stående (~0,3–2 m) eller stilling på høyde
  el.className = `status ${fornuftig ? "ok" : "adv"}`;
  const kilde = p.kamH == null ? "fra kjent avstand" : p.kamHAuto ? "beregnet fra grunnpunktene" : "valgt";
  el.innerHTML = `Kalibrert. Kamerahøyde: <b>${h.toFixed(2).replace(".", ",")} m</b> (${kilde})` +
    (p.dem ? " · med terrengdata" : "") +
    (fornuftig ? "" : "<br>Urimelig høyde – sjekk horisont, avstand eller synsfelt.");
}

// ---------------------------------------------------------------- øv-panel (lager kommandoobjekter)
function knapp(tekst, ved, klasse = "") {
  const b = document.createElement("button");
  b.className = `knapp ${klasse}`.trim();
  b.textContent = tekst;
  b.addEventListener("click", ved);
  return b;
}
function velg(container, verdi) {
  $$(`${container} .knapp`).forEach((b) => b.classList.toggle("valgt", b.dataset.v === String(verdi)));
}

for (const kl of doktrine.målmelding.retninger) {
  const b = knapp(String(kl), () => { tilstand.mm.retning = kl; velg("#mm-retning", kl); });
  b.dataset.v = kl; $("#mm-retning").append(b);
}
velg("#mm-retning", tilstand.mm.retning);

for (const m of doktrine.målmelding.måltyper) {
  const b = knapp(m.tekst, () => { tilstand.mm.hva = m.id; velg("#mm-hva", m.id); });
  b.dataset.v = m.id; $("#mm-hva").append(b);
}
velg("#mm-hva", tilstand.mm.hva);

function settMmAvstand(v) { tilstand.mm.avstand = begrens(v); $("#mm-avstand").textContent = `${tilstand.mm.avstand} m`; }
$("#mm-minus").addEventListener("click", () => settMmAvstand(tilstand.mm.avstand - AVST.steg));
$("#mm-pluss").addEventListener("click", () => settMmAvstand(tilstand.mm.avstand + AVST.steg));
settMmAvstand(tilstand.mm.avstand);

$("#mm-send").addEventListener("click", () =>
  buss.send({ type: "målmelding", hva: tilstand.mm.hva, retning: tilstand.mm.retning, avstand: tilstand.mm.avstand }));

// «Neste mål» og «Mye» er tostegskommandoer: trykk dem først, deretter en retning i korset.
let nesteMålVæpnet = false, myeVæpnet = false;
function settNesteMål(på) {
  nesteMålVæpnet = på;
  if (på) settMye(false);
  $("#neste-mål").classList.toggle("aktiv", på);
  $("#neste-mål").textContent = på ? "Neste mål → velg Venstre/Høyre" : "Neste mål";
}
function settMye(på) {
  myeVæpnet = på;
  if (på && nesteMålVæpnet) settNesteMål(false);
  $("#mye").classList.toggle("aktiv", på);
  $("#mye").textContent = på ? "Mye → velg retning" : "Mye …";
}
const nullstillTosteg = () => { settNesteMål(false); settMye(false); };
for (const r of doktrine.korreksjon.retninger) {
  const b = knapp(r.tekst, () => {
    if (nesteMålVæpnet && (r.id === "venstre" || r.id === "høyre")) {
      nullstillTosteg();
      buss.send({ type: "neste_mål", retning: r.id });
      return;
    }
    const mye = myeVæpnet;
    nullstillTosteg();
    buss.send(mye ? { type: "korreksjon", retning: r.id, mye: true } : { type: "korreksjon", retning: r.id });
  });
  b.style.gridArea = r.id; $("#korr").append(b);
}
$("#korr").append(knapp("PÅ", () => { nullstillTosteg(); buss.send({ type: "på" }); }, "på"));
$("#bekjempet").addEventListener("click", () => { nullstillTosteg(); buss.send({ type: "bekjempet" }); });
$("#neste-mål").addEventListener("click", () => settNesteMål(!nesteMålVæpnet));
$("#mye").addEventListener("click", () => settMye(!myeVæpnet));
$("#sveip").addEventListener("click", () => { nullstillTosteg(); buss.send({ type: "sveip" }); });
$("#skyt").addEventListener("click", () => { nullstillTosteg(); buss.send({ type: "skyt" }); });
$("#gjenta").addEventListener("click", () => { nullstillTosteg(); buss.send({ type: "gjenta" }); });
$("#lad-om").addEventListener("click", () => { nullstillTosteg(); buss.send({ type: "lad_om" }); });
$("#pipebytte").addEventListener("click", () => { nullstillTosteg(); buss.send({ type: "pipebytte" }); });

for (const f of doktrine.fareord) $("#fare").append(knapp(f.tekst.toUpperCase(), () => buss.send({ type: "fare", ord: f.id }), "fare"));
$("#stans").addEventListener("click", () => buss.send({ type: "stans" }));

// ---------------------------------------------------------------- våpenvalg
// Skytterens våpen: ballistikk, kadens, sporlys, flamme og lyd (ballistikk.js: VÅPEN) og 3D-modell.
const VÅPEN_NØKKEL = "mgoy.våpen";
const modellbuffer = new Map(); // id -> Promise<VåpenModell|null>
function settVåpen(id, logg = true) {
  if (!VÅPEN[id]) id = "mg3";
  skytter?.stoppIld();
  velgVåpen(id);
  if (AKTIVT.ammovalg) velgAmmo(AMMO[ammoValgt] ?? AMMO.heat751);
  $("#ammopanel").hidden = !AKTIVT.ammovalg;
  if (AKTIVT.ammovalg) visAmmovalg();
  våpen.hylser = []; // hylser fra forrige våpen ryddes bort
  try { localStorage.setItem(VÅPEN_NØKKEL, id); } catch {}
  velg("#våpenvalg", id);
  $("#øv-våpen").textContent = `– ${AKTIVT.navn}`;
  $("#våpeninfo").textContent = AKTIVT.ammovalg
    ? `Rekylfri · ${AKTIVT.kaliber} · ett skudd, nr. 2 lader`
    : AKTIVT.skarpskytter
      ? `Skarpskytter · ${AKTIVT.kaliber} · enkeltskudd, kikkert · ${AKTIVT.v0} m/s`
      : `${AKTIVT.kaliber} · ${AKTIVT.kadens} skudd/min · ${AKTIVT.v0} m/s`;
  if (!modellbuffer.has(id)) modellbuffer.set(id, lastVåpenmodell(AKTIVT.modell));
  våpen.modell = null; // tegnet pipe til modellen er lastet
  modellbuffer.get(id).then((m) => { if (AKTIVT.id === id) { våpen.modell = m; tegnPåNytt(); } });
  if (logg) leggTilLogg(formaterTid(performance.now() - buss.start), `Våpen: ${AKTIVT.navn} (${AKTIVT.kaliber})`, "fiende");
  tegnPåNytt();
}
for (const v of Object.values(VÅPEN)) {
  const b = knapp(v.navn, () => settVåpen(v.id));
  b.dataset.v = v.id;
  b.title = v.ammovalg ? `${v.kaliber} rekylfri, velg ammunisjon` : v.skarpskytter ? `${v.kaliber}, skarpskytter (enkeltskudd, kikkert)` : `${v.kaliber}, ${v.kadens} skudd/min`;
  $("#våpenvalg").append(b);
}

// ---------------------------------------------------------------- ammovalg (Carl Gustaf)
// Knapper med et bilde av hver granattype (tegnet fra 3D-modellen én gang). Valget lades neste gang;
// er våpenet ladd med en annen type, lader nr. 2 om med en gang.
const AMMO_NØKKEL = "mgoy.ammo";
let ammoValgt = "heat751";
try { ammoValgt = localStorage.getItem(AMMO_NØKKEL) ?? "heat751"; } catch {}
for (const a of Object.values(AMMO)) {
  const b = knapp("", () => {
    ammoValgt = a.id;
    try { localStorage.setItem(AMMO_NØKKEL, a.id); } catch {}
    visAmmovalg();
    buss.send({ type: "ammo", ammo: a.id });
  });
  b.dataset.v = a.id;
  b.title = `${a.navn}: ${a.beskrivelse}`;
  const lerretA = document.createElement("canvas");
  const tekst = document.createElement("span"); tekst.textContent = a.kort;
  b.append(lerretA, tekst);
  $("#ammovalg").append(b);
  tegnAmmoBilde(a, lerretA);
}
function visAmmovalg() {
  velg("#ammovalg", ammoValgt);
  const a = AMMO[ammoValgt];
  $("#ammoinfo").textContent = a ? `${a.navn} – ${a.beskrivelse}` : "";
}
/** Tegn granaten sett fra siden i et lite lerret (egen WebGL-kontekst som gis fra seg etterpå). */
async function tegnAmmoBilde(a, lerretA) {
  const m = await lastVåpenmodell(a.modell);
  if (!m) return;
  const tegn = () => {
    const dpr = window.devicePixelRatio || 1, W = 90, H = 30;
    lerretA.width = W * dpr; lerretA.height = H * dpr;
    const c = lerretA.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Liten «kamera»-modell: granaten på tvers, spissen mot høyre
    const lengde = 0.72, f = W * 1.05;
    const p = { xC: W / 2, horisontY: H / 2, f, kamerahøyde: 0 };
    m.tegn({ g: c, p, tilSkjerm: (x, y) => ({ x, y }), s: 1 }, { x: lengde / 2, y: 0, z: 1.1 }, { az: Math.PI / 2, el: 0 }, { x: 0, y: 0 }, [], { nær: 0.3 });
    m.gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
  m.påTekstur = tegn;
}

// ---------------------------------------------------------------- HK416 (nr. 2 dekker)
// Rødpunktsikte som følger musa; venstreklikk skyter ett skudd (5,56 mm) fra nr. 2s øyehøyde.
// Magasin på 30; tomt magasin byttes på 2,5 s. Høyre museknapp ser fortsatt rundt.
function settRifle(på) {
  const rf = tilstand.rifle;
  rf.på = på;
  if (på && !rf.sikte) rf.sikte = { x: fit.b * 0.5, y: fit.h * 0.5 };
  if (på) tilstand.hånd = null;
  $("#hk416").classList.toggle("aktiv", på);
  oppdaterAmmo();
  tegnPåNytt();
}
function skytRifle(ev) {
  const rf = tilstand.rifle, nå = performance.now();
  if (rf.byttTil) return;
  if (rf.mag <= 0) { rf.byttTil = nå + 2500; visHint("Bytter magasin …", 2400); return; }
  const r = lerret.getBoundingClientRect();
  rf.sikte = { x: ev.clientX - r.left, y: ev.clientY - r.top };
  const b = tilBildekoord(ev);
  if (våpen.rifleskudd(b)) {
    rf.mag--; rf.rekyl = 1;
    if (rf.mag === 0) { rf.byttTil = nå + 2500; visHint("Tomt magasin – bytter …", 2400); }
  }
  oppdaterAmmo();
  tegnPåNytt();
}
// 3D-modell av HK416 med rødpunktsikte (tegnes bakfra med øyet bak siktet). Uten modell: 2D som før.
let hk416 = null;
lastVåpenmodell("assets/modeller/hk416/hk416").then((m) => { hk416 = m; if (m) m.påTekstur = tegnPåNytt; tegnPåNytt(); });
const ØYE_BAK_SIKTE = 0.12; // m fra bakkant av rødpunktsiktet til øyet
const KANT = 0.04;          // rad – rifla holdes litt vridd

/** HK416 i 3D: siktets akse går gjennom øyet og ut mot punktet du sikter på (musa). */
function tegnRifle3d(rf) {
  const p = terreng.perspektiv, si = hk416.sikte;
  const S = rf.sikte, b = { x: (S.x - vis.ox) / vis.s, y: (S.y - vis.oy) / vis.s };
  const d = p.stråle(b.x, b.y);
  const k = rf.rekyl;
  const az = Math.atan2(d[0], d[2]), el = Math.atan2(d[1], Math.hypot(d[0], d[2])) + k * 0.06; // rekylen løfter pipa
  const ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az);
  const fram = [ce * sa, se, ce * ca];
  // Rifla holdes med litt kant: samme vridning som modellen tegnes med, så siktets akse går gjennom øyet
  const s0 = [ca, 0, -sa], o0 = [-se * sa, ce, -se * ca], cr = Math.cos(KANT), sr = Math.sin(KANT);
  const side = s0.map((x, i) => x * cr + o0[i] * sr), opp = o0.map((x, i) => -s0[i] * sr + x * cr);
  // Øyet (kameraet) ligger ØYE_BAK_SIKTE bak siktet på siktets akse; rekylen dytter våpenet litt bakover
  const øye = [0, p.kamerahøyde, 0], bak = ØYE_BAK_SIKTE - k * 0.025;
  const lok = [si.x, si.y, si.zBak - bak];
  const m = { x: øye[0] - (side[0] * lok[0] + opp[0] * lok[1] + fram[0] * lok[2]),
    y: øye[1] - (side[1] * lok[0] + opp[1] * lok[1] + fram[1] * lok[2]),
    z: øye[2] - (side[2] * lok[0] + opp[2] * lok[1] + fram[2] * lok[2]) };
  // Linser og ringer inne i røret er fjernet i modellen; i tillegg skjæres en ren, rund åpning
  // (r = 1,86 cm) så den kantete innsiden av huset ikke synes
  hk416.tegn({ g, p, tilSkjerm, s: vis.s }, m, { az, el, rull: KANT }, { x: 0, y: 0 }, [], { nær: 0.03, gjennomsikt: 0.0186 });
  // Rødpunktet ligger der siktets akse treffer – der du sikter
  const D = tilSkjerm(b.x, b.y - k * p.f * 0.06);
  const gl = g.createRadialGradient(D.x, D.y, 0, D.x, D.y, 8);
  gl.addColorStop(0, "rgba(255,40,30,.9)"); gl.addColorStop(1, "rgba(255,0,0,0)");
  g.fillStyle = gl; g.beginPath(); g.arc(D.x, D.y, 8, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#ff3a2a"; g.beginPath(); g.arc(D.x, D.y, 2, 0, Math.PI * 2); g.fill();
  // Kort munningsflamme ved skudd
  if (k > 0.6) {
    const q = p.punkt(m.x, m.y, m.z);
    if (q) {
      const M = tilSkjerm(q.x, q.y), r = Math.max(6, p.f * vis.s / Math.max(0.2, m.z) * 0.05 * k);
      g.save(); g.globalCompositeOperation = "lighter";
      const f = g.createRadialGradient(M.x, M.y, 0, M.x, M.y, r);
      f.addColorStop(0, "rgba(255,220,140,.7)"); f.addColorStop(1, "rgba(255,120,30,0)");
      g.fillStyle = f; g.beginPath(); g.arc(M.x, M.y, r, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }
  merkelapp(rf.byttTil ? "HK416 · bytter magasin …" : `HK416 · ${rf.mag}/30`, 16, fit.h - 70, "left", 16);
}

/** Rifla sett bakfra over skulderen, med rødpunktsiktet der du sikter. */
function tegnRifle() {
  const rf = tilstand.rifle;
  if (!rf.sikte) return;
  if (hk416?.sikte) { tegnRifle3d(rf); return; }
  const U = Math.min(fit.b, fit.h), k = rf.rekyl;
  const S = { x: rf.sikte.x + k * U * 0.01, y: rf.sikte.y - k * U * 0.05 }; // rekylen løfter sikte og våpen
  const R = U * 0.085; // siktets ytre radius
  g.save();
  // Kolbe/kasse: fra siktet ned mot nederste bildekant (rifla holdes på høyre skulder)
  const bunn = fit.h + 20, bx = S.x + U * 0.05;
  g.fillStyle = "#1b1c1a"; g.strokeStyle = "#000"; g.lineWidth = 2;
  g.beginPath();
  g.moveTo(S.x - R * 0.55, S.y + R * 0.9);
  g.lineTo(S.x + R * 0.55, S.y + R * 0.9);
  g.lineTo(bx + U * 0.16, bunn);
  g.lineTo(bx - U * 0.16, bunn);
  g.closePath(); g.fill(); g.stroke();
  // Skinne (rail) med tverrspor
  g.fillStyle = "#2a2b28";
  g.fillRect(S.x - R * 0.45, S.y + R * 0.75, R * 0.9, U * 0.05);
  g.strokeStyle = "#111"; g.lineWidth = 1;
  for (let i = 0; i < 5; i++) { const y = S.y + R * 0.8 + i * U * 0.01; g.beginPath(); g.moveTo(S.x - R * 0.45, y); g.lineTo(S.x + R * 0.45, y); g.stroke(); }
  // Ladehendel bak
  g.fillStyle = "#151614"; g.fillRect(S.x - R * 0.7, S.y + R * 1.4, R * 1.4, R * 0.18);
  // Rødpunktsiktet sett bakfra: rør med linse
  g.lineWidth = R * 0.32; g.strokeStyle = "#111211";
  g.beginPath(); g.arc(S.x, S.y, R * 0.84, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 2; g.strokeStyle = "#3b3d39";
  g.beginPath(); g.arc(S.x, S.y, R * 0.68, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "rgba(120,170,200,.08)"; // svak toning i linsa
  g.beginPath(); g.arc(S.x, S.y, R * 0.68, 0, Math.PI * 2); g.fill();
  // Feste og justeringsskruer
  g.fillStyle = "#1a1b19"; g.fillRect(S.x - R * 0.35, S.y + R * 0.6, R * 0.7, R * 0.25);
  g.fillRect(S.x + R * 0.95, S.y - R * 0.18, R * 0.25, R * 0.36);
  // Rødpunktet
  const gl = g.createRadialGradient(S.x, S.y, 0, S.x, S.y, 9);
  gl.addColorStop(0, "rgba(255,40,30,.9)"); gl.addColorStop(1, "rgba(255,0,0,0)");
  g.fillStyle = gl; g.beginPath(); g.arc(S.x, S.y, 9, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#ff3a2a"; g.beginPath(); g.arc(S.x, S.y, 2.2, 0, Math.PI * 2); g.fill();
  // Munningsflamme ved skudd (kort)
  if (k > 0.6) {
    g.globalCompositeOperation = "lighter";
    const f = g.createRadialGradient(S.x, S.y - R * 1.3, 0, S.x, S.y - R * 1.3, R * 0.6 * k);
    f.addColorStop(0, "rgba(255,220,140,.7)"); f.addColorStop(1, "rgba(255,120,30,0)");
    g.fillStyle = f; g.beginPath(); g.arc(S.x, S.y - R * 1.3, R * 0.6 * k, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  // Magasin
  merkelapp(rf.byttTil ? "HK416 · bytter magasin …" : `HK416 · ${rf.mag}/30`, 16, fit.h - 70, "left", 16);
}
$("#hk416").addEventListener("click", () => settRifle(!tilstand.rifle.på));

function oppdaterAmmo() {
  const el = $("#ammo");
  if (!el) return;
  const o = skytter?.opptatt;
  const varme = Math.round(våpen.varme()), g = våpen.pipeGrense, glør = våpen.glød() > 0;
  const pipe = o === "pipe" ? "bytter pipe …" : glør ? `${varme} – GLØDER!` : varme >= g.varsel ? `${varme} – varm` : `${varme}`;
  const tekst = AKTIVT.ammovalg
    ? (o === "lader" ? "Nr. 2 lader …" : våpen.igjen > 0 ? `Ladd: ${AKTIVT.ammo?.navn ?? "–"}` : "Ikke ladd")
    : AKTIVT.magasin
    ? (o === "lader" ? "Magasin: bytter …" : `Magasin: ${våpen.igjen}/${AKTIVT.ammunisjon}`)
    : (o === "lader" ? `Ammunisjon: lader om …` : `Ammunisjon: ${våpen.igjen}/${AKTIVT.ammunisjon}`) + ` · Pipe: ${pipe}`;
  if (el.textContent !== tekst) el.textContent = tekst;
  el.classList.toggle("adv", !!o || våpen.igjen <= (AKTIVT.magasin ? 5 : 40) || (!!AKTIVT.pipe && varme >= g.varsel));
}

// ---------------------------------------------------------------- grunnpunkter
function visGrunnpunktliste() {
  const ol = $("#gp-liste");
  ol.replaceChildren();
  if (!grunnpunkter.liste.length) {
    const li = document.createElement("li"); li.className = "tom"; li.textContent = "Ingen grunnpunkter ennå."; ol.append(li);
  }
  const p = terreng.perspektiv, pl = tilstand.skisse.plasser;
  for (const gp of grunnpunkter.liste) {
    const li = document.createElement("li");
    const navn = document.createElement("span");
    const iB = grunnpunkter.harBilde(gp), iS = grunnpunkter.harSkisse(gp);
    const dB = iB && p?.kalibrert ? p.tilBakke(gp.u * p.bredde, gp.v * p.høyde)?.r : null;
    const dS = iS ? Math.hypot(gp.sx, gp.sz) : null;
    const m = (d) => `${Math.round(d / 10) * 10} m`;
    navn.innerHTML = "";
    navn.append(gp.navn);
    const info = document.createElement("small");
    info.textContent = ` · 📷 ${iB ? (dB ? m(dB) : "✓") : "–"} · 🗺 ${iS ? m(dS) : "–"}${grunnpunkter.harKart(gp) ? " · 🌍" : ""}`;
    navn.append(info);
    const plasser = (hvor) => {
      const aktiv = pl?.id === gp.id && pl.hvor === hvor;
      const b = knapp(hvor === "bilde" ? "📷" : "🗺", () => {
        tilstand.skisse.plasser = aktiv ? null : { id: gp.id, hvor };
        if (!aktiv) settSkisse(hvor === "skisse"); else { settHint(); tegnPåNytt(); }
        visGrunnpunktliste();
      }, `liten${aktiv ? " aktiv" : ""}`);
      b.title = hvor === "bilde" ? "Plasser i bildet" : "Plasser i skissen";
      return b;
    };
    const iKartKnapp = knapp("🌍", () => { tilstand.skisse.plasser = null; if (tilstand.skisse.på) settSkisse(false); settKalSteg("kartpunkter"); tilstand.kart.plasserGp = gp.id; visKartGpListe(); settHint(); }, "liten");
    iKartKnapp.title = "Plasser i kartet";
    li.append(navn, plasser("bilde"), plasser("skisse"), iKartKnapp,
      knapp("Slett", () => { grunnpunkter.fjern(gp.id); if (pl?.id === gp.id) tilstand.skisse.plasser = null; visGrunnpunktliste(); visGrunnpunktvalg(); tegnPåNytt(); }, "liten"));
    ol.append(li);
  }
  visKartGpListe();
}

/** Knapper for å velge grunnpunkt i Øv – nærmest der man pekte først. */
function visGrunnpunktvalg() {
  const el = $("#gp-valg"), p = terreng.perspektiv, gpT = tilstand.gp;
  el.replaceChildren();
  if (!p?.kalibrert) return;
  const liste = gpT.pekt ? grunnpunkter.nærmest(gpT.pekt.x, gpT.pekt.y, p).map((n) => n.gp) : grunnpunkter.liste;
  for (const gp of liste) {
    const b = grunnpunkter.bakke(gp, p);
    const k = knapp(gp.navn, () => velgGrunnpunkt(gp.id));
    const a = document.createElement("span"); a.className = "avst"; a.textContent = b ? `${Math.round(b.z / 10) * 10} m` : "";
    k.append(a);
    k.dataset.v = gp.id;
    k.classList.toggle("valgt", gp.id === gpT.valgt);
    el.append(k);
  }
  if (!liste.length) {
    const i = document.createElement("p"); i.className = "info"; i.textContent = "Ingen grunnpunkter – legg dem inn under Kalibrer ① og ②, eller pek og legg til her.";
    el.append(i);
  }
  $("#gp-nytt").hidden = !gpT.pekt;
}

function velgGrunnpunkt(id) {
  const gp = grunnpunkter.finn(id), p = terreng.perspektiv;
  if (!gp || !p?.kalibrert) return;
  const b = grunnpunkter.bakke(gp, p);
  if (!b) { visHint("Grunnpunktet ligger over horisonten – flytt det under Kalibrer ②", 2500); return; }
  tilstand.gp.valgt = id;
  velg("#gp-valg", id);
  buss.send({ type: "grunnpunkt", navn: gp.navn, x: +b.x.toFixed(1), z: +b.z.toFixed(1) });
  tilstand.gp.vis = [id]; tilstand.gp.visTil = performance.now() + 2500;
  tegnPåNytt();
}

for (const kl of [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
  const b = knapp(String(kl), () => { tilstand.gp.klokke = kl; velg("#gp-klokke", kl); tegnPåNytt(); });
  b.dataset.v = kl; $("#gp-klokke").append(b);
}
velg("#gp-klokke", tilstand.gp.klokke);
// «Ved»: målet er ved selve grunnpunktet – da trengs ingen klokkeretning (klokkeknappene blir grå)
for (const a of [0, ...doktrine.grunnpunkt.avstander]) {
  const b = knapp(a ? `${a} m` : "Ved", () => { tilstand.gp.avstand = a; velg("#gp-avstand", a); visGpKlokke(); tegnPåNytt(); });
  b.dataset.v = a; $("#gp-avstand").append(b);
  if (!a) b.title = "Målet er ved grunnpunktet (ingen klokkeretning)";
}
function visGpKlokke() {
  for (const b of $("#gp-klokke").children) b.disabled = !tilstand.gp.avstand;
}
velg("#gp-avstand", tilstand.gp.avstand);
visGpKlokke();

$("#gp-meld").addEventListener("click", () => {
  const gp = grunnpunkter.finn(tilstand.gp.valgt), p = terreng.perspektiv;
  if (!gp) { visHint("Velg et grunnpunkt først (klikk i bildet for å peke)", 2200); return; }
  const b = grunnpunkter.bakke(gp, p);
  buss.send({ type: "gp_mål", grunnpunkt: gp.navn, klokke: tilstand.gp.avstand ? tilstand.gp.klokke : null, avstand: tilstand.gp.avstand,
    hva: tilstand.mm.hva, x: +b.x.toFixed(1), z: +b.z.toFixed(1) });
});
function nyttGrunnpunktHer() {
  const pt = tilstand.gp.pekt, p = terreng.perspektiv, felt = $("#gp-nytt-navn");
  const navn = felt.value.trim();
  if (!pt) return;
  if (!navn) { felt.focus(); visHint("Skriv navnet på det du pekte på", 1800); return; }
  if (!p.underHorisont(pt.x, pt.y, 2)) { visHint("Du pekte over horisonten – pek på foten av gjenstanden", 2200); return; }
  const gp = grunnpunkter.leggTil(navn, pt.x, pt.y, p);
  felt.value = "";
  visGrunnpunktliste(); visGrunnpunktvalg();
  velgGrunnpunkt(gp.id);
}
$("#gp-nytt-legg").addEventListener("click", nyttGrunnpunktHer);
$("#gp-nytt-navn").addEventListener("keydown", (e) => { if (e.key === "Enter") nyttGrunnpunktHer(); });

$("#skisse").addEventListener("click", () => { tilstand.skisse.plasser = null; visGrunnpunktliste(); settSkisse(!tilstand.skisse.på); });
$("#se-rundt").addEventListener("click", () => {
  const bl = tilstand.blikk;
  bl.på = !bl.på;
  $("#se-rundt").classList.toggle("aktiv", bl.på);
  if (bl.på) visHint("Hold høyre museknapp og dra for å se rundt · venstreklikk for å peke", 2500);
  tegnPåNytt();
});

// ---------------------------------------------------------------- kalibrering fra kart og grunnpunkter
// Flyten: ① Kart/GPS (kamerasted, retning, kamerahøyde, grunnpunkter, terrengdata) → ② Grunnpunkter (foten av
// dem i bildet) → ③ Horisont (beregnet, kan justeres) → ④ Kontroll.
const KAMH = [["Liggende", 0.4], ["Stående", 1.6], ["Stilling", 3], ["Høyt", 10]];
const komma = (v, d = 1) => v.toFixed(d).replace(".", ",");
const DEM_MAKS_FLYTT = 250; // m: så langt kan egen posisjon flyttes før terrengdataene må lastes ned på nytt
const avstandM = (a, b) => Math.hypot((a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180), (a.lat - b.lat) * 110540);

for (const [navn, v] of KAMH) {
  const b = knapp(`${navn} ${komma(v)} m`, () => settKamH(v)); b.dataset.v = String(v);
  $("#kamh-valg").append(b);
}
{ const b = knapp("Auto", () => settKamH(null)); b.dataset.v = "auto"; $("#kamh-valg").append(b); }

function settKamH(v) {
  const p = terreng.perspektiv; if (!p) return;
  p.kamHAuto = v == null;
  p.kamH = v == null ? null : Math.max(0.2, Math.min(60, Math.round(v * 100) / 100));
  if (p.kamH != null) p.ref = null; // kamerahøyden er oppgitt: kjent avstand trengs ikke
  p.lagre(terreng.bildeId);
  synkKamH();
  autoKalibrer();
  oppdaterKalStatus(); oppdaterFaner(); tegnPåNytt();
}
function synkKamH() {
  const p = terreng.perspektiv; if (!p) return;
  const auto = p.kamHAuto || p.kamH == null;
  velg("#kamh-valg", auto ? "auto" : p.kamH);
  $("#kamh-verdi").textContent = p.kamH == null ? (p.kalibrert ? `${komma(p.kamerahøyde, 2)} m` : "Auto") : `${auto ? "≈ " : ""}${komma(p.kamH, 2)} m`;
}
$("#kamh-minus").addEventListener("click", () => { const h = terreng.perspektiv.kamerahøyde ?? 1.6; settKamH(h - (h <= 3 ? 0.1 : 0.5)); });
$("#kamh-pluss").addEventListener("click", () => { const h = terreng.perspektiv.kamerahøyde ?? 1.6; settKamH(h + (h < 3 ? 0.1 : 0.5)); });

/** Grunnpunktene som ligger både i kartet og i bildet, og kalibreringen de gir (uten å endre noe). */
const erTilpasset = () => { try { return localStorage.getItem(`mgoy.tilpasset.${terreng.bildeId}`) === "1"; } catch { return false; } };
function settTilpasset(v) { try { if (v) localStorage.setItem(`mgoy.tilpasset.${terreng.bildeId}`, "1"); else localStorage.removeItem(`mgoy.tilpasset.${terreng.bildeId}`); } catch {} }
function kalGrunnlag() {
  const p = terreng.perspektiv;
  const pk = grunnpunkter.liste.filter((gp) => grunnpunkter.harKart(gp) && grunnpunkter.harBilde(gp)).map((gp) => {
    const q = kartoppsett.tilLokal(gp.lat, gp.lon);
    return { navn: gp.navn, x: q.x, z: q.z, v: p.tilRett(gp.u * p.bredde, gp.v * p.høyde)[1] };
  });
  return { pk, r: horisontFraPunkter(p, pk, { kamH: p.kamHAuto ? null : p.kamH, dem: p.dem }) };
}
function kalTekst(r, pk) {
  const p = terreng.perspektiv;
  const verst = [...r.brukt].sort((a, b) => Math.abs(b.feil) - Math.abs(a.feil))[0];
  const stor = r.rest > p.høyde * 0.004;
  // Valgt kamerahøyde: sjekk om grunnpunktene passer klart bedre med en annen. Med terrengdata betyr det
  // som regel at høyden i terrengmodellen ved kamerastedet avviker litt fra der bildet faktisk er tatt.
  let tips = "";
  if (!p.kamHAuto && p.kamH != null && pk) {
    const a = horisontFraPunkter(p, pk, { kamH: null, dem: p.dem });
    if (!a.feil && a.rest < r.rest * 0.6 && Math.abs(a.kamH - r.kamH) > 0.4)
      tips = ` Grunnpunktene passer bedre med kamerahøyde ≈ ${komma(a.kamH, 1)} m (avvik ±${komma(a.rest)} px) – trykk «Auto» for å bruke den.`;
  }
  return {
    klasse: stor || tips ? "adv" : "ok",
    tekst: `Horisonten er beregnet fra ${r.n} grunnpunkt (kamerahøyde ${komma(r.kamH, 2)} m, avvik ±${komma(r.rest)} px).` +
      (stor ? ` Størst avvik: «${verst.navn}» – sjekk plasseringen i bildet og i kartet.` : "") + tips,
  };
}
/** Regn ut horisonten (og kamerahøyden hvis den ikke er valgt) fra grunnpunkter som er plassert i både kart og bilde. */
function autoKalibrer({ melding = false, alltid = false } = {}) {
  const p = terreng.perspektiv;
  if (!p || !kartoppsett.klar) return null;
  // Etter «Beregn og tilpass» eller finjustering i ⑦ skal ikke den enkle utregningen overstyre resultatet
  if (!alltid && !melding && erTilpasset()) return null;
  const { r } = kalGrunnlag();
  if (r.feil) { if (melding) visHint(r.feil, 3200); visGpKalStatus(); return null; }
  p.horisontY = r.yH;
  if (p.kamHAuto || p.kamH == null) { p.kamH = r.kamH; p.kamHAuto = true; p.ref = null; }
  p.lagre(terreng.bildeId);
  synkKamH(); oppdaterKalStatus(); visGpKalStatus(); oppdaterFaner(); tegnPåNytt();
  return r;
}
function visGpKalStatus() {
  const el = $("#gp-kal-status"), p = terreng.perspektiv;
  if (!p) return;
  const iKart = grunnpunkter.liste.filter((gp) => grunnpunkter.harKart(gp)).length;
  const begge = grunnpunkter.liste.filter((gp) => grunnpunkter.harKart(gp) && grunnpunkter.harBilde(gp)).length;
  let klasse = "", tekst;
  if (!kartoppsett.klar) tekst = "Sett kamerastedet i kartet (①) for at horisonten kan regnes ut – eller bruk «Uten kart: kjent avstand».";
  else if (!iKart) tekst = "Ingen grunnpunkter i kartet ennå – legg dem inn i ①, eller lag dem her og plasser dem i kartet med 🌍.";
  else if (!begge) tekst = `${iKart} grunnpunkt i kartet. Trykk på ett i lista (📷) og så på foten av det i bildet.`;
  else {
    const { r, pk } = kalGrunnlag();
    if (r.feil) { tekst = r.feil; klasse = "adv"; } else ({ tekst, klasse } = kalTekst(r, pk));
  }
  el.className = `status ${klasse}`; el.textContent = tekst;
}
/**
 * Punktene som kobler kartet til bildet: grunnpunkter i både kart og bilde, og byggenes hjørner (foten, og toppen
 * når veggens høyde er oppgitt). id brukes for å utelate punkter.
 */
function kalPunkter() {
  const p = terreng.perspektiv, ut = [];
  for (const gp of grunnpunkter.liste) {
    if (grunnpunkter.harKart(gp) && grunnpunkter.harBilde(gp)) ut.push({ id: `gp:${gp.id}`, navn: gp.navn, lat: gp.lat, lon: gp.lon, hy: 0, x: gp.u * p.bredde, y: gp.v * p.høyde });
  }
  for (const b of kjennetegn.bygg) {
    for (const m of kjennetegn.merkedeHjørner(b, p)) {
      const [lat, lon] = b.kart[m.i];
      if (m.fot) ut.push({ id: `b:${b.id}:${m.i}`, navn: `${b.navn} hj. ${m.i + 1}`, lat, lon, hy: 0, x: m.fot[0], y: m.fot[1] });
      if (m.topp && b.høyde) ut.push({ id: `b:${b.id}:${m.i}:t`, navn: `${b.navn} hj. ${m.i + 1} topp`, lat, lon, hy: b.høyde, x: m.topp[0], y: m.topp[1], vekt: 0.7 });
    }
  }
  return ut;
}
function kalLinjer() {
  const p = terreng.perspektiv;
  return kjennetegn.linjer.filter((l) => l.bilde.length >= 2 && l.kart.length >= 2)
    .map((l) => ({ id: `l:${l.id}`, navn: l.navn, kart: l.kart, bilde: l.bilde.map(([u, v]) => [u * p.bredde, v * p.høyde]) }));
}
const MAKS_MEDIAN_PX = 40;

/**
 * «Tilpass til kartet»: horisont og kamerahøyde (og retningen til klokka 12 / synsfeltet når det er valgt) justeres
 * så grunnpunktene, byggenes hjørner og linjene i kartet havner der de er merket i bildet. Punkter du har tatt bort
 * i lista, brukes ikke. Tilpasningen brukes bare når medianavviket er lite nok (ett feilmerket punkt velter den ikke).
 */
$("#beregn-horisont").addEventListener("click", () => {
  if (!kartoppsett.klar) { visHint("Sett kamerastedet i kartet (①) først", 2500); return; }
  const p = terreng.perspektiv, ute = new Set(kjennetegn.utelatt);
  const punkter = kalPunkter().filter((q) => !ute.has(q.id)), linjer = kalLinjer().filter((l) => !ute.has(l.id));
  // Kamerahøyden kan bare bestemmes når punktene ligger på ulik avstand (ellers bytter den bare plass med horisonten)
  const avst = punkter.map((q) => kartoppsett.peiling(q.lat, q.lon).avstand).filter((d) => d > 1);
  const avstSpredning = avst.length ? Math.max(...avst) / Math.min(...avst) : 1;
  const kamHFri = $("#tp-kamh").checked && (avstSpredning >= 1.6 || (p.kamH == null && !p.ref));
  const frie = { retning: $("#tp-retning").checked, kamH: kamHFri, fov: $("#tp-fov").checked, posisjon: $("#tp-pos").checked, helning: $("#tp-hel").checked };
  let r = tilpass({ p, oppsett: kartoppsett, dem: p.dem, punkter, linjer, frie });
  // Synsfeltet kan bare bestemmes når punktene er spredt utover bildet
  if (!r.feil && r.fri.fov && r.spredning.side < 0.35) r = { ...tilpass({ p, oppsett: kartoppsett, dem: p.dem, punkter, linjer, frie: { ...frie, fov: false } }), fovLåst: true };
  const st = $("#tp-status");
  tilstand.kalRes = r.feil ? null : r;
  if (r.feil) {
    // Bare grunnpunkter i kartet og bildet: den enkle utregningen
    const r2 = punkter.some((q) => q.id.startsWith("gp:")) ? autoKalibrer({ melding: true }) : null;
    st.textContent = r2 ? "Horisonten er beregnet fra grunnpunktene." : r.feil;
    if (!r2) visHint(r.feil, 3200);
    visTilpasning();
    return;
  }
  const verst = [...r.detaljer].sort((a, b) => b.feil - a.feil)[0];
  // Nok gode punkter? Hver fri størrelse (horisont, retning, kamerahøyde, synsfelt) trenger et punkt, pluss ett til kontroll.
  const grense = Math.max(25, 3 * r.median), gode = r.detaljer.filter((d) => d.feil <= grense).length;
  const trengs = 2 + r.fri.retning + r.fri.kamH + r.fri.fov + 2 * r.fri.pos;
  if (r.median <= MAKS_MEDIAN_PX && gode < trengs) {
    st.className = "status adv";
    st.textContent = `For få punkter som stemmer (${gode} av ${r.detaljer.length}, trenger ${trengs}) – ingenting er endret. `
      + (verst && verst.feil > grense ? `«${verst.navn}» avviker ${Math.round(verst.feil)} px – sjekk det eller ta det bort. ` : "")
      + "Legg inn flere grunnpunkter, hjørner eller en linje.";
    visHint("Tilpasningen ble ikke brukt – se forklaringen", 2500);
    visTilpasning();
    return;
  }
  if (r.median > MAKS_MEDIAN_PX) {
    st.className = "status adv";
    st.textContent = `Kartet og bildet passer ikke sammen (medianavvik ${Math.round(r.median)} px) – ingenting er endret. `
      + (verst ? `Verst: «${verst.navn}» (${Math.round(verst.feil)} px). Sjekk at hjørnene er merket i samme rekkefølge i kart og bilde, og ta bort punkter som er feil.` : "");
    visHint("Tilpasningen ble ikke brukt – se forklaringen", 2500);
    visTilpasning();
    return;
  }
  const flyttet = r.fri.pos ? Math.hypot(r.pos.ø, r.pos.n) : 0;
  if (flyttet > 0.3) {
    const lat = kartoppsett.lat + r.pos.n / 111320, lon = kartoppsett.lon + r.pos.ø / (111320 * Math.cos(kartoppsett.lat * RAD));
    settKartSted(lat, lon, false);
  }
  if (r.fri.retning) settKartRetning(r.retning);
  p.horisontY = r.yH;
  p.helning = r.fri.hel ? r.helning : p.helning;
  if (r.fri.kamH) { p.kamH = r.kamH; p.kamHAuto = true; p.ref = null; }
  if (r.fri.fov) p.fovGrader = r.fov;
  p.lagre(terreng.bildeId);
  settTilpasset(true);
  kjNøkkel = "";
  synkKamH(); synkKalKontroller(); oppdaterKalStatus(); visGpKalStatus(); oppdaterFaner(); tegnPåNytt();
  const råd = [];
  if (r.n + r.linjer < 4) råd.push("legg inn flere punkter");
  if (!r.fri.kamH && $("#tp-kamh").checked) råd.push("kamerahøyden ble ikke justert – ta med punkter både nært og langt unna");
  if ($("#tp-pos").checked && !r.fri.pos) råd.push("egen posisjon ble ikke justert – det trengs minst 5 punkter");
  if ($("#tp-hel").checked && !r.fri.hel) råd.push("helningen ble ikke justert – det trengs minst 3 punkter");
  if (r.spredning.side < 0.35) råd.push("retningen er usikker – ta med punkter ut mot venstre og høyre kant");
  if (r.fovLåst) råd.push("synsfeltet ble ikke justert fordi punktene ligger for samlet");
  const dårlige = r.detaljer.filter((d) => d.feil > Math.max(25, 3 * r.median));
  if (dårlige.length) råd.push(`sjekk ${dårlige.map((d) => `«${d.navn}»`).join(", ")}`);
  st.className = `status ${r.median <= 12 && !dårlige.length ? "ok" : "adv"}`;
  st.textContent = `Tilpasset etter ${r.n} punkt${r.n === 1 ? "" : "er"}${r.linjer ? ` og ${r.linjer} linje${r.linjer === 1 ? "" : "r"}` : ""}: `
    + `medianavvik ${komma(r.median, 1)} px${r.fri.retning ? `, klokka 12 = ${Math.round(r.retning)}°` : ""}, kamerahøyde ${komma(r.kamH, 1)} m`
    + (r.fri.fov ? `, synsfelt ${komma(r.fov, 1)}°` : "") + (r.fri.hel ? `, helning ${komma(r.helning, 1)}°` : "") + (flyttet > 0.3 ? `, egen posisjon flyttet ${komma(flyttet, 1)} m` : "") + (råd.length ? `. Tips: ${råd.join("; ")}.` : ".");
  visTilpasning();
  visHint("Bildet er tilpasset kartet", 2000);
});

/** Lista over punktene i tilpasningen: avvik i piksler (nå) og avkrysning for å bruke eller utelate. */
function visTilpasning() {
  const ol = $("#tp-detaljer"), p = terreng.perspektiv;
  if (!ol || !p) return;
  ol.replaceChildren();
  const ute = new Set(kjennetegn.utelatt), lokal = lokalFra(kartoppsett);
  const alle = [...kalPunkter(), ...kalLinjer().map((l) => ({ ...l, linje: true }))];
  for (const q of alle) {
    let feil = null;
    if (!q.linje && lokal && p.kalibrert) {
      const l = lokal(q.lat, q.lon), b = p.punkt(l.x, p.grunnY(l.x, l.z) + (q.hy ?? 0), l.z);
      if (b) feil = Math.hypot(b.x - q.x, b.y - q.y);
    } else if (q.linje) feil = tilstand.kalRes?.detaljer.find((d) => d.id === q.id)?.feil ?? null;
    const li = document.createElement("li"), lab = document.createElement("label"), cb = document.createElement("input");
    cb.type = "checkbox"; cb.checked = !ute.has(q.id);
    cb.addEventListener("change", () => {
      kjennetegn.utelatt = cb.checked ? kjennetegn.utelatt.filter((x) => x !== q.id) : [...kjennetegn.utelatt, q.id];
      kjennetegn.lagre(); visTilpasning(); tegnPåNytt();
    });
    lab.append(cb, ` ${q.linje ? "〰 " : ""}${q.navn}`);
    const v = document.createElement("small");
    v.textContent = feil == null ? "–" : `${Math.round(feil)} px`;
    v.className = feil == null ? "" : feil <= 10 ? "god" : feil <= 30 ? "middels" : "dårlig";
    li.append(lab, v);
    li.classList.toggle("ute", ute.has(q.id));
    ol.append(li);
  }
  $("#tp-detaljer-seksjon").hidden = !alle.length;
}

/**
 * Avvik i bildet (Horisont og Linjer og bygg): fra punktet slik det er merket i bildet til der kartet sier det skal
 * være med kalibreringen nå. Grønn = under 10 px, gul = under 30 px, rød = mer.
 */
function tegnAvvik(p) {
  const lokal = lokalFra(kartoppsett);
  if (!lokal || !p.kalibrert) return;
  const ute = new Set(kjennetegn.utelatt);
  for (const q of kalPunkter()) {
    const l = lokal(q.lat, q.lon), b = p.punkt(l.x, p.grunnY(l.x, l.z) + (q.hy ?? 0), l.z);
    if (!b) continue;
    const m = tilSkjerm(q.x, q.y), k = tilSkjerm(b.x, b.y), feil = Math.hypot(b.x - q.x, b.y - q.y);
    const farge = ute.has(q.id) ? "#999" : feil <= 10 ? "#3c3" : feil <= 30 ? "#fc0" : "#f33";
    g.strokeStyle = "rgba(0,0,0,.7)"; g.lineWidth = 4;
    g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(k.x, k.y); g.stroke();
    g.strokeStyle = farge; g.lineWidth = 2; g.stroke();
    g.fillStyle = farge; g.strokeStyle = "#000"; g.lineWidth = 1.5;
    g.beginPath(); g.arc(k.x, k.y, 4, 0, Math.PI * 2); g.fill(); g.stroke();
    if (feil > 10) merkelapp(`${Math.round(feil)}`, k.x + 6, k.y - 6, "left", 12);
  }
}

// ---------------------------------------------------------------- Kalibrer ③: linjer, bygg og dekning
const kjFarge = { linje: "#ff8a2a", bygg: "#ff5a3c", dekning: "#36c3ff" };
const kjAktiv = () => tilstand.kj.id ? kjennetegn.finn(tilstand.kj.id) : null;
const kjBildefase = () => /-bilde$|^bygg-tak$/.test(tilstand.kj.fase ?? "");
// Bygg i bildet: først foten ved hvert hjørne, så toppen av veggen ved de samme hjørnene, så (valgfritt) takets
// omriss. I fot/topp betyr null «ikke merket ennå» og false «hoppet over» (synes ikke).
const kjIkkeMerket = (a, i) => a[i] == null;
function kjStart(id, fase) {
  tilstand.kj = { id, fase, hjørne: 0, del: "fot", hist: [] };
  if (/-kart$/.test(fase) && !kartoppsett.harSted) { visHint("Sett kamerastedet i kartet (①) først", 2500); tilstand.kj.fase = null; }
  if (fase === "bygg-bilde") {
    const b = kjAktiv(), n = b.kart.length, k = tilstand.kj;
    b.tak ??= [];
    let i = [...Array(n).keys()].find((j) => kjIkkeMerket(b.fot, j));
    if (i != null) { k.del = "fot"; k.hjørne = i; }
    else if ((i = [...Array(n).keys()].find((j) => b.fot[j] && kjIkkeMerket(b.topp, j))) != null) { k.del = "topp"; k.hjørne = i; }
    else { b.fot = []; b.topp = []; b.tak = []; k.del = "fot"; k.hjørne = 0; } // alt var merket: merk på nytt
  }
  oppdaterSceneknapper(); oppdaterKart(); visKjennetegn(); settHint(); tegnPåNytt();
}
function kjSlutt() {
  const e = kjAktiv();
  tilstand.kj = { id: null, fase: null, hjørne: 0, del: "fot" };
  if (e && kjennetegn.type(e.id) === "linje" && !e.bilde.length && !e.kart.length) kjennetegn.fjern(e.id);
  else if (e && kjennetegn.type(e.id) === "dekning" && (e.malt ? maskeFor(e, terreng.perspektiv)?.tom !== false : e.poly.length < 3)) kjennetegn.fjern(e.id);
  else if (e && kjennetegn.type(e.id) === "bygg" && !e.kart.length) kjennetegn.fjern(e.id);
  else kjennetegn.lagre();
  oppdaterSceneknapper(); oppdaterKart(); visKjennetegn(); settHint(); tegnPåNytt();
}
function kjNavn(standard) {
  const felt = $("#kj-navn"), n = felt.value.trim();
  felt.value = "";
  return n || standard;
}
$("#kj-ny-linje").addEventListener("click", () => kjStart(kjennetegn.nyLinje(kjNavn(`Linje ${kjennetegn.linjer.length + 1}`)).id, "linje-bilde"));
$("#kj-nytt-bygg").addEventListener("click", () => {
  if (!kartoppsett.harSted) { visHint("Sett kamerastedet i kartet (①) først – byggets hjørner trykkes i kartet", 2800); return; }
  kjStart(kjennetegn.nyttBygg(kjNavn(`Bygg ${kjennetegn.bygg.length + 1}`), "tre").id, "bygg-kart");
});
for (const [id, t] of Object.entries(DEKNINGSTYPER)) { const o = document.createElement("option"); o.value = id; o.textContent = t.navn; $("#kj-type").append(o); }
$("#kj-mal").addEventListener("click", () => {
  const type = $("#kj-type").value, t = DEKNINGSTYPER[type], p = terreng.perspektiv;
  if (!p) return;
  const nr = kjennetegn.dekninger.filter((d) => d.type === type).length + 1;
  const d = kjennetegn.nyDekning(kjNavn(`${t.navn.split(" /")[0]} ${nr}`), t.materiale, type, true);
  nyMaske(d, p);
  tilstand.pensel.angre = [];
  kjStart(d.id, "dekning-male");
});
$("#kj-ny-dekning").addEventListener("click", () => {
  const type = $("#kj-type").value, t = DEKNINGSTYPER[type];
  const nr = kjennetegn.dekninger.filter((d) => d.type === type).length + 1;
  kjStart(kjennetegn.nyDekning(kjNavn(`${t.navn.split(" /")[0]} ${nr}`), t.materiale, type).id, "dekning-bilde");
});
$("#kj-angre").addEventListener("click", () => {
  const e = kjAktiv(), f = tilstand.kj.fase, k = tilstand.kj;
  if (!e) return;
  if (f === "linje-bilde") e.bilde.pop();
  else if (f === "linje-kart" || f === "bygg-kart") e.kart.pop();
  else if (f === "dekning-bilde") e.poly.pop();
  else if (f === "dekning-male") {
    const m = maskeFor(e, terreng.perspektiv), forrige = tilstand.pensel.angre.pop();
    if (!m || !forrige) { visHint("Ingenting å angre", 1200); return; }
    m.lerret.getContext("2d").putImageData(forrige, 0, 0);
    lagreMaske(e, m);
  }
  else if (f === "bygg-bilde" || f === "bygg-tak") {
    const siste = k.hist?.pop();
    if (!siste) return;
    if (siste.tak) e.tak.pop();
    else { e[siste.del][siste.i] = null; k.fase = "bygg-bilde"; k.del = siste.del; k.hjørne = siste.i; }
  }
  kjennetegn.lagre(); tegnKart(); visKjennetegn(); settHint(); tegnPåNytt();
});
$("#kj-hopp").addEventListener("click", () => {
  const e = kjAktiv(), k = tilstand.kj;
  if (k.fase === "bygg-tak") { visHint(`«${e.navn}» er merket med flatt tak`, 2000); kjSlutt(); return; }
  if (k.fase !== "bygg-bilde") return;
  e[k.del][k.hjørne] = false;
  k.hist.push({ del: k.del, i: k.hjørne });
  kjNesteHjørne();
  kjennetegn.lagre(); visKjennetegn(); settHint(); tegnPåNytt();
});
$("#kj-ferdig").addEventListener("click", () => {
  const e = kjAktiv(), f = tilstand.kj.fase;
  if (!e) return;
  if (f === "linje-bilde") { if (e.bilde.length < 2) { visHint("Trykk minst to punkter langs linja i bildet", 2200); return; } kjStart(e.id, e.kart.length >= 2 ? null : "linje-kart"); if (e.kart.length >= 2) kjSlutt(); return; }
  if (f === "linje-kart") { if (e.kart.length < 2) { visHint("Trykk minst to punkter langs linja i kartet", 2200); return; } kjSlutt(); return; }
  if (f === "bygg-kart") { if (e.kart.length < 2) { visHint("Trykk minst to hjørner i kartet", 2200); return; } kjStart(e.id, "bygg-bilde"); return; }
  if (f === "dekning-bilde" && e.poly.length < 3) { visHint("Omrisset trenger minst tre punkter", 2200); return; }
  if (f === "dekning-male" && maskeFor(e, terreng.perspektiv)?.tom !== false) { visHint("Mal over vegetasjonen i bildet først (dra med fingeren eller musa)", 2400); return; }
  kjSlutt();
});
$("#kj-avbryt").addEventListener("click", () => kjSlutt());
function kjNesteHjørne() {
  const e = kjAktiv(), k = tilstand.kj, n = e.kart.length;
  const etter = (fra, test) => { for (let j = fra; j < n; j++) if (test(j)) return j; return null; };
  let i = null;
  if (k.del === "fot") {
    i = etter(k.hjørne + 1, (j) => kjIkkeMerket(e.fot, j));
    if (i == null) { k.del = "topp"; i = etter(0, (j) => e.fot[j] && kjIkkeMerket(e.topp, j)); }
  } else i = etter(k.hjørne + 1, (j) => e.fot[j] && kjIkkeMerket(e.topp, j));
  if (i != null) { k.hjørne = i; return; }
  if (!e.fot.some(Boolean)) { visHint(`Ingen hjørner av «${e.navn}» er merket i bildet`, 2200); kjSlutt(); return; }
  k.fase = "bygg-tak"; // til slutt: skråtak?
}
function kjKartpunkt(lat, lon) {
  const e = kjAktiv(), f = tilstand.kj.fase;
  if (!e || !/-kart$/.test(f ?? "")) return;
  e.kart.push([lat, lon]);
  kjennetegn.lagre(); tegnKart(); visKjennetegn(); settHint();
}
function kjBildepunkt(b) {
  const e = kjAktiv(), f = tilstand.kj.fase, p = terreng.perspektiv, k = tilstand.kj;
  if (!e || !kjBildefase()) return;
  let u = b.x / p.bredde; if (p.omløp) u = ((u % 1) + 1) % 1;
  const q = [u, b.y / p.høyde];
  if (f === "linje-bilde") e.bilde.push(q);
  else if (f === "dekning-bilde") e.poly.push(q);
  else if (f === "bygg-bilde") { e[k.del][k.hjørne] = q; k.hist.push({ del: k.del, i: k.hjørne }); kjNesteHjørne(); }
  else if (f === "bygg-tak") { e.tak.push(q); k.hist.push({ tak: true }); }
  kjennetegn.lagre(); visKjennetegn(); settHint(); tegnPåNytt();
}
// ---------------------------------------------------------------- pensel og spray (malt dekning)
/** Et penselstrøk i masken (b = bildepunkt). Størrelsen er i skjermpiksler, så zoom gir finere strøk. */
function mal(b, første) {
  const e = kjAktiv(), p = terreng.perspektiv;
  if (!e?.malt || !p) return;
  const m = maskeFor(e, p);
  if (!m) return;
  const c = m.lerret.getContext("2d"), pe = tilstand.pensel;
  const r = Math.max(0.6, pe.str / 2 / vis.s / m.s); // maskepiksler
  const x = b.x / m.s, y = b.y / m.s;
  if (første) {
    pe.angre.push(c.getImageData(0, 0, m.b, m.h));
    if (pe.angre.length > 8) pe.angre.shift();
    pe.sist = null;
  }
  const farge = DEKNINGSTYPER[e.type]?.farge ?? "#36c3ff";
  c.fillStyle = c.strokeStyle = farge;
  if (pe.verktøy === "spray") {
    // Spredte prikker innenfor penselen – glissen dekning med hull. Langs strøket med jevn tetthet.
    const pr = Math.max(0.6, r * 0.07), n = Math.min(300, Math.ceil(r * r / 40 + 3));
    const [x0, y0] = pe.sist ?? [x, y], L = Math.hypot(x - x0, y - y0), k = pe.sist ? Math.max(1, Math.ceil(L / (r * 0.5))) : 1;
    for (let j = 1; j <= k; j++) {
      const cx = x0 + (x - x0) * j / k, cy = y0 + (y - y0) * j / k;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 2 * Math.PI, rr = r * Math.sqrt(Math.random());
        c.beginPath(); c.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, pr * (0.6 + Math.random() * 0.8), 0, 2 * Math.PI); c.fill();
      }
    }
  } else {
    c.globalCompositeOperation = pe.verktøy === "visk" ? "destination-out" : "source-over";
    c.lineWidth = 2 * r; c.lineCap = "round"; c.lineJoin = "round";
    c.beginPath();
    if (pe.sist) { c.moveTo(pe.sist[0], pe.sist[1]); c.lineTo(x, y); c.stroke(); }
    else { c.arc(x, y, r, 0, 2 * Math.PI); c.fill(); }
    c.globalCompositeOperation = "source-over";
  }
  pe.sist = [x, y];
  tegnPåNytt();
}
/** Strøket er ferdig: lagre masken og bygg dekningen på nytt (sikt, kuler, lag i bildet). */
function malSlutt() {
  const e = kjAktiv(), p = terreng.perspektiv, pe = tilstand.pensel;
  pe.sist = null;
  const m = e?.malt && p ? maskeFor(e, p) : null;
  if (!m) return;
  lagreMaske(e, m);
  kjennetegn.lagre(); visKjennetegn(); tegnPåNytt();
}
function synkPensel() {
  const pe = tilstand.pensel;
  document.querySelectorAll("[data-verktøy]").forEach((b) => b.classList.toggle("valgt", b.dataset.verktøy === pe.verktøy));
  $("#pensel-str").value = pe.str;
  $("#pensel-str-verdi").textContent = pe.str + " px";
}
document.querySelectorAll("[data-verktøy]").forEach((b) => b.addEventListener("click", () => { tilstand.pensel.verktøy = b.dataset.verktøy; synkPensel(); }));
$("#pensel-str").addEventListener("input", (ev) => { tilstand.pensel.str = +ev.target.value; synkPensel(); tegnPåNytt(); });
lerret.addEventListener("pointerleave", () => { if (tilstand.pensel.peker) { tilstand.pensel.peker = null; tegnPåNytt(); } });
// En lagret maske er lastet fra IndexedDB: bygg dekningene på nytt
vedMaskeLastet(() => { kjennetegn.versjon++; tegnPåNytt(); });

function kjHint() {
  const e = kjAktiv(), k = tilstand.kj;
  if (!e || !k.fase) return "Lag en linje, et bygg eller en dekning med knappene i panelet";
  switch (k.fase) {
    case "linje-bilde": return `«${e.navn}»: trykk punkt for punkt langs linja i bildet – så «Ferdig»`;
    case "linje-kart": return `«${e.navn}»: trykk punkt for punkt langs den samme linja i kartet – så «Ferdig»`;
    case "bygg-kart": return `«${e.navn}»: trykk hjørnene i kartet (rundt bygget, de du ser i bildet først) – så «Ferdig»`;
    case "bygg-bilde": return k.del === "fot"
      ? `«${e.navn}», hjørne ${k.hjørne + 1}: trykk der veggen møter bakken – «Hopp over» om hjørnet ikke synes`
      : `«${e.navn}», hjørne ${k.hjørne + 1}: trykk toppen av veggen (takfoten) rett over foten`;
    case "bygg-tak": return `«${e.navn}»: skråtak? Trykk langs takets omriss (gavl og møne) fra venstre mot høyre – så «Ferdig». Flatt tak: «Flatt tak»`;
    case "dekning-bilde": return `«${e.navn}»: trykk rundt omrisset av det som dekker – så «Ferdig»`;
    case "dekning-male": return `«${e.navn}»: mal over det i bildet (dra). Mal helt ned til der det står på bakken – avstanden måles der. `
      + "Spray gir glissen dekning med hull. Zoom med to fingre / musehjulet. Så «Ferdig»";
  }
  return "";
}
/** Lista over linjer, bygg og dekninger, og status for det som tegnes nå. */
function visKjennetegn() {
  const ol = $("#kj-liste"), p = terreng.perspektiv, lokal = lokalFra(kartoppsett);
  if (!ol || !p) return;
  ol.replaceChildren();
  const e = kjAktiv(), k = tilstand.kj;
  $("#kj-aktiv").hidden = !(e && k.fase);
  if (e && k.fase) {
    $("#kj-tekst").textContent = kjHint();
    $("#kj-hopp").hidden = k.fase !== "bygg-bilde" && k.fase !== "bygg-tak";
    $("#kj-hopp").textContent = k.fase === "bygg-tak" ? "Flatt tak" : "Hopp over";
  }
  $("#kj-pensel").hidden = !(e && k.fase === "dekning-male");
  synkPensel();
  const alle = [...kjennetegn.linjer.map((x) => ["linje", x]), ...kjennetegn.bygg.map((x) => ["bygg", x]), ...kjennetegn.dekninger.map((x) => ["dekning", x])];
  if (!alle.length) { const li = document.createElement("li"); li.className = "tom"; li.textContent = "Ingen linjer, bygg eller dekninger ennå."; ol.append(li); return; }
  for (const [type, x] of alle) {
    const li = document.createElement("li"), navn = document.createElement("span"), info = document.createElement("small");
    li.classList.toggle("valgt", x.id === k.id);
    navn.append(`${type === "linje" ? "〰" : type === "bygg" ? "🏠" : "▧"} ${x.navn}`);
    if (type === "linje") info.textContent = ` · bilde ${x.bilde.length >= 2 ? "✓" : "–"} · kart ${x.kart.length >= 2 ? "✓" : "–"}`;
    else if (type === "bygg") {
      const m = kjennetegn.merkedeHjørner(x, p), h = byggHøyde(kjennetegn, x, p, lokal), t = takHøyde(kjennetegn, x, p, lokal, h.h);
      info.textContent = ` · ${x.kart.length} hjørner · ${m.filter((q) => q.fot).length} i bildet · vegg ${komma(h.h, 1)} m${h.oppgitt ? "" : h.målt ? " (målt)" : " (antatt)"}${t ? ` + tak ${komma(t, 1)} m` : ""}`;
    } else info.textContent = ` · ${DEKNINGSTYPER[x.type]?.navn.split(" /")[0].toLowerCase() ?? "dekning"} · ${x.malt ? "malt" : `${x.poly.length} punkter`}`;
    navn.append(info);
    li.append(navn);
    if (type !== "linje") {
      const sel = document.createElement("select");
      sel.className = "liten-valg"; sel.title = "Materiale – bestemmer nedslag og skade";
      for (const m of VEGGMATERIALER) { const o = document.createElement("option"); o.value = m.id; o.textContent = m.navn; sel.append(o); }
      sel.value = x.materiale;
      sel.addEventListener("change", () => { x.materiale = sel.value; kjennetegn.lagre(); });
      li.append(sel);
    }
    if (type === "bygg") {
      const h = document.createElement("input");
      h.type = "number"; h.min = "1"; h.max = "60"; h.step = "0.5"; h.className = "liten-tall"; h.placeholder = "høyde"; h.title = "Veggens høyde i meter (tom = mål i bildet)";
      h.value = x.høyde ?? "";
      h.addEventListener("change", () => { x.høyde = +h.value > 0 ? +h.value : null; kjennetegn.lagre(); visKjennetegn(); tegnPåNytt(); });
      li.append(h);
      li.append(knapp("🌍", () => { x.kart = []; x.fot = []; x.topp = []; kjStart(x.id, "bygg-kart"); }, "liten"));
      li.lastChild.title = "Merk hjørnene i kartet på nytt";
      li.append(knapp("📷", () => kjStart(x.id, "bygg-bilde"), "liten"));
      li.lastChild.title = "Merk fot og topp i bildet";
    }
    if (type === "linje") {
      li.append(knapp("📷", () => { x.bilde = []; kjStart(x.id, "linje-bilde"); }, "liten"));
      li.lastChild.title = "Tegn linja i bildet på nytt";
      li.append(knapp("🌍", () => { x.kart = []; kjStart(x.id, "linje-kart"); }, "liten"));
      li.lastChild.title = "Tegn linja i kartet på nytt";
    }
    if (type === "dekning") {
      const inn = document.createElement("select");
      inn.className = "liten-valg"; inn.title = "Innsyn – hvor mye man ser gjennom";
      for (const v of [0, 10, 25, 35, 50, 60, 75, 90]) { const o = document.createElement("option"); o.value = v; o.textContent = `innsyn ${v} %`; inn.append(o); }
      inn.value = String(Math.round((x.innsyn ?? 0) * 100));
      if (!inn.value) inn.value = "0";
      inn.addEventListener("change", () => { x.innsyn = +inn.value / 100; kjennetegn.lagre(); tegnPåNytt(); });
      li.append(inn);
    }
    if (type === "dekning" && x.malt) { li.append(knapp("🖌", () => { tilstand.pensel.angre = []; kjStart(x.id, "dekning-male"); }, "liten")); li.lastChild.title = "Mal mer (eller visk ut)"; }
    else if (type === "dekning") { li.append(knapp("✏", () => { x.poly = []; kjStart(x.id, "dekning-bilde"); }, "liten")); li.lastChild.title = "Tegn omrisset på nytt"; }
    li.append(knapp("🗑", () => { if (k.id === x.id) tilstand.kj = { id: null, fase: null, hjørne: 0, del: "fot" }; kjennetegn.fjern(x.id); oppdaterKart(); visKjennetegn(); settHint(); tegnPåNytt(); }, "liten"));
    li.lastChild.title = "Slett";
    ol.append(li);
  }
}

/** Linjer, bygg og dekninger tegnet i bildet. Det som ligger i kartet, vises stiplet der kalibreringen sier det er. */
function tegnKjennetegn(p) {
  const lokal = lokalFra(kartoppsett), k = tilstand.kj;
  const S = (u, v) => tilSkjerm(u * p.bredde, v * p.høyde);
  const kartTilSkjerm = (lat, lon, hy = 0) => {
    if (!lokal || !p.kalibrert) return null;
    const q = lokal(lat, lon), b = p.punkt(q.x, p.grunnY(q.x, q.z) + hy, q.z);
    return b ? tilSkjerm(b.x, b.y) : null;
  };
  const strek = (pk, farge, bredde, stipl = null, lukk = false) => {
    if (pk.length < 2) return;
    g.strokeStyle = "rgba(0,0,0,.7)"; g.lineWidth = bredde + 3; g.setLineDash(stipl ?? []);
    g.beginPath(); pk.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); if (lukk) g.closePath(); g.stroke();
    g.strokeStyle = farge; g.lineWidth = bredde; g.stroke(); g.setLineDash([]);
  };
  const prikk = (q, farge, r = 5) => { g.fillStyle = farge; g.strokeStyle = "#000"; g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.fill(); g.stroke(); };
  for (const l of kjennetegn.linjer) {
    const aktiv = l.id === k.id;
    if (l.kart.length >= 2) strek(l.kart.map(([a, b]) => kartTilSkjerm(a, b)).filter(Boolean), "rgba(255,255,255,.85)", 2, [7, 6]);
    const pk = l.bilde.map(([u, v]) => S(u, v));
    strek(pk, kjFarge.linje, aktiv ? 4 : 3);
    pk.forEach((q) => prikk(q, kjFarge.linje, aktiv ? 5 : 3.5));
    if (pk.length) merkelapp(l.navn, pk[0].x + 8, pk[0].y - 10, "left", 14);
  }
  for (const b of kjennetegn.bygg) {
    const aktiv = b.id === k.id, m = kjennetegn.merkedeHjørner(b, p);
    // Kartets hjørner projisert inn i bildet (stiplet) – viser hvor godt bildet og kartet stemmer
    b.kart.forEach(([lat, lon], i) => {
      const q = kartTilSkjerm(lat, lon);
      if (!q) return;
      g.strokeStyle = "rgba(255,255,255,.8)"; g.lineWidth = 1.5; g.setLineDash([3, 3]);
      g.beginPath(); g.arc(q.x, q.y, 8, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      if (aktiv) merkelapp(String(i + 1), q.x + 9, q.y - 6, "left", 12);
    });
    const fot = m.filter((q) => q.fot).map((q) => tilSkjerm(...q.fot));
    strek(fot, kjFarge.bygg, aktiv ? 3.5 : 2.5);
    for (const q of m) {
      if (q.fot && q.topp) { const a = tilSkjerm(...q.fot), c = tilSkjerm(...q.topp); strek([a, c], kjFarge.bygg, 2); prikk(c, "#ffd0c4", 4); }
      if (q.fot) { const a = tilSkjerm(...q.fot); prikk(a, kjFarge.bygg, aktiv ? 5 : 4); merkelapp(String(q.i + 1), a.x + 7, a.y + 16, "left", 12); }
    }
    const t = m.filter((q) => q.topp).map((q) => tilSkjerm(...q.topp));
    strek(t, "#ffd0c4", 1.5, [4, 4]);
    const tak = (b.tak ?? []).map(([u, v]) => S(u, v));
    strek(tak, "#ffd0c4", aktiv ? 3 : 2);
    tak.forEach((q) => prikk(q, "#ffd0c4", aktiv ? 4.5 : 3));
    const første = m.find((q) => q.fot);
    if (første) { const a = tilSkjerm(...(første.topp ?? første.fot)); merkelapp(b.navn, a.x + 8, a.y - 10, "left", 14); }
  }
  for (const d of kjennetegn.dekninger) {
    if (d.malt) {
      const m = maskeFor(d, p), aktiv = d.id === k.id;
      if (!m) continue;
      g.save(); g.globalAlpha = aktiv ? 0.55 : 0.4; tegnMaske(g, m); g.restore();
      if (m.midt && !aktiv) { const q = tilSkjerm(...m.midt); merkelapp(d.navn, q.x, q.y, "center", 14); }
      continue;
    }
    const aktiv = d.id === k.id, pk = d.poly.map(([u, v]) => S(u, v));
    if (pk.length >= 3) {
      g.fillStyle = "rgba(54,195,255,.18)";
      g.beginPath(); pk.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath(); g.fill();
    }
    strek(pk, kjFarge.dekning, aktiv ? 3 : 2, null, !aktiv);
    pk.forEach((q) => prikk(q, kjFarge.dekning, aktiv ? 4.5 : 3));
    if (pk.length) merkelapp(d.navn, pk[0].x + 8, pk[0].y - 10, "left", 14);
  }
  // Penselen: en ring som viser størrelsen
  const pe = tilstand.pensel;
  if (k.fase === "dekning-male" && pe.peker) {
    g.lineWidth = 3; g.strokeStyle = "#000"; g.beginPath(); g.arc(pe.peker.x, pe.peker.y, pe.str / 2, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 1.5; g.strokeStyle = pe.verktøy === "visk" ? "#ff5050" : "#fff"; g.setLineDash(pe.verktøy === "spray" ? [3, 4] : []); g.stroke(); g.setLineDash([]);
  }
  // Byggets dekning (fasaden) slik den brukes
  for (const d of p.dekninger ?? []) {
    if (!d.bygg) continue;
    g.fillStyle = "rgba(255,90,60,.12)";
    g.beginPath(); d.poly.forEach(([x, y], i) => { const q = tilSkjerm(x, y); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); }); g.closePath(); g.fill();
  }
}

/** Lupe over fingeren: bildet forstørret rundt punktet som settes når du slipper. */
function tegnLupe(l) {
  const R = 64, f = 3, p = terreng.perspektiv;
  let cx = l.sx, cy = l.sy - R - 40;
  if (cy - R < 4) cy = l.sy + R + 40;
  cx = Math.max(R + 4, Math.min(fit.b - R - 4, cx));
  const s = vis.s * f, w = (2 * R) / s;
  let bx = l.bx; if (p.omløp) bx = ((bx % p.bredde) + p.bredde) % p.bredde;
  g.save();
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
  g.fillStyle = "#111"; g.fillRect(cx - R, cy - R, 2 * R, 2 * R);
  g.imageSmoothingEnabled = true;
  g.drawImage(terreng.bilde, bx - w / 2, l.by - w / 2, w, w, cx - R, cy - R, 2 * R, 2 * R);
  g.strokeStyle = "#ff0"; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx - 5, cy); g.moveTo(cx + 5, cy); g.lineTo(cx + R, cy);
  g.moveTo(cx, cy - R); g.lineTo(cx, cy - 5); g.moveTo(cx, cy + 5); g.lineTo(cx, cy + R); g.stroke();
  g.restore();
  g.strokeStyle = "#000"; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke();
  g.strokeStyle = "#ff0"; g.lineWidth = 2; g.beginPath(); g.arc(l.sx, l.sy, 6, 0, Math.PI * 2); g.stroke();
}
$("#gp-manuell").addEventListener("click", () => settKalSteg("ref"));
$("#retn-venstre").addEventListener("click", () => { settTilpasset(true); settKartRetning((kartoppsett.retning ?? 0) + 0.5); });
$("#retn-høyre").addEventListener("click", () => { settTilpasset(true); settKartRetning((kartoppsett.retning ?? 0) - 0.5); });
$("#vis-silhuett").addEventListener("change", (e) => { tilstand.visSilhuett = e.target.checked; tegnPåNytt(); });
function synkHorisontKontroller() {
  $("#retn-seksjon").hidden = !kartoppsett.klar;
  $("#silhuett-valg").hidden = !terreng.perspektiv?.dem;
}

/** Grunnpunktene som liste i kart-steget, med knapper for å plassere dem i bildet (📷) og i kartet (🌍). */
function visKartGpListe() {
  const ol = $("#kart-gp-liste"), p = terreng.perspektiv;
  if (!ol) return;
  ol.replaceChildren();
  if (!grunnpunkter.liste.length) { const li = document.createElement("li"); li.className = "tom"; li.textContent = "Ingen grunnpunkter ennå – trykk i kartet."; ol.append(li); return; }
  for (const gp of grunnpunkter.liste) {
    const li = document.createElement("li"), navn = document.createElement("span"), info = document.createElement("small");
    const iKart = grunnpunkter.harKart(gp), iBilde = grunnpunkter.harBilde(gp);
    navn.append(gp.navn);
    info.textContent = ` · ${iKart && kartoppsett.harSted ? `🌍 ${Math.round(kartoppsett.peiling(gp.lat, gp.lon).avstand / 10) * 10} m` : "🌍 –"} · 📷 ${iBilde ? "✓" : "–"}`;
    navn.append(info);
    li.classList.toggle("mangler", !iKart);
    const kartKnapp = knapp("🌍", () => { tilstand.kart.plasserGp = tilstand.kart.plasserGp === gp.id ? null : gp.id; settHint(); visHint(tilstand.kart.plasserGp ? `Trykk i kartet der «${gp.navn}» ligger` : ""); }, `liten${tilstand.kart.plasserGp === gp.id ? " aktiv" : ""}`);
    kartKnapp.title = "Plasser i kartet";
    const bildeKnapp = knapp("📷", () => { tilstand.skisse.plasser = { id: gp.id, hvor: "bilde" }; if (tilstand.skisse.på) settSkisse(false); settKalSteg("grunnpunkter"); visGrunnpunktliste(); }, "liten");
    bildeKnapp.title = "Plasser i bildet";
    li.append(navn, kartKnapp, bildeKnapp);
    ol.append(li);
  }
}

// ---------------------------------------------------------------- terrengdata (høyde, skog, bygninger)
let terrengKobling = 0;
function kobleTerreng() {
  const p = terreng.perspektiv; if (!p) return;
  p.dem = null;
  const id = terreng.bildeId, n = ++terrengKobling;
  synkTerrengKontroller(); synkHorisontKontroller();
  // Terrengdata ligger i IndexedDB (kan være flere MB) – hentes i bakgrunnen
  Terrengmodell.hent(id).then((d) => {
    if (n !== terrengKobling || terreng.bildeId !== id || terreng.perspektiv !== p || p.dem) return;
    if (d && kartoppsett.harSted && avstandM(d, kartoppsett) < DEM_MAKS_FLYTT) { p.dem = d; d.settKamera(kartoppsett.lat, kartoppsett.lon); d.settRetning(kartoppsett.retning ?? 0); }
    if (!p.dem) return;
    kjNøkkel = ""; silhuettBuf = null;
    synkTerrengKontroller(); synkHorisontKontroller(); oppdaterKalStatus(); if (tilstand.kalSteg === "overlay") visOverlayStatus(); tegnPåNytt();
  });
}
function terrengTekst(d) {
  const [lo, hi] = d.høydespenn, n = d.antall, km = (m) => komma(m / 1000, 1);
  const kilde = d.kilde?.høyde === "kartverket" ? "Kartverket" : d.kilde?.høyde === "terrarium" ? "Terrarium (grovere)" : null;
  let t = `Høydedata ±${km(d.radius)} km rundt kamerastedet${kilde ? ` fra ${kilde}` : ""} (${Math.round(lo)} til ${Math.round(hi)} m i forhold til deg)`;
  const r = d.kilde?.fliser ? `${d.kilde.fliser.length} valgte ruter` : `${km(Math.min(d.radius, HINDRING_RADIUS))} km`;
  if (n.bygg || n.skog) t += `. ${n.bygg} bygninger og ${n.skog} skog-/krattflater innenfor ${r}`;
  else if (d.kilde?.hindringerFeil) t += ". Skog og bygninger: serverne (OpenStreetMap/Overpass) svarte ikke – trykk «Hent skog og bygninger» for å prøve igjen";
  else if (d.kilde?.hentet && !n.bygg && !n.skog) t += ". Ingen skog/bygninger registrert";
  return t + ".";
}
function synkTerrengKontroller() {
  const p = terreng.perspektiv, st = $("#terreng-status");
  if (!p) return;
  $("#terreng-fjern").hidden = !p.dem;
  $("#terreng-hindringer-igjen").hidden = !p.dem || p.dem.antall.bygg + p.dem.antall.skog > 0 || tilstand.terrengLaster;
  $("#terreng-last").textContent = p.dem ? "⟳ Last ned på nytt" : "⬇ Last ned terreng";
  if (tilstand.terrengLaster) return;
  st.textContent = p.dem ? terrengTekst(p.dem)
    : kartoppsett.harSted ? "Ikke lastet ned. Uten terrengdata regnes bakken som flat."
    : "Sett kamerastedet først.";
}
async function lastTerreng() {
  if (!kartoppsett.harSted) { visHint("Sett kamerastedet i kartet først", 2200); return; }
  if (tilstand.terrengLaster) return;
  const id = terreng.bildeId, st = $("#terreng-status"), kn = $("#terreng-last");
  tilstand.terrengLaster = true; kn.disabled = true;
  try {
    // Høyde for et stort område (valgt avstand, så åser og fjell i horisonten kommer med); skog og bygninger for
    // valgte ruter. Rutenettet har ca. 800 × 800 punkter: 10 km gir 25 m mellom punktene.
    const s = sektorData();
    const radius = Math.min(20000, Math.max(+$("#terreng-radius").value || 10000, s.rekkevidde * 1.5, 3000)), celle = Math.max(15, Math.ceil(radius / 400));
    if (!s.valgt) { s.ruter = ruterISektor(s.rekkevidde); lagreSektor(); }
    const dem = await hentTerreng(kartoppsett.lat, kartoppsett.lon, {
      radius, celle, fliser: [...s.ruter].map(ruteEnu),
      medSkog: $("#terreng-skog").checked, medBygg: $("#terreng-bygg").checked,
      framdrift: (t) => { st.textContent = t; },
    });
    dem.settKamera(kartoppsett.lat, kartoppsett.lon);
    if (terreng.bildeId !== id) return; // et annet bilde er valgt underveis
    dem.settRetning(kartoppsett.retning ?? 0);
    dem.lagre(id).then((ok) => { if (!ok) visHint("Terrenget ble ikke lagret (nettleserens lagringsplass er full) – det lastes på nytt neste gang", 3500); });
    terreng.perspektiv.dem = dem;
    silhuettBuf = null;
  } catch (e) {
    console.error(e);
    st.textContent = `Klarte ikke å hente terrenget: ${e.message ?? e}`;
    tilstand.terrengLaster = false; kn.disabled = false;
    return;
  }
  tilstand.terrengLaster = false; kn.disabled = false;
  synkTerrengKontroller(); synkHorisontKontroller();
  autoKalibrer();
  tegnPåNytt();
}
$("#terreng-last").addEventListener("click", lastTerreng);

// ---------------------------------------------------------------- ④ ildsektor og kartruter
// Ildsektoren er det bildet dekker (fra egen posisjon, i retning klokka 12 ± halve synsfeltet) ut til valgt rekkevidde.
// Området deles i ruter på 500 × 500 m (øst/nord fra egen posisjon). Skog og bygninger hentes bare for valgte ruter.
const RUTE = 500, SEKTOR_NØKKEL = "mgoy.sektor";
function sektorData() {
  const id = terreng.bildeId;
  if (tilstand.sektor?.id !== id) {
    let d = null; try { d = JSON.parse(localStorage.getItem(`${SEKTOR_NØKKEL}.${id}`)); } catch {}
    tilstand.sektor = { id, rekkevidde: d?.rekkevidde ?? 1500, ruter: new Set(d?.ruter ?? []), valgt: !!d };
  }
  return tilstand.sektor;
}
function lagreSektor() {
  const s = sektorData(); s.valgt = true;
  try { localStorage.setItem(`${SEKTOR_NØKKEL}.${s.id}`, JSON.stringify({ rekkevidde: s.rekkevidde, ruter: [...s.ruter] })); } catch {}
}
const tilEnuKart = (lat, lon) => [(lon - kartoppsett.lon) * 111320 * Math.cos(kartoppsett.lat * RAD), (lat - kartoppsett.lat) * 111320];
const fraEnuKart = (ø, n) => [kartoppsett.lat + n / 111320, kartoppsett.lon + ø / (111320 * Math.cos(kartoppsett.lat * RAD))];
function iSektor(ø, n, rekkevidde) {
  const d = Math.hypot(ø, n);
  if (d > rekkevidde) return false;
  const fov = terreng.perspektiv?.fovGrader ?? 60;
  if (d < 1 || fov >= 359) return true;
  let v = Math.atan2(ø, n) / RAD - (kartoppsett.retning ?? 0);
  v -= 360 * Math.round(v / 360);
  return Math.abs(v) <= fov / 2 + 1;
}
const ruteEnu = (nøkkel) => { const [i, j] = nøkkel.split(",").map(Number); return [i * RUTE, j * RUTE, (i + 1) * RUTE, (j + 1) * RUTE]; };
/** Rutene som ildsektoren berører (og ruta du ligger i). */
function ruterISektor(rekkevidde) {
  const ut = new Set(), k = Math.ceil(rekkevidde / RUTE);
  for (let i = -k; i < k; i++) for (let j = -k; j < k; j++) {
    let inne = false;
    for (let a = 0; a <= 6 && !inne; a++) for (let b = 0; b <= 6 && !inne; b++) inne = iSektor((i + a / 6) * RUTE, (j + b / 6) * RUTE, rekkevidde);
    if (inne) ut.add(`${i},${j}`);
  }
  for (const [ø, n] of [[0, 0], [-150, -150], [150, -150], [-150, 150], [150, 150]]) ut.add(`${Math.floor(ø / RUTE)},${Math.floor(n / RUTE)}`);
  return ut;
}
function sikreSektorruter() {
  if (!kartoppsett.harSted) return;
  const s = sektorData();
  if (!s.valgt) s.ruter = ruterISektor(s.rekkevidde);
  tilstand.sektorZoom = true;
}
function visSektor() {
  const s = sektorData(), km = (m) => (m >= 1000 ? `${komma(m / 1000, 1)} km` : `${m} m`);
  $("#sektor-rekkevidde").value = s.rekkevidde;
  $("#sektor-rekkevidde-verdi").textContent = km(s.rekkevidde);
  const fov = terreng.perspektiv?.fovGrader ?? 0;
  $("#sektor-info").textContent = !kartoppsett.harSted ? "Sett egen posisjon (①) først."
    : `Sektor: ${fov >= 359 ? "hele runden" : `${Math.round(fov)}° rundt klokka 12 (${Math.round(kartoppsett.retning ?? 0)}°)`} ut til ${km(s.rekkevidde)}. `
      + `${s.ruter.size} rute${s.ruter.size === 1 ? "" : "r"} valgt (${komma(s.ruter.size * RUTE * RUTE / 1e6, 2)} km²). `
      + (s.ruter.size > 80 ? "Mange ruter: skog og bygninger kan ta lang tid å hente (særlig i byer) – fjern ruter du ikke trenger. " : "")
      + "Peker sektoren feil vei, plasser flere punkter i ③.";
  tegnKart();
}
function tegnSektorKart() {
  const s = sektorData(), former = [];
  if (kartoppsett.harSted) {
    const fov = terreng.perspektiv?.fovGrader ?? 60, ψ = kartoppsett.retning ?? 0, kant = [];
    if (fov < 359) {
      kant.push([kartoppsett.lat, kartoppsett.lon]);
      for (let g = ψ - fov / 2; g <= ψ + fov / 2 + 1e-6; g += Math.max(1, fov / 60)) kant.push(fraEnuKart(Math.sin(g * RAD) * s.rekkevidde, Math.cos(g * RAD) * s.rekkevidde));
    } else for (let g = 0; g < 360; g += 5) kant.push(fraEnuKart(Math.sin(g * RAD) * s.rekkevidde, Math.cos(g * RAD) * s.rekkevidde));
    const k = Math.ceil(s.rekkevidde / RUTE) + 1;
    for (let i = -k; i < k; i++) for (let j = -k; j < k; j++) {
      const n = `${i},${j}`, valgt = s.ruter.has(n);
      if (!valgt && Math.hypot((i + 0.5) * RUTE, (j + 0.5) * RUTE) > s.rekkevidde + RUTE) continue;
      const [ø0, n0, ø1, n1] = ruteEnu(n);
      former.push({ enkel: true, punkter: [fraEnuKart(ø0, n0), fraEnuKart(ø1, n0), fraEnuKart(ø1, n1), fraEnuKart(ø0, n1)],
        farge: valgt ? "#1f6fd1" : "#666", fyll: valgt ? 0.16 : 0, vekt: valgt ? 1.5 : 0.8, stiplet: !valgt });
    }
    former.push({ enkel: true, punkter: kant, farge: "#c8a000", fyllfarge: "#ffd400", fyll: 0.14, vekt: 2.5 });
  }
  kartVisning.tegn(kartoppsett, kartpunkter(), terreng.perspektiv.fovGrader, former, { låst: true });
  if (tilstand.sektorZoom && kartVisning.kart && kartoppsett.harSted) {
    tilstand.sektorZoom = false;
    const r = s.rekkevidde * 1.05, [a, b] = fraEnuKart(-r, -r), [c, d] = fraEnuKart(r, r);
    kartVisning.kart.fitBounds([[a, b], [c, d]], { padding: [10, 10] });
  }
}
function byttSektorrute(lat, lon) {
  const s = sektorData(), [ø, n] = tilEnuKart(lat, lon), k = `${Math.floor(ø / RUTE)},${Math.floor(n / RUTE)}`;
  if (s.ruter.has(k)) s.ruter.delete(k); else s.ruter.add(k);
  lagreSektor(); visSektor();
}
$("#sektor-rekkevidde").addEventListener("input", (e) => {
  const s = sektorData();
  s.rekkevidde = +e.target.value; s.ruter = ruterISektor(s.rekkevidde);
  lagreSektor(); visSektor();
});
$("#sektor-alle").addEventListener("click", () => { const s = sektorData(); s.ruter = ruterISektor(s.rekkevidde); lagreSektor(); visSektor(); });
$("#sektor-ingen").addEventListener("click", () => { const s = sektorData(); s.ruter.clear(); lagreSektor(); visSektor(); });
$("#terreng-hindringer-igjen").addEventListener("click", async () => {
  const p = terreng.perspektiv, id = terreng.bildeId, st = $("#terreng-status"), kn = $("#terreng-hindringer-igjen");
  if (!p?.dem || tilstand.terrengLaster) return;
  tilstand.terrengLaster = true; kn.disabled = true;
  try {
    const ny = await hentHindringerTil(p.dem, (t) => { st.textContent = t; });
    if (terreng.bildeId !== id) return;
    ny.lagre(id).then((ok) => { if (!ok) visHint("Terrenget ble ikke lagret (nettleserens lagringsplass er full)", 3500); });
    p.dem = ny; silhuettBuf = null;
  } catch (e) {
    console.error(e);
    p.dem.kilde = { ...p.dem.kilde, hindringerFeil: String(e.message ?? e) };
  } finally { tilstand.terrengLaster = false; kn.disabled = false; }
  synkTerrengKontroller(); tegnPåNytt();
});
$("#terreng-fjern").addEventListener("click", () => {
  const p = terreng.perspektiv;
  p.dem = null; Terrengmodell.slett(terreng.bildeId); silhuettBuf = null;
  synkTerrengKontroller(); synkHorisontKontroller(); oppdaterKalStatus(); tegnPåNytt();
});

// ---------------------------------------------------------------- min plass (hvor nr. 2 ligger i forhold til skytteren)
{
  const korte = { venstre: "Venstre", høyre: "Høyre", bak: "Bak" };
  for (const [id, pl] of Object.entries(PLASSER)) {
    const b = knapp(korte[id] ?? pl.navn, () => { våpen.settPlass(id); synkPlass(); tegnPåNytt(); });
    b.dataset.v = id; b.title = pl.navn;
    $("#plassvalg").append(b);
  }
}
function synkPlass() {
  const pl = våpen.plass, info = PLASSER[pl.id];
  velg("#plassvalg", pl.id);
  $("#plassinfo").textContent = info ? `Jeg ligger ${info.navn.toLowerCase()}: ${info.tekst}.`
    : `Egendefinert plass: ${komma(Math.abs(pl.side), 2)} m ${pl.side >= 0 ? "til venstre for" : "til høyre for"} skytteren (MG-en er ${pl.side >= 0 ? "til høyre" : "til venstre"} for meg).`;
  tegnPlassOvenfra();
  $("#plass-side").value = pl.side;
  $("#plass-side-verdi").textContent = `${komma(pl.side, 2)} m`;
  $("#plass-foran").value = pl.foran ?? 0;
  $("#plass-foran-verdi").textContent = pl.foran == null ? "auto" : `${komma(pl.foran)} m`;
}
function leggInnPlass() {
  const side = +$("#plass-side").value, foran = +$("#plass-foran").value;
  våpen.settPlass("egen", { side, foran: foran > 0 ? foran : null });
  synkPlass(); tegnPåNytt();
}
// Plassen sett ovenfra: nr. 2 (deg) i origo, klokka 12 opp. Munningen (fremste punkt på løpet) flyttes ved å
// trykke/dra; skytteren tegnes liggende bak våpenet. Kileformen er det bildet viser.
const PLASS_OMRÅDE = { x0: -3, x1: 3, z0: -2, z1: 4.4 };
const plassLerret = $("#plass-ovenfra");
function plassTilPx(x, z, W, H) { const o = PLASS_OMRÅDE; return [(x - o.x0) / (o.x1 - o.x0) * W, (o.z1 - z) / (o.z1 - o.z0) * H]; }
function tegnPlassOvenfra() {
  const GRAD = Math.PI / 180, c = plassLerret, dpr = window.devicePixelRatio || 1, B = c.clientWidth;
  if (!B) return;
  const Hh = c.clientHeight || B;
  if (c.width !== Math.round(B * dpr) || c.height !== Math.round(Hh * dpr)) { c.width = Math.round(B * dpr); c.height = Math.round(Hh * dpr); }
  const q = c.getContext("2d"); q.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = B, H = Hh, P = (x, z) => plassTilPx(x, z, W, H), o = PLASS_OMRÅDE, mpx = W / (o.x1 - o.x0);
  q.fillStyle = "#6d8a48"; q.fillRect(0, 0, W, H);
  // Rutenett hver meter
  q.strokeStyle = "rgba(255,255,255,.16)"; q.lineWidth = 1; q.font = "600 11px system-ui"; q.fillStyle = "rgba(255,255,255,.7)";
  for (let x = Math.ceil(o.x0); x <= o.x1; x++) { const [a] = P(x, 0); q.beginPath(); q.moveTo(a, 0); q.lineTo(a, H); q.stroke(); }
  for (let z = Math.ceil(o.z0); z <= o.z1; z++) { const [, b] = P(0, z); q.beginPath(); q.moveTo(0, b); q.lineTo(W, b); q.stroke(); if (z > 0) q.fillText(`${z} m`, 4, b - 3); }
  // Det bildet viser (kile) og klokkeretningene
  const p = terreng.perspektiv, [ox, oy] = P(0, 0), langt = 20;
  if (p) {
    const halv = p.panorama ? 33 * GRAD : Math.min(80, p.fovGrader / 2) * GRAD;
    q.beginPath(); q.moveTo(ox, oy); q.lineTo(...P(-Math.sin(halv) * langt, Math.cos(halv) * langt)); q.lineTo(...P(Math.sin(halv) * langt, Math.cos(halv) * langt)); q.closePath();
    q.fillStyle = "rgba(255,255,255,.13)"; q.fill();
  }
  for (const kl of [10, 11, 12, 1, 2]) {
    const v = Perspektiv.vinkelForKlokke(kl) * GRAD, [ex, ey] = P(Math.sin(v) * langt, Math.cos(v) * langt);
    q.setLineDash([6, 5]); q.lineWidth = kl === 12 ? 2 : 1; q.strokeStyle = kl === 12 ? "rgba(255,215,0,.9)" : "rgba(255,255,255,.45)";
    q.beginPath(); q.moveTo(ox, oy); q.lineTo(ex, ey); q.stroke(); q.setLineDash([]);
    const t = Math.min(1, (oy - 14) / Math.max(1, oy - ey)), lx = ox + (ex - ox) * t, ly = oy + (ey - oy) * t;
    q.fillStyle = kl === 12 ? "#ffd700" : "rgba(255,255,255,.85)"; q.font = "700 12px system-ui"; q.textAlign = "center";
    if (lx > 10 && lx < W - 10) q.fillText(`kl. ${kl}`, lx, Math.max(12, ly));
  }
  q.textAlign = "left";
  const kropp = (x, zHode, farge, kant) => { // liggende person, hodet framover
    const [hx, hy] = P(x, zHode), b = 0.46 * mpx, l = 1.65 * mpx;
    q.fillStyle = farge; q.strokeStyle = kant; q.lineWidth = 1.5;
    q.beginPath(); q.roundRect(hx - b / 2, hy + 0.12 * mpx, b, l, b * 0.35); q.fill(); q.stroke();
    q.beginPath(); q.arc(hx, hy, 0.11 * mpx, 0, Math.PI * 2); q.fill(); q.stroke();
  };
  // Deg (nr. 2): øynene i origo
  kropp(0, -0.08, "#2f7fd8", "#0b2e57");
  // Våpenet og skytteren
  const m = våpen.munning(), pl = våpen.plass;
  const mx = m?.x ?? pl.side, mz = m?.z ?? pl.foran ?? 1.9, L = 1.22;
  kropp(mx, mz - L - 0.18, "#4b5a33", "#1c2412");
  const [ax, ay] = P(mx, mz), [bx, by] = P(mx, mz - L), [fx, fy] = P(mx, mz - 0.38);
  q.strokeStyle = "#111"; q.lineCap = "round";
  q.lineWidth = Math.max(2, 0.05 * mpx); q.beginPath(); q.moveTo(fx - 0.22 * mpx, fy + 0.12 * mpx); q.lineTo(fx, fy); q.lineTo(fx + 0.22 * mpx, fy + 0.12 * mpx); q.stroke(); // tofot
  q.lineWidth = Math.max(3, 0.07 * mpx); q.beginPath(); q.moveTo(ax, ay); q.lineTo(bx, by); q.stroke();
  q.lineWidth = Math.max(5, 0.12 * mpx); q.beginPath(); const [rx, ry] = P(mx, mz - 0.55), [sx, sy] = P(mx, mz - 1.05); q.moveTo(rx, ry); q.lineTo(sx, sy); q.stroke();
  q.lineCap = "butt";
  q.strokeStyle = "#000"; q.lineWidth = 4; q.beginPath(); q.arc(ax, ay, 9, 0, Math.PI * 2); q.stroke();
  q.strokeStyle = "#ffd700"; q.lineWidth = 2.5; q.beginPath(); q.arc(ax, ay, 9, 0, Math.PI * 2); q.stroke();
  const etikett = (t, x, y) => { q.font = "700 12px system-ui"; q.lineWidth = 3; q.strokeStyle = "rgba(0,0,0,.8)"; q.strokeText(t, x, y); q.fillStyle = "#fff"; q.fillText(t, x, y); };
  const tilH = ax < W - 90;
  q.textAlign = tilH ? "left" : "right"; etikett("Munning", ax + (tilH ? 13 : -13), ay + 4);
  const [kx, ky] = P(mx, mz - L - 1.1); q.textAlign = "center"; etikett("Skytter", kx, Math.min(H - 6, ky));
  etikett("Deg", ox, Math.min(H - 6, oy + 0.9 * mpx));
  q.textAlign = "left";
  q.font = "600 12px system-ui"; q.fillStyle = "#fff";
  etikett(`Munning: ${komma(Math.abs(mx), 2)} m ${mx >= 0 ? "til høyre" : "til venstre"}, ${komma(mz, 2)} m foran deg`, 6, H - 8);
}
function flyttPlass(ev) {
  const r = plassLerret.getBoundingClientRect(), o = PLASS_OMRÅDE;
  const x = o.x0 + (ev.clientX - r.left) / r.width * (o.x1 - o.x0), z = o.z1 - (ev.clientY - r.top) / r.height * (o.z1 - o.z0);
  const s = (v) => Math.round(v * 20) / 20;
  våpen.settPlass("egen", { side: s(Math.max(-2.8, Math.min(2.8, x))), foran: s(Math.max(0.3, Math.min(4.3, z))) });
  synkPlass(); tegnPåNytt();
}
plassLerret.addEventListener("pointerdown", (ev) => { plassLerret.setPointerCapture(ev.pointerId); flyttPlass(ev); });
plassLerret.addEventListener("pointermove", (ev) => { if (plassLerret.hasPointerCapture(ev.pointerId)) flyttPlass(ev); });
new ResizeObserver(() => tegnPlassOvenfra()).observe(plassLerret);
$("#plass-side").addEventListener("input", leggInnPlass);
$("#plass-foran").addEventListener("input", leggInnPlass);
synkPlass();

// ---------------------------------------------------------------- kart / GPS (Kalibrer ①)
const RAD = Math.PI / 180;
const norm360 = (g) => ((g % 360) + 360) % 360;
const kartVisning = new KartVisning($("#kart"), {
  trykk(lat, lon) {
    if (tilstand.modus === "oppsett") { scenarioKartTrykk(lat, lon); return; }
    if (tilstand.kalSteg === "kjennetegn") { kjKartpunkt(lat, lon); return; }
    if (tilstand.kalSteg === "kart" || tilstand.kart.velgSted || !kartoppsett.harSted) { settKartSted(lat, lon); return; }
    if (tilstand.kalSteg === "sektor") { byttSektorrute(lat, lon); return; }
    const pl = tilstand.kart.plasserGp && grunnpunkter.finn(tilstand.kart.plasserGp);
    if (pl) { // et eksisterende grunnpunkt (fra bildet) plasseres i kartet
      settTilpasset(false);
      grunnpunkter.settKart(pl.id, lat, lon, kartoppsett);
      if (tilstand.kalSteg === "kartpunkter") { setTimeout(velgNesteKartpunkt, 0); }
      tilstand.kart.plasserGp = null;
      visHint(`«${pl.navn}» plassert i kartet (${Math.round(kartoppsett.peiling(lat, lon).avstand)} m)`, 2200);
      etterGrunnpunktEndring(); autoKalibrer();
      return;
    }
    const felt = $("#kart-gp-navn");
    const navn = felt.value.trim() || `Grunnpunkt ${grunnpunkter.liste.length + 1}`;
    grunnpunkter.leggTilKart(navn, lat, lon, kartoppsett);
    felt.value = "";
    const pe = kartoppsett.peiling(lat, lon);
    visHint(`«${navn}» lagt til (${Math.round(pe.avstand)} m)`, 2000);
    etterGrunnpunktEndring();
  },
  flyttSted(lat, lon) { settKartSted(lat, lon, false); },
  flyttRetning(grader, underveis) {
    if (underveis) { $("#kart-retning-verdi").textContent = `${Math.round(grader)}°`; return; }
    settKartRetning(grader);
  },
  flyttPunkt(id, lat, lon) { if (tilstand.modus === "oppsett") return; settTilpasset(false); grunnpunkter.settKart(id, lat, lon, kartoppsett); etterGrunnpunktEndring(); autoKalibrer(); },
  velgPunkt(id) {
    const gp = grunnpunkter.finn(id); if (!gp) return;
    const q = grunnpunkter.harKart(gp) ? gp : null;
    visHint(q && kartoppsett.harSted ? `${gp.navn}: ${Math.round(kartoppsett.peiling(q.lat, q.lon).avstand)} m` : gp.navn, 1800);
  },
});

/** Standard kartoppsett fra bildets metadata: GPS-posisjon og kompassretning (EXIF / GPano). */
function standardKart() {
  const i = terreng.info ?? {}, p = terreng.perspektiv, ut = {};
  if (i.gps) { ut.lat = i.gps.lat; ut.lon = i.gps.lon; }
  if (p.panorama && i.gpano?.retning != null && i.gpano.fullBredde) {
    // PoseHeadingDegrees gjelder midten av hele panoramaet
    const gp = i.gpano, sk = p.bredde / (gp.bredde ?? p.bredde), xMidt = (gp.fullBredde / 2 - gp.venstre) * sk;
    ut.retning = norm360(gp.retning + (p.xC - xMidt) / p.f / RAD);
  } else if (!p.panorama && i.gps?.retning != null) ut.retning = i.gps.retning;
  return ut;
}

function settKartSted(lat, lon, fly = true) {
  kartoppsett.lat = lat; kartoppsett.lon = lon;
  kartoppsett.retning ??= 0;
  tilstand.kart.velgSted = false;
  kartoppsett.lagre();
  grunnpunkter.oppdaterFraKart(kartoppsett);
  const dem = terreng.perspektiv?.dem;
  if (dem && avstandM(dem, { lat, lon }) > DEM_MAKS_FLYTT) { terreng.perspektiv.dem = null; Terrengmodell.slett(terreng.bildeId); } // terrengdata for et annet sted
  else if (dem) { dem.settKamera(lat, lon); dem.settRetning(kartoppsett.retning); silhuettBuf = null; kjNøkkel = ""; }
  synkKartKontroller(); synkTerrengKontroller(); synkHorisontKontroller();
  if (fly) kartVisning.flyTil(lat, lon);
  etterGrunnpunktEndring(); autoKalibrer();
}
function settKartRetning(grader) {
  kartoppsett.retning = Math.round(norm360(grader) * 10) / 10;
  kartoppsett.lagre();
  grunnpunkter.oppdaterFraKart(kartoppsett);
  terreng.perspektiv?.dem?.settRetning(kartoppsett.retning);
  synkKartKontroller(); synkHorisontKontroller();
  etterGrunnpunktEndring(); autoKalibrer();
}
function etterGrunnpunktEndring() {
  visGrunnpunktliste(); visGrunnpunktvalg(); visRefKart(); visGpKalStatus();
  tegnKart(); settHint(); tegnPåNytt();
}
function synkKartKontroller() {
  const o = kartoppsett;
  if (document.activeElement !== $("#kart-sted")) $("#kart-sted").value = o.harSted ? `${o.lat.toFixed(6)}, ${o.lon.toFixed(6)}` : "";
  $("#kart-retning").value = o.retning ?? 0;
  $("#kart-retning").disabled = !o.harSted;
  $("#kart-retning-verdi").textContent = o.retning != null ? `${Math.round(o.retning)}°` : "–";
  $("#kart-velg-sted").classList.toggle("aktiv", tilstand.kart.velgSted);
  const iKart = grunnpunkter.liste.filter((gp) => grunnpunkter.harKart(gp)).length;
  $("#kart-status").textContent = !o.harSted ? "Kamerastedet er ikke satt."
    : `${iKart} grunnpunkt${iKart === 1 ? "" : "er"} i kartet.` + (terreng.info?.gps ? " Posisjonen er hentet fra bildet." : "");
}
const kartAktivt = () => !!terreng.bilde && (
  (tilstand.modus === "kalibrer" && (KARTSTEG.includes(tilstand.kalSteg) || (tilstand.kalSteg === "kjennetegn" && /-kart$/.test(tilstand.kj.fase ?? ""))))
  || (tilstand.modus === "oppsett" && tilstand.sc.kart && kartoppsett.klar));
function oppdaterKart() {
  const på = kartAktivt();
  kartVisning.vis(på).then(() => {
    if (!på) return;
    kartVisning.sentrer(kartoppsett, kartpunkter(), terreng.bildeId);
    tegnKart();
  }).catch((e) => { console.error(e); visHint("Klarte ikke å laste kartet", 2500); });
}
/** Grunnpunktene i kartet: fra kartet, ellers regnet fra skissen/bildet når kamerasted og retning er satt. */
function kartpunkter() {
  const p = terreng.perspektiv, ut = [];
  for (const gp of grunnpunkter.liste) {
    let q = null, fraKart = grunnpunkter.harKart(gp);
    if (fraKart) q = { lat: gp.lat, lon: gp.lon };
    else if (kartoppsett.klar && p?.kalibrert) {
      const sp = grunnpunkter.skissepunkt(gp, p, true);
      if (sp) q = kartoppsett.fraLokal(sp.x, sp.z);
    }
    if (q) ut.push({ id: gp.id, navn: gp.navn, ...q, fraKart, avstand: kartoppsett.harSted ? kartoppsett.peiling(q.lat, q.lon).avstand : null });
  }
  return ut;
}
function tegnKart() {
  if (!kartAktivt()) return;
  if (tilstand.modus === "kalibrer" && tilstand.kalSteg === "sektor") { tegnSektorKart(); return; }
  const former = [
    ...kjennetegn.linjer.map((l) => ({ navn: l.navn, punkter: l.kart, lukket: false, farge: "#e0661b", aktiv: l.id === tilstand.kj.id })),
    ...kjennetegn.bygg.map((b) => ({ navn: b.navn, punkter: b.kart, lukket: true, farge: "#8c3b2e", aktiv: b.id === tilstand.kj.id })),
  ];
  if (tilstand.modus === "oppsett") { // scenarioet: startlinjer og ruter; kamera og grunnpunkter står fast
    const ll = (q) => { const g = kartoppsett.fraLokal(q.x, q.z); return [g.lat, g.lon]; };
    const sc = [];
    for (const gr of scenario.grupper) {
      const aktiv = tilstand.sc.tegner?.id === gr.id, navn = `${FIENDETYPER[gr.type]?.ikon ?? ""} ${gr.navn} (${gr.tid} s)`;
      if (gr.linje) sc.push({ navn, punkter: [ll(gr.linje.a), ll(gr.linje.b)], farge: scFarge(gr), aktiv });
      const r = scRutePunkter(gr);
      if (r.length >= 2) sc.push({ navn: "", punkter: r.map(ll), farge: scFarge(gr), stiplet: true });
    }
    if (tilstand.sc.linjeA) sc.push({ navn: "start", punkter: [ll(tilstand.sc.linjeA)], farge: "#000" });
    kartVisning.tegn(kartoppsett, kartpunkter(), terreng.perspektiv.fovGrader, sc, { låst: true });
    return;
  }
  kartVisning.tegn(kartoppsett, kartpunkter(), terreng.perspektiv.fovGrader, former);
}

$("#kart-sted").addEventListener("change", (e) => {
  const t = lesKoordinater(e.target.value);
  if (t.length < 2 || Math.abs(t[0]) > 90 || Math.abs(t[1]) > 180) { visHint("Skriv breddegrad og lengdegrad, f.eks. 59.7441, 10.2045", 2500); synkKartKontroller(); return; }
  settKartSted(t[0], t[1]);
});
$("#kart-velg-sted").addEventListener("click", () => {
  tilstand.kart.velgSted = !tilstand.kart.velgSted;
  synkKartKontroller();
  if (tilstand.kart.velgSted) visHint("Trykk i kartet der bildet er tatt", 2500);
});
$("#kart-min-pos").addEventListener("click", () => {
  if (!navigator.geolocation) { visHint("Nettleseren gir ikke posisjon", 2000); return; }
  visHint("Henter posisjon …");
  navigator.geolocation.getCurrentPosition(
    (pos) => { settKartSted(pos.coords.latitude, pos.coords.longitude); visHint(`Posisjon satt (±${Math.round(pos.coords.accuracy)} m)`, 2000); },
    (e) => visHint(`Fikk ikke posisjon: ${e.message}`, 2500),
    { enableHighAccuracy: true, timeout: 15000 });
});
$("#kart-retning").addEventListener("input", (e) => settKartRetning(+e.target.value));
$("#kart-retning-gp").addEventListener("click", () => {
  // Grunnpunkter som ligger både i kartet og i bildet: retningen i kartet minus retningen i bildet
  const p = terreng.perspektiv;
  if (!kartoppsett.harSted) { visHint("Sett kamerastedet først", 2000); return; }
  let sx = 0, sy = 0, n = 0;
  for (const gp of grunnpunkter.liste) {
    if (!grunnpunkter.harKart(gp) || !grunnpunkter.harBilde(gp)) continue;
    const ψ = (kartoppsett.peiling(gp.lat, gp.lon).grader - p.vinkler(gp.u * p.bredde, gp.v * p.høyde).θ / RAD) * RAD;
    sx += Math.sin(ψ); sy += Math.cos(ψ); n++;
  }
  if (!n) { visHint("Trenger minst ett grunnpunkt som er plassert både i kartet og i bildet (📷 under ②)", 3200); return; }
  settKartRetning(Math.atan2(sx, sy) / RAD);
  visHint(`Retningen rettet inn etter ${n} grunnpunkt${n === 1 ? "" : "er"}`, 2200);
});

/** Kalibrer ②: avstander til grunnpunktene i kartet som hurtigvalg for kjent avstand. */
function visRefKart() {
  const el = $("#ref-kart"), p = terreng.perspektiv;
  el.replaceChildren();
  const valg = [];
  if (kartoppsett.klar && p) {
    for (const gp of grunnpunkter.liste) {
      if (!grunnpunkter.harKart(gp)) continue;
      const q = kartoppsett.tilLokal(gp.lat, gp.lon);
      // Hullkamera: avstanden framover (z); panorama: avstanden langs bakken
      const d = p.panorama ? Math.hypot(q.x, q.z) : q.z;
      if (d > 20 && (p.panorama || Math.abs(Math.atan2(q.x, q.z)) < p.fovGrader / 2 * RAD)) valg.push({ gp, d });
    }
  }
  for (const { gp, d } of valg) {
    const b = knapp(`${gp.navn} · ${Math.round(d)} m`, () => {
      tilstand.refGp = gp.id;
      tilstand.refAvstand = Math.round(d);
      $("#ref-avstand").textContent = `${tilstand.refAvstand} m`;
      if (p.ref) { p.ref.avstand = tilstand.refAvstand; p.lagre(terreng.bildeId); }
      velg("#ref-kart", gp.id);
      $$("#ref-hurtig .knapp").forEach((k) => k.classList.remove("valgt"));
      visHint(`Trykk på foten av «${gp.navn}» i bildet`, 3000);
      oppdaterKalStatus(); tegnPåNytt();
    });
    b.dataset.v = gp.id;
    el.append(b);
  }
  velg("#ref-kart", tilstand.refGp);
  $("#ref-kart-seksjon").hidden = !valg.length;
}

// ---------------------------------------------------------------- VR (Meta Quest / WebXR)
vr = new VR({
  terreng, beholder: $(".scene"), steg,
  // Det som tegnes oppå terrenget i VR: fienders startlinje, fiender, sporlys og nedslag
  tegnOverlegg(v) {
    fiender.tegn(v);
    våpen.tegnScene(v);
  },
  pek: (b) => pek(b),
  melding: (t) => { visHint(t, 2500); oppdaterSceneknapper(); },
});
VR.støttet().then((ja) => { vrStøttet = ja; oppdaterSceneknapper(); });
$("#vr").addEventListener("click", async () => {
  if (vr.aktiv) { vr.stopp(); oppdaterSceneknapper(); settHint(); return; }
  if (tilstand.kikkert.på) settKikkert(false);
  if (tilstand.skisse.på) settSkisse(false);
  try { await vr.start(); } catch (e) { console.error(e); visHint(`Kunne ikke starte VR: ${e.message}`, 3500); }
  oppdaterSceneknapper();
  if (vr.forhånd) visHint("Forhåndsvisning (ingen VR-briller funnet): dra for å se rundt · klikk for å peke · hjul for zoom", 4000);
});

// ---------------------------------------------------------------- scenario (Oppsett) og fiender (Øv)
const typeNavn = (t) => FIENDETYPER[t]?.navn ?? t;
const SC_FARGER = ["#ff4040", "#ff9a1f", "#d23cff", "#22c4ff", "#41d66b", "#ffd400"];
const scFarge = (gr) => SC_FARGER[Math.max(0, scenario.grupper.indexOf(gr)) % SC_FARGER.length];

/** Lista over grupper i scenarioet, med type, antall, tid, startlinje og rute. */
function visScenario() {
  const ol = $("#sc-liste");
  if (!ol) return;
  ol.replaceChildren();
  if (!scenario.grupper.length) {
    const li = document.createElement("li"); li.className = "tom";
    li.textContent = "Ingen grupper ennå – trykk «＋ Ny gruppe».";
    ol.append(li);
  }
  const t = tilstand.sc.tegner;
  for (const gr of scenario.grupper) {
    const li = document.createElement("li");
    li.style.setProperty("--farge", scFarge(gr));
    li.classList.toggle("valgt", t?.id === gr.id);
    const topp = document.createElement("div"); topp.className = "sc-topp";
    const navn = document.createElement("input");
    navn.className = "tekstfelt sc-navn"; navn.value = gr.navn; navn.maxLength = 30;
    navn.addEventListener("change", () => { gr.navn = navn.value.trim() || gr.navn; scenario.lagre(); tegnPåNytt(); });
    const type = document.createElement("select");
    type.className = "liten-valg";
    for (const [id, ft] of Object.entries(FIENDETYPER)) { const o = document.createElement("option"); o.value = id; o.textContent = `${ft.ikon} ${ft.navn}`; type.append(o); }
    type.value = gr.type;
    type.addEventListener("change", () => {
      gr.type = type.value; const ft = FIENDETYPER[gr.type];
      gr.antall = Math.min(ft.maks, ft.antall); gr.avsitting = ft.avsitting ?? 0;
      scenario.lagre(); visScenario(); tegnPåNytt();
    });
    topp.append(navn, type, knapp("🗑", () => { scenario.fjern(gr.id); if (t?.id === gr.id) tilstand.sc.tegner = null; visScenario(); settHint(); tegnPåNytt(); }, "liten"));
    const rad = document.createElement("div"); rad.className = "sc-rad";
    const ft = FIENDETYPER[gr.type];
    const ant = document.createElement("span"); ant.className = "sc-tall"; ant.textContent = `${gr.antall}${ft.kjøretøy ? " stk" : ""}`;
    rad.append(knapp("−", () => { gr.antall = Math.max(1, gr.antall - 1); scenario.lagre(); visScenario(); }, "liten"), ant,
      knapp("+", () => { gr.antall = Math.min(ft.maks, gr.antall + 1); scenario.lagre(); visScenario(); }, "liten"));
    const tid = document.createElement("label"); tid.className = "sc-tid";
    tid.append("etter ");
    const ti = document.createElement("input"); ti.type = "number"; ti.min = "0"; ti.max = "3600"; ti.step = "5"; ti.className = "liten-tall"; ti.value = gr.tid;
    ti.addEventListener("change", () => { gr.tid = Math.max(0, +ti.value || 0); scenario.lagre(); });
    tid.append(ti, " s");
    rad.append(tid);
    if (ft.kjøretøy) {
      const av = document.createElement("label"); av.className = "sc-tid"; av.title = "Soldater som sitter av når kjøretøyet stopper";
      const ai = document.createElement("input"); ai.type = "number"; ai.min = "0"; ai.max = "10"; ai.className = "liten-tall"; ai.value = gr.avsitting ?? 0;
      ai.addEventListener("change", () => { gr.avsitting = Math.max(0, Math.min(10, +ai.value || 0)); scenario.lagre(); });
      av.append("🪖", ai);
      rad.append(av);
    }
    const tegn = document.createElement("div"); tegn.className = "sc-rad";
    const linjeKnapp = knapp(t?.id === gr.id && t.hva === "linje" ? "✏ Tegner …" : gr.linje ? "✏ Ny startlinje" : "✏ Startlinje", () => scTegn(gr, "linje"), `liten${t?.id === gr.id && t.hva === "linje" ? " aktiv" : ""}`);
    const ruteAktiv = t?.id === gr.id && t.hva === "rute";
    const ruteKnapp = knapp(ruteAktiv ? `✓ Ferdig (${gr.rute.length} pkt)` : gr.rute.length ? `〰 Rute (${gr.rute.length})` : "〰 Rute", () => (ruteAktiv ? scFerdig() : scTegn(gr, "rute")), `liten${ruteAktiv ? " aktiv" : ""}`);
    ruteKnapp.title = "Trykk punkt for punkt der gruppa skal gå (i bildet eller i kartet ovenfra)";
    tegn.append(linjeKnapp, ruteKnapp);
    if (gr.rute.length) tegn.append(knapp("✕ rute", () => { gr.rute = []; scenario.lagre(); visScenario(); tegnPåNytt(); }, "liten"));
    const info = document.createElement("small"); info.className = "sc-info";
    if (gr.linje) { const m = midt(gr.linje); info.textContent = `Starter kl. ${Perspektiv.klokke(Math.atan2(m.x, m.z) / RAD)}, ca. ${Math.round(Math.hypot(m.x, m.z) / 10) * 10} m${gr.rute.length ? `, går ${gr.rute.length} punkt` : ", rykker mot deg"}`; }
    else info.textContent = "Mangler startlinje";
    li.append(topp, rad, tegn, info);
    ol.append(li);
  }
  tegnKart();
}
function scTegn(gr, hva) {
  const t = tilstand.sc.tegner;
  tilstand.sc.linjeA = null;
  tilstand.sc.tegner = t?.id === gr.id && t.hva === hva ? null : { id: gr.id, hva };
  if (tilstand.sc.tegner && hva === "rute" && !gr.linje) { visHint("Tegn startlinja først", 2000); tilstand.sc.tegner = { id: gr.id, hva: "linje" }; }
  visScenario(); settHint(); tegnPåNytt();
}
function scFerdig() { tilstand.sc.tegner = null; scenario.lagre(); visScenario(); settHint(); tegnPåNytt(); }
$("#sc-ny").addEventListener("click", () => {
  const gr = scenario.nyGruppe("infanteri");
  tilstand.sc.tegner = { id: gr.id, hva: "linje" };
  visScenario(); settHint(); tegnPåNytt();
});
/** Oppsett: vanlig kart (Kartverket) med egen stilling og grunnpunkter – for å tegne startlinjer og ruter. */
function settScenarioKart(på) {
  if (på && !kartoppsett.klar) { visHint("Kartet trenger kamerasted og retning (Kalibrer ①) – bruker skissen i stedet", 2800); settSkisse(true); return; }
  tilstand.sc.kart = på; tilstand.sc.linjeA = null;
  if (på && tilstand.skisse.på) settSkisse(false);
  $("#sc-kart").classList.toggle("aktiv", på);
  $("#sc-kart").textContent = på ? "📷 Tilbake til bildet" : "🗺 Kart";
  oppdaterSceneknapper(); oppdaterKart(); settHint(); tegnPåNytt();
}
$("#sc-kart").addEventListener("click", () => settScenarioKart(!tilstand.sc.kart));
/** Trykk i kartet under Oppsett: startlinje (to trykk: start og slutt) eller rutepunkt. */
function scenarioKartTrykk(lat, lon) {
  const t = tilstand.sc.tegner, gr = scenario.finn(t?.id);
  if (!gr) { visHint("Velg «✏ Startlinje» eller «〰 Rute» på en gruppe først", 2000); return; }
  const q = kartoppsett.tilLokal(lat, lon), m = { x: q.x, z: q.z };
  if (m.z < 5) { visHint("Må ligge foran egen stilling", 1500); return; }
  if (t.hva === "linje") {
    if (!tilstand.sc.linjeA) { tilstand.sc.linjeA = m; settHint(); tegnKart(); return; }
    gr.linje = { a: tilstand.sc.linjeA, b: m };
    tilstand.sc.linjeA = null;
    linjeFerdig();
  } else { gr.rute.push(m); scenario.lagre(); visScenario(); }
  tegnKart();
}

/** Oppsett: trykk i bildet – startlinje (dra), rutepunkt, eller flytt utsnittet når det er zoomet. */
function oppsettNed(ev) {
  const t = tilstand.sc.tegner;
  if (ev.pointerType === "mouse" && ev.button === 2) { if (zoomAktiv()) startZoomDra(ev); return; }
  if (t?.hva === "linje") { startLinje(ev); return; }
  if (t?.hva === "rute") {
    const a = bakkepunkt(ev), gr = scenario.finn(t.id);
    if (!a) { visHint("Punktet må ligge på bakken", 1500); return; }
    gr.rute.push(a); scenario.lagre(); visScenario(); tegnPåNytt();
    return;
  }
  if (zoomAktiv()) startZoomDra(ev);
}
/** Oppsett i kartet ovenfra: dra startlinje, trykk rutepunkter. */
function skisseScenarioNed(ev, m) {
  const t = tilstand.sc.tegner, gr = scenario.finn(t?.id);
  if (!gr) { visHint("Velg «✏ Startlinje» eller «〰 Rute» på en gruppe først", 2000); return; }
  if (m.z < 5) { visHint("Må ligge foran egen stilling", 1500); return; }
  if (t.hva === "linje") {
    gr.linje = { a: { x: m.x, z: m.z }, b: { x: m.x, z: m.z } };
    lerret.setPointerCapture(ev.pointerId);
    skisseDra = { linje: gr.linje };
  } else { gr.rute.push({ x: m.x, z: m.z }); scenario.lagre(); visScenario(); }
  tegnPåNytt();
}

/** Ruta som bakkepunkter i bildet: [startlinjas midte, ...rute]. */
function scRutePunkter(gr) { return gr.linje ? [midt(gr.linje), ...gr.rute] : gr.rute; }
function tegnScenarioIBilde(v) {
  const { g, p, tilSkjerm } = v;
  for (const gr of scenario.grupper) {
    const aktiv = tilstand.sc.tegner?.id === gr.id;
    if (gr.linje) tegnStartlinje(v, gr.linje.a, gr.linje.b, aktiv);
    const pk = scRutePunkter(gr).map((q) => { const b = p.punkt(q.x, p.grunnY(q.x, q.z), q.z); return b ? tilSkjerm(b.x, b.y) : null; });
    if (pk.length >= 2) {
      g.save();
      g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 5; g.setLineDash([10, 7]);
      g.beginPath(); let på = false;
      for (const q of pk) { if (!q) { på = false; continue; } på ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); på = true; }
      g.stroke(); g.strokeStyle = scFarge(gr); g.lineWidth = 2.5; g.stroke(); g.setLineDash([]);
      const [a, b] = pk.slice(-2);
      if (a && b) pil(g, a, b, scFarge(gr));
      g.restore();
    }
    if (gr.linje) {
      const m = midt(gr.linje), b = p.punkt(m.x, p.grunnY(m.x, m.z), m.z);
      if (b) { const q = tilSkjerm(b.x, b.y); merkelapp(`${FIENDETYPER[gr.type]?.ikon ?? ""} ${gr.navn} · ${gr.antall} · ${gr.tid} s`, q.x, q.y - 16, "center", 13); }
    }
  }
}
function pil(g, a, b, farge) {
  const v = Math.atan2(b.y - a.y, b.x - a.x), L = 12;
  g.fillStyle = farge; g.strokeStyle = "#000"; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(b.x, b.y);
  g.lineTo(b.x - L * Math.cos(v - 0.45), b.y - L * Math.sin(v - 0.45));
  g.lineTo(b.x - L * Math.cos(v + 0.45), b.y - L * Math.sin(v + 0.45));
  g.closePath(); g.fill(); g.stroke();
}
function tegnScenarioISkisse(S) {
  const { til } = S;
  for (const gr of scenario.grupper) {
    const f = scFarge(gr), aktiv = tilstand.sc.tegner?.id === gr.id;
    if (gr.linje) {
      const a = til(gr.linje.a.x, gr.linje.a.z), b = til(gr.linje.b.x, gr.linje.b.z);
      g.strokeStyle = "#000"; g.lineWidth = aktiv ? 7 : 6; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      g.strokeStyle = f; g.lineWidth = aktiv ? 4 : 3; g.stroke();
    }
    const pk = scRutePunkter(gr).map((q) => til(q.x, q.z));
    if (pk.length >= 2) {
      g.strokeStyle = f; g.lineWidth = 2.5; g.setLineDash([8, 6]);
      g.beginPath(); pk.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.stroke(); g.setLineDash([]);
      pil(g, pk.at(-2), pk.at(-1), f);
      for (const q of pk.slice(1)) { g.fillStyle = f; g.beginPath(); g.arc(q.x, q.y, 3.5, 0, Math.PI * 2); g.fill(); }
    }
    if (gr.linje) {
      const m = midt(gr.linje), q = til(m.x, m.z);
      g.fillStyle = "#111"; g.font = "700 13px system-ui"; g.textAlign = "center"; g.textBaseline = "bottom";
      g.fillText(`${FIENDETYPER[gr.type]?.ikon ?? ""} ${gr.navn} (${gr.tid} s)`, q.x, q.y - 6);
    }
  }
  g.textBaseline = "middle";
}

// Øv: start scenarioet, send en gruppe straks, eller fjern alt
function sendGruppe(gr) {
  if (!gr.linje) return;
  const ft = FIENDETYPER[gr.type];
  if (ft.kjøretøy) fiender.sendKjøretøy(gr.linje.a, gr.linje.b, gr.antall, { type: gr.type, rute: gr.rute, avsitting: gr.avsitting ?? ft.avsitting ?? 0 });
  else fiender.send(gr.linje.a, gr.linje.b, gr.antall, { type: gr.type, rute: gr.rute });
  const m = midt(gr.linje);
  leggTilLogg(formaterTid(performance.now() - buss.start),
    `Fiende: ${gr.navn} – ${gr.antall} ${ft.navn.toLowerCase()}, kl. ${Perspektiv.klokke(Math.atan2(m.x, m.z) / RAD)}, ca. ${Math.round(Math.hypot(m.x, m.z) / 10) * 10} m`, "fiende");
  oppdaterFiendeStatus(); tegnPåNytt();
}
function visScenarioØv() {
  const el = $("#sc-hurtig");
  el.replaceChildren();
  const klare = scenario.klare;
  for (const gr of klare) {
    const b = knapp(`${FIENDETYPER[gr.type]?.ikon ?? ""} ${gr.navn}`, () => sendGruppe(gr));
    b.title = `${gr.antall} ${typeNavn(gr.type).toLowerCase()} nå`;
    el.append(b);
  }
  $("#sc-start").disabled = !klare.length;
  $("#sc-øv-info").textContent = klare.length
    ? `Scenarioet har ${klare.length} gruppe${klare.length === 1 ? "" : "r"} (sist etter ${Math.max(...klare.map((g) => g.tid))} s). Endre det under Oppsett.`
    : "Ingen fiendegrupper er satt opp – lag dem under 3 Oppsett.";
  oppdaterFiendeStatus();
}
function oppdaterFiendeStatus() {
  const el = $("#fi-status");
  const k = fiender.kjøretøy.length, sc = scenario.kjører;
  el.hidden = !fiender.soldater.length && !k && !sc;
  const nede = fiender.antallHoldtNede();
  let t = `Fiender: ${fiender.antallLevende} i live · ${fiender.antallTruffet} truffet` + (nede ? ` · ${nede} holdt nede` : "");
  if (k) t += ` · kjøretøy: ${fiender.antallKjøretøy - fiender.antallKjøretøyUte} i kamp, ${fiender.antallKjøretøyUte} ute`;
  if (sc && !sc.ferdig) { const n = scenario.neste(performance.now()); if (n) t += ` · «${n.gruppe.navn}» om ${n.s} s`; }
  el.textContent = t;
}
$("#sc-start").addEventListener("click", () => {
  fiender.fjern();
  scenario.start(performance.now(), (gr) => sendGruppe(gr));
  leggTilLogg(formaterTid(performance.now() - buss.start), "Scenario startet", "fiende");
  if (lyd.init) lyd.init();
  oppdaterFiendeStatus(); tegnPåNytt();
});
setInterval(() => { if (tilstand.modus === "øv" && (scenario.kjører || fiender.soldater.length || fiender.kjøretøy.length)) oppdaterFiendeStatus(); }, 1000);
$("#fi-forstørr").addEventListener("change", (e) => { fiender.forstørr = e.target.checked; tegnPåNytt(); });
$("#fi-fjern").addEventListener("click", () => {
  fiender.fjern();
  scenario.stopp();
  våpen.skader.fjern();
  oppdaterFiendeStatus(); tegnPåNytt();
});

// Skytter: vanlig, eller «Aktiv skytter» som melder mål selv og leter videre etter «Mål bekjempet»
const SKYTTERMODUS_NØKKEL = "mgoy.skyttermodus";
function settSkyttermodus(m) {
  skytter.settAktiv(m === "aktiv");
  velg("#skyttermodus", m);
  try { localStorage.setItem(SKYTTERMODUS_NØKKEL, m); } catch {}
  $("#skyttermodus-info").textContent = m === "aktiv"
    ? "Aktiv skytter: ser han et mål, melder han det og skyter. Når du melder «Mål bekjempet», leter han straks etter flere i nærheten – ser han ingen, spør han deg."
    : "Vanlig: skytteren skyter på målene du anviser.";
}
// ---------------------------------------------------------------- logg + skytter
function leggTilLogg(tid, tekst, klasse = "") {
  const li = document.createElement("li");
  li.innerHTML = `<span class="tid"></span><span class="${klasse}"></span>`;
  li.children[0].textContent = tid;
  li.children[1].textContent = tekst;
  $("#logg").prepend(li);
}
buss.på("*", (_k, post) => {
  const l = loggLinje(post, doktrine);
  leggTilLogg(l.tid, l.tekst, l.gyldig ? "" : "ugyldig");
});

var skytter = new Skytter(buss, doktrine, {
  våpen,
  fiender,
  påLading: (opptatt, grunn) => {
    // MG-en lader eller bytter pipe: nr. 2 får opp HK416 og dekker til skytteren melder klar
    settRifle(opptatt);
    const hva = { tomt: "MG tom", lader: "MG lader om", pipe: "Pipebytte" }[grunn] ?? "MG ute";
    leggTilLogg(formaterTid(performance.now() - buss.start), opptatt ? `${hva} – nr. 2 dekker med HK416` : "MG klar – nr. 2 tar ned HK416", "fiende");
    if (opptatt) visHint(`${hva}! Du dekker med HK416: sikt med musa, venstreklikk for å skyte`, 4000);
  },
  påSvar: (tekst) => {
    leggTilLogg(formaterTid(performance.now() - buss.start), `Skytter: ${tekst}`, "svar");
    tilstand.boble = { tekst, til: performance.now() + 2500 };
    tegnPåNytt();
  },
});

for (const [id, navn] of [["vanlig", "Vanlig"], ["aktiv", "🎯 Aktiv skytter"]]) {
  const b = knapp(navn, () => settSkyttermodus(id));
  b.dataset.v = id;
  $("#skyttermodus").append(b);
}
settSkyttermodus((() => { try { return localStorage.getItem(SKYTTERMODUS_NØKKEL); } catch { return null; } })() === "aktiv" ? "aktiv" : "vanlig");

// Underlaget: tørt, normalt eller vått (styrer støv, farge og klumper i nedslagene)
const FUKT_NØKKEL = "mgoy.fuktighet";
function settFukt(f) {
  if (!FUKTIGHET[f]) f = "normal";
  settFuktighet(f);
  velg("#fuktighet", f);
  try { localStorage.setItem(FUKT_NØKKEL, f); } catch {}
  $("#fuktighet-info").textContent = FUKTIGHET[f].info;
}
for (const [id, F] of Object.entries(FUKTIGHET)) {
  const b = knapp(F.navn, () => settFukt(id));
  b.dataset.v = id;
  $("#fuktighet").append(b);
}
settFukt((() => { try { return localStorage.getItem(FUKT_NØKKEL); } catch { return null; } })());

// Fiendefigurer: 3D-modell (assets/figurer/soldat.glb) eller de tegnede figurene
const FIGUR_NØKKEL = "mgoy.figurer";
const testfigur = /[?&]testfigur/.test(location.search) || (() => { try { return localStorage.getItem("mgoy.testfigur") === "1"; } catch { return false; } })();
function visFigurvalg() {
  const f = fiender.figurer, på = fiender.bruk3D;
  velg("#figurvalg", på ? "3d" : "2d");
  $("#figurinfo").textContent = !f.klar
    ? "3D-modellen er ikke lagt inn ennå (assets/figurer/soldat.glb) – fiendene tegnes som før."
    : på ? `3D: ${f.fil.split("/").pop().split("?")[0]} med ${f.klippnavn.length} animasjoner. Små figurer langt unna tegnes som silhuetter.`
      : "Tegnede figurer (raskest).";
}
for (const [id, navn] of [["3d", "🧍 3D-modell"], ["2d", "Tegnet"]]) {
  const b = knapp(navn, () => {
    fiender.bruk3D = id === "3d";
    try { localStorage.setItem(FIGUR_NØKKEL, id); } catch {}
    visFigurvalg(); tegnPåNytt();
  });
  b.dataset.v = id;
  $("#figurvalg").append(b);
}
fiender.bruk3D = (() => { try { return localStorage.getItem(FIGUR_NØKKEL); } catch { return null; } })() !== "2d";
fiender.figurer.påKlar = () => { visFigurvalg(); tegnPåNytt(); };
visFigurvalg();
fiender.figurer.last(["assets/figurer/soldat.glb", ...(testfigur ? ["assets/figurer/testfigur.glb"] : [])])
  .then((ok) => { if (!ok && fiender.figurer.feil && !/404/.test(fiender.figurer.feil.message)) console.warn("3D-figurer:", fiender.figurer.feil); visFigurvalg(); });
forvarmPartikler();

$("#logg-eksport").addEventListener("click", () => {
  const blob = new Blob([eksporter(buss)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `mgoy-logg-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// Lyd må startes av et trykk (nettleserkrav).
document.addEventListener("pointerdown", () => lyd.init(), { capture: true });
function oppdaterLydknapp() {
  const b = $("#lyd");
  b.textContent = lyd.på ? "🔊" : "🔇";
  b.setAttribute("aria-label", lyd.på ? "Lyd på – trykk for å slå av" : "Lyd av – trykk for å slå på");
}
$("#lyd").addEventListener("click", () => { lyd.init(); lyd.settPå(!lyd.på); oppdaterLydknapp(); });
oppdaterLydknapp();

startForbedringer({ knapp: $("#forbedringer"), dialog: $("#fb-dialog") });

let lagretVåpen = "mg3";
try { lagretVåpen = localStorage.getItem(VÅPEN_NØKKEL) ?? "mg3"; } catch {}
settVåpen(lagretVåpen, false);

// Eksponer for feilsøking og en senere talemodul (som kaller buss.send(..., "tale")).
window.mgoy = { buss, terreng, doktrine, våpen, lyd, fiender, skytter, grunnpunkter, kartoppsett, vr };

settModus("terreng");
oppdaterFaner();
requestAnimationFrame(løkke);
