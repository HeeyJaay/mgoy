// 84 mm-ammunisjon til Carl Gustaf: ballistikk, virkning og effekter (prosjektil i lufta, nedslag,
// røykteppe og lysgranat). UTKAST: tallene er typiske verdier fra åpne kilder og må kvalitetssikres.
//
// virkning.dødelig / undertrykk: radius (m) rundt nedslaget der soldater faller / blir holdt nede
// (en liggende soldat er vanskeligere å ramme: dødelig radius × 0,6).

export const AMMO = {
  heat751: {
    id: "heat751", navn: "HEAT 751", kort: "HEAT", beskrivelse: "Panservern (tandem), rakettassistert – opptil ca. 500 m",
    modell: "assets/modeller/cg/ammo_heat751", v0: 240, luftmotstand: 0.0004, rakett: true,
    sikteHøyde: 0.6, virkning: { dødelig: 3, undertrykk: 15 }, effekt: "heat",
  },
  hedp502: {
    id: "hedp502", navn: "HEDP 502", kort: "HEDP", beskrivelse: "Flerformål: panser, bygninger og personell – opptil ca. 1000 m",
    modell: "assets/modeller/cg/ammo_hedp502", v0: 230, luftmotstand: 0.0005,
    sikteHøyde: 0.5, virkning: { dødelig: 6, undertrykk: 22 }, effekt: "hedp",
  },
  he441: {
    id: "he441", navn: "HE 441B", kort: "HE", beskrivelse: "Spreng mot personell i åpent lende – opptil ca. 1250 m",
    modell: "assets/modeller/cg/ammo_he441", v0: 240, luftmotstand: 0.0005,
    sikteHøyde: 0, virkning: { dødelig: 12, undertrykk: 35 }, effekt: "he",
  },
  smoke469: {
    id: "smoke469", navn: "Røyk 469C", kort: "Røyk", beskrivelse: "Røykteppe som blender i ca. 45 s – opptil ca. 1300 m",
    modell: "assets/modeller/cg/ammo_smoke469", v0: 240, luftmotstand: 0.0005,
    sikteHøyde: 0, virkning: { dødelig: 0, undertrykk: 8 }, effekt: "røyk",
  },
  illum545: {
    id: "illum545", navn: "Lys 545C", kort: "Lys", beskrivelse: "Lysgranat under fallskjerm, ca. 30 s – opptil ca. 2300 m",
    modell: "assets/modeller/cg/ammo_illum545", v0: 260, luftmotstand: 0.0005,
    sikteHøyde: 0, virkning: { dødelig: 0, undertrykk: 0 }, effekt: "lys",
  },
};

/** Hvor lenge effekten varer (ms) etter nedslag. */
export function effektVarighet(effekt) {
  return { heat: 3500, hedp: 4000, he: 6000, røyk: 50000, lys: 36000 }[effekt] ?? 3000;
}

/** Prosjektilet i lufta: mørk prikk, rakettflamme (HEAT) og en svak røykstripe. */
export function tegnGranatIFlukt(g, proj, pxm, sk, posVed, τ) {
  const slutt = sk.bane.treff?.t ?? Infinity;
  if (τ < 0 || τ > slutt) return;
  const p = posVed(sk.bane.punkter, τ);
  const q = proj(p.x, p.y, p.z);
  if (!q) return;
  const k = pxm(p.z);
  // Røykstripe bak prosjektilet
  g.save();
  g.lineCap = "round";
  for (let i = 1; i <= 6; i++) {
    const t0 = Math.max(0, τ - i * 0.05), a = posVed(sk.bane.punkter, t0);
    if (a.s < 4) continue; // ikke rett foran kameraet (der ville røyken blitt et stort, lyst felt)
    const qa = proj(a.x, a.y + i * 0.03, a.z);
    if (!qa) continue;
    g.fillStyle = `rgba(200,200,195,${0.12 * (1 - i / 7)})`;
    g.beginPath(); g.arc(qa.x, qa.y, Math.min(25, Math.max(1, (0.08 + i * 0.05) * pxm(a.z))), 0, Math.PI * 2); g.fill();
  }
  // Rakettmotor (HEAT 751): lyser fra ca. 15 m til ca. 1,2 s
  if (sk.ammo?.rakett && τ > 0.06 && τ < 1.2) {
    g.globalCompositeOperation = "lighter";
    const r = Math.max(3, 0.25 * k);
    const gr = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
    gr.addColorStop(0, "rgba(255,240,200,1)"); gr.addColorStop(0.4, "rgba(255,170,60,.8)"); gr.addColorStop(1, "rgba(255,90,0,0)");
    g.fillStyle = gr; g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = "source-over";
  }
  g.fillStyle = "#1a1a18";
  g.beginPath(); g.arc(q.x, q.y, Math.max(1.5, 0.042 * k), 0, Math.PI * 2); g.fill();
  g.restore();
}

/** Nedslaget: eksplosjon, røykteppe eller lysgranat. alderMs = tid siden nedslag. */
export function tegnGranatNedslag(g, proj, pxm, t, sk, alderMs) {
  const effekt = sk.ammo?.effekt;
  const a = alderMs / 1000, k = pxm(t.z), f = sk.frø;
  if (alderMs < 0 || alderMs > effektVarighet(effekt)) return;
  g.save();
  if (effekt === "røyk") tegnRøyk(g, proj, pxm, t, a, f);
  else if (effekt === "lys") tegnLys(g, proj, pxm, t, a, f);
  else tegnEksplosjon(g, proj, k, t, a, f, effekt === "he" ? 1.6 : effekt === "hedp" ? 1.2 : 0.9);
  g.restore();
}

function tegnEksplosjon(g, proj, k, t, a, f, styrke) {
  // Blink og ildkule de første ~120 ms
  if (a < 0.12) {
    const q = proj(t.x, 0.6 * styrke, t.z);
    if (q) {
      g.globalCompositeOperation = "lighter";
      const r = Math.max(4, 2.2 * styrke * k * (0.6 + a / 0.12 * 0.6));
      const gr = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
      gr.addColorStop(0, `rgba(255,250,220,${1 - a / 0.12})`); gr.addColorStop(0.35, `rgba(255,170,60,${0.85 * (1 - a / 0.12)})`); gr.addColorStop(1, "rgba(255,80,0,0)");
      g.fillStyle = gr; g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.fill();
      g.globalCompositeOperation = "source-over";
    }
  }
  // Jord og stein som kastes opp
  if (a < 0.9) {
    g.strokeStyle = `rgba(55,42,28,${0.9 * (1 - a / 0.9)})`; g.lineWidth = Math.max(1.2, 0.12 * k); g.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      const v = (f * 13 + i * 0.7) % 1 - 0.5, fart = (6 + ((i * 7 + f * 10) % 5)) * styrke, τ = Math.min(a, 0.9);
      const x = t.x + v * fart * τ * 0.8, y = Math.max(0, fart * τ - 4.9 * τ * τ), b = proj(t.x, 0, t.z), o = proj(x, y, t.z);
      if (!b || !o) continue;
      g.beginPath(); g.moveTo(o.x, o.y); g.lineTo(o.x + 0.5, o.y + 1); g.stroke();
    }
  }
  // Støv- og røyksøyle som stiger og driver
  const varighet = 3 + styrke * 1.6, v = Math.min(1, a / varighet);
  for (let j = 0; j < 5; j++) {
    const h = (0.5 + j * 0.9) * styrke * (0.4 + 0.6 * Math.sqrt(v)) + a * 0.6;
    const r = (0.8 + j * 0.25) * styrke * (0.5 + v * 1.2);
    const q = proj(t.x + a * 0.4 + ((f * 7 + j * 0.3) % 1 - 0.5), h, t.z);
    if (!q) continue;
    const mørk = j < 2 ? "70,60,48" : "105,100,92";
    g.fillStyle = `rgba(${mørk},${0.55 * Math.pow(1 - v, 1.3)})`;
    g.beginPath(); g.arc(q.x, q.y, Math.max(2, r * k), 0, Math.PI * 2); g.fill();
  }
}

function tegnRøyk(g, proj, pxm, t, a, f) {
  // Røykteppe: vokser til ca. 15 m bredde på 5 s, står i ca. 40 s, driver sakte og blekner
  const vekst = Math.min(1, a / 5), fade = a > 40 ? Math.max(0, 1 - (a - 40) / 10) : 1;
  for (let j = 0; j < 9; j++) {
    const ux = ((f * 11 + j * 0.37) % 1 - 0.5) * 14 * vekst + a * 0.35;
    const uz = ((f * 5 + j * 0.61) % 1 - 0.5) * 6 * vekst;
    const h = 1.2 + (j % 3) * 1.6 * vekst + a * 0.04;
    const r = (2 + (j % 4) * 0.8) * (0.3 + 0.7 * vekst);
    const q = proj(t.x + ux, h, t.z + uz);
    if (!q) continue;
    const rr = Math.max(3, r * pxm(t.z + uz));
    g.fillStyle = `rgba(232,232,228,${0.82 * fade})`;
    g.beginPath(); g.arc(q.x, q.y, rr, 0, Math.PI * 2); g.fill();
  }
}

function tegnLys(g, proj, pxm, t, a, f) {
  // Lysgranat: tennes ca. 180 m over nedslaget, faller ca. 3 m/s under fallskjerm i 30 s
  if (a > 33) return;
  const h = 180 - a * 3, x = t.x + a * 0.5, q = proj(x, h, t.z);
  if (!q) return;
  const styrke = a < 0.4 ? a / 0.4 : a > 30 ? Math.max(0, 1 - (a - 30) / 3) : 1;
  g.globalCompositeOperation = "lighter";
  const r = Math.max(8, 6 * pxm(t.z));
  const gr = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
  gr.addColorStop(0, `rgba(255,255,245,${styrke})`); gr.addColorStop(0.2, `rgba(255,250,220,${0.6 * styrke})`); gr.addColorStop(1, "rgba(255,240,200,0)");
  g.fillStyle = gr; g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = "source-over";
  // Røykstripe oppover etter lyset
  const o = proj(x - 0.5, h + 15, t.z);
  if (o) { g.strokeStyle = `rgba(220,220,215,${0.35 * styrke})`; g.lineWidth = 2; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(o.x, o.y); g.stroke(); }
}
