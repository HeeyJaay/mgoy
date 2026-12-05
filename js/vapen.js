// Våpenet: salver, sporlys (hvert 3. skudd), nedslag, rikosjetter, munningsflamme og
// MG-pipa sett fra nr. 2, som ligger til venstre for skytteren på samme nivå.
// All geometri er i meter (x høyre, y høyde over bakken, z framover) og projiseres
// gjennom kalibreringens perspektivmodell, så pipe, kulebane og nedslag henger sammen.
import { MG3, simuler, posVed, løsElevasjon, gauss } from "./ballistikk.js";

// Nr. 2 ligger til venstre for skytteren: munningen er ~0,55 m til høyre for nr. 2s øyne og litt
// under øyehøyde. Avstanden framover velges slik at munningen havner ved 82 % av bildebredden,
// uansett kameraets synsfelt (vidvinkel -> munningen nærmere, zoom -> lenger fram).
const MUNNING_SIDE = 0.55;
const MUNNING_UNDER = 0.12;
const MUNNING_SKJERM = 0.82;
const JAKKE_R = 0.026, MUNNINGSBREMS_R = 0.019;
const STØV_MS = 2400, RØYK_MS = 1400, FLAMME_MS = 45, SPORLYS_HALE = 0.04;

export class Vapen {
  constructor({ perspektiv, lyd }) {
    this.hentP = perspektiv;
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

  /** Skyt en salve mot bakkepunktet {x, z}. */
  salve(mål, antall) {
    const m = this.munning();
    if (!m || !this.legg(mål)) return;
    const { az, el } = this.retning;
    const nå = performance.now(), intervall = 60000 / MG3.kadens, forsink = 60;
    let drift = 0;
    for (let i = 0; i < antall; i++) {
      drift += gauss() * 0.3e-3;
      const a = az + drift + gauss() * MG3.spredning.side;
      const e = el + i * MG3.klatring + gauss() * MG3.spredning.høyde;
      const bane = simuler(m, { x: MG3.v0 * Math.cos(e) * Math.sin(a), y: MG3.v0 * Math.sin(e), z: MG3.v0 * Math.cos(e) * Math.cos(a) });
      const sporlys = ++this.teller % 3 === 0;
      const s = { tStart: nå + forsink + i * intervall, bane, sporlys, frø: Math.random(), rikosjett: null };
      if (sporlys && bane.treff && Math.random() < 0.4) s.rikosjett = lagRikosjett(bane.treff);
      s.slutt = s.tStart + Math.max((bane.treff?.t ?? bane.punkter.at(-1).t) * 1000 + STØV_MS, RØYK_MS)
        + (s.rikosjett ? s.rikosjett.punkter.at(-1).t * 1000 : 0);
      this.skudd.push(s);
      this.lyd?.skudd((forsink + i * intervall) / 1000);
    }
  }

  /** Avbryt skudd som ikke er avfyrt ennå. */
  stopp() {
    const nå = performance.now();
    this.skudd = this.skudd.filter((s) => s.tStart <= nå);
  }

  /** Oppdater animasjon. Returnerer true hvis noe beveger seg (scenen må tegnes på nytt). */
  oppdater(nå) {
    this.skudd = this.skudd.filter((s) => nå < s.slutt);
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
      if (t) tegnNedslag(g, proj, pxm, t, nå - (sk.tStart + t.t * 1000), sk.frø);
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

    // Munningsflamme
    g.save();
    g.globalCompositeOperation = "lighter";
    for (const sk of this.skudd) {
      const a = nå - sk.tStart;
      if (a < 0 || a > FLAMME_MS) continue;
      const pt = P(0.07), q = proj(...pt);
      if (!q) continue;
      const r = 0.16 * pxm(pt[2]) * (1 - a / FLAMME_MS) * (0.7 + sk.frø * 0.6);
      const gr = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
      gr.addColorStop(0, "rgba(255,255,230,1)");
      gr.addColorStop(0.3, "rgba(255,210,90,.9)");
      gr.addColorStop(1, "rgba(255,90,0,0)");
      g.fillStyle = gr;
      g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(255,200,90,.8)"; g.lineWidth = Math.max(1.5, r * 0.08);
      for (let i = 0; i < 6; i++) {
        const v = sk.frø * 6.28 + i * 1.047, l = r * (1.1 + ((i * 7 + sk.frø * 10) % 3) * 0.25);
        g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(q.x + Math.cos(v) * l, q.y + Math.sin(v) * l * 0.6); g.stroke();
      }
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

function tegnSporlys(g, proj, pxm, punkter, τ, sTillegg, styrke) {
  const hode = posVed(punkter, τ);
  if (hode.s + sTillegg > MG3.sporlysBrenner || hode.s < 2) return;
  const ledd = [];
  for (let i = 4; i >= 0; i--) {
    const q = posVed(punkter, Math.max(0, τ - SPORLYS_HALE * i / 4));
    const pp = proj(q.x, q.y, q.z);
    if (pp) ledd.push(pp);
  }
  if (ledd.length < 2) return;
  const k = pxm(hode.z);
  const bredde = Math.max(3.5, Math.min(16, 0.12 * k));
  const strek = () => { g.beginPath(); g.moveTo(ledd[0].x, ledd[0].y); for (const q of ledd.slice(1)) g.lineTo(q.x, q.y); g.stroke(); };
  g.strokeStyle = `rgba(255,50,10,${0.35 * styrke})`; g.lineWidth = bredde * 3; strek();
  g.strokeStyle = `rgba(255,120,60,${0.9 * styrke})`; g.lineWidth = bredde; strek();
  g.strokeStyle = `rgba(255,230,200,${styrke})`; g.lineWidth = Math.max(1.2, bredde * 0.4); strek();
}

function tegnNedslag(g, proj, pxm, t, alderMs, frø) {
  if (alderMs < 0 || alderMs > STØV_MS) return;
  const a = alderMs / 1000, k = pxm(t.z);
  // Jord/grus som spruter opp de første ~0,25 s
  if (a < 0.25) {
    g.strokeStyle = `rgba(60,45,30,${0.9 * (1 - a / 0.25)})`;
    g.lineWidth = Math.max(1.5, 0.06 * k);
    for (let i = 0; i < 5; i++) {
      const v = (frø * 10 + i * 1.3) % 1 - 0.5;
      const bunn = proj(t.x, 0, t.z), topp = proj(t.x + v * 1.2, (0.6 + (i % 3) * 0.45) * Math.min(1, a / 0.08), t.z);
      if (!bunn || !topp) continue;
      g.beginPath(); g.moveTo(bunn.x, bunn.y); g.lineTo(topp.x, topp.y); g.stroke();
    }
  }
  // Støvsky som stiger, sprer seg og blekner
  const alfa = 0.8 * Math.pow(1 - a / (STØV_MS / 1000), 1.3);
  for (let j = 0; j < 3; j++) {
    const h = (0.2 + j * 0.4) * (0.5 + a * 0.8);
    const r = (0.4 + 0.8 * a) * (1 - j * 0.2);
    const forskyv = ((frø * 7 + j * 0.37) % 1 - 0.5) * 0.5 + a * 0.3; // litt vinddrift
    const q = proj(t.x + forskyv, h, t.z);
    if (!q) continue;
    g.fillStyle = `rgba(${j ? 200 : 165},${j ? 182 : 145},${j ? 140 : 105},${alfa})`;
    g.beginPath(); g.arc(q.x, q.y, Math.max(2.5, r * k), 0, Math.PI * 2); g.fill();
  }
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
