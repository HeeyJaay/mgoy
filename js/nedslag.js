// Nedslag: det som skjer der kula treffer – på bakken, i vann eller myr, i en vegg eller i busker og trær.
//
// Metoden: nedslaget regnes ut fra kulebanen (retning, fart og treffvinkel), underlaget/materialet,
// fuktigheten (Oppsett) og kulas energi, og består av lag som hvert følger enkel fysikk:
//   1. Utkast – partikler i kastebaner med luftmotstand og tyngdekraft. Mange små korn og få store; lette
//      korn bremses fort, klumper flyr lenger. Grus og stein spretter én gang før de blir liggende.
//      Flat treffvinkel (typisk MG på avstand: 1–5°) gir en smal «hanekam» som kastes framover i kulas
//      retning; bratt vinkel gir en krone rundt nedslaget. Treff i vegg kaster materialet tilbake mot oss.
//   2. Støv – skyer som skytes ut med utkastet, bremses fort, vokser, folder seg og løser seg opp (flipbok
//      fra partikler.js, med lys fra sola), og driver med vinden. Tørt underlag gir mye støv og et lavt slør
//      som blir hengende i flere sekunder; vått underlag gir mørke klumper og nesten ikke støv.
//   3. Vann og myr – søyler av dråper (høyere jo brattere treffet er), sprut framover, en krone, dis og ringer.
//   4. Busker og trær – blader som daler og flagrer med vinden, bark- og treflis.
//   5. Gnister – metall og stein: korte, lysende streker.
//   6. Merke – et mørkt arr i bakken (lenge synlig i snø) eller et varig skademerke i veggen (se Skademerker).
// Fargene hentes fra bildet der kula treffer og blandes med materialets egne farger, så nedslaget får samme
// farge og lysstyrke som underlaget i bildet. Langt unna blandes alt mot disen (luftperspektiv).
// Alt er deterministisk ut fra et frø, så det ikke flimrer mellom bildene.

const G = 9.81;

/** Vinden (m/s) i denne økta: x = mot høyre, z = bort fra oss. */
export const VIND = (() => { const a = Math.random() * Math.PI * 2, v = 0.6 + Math.random() * 2.6; return { x: Math.sin(a) * v, z: Math.cos(a) * v }; })();

/** Fuktighet i underlaget (velges i Oppsett). Gjelder jord, gress, grus, stein og voll. */
export const FUKTIGHET = {
  tørr: { navn: "☀ Tørt", info: "Tørt: mye lyst støv som henger igjen og driver med vinden i flere sekunder.",
    støv: 1.7, levetid: 1.9, str: 1.3, alfa: 1.2, lys: 1.08, klump: 0.5, slør: 0.9 },
  normal: { navn: "Normalt", info: "Normalt: litt støv som legger seg etter et par sekunder.",
    støv: 1, levetid: 1, str: 1, alfa: 1, lys: 1, klump: 1, slør: 0.25 },
  våt: { navn: "🌧 Vått", info: "Vått: mørke klumper og søle, nesten ikke støv – nedslagene er vanskeligere å se.",
    støv: 0.2, levetid: 0.55, str: 0.7, alfa: 0.55, lys: 0.66, klump: 1.8, slør: 0 },
};
let fukt = "normal";
export function settFuktighet(f) { if (FUKTIGHET[f]) fukt = f; }
export const fuktighet = () => fukt;

// Materialer. farger = utkast, str = partikkelstørrelse (m, min–maks), n = antall partikler ved energi 1, fart (m/s),
// luft = luftmotstand (1/s; lette ting bremses fort), støv = [sannsynlighet, farge, alfa, radius (m)],
// bilde = [andel av bildets farge i utkastet, i støvet], fukt = påvirkes av fuktigheten, klump = andel klumper,
// sprett = [hvor mye farten beholdes oppover, langs bakken], blad/bark = andel blader/barkflis,
// søyle = vann/myr (dråpesøyler), merke = skademerke {farge, kant, r (m)} (vegg) eller arr i bakken {farge, ms}.
export const MATERIALER = {
  // --- underlag (bakken) ---
  gress: { navn: "Gress", n: [7, 12], fart: [2.5, 6], farger: ["#4d5e2b", "#5d4a30", "#6f7f3e", "#3e3022"], str: [0.012, 0.05], luft: 2.2,
    bilde: [0.45, 0.18], fukt: true, klump: 0.08,
    støv: [0.8, "118,98,70", 0.26, 0.55], arr: { farge: "70,54,36", alfa: 0.35, ms: 5000 } },
  jord: { navn: "Jord", n: [12, 20], fart: [3, 8], farger: ["#3b2c1e", "#4d3a27", "#2e2418", "#5a4631"], str: [0.01, 0.06], luft: 1.4,
    bilde: [0.6, 0.5], fukt: true, klump: 0.12,
    støv: [1, "108,86,60", 0.36, 0.75], arr: { farge: "45,33,22", alfa: 0.45, ms: 7000 } },
  grus: { navn: "Grus", n: [10, 16], fart: [4, 10], farger: ["#8a8070", "#a59a7c", "#6e675b"], str: [0.008, 0.04], luft: 1.0,
    bilde: [0.65, 0.55], fukt: true, sprett: [0.32, 0.55],
    støv: [1, "186,174,146", 0.42, 0.9], gnister: 0.15, arr: { farge: "90,82,68", alfa: 0.3, ms: 4000 } },
  stein: { navn: "Stein/fjell", n: [5, 9], fart: [7, 14], farger: ["#8d8d86", "#5f5f5a", "#b0aea4"], str: [0.006, 0.03], luft: 0.8,
    bilde: [0.55, 0.45], fukt: true, sprett: [0.42, 0.6],
    støv: [0.9, "200,198,190", 0.3, 0.55], gnister: 0.6, arr: { farge: "220,220,214", alfa: 0.35, ms: 4000 } },
  snø: { navn: "Snø", n: [12, 20], fart: [2.5, 7], farger: ["#f4f6f8", "#e2e8ee", "#ffffff", "#8a7a64"], str: [0.01, 0.06], luft: 2.6,
    bilde: [0.45, 0.45], klump: 0.1,
    støv: [1, "242,246,250", 0.5, 0.9], arr: { farge: "95,80,62", alfa: 0.55, ms: 30000 } },
  vann: { navn: "Vann", n: [0, 0], fart: [3, 8], farger: ["#e8f0f4", "#cfdde6", "#ffffff"], str: [0.008, 0.03], luft: 0.7,
    bilde: [0.3, 0.25], søyle: 1,
    støv: [0.6, "235,242,246", 0.16, 0.45] },
  myr: { navn: "Myr", n: [5, 9], fart: [2.5, 6], farger: ["#2a2216", "#3a2f1e", "#1f1a12", "#4a3d27"], str: [0.015, 0.06], luft: 1.6,
    bilde: [0.35, 0.2], klump: 0.35, søyle: 0.55, dråpe: ["#4a4232", "#3b3424", "#5a5240"],
    støv: [0, "", 0, 0], arr: { farge: "30,24,16", alfa: 0.55, ms: 9000 } },
  // --- vegger og dekning ---
  tre: { navn: "Tre (kledning, planker)", vegg: true, n: [5, 10], fart: [3, 8], farger: ["#c9a46a", "#a9804a", "#e2c48e", "#6b4a2a"], str: [0.02, 0.09], luft: 1.6, flis: true,
    bilde: [0.3, 0.2],
    støv: [0.4, "170,140,100", 0.22, 0.35], merke: { farge: "40,28,18", kant: "226,200,150", r: 0.06, splint: 0.14 } },
  mur: { navn: "Mur / puss / tegl", vegg: true, n: [8, 14], fart: [3, 9], farger: ["#b9b2a6", "#9c5a44", "#d8d2c6"], str: [0.008, 0.04], luft: 1.2,
    bilde: [0.55, 0.45],
    støv: [1, "196,180,165", 0.45, 0.7], merke: { farge: "70,58,50", kant: "235,228,215", r: 0.1 } },
  betong: { navn: "Betong", vegg: true, n: [6, 12], fart: [5, 11], farger: ["#a9a9a3", "#c9c9c2", "#7f7f7a"], str: [0.008, 0.035], luft: 1.0,
    bilde: [0.55, 0.45],
    støv: [1, "205,205,200", 0.42, 0.6], gnister: 0.25, merke: { farge: "95,95,92", kant: "232,232,228", r: 0.08 } },
  metall: { navn: "Metall / plåt", vegg: true, n: [2, 4], fart: [6, 12], farger: ["#8a8f94", "#5d6166"], str: [0.008, 0.02], luft: 0.8,
    bilde: [0.3, 0.2],
    støv: [0.15, "160,160,160", 0.15, 0.25], gnister: 1, merke: { farge: "25,25,28", kant: "205,210,215", r: 0.02 } },
  glass: { navn: "Glass / vindu", vegg: true, n: [10, 18], fart: [2, 6], farger: ["#e9f6ff", "#bfe0f2", "#ffffff"], str: [0.01, 0.04], luft: 1.0, glitter: true,
    bilde: [0, 0],
    støv: [0, "", 0, 0], merke: { farge: "20,24,30", kant: "240,248,255", r: 0.02, sprekk: 0.35 } },
  vegetasjon: { navn: "Busker / trær", vegg: true, n: [12, 20], fart: [1.5, 4.5], farger: ["#4f6b2e", "#3c5524", "#6b7f3a", "#7a5a32"], str: [0.02, 0.05], luft: 5,
    bilde: [0.6, 0.3], blad: 0.6, bark: 0.22, barkfarger: ["#6b5238", "#c9a87a", "#4a3826", "#d8bf94"],
    støv: [0.35, "120,120,90", 0.15, 0.35] },
  voll: { navn: "Jordvoll / sandsekker", vegg: true, n: [10, 16], fart: [3, 7], farger: ["#4d3a27", "#6a5538", "#3b2c1e"], str: [0.01, 0.05], luft: 1.4,
    bilde: [0.55, 0.45], fukt: true, klump: 0.15,
    støv: [0.9, "120,98,70", 0.36, 0.6], merke: { farge: "50,38,26", kant: "120,98,70", r: 0.07 } },
};
export const VEGGMATERIALER = Object.entries(MATERIALER).filter(([, m]) => m.vegg).map(([id, m]) => ({ id, navn: m.navn }));

// Fargene som tall (0–255)
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
for (const M of Object.values(MATERIALER)) {
  M.rgb = M.farger.map(hex);
  M.støvRgb = M.støv[1] ? M.støv[1].split(",").map(Number) : null;
  if (M.barkfarger) M.barkRgb = M.barkfarger.map(hex);
  if (M.dråpe) M.dråpeRgb = M.dråpe.map(hex);
}
const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
const klamp = (v, a, b) => Math.max(a, Math.min(b, v));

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
 * grunn = bakkens høyde der (m), vegg = true når kula traff en vegg/dekning (stående flate),
 * farge = {r, g, b} i bildet der kula traff (eller null).
 */
export function lagNedslag(treff, navn, frø, { energi = 1, grunn = 0, vegg = false, farge = null } = {}) {
  const M = MATERIALER[navn] ?? MATERIALER.gress;
  const F = M.fukt && !vegg || navn === "voll" ? FUKTIGHET[fukt] : FUKTIGHET.normal;
  let s = Math.floor(frø * 2147483646) + 1;
  const tilf = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const mellom = ([a, b]) => a + tilf() * (b - a);
  const velg = (liste) => liste[Math.floor(tilf() * liste.length)];
  const styrke = (0.6 + tilf() * 0.8) * Math.sqrt(energi);
  const v = treff.vel, vh = Math.hypot(v.x, v.z) || 1;
  const ψ = Math.atan2(v.x, v.z);                 // kulas retning sett ovenfra
  const α = Math.atan2(-v.y, vh);                 // treffvinkel mot det vannrette (rad, + = nedover)
  const bratt = Math.min(1, α / 0.6);
  const fall = Math.max(0, treff.y - grunn);      // høyden over bakken (vegg)
  const bf = farge ? [farge.r, farge.g, farge.b] : null;

  // Farge: materialets farge med bildets lysstyrke, blandet med bildets farge (andel w)
  const tone = (base, w, lys = 1) => {
    if (!bf) return base.map((c) => klamp(c * lys, 0, 255));
    const e = klamp(Math.sqrt(lum(bf) / Math.max(8, lum(base))), 0.55, 1.6);
    return base.map((c, i) => klamp((c * e * (1 - w) + bf[i] * w) * lys, 0, 255));
  };
  // Støv er lysere og gråere enn flaten det kommer fra
  const støvfarge = () => {
    if (!M.støvRgb) return null;
    const c = tone(M.støvRgb, M.bilde[1], F.lys);
    const l = lum(c);
    return c.map((x) => klamp(x + (l - x) * 0.15 + (255 - x) * 0.08, 0, 255));
  };

  const partikler = [];
  const lag = (az, el, fart, str, type, c, k) => {
    const h = fart * Math.cos(el);
    const p = { vx: h * Math.sin(az), vy: fart * Math.sin(el), vz: h * Math.cos(az), str, type, c, k,
      lang: type === "flis" ? 2 + tilf() * 3 : 1, spinn: 4 + tilf() * 14, fase: tilf() * 6.28,
      glitter: !!M.glitter && tilf() < 0.6 };
    p.tLand = landingstid(p, fall + 0.01);
    p.tSlutt = p.tLand;
    if (M.sprett && !vegg && (type === "korn" || type === "klump") && p.tLand < 5.5) {
      // Spretter én gang: farten ved landing, snudd oppover og bremset
      const e = Math.exp(-p.k * p.tLand), [e0, f0] = M.sprett;
      const q = { vx: p.vx * e * f0, vy: -((p.vy + G / p.k) * e - G / p.k) * e0 * (0.6 + 0.8 * tilf()), vz: p.vz * e * f0, k: p.k };
      q.t = landingstid(q, 0.001);
      if (q.vy > 0.4) { p.s2 = q; p.l1 = partikkelPos(p, p.tLand); p.tSlutt = p.tLand + q.t; }
    }
    partikler.push(p);
    return p;
  };
  const luftFor = (str) => M.luft * (0.6 + 0.8 * tilf()) * (0.03 / Math.max(0.006, str)) ** 0.5;

  // --- 1. Utkast
  const n = Math.round(mellom(M.n) * styrke * (F.klump > 1 ? 0.85 : 1));
  for (let i = 0; i < n; i++) {
    let az, el, fart = mellom(M.fart) * (0.55 + 0.45 * styrke);
    if (vegg) {
      // Tilbake mot oss og ut til sidene; noe faller rett ned langs veggen
      az = ψ + Math.PI + (tilf() - 0.5) * 2.2;
      el = -0.3 + tilf() * 0.9;
      fart *= 0.7;
    } else {
      // Flatt treff: smal kam framover. Bratt: krone rundt nedslaget.
      const framover = tilf() < 0.85 - 0.5 * bratt;
      az = framover ? ψ + gaussLik(tilf) * (0.25 + 0.5 * bratt) : tilf() * Math.PI * 2;
      el = framover ? 0.25 + α * 1.5 + tilf() * (0.5 + 0.4 * bratt) : 0.7 + tilf() * 0.7;
      if (!framover) fart *= 0.6;
    }
    const u = tilf();
    if (M.blad && u < M.blad) {
      // Blad: daler sakte (stor luftmotstand) og flagrer
      const str = 0.03 + tilf() * 0.04;
      lag(az, 0.5 + tilf() * 0.9, fart * 0.8, str, "blad", tone(velg(M.rgb), M.bilde[0], 0.9 + 0.55 * tilf()), 7 + tilf() * 4);
    } else if (M.bark && u < M.blad + M.bark) {
      const str = 0.01 + tilf() * 0.03;
      lag(az, el, fart * 1.3, str, "flis", velg(M.barkRgb).map((c) => c * (bf ? klamp(Math.sqrt(lum(bf) / 110), 0.6, 1.3) : 1)), luftFor(str) * 0.8);
    } else if (M.klump && u < (M.blad ?? 0) + M.klump * F.klump) {
      // Klump: tung, flyr lenger og høyere
      const str = M.str[1] * (1.2 + tilf() * 1.6);
      lag(az, el + 0.15, fart * 0.75, str, "klump", tone(velg(M.rgb), M.bilde[0], F.lys * (0.75 + 0.25 * tilf())), luftFor(str) * 0.7);
    } else {
      // Korn: mange små, få store
      const str = M.str[0] * (M.str[1] / M.str[0]) ** (tilf() ** 2.2);
      lag(az, el, fart, str, M.flis ? "flis" : "korn", tone(velg(M.rgb), M.bilde[0], F.lys * (0.8 + 0.35 * tilf())), luftFor(str));
    }
  }

  // --- 3. Vann og myr: dråpesøyler, sprut framover og en krone
  if (M.søyle && !vegg) {
    const dråpe = () => M.dråpeRgb ? tone(velg(M.dråpeRgb), M.bilde[0]) : tone(velg(M.rgb), M.bilde[0], 1.05);
    const søyler = 1 + Math.floor(tilf() * 2 + styrke * 0.8);
    for (let j = 0; j < søyler; j++) {
      const hMaks = ((0.35 + tilf() * 0.75) * Math.sqrt(styrke) * (0.45 + 0.55 * bratt) + 0.15) * M.søyle;
      const vMaks = Math.sqrt(2 * G * hMaks);
      const az0 = ψ + (tilf() - 0.5) * 1.2, el0 = Math.PI / 2 - (1 - bratt) * 0.35 - tilf() * 0.15;
      const ant = 10 + Math.floor(tilf() * 14 * styrke);
      for (let i = 0; i < ant; i++) {
        const f = 0.2 + 0.8 * Math.sqrt(tilf());
        lag(az0 + (tilf() - 0.5) * 0.25, el0 + (tilf() - 0.5) * 0.08, vMaks * f, 0.008 + tilf() * 0.018, "dråpe", dråpe(), 0.3 + tilf() * 0.4).lang = 2.5;
      }
    }
    const sprut = Math.round((6 + tilf() * 10) * styrke * (1.2 - bratt));
    for (let i = 0; i < sprut; i++) lag(ψ + gaussLik(tilf) * 0.3, 0.15 + tilf() * 0.4, 3 + tilf() * 5, 0.005 + tilf() * 0.012, "dråpe", dråpe(), 0.8 + tilf() * 0.8);
    const krone = Math.round((8 + tilf() * 8) * Math.sqrt(styrke));
    for (let i = 0; i < krone; i++) lag(tilf() * Math.PI * 2, 0.6 + tilf() * 0.5, 1.5 + tilf() * 2, 0.006 + tilf() * 0.012, "dråpe", dråpe(), 0.5 + tilf() * 0.5);
  }

  // --- 2. Støvskyer: de første går med utkastet, de neste blir liggende, vokser og driver med vinden
  const [ps, , alfa, radius] = M.støv;
  const skyer = [];
  const sc = støvfarge();
  if (sc && tilf() < Math.min(1, ps * F.støv) * Math.min(1, 0.4 + styrke)) {
    const antall = Math.max(1, Math.round((3 + tilf() * 3 + styrke * 1.5) * Math.min(1.3, F.støv)));
    for (let i = 0; i < antall; i++) {
      const tidlig = i < 2;
      const az = vegg ? ψ + Math.PI + (tilf() - 0.5) * 1.6 : ψ + (tilf() - 0.5) * (0.6 + bratt * 2.5);
      const fart = (tidlig ? 4.5 : 1 + tilf() * 3) * Math.sqrt(styrke);
      const l = 0.92 + tilf() * 0.16;
      skyer.push({
        forsink: i * 0.03 + tilf() * 0.05, vx: Math.sin(az) * fart, vz: Math.cos(az) * fart,
        vy: (vegg ? 0.2 : (tidlig ? 2.5 + 3 * tilf() : 0.4 + 0.8 * tilf()) * (0.6 + 0.6 * bratt)) * Math.sqrt(styrke),
        r0: radius * (tidlig ? 0.15 : 0.25), r1: radius * (0.7 + 0.8 * tilf()) * Math.sqrt(styrke) * F.str * (tidlig ? 0.8 : 1),
        c: sc.map((x) => klamp(x * l, 0, 255)), alfa: alfa * (0.6 + 0.6 * tilf()) * F.alfa,
        levetid: Math.min(6.5, (1.2 + tilf() * 1.6) * F.levetid + (navn === "snø" ? 0.8 : 0)),
        variant: Math.floor(tilf() * 8), rot: (tilf() - 0.5) * (tidlig ? 0.6 : 6.28), spinn: (tilf() - 0.5) * 0.5,
        aspekt: tidlig ? 0.55 + tilf() * 0.2 : 1 + tilf() * 0.35,  // det første støvet er en søyle
        vekst: tidlig ? 7 : 3,
      });
    }
    // Slør: lavt, bredt og tynt støv som blir hengende (særlig når det er tørt)
    if (!vegg && tilf() < F.slør * ps) {
      skyer.push({
        forsink: 0.12 + tilf() * 0.1, vx: Math.sin(ψ) * 1.2, vz: Math.cos(ψ) * 1.2, vy: 0.15,
        r0: radius * 0.5, r1: radius * (1.6 + 1.2 * tilf()) * Math.sqrt(styrke) * F.str, c: sc, alfa: alfa * 0.45 * F.alfa,
        levetid: Math.min(6.5, (2.5 + 1.5 * tilf()) * F.levetid), variant: Math.floor(tilf() * 8), rot: 0, spinn: 0, aspekt: 2.2, slør: true, vekst: 1.5,
      });
    }
  }
  // --- 5. Gnister
  const gnister = [];
  if (M.gnister && tilf() < M.gnister) {
    const k = 3 + Math.floor(tilf() * 6 * Math.sqrt(energi));
    for (let i = 0; i < k; i++) {
      const az = vegg ? ψ + Math.PI + (tilf() - 0.5) * 2.4 : ψ + (tilf() - 0.5) * 1.2;
      const el = vegg ? (tilf() - 0.3) * 1.2 : 0.05 + tilf() * 0.5, fart = 15 + tilf() * 35;
      gnister.push({ vx: Math.cos(el) * Math.sin(az) * fart, vy: Math.sin(el) * fart, vz: Math.cos(el) * Math.cos(az) * fart, levetid: 0.08 + tilf() * 0.25 });
    }
  }
  // --- 6. Arr i bakken: mørkere utgave av bakken i bildet
  let arr = null;
  if (!vegg && M.arr) {
    const base = M.arr.farge.split(",").map(Number);
    const c = bf ? base.map((x, i) => (x + bf[i] * 0.55) / 2) : base;
    arr = { ...M.arr, farge: c.map((x) => Math.round(x * (F.lys < 1 ? 0.85 : 1))).join(","), alfa: M.arr.alfa * (F.lys < 1 ? 1.2 : 1),
      lengde: (0.25 + 0.5 * tilf()) * Math.sqrt(styrke) / Math.max(0.35, Math.sin(Math.max(α, 0.02)) * 4 + 0.35), ψ };
  }
  return { navn, partikler, skyer, gnister, arr, vegg, fall, ringer: !!M.søyle && !vegg, ringfarge: M.dråpe ? "70,62,48" : "235,242,248",
    varighet: Math.max(2600, ...skyer.map((q) => (q.forsink + q.levetid) * 1000), ...partikler.map((q) => (q.tSlutt + 0.35) * 1000), arr?.ms ?? 0) };
}
const gaussLik = (tilf) => (tilf() + tilf() + tilf() - 1.5) / 0.5;

/** Posisjon (relativt til nedslaget) ved tid τ for en partikkel med lineær luftmotstand k. */
function partikkelPos(p, τ) {
  const k = p.k, e = 1 - Math.exp(-k * τ);
  return [p.vx / k * e, (p.vy + G / k) / k * e - G * τ / k, p.vz / k * e];
}
/** Posisjon med ett sprett og vind (blader). */
function pos(p, τ) {
  let r;
  if (p.s2 && τ > p.tLand) {
    const q = partikkelPos(p.s2, Math.min(τ - p.tLand, p.s2.t));
    r = [p.l1[0] + q[0], p.l1[1] + q[1], p.l1[2] + q[2]];
  } else r = partikkelPos(p, Math.min(τ, p.tLand));
  if (p.type === "blad") {
    const d = Math.max(0, Math.min(τ, p.tLand) - 0.2);
    r[0] += Math.sin(τ * p.spinn * 0.5 + p.fase) * 0.12 * Math.min(1, d) + VIND.x * d * 0.6;
    r[2] += VIND.z * d * 0.6;
  }
  return r;
}
function landingstid(p, fall) {
  let t = 0.01;
  for (; t < 6; t += 0.01) if (partikkelPos(p, t)[1] <= -fall) break;
  return t;
}

/**
 * Tegn nedslaget. g = 2D-scenen (arr og ringer tegnes rett i den), T = partikkeltegneren (partikler.js),
 * proj(x, y, z) -> skjermpunkt (y relativt til treffhøyden), pxm(z) -> piksler per meter, t = treffpunktet,
 * alderMs = tid siden nedslaget, dis = {r, g, b} fargen like over horisonten (luftperspektiv) eller null.
 */
export function tegnNedslag(g, T, proj, pxm, t, ned, alderMs, dis = null) {
  if (alderMs < 0 || alderMs > ned.varighet) return;
  const a = alderMs / 1000, k = pxm(t.z), avst = Math.hypot(t.x, t.z);
  // Luftperspektiv: farger mot disen og mindre kontrast langt unna (regnes én gang per nedslag)
  const luft = dis ? 1 - Math.exp(-avst / 2200) : 0;
  const nøkkel = dis ? `${dis.r | 0},${dis.g | 0},${dis.b | 0}` : "-";
  if (ned.disNøkkel !== nøkkel) {
    ned.disNøkkel = nøkkel;
    const bl = (c) => dis ? c.map((x, i) => x + ([dis.r, dis.g, dis.b][i] - x) * luft) : c;
    for (const p of ned.partikler) p.cv = bl(p.c);
    for (const s of ned.skyer) s.cv = bl(s.c);
  }
  const dempe = 1 - 0.45 * luft;
  T.gruppe(avst);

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
      g.globalAlpha = ned.arr.alfa * f * dempe;
      g.fillStyle = `rgb(${ned.arr.farge})`;
      g.beginPath(); pk.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath(); g.fill();
      // Minst ett lite punkt, så arret synes også langt unna
      g.fillRect(pk[0].x - 0.5, pk[0].y - 0.5, 1, 1);
      g.restore();
    }
  }
  // Ringer på vannet
  if (ned.ringer && a < 2) {
    const b = proj(t.x, 0, t.z);
    if (b) {
      g.save();
      g.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        const τ = a - i * 0.25;
        if (τ <= 0) continue;
        const r = 0.15 + τ * (1.4 - i * 0.3);
        g.strokeStyle = `rgba(${ned.ringfarge},${0.5 * (1 - a / 2) * dempe})`;
        g.beginPath(); g.ellipse(b.x, b.y, Math.max(1, r * k), Math.max(0.5, r * k * 0.12), 0, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    }
  }
  // Støvskyer
  for (const sky of ned.skyer) {
    const τ = a - sky.forsink;
    if (τ <= 0 || τ > sky.levetid) continue;
    const v = τ / sky.levetid, kb = 3.5, e = (1 - Math.exp(-kb * τ)) / kb;
    // Farten fra utkastet dør ut, og vinden tar over
    const x = t.x + sky.vx * e + VIND.x * Math.max(0, τ - e) * 0.9, z = t.z + sky.vz * e + VIND.z * Math.max(0, τ - e) * 0.9;
    const r = sky.r0 + (sky.r1 - sky.r0) * (1 - Math.exp(-sky.vekst * τ)) + 0.18 * τ;
    const y = Math.max(r * (sky.slør ? 0.3 : 0.7) / Math.sqrt(sky.aspekt) - ned.fall, sky.vy * e + 0.1 * τ - 0.015 * τ * τ); // skya står på bakken
    const q = proj(x, y, z);
    if (!q) continue;
    const rp = Math.max(1.3, r * pxm(Math.max(0.5, z)));
    const al = sky.alfa * Math.min(1, τ / 0.04) * (1 - v) ** 0.8 * dempe;
    T.sky(q.x, q.y, rp, sky.aspekt, sky.rot + sky.spinn * τ, sky.cv, al, v, sky.variant);
  }
  // Utkast, dråper og blader. Langt unna (få piksler per meter) tegnes bare en del av dem – resten synes ikke.
  const steg = Math.max(1, Math.min(8, Math.floor(20 / Math.max(0.1, k))));
  const P = ned.partikler;
  for (let i = 0; i < P.length; i += steg) {
    const p = P[i];
    if (a > p.tSlutt + 0.35) continue;
    const τ = Math.min(a, p.tSlutt);
    const [x, y, z] = pos(p, τ);
    const q = proj(t.x + x, y, t.z + z);
    if (!q) continue;
    const fade = (a > p.tSlutt ? Math.max(0, 1 - (a - p.tSlutt) / 0.35) : 1) * dempe;
    const w = p.str * k;
    if (p.type === "blad") {
      const snu = Math.abs(Math.cos(τ * p.spinn + p.fase));
      T.blad(q.x, q.y, w * 0.55, w * (0.12 + 0.43 * snu), τ * p.spinn * 0.3 + p.fase, p.cv, fade, 0.55 + 0.45 * snu);
      continue;
    }
    const [x0, y0, z0] = pos(p, Math.max(0, τ - 0.03 * p.lang));
    const q0 = proj(t.x + x0, y0, t.z + z0);
    if (!q0) continue;
    if (p.glitter && Math.sin(τ * p.spinn * 3) > 0.6) T.strek(q0.x, q0.y, q.x, q.y, Math.min(3.5, w), [255, 255, 255], fade, true);
    else T.strek(q0.x, q0.y, q.x, q.y, Math.min(4, w), p.cv, fade * (p.type === "dråpe" ? 0.85 : 1));
  }
  // Gnister
  if (ned.gnister.length && a < 0.4) {
    for (const s of ned.gnister) {
      if (a > s.levetid) continue;
      const q = proj(t.x + s.vx * a, s.vy * a - 4.9 * a * a, t.z + s.vz * a);
      const a0 = Math.max(0, a - 0.015);
      const q0 = proj(t.x + s.vx * a0, s.vy * a0 - 4.9 * a0 * a0, t.z + s.vz * a0);
      if (!q || !q0) continue;
      const l = 1 - a / s.levetid;
      T.strek(q0.x, q0.y, q.x, q.y, 1.2, [255, 200 + 55 * l, 120 + 100 * l], l, true);
    }
    // Kort blink i treffpunktet
    if (a < 0.05) {
      const q = proj(t.x, 0, t.z);
      if (q) T.prikk(q.x, q.y, Math.max(2, 0.12 * k), [255, 230, 180], 0.9, true);
    }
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
