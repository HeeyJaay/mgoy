// Våpenet: salver, sporlys (hvert 3. skudd), nedslag, rikosjetter, munningsflamme og
// MG-pipa sett fra nr. 2, som ligger til venstre for skytteren på samme nivå.
// All geometri er i meter (x høyre, y høyde over bakken, z framover) og projiseres
// gjennom kalibreringens perspektivmodell, så pipe, kulebane og nedslag henger sammen.
import { AKTIVT as V, simuler, posVed, løsElevasjon, gauss } from "./ballistikk.js";

// Nr. 2 ligger til venstre for skytteren: munningen er ~0,55 m til høyre for nr. 2s øyne og litt
// under øyehøyde. Avstanden framover velges slik at munningen havner ved 82 % av bildebredden,
// uansett kameraets synsfelt (vidvinkel -> munningen nærmere, zoom -> lenger fram).
const MUNNING_SIDE = 0.55;
const MUNNING_UNDER = 0.12;
const MUNNING_SKJERM = 0.82;
const JAKKE_R = 0.026, MUNNINGSBREMS_R = 0.019;
const STØV_MS = 2400, RØYK_MS = 1400, FLAMME_MS = 35, SPORLYS_HALE = 0.04;

export class Vapen {
  constructor({ perspektiv, lyd, underlag }) {
    this.hentP = perspektiv;
    this.underlag = underlag ?? (() => null); // (x, z) -> {r, g, b} fargen på bakken der kula slår ned
    this.lyd = lyd;
    this.skudd = [];
    this.teller = 0; // skudd totalt – hvert 3. er sporlys
    this.retning = { az: 0, el: 0 };
    this.visRetning = { az: 0, el: 0 };
    this.modell = null; // 3D-modell (modell3d.js) – settes når den er lastet, ellers tegnes pipa for hånd
  }

  munning() {
    const p = this.hentP();
    if (!p?.kalibrert) return null;
    const z = Math.min(3, Math.max(0.9, p.f * MUNNING_SIDE / ((MUNNING_SKJERM - 0.5) * p.bredde)));
    return { x: (MUNNING_SKJERM * p.bredde - p.xC) * z / p.f, y: Math.max(0.2, p.kamerahøyde - MUNNING_UNDER), z };
  }

  /** Legg våpenet mot et bakkepunkt {x, z} uten å skyte. Returnerer {az, el}. */
  legg(mål) {
    const m = this.munning();
    if (!m) return null;
    const dx = mål.x - m.x, dz = mål.z - m.z;
    this.retning = { az: Math.atan2(dx, dz), el: løsElevasjon(m.y, Math.hypot(dx, dz)) };
    return this.retning;
  }

  /**
   * Skyt en salve mot bakkepunktet {x, z}. sveip: [fra, til] i radianer relativt til målet – våpenet
   * føres jevnt fra side til side gjennom bygen. Returnerer bygens varighet i ms.
   */
  salve(mål, antall, { sveip = null } = {}) {
    const m = this.munning();
    if (!m || !this.legg(mål)) return 0;
    const { az, el } = this.retning;
    const nå = performance.now(), intervall = 60000 / V.kadens, forsink = 60;
    const sveipAz = (i) => sveip ? sveip[0] + (sveip[1] - sveip[0]) * (antall > 1 ? i / (antall - 1) : 0.5) : 0;
    this.sveip = sveip ? { t0: nå + forsink, t1: nå + forsink + (antall - 1) * intervall, az, fra: sveip[0], til: sveip[1] } : null;
    let drift = 0;
    for (let i = 0; i < antall; i++) {
      drift += gauss() * 0.3e-3;
      const a = az + sveipAz(i) + drift + gauss() * V.spredning.side;
      const e = el + i * V.klatring + gauss() * V.spredning.høyde;
      const bane = simuler(m, { x: V.v0 * Math.cos(e) * Math.sin(a), y: V.v0 * Math.sin(e), z: V.v0 * Math.cos(e) * Math.cos(a) });
      const sporlys = ++this.teller % 3 === 0;
      const s = { tStart: nå + forsink + i * intervall, bane, sporlys, frø: Math.random(), rikosjett: null };
      if (bane.treff) s.sprut = lagSprut(bane.treff, materialeFraFarge(this.underlag(bane.treff.x, bane.treff.z)), s.frø);
      if (sporlys && bane.treff && Math.random() < 0.4) s.rikosjett = lagRikosjett(bane.treff);
      s.slutt = s.tStart + Math.max((bane.treff?.t ?? bane.punkter.at(-1).t) * 1000 + STØV_MS, RØYK_MS)
        + (s.rikosjett ? s.rikosjett.punkter.at(-1).t * 1000 : 0);
      this.skudd.push(s);
      this.lyd?.skudd((forsink + i * intervall) / 1000, V.lyd);
    }
    return forsink + antall * intervall;
  }

  /** Avbryt skudd som ikke er avfyrt ennå. */
  stopp() {
    const nå = performance.now();
    this.skudd = this.skudd.filter((s) => s.tStart <= nå);
    if (this.sveip) { this.retning.az = this.visRetning.az; this.sveip = null; }
  }

  /** Oppdater animasjon. Returnerer true hvis noe beveger seg (scenen må tegnes på nytt). */
  oppdater(nå) {
    this.skudd = this.skudd.filter((s) => nå < s.slutt);
    const sv = this.sveip;
    if (sv) {
      // Våpenet følger sveipet (rask følging så pipa ligger der kulene går)
      const k = Math.max(0, Math.min(1, (nå - sv.t0) / Math.max(1, sv.t1 - sv.t0)));
      const az = sv.az + sv.fra + (sv.til - sv.fra) * k;
      this.visRetning.az += (az - this.visRetning.az) * 0.5;
      if (nå > sv.t1) { this.retning.az = az; this.sveip = null; }
      return true;
    }
    const v = this.visRetning, r = this.retning;
    const daz = r.az - v.az, del = r.el - v.el;
    const beveger = Math.abs(daz) > 1e-5 || Math.abs(del) > 1e-5;
    if (beveger) { v.az += daz * 0.12; v.el += del * 0.12; }
    return beveger || this.skudd.length > 0;
  }

  // ------------------------------------------------------------------ tegning
  // v = {g, p, tilSkjerm(xBilde, yBilde), s (skjermpiksler per bildepiksel), nå}
  lagProj(v) {
    return (x, y, z) => {
      const q = v.p.punkt(x, y, z);
      return q && v.tilSkjerm(q.x, q.y);
    };
  }

  /** Nedslag og sporlys – tegnes oppå terrenget. */
  tegnScene(v) {
    const { g, p, s, nå } = v;
    const proj = this.lagProj(v);
    const pxm = (z) => p.f / z * s;

    for (const sk of this.skudd) {
      const t = sk.bane.treff;
      if (t && sk.sprut) tegnNedslag(g, proj, pxm, t, sk.sprut, nå - (sk.tStart + t.t * 1000));
    }
    g.save();
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round";
    for (const sk of this.skudd) {
      if (!sk.sporlys) continue;
      const τ = (nå - sk.tStart) / 1000;
      if (τ < 0) continue;
      const slutt = sk.bane.treff?.t ?? Infinity;
      if (τ <= slutt) tegnSporlys(g, proj, pxm, sk.bane.punkter, τ, 0, 1);
      else if (sk.rikosjett) tegnSporlys(g, proj, pxm, sk.rikosjett.punkter, τ - slutt, sk.bane.treff.s, 0.75);
    }
    g.restore();
  }

  /** MG-pipa i høyre kant, munningsflamme og krutrøyk. */
  tegnVåpen(v) {
    const m = this.munning();
    if (!m) return;
    const { g, p, s, nå } = v;
    const proj0 = this.lagProj(v);
    const { az, el } = this.visRetning;
    const d = { x: Math.cos(el) * Math.sin(az), y: Math.sin(el), z: Math.cos(el) * Math.cos(az) };
    const side = { x: Math.cos(az), z: -Math.sin(az) };
    const P = (u, opp = 0, til = 0) => [m.x + d.x * u + side.x * til, m.y + d.y * u + opp, m.z + d.z * u + side.z * til];

    // Rekyl/vibrasjon mens det skytes
    const skyter = this.skudd.some((sk) => nå - sk.tStart >= 0 && nå - sk.tStart < 70);
    const jx = skyter ? (Math.random() - 0.5) * 4 : 0, jy = skyter ? (Math.random() - 0.5) * 3 : 0;
    const proj = (x, y, z) => { const q = proj0(x, y, z); return q && { x: q.x + jx, y: q.y + jy }; };
    const pxm = (z) => p.f / z * s;

    // Krutrøyk (bak pipa)
    for (const sk of this.skudd) {
      const a = (nå - sk.tStart) / 1000;
      if (a < 0 || a > RØYK_MS / 1000) continue;
      const [x, y, z] = P(0.05 + a * 0.25, 0.02 + a * 0.12, (sk.frø - 0.3) * a * 0.2);
      const q = proj(x, y, z);
      if (!q) continue;
      g.fillStyle = `rgba(210,210,205,${0.1 * (1 - a / (RØYK_MS / 1000))})`;
      g.beginPath(); g.arc(q.x, q.y, (0.015 + a * 0.06) * pxm(z), 0, Math.PI * 2); g.fill();
    }

    // Gresstue/kant i forgrunnen som våpenet står på (skjuler bipodføttene)
    tegnForgrunn(g, proj(...P(-0.13, -0.24, 0)), v);

    // Munningsdrag: trykkbølgen virvler opp støv og gress fra bakken foran munningen
    const bakkeY = m.y - 0.33; // bakken der tobeinsstøtta står
    for (const sk of this.skudd) {
      const a = (nå - sk.tStart) / 1000;
      if (a < 0 || a > 0.8) continue;
      const [x, , z] = P(0.35 + sk.frø * 0.45 + a * 0.3, 0, (sk.frø - 0.5) * 0.4);
      const q = proj(x, bakkeY + 0.04 + a * 0.12, z);
      if (!q) continue;
      const r = (0.03 + a * 0.12) * pxm(z);
      g.fillStyle = `rgba(165,145,110,${0.1 * (1 - a / 0.8)})`;
      g.beginPath(); g.ellipse(q.x, q.y, r, r * 0.6, 0, 0, Math.PI * 2); g.fill();
    }

    if (this.modell) {
      // Ekte 3D-modell (assets/modeller) – samme perspektiv, samme rekyl
      this.modell.tegn(v, m, this.visRetning, { x: jx, y: jy });
    } else {
      // Tobeinsstøtte (bipod) under jakkas fremre del
      g.lineCap = "round";
      for (const til of [-0.14, 0.14]) {
        const a = proj(...P(-0.2, -JAKKE_R)), b = proj(...P(-0.13, -0.34, til));
        const z = P(-0.18)[2];
        if (!a || !b) continue;
        g.strokeStyle = "#151515"; g.lineWidth = Math.max(2, 0.011 * pxm(z));
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }

      // Kjølejakke med hull
      sylinder(g, proj, pxm, P(-0.95), P(-0.10), JAKKE_R, ["#858a82", "#3a3d38", "#101110"]);
      for (let u = -0.86; u <= -0.17; u += 0.062) {
        for (const rad of [-0.42, 0.42]) {
          const pt = P(u, rad * JAKKE_R * 1.6);
          const q = proj(...pt), q2 = proj(...P(u + 0.02, rad * JAKKE_R * 1.6));
          if (!q || !q2) continue;
          const k = pxm(pt[2]);
          g.fillStyle = "#030303";
          g.beginPath();
          g.ellipse(q.x, q.y, Math.max(1, 0.017 * k), Math.max(0.6, 0.0075 * k), Math.atan2(q2.y - q.y, q2.x - q.x), 0, Math.PI * 2);
          g.fill();
        }
      }
      // Siktekorn
      {
        const a = proj(...P(-0.15, JAKKE_R * 0.9)), b = proj(...P(-0.15, JAKKE_R + 0.03));
        if (a && b) {
          g.strokeStyle = "#111"; g.lineWidth = Math.max(2, 0.009 * pxm(P(-0.15)[2]));
          g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
        }
      }
      // Munningsbrems / flammedemper
      sylinder(g, proj, pxm, P(-0.10), P(0), MUNNINGSBREMS_R, ["#4a4c48", "#222321", "#090909"]);
      {
        const q = proj(...P(0)), r = MUNNINGSBREMS_R * pxm(P(0)[2]);
        if (q) {
          g.fillStyle = "#1a1a1a"; g.beginPath(); g.ellipse(q.x, q.y, r * 0.35, r, 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = "#000"; g.beginPath(); g.ellipse(q.x, q.y, r * 0.15, r * 0.4, 0, 0, Math.PI * 2); g.fill();
        }
      }
    }

    // Munningsflamme: kort flamme framover langs løpet og små tunger til sidene fra munningsbremsen.
    // I dagslys er den svak og varer bare et øyeblikk; formen varierer fra skudd til skudd.
    g.save();
    g.globalCompositeOperation = "lighter";
    for (const sk of this.skudd) {
      const a = nå - sk.tStart;
      if (a < 0 || a > FLAMME_MS) continue;
      const f = sk.frø, styrke = (1 - a / FLAMME_MS) * (0.55 + 0.45 * f);
      const L = (0.1 + 0.18 * ((f * 7.3) % 1)) * V.flamme.lengde; // flammelengde (m) – avhenger av munningsutstyret
      const A = proj(...P(0.005)), B = proj(...P(L)), M = proj(...P(L * 0.35));
      if (!A || !B || !M) continue;
      const k = pxm(P(0)[2]);
      const ex = B.x - A.x, ey = B.y - A.y, el = Math.hypot(ex, ey) || 1;
      const nx = -ey / el, ny = ex / el;
      const w0 = 0.02 * k, wm = (0.035 + 0.03 * ((f * 3.1) % 1)) * k;
      const gr = g.createLinearGradient(A.x, A.y, B.x, B.y);
      gr.addColorStop(0, `rgba(255,250,215,${0.9 * styrke})`);
      gr.addColorStop(0.35, `rgba(255,195,85,${0.7 * styrke})`);
      gr.addColorStop(1, "rgba(255,110,20,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(A.x + nx * w0, A.y + ny * w0);
      g.quadraticCurveTo(M.x + nx * wm, M.y + ny * wm, B.x, B.y);
      g.quadraticCurveTo(M.x - nx * wm, M.y - ny * wm, A.x - nx * w0, A.y - ny * w0);
      g.closePath(); g.fill();
      // Tunger fra hullene i munningsbremsen
      const [t0, t1] = V.flamme.tunger;
      const n = t1 ? t0 + Math.floor(f * (t1 - t0 + 1)) : 0;
      g.lineCap = "round";
      for (let i = 0; i < n; i++) {
        const θ = f * 9 + i * (2 * Math.PI / n);
        const l = 0.03 + 0.04 * ((f * 13 + i * 0.37) % 1);
        const o = proj(...P(-0.03)), t = proj(...P(-0.015 + l * 0.5, Math.cos(θ) * l, Math.sin(θ) * l));
        if (!o || !t) continue;
        g.strokeStyle = `rgba(255,185,80,${0.5 * styrke})`;
        g.lineWidth = Math.max(1, 0.012 * k);
        g.beginPath(); g.moveTo(o.x, o.y); g.lineTo(t.x, t.y); g.stroke();
      }
      // Svak glød rundt munningen
      const r = Math.max(2, 0.07 * k * styrke);
      const gl = g.createRadialGradient(A.x, A.y, 0, A.x, A.y, r);
      gl.addColorStop(0, `rgba(255,220,150,${0.3 * styrke})`); gl.addColorStop(1, "rgba(255,150,50,0)");
      g.fillStyle = gl; g.beginPath(); g.arc(A.x, A.y, r, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
}

// ------------------------------------------------------------------ hjelpefunksjoner

function lagRikosjett(treff) {
  const fart = Math.hypot(treff.vel.x, treff.vel.y, treff.vel.z) * (0.3 + Math.random() * 0.25);
  const retn = Math.atan2(treff.vel.x, treff.vel.z) + gauss() * 0.3;
  const opp = 0.06 + Math.random() * 0.35;
  return simuler({ x: treff.x, y: 0.02, z: treff.z },
    { x: fart * Math.cos(opp) * Math.sin(retn), y: fart * Math.sin(opp), z: fart * Math.cos(opp) * Math.cos(retn) },
    { tMaks: 0.4 + Math.random() * 0.7 });
}

// Sporlyset: en glødende strek (lysspor) med svak glorie. Bredden regnes i meter (ca. 3 cm kjerne),
// men holdes mellom noen få piksler – så det ikke blir et tykt bånd like foran våpenet, og fortsatt
// synes på lang avstand. Det tennes noen meter foran munningen og blir fullt synlig etter ~15 m.
const SPORLYS_TENNES_M = 3, SPORLYS_FULLT_M = 15;
function tegnSporlys(g, proj, pxm, punkter, τ, sTillegg, styrke) {
  const hode = posVed(punkter, τ);
  const s = hode.s + sTillegg;
  if (s > V.sporlysBrenner || s < SPORLYS_TENNES_M) return;
  const ledd = [];
  for (let i = 4; i >= 0; i--) {
    const q = posVed(punkter, Math.max(0, τ - SPORLYS_HALE * i / 4));
    if (q.s + sTillegg < SPORLYS_TENNES_M) continue; // halen starter der sporlyset tennes
    const pp = proj(q.x, q.y, q.z);
    if (pp) ledd.push(pp);
  }
  if (ledd.length < 2) return;
  styrke *= Math.min(1, (s - SPORLYS_TENNES_M) / (SPORLYS_FULLT_M - SPORLYS_TENNES_M));
  const k = pxm(hode.z);
  const bredde = Math.max(2.2, Math.min(5, 0.03 * k));
  const strek = () => { g.beginPath(); g.moveTo(ledd[0].x, ledd[0].y); for (const q of ledd.slice(1)) g.lineTo(q.x, q.y); g.stroke(); };
  g.strokeStyle = `rgba(255,50,10,${0.3 * styrke})`; g.lineWidth = Math.min(12, bredde * 2.6); strek();
  g.strokeStyle = `rgba(255,120,60,${0.9 * styrke})`; g.lineWidth = bredde; strek();
  g.strokeStyle = `rgba(255,230,200,${styrke})`; g.lineWidth = Math.max(1.1, bredde * 0.4); strek();
}

// ------------------------------------------------------------------ nedslag
// Hvordan et nedslag ser ut avgjøres mest av underlaget. Fargen i terrengbildet der kula treffer
// klassifiseres, og nedslaget kaster opp materiale (partikler i kastebaner med tyngdekraft) og
// eventuelt en liten støvsky – bare på tørt, løst underlag.
const MATERIALER = {
  //        partikler       fart (m/s)   farger                                  størrelse (m)   støv: sannsynlighet, farge, alfa, radius (m)
  gress: { n: [4, 9],   fart: [2, 4.5], farger: ["#4d5e2b", "#5d4a30", "#6f7f3e"], str: [0.03, 0.06], støv: [0.3, "120,100,70", 0.22, 0.45] },
  jord:  { n: [9, 16],  fart: [3, 6.5], farger: ["#3b2c1e", "#4d3a27", "#2e2418"], str: [0.03, 0.08], støv: [0.6, "110,88,62", 0.3, 0.6] },
  grus:  { n: [8, 14],  fart: [4, 8],   farger: ["#8a8070", "#a59a7c", "#6e675b"], str: [0.02, 0.05], støv: [0.9, "190,178,150", 0.38, 0.8] },
  stein: { n: [3, 7],   fart: [6, 12],  farger: ["#8d8d86", "#5f5f5a", "#b0aea4"], str: [0.02, 0.04], støv: [0.5, "200,198,190", 0.25, 0.4] },
  snø:   { n: [10, 18], fart: [2.5, 6], farger: ["#f4f6f8", "#e2e8ee", "#ffffff"], str: [0.03, 0.07], støv: [0.8, "240,244,248", 0.4, 0.7] },
  vann:  { n: [12, 22], fart: [3, 7],   farger: ["#e8f0f4", "#cfdde6", "#ffffff"], str: [0.03, 0.06], støv: [0, "", 0, 0], søyle: true },
};

/** Klassifiser underlaget ut fra gjennomsnittsfargen {r, g, b} i bildet der kula slår ned. */
export function materialeFraFarge(c) {
  if (!c) return "gress";
  const { r, g, b } = c;
  const maks = Math.max(r, g, b), min = Math.min(r, g, b);
  const lys = (r + g + b) / 3, metning = maks ? (maks - min) / maks : 0;
  if (b > r + 12 && b >= g && lys > 60) return "vann";
  if (lys > 200 && metning < 0.12) return "snø";
  if (g > r * 1.05 && g > b * 1.15) return "gress";
  if (metning < 0.12) return lys > 95 ? "stein" : "jord";
  if (lys > 120 && r >= g && metning < 0.35) return "grus";
  if (r >= g && lys < 120) return "jord";
  return lys > 120 ? "grus" : "gress";
}

/** Lag partiklene for ett nedslag (deterministisk ut fra frø, så det ikke flimrer). */
function lagSprut(treff, navn, frø) {
  const M = MATERIALER[navn] ?? MATERIALER.gress;
  let x = Math.floor(frø * 2147483646) + 1;
  const tilf = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const mellom = ([a, b]) => a + tilf() * (b - a);
  const styrke = 0.55 + tilf() * 0.9; // variasjon fra nedslag til nedslag
  const retn = Math.atan2(treff.vel.x, treff.vel.z); // kulas retning: materialet kastes mest framover
  const partikler = [];
  const n = Math.round(mellom(M.n) * styrke);
  for (let i = 0; i < n; i++) {
    const fart = mellom(M.fart) * (0.6 + 0.5 * styrke);
    const opp = M.søyle ? 1.25 + tilf() * 0.25 : 0.75 + tilf() * 0.65; // elevasjon (rad)
    const side = retn + (tilf() - 0.5) * (M.søyle ? 1.2 : 2.2);
    const h = fart * Math.cos(opp);
    const vy = fart * Math.sin(opp);
    partikler.push({
      vx: h * Math.sin(side), vz: h * Math.cos(side), vy,
      tLand: (vy + Math.sqrt(vy * vy + 2 * 9.81 * 0.02)) / 9.81,
      str: mellom(M.str), farge: M.farger[Math.floor(tilf() * M.farger.length)],
    });
  }
  const [p, farge, alfa, radius] = M.støv;
  const støv = tilf() < p * Math.min(1, styrke) ? { farge, alfa: alfa * (0.7 + 0.5 * tilf()), r: radius * (0.6 + 0.6 * styrke), drift: (tilf() - 0.3) * 0.5 } : null;
  return { navn, partikler, støv, søyle: M.søyle ? 0.6 + 0.6 * styrke : 0 };
}

function tegnNedslag(g, proj, pxm, t, sprut, alderMs) {
  if (alderMs < 0 || alderMs > STØV_MS) return;
  const a = alderMs / 1000, k = pxm(t.z);
  // Støvsky: liten, stiger litt, driver med vinden og blekner
  const st = sprut.støv;
  if (st && a > 0.04) {
    const v = (a - 0.04) / (STØV_MS / 1000);
    const r = st.r * (0.35 + 0.65 * Math.sqrt(v) + 0.6 * v);
    const q = proj(t.x + st.drift * a, r * 0.6 + a * 0.15, t.z);
    if (q) {
      g.fillStyle = `rgba(${st.farge},${st.alfa * Math.pow(1 - v, 1.6)})`;
      g.beginPath(); g.ellipse(q.x, q.y, Math.max(1.2, r * k * 1.15), Math.max(1, r * k * 0.85), 0, 0, Math.PI * 2); g.fill();
    }
  }
  // Vannsøyle: hvit sprut som stiger og faller
  if (sprut.søyle && a < 0.9) {
    const h = sprut.søyle * Math.sin(Math.PI * Math.min(1, a / 0.9));
    const b = proj(t.x, 0, t.z), o = proj(t.x, h, t.z);
    if (b && o) {
      g.strokeStyle = `rgba(240,246,250,${0.75 * (1 - a / 0.9)})`;
      g.lineWidth = Math.max(1.5, 0.12 * k); g.lineCap = "round";
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(o.x, o.y); g.stroke();
    }
  }
  // Materiale som kastes opp i kastebaner og faller ned igjen
  g.lineCap = "round";
  for (const pt of sprut.partikler) {
    if (a > pt.tLand + 0.15) continue;
    const pos = (τ) => {
      τ = Math.min(τ, pt.tLand);
      return proj(t.x + pt.vx * τ, Math.max(0, 0.02 + pt.vy * τ - 4.905 * τ * τ), t.z + pt.vz * τ);
    };
    const q = pos(a), q0 = pos(Math.max(0, a - 0.035)); // kort bevegelsesuskarphet
    if (!q || !q0) continue;
    const alfa = a > pt.tLand ? 1 - (a - pt.tLand) / 0.15 : 1;
    g.globalAlpha = alfa;
    g.strokeStyle = pt.farge;
    g.lineWidth = Math.max(1, Math.min(4, pt.str * k));
    g.beginPath(); g.moveTo(q0.x, q0.y); g.lineTo(q.x + 0.01, q.y); g.stroke();
  }
  g.globalAlpha = 1;
}

/** Tegn en sylinder mellom to 3D-punkter (perspektivisk tykkelse) med lys ovenfra. */
function sylinder(g, proj, pxm, bak, fram, r, farger) {
  const A = proj(...fram), B = proj(...bak);
  if (!A || !B) return;
  const wA = r * pxm(fram[2]), wB = r * pxm(Math.max(0.05, bak[2]));
  let nx = -(A.y - B.y), ny = A.x - B.x;
  const l = Math.hypot(nx, ny) || 1;
  nx /= l; ny /= l;
  if (ny > 0) { nx = -nx; ny = -ny; } // n peker oppover på skjermen
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, wm = (wA + wB) / 2;
  const gr = g.createLinearGradient(mx + nx * wm, my + ny * wm, mx - nx * wm, my - ny * wm);
  gr.addColorStop(0, farger[0]); gr.addColorStop(0.45, farger[1]); gr.addColorStop(1, farger[2]);
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(A.x + nx * wA, A.y + ny * wA);
  g.lineTo(B.x + nx * wB, B.y + ny * wB);
  g.lineTo(B.x - nx * wB, B.y - ny * wB);
  g.lineTo(A.x - nx * wA, A.y - ny * wA);
  g.closePath(); g.fill();
  g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 1; g.stroke();
}

/** Mørk gresskant nederst til høyre der skytteren og våpenet ligger. */
function tegnForgrunn(g, fot, v) {
  if (!fot) return;
  const { tilSkjerm, p } = v;
  const bunnH = tilSkjerm(p.bredde, p.høyde), bunnV = tilSkjerm(0, p.høyde);
  const B = bunnH.x - bunnV.x, bunn = bunnH.y, høyre = bunnH.x;
  const venstre = Math.max(bunnV.x, fot.x - B * 0.22);
  const topp = Math.min(fot.y, bunn - 4);
  const gr = g.createLinearGradient(0, topp, 0, bunn);
  gr.addColorStop(0, "#3d4a25"); gr.addColorStop(1, "#1f2713");
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(venstre, bunn);
  g.bezierCurveTo(venstre + B * 0.08, topp + (bunn - topp) * 0.15, fot.x - B * 0.06, topp, fot.x, topp);
  g.lineTo(høyre, topp - (bunn - topp) * 0.15);
  g.lineTo(høyre, bunn);
  g.closePath(); g.fill();
  // Gresstrå langs kanten
  g.strokeStyle = "#2c3819"; g.lineWidth = 1.5;
  g.beginPath();
  for (let x = fot.x - B * 0.05, i = 0; x < høyre; x += 5, i++) {
    const y = topp - (x - fot.x) / (høyre - fot.x) * (bunn - topp) * 0.15;
    const h = 5 + ((i * 37) % 11);
    g.moveTo(x, y + 2); g.lineTo(x + ((i * 13) % 7) - 3, y - h);
  }
  g.stroke();
}
