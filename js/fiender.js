// Fiender: animerte soldater som kommer opp fra en startlinje på bakken, rykker fram mot oss i
// byks (løper, kaster seg ned, ligger i dekning), setter seg noen ganger på kne og skyter tilbake,
// og faller om og blir liggende hvis de treffes av MG-ilden.
//
// Koordinater som ellers i appen: x = side (m, + høyre), y = høyde, z = avstand framover.
// Soldatene ses forfra (de vender mot oss), så posene er definert i et frontplan:
// u = side (m) og v = høyde (m) relativt til fotpunktet.
import { posVed } from "./ballistikk.js";

const MIN_PX = 14;          // minste figurhøyde på skjermen (px) – ellers blir de usynlige på lang avstand
const UNDERTRYKK_M = 10;    // nedslag nærmere enn dette får løpende soldater til å kaste seg ned
// Undertrykking bygger seg opp: hvert nærtreff øker «trykket», som synker igjen med halveringstid TRYKK_HALVERING.
// Høyt trykk = soldaten blir liggende med hodet nede, skyter ikke tilbake og venter lenge før han rykker fram.
const TRYKK_HALVERING_MS = 6000;
const TRYKK_SKYTER_IKKE = 1.2, TRYKK_HOLDT_NEDE = 2.5;
const FARGE = "#2f3520", HJELM = "#23261a", VÅPENFARGE = "#111";

// ------------------------------------------------------------------ poser
const LEDD = ["hode", "nakke", "hofte", "håndV", "håndH", "kneV", "fotV", "kneH", "fotH"];
const pose = (o) => o;
const STÅ = pose({ hode: [0, 1.66], nakke: [0, 1.48], hofte: [0, 0.95], håndV: [-0.15, 1.1], håndH: [0.2, 1.25],
  kneV: [-0.1, 0.5], fotV: [-0.1, 0], kneH: [0.1, 0.5], fotH: [0.1, 0] });
const KNE = pose({ hode: [0.05, 1.2], nakke: [0.03, 1.04], hofte: [0, 0.55], håndV: [-0.08, 1.0], håndH: [0.1, 1.06],
  kneV: [-0.2, 0.45], fotV: [-0.2, 0], kneH: [0.16, 0.06], fotH: [0.12, 0.02] });
const LIGG = pose({ hode: [0, 0.26], nakke: [0, 0.16], hofte: [0, 0.12], håndV: [-0.24, 0.1], håndH: [0.22, 0.12],
  kneV: [-0.12, 0.07], fotV: [-0.15, 0.04], kneH: [0.12, 0.07], fotH: [0.15, 0.04] });
const LIGG_DUKK = pose({ ...LIGG, hode: [0, 0.17], nakke: [0, 0.13], håndV: [-0.2, 0.2], håndH: [0.18, 0.2] }); // hodet ned, hendene over hjelmen
const LIGG_SKYT = pose({ ...LIGG, hode: [0.04, 0.3], nakke: [0.02, 0.2], håndV: [-0.1, 0.2], håndH: [0.1, 0.22] });
const SKJULT = Object.fromEntries(LEDD.map((l) => [l, [LIGG[l][0], 0]]));
const DØD = pose({ hode: [0.78, 0.12], nakke: [0.56, 0.13], hofte: [0, 0.1], håndV: [0.32, 0.04], håndH: [0.88, 0.2],
  kneV: [-0.45, 0.08], fotV: [-0.86, 0.05], kneH: [-0.4, 0.06], fotH: [-0.72, 0.16] });

function løpePose(φ) {
  const a = Math.sin(φ), b = 0.05 * Math.abs(Math.cos(φ)), sv = 0.03 * a;
  return {
    hode: [sv, 1.6 + b], nakke: [sv, 1.43 + b], hofte: [0, 0.9 + b],
    håndV: [-0.2 + sv, 1.05 + 0.05 * a + b], håndH: [0.18 + sv, 1.28 - 0.05 * a + b],
    kneV: [-0.11, 0.48 + 0.2 * Math.max(0, a) + b], fotV: [-0.12, Math.max(0, 0.28 * a)],
    kneH: [0.11, 0.48 + 0.2 * Math.max(0, -a) + b], fotH: [0.12, Math.max(0, -0.28 * a)],
  };
}

function blend(a, b, k, speil = 1) {
  const r = {};
  for (const l of LEDD) r[l] = [(a[l][0] + (b[l][0] * speil - a[l][0]) * k), a[l][1] + (b[l][1] - a[l][1]) * k];
  return r;
}
const myk = (k) => k * k * (3 - 2 * k);
const rand = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ soldat
// Tilstander: skjult -> reiser -> løper -> kaster -> ligger -> (kneler/skyter | reiser) ...
//             truffet -> faller -> død
class Soldat {
  constructor(x, z, forsinkelse, nå) {
    this.x = x; this.z = z;
    this.startAvstand = Math.hypot(x, z);
    this.stopp = Math.max(40, this.startAvstand * 0.4); // går ikke nærmere enn dette
    this.fart = rand(3.0, 4.6);
    this.speil = Math.random() < 0.5 ? -1 : 1;
    this.φ = Math.random() * 6;
    this.pose = SKJULT;
    this.blinkTil = 0;
    this.trykkVerdi = 0; this.trykkT = nå;
    this.settModus("skjult", nå, forsinkelse);
  }

  get levende() { return this.modus !== "faller" && this.modus !== "død"; }
  get synlig() { return this.modus !== "skjult"; }
  get avstand() { return Math.hypot(this.x, this.z); }

  /** Undertrykkingstrykket nå (synker eksponentielt). */
  trykk(nå) { return this.trykkVerdi * Math.pow(0.5, (nå - this.trykkT) / TRYKK_HALVERING_MS); }
  holdtNede(nå) { return this.levende && this.synlig && this.trykk(nå) >= TRYKK_HOLDT_NEDE; }

  settModus(m, nå, varighet = Infinity, overgang = 0.3) {
    this.fraPose = this.pose;
    this.modus = m;
    this.t0 = nå;
    this.varighet = varighet * 1000;
    this.overgang = overgang * 1000;
    if (m === "løper") {
      // Neste byks: 8–20 m mot oss, med litt sidevariasjon
      const L = rand(8, 20), d = this.avstand;
      const vinkel = Math.atan2(-this.x, -this.z) + rand(-0.25, 0.25);
      this.byksMål = { x: this.x + Math.sin(vinkel) * Math.min(L, d - this.stopp + 1), z: this.z + Math.cos(vinkel) * Math.min(L, d - this.stopp + 1) };
    }
    if (m === "skyter") this.nesteSkudd = nå + rand(300, 900);
  }

  målPose() {
    switch (this.modus) {
      case "skjult": return SKJULT;
      case "reiser": return STÅ;
      case "løper": return løpePose(this.φ);
      case "kaster": case "ligger": return this.dukker ? LIGG_DUKK : LIGG;
      case "kneler": return KNE;
      case "skyter": return this.liggendeSkyting ? LIGG_SKYT : KNE;
      case "faller": case "død": return DØD;
    }
    return STÅ;
  }

  /** Høyde (m) over bakken som kan treffes i nåværende stilling. */
  get treffhøyde() { return Math.max(0.3, this.pose.hode[1] + 0.13); }
  get treffbredde() { return this.pose.hode[1] < 0.6 ? 0.32 : 0.26; }

  oppdater(nå, dt, lyd) {
    const ferdig = nå - this.t0 >= this.varighet;
    switch (this.modus) {
      case "skjult": if (ferdig) this.settModus("reiser", nå, 0.9, 0.9); break;
      case "reiser": if (ferdig) this.settModus("løper", nå, Infinity, 0.25); break;
      case "løper": {
        const dx = this.byksMål.x - this.x, dz = this.byksMål.z - this.z, l = Math.hypot(dx, dz);
        const steg = this.fart * dt;
        if (l <= steg || this.avstand <= this.stopp) this.settModus("kaster", nå, 0.45, 0.45);
        else { this.x += dx / l * steg; this.z += dz / l * steg; this.φ += steg * 2.4; }
        break;
      }
      case "kaster": if (ferdig) { this.dukker = this.trykk(nå) >= TRYKK_HOLDT_NEDE; this.settModus("ligger", nå, rand(2, 5), 0.1); } break;
      case "ligger":
        if (ferdig) {
          const framme = this.avstand <= this.stopp + 1;
          const r = Math.random(), tr = this.trykk(nå);
          const dukket = this.dukker;
          this.dukker = tr >= TRYKK_HOLDT_NEDE;
          if (this.dukker) this.settModus("ligger", nå, rand(2, 4), dukket ? 0.1 : 0.5);          // holdt nede
          else if (tr >= TRYKK_SKYTER_IKKE) this.settModus("ligger", nå, rand(1.5, 3), dukket ? 0.6 : 0.1); // våger seg ikke opp ennå
          else if (framme) {
            if (r < 0.6) { this.liggendeSkyting = r < 0.4; this.settModus("skyter", nå, rand(2.5, 6), 0.4); }
            else this.settModus("ligger", nå, rand(2, 5), 0.1);
          } else if (r < 0.35) { this.liggendeSkyting = false; this.settModus("skyter", nå, rand(2, 5), 0.45); }
          else this.settModus("reiser", nå, 0.5, 0.5);
        }
        break;
      case "skyter":
        if (nå >= this.nesteSkudd && nå - this.t0 > this.overgang) {
          this.blinkTil = nå + 70;
          lyd?.fjernskudd?.(this.avstand);
          this.nesteSkudd = nå + rand(350, 1400);
        }
        if (ferdig) this.settModus("ligger", nå, rand(1.5, 4), 0.4);
        break;
      case "faller": if (ferdig) this.settModus("død", nå, Infinity, 0); break;
    }
    const k = this.overgang > 0 ? myk(Math.min(1, (nå - this.t0) / this.overgang)) : 1;
    this.pose = blend(this.fraPose, this.målPose(), k, (this.modus === "faller" || this.modus === "død") ? this.speil : 1);
  }

  /**
   * Nedslag i nærheten (avstand d m). Trykket bygger seg opp med gjentatt ild: løpende kaster seg ned,
   * liggende blir liggende (og dukker), den som skyter slutter når trykket blir høyt.
   */
  undertrykk(nå, d = UNDERTRYKK_M / 2) {
    const tr = this.trykk(nå) + (d < 2 ? 0.9 : d < 5 ? 0.6 : 0.3);
    this.trykkVerdi = Math.min(8, tr); this.trykkT = nå;
    if (this.modus === "løper" || this.modus === "reiser") { if (Math.random() < Math.min(0.98, 0.75 + 0.15 * tr)) this.settModus("kaster", nå, 0.4, 0.4); }
    else if (this.modus === "ligger") {
      this.varighet = Math.max(this.varighet, nå - this.t0 + rand(1500, 3500) * (1 + tr * 0.4));
      if (tr >= TRYKK_HOLDT_NEDE && !this.dukker) { this.dukker = true; this.settModus("ligger", nå, rand(2, 4), 0.35); }
    } else if (this.modus === "skyter" && (tr >= TRYKK_SKYTER_IKKE || Math.random() < 0.5)) {
      this.dukker = tr >= TRYKK_HOLDT_NEDE;
      this.settModus("ligger", nå, rand(2, 4), 0.3);
    }
  }

  treff(nå) { this.settModus("faller", nå, 0.7, 0.7); }
}

// ------------------------------------------------------------------ gruppe
export class Fiender {
  constructor({ lyd, påTreff } = {}) {
    this.lyd = lyd;
    this.påTreff = påTreff ?? (() => {});
    this.soldater = [];
    this.forrigeNå = null;
  }

  /** Send `antall` soldater ut fra linja a–b ({x, z} i meter). */
  send(a, b, antall) {
    const nå = performance.now();
    let lx = b.x - a.x, lz = b.z - a.z;
    if (Math.hypot(lx, lz) < 2) { // bare et punkt: spre dem 10 m på tvers av skuddretningen
      const d = Math.hypot(a.x, a.z) || 1;
      a = { x: a.x - 5 * a.z / d, z: a.z + 5 * a.x / d };
      lx = 10 * b.z / d; lz = -10 * b.x / d;
    }
    const rekkefølge = [...Array(antall).keys()].sort(() => Math.random() - 0.5);
    for (let i = 0; i < antall; i++) {
      const t = antall === 1 ? 0.5 : i / (antall - 1);
      const x = a.x + lx * t + rand(-0.8, 0.8), z = a.z + lz * t + rand(-0.8, 0.8);
      this.soldater.push(new Soldat(x, Math.max(10, z), 0.2 + rekkefølge[i] * rand(0.25, 0.6), nå));
    }
  }

  fjern() { this.soldater = []; }

  get antallLevende() { return this.soldater.filter((s) => s.levende).length; }
  get antallTruffet() { return this.soldater.filter((s) => !s.levende).length; }
  antallHoldtNede(nå = performance.now()) { return this.soldater.filter((s) => s.holdtNede(nå)).length; }

  /** Oppdater animasjon og treff mot våpenets skudd. Returnerer true hvis noe må tegnes på nytt. */
  oppdater(nå, skudd = []) {
    const forrige = this.forrigeNå ?? nå;
    this.forrigeNå = nå;
    if (!this.soldater.length) return false;
    const dt = Math.min(0.1, (nå - forrige) / 1000);

    for (const s of this.soldater) s.oppdater(nå, dt, this.lyd);
    if (nå > forrige) this.sjekkSkudd(forrige, nå, skudd);
    return this.soldater.some((s) => s.modus !== "død") || this.soldater.some((s) => nå - s.t0 < 100);
  }

  sjekkSkudd(t0, t1, skudd) {
    const mål = this.soldater.filter((s) => s.levende && s.synlig);
    if (!mål.length) return;
    for (const sk of skudd) {
      const treffT = sk.bane.treff?.t ?? Infinity;
      let τ0 = (t0 - sk.tStart) / 1000;
      const τ1 = Math.min((t1 - sk.tStart) / 1000, treffT);
      if (τ1 <= 0 || τ0 >= treffT) continue;
      τ0 = Math.max(0, τ0);
      const p0 = posVed(sk.bane.punkter, τ0), p1 = posVed(sk.bane.punkter, τ1);
      for (const s of mål) {
        if (!s.levende) continue;
        // Kulen passerer soldatens avstand i dette tidssteget?
        if (s.z >= p0.z && s.z < p1.z && p1.z > p0.z) {
          const f = (s.z - p0.z) / (p1.z - p0.z);
          const bx = p0.x + (p1.x - p0.x) * f, by = p0.y + (p1.y - p0.y) * f;
          if (Math.abs(bx - s.x) < s.treffbredde && by >= 0 && by < s.treffhøyde) { this.registrerTreff(s, t1); continue; }
        }
      }
      // Nedslag i dette tidssteget: treff på liggende kropp (kroppen strekker seg bort fra oss) + undertrykking
      if (sk.bane.treff && τ1 >= treffT && (t0 - sk.tStart) / 1000 < treffT) {
        const t = sk.bane.treff;
        for (const s of mål) {
          if (!s.levende) continue;
          if (s.pose.hode[1] < 0.6 && Math.abs(t.x - s.x) < 0.3 && t.z >= s.z - 0.2 && t.z <= s.z + 1.6) { this.registrerTreff(s, t1); continue; }
          const d = Math.hypot(t.x - s.x, t.z - s.z);
          if (d < UNDERTRYKK_M) s.undertrykk(t1, d);
        }
      }
    }
  }

  registrerTreff(s, nå) {
    s.treff(nå);
    this.påTreff(s, this.antallLevende);
  }

  // ------------------------------------------------------------------ tegning
  // v = {g, p, tilSkjerm, s, nå}
  tegn(v) {
    const { g, p, tilSkjerm, s: skala, nå } = v;
    const synlige = this.soldater.filter((s) => s.synlig).sort((a, b) => b.z - a.z);
    g.save();
    g.lineCap = "round"; g.lineJoin = "round";
    for (const s of synlige) {
      const q = p.punkt(s.x, 0, s.z);
      if (!q) continue;
      const fot = tilSkjerm(q.x, q.y);
      const k = Math.max(p.f / s.z * skala, MIN_PX / 1.75);
      const P = (l) => [fot.x + s.pose[l][0] * k, fot.y - s.pose[l][1] * k];
      const linje = (a, b, w, farge = FARGE) => {
        g.strokeStyle = farge; g.lineWidth = Math.max(1, w * k);
        g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
      };
      const nakke = P("nakke"), hofte = P("hofte");
      const skuldV = [nakke[0] - 0.17 * k, nakke[1] + 0.05 * k], skuldH = [nakke[0] + 0.17 * k, nakke[1] + 0.05 * k];
      // Bein
      linje(hofte, P("kneV"), 0.16); linje(P("kneV"), P("fotV"), 0.14);
      linje(hofte, P("kneH"), 0.16); linje(P("kneH"), P("fotH"), 0.14);
      // Kropp
      linje(nakke, hofte, 0.36);
      linje(skuldV, skuldH, 0.16);
      // Armer og våpen
      linje(skuldV, P("håndV"), 0.11); linje(skuldH, P("håndH"), 0.11);
      const hV = P("håndV"), hH = P("håndH");
      const vx = hH[0] - hV[0], vy = hH[1] - hV[1];
      linje([hV[0] - vx * 0.3, hV[1] - vy * 0.3], [hH[0] + vx * 0.5, hH[1] + vy * 0.5], 0.06, VÅPENFARGE);
      // Hode med hjelm
      const h = P("hode");
      g.fillStyle = HJELM;
      g.beginPath(); g.arc(h[0], h[1], Math.max(1.5, 0.12 * k), 0, Math.PI * 2); g.fill();
      // Munningsflamme når han skyter
      if (s.blinkTil > nå) {
        const r = Math.max(2.5, 0.22 * k);
        g.save(); g.globalCompositeOperation = "lighter";
        const gr = g.createRadialGradient(hH[0], hH[1], 0, hH[0], hH[1], r);
        gr.addColorStop(0, "rgba(255,255,220,1)"); gr.addColorStop(0.4, "rgba(255,200,80,.9)"); gr.addColorStop(1, "rgba(255,90,0,0)");
        g.fillStyle = gr; g.beginPath(); g.arc(hH[0], hH[1], r, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    }
    g.restore();
  }
}

/** Tegn startlinja som en stiplet rød linje på bakken. */
export function tegnStartlinje(v, a, b, aktiv) {
  const { g, p, tilSkjerm } = v;
  const pk = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, q = p.punkt(a.x + (b.x - a.x) * t, 0, a.z + (b.z - a.z) * t);
    if (q) pk.push(tilSkjerm(q.x, q.y));
  }
  if (!pk.length) return;
  g.save();
  g.lineCap = "round";
  const strek = () => { g.beginPath(); pk.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.stroke(); };
  g.strokeStyle = "rgba(0,0,0,.7)"; g.lineWidth = 6; strek();
  g.strokeStyle = aktiv ? "#ff3b3b" : "rgba(255,70,70,.75)"; g.lineWidth = 3; g.setLineDash([10, 7]); strek();
  g.setLineDash([]);
  for (const q of [pk[0], pk.at(-1)]) {
    g.fillStyle = "#ff3b3b"; g.strokeStyle = "#000"; g.lineWidth = 2;
    g.beginPath(); g.arc(q.x, q.y, 6, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  g.restore();
}
