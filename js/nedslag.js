// Nedslag: det som skjer der kula treffer – på bakken eller i en vegg.
//
// Metoden: nedslaget regnes ut fra kulebanen (retning, fart og treffvinkel), underlaget/materialet og
// kulas energi, og består av fire lag som hvert følger enkel fysikk:
//   1. Utkast – partikler (jord, gress, snø, flis, glass …) i kastebaner med luftmotstand og tyngdekraft.
//      Flat treffvinkel (typisk MG på avstand: 1–5°) gir en smal «hanekam» som kastes framover i kulas
//      retning; bratt vinkel gir en krone rundt nedslaget. Treff i vegg kaster materialet tilbake mot oss.
//   2. Støv – noen myke skyer som skytes ut med utkastet, bremses fort, vokser, stiger litt og driver med
//      vinden (samme vind for hele økta) til de blekner.
//   3. Gnister – metall og stein: korte, lysende streker.
//   4. Merke – et mørkt arr i bakken (lenge synlig i snø) eller et varig skademerke i veggen (se Skademerker).
// Alt er deterministisk ut fra et frø, så det ikke flimrer mellom bildene.

const G = 9.81;

/** Vinden (m/s) i denne økta: x = mot høyre, z = bort fra oss. */
export const VIND = (() => { const a = Math.random() * Math.PI * 2, v = 0.6 + Math.random() * 2.6; return { x: Math.sin(a) * v, z: Math.cos(a) * v }; })();

// Materialer. farger = utkast, str = partikkelstørrelse (m), n = antall partikler ved energi 1, fart (m/s),
// luft = luftmotstand (1/s; lette ting bremses fort), støv = [sannsynlighet, farge, alfa, radius (m)],
// merke = skademerke {farge, kant, r (m)} (vegg) eller arr i bakken {farge, ms}.
export const MATERIALER = {
  // --- underlag (bakken) ---
  gress: { navn: "Gress", n: [6, 11], fart: [2.5, 6], farger: ["#4d5e2b", "#5d4a30", "#6f7f3e", "#3e3022"], str: [0.02, 0.05], luft: 2.2,
    støv: [0.55, "118,98,70", 0.26, 0.5], arr: { farge: "70,54,36", alfa: 0.35, ms: 5000 } },
  jord: { navn: "Jord", n: [10, 18], fart: [3, 8], farger: ["#3b2c1e", "#4d3a27", "#2e2418", "#5a4631"], str: [0.02, 0.06], luft: 1.4,
    støv: [0.85, "108,86,60", 0.34, 0.7], arr: { farge: "45,33,22", alfa: 0.45, ms: 7000 } },
  grus: { navn: "Grus", n: [9, 15], fart: [4, 10], farger: ["#8a8070", "#a59a7c", "#6e675b"], str: [0.015, 0.04], luft: 1.0,
    støv: [1, "186,174,146", 0.42, 0.9], gnister: 0.15, arr: { farge: "90,82,68", alfa: 0.3, ms: 4000 } },
  stein: { navn: "Stein/fjell", n: [4, 8], fart: [7, 14], farger: ["#8d8d86", "#5f5f5a", "#b0aea4"], str: [0.01, 0.03], luft: 0.8,
    støv: [0.8, "200,198,190", 0.3, 0.5], gnister: 0.6, arr: { farge: "220,220,214", alfa: 0.35, ms: 4000 } },
  snø: { navn: "Snø", n: [12, 20], fart: [2.5, 7], farger: ["#f4f6f8", "#e2e8ee", "#ffffff", "#8a7a64"], str: [0.02, 0.06], luft: 2.6,
    støv: [1, "242,246,250", 0.5, 0.9], arr: { farge: "95,80,62", alfa: 0.55, ms: 30000 } },
  vann: { navn: "Vann", n: [14, 24], fart: [3, 8], farger: ["#e8f0f4", "#cfdde6", "#ffffff"], str: [0.02, 0.05], luft: 1.2,
    støv: [0.3, "235,242,246", 0.2, 0.5], søyle: true },
  // --- vegger og dekning ---
  tre: { navn: "Tre (kledning, planker)", vegg: true, n: [5, 10], fart: [3, 8], farger: ["#c9a46a", "#a9804a", "#e2c48e", "#6b4a2a"], str: [0.02, 0.09], luft: 1.6, flis: true,
    støv: [0.4, "170,140,100", 0.22, 0.35], merke: { farge: "40,28,18", kant: "226,200,150", r: 0.06, splint: 0.14 } },
  mur: { navn: "Mur / puss / tegl", vegg: true, n: [8, 14], fart: [3, 9], farger: ["#b9b2a6", "#9c5a44", "#d8d2c6"], str: [0.01, 0.04], luft: 1.2,
    støv: [1, "196,180,165", 0.45, 0.7], merke: { farge: "70,58,50", kant: "235,228,215", r: 0.1 } },
  betong: { navn: "Betong", vegg: true, n: [6, 12], fart: [5, 11], farger: ["#a9a9a3", "#c9c9c2", "#7f7f7a"], str: [0.01, 0.035], luft: 1.0,
    støv: [1, "205,205,200", 0.42, 0.6], gnister: 0.25, merke: { farge: "95,95,92", kant: "232,232,228", r: 0.08 } },
  metall: { navn: "Metall / plåt", vegg: true, n: [2, 4], fart: [6, 12], farger: ["#8a8f94", "#5d6166"], str: [0.008, 0.02], luft: 0.8,
    støv: [0.15, "160,160,160", 0.15, 0.25], gnister: 1, merke: { farge: "25,25,28", kant: "205,210,215", r: 0.02 } },
  glass: { navn: "Glass / vindu", vegg: true, n: [10, 18], fart: [2, 6], farger: ["#e9f6ff", "#bfe0f2", "#ffffff"], str: [0.01, 0.04], luft: 1.0, glitter: true,
    støv: [0, "", 0, 0], merke: { farge: "20,24,30", kant: "240,248,255", r: 0.02, sprekk: 0.35 } },
  vegetasjon: { navn: "Busker / trær", vegg: true, n: [5, 10], fart: [1.5, 4], farger: ["#4f6b2e", "#3c5524", "#6b7f3a", "#7a5a32"], str: [0.02, 0.05], luft: 5, blad: true,
    støv: [0.2, "120,120,90", 0.15, 0.35] },
  voll: { navn: "Jordvoll / sandsekker", vegg: true, n: [10, 16], fart: [3, 7], farger: ["#4d3a27", "#6a5538", "#3b2c1e"], str: [0.02, 0.05], luft: 1.4,
    støv: [0.9, "120,98,70", 0.36, 0.6], merke: { farge: "50,38,26", kant: "120,98,70", r: 0.07 } },
};
export const VEGGMATERIALER = Object.entries(MATERIALER).filter(([, m]) => m.vegg).map(([id, m]) => ({ id, navn: m.navn }));

/** Klassifiser underlaget ut fra gjennomsnittsfargen {r, g, b} i bildet der kula slår ned. */
export function materialeFraFarge(c) {
  if (!c) return "gress";
  const { r, g, b } = c;
  const maks = Math.max(r, g, b), min = Math.min(r, g, b);
  const lys = (r + g + b) / 3, metning = maks ? (maks - min) / maks : 0;
  if (b > r + 12 && b >= g && lys > 60) return "vann";
  if (lys > 185 && metning < 0.14) return "snø";
  if (g > r * 1.05 && g > b * 1.15) return "gress";
  if (metning < 0.12) return lys > 95 ? "stein" : "jord";
  if (lys > 120 && r >= g && metning < 0.35) return "grus";
  if (r >= g && lys < 120) return "jord";
  return lys > 120 ? "grus" : "gress";
}

/** Kulas energi i forhold til 7,62 mm (styrer hvor kraftig nedslaget er). */
export function energiFor(kaliber = "") {
  if (/12,7|\.50/.test(kaliber)) return 2.6;
  if (/5,56/.test(kaliber)) return 0.6;
  return 1;
}

/**
 * Lag nedslaget. treff = {x, y, z, vel:{x,y,z}} (y = høyde over kamerastedets bakke), navn = materiale,
 * grunn = bakkens høyde der (m), vegg = true når kula traff en vegg/dekning (stående flate).
 */
export function lagNedslag(treff, navn, frø, { energi = 1, grunn = 0, vegg = false } = {}) {
  const M = MATERIALER[navn] ?? MATERIALER.gress;
  let s = Math.floor(frø * 2147483646) + 1;
  const tilf = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const mellom = ([a, b]) => a + tilf() * (b - a);
  const styrke = (0.6 + tilf() * 0.8) * Math.sqrt(energi);
  const v = treff.vel, vh = Math.hypot(v.x, v.z) || 1;
  const ψ = Math.atan2(v.x, v.z);                 // kulas retning sett ovenfra
  const α = Math.atan2(-v.y, vh);                 // treffvinkel mot det vannrette (rad, + = nedover)
  const fall = Math.max(0, treff.y - grunn);      // høyden over bakken (vegg)
  const partikler = [];
  const n = Math.round(mellom(M.n) * styrke * (M.søyle ? 1 : 1));
  for (let i = 0; i < n; i++) {
    let az, el, fart = mellom(M.fart) * (0.55 + 0.45 * styrke);
    if (vegg) {
      // Tilbake mot oss og ut til sidene; noe faller rett ned langs veggen
      az = ψ + Math.PI + (tilf() - 0.5) * 2.2;
      el = -0.3 + tilf() * 0.9;
      fart *= 0.7;
    } else if (M.søyle) {
      az = tilf() * Math.PI * 2; el = 1.2 + tilf() * 0.3;
    } else {
      // Flatt treff: smal kam framover. Bratt: krone rundt nedslaget.
      const bratt = Math.min(1, α / 0.6);
      const framover = tilf() < 0.85 - 0.5 * bratt;
      az = framover ? ψ + gaussLik(tilf) * (0.25 + 0.5 * bratt) : tilf() * Math.PI * 2;
      el = framover ? 0.25 + α * 1.5 + tilf() * (0.5 + 0.4 * bratt) : 0.7 + tilf() * 0.7;
      if (!framover) fart *= 0.6;
    }
    const h = fart * Math.cos(el), str = mellom(M.str);
    const p = { vx: h * Math.sin(az), vy: fart * Math.sin(el), vz: h * Math.cos(az), str,
      farge: M.farger[Math.floor(tilf() * M.farger.length)], k: M.luft * (0.6 + 0.8 * tilf()) * (0.03 / Math.max(0.01, str)) ** 0.5,
      lang: M.flis ? 2 + tilf() * 3 : 1, spinn: tilf() * 20, blad: !!M.blad, glitter: !!M.glitter && tilf() < 0.6 };
    p.tLand = landingstid(p, fall + 0.01);
    partikler.push(p);
  }
  // Støvskyer: første sky går med utkastet, de neste blir liggende og vokser
  const [ps, farge, alfa, radius] = M.støv;
  const skyer = [];
  if (farge && tilf() < ps * Math.min(1, 0.4 + styrke)) {
    const antall = 2 + Math.floor(tilf() * 3 + styrke);
    for (let i = 0; i < antall; i++) {
      const az = vegg ? ψ + Math.PI + (tilf() - 0.5) * 1.6 : ψ + (tilf() - 0.5) * (0.6 + Math.min(1, α / 0.6) * 2.5);
      const fart = (i === 0 ? 4 : 1 + tilf() * 3) * Math.sqrt(styrke);
      skyer.push({
        forsink: i * 0.03 + tilf() * 0.05, vx: Math.sin(az) * fart, vz: Math.cos(az) * fart,
        vy: (vegg ? 0.2 : 0.6 + tilf() * 0.8) * Math.sqrt(styrke),
        r0: radius * 0.25, r1: radius * (0.7 + 0.8 * tilf()) * Math.sqrt(styrke), farge,
        alfa: alfa * (0.6 + 0.6 * tilf()), levetid: 1.2 + tilf() * 1.6 + (navn === "snø" ? 0.8 : 0),
      });
    }
  }
  const gnister = [];
  if (M.gnister && tilf() < M.gnister) {
    const k = 3 + Math.floor(tilf() * 6 * Math.sqrt(energi));
    for (let i = 0; i < k; i++) {
      const az = vegg ? ψ + Math.PI + (tilf() - 0.5) * 2.4 : ψ + (tilf() - 0.5) * 1.2;
      const el = vegg ? (tilf() - 0.3) * 1.2 : 0.05 + tilf() * 0.5, fart = 15 + tilf() * 35;
      gnister.push({ vx: Math.cos(el) * Math.sin(az) * fart, vy: Math.sin(el) * fart, vz: Math.cos(el) * Math.cos(az) * fart, levetid: 0.08 + tilf() * 0.25 });
    }
  }
  const arr = !vegg && M.arr ? { ...M.arr, lengde: (0.25 + 0.5 * tilf()) * Math.sqrt(styrke) / Math.max(0.35, Math.sin(Math.max(α, 0.02)) * 4 + 0.35), ψ } : null;
  return { navn, partikler, skyer, gnister, arr, vegg, fall, søyle: M.søyle ? (0.5 + 0.7 * styrke) : 0,
    varighet: Math.max(2600, ...skyer.map((q) => (q.forsink + q.levetid) * 1000), ...partikler.map((q) => (q.tLand + 0.3) * 1000), arr?.ms ?? 0) };
}
const gaussLik = (tilf) => (tilf() + tilf() + tilf() - 1.5) / 0.5;

/** Posisjon (relativt til nedslaget) ved tid τ for en partikkel med lineær luftmotstand k. */
function partikkelPos(p, τ) {
  const k = p.k, e = 1 - Math.exp(-k * τ);
  return [p.vx / k * e, (p.vy + G / k) / k * e - G * τ / k, p.vz / k * e];
}
function landingstid(p, fall) {
  let t = 0.01;
  for (; t < 6; t += 0.01) if (partikkelPos(p, t)[1] <= -fall) break;
  return t;
}

// Myke «puffer» (radial gradient) for støv – én per farge, gjenbrukes
const puffer = new Map();
function puff(farge) {
  if (puffer.has(farge)) return puffer.get(farge);
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${farge},1)`); gr.addColorStop(0.45, `rgba(${farge},.7)`); gr.addColorStop(1, `rgba(${farge},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  puffer.set(farge, c);
  return c;
}

/**
 * Tegn nedslaget. proj(x, y, z) -> skjermpunkt (y relativt til treffhøyden), pxm(z) -> piksler per meter,
 * t = treffpunktet, alderMs = tid siden nedslaget.
 */
export function tegnNedslag(g, proj, pxm, t, ned, alderMs) {
  if (alderMs < 0 || alderMs > ned.varighet) return;
  const a = alderMs / 1000, k = pxm(t.z);
  // Arr i bakken: mørk flekk langs kulas retning, blekner sakte
  if (ned.arr && a < ned.arr.ms / 1000) {
    // Ellipse på bakken (lengde langs kulas retning, bredde på tvers), projisert punkt for punkt
    const f = Math.min(1, a / 0.08) * (1 - a / (ned.arr.ms / 1000)) ** 0.6;
    const l = ned.arr.lengde, w = 0.16 + l * 0.25, sψ = Math.sin(ned.arr.ψ), cψ = Math.cos(ned.arr.ψ);
    const pk = [];
    for (let i = 0; i < 12; i++) {
      const v = i / 12 * Math.PI * 2, u = (Math.cos(v) + 0.6) * l / 2, s = Math.sin(v) * w / 2;
      const q = proj(t.x + sψ * u + cψ * s, 0, t.z + cψ * u - sψ * s);
      if (q) pk.push(q);
    }
    if (pk.length > 3) {
      g.save();
      g.globalAlpha = ned.arr.alfa * f;
      g.fillStyle = `rgb(${ned.arr.farge})`;
      g.beginPath(); pk.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath(); g.fill();
      // Minst ett lite punkt, så arret synes også langt unna
      g.fillRect(pk[0].x - 0.5, pk[0].y - 0.5, 1, 1);
      g.restore();
    }
  }
  // Vannsøyle og ringer
  if (ned.søyle && a < 1.4) {
    const h = ned.søyle * Math.sin(Math.PI * Math.min(1, a / 0.9));
    const b = proj(t.x, 0, t.z), o = proj(t.x, h, t.z);
    if (b && o && a < 0.9) {
      const gr = g.createLinearGradient(b.x, b.y, o.x, o.y);
      gr.addColorStop(0, `rgba(240,246,250,${0.8 * (1 - a / 0.9)})`); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.strokeStyle = gr; g.lineWidth = Math.max(1.5, 0.14 * k); g.lineCap = "round";
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(o.x, o.y); g.stroke();
    }
    if (b) {
      const r = 0.2 + a * 1.6;
      g.strokeStyle = `rgba(235,242,248,${0.5 * (1 - a / 1.4)})`; g.lineWidth = 1;
      g.beginPath(); g.ellipse(b.x, b.y, Math.max(1, r * k), Math.max(0.5, r * k * 0.12), 0, 0, Math.PI * 2); g.stroke();
    }
  }
  // Støvskyer
  for (const sky of ned.skyer) {
    const τ = a - sky.forsink;
    if (τ <= 0 || τ > sky.levetid) continue;
    const v = τ / sky.levetid, kb = 3.5, e = (1 - Math.exp(-kb * τ)) / kb;
    const x = t.x + sky.vx * e + VIND.x * τ * 0.8, z = t.z + sky.vz * e + VIND.z * τ * 0.8;
    const r = sky.r0 + (sky.r1 - sky.r0) * (1 - Math.exp(-3 * τ)) + 0.15 * τ;
    const y = Math.max(r * 0.55 - ned.fall, sky.vy * e + 0.12 * τ);
    const q = proj(x, y, z);
    if (!q) continue;
    const rp = Math.max(1.4, r * pxm(Math.max(0.5, z)));
    g.globalAlpha = sky.alfa * Math.min(1, τ / 0.05) * (1 - v) ** 1.7;
    g.drawImage(puff(sky.farge), q.x - rp, q.y - rp * 0.85, rp * 2, rp * 1.7);
  }
  g.globalAlpha = 1;
  // Utkast i kastebaner
  g.lineCap = "round";
  for (const p of ned.partikler) {
    if (a > p.tLand + 0.35) continue;
    const τ = Math.min(a, p.tLand);
    const [x, y, z] = partikkelPos(p, τ);
    const [x0, y0, z0] = partikkelPos(p, Math.max(0, τ - 0.03 * p.lang));
    let fx = 0;
    if (p.blad) fx = Math.sin(τ * p.spinn) * 0.15; // blader flagrer
    const q = proj(t.x + x + fx, y, t.z + z), q0 = proj(t.x + x0, y0, t.z + z0);
    if (!q || !q0) continue;
    g.globalAlpha = a > p.tLand ? Math.max(0, 1 - (a - p.tLand) / 0.35) : 1;
    if (p.glitter && Math.sin(τ * p.spinn * 3) > 0.6) { g.strokeStyle = "#ffffff"; g.globalCompositeOperation = "lighter"; }
    else g.strokeStyle = p.farge;
    g.lineWidth = Math.max(0.9, Math.min(3.5, p.str * k));
    g.beginPath(); g.moveTo(q0.x, q0.y); g.lineTo(q.x + 0.01, q.y); g.stroke();
    g.globalCompositeOperation = "source-over";
  }
  g.globalAlpha = 1;
  // Gnister
  if (ned.gnister.length && a < 0.4) {
    g.save(); g.globalCompositeOperation = "lighter";
    for (const s of ned.gnister) {
      if (a > s.levetid) continue;
      const q = proj(t.x + s.vx * a, s.vy * a - 4.9 * a * a, t.z + s.vz * a);
      const q0 = proj(t.x + s.vx * Math.max(0, a - 0.015), s.vy * Math.max(0, a - 0.015), t.z + s.vz * Math.max(0, a - 0.015));
      if (!q || !q0) continue;
      const l = 1 - a / s.levetid;
      g.strokeStyle = `rgba(255,${200 + 55 * l | 0},${120 + 100 * l | 0},${l})`; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(q0.x, q0.y); g.lineTo(q.x, q.y); g.stroke();
    }
    // Kort blink i treffpunktet
    if (a < 0.05) {
      const q = proj(t.x, 0, t.z);
      if (q) { const r = Math.max(2, 0.12 * k); const gl = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r); gl.addColorStop(0, "rgba(255,240,200,.9)"); gl.addColorStop(1, "rgba(255,160,60,0)"); g.fillStyle = gl; g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.fill(); }
    }
    g.restore();
  }
}

// ------------------------------------------------------------------ skademerker i vegger
/**
 * Varige skademerker der kuler har truffet bygninger og dekning. Merkene ligger i 3D (x, y, z) og tegnes
 * gjennom perspektivet. Merker som ligger tett, gjør skaden større (planker som slås i stykker, puss som
 * faller av, vinduer som knuses).
 */
export class Skademerker {
  constructor(maks = 600) { this.liste = []; this.maks = maks; }
  legg(t, navn, frø, dekningId = null) {
    const M = MATERIALER[navn];
    if (!M?.merke) return;
    // Treff i nærheten forsterker hverandre
    let nabo = 0;
    for (const m of this.liste) if (Math.abs(m.x - t.x) < 0.4 && Math.abs(m.y - t.y) < 0.4 && Math.abs(m.z - t.z) < 0.6) nabo++;
    this.liste.push({ x: t.x, y: t.y, z: t.z, navn, frø, t0: performance.now(), nabo, dekningId, ψ: Math.atan2(t.vel.x, t.vel.z) });
    if (this.liste.length > this.maks) this.liste.shift();
  }
  fjern() { this.liste = []; }

  /** Tegn merkene (filter(m) -> true for dem som skal tegnes nå, for riktig dekning). */
  tegn(g, proj, pxm, filter = null) {
    for (const m of this.liste) {
      if (filter && !filter(m)) continue;
      const M = MATERIALER[m.navn], mk = M.merke, q = proj(m.x, m.y, m.z);
      if (!q) continue;
      const k = pxm(m.z);
      let s = Math.floor(m.frø * 2147483646) + 1;
      const tilf = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const vekst = 1 + Math.min(3, m.nabo * 0.35);
      const r = Math.max(0.7, mk.r * vekst * k);
      // Lys kant (avskallet puss, lys ved i flisene) og mørkt hull
      g.fillStyle = `rgba(${mk.kant},.85)`;
      g.beginPath();
      const hj = 7;
      for (let i = 0; i < hj; i++) {
        const v = i / hj * Math.PI * 2, rr = r * (1.3 + 0.7 * tilf());
        const x = q.x + Math.cos(v) * rr, y = q.y + Math.sin(v) * rr * 0.9;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.closePath(); g.fill();
      g.fillStyle = `rgba(${mk.farge},.95)`;
      g.beginPath(); g.arc(q.x, q.y, Math.max(0.5, r * 0.55), 0, Math.PI * 2); g.fill();
      if (mk.splint) { // treflis: lyse splinter langs plankene
        g.strokeStyle = `rgba(${mk.kant},.9)`; g.lineWidth = Math.max(0.6, 0.012 * k);
        for (let i = 0; i < 3; i++) {
          const l = mk.splint * vekst * k * (0.5 + tilf()), v = (tilf() - 0.5) * 0.5;
          g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(q.x + Math.cos(v) * l * (tilf() < 0.5 ? -1 : 1), q.y + Math.sin(v) * l * 0.3); g.stroke();
        }
      }
      if (mk.sprekk) { // glass: stjernesprekk
        g.strokeStyle = "rgba(240,248,255,.8)"; g.lineWidth = 0.8;
        const l = mk.sprekk * vekst * k;
        for (let i = 0; i < 6; i++) {
          const v = tilf() * Math.PI * 2, ll = l * (0.4 + tilf() * 0.6);
          g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(q.x + Math.cos(v) * ll, q.y + Math.sin(v) * ll); g.stroke();
        }
        g.beginPath(); g.arc(q.x, q.y, l * 0.35, 0, Math.PI * 2); g.stroke();
      }
    }
  }
}
