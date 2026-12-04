// UI: faner, scenetegning, kalibrering og knappepanel. Inngangsmodul.
import { Terreng, Perspektiv } from "./terreng.js";
import { Kommandobuss } from "./kommandoer.js";
import { Skytter } from "./skytter.js";
import { loggLinje, eksporter, formaterTid } from "./aar.js";
import { Lyd } from "./lyd.js";
import { Vapen } from "./vapen.js";
import { startForbedringer } from "./forbedringer.js";
import { Fiender, tegnStartlinje } from "./fiender.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const doktrine = await (await fetch("data/doktrine.json")).json();
const buss = new Kommandobuss(doktrine);
const terreng = new Terreng();
const lyd = new Lyd();
const våpen = new Vapen({ perspektiv: () => terreng.perspektiv, lyd });
const fiender = new Fiender({
  lyd,
  påTreff: (_s, igjen) => {
    leggTilLogg(formaterTid(performance.now() - buss.start), `Treff – soldat nede (${igjen} igjen)`, "fiende");
    oppdaterFiendeStatus();
  },
});

const tilstand = {
  modus: "terreng",
  kalSteg: "horisont",
  refAvstand: 300,
  testpunkt: null,      // {x, y} i bildepiksler
  visLinjer: true,
  mm: { retning: 12, avstand: doktrine.målmelding.avstand.standard, hva: doktrine.målmelding.måltyper[0].id },
  boble: null,          // {tekst, til}
  fiende: { antall: 4, linje: null, tegner: false }, // linje: {a:{x,z}, b:{x,z}} i meter på bakken
};

// ---------------------------------------------------------------- canvas/visning
const lerret = $("#scene");
const g = lerret.getContext("2d");
let vis = { s: 1, ox: 0, oy: 0, b: 0, h: 0 }; // bilde -> CSS-piksler
let skitten = true;
const tegnPåNytt = () => { skitten = true; };

function tilpassStørrelse() {
  const r = lerret.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  lerret.width = Math.round(r.width * dpr);
  lerret.height = Math.round(r.height * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  vis.b = r.width; vis.h = r.height;
  if (terreng.bilde) {
    const { width: iw, height: ih } = terreng.bilde;
    vis.s = Math.min(r.width / iw, r.height / ih);
    vis.ox = (r.width - iw * vis.s) / 2;
    vis.oy = (r.height - ih * vis.s) / 2;
  }
  tegnPåNytt();
}
new ResizeObserver(tilpassStørrelse).observe(lerret);

const tilSkjerm = (x, y) => ({ x: vis.ox + x * vis.s, y: vis.oy + y * vis.s });
const tilBildekoord = (ev) => {
  const r = lerret.getBoundingClientRect();
  return { x: (ev.clientX - r.left - vis.ox) / vis.s, y: (ev.clientY - r.top - vis.oy) / vis.s };
};

function løkke() {
  const nå = performance.now();
  if (våpen.oppdater(nå)) skitten = true;
  if (fiender.oppdater(nå, våpen.skudd)) skitten = true;
  if (tilstand.boble && performance.now() > tilstand.boble.til) { tilstand.boble = null; skitten = true; }
  if (skitten) { skitten = false; tegn(); }
  requestAnimationFrame(løkke);
}

function tegn() {
  g.fillStyle = "#111";
  g.fillRect(0, 0, vis.b, vis.h);
  if (!terreng.bilde) {
    g.fillStyle = "#bbb"; g.font = "600 22px system-ui"; g.textAlign = "center";
    g.fillText("Velg et terrengbilde i panelet →", vis.b / 2, vis.h / 2);
    return;
  }
  const p = terreng.perspektiv;
  g.drawImage(terreng.bilde, vis.ox, vis.oy, terreng.bilde.width * vis.s, terreng.bilde.height * vis.s);

  g.save();
  g.beginPath();
  g.rect(vis.ox, vis.oy, terreng.bilde.width * vis.s, terreng.bilde.height * vis.s);
  g.clip();

  if (tilstand.modus === "kalibrer") {
    if (tilstand.visLinjer && p.kalibrert) tegnRutenett(p);
    tegnHorisont(p);
    if (p.ref) tegnRefpunkt(p);
    if (tilstand.kalSteg === "kontroll" && tilstand.testpunkt) tegnTestpunkt(p);
  }
  if (tilstand.modus === "øv" && p.kalibrert) {
    const v = { g, p, tilSkjerm, s: vis.s, nå: performance.now() };
    const fl = tilstand.fiende.linje;
    if (fl && (tilstand.fiende.tegner || !fiender.soldater.length)) tegnStartlinje(v, fl.a, fl.b, tilstand.fiende.tegner);
    fiender.tegn(v);
    våpen.tegnScene(v);
    våpen.tegnVåpen(v);
  }
  g.restore();

  if (tilstand.boble) tegnBoble(tilstand.boble.tekst);
}

function tegnHorisont(p) {
  const y = tilSkjerm(0, p.horisontY).y;
  const aktiv = tilstand.kalSteg === "horisont";
  g.strokeStyle = "#000"; g.lineWidth = aktiv ? 7 : 5;
  g.beginPath(); g.moveTo(vis.ox, y); g.lineTo(vis.b - vis.ox, y); g.stroke();
  g.strokeStyle = "#ffd400"; g.lineWidth = aktiv ? 3 : 2;
  g.setLineDash(aktiv ? [] : [12, 8]);
  g.stroke(); g.setLineDash([]);
  merkelapp("Horisont", vis.ox + 10, y - 8, "left");
}

function tegnRefpunkt(p) {
  const q = tilSkjerm(p.ref.x, p.ref.y);
  sikte(q.x, q.y, "#ffd400");
  merkelapp(`${p.ref.avstand} m`, q.x + 18, q.y - 14, "left");
}

function tegnRutenett(p) {
  g.lineWidth = 1.5;
  g.font = "600 14px system-ui";
  // Avstandslinjer (vannrette)
  let forrigeY = Infinity;
  for (const d of [50, 100, 150, 200, 300, 400, 500, 600, 800, 1000]) {
    const y = tilSkjerm(0, p.horisontY + p.k / d).y;
    if (y > vis.h - vis.oy || y < vis.oy) continue;
    if (forrigeY - y < 16) continue; // for tett mot horisonten – hopp over
    forrigeY = y;
    g.strokeStyle = "rgba(255,255,255,.55)";
    g.beginPath(); g.moveTo(vis.ox, y); g.lineTo(vis.b - vis.ox, y); g.stroke();
    merkelapp(`${d} m`, vis.b - vis.ox - 8, y - 4, "right", 14);
  }
  // Klokkeretninger (loddrette linjer – konstant retning på flat mark)
  const yTopp = tilSkjerm(0, p.horisontY).y;
  for (const kl of [9, 10, 11, 12, 1, 2, 3]) {
    const v = Perspektiv.vinkelForKlokke(kl);
    if (Math.abs(v) >= 89) continue;
    const x = tilSkjerm(p.xForVinkel(v), 0).x;
    if (x < vis.ox || x > vis.b - vis.ox) continue;
    g.strokeStyle = kl === 12 ? "rgba(255,212,0,.8)" : "rgba(255,255,255,.45)";
    g.setLineDash([6, 6]);
    g.beginPath(); g.moveTo(x, yTopp); g.lineTo(x, vis.h - vis.oy); g.stroke();
    g.setLineDash([]);
    merkelapp(`kl. ${kl}`, x, yTopp - 8, "center", 14);
  }
}

function tegnTestpunkt(p) {
  const { x, y } = tilstand.testpunkt;
  const b = p.tilBakke(x, y);
  const q = tilSkjerm(x, y);
  if (!b) { sikte(q.x, q.y, "#ff5050"); merkelapp("Over horisonten", q.x + 18, q.y - 14, "left"); return; }
  // Målskive 1 × 1,8 m, skalert etter avstand
  const m = p.skala(b.avstand) * vis.s;
  const bb = 1 * m, hh = 1.8 * m;
  g.fillStyle = "#e8dcb5"; g.strokeStyle = "#000"; g.lineWidth = 1;
  g.fillRect(q.x - bb / 2, q.y - hh, bb, hh); g.strokeRect(q.x - bb / 2, q.y - hh, bb, hh);
  g.fillStyle = "#000";
  g.beginPath(); g.arc(q.x, q.y - hh * 0.62, Math.max(1, bb * 0.18), 0, Math.PI * 2); g.fill();
  sikte(q.x, q.y, "#00e5ff");
  const kl = Perspektiv.klokke(p.vinkelForX(x));
  const side = Math.round(b.sideavvik);
  merkelapp(`${Math.round(b.avstand)} m · kl. ${kl} · ${side === 0 ? "midt" : `${Math.abs(side)} m ${side < 0 ? "venstre" : "høyre"}`}`, q.x + 18, q.y + 26, "left");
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

// Skytteren ligger til høyre for nr. 2, utenfor bildet – boblen vises i høyre kant.
function tegnBoble(tekst) {
  tekst = `Skytter: ${tekst}`;
  g.font = "700 20px system-ui"; g.textAlign = "center"; g.textBaseline = "middle";
  const b = g.measureText(tekst).width + 28, h = 40;
  const høyreKant = Math.min(vis.b, vis.b - vis.ox) - 12;
  const x = høyreKant - b / 2, y = Math.max(vis.oy, 0) + 34;
  g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 3;
  g.beginPath(); g.roundRect(x - b / 2, y - h / 2, b, h, 10); g.fill(); g.stroke();
  g.fillStyle = "#000"; g.fillText(tekst, x, y);
}

// ---------------------------------------------------------------- pekerhendelser
let drar = false;
lerret.addEventListener("pointerdown", (ev) => {
  if (!terreng.bilde) return;
  if (tilstand.modus === "øv") { if (tilstand.fiende.tegner) startLinje(ev); return; }
  if (tilstand.modus !== "kalibrer") return;
  lerret.setPointerCapture(ev.pointerId);
  drar = true;
  håndterPeker(ev, true);
});
lerret.addEventListener("pointermove", (ev) => { if (drar) håndterPeker(ev, false); if (linjeDrar) flyttLinje(ev); });
const slipp = () => { if (linjeDrar) { avsluttLinje(); return; } if (drar) { drar = false; terreng.perspektiv.lagre(terreng.bildeId); oppdaterKalStatus(); } };
lerret.addEventListener("pointerup", slipp);
lerret.addEventListener("pointercancel", slipp);

function håndterPeker(ev, første) {
  const p = terreng.perspektiv;
  const b = tilBildekoord(ev);
  b.x = Math.max(0, Math.min(p.bredde, b.x));
  b.y = Math.max(0, Math.min(p.høyde, b.y));
  switch (tilstand.kalSteg) {
    case "horisont":
      p.horisontY = b.y;
      break;
    case "ref":
      if (b.y <= p.horisontY + 2) { if (første) visHint("Punktet må være under horisonten", 1800); return; }
      p.ref = { x: b.x, y: b.y, avstand: tilstand.refAvstand };
      break;
    case "kontroll":
      tilstand.testpunkt = b;
      break;
  }
  oppdaterKalStatus();
  tegnPåNytt();
}

// Startlinje for fiender (Øv-modus): trykk og dra på bakken.
let linjeDrar = false;
function bakkepunkt(ev) {
  const b = tilBildekoord(ev), r = terreng.perspektiv.tilBakke(b.x, b.y);
  return r && r.avstand <= 2500 ? { x: r.sideavvik, z: r.avstand } : null;
}
function startLinje(ev) {
  const a = bakkepunkt(ev);
  if (!a) { visHint("Linja må ligge på bakken (under horisonten)", 1800); return; }
  lerret.setPointerCapture(ev.pointerId);
  linjeDrar = true;
  tilstand.fiende.linje = { a, b: a };
  tegnPåNytt();
}
function flyttLinje(ev) {
  const b = bakkepunkt(ev);
  if (b) { tilstand.fiende.linje.b = b; tegnPåNytt(); }
}
function avsluttLinje() {
  linjeDrar = false;
  settTegnFiendelinje(false);
  const { a, b } = tilstand.fiende.linje;
  const midt = Math.round(Math.hypot((a.x + b.x) / 2, (a.z + b.z) / 2));
  visHint(`Startlinje satt (ca. ${midt} m). Trykk «Send fiender».`, 2500);
  tegnPåNytt();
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
    horisont: "Dra for å plassere horisontlinja",
    ref: "Trykk på et punkt med kjent avstand",
    kontroll: "Trykk i bildet for å kontrollere avstand",
  };
  if (tilstand.modus === "øv" && tilstand.fiende.tegner) { visHint("Trykk og dra på bakken for å tegne startlinja"); return; }
  visHint(tilstand.modus === "kalibrer" && terreng.bilde ? h[tilstand.kalSteg] : "");
}

// ---------------------------------------------------------------- faner/modus
function settModus(m) {
  if (m !== "terreng" && !terreng.bilde) return;
  if (m === "øv" && !terreng.perspektiv.kalibrert) { m = "kalibrer"; }
  tilstand.modus = m;
  $$(".fane[data-modus]").forEach((f) => f.setAttribute("aria-selected", String(f.dataset.modus === m)));
  $$(".panel section").forEach((s) => s.classList.toggle("aktiv", s.dataset.panel === m));
  oppdaterFaner();
  settHint();
  tegnPåNytt();
}
function settKalSteg(steg) {
  if (steg === "kontroll" && !terreng.perspektiv.kalibrert) { visHint("Sett referansepunkt først", 1800); steg = "ref"; }
  tilstand.kalSteg = steg;
  $$("[data-steg]").forEach((b) => b.classList.toggle("valgt", b.dataset.steg === steg));
  $$("[data-stegpanel]").forEach((p) => p.classList.toggle("aktiv", p.dataset.stegpanel === steg));
  settHint();
  tegnPåNytt();
}
function oppdaterFaner() {
  const harBilde = !!terreng.bilde;
  $('.fane[data-modus="kalibrer"]').disabled = !harBilde;
  $('.fane[data-modus="øv"]').disabled = !(harBilde && terreng.perspektiv.kalibrert);
}
$$(".fane[data-modus]").forEach((f) => f.addEventListener("click", () => settModus(f.dataset.modus)));
$$("[data-steg]").forEach((b) => b.addEventListener("click", () => settKalSteg(b.dataset.steg)));
$$("[data-gå-steg]").forEach((b) => b.addEventListener("click", () => settKalSteg(b.dataset.gåSteg)));
$$("[data-modus-gå]").forEach((b) => b.addEventListener("click", () => settModus(b.dataset.modusGå)));

// ---------------------------------------------------------------- terreng-panel
function nyttTerreng() {
  tilstand.testpunkt = null;
  tilpassStørrelse();
  synkKalKontroller();
  oppdaterKalStatus();
  settModus("kalibrer");
  settKalSteg(terreng.perspektiv.kalibrert ? "kontroll" : "horisont");
}
async function fraFil(ev) {
  const fil = ev.target.files?.[0];
  ev.target.value = "";
  if (!fil) return;
  try { await terreng.lastFil(fil); nyttTerreng(); }
  catch (e) { console.error(e); visHint("Klarte ikke å lese bildet", 2500); }
}
$("#kamera").addEventListener("change", fraFil);
$("#opplasting").addEventListener("change", fraFil);
$("#demo").addEventListener("click", () => { terreng.lastDemo(); nyttTerreng(); });

// ---------------------------------------------------------------- kalibrer-panel
const AVST = doktrine.målmelding.avstand;
const begrens = (v) => Math.max(AVST.min, Math.min(AVST.maks, v));

function settRefAvstand(v) {
  tilstand.refAvstand = begrens(v);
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
  p.horisontY = Math.max(0, Math.min(p.høyde, p.horisontY + dy / vis.s));
  p.lagre(terreng.bildeId); oppdaterKalStatus(); tegnPåNytt();
}
$("#horisont-opp").addEventListener("click", () => flyttHorisont(-2));
$("#horisont-ned").addEventListener("click", () => flyttHorisont(2));

$("#fov").addEventListener("input", (e) => {
  terreng.perspektiv.fovGrader = +e.target.value;
  $("#fov-verdi").textContent = `${e.target.value}°`;
  terreng.perspektiv.lagre(terreng.bildeId);
  oppdaterKalStatus(); tegnPåNytt();
});
$("#vis-linjer").addEventListener("change", (e) => { tilstand.visLinjer = e.target.checked; tegnPåNytt(); });

function synkKalKontroller() {
  const p = terreng.perspektiv;
  $("#fov").value = p.fovGrader;
  $("#fov-verdi").textContent = `${p.fovGrader}°`;
  settRefAvstand(p.ref?.avstand ?? tilstand.refAvstand);
}

function oppdaterKalStatus() {
  const el = $("#kal-status"), p = terreng.perspektiv;
  oppdaterFaner();
  if (!p) { el.textContent = ""; return; }
  if (!p.ref) { el.className = "status"; el.textContent = "Ikke kalibrert ennå."; return; }
  if (!p.kalibrert) { el.className = "status adv"; el.textContent = "Referansepunktet ligger over horisonten – flytt det."; return; }
  const h = p.kamerahøyde;
  const fornuftig = h > 0.3 && h < 50; // liggende/stående (~0,3–2 m) eller stilling på høyde
  el.className = `status ${fornuftig ? "ok" : "adv"}`;
  el.innerHTML = `Kalibrert. Beregnet kamerahøyde: <b>${h.toFixed(2).replace(".", ",")} m</b>` +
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

for (const r of doktrine.korreksjon.retninger) {
  const b = knapp(r.tekst, () => buss.send({ type: "korreksjon", retning: r.id }));
  b.style.gridArea = r.id; $("#korr").append(b);
}
$("#korr").append(knapp("PÅ", () => buss.send({ type: "på" }), "på"));

for (const f of doktrine.fareord) $("#fare").append(knapp(f.tekst.toUpperCase(), () => buss.send({ type: "fare", ord: f.id }), "fare"));
$("#stans").addEventListener("click", () => buss.send({ type: "stans" }));

// ---------------------------------------------------------------- fiender
function settTegnFiendelinje(på) {
  tilstand.fiende.tegner = på;
  const b = $("#fi-tegn");
  b.classList.toggle("aktiv", på);
  b.textContent = på ? "✏ Tegn i bildet … (trykk for å avbryte)" : "✏ Tegn startlinje i bildet";
  settHint();
  tegnPåNytt();
}
function settFiendeAntall(n) {
  tilstand.fiende.antall = Math.max(1, Math.min(20, n));
  $("#fi-antall").textContent = tilstand.fiende.antall;
}
function oppdaterFiendeStatus() {
  const el = $("#fi-status");
  el.hidden = !fiender.soldater.length;
  el.textContent = `Fiender: ${fiender.antallLevende} i live · ${fiender.antallTruffet} truffet`;
}
$("#fi-tegn").addEventListener("click", () => settTegnFiendelinje(!tilstand.fiende.tegner));
$("#fi-minus").addEventListener("click", () => settFiendeAntall(tilstand.fiende.antall - 1));
$("#fi-pluss").addEventListener("click", () => settFiendeAntall(tilstand.fiende.antall + 1));
$("#fi-send").addEventListener("click", () => {
  const l = tilstand.fiende.linje;
  if (!l) { settTegnFiendelinje(true); visHint("Tegn startlinja først: trykk og dra på bakken", 2500); return; }
  fiender.send(l.a, l.b, tilstand.fiende.antall);
  const mx = (l.a.x + l.b.x) / 2, mz = (l.a.z + l.b.z) / 2;
  const kl = Perspektiv.klokke(Math.atan2(mx, mz) * 180 / Math.PI);
  leggTilLogg(formaterTid(performance.now() - buss.start),
    `Fiende: ${tilstand.fiende.antall} soldater dukker opp, kl. ${kl}, ca. ${Math.round(Math.hypot(mx, mz) / 10) * 10} m`, "fiende");
  oppdaterFiendeStatus();
  tegnPåNytt();
});
$("#fi-fjern").addEventListener("click", () => {
  fiender.fjern();
  tilstand.fiende.linje = null;
  settTegnFiendelinje(false);
  oppdaterFiendeStatus();
});
settFiendeAntall(tilstand.fiende.antall);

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

new Skytter(buss, doktrine, {
  våpen,
  påSvar: (tekst) => {
    leggTilLogg(formaterTid(performance.now() - buss.start), `Skytter: ${tekst}`, "svar");
    tilstand.boble = { tekst, til: performance.now() + 2500 };
    tegnPåNytt();
  },
});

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

// Eksponer for feilsøking og en senere talemodul (som kaller buss.send(..., "tale")).
window.mgoy = { buss, terreng, doktrine, våpen, lyd, fiender };

settModus("terreng");
oppdaterFaner();
requestAnimationFrame(løkke);
