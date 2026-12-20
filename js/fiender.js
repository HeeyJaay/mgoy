// Fiender: animerte soldater som kommer opp fra en startlinje på bakken, rykker fram mot oss i
// byks (løper, kaster seg ned, ligger i dekning), setter seg noen ganger på kne og skyter tilbake,
// og faller om og blir liggende hvis de treffes av MG-ilden.
//
// Koordinater som ellers i appen: x = side (m, + høyre), y = høyde, z = avstand framover.
// Soldatene ses forfra (de vender mot oss), så posene er definert i et frontplan:
// u = side (m) og v = høyde (m) relativt til fotpunktet.
import { posVed } from "./ballistikk.js";
import { Kjøretøy } from "./kjoretoy.js";
import { Figurer } from "./figur.js";

const MIN_PX = 14;          // minste figurhøyde (px) i hjelpemodus («Forstørr fiender»)
const FIGUR_3D_PX = 20;     // figurer høyere enn dette (px) tegnes med 3D-modellen når den er lastet
const UNDERTRYKK_M = 10;    // nedslag nærmere enn dette får løpende soldater til å kaste seg ned
// Undertrykking bygger seg opp: hvert nærtreff øker «trykket», som synker igjen med halveringstid TRYKK_HALVERING.
// Høyt trykk = soldaten blir liggende med hodet nede, skyter ikke tilbake og venter lenge før han rykker fram.
const TRYKK_HALVERING_MS = 6000;
const TRYKK_SKYTER_IKKE = 1.2, TRYKK_HOLDT_NEDE = 2.5;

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
// Typer: «infanteri» rykker fram i byks; «mg» (MG-lag) stopper tidligere og skyter mer og lenger; «skarpskytter»
// blir liggende der han dukker opp og skyter enkeltskudd innimellom. Med rute følger soldaten ruta (forskjøvet
// like mye som han sto fra midten av startlinja) og stopper ved siste punkt.
class Soldat {
  constructor(x, z, forsinkelse, nå, { type = "infanteri", rute = [] } = {}) {
    this.x = x; this.z = z;
    this.type = type;
    this.rute = rute; this.ri = 0;
    this.startAvstand = Math.hypot(x, z);
    this.stopp = type === "skarpskytter" ? Infinity : type === "mg" ? Math.max(120, this.startAvstand * 0.7) : Math.max(40, this.startAvstand * 0.4); // går ikke nærmere enn dette
    this.fart = rand(3.0, 4.6);
    this.speil = Math.random() < 0.5 ? -1 : 1;
    this.frø = Math.random();
    this.φ = Math.random() * 6;
    this.pose = SKJULT;
    this.blinkTil = 0;
    this.trykkVerdi = 0; this.trykkT = nå;
    this.settModus("skjult", nå, forsinkelse);
  }

  get levende() { return this.modus !== "faller" && this.modus !== "død"; }
  get synlig() { return this.modus !== "skjult"; }
  get avstand() { return Math.hypot(this.x, this.z); }
  get beveger() { return this.modus === "løper" || this.modus === "reiser"; }

  /** Neste punkt på ruta (hopper over punkter han er framme ved), eller null når ruta er gått. */
  nesteRutepunkt() {
    while (this.ri < this.rute.length && Math.hypot(this.rute[this.ri].x - this.x, this.rute[this.ri].z - this.z) < 4) this.ri++;
    return this.ri < this.rute.length ? this.rute[this.ri] : null;
  }
  /** Framme: ruta er gått, eller (uten rute) nær nok oss. */
  get framme() {
    if (this.type === "skarpskytter") return true;
    if (this.rute.length) return !this.nesteRutepunkt();
    return this.avstand <= this.stopp + 1;
  }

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
      // Neste byks: 8–20 m mot neste punkt på ruta (eller mot oss), med litt sidevariasjon
      const rp = this.rute.length ? this.nesteRutepunkt() : null;
      const mål = rp ?? { x: 0, z: 0 };
      const dx = mål.x - this.x, dz = mål.z - this.z, d = Math.hypot(dx, dz);
      const L = Math.min(rand(8, 20) * (this.type === "mg" ? 0.8 : 1), rp ? d + 1 : this.avstand - this.stopp + 1);
      this.fart = rand(2.8, 5.2) * (this.type === "mg" ? 0.8 : 1); // tempoet varierer fra byks til byks
      this.sving = rand(0.08, 0.22) * (Math.random() < 0.5 ? -1 : 1); // svinger litt underveis
      const vinkel = Math.atan2(dx, dz) + rand(-0.25, 0.25);
      this.byksMål = { x: this.x + Math.sin(vinkel) * Math.max(1, L), z: this.z + Math.cos(vinkel) * Math.max(1, L) };
    }
    if (m === "skyter") { this.nesteSkudd = nå + rand(300, 900); this.byge = 0; }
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
      case "reiser":
        if (ferdig) { if (this.type === "skarpskytter") this.settModus("kaster", nå, 0.5, 0.5); else this.settModus("løper", nå, Infinity, 0.25); }
        break;
      case "løper": {
        const dx = this.byksMål.x - this.x, dz = this.byksMål.z - this.z, l = Math.hypot(dx, dz);
        const steg = this.fart * dt;
        if (l <= steg || (!this.rute.length && this.avstand <= this.stopp)) this.settModus("kaster", nå, 0.45, 0.45);
        else {
          // Løper ikke snorrett: retningen pendler litt rundt målet for byksen
          const a = Math.atan2(dx, dz) + this.sving * Math.sin(this.φ * 0.35);
          this.x += Math.sin(a) * steg; this.z += Math.cos(a) * steg; this.φ += steg * 2.4;
        }
        break;
      }
      case "kaster": if (ferdig) { this.dukker = this.trykk(nå) >= TRYKK_HOLDT_NEDE; this.settModus("ligger", nå, rand(2, 5), 0.1); } break;
      case "ligger":
        if (ferdig) {
          const framme = this.framme;
          const r = Math.random(), tr = this.trykk(nå);
          const dukket = this.dukker;
          const mg = this.type === "mg", skarp = this.type === "skarpskytter";
          this.dukker = tr >= TRYKK_HOLDT_NEDE;
          if (this.dukker) this.settModus("ligger", nå, rand(2, 4), dukket ? 0.1 : 0.5);          // holdt nede
          else if (tr >= TRYKK_SKYTER_IKKE) this.settModus("ligger", nå, rand(1.5, 3), dukket ? 0.6 : 0.1); // våger seg ikke opp ennå
          else if (framme) {
            const p = mg ? 0.85 : skarp ? 0.45 : 0.6;
            if (r < p) { this.liggendeSkyting = mg || skarp || r < 0.4; this.settModus("skyter", nå, mg ? rand(4, 9) : skarp ? rand(3, 6) : rand(2.5, 6), 0.4); }
            else this.settModus("ligger", nå, skarp ? rand(4, 9) : rand(2, 5), 0.1);
          } else if (r < (mg ? 0.2 : 0.35)) { this.liggendeSkyting = mg; this.settModus("skyter", nå, rand(2, 5), 0.45); }
          else this.settModus("reiser", nå, 0.5, 0.5);
        }
        break;
      case "skyter":
        if (nå >= this.nesteSkudd && nå - this.t0 > this.overgang) {
          this.blinkTil = nå + 70;
          lyd?.fjernskudd?.(this.avstand);
          if (this.type === "mg") { // byger på 5–10 skudd
            this.byge = (this.byge ?? 0) + 1;
            if (this.byge >= 5 + Math.floor(this.frø * 6)) { this.byge = 0; this.nesteSkudd = nå + rand(800, 2000); }
            else this.nesteSkudd = nå + rand(70, 95);
          } else this.nesteSkudd = nå + (this.type === "skarpskytter" ? rand(2500, 6000) : rand(350, 1400));
        }
        if (ferdig) this.settModus("ligger", nå, rand(1.5, 4), 0.4);
        break;
      case "faller": if (ferdig) this.settModus("død", nå, Infinity, 0); break;
    }
    const k = this.overgang > 0 ? myk(Math.min(1, (nå - this.t0) / this.overgang)) : 1;
    this.pose = blend(this.fraPose, this.målPose(), k, (this.modus === "faller" || this.modus === "død") ? this.speil : 1);
    // Liggende som ikke er holdt nede, løfter hodet litt og ser seg rundt
    if (this.modus === "ligger" && !this.dukker && k >= 1) {
      const t = nå / 1000 + this.frø * 20;
      this.pose.hode = [this.pose.hode[0] + 0.05 * Math.sin(t * 0.9), this.pose.hode[1] + 0.03 * Math.max(0, Math.sin(t * 0.37))];
    }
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
  constructor({ lyd, påTreff, underlag, dis, grunn } = {}) {
    this.lyd = lyd;
    this.grunn = grunn ?? (() => 0); // (x, z) -> bakkens høyde (m) over kamerastedet
    this.underlag = underlag; // (x, z) -> {r, g, b} bakkefargen der soldaten er
    this.dis = dis;           // () -> {r, g, b} fargen like over horisonten (luftperspektiv)
    this.forstørr = false;    // hjelpemodus: minst MIN_PX høye figurer
    this.figurer = new Figurer(); // 3D-modellen (lastes av ui)
    this.bruk3D = true;
    this.påTreff = påTreff ?? (() => {});
    this.soldater = [];
    this.kjøretøy = [];
    this.kjøretøytreff = null; // (kjøretøy, ute) – settes av ui
    this.forrigeNå = null;
  }

  /**
   * Send `antall` soldater ut fra linja a–b ({x, z} i meter). type: infanteri | mg | skarpskytter.
   * rute: punkter de følger (hver soldat forskjøvet like mye som han står fra midten av linja).
   */
  send(a, b, antall, { type = "infanteri", rute = [], forsinkelse = 0.2 } = {}) {
    const nå = performance.now();
    let lx = b.x - a.x, lz = b.z - a.z;
    if (Math.hypot(lx, lz) < 2) { // bare et punkt: spre dem 10 m på tvers av skuddretningen
      const d = Math.hypot(a.x, a.z) || 1;
      a = { x: a.x - 5 * a.z / d, z: a.z + 5 * a.x / d };
      lx = 10 * b.z / d; lz = -10 * b.x / d;
    }
    const rekkefølge = [...Array(antall).keys()].sort(() => Math.random() - 0.5);
    const mx = a.x + lx / 2, mz = a.z + lz / 2;
    for (let i = 0; i < antall; i++) {
      const t = antall === 1 ? 0.5 : i / (antall - 1);
      const x = a.x + lx * t + rand(-0.8, 0.8), z = a.z + lz * t + rand(-0.8, 0.8);
      const ox = (x - mx) * 0.6, oz = (z - mz) * 0.6;
      const r = rute.map((q) => ({ x: q.x + ox + rand(-1.5, 1.5), z: q.z + oz + rand(-1.5, 1.5) }));
      this.soldater.push(new Soldat(x, Math.max(10, z), forsinkelse + rekkefølge[i] * rand(0.25, 0.6), nå, { type, rute: r }));
    }
  }

  /** Send kjøretøy fra linja a–b (i kolonne langs ruta). type: lett | pansret. */
  sendKjøretøy(a, b, antall, { type = "lett", rute = [], avsitting = 0 } = {}) {
    const nå = performance.now();
    for (let i = 0; i < antall; i++) {
      const t = antall === 1 ? 0.5 : i / (antall - 1);
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      this.kjøretøy.push(new Kjøretøy({ x, z: Math.max(20, z), type, rute: rute.map((q) => ({ x: q.x + (x - (a.x + b.x) / 2) * 0.3, z: q.z })), forsinkelse: 0.5 + i * rand(2, 4), nå, avsitting, grunn: this.grunn }));
    }
  }

  fjern() { this.soldater = []; this.kjøretøy = []; }

  get antallLevende() { return this.soldater.filter((s) => s.levende).length; }
  get antallTruffet() { return this.soldater.filter((s) => !s.levende).length; }
  get antallKjøretøy() { return this.kjøretøy.filter((k) => k.synlig).length; }
  get antallKjøretøyUte() { return this.kjøretøy.filter((k) => !k.levende).length; }
  antallHoldtNede(nå = performance.now()) { return this.soldater.filter((s) => s.holdtNede(nå)).length; }
  /** Alt skytteren kan skyte på: levende, synlige soldater og kjøretøy. */
  alleMål() { return [...this.soldater, ...this.kjøretøy].filter((s) => s.levende && s.synlig); }

  /** Oppdater animasjon og treff mot våpenets skudd. Returnerer true hvis noe må tegnes på nytt. */
  oppdater(nå, skudd = []) {
    const forrige = this.forrigeNå ?? nå;
    this.forrigeNå = nå;
    if (!this.soldater.length && !this.kjøretøy.length) return false;
    const dt = Math.min(0.1, (nå - forrige) / 1000);

    for (const s of this.soldater) s.oppdater(nå, dt, this.lyd);
    for (const k of this.kjøretøy) {
      const h = k.oppdater(nå, dt, this.lyd);
      if (h?.avsitt) this.sittAv(k, h.avsitt);
    }
    if (nå > forrige) this.sjekkSkudd(forrige, nå, skudd);
    return this.soldater.some((s) => s.modus !== "død") || this.soldater.some((s) => nå - s.t0 < 100) || this.kjøretøy.some((k) => k.synlig);
  }

  /** Soldater sitter av bak kjøretøyet og rykker fram derfra. */
  sittAv(k, n) {
    const [ax, , az] = k.verden(-k.T.L / 2 - 2, 0, -3), [bx, , bz] = k.verden(-k.T.L / 2 - 2, 0, 3);
    this.send({ x: ax, z: az }, { x: bx, z: bz }, n, { forsinkelse: 0.4 });
  }

  sjekkSkudd(t0, t1, skudd) {
    const mål = this.soldater.filter((s) => s.levende && s.synlig);
    const kjt = this.kjøretøy.filter((k) => k.levende && k.synlig);
    if (!mål.length && !kjt.length) return;
    for (const sk of skudd) {
      if (sk.stoppet) continue;
      const treffT = sk.bane.treff?.t ?? Infinity;
      let τ0 = (t0 - sk.tStart) / 1000;
      const τ1 = Math.min((t1 - sk.tStart) / 1000, treffT);
      if (τ1 <= 0 || τ0 >= treffT) continue;
      τ0 = Math.max(0, τ0);
      const p0 = posVed(sk.bane.punkter, τ0), p1 = posVed(sk.bane.punkter, τ1);
      // Kjøretøy: kula stopper i det (gnister i panser) – MG-ild setter lette kjøretøy ut av spill etter hvert
      let stoppet = false;
      for (const k of kjt) {
        if (!k.levende || sk.virkning) continue;
        const f = k.kryss(p0, p1);
        if (f == null) continue;
        const pt = { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f, z: p0.z + (p1.z - p0.z) * f };
        sk.stoppet = { t: τ0 + (τ1 - τ0) * f, ...pt };
        if (k.truffet(t1, pt)) this.kjøretøyUte(k, t1);
        stoppet = true; break;
      }
      if (stoppet) continue;
      for (const s of mål) {
        if (!s.levende) continue;
        // Kulen passerer soldatens avstand i dette tidssteget?
        if (s.z >= p0.z && s.z < p1.z && p1.z > p0.z) {
          const f = (s.z - p0.z) / (p1.z - p0.z);
          const bx = p0.x + (p1.x - p0.x) * f, by = p0.y + (p1.y - p0.y) * f;
          const hø = by - this.grunn(s.x, s.z); // høyde over soldatens bakke
          if (Math.abs(bx - s.x) < s.treffbredde && hø >= 0 && hø < s.treffhøyde) { this.registrerTreff(s, t1); continue; }
        }
      }
      // Nedslag i dette tidssteget: treff på liggende kropp (kroppen strekker seg bort fra oss) + undertrykking
      if (sk.bane.treff && τ1 >= treffT && (t0 - sk.tStart) / 1000 < treffT) {
        const t = sk.bane.treff;
        if (sk.virkning) {
          // Granat mot kjøretøy: treff innenfor kassen (+1 m)
          for (const k of kjt) {
            if (!k.levende) continue;
            const f = k.kryss({ x: t.x - sk.bane.treff.vel.x * 0.02, y: t.y + 0.5, z: t.z - sk.bane.treff.vel.z * 0.02 }, { x: t.x + sk.bane.treff.vel.x * 0.01, y: t.y + 0.5, z: t.z + sk.bane.treff.vel.z * 0.01 });
            const nær = Math.hypot(t.x - k.x, t.z - k.z) < Math.max(k.T.L, k.T.B) / 2 + 1;
            if ((f != null || nær) && k.truffet(t1, { x: t.x, y: t.y + 1, z: t.z }, { granat: sk.ammo })) this.kjøretøyUte(k, t1);
          }
          // Granat: soldater innen dødelig radius faller (liggende er vanskeligere å ramme), flere holdes nede
          for (const s of mål) {
            if (!s.levende) continue;
            const d = Math.hypot(t.x - s.x, t.z - s.z), r = sk.virkning.dødelig * (s.pose.hode[1] < 0.6 ? 0.6 : 1);
            if (d < r && Math.random() < 1 - (d / r) * 0.5) this.registrerTreff(s, t1);
            else if (d < sk.virkning.undertrykk) { s.undertrykk(t1, Math.min(d, UNDERTRYKK_M * 0.3)); s.undertrykk(t1, d); }
          }
          continue;
        }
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

  /** Et kjøretøy er satt ut av spill: mannskapet (eller de som skulle sitte av) kommer seg ut. */
  kjøretøyUte(k, nå) {
    if (k.avsitting) { this.sittAv(k, Math.min(k.avsitting, 3)); k.avsitting = 0; }
    this.påTreff(k, this.antallLevende);
  }

  /** Farger for et kjøretøy: luftperspektiv mot disen, og støvfargen fra bakken. */
  kjøretøyFarger(k, dis) {
    const luft = 1 - Math.exp(-k.avstand / 2200);
    const bakke = this.underlag?.(k.x, k.z) ?? { r: 120, g: 110, b: 80 };
    return {
      farge: (c) => `rgb(${c.map((x, i) => Math.round(x + ([dis.r, dis.g, dis.b][i] - x) * luft)).join(",")})`,
      støv: `${Math.round(bakke.r * 0.9 + 30)},${Math.round(bakke.g * 0.85 + 25)},${Math.round(bakke.b * 0.8 + 20)}`,
    };
  }

  // ------------------------------------------------------------------ tegning
  // v = {g, p, tilSkjerm, s, nå}
  //
  // Realisme: soldatene tegnes i riktig størrelse (en soldat på 400 m er bare noen få piksler – man
  // ser ham på bevegelse, silhuett og kontrast), med uniform som tar farge av terrenget, luftperspektiv
  // (blekere og blåligere langt unna), skygge på bakken og gress som skjuler føtter og liggende kropp.
  // «forstørr» (hjelpemodus) gir minst MIN_PX høye figurer, som før.
  // filter(x, z) -> true for det som skal tegnes nå (tegnes i lag etter dybde, så dekning i bildet skjuler det bak)
  tegn(v, filter = null) {
    const { g, p, tilSkjerm, s: skala, nå } = v;
    const synlige = [...this.soldater, ...this.kjøretøy].filter((s) => s.synlig && (!filter || filter(s.x, s.z))).sort((a, b) => b.avstand - a.avstand);
    const dis = this.dis?.() ?? { r: 200, g: 208, b: 212 };
    g.save();
    g.lineCap = "round"; g.lineJoin = "round";
    for (const s of synlige) {
      if (s.kjøretøy) { g.save(); s.tegn(v, this.kjøretøyFarger(s, dis)); g.restore(); continue; }
      const q = p.punkt(s.x, p.grunnY(s.x, s.z), s.z);
      if (!q) continue;
      const fot = tilSkjerm(q.x, q.y);
      const ekte = p.skalaVed(s.x, s.z) * skala;                     // piksler per meter
      const k = this.forstørr ? Math.max(ekte, MIN_PX / 1.75) : ekte;
      this.oppdaterFarger(s, dis);
      const F = s.farger;
      const P = (l) => [fot.x + s.pose[l][0] * k, fot.y - s.pose[l][1] * k];
      const pt = (u, h) => [fot.x + u * k, fot.y - h * k];
      // Linje med bredde i meter; tynnere enn 1 px tegnes som 1 px med tilsvarende gjennomsiktighet
      const linje = (a, b, w, farge) => {
        const px = w * k;
        g.globalAlpha = Math.min(1, px);
        g.strokeStyle = farge; g.lineWidth = Math.max(1, px);
        g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
        g.globalAlpha = 1;
      };
      const flate = (punkter, farge) => {
        g.fillStyle = farge;
        g.beginPath(); punkter.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill();
      };
      const liten = 1.8 * k < 7; // under ~7 px høy: detaljer synes ikke, tegn bare silhuetten

      // Skygge på bakken (sola fra venstre og ovenfra; bakken ses svært flatt fra vår høyde)
      const ligger = s.pose.hode[1] < 0.6;
      const bredde = ligger ? 0.75 : 0.45;
      const flat = Math.max(0.04, p.kamerahøyde / Math.hypot(s.x, s.z));
      g.fillStyle = `rgba(0,0,0,${s.modus === "død" ? 0.25 : 0.22})`;
      g.beginPath();
      g.ellipse(fot.x + 0.25 * k, fot.y + 0.5 * flat * k, Math.max(0.8, (bredde + 0.3) * k), Math.max(0.4, (ligger ? 1.4 : 0.5) * flat * k), 0, 0, Math.PI * 2);
      g.fill();

      // 3D-modellen når figuren er stor nok på skjermen
      let mun3D = null, tegnet3D = false;
      if (this.bruk3D && this.figurer.klar && 1.8 * k >= FIGUR_3D_PX && s.modus !== "skjult") {
        const a = this.anker3D(v, s, fot, k / ekte, dis);
        if (a) { mun3D = this.figurer.tegn(g, s, nå, a); tegnet3D = true; }
      }

      const nakke = P("nakke"), hofte = P("hofte"), hode = P("hode");
      const hV = P("håndV"), hH = P("håndH");
      const ux = nakke[0] - hofte[0], uy = nakke[1] - hofte[1], ul = Math.hypot(ux, uy) || 1;
      const nx = -uy / ul, ny = ux / ul; // på tvers av overkroppen
      const skulder = (sd) => [nakke[0] + nx * 0.19 * k * sd - ux / ul * 0.03 * k, nakke[1] + ny * 0.19 * k * sd - uy / ul * 0.03 * k];
      const sV = skulder(-1), sH = skulder(1);
      const albue = (sk, h, sd) => {
        const mx = (sk[0] + h[0]) / 2, my = (sk[1] + h[1]) / 2;
        return [mx + nx * 0.07 * k * sd, my + 0.06 * k]; // albuen litt ut og ned
      };

      if (tegnet3D) {
        // tegnet over
      } else if (liten) {
        // Silhuett: kropp, bein og hode som noen få flekker – nok til at bevegelse og form synes
        linje(hofte, P("fotV"), 0.2, F.mørk); linje(hofte, P("fotH"), 0.2, F.mørk);
        linje(nakke, hofte, 0.4, F.base);
        linje(sV, hV, 0.13, F.mørk); linje(sH, hH, 0.13, F.mørk);
        linje(hode, hode, 0.27, F.hjelm);
      } else {
        // Bein: lår og legg, støvler
        for (const [kne, fotP, fjern] of [[P("kneV"), P("fotV"), true], [P("kneH"), P("fotH"), false]]) {
          const c = fjern ? F.mørk : F.base;
          linje(hofte, kne, 0.17, c); linje(kne, fotP, 0.14, c);
          linje(fotP, [fotP[0] + (fotP[0] - kne[0]) * 0.15, fotP[1] + 0.02 * k], 0.12, F.støvel);
        }
        // Overkropp: avsmalnende mot hofta, lysere øverst (lys ovenfra)
        const kropp = [
          [sV[0], sV[1]], [sH[0], sH[1]],
          [hofte[0] + nx * 0.15 * k, hofte[1] + ny * 0.15 * k], [hofte[0] - nx * 0.15 * k, hofte[1] - ny * 0.15 * k],
        ];
        const gr = g.createLinearGradient(nakke[0], nakke[1], hofte[0], hofte[1]);
        gr.addColorStop(0, F.lys); gr.addColorStop(1, F.base);
        flate(kropp, gr);
        // Stridsvest / magasinlommer og belte
        const vest = (a, b) => [nakke[0] + (hofte[0] - nakke[0]) * a, nakke[1] + (hofte[1] - nakke[1]) * a, b];
        const [vx1, vy1] = vest(0.35), [vx2, vy2] = vest(0.72);
        flate([[vx1 - nx * 0.15 * k, vy1 - ny * 0.15 * k], [vx1 + nx * 0.15 * k, vy1 + ny * 0.15 * k],
          [vx2 + nx * 0.14 * k, vy2 + ny * 0.14 * k], [vx2 - nx * 0.14 * k, vy2 - ny * 0.14 * k]], F.utstyr);
        const [bx, by] = vest(0.93);
        linje([bx - nx * 0.15 * k, by - ny * 0.15 * k], [bx + nx * 0.15 * k, by + ny * 0.15 * k], 0.05, F.utstyr);
        // Armer med albue, fjerneste arm mørkest
        const aV = albue(sV, hV, -1), aH = albue(sH, hH, 1);
        linje(sV, aV, 0.11, F.mørk); linje(aV, hV, 0.095, F.mørk);
        linje(sH, aH, 0.11, F.base); linje(aH, hH, 0.095, F.base);
        // Våpen (gevær) mellom hendene, stikker fram foran
        const vx = hH[0] - hV[0], vy = hH[1] - hV[1];
        linje([hV[0] - vx * 0.35, hV[1] - vy * 0.35], [hH[0] + vx * 0.55, hH[1] + vy * 0.55], 0.055, F.våpen);
        // Hender
        linje(hV, hV, 0.08, F.hud); linje(hH, hH, 0.08, F.hud);
        // Hode: ansikt (kamosminket, mørkt) og hjelm med trekk og kant
        linje(hode, hode, 0.17, F.ansikt);
        const r = 0.135 * k;
        g.fillStyle = F.hjelm;
        g.beginPath(); g.ellipse(hode[0], hode[1] - 0.025 * k, r, r * 0.82, 0, Math.PI, 0); g.closePath(); g.fill();
        linje([hode[0] - r * 1.08, hode[1] - 0.02 * k], [hode[0] + r * 1.08, hode[1] - 0.02 * k], 0.03, F.hjelmKant);
      }

      // Gress foran føttene: skjuler støvler og store deler av en liggende kropp
      if (s.gress > 0 && s.modus !== "skjult") {
        const h = s.gress, b = (ligger ? 0.95 : 0.4) + 0.15;
        g.fillStyle = F.gress;
        g.beginPath();
        g.moveTo(fot.x - b * k, fot.y + 0.5);
        const n = Math.max(3, Math.min(14, Math.round(b * k / 2.5)));
        for (let i = 0; i <= n; i++) {
          const u = -b + (2 * b * i) / n;
          const strå = h * (0.55 + 0.45 * Math.abs(Math.sin((i + s.frø * 17) * 2.3)));
          g.lineTo(fot.x + u * k, fot.y - strå * k);
          if (i < n) g.lineTo(fot.x + (u + b / n) * k, fot.y - strå * 0.45 * k);
        }
        g.lineTo(fot.x + b * k, fot.y + 0.5);
        g.closePath(); g.fill();
      }

      // Munningsflamme når han skyter – synes godt også på lang avstand
      if (s.blinkTil > nå) {
        const r = Math.max(2.5, 0.22 * k);
        const [mx, my] = mun3D ? [mun3D.x, mun3D.y] : liten ? P("håndH") : [hH[0] + (hH[0] - hV[0]) * 0.55, hH[1] + (hH[1] - hV[1]) * 0.55];
        g.save(); g.globalCompositeOperation = "lighter";
        const gr = g.createRadialGradient(mx, my, 0, mx, my, r);
        gr.addColorStop(0, "rgba(255,255,220,1)"); gr.addColorStop(0.4, "rgba(255,200,80,.9)"); gr.addColorStop(1, "rgba(255,90,0,0)");
        g.fillStyle = gr; g.beginPath(); g.arc(mx, my, r, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    }
    g.restore();
  }

  /**
   * Ankeret for 3D-figuren: fotpunktet på skjermen og skjermvektorene for én meter til høyre og én meter opp der
   * soldaten står (fra perspektivet, så det passer også i panorama og med helning), lys, kamuflasje og dis.
   */
  anker3D(v, s, fot, forstørr, dis) {
    const { p, tilSkjerm } = v;
    const y0 = p.grunnY(s.x, s.z), d = Math.hypot(s.x, s.z) || 1;
    const inn = [s.x / d, s.z / d], rett = [inn[1], -inn[0]];
    const P = (x, y, z) => { const q = p.punkt(x, y, z); return q && tilSkjerm(q.x, q.y); };
    const o = P(s.x, y0, s.z), opp = P(s.x, y0 + 1, s.z), h = P(s.x + rett[0], y0, s.z + rett[1]);
    if (!o || !opp || !h) return null;
    const f = forstørr;
    const L = [-0.5 * rett[0] - 0.35 * inn[0], 0.8, -0.5 * rett[1] - 0.35 * inn[1]], l = Math.hypot(...L);
    const bakke = this.underlag?.(s.x, s.z) ?? { r: 95, g: 110, b: 60 };
    return {
      fot, akse: [(h.x - o.x) * f, (h.y - o.y) * f, (opp.x - o.x) * f, (opp.y - o.y) * f], rett, inn,
      lys: L.map((x) => x / l), kamo: [bakke.r / 255, bakke.g / 255, bakke.b / 255], dis: [dis.r / 255, dis.g / 255, dis.b / 255],
      luft: 1 - Math.exp(-s.avstand / 2200),
    };
  }

  /**
   * Farger for en soldat: uniformen tar litt farge av bakken der han er (kamuflasje), og alt blandes
   * mot disfargen over horisonten etter avstand (luftperspektiv). Regnes på nytt når han har flyttet seg.
   */
  oppdaterFarger(s, dis) {
    if (s.farger && Math.hypot(s.x - s.fargeX, s.z - s.fargeZ) < 4) return;
    s.fargeX = s.x; s.fargeZ = s.z;
    const bakke = this.underlag?.(s.x, s.z) ?? { r: 95, g: 110, b: 60 };
    const luft = 1 - Math.exp(-s.avstand / 2200);
    const bland = (c, m, t) => ({ r: c.r + (m.r - c.r) * t, g: c.g + (m.g - c.g) * t, b: c.b + (m.b - c.b) * t });
    const lag = (c, lys = 1) => {
      const d = bland({ r: c.r * lys, g: c.g * lys, b: c.b * lys }, dis, luft);
      return `rgb(${Math.round(d.r)},${Math.round(d.g)},${Math.round(d.b)})`;
    };
    const uniform = bland({ r: 74, g: 80, b: 52 }, bakke, 0.3);
    s.farger = {
      base: lag(uniform), lys: lag(uniform, 1.22), mørk: lag(uniform, 0.72),
      utstyr: lag({ r: 58, g: 60, b: 42 }), støvel: lag({ r: 30, g: 28, b: 24 }),
      hjelm: lag(bland({ r: 70, g: 74, b: 50 }, bakke, 0.25), 0.95), hjelmKant: lag({ r: 45, g: 47, b: 33 }),
      ansikt: lag({ r: 92, g: 80, b: 62 }), hud: lag({ r: 120, g: 100, b: 78 }), våpen: lag({ r: 22, g: 22, b: 20 }),
      gress: lag(bland(bakke, { r: 60, g: 80, b: 35 }, 0.25), 0.92),
    };
    // Gress som skjuler – bare der bakken er grønn (ikke på vei, grus eller stein)
    s.gress = bakke.g > bakke.r * 1.05 && bakke.g > bakke.b * 1.15 ? 0.1 + s.frø * 0.14 : 0;
  }
}

/** Tegn startlinja som en stiplet rød linje på bakken. */
export function tegnStartlinje(v, a, b, aktiv) {
  const { g, p, tilSkjerm } = v;
  const pk = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, X = a.x + (b.x - a.x) * t, Z = a.z + (b.z - a.z) * t, q = p.punkt(X, p.grunnY(X, Z), Z);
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
