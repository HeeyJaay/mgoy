// Våpenet: salver, sporlys (hvert 3. skudd), nedslag, rikosjetter, munningsflamme og
// MG-pipa sett fra nr. 2, som ligger til venstre for skytteren på samme nivå.
// All geometri er i meter (x høyre, y høyde over bakken, z framover) og projiseres
// gjennom kalibreringens perspektivmodell, så pipe, kulebane og nedslag henger sammen.
import { AKTIVT as V, simuler, posVed, løsElevasjon, løsElevasjonMot, gauss } from "./ballistikk.js";
import { lagPatronmesher } from "./patroner.js";
import { effektVarighet, tegnGranatIFlukt, tegnGranatNedslag } from "./granater.js";
import { Kjede } from "./belte.js";

const patronmesher = new Map(); // kaliber/båndtype -> mesher (lages én gang)
const mesherFor = (pt, bånd) => {
  const k = `${pt.type}/${bånd}`;
  if (!patronmesher.has(k)) patronmesher.set(k, lagPatronmesher(pt.type, bånd, pt.deling));
  return patronmesher.get(k);
};

// Nr. 2 ligger til venstre for skytteren: munningen er ~0,55 m til høyre for nr. 2s øyne og litt
// under øyehøyde. Avstanden framover velges slik at munningen havner ved 72 % av bildebredden,
// uansett kameraets synsfelt (vidvinkel -> munningen nærmere, zoom -> lenger fram). Da kommer
// mekanismen (der båndet går inn og hylsene kastes ut) innenfor bildets høyre kant.
// Plasseringen kan velges (hvor nr. 2 ligger i forhold til skytteren): side = hvor langt til høyre for øyet
// munningen er (negativt = til venstre), foran = avstand framover (null = regnes ut slik at munningen havner
// ved 72 % / 28 % av bildebredden).
const MUNNING_UNDER = 0.12;
const MUNNING_SKJERM = 0.72; // (0.82 før: da lå mekanismen – båndet og hylseutkastet – utenfor bildet)
export const PLASSER = {
  venstre: { navn: "Til venstre for skytteren", side: 0.55, foran: null, tekst: "MG-en er foran og til høyre for deg" },
  høyre: { navn: "Til høyre for skytteren", side: -0.55, foran: null, tekst: "MG-en er foran og til venstre for deg" },
  bak: { navn: "Bak skytteren", side: 0.3, foran: 3.3, tekst: "skytteren ligger foran deg, MG-en er litt til høyre" },
};
const PLASS_NØKKEL = "mgoy.plass";
function lesPlass() {
  try {
    const d = JSON.parse(localStorage.getItem(PLASS_NØKKEL));
    if (d && Number.isFinite(d.side) && (d.foran === null || Number.isFinite(d.foran))) return { id: d.id ?? "egen", side: d.side, foran: d.foran };
  } catch {}
  return { id: "venstre", side: PLASSER.venstre.side, foran: null };
}
const JAKKE_R = 0.026, MUNNINGSBREMS_R = 0.019;
const STØV_MS = 2400, RØYK_MS = 1400, FLAMME_MS = 35, SPORLYS_HALE = 0.04;
const BÅND_RYKK_MS = 28;      // båndet rykker én patron fram på så lang tid etter hvert skudd
const BAKKE_UNDER_LØP = 0.33; // bakken der våpenet ligger, under løpets akse (m)

// Høydekart for båndhaugen: celler på 1 cm × 1 cm (x, z) med høyden på toppen av patronene der
const HAUG_CELLE = 0.01;
const haugNøkkel = (x, z) => (Math.floor(x / HAUG_CELLE) + 50000) * 100000 + Math.floor(z / HAUG_CELLE) + 50000;
/** Cellene en patron i båndet dekker: langs aksen (c) fra bunnen til spissen, og litt til hver side (t). */
function haugFotavtrykk(p, t, c, pt) {
  const ut = new Set(), L = pt.lengde;
  for (let s = 0; s <= L; s += 0.008) {
    const a = s - L * 0.55;
    for (const v of [-0.4, 0, 0.4]) {
      const x = p[0] + c[0] * a + t[0] * v * pt.deling, z = p[2] + c[2] * a + t[2] * v * pt.deling;
      ut.add(haugNøkkel(x, z));
    }
  }
  return [...ut];
}
const MAKS_HYLSER = 300;      // hylser og lenker som blir liggende (de eldste forsvinner)
const HAUG_R = 0.035;         // radius (m) som en liggende hylse løfter haugen innenfor

export class Vapen {
  constructor({ perspektiv, lyd, underlag }) {
    this.hentP = perspektiv;
    this.underlag = underlag ?? (() => null); // (x, z) -> {r, g, b} fargen på bakken der kula slår ned
    this.lyd = lyd;
    this.plass = lesPlass();
    this.skudd = [];
    this.teller = 0; // skudd totalt – hvert 3. er sporlys
    this.retning = { az: 0, el: 0 };
    this.visRetning = { az: 0, el: 0 };
    this.modell = null; // 3D-modell (modell3d.js) – settes når den er lastet, ellers tegnes pipa for hånd
    this.avfyrt = 0;            // skudd som faktisk er gått av (styrer båndet)
    this.sisteAvfyring = -1e9;
    this.hylser = [];           // hylser og lenker i lufta og på bakken
    this.igjen = V.ammunisjon ?? 200; // patroner igjen i båndet/kassen
    this.påTomt = null;         // kalles når siste patron er skutt
    this.påSnartTom = null;     // 30–40 igjen
    this.påPipeVarsel = null;   // pipa er varm: trenger pipebytte
    this.påPipeKrav = null;     // pipa er for varm: skytteren bytter selv
    this.løseBånd = [];         // tomme DM1-seksjoner som har falt av (MG3)
    this.nyttBånd();
    this.nyPipe();
  }

  /** Grense for «Snart tom!» (trekkes på nytt for hvert bånd). */
  nyttBånd() {
    if (!V.snartTom) { this.snartTomVed = -1; this.snartTomMeldt = true; return; } // magasin: ingen «Snart tom»
    const [a, b] = V.snartTom;
    this.snartTomVed = Math.round(a + Math.random() * (b - a));
    this.snartTomMeldt = false;
  }

  /** Ny (kald) pipe, med nye grenser for varsel, glød og krav. */
  nyPipe() {
    const P = V.pipe ?? { varsel: [300, 400], glød: [400, 500], krav: [500, 600] };
    const r = ([a, b]) => a + Math.random() * (b - a);
    this.pipeGrense = { varsel: r(P.varsel), glød: r(P.glød), krav: r(P.krav) };
    this.varmeVerdi = 0; this.varmeT = performance.now();
    this.pipeVarslet = false; this.pipeKrevd = false;
  }

  /** Pipevarmen i «skudd»: øker med hvert skudd, kjøles av med pipe.kjøling skudd per sekund. */
  varme(nå = performance.now()) {
    const k = V.pipe?.kjøling ?? 0.5;
    return Math.max(0, this.varmeVerdi - k * (nå - this.varmeT) / 1000);
  }

  /** Hvor mye pipa gløder (0–1). */
  glød(nå = performance.now()) {
    if (!V.pipe) return 0;
    const g = this.pipeGrense, v = this.varme(nå);
    return Math.max(0, Math.min(1, (v - g.glød) / Math.max(1, g.krav - g.glød)));
  }

  /** Pipebytte: kald pipe. */
  pipebytte() { this.nyPipe(); }

  /** Nytt bånd/ny kasse: full ammunisjon, båndene legges på nytt (det gamle tomme båndet faller av). */
  ladOm() {
    if (this.båndUt?.lengde) this.løsne(this.båndUt);
    this.båndUt = null;
    this.igjen = V.ammunisjon ?? 200;
    this.kjedeFor = null;
    this.nyttBånd();
  }

  /** En tom båndseksjon faller av og ned på bakken. */
  løsne(k) {
    k.løs = true;
    this.løseBånd.push(k);
    while (this.løseBånd.length > 6) this.løseBånd.shift();
  }

  /** Skudd som er lagt inn i en salve, men ikke gått av ennå. */
  get planlagt() { return this.skudd.filter((s) => !s.avfyrt && !s.rifle).length; }

  munning() {
    const p = this.hentP();
    if (!p?.kalibrert) return null;
    // rammeBredde = bildebredden (panorama: et vanlig 66°-bilde rundt klokka 12)
    const { side, foran } = this.plass;
    const z = foran ?? Math.min(3, Math.max(0.9, p.f * Math.abs(side) / ((MUNNING_SKJERM - 0.5) * p.rammeBredde)));
    return { x: side, y: Math.max(0.2, p.kamerahøyde - MUNNING_UNDER), z };
  }

  /** Velg hvor nr. 2 ligger i forhold til skytteren. id: «venstre», «høyre», «bak» eller «egen» (med side/foran). */
  settPlass(id, { side, foran } = {}) {
    this.plass = PLASSER[id] ? { id, side: PLASSER[id].side, foran: PLASSER[id].foran } : { id: "egen", side: side ?? this.plass.side, foran: foran ?? null };
    try { localStorage.setItem(PLASS_NØKKEL, JSON.stringify(this.plass)); } catch {}
    // Båndet, kveilen og hylsene ligger i verdenskoordinater rundt våpenet: legg dem på nytt der våpenet står nå
    this.kjedeFor = null; this.hylser = []; this.løseBånd = []; this.båndUt = null;
    if (this.skudd.length) this.stopp();
  }

  /** Bakkehøyde og hindringer for kulebanene (null uten terrengmodell = flat mark). */
  bakkeFn() {
    const dem = this.hentP()?.dem;
    if (!dem) return null;
    return (x, z, y) => dem.høyde(x, z) + (y < 60 && x * x + z * z > 400 ? dem.hindring(x, z) : 0);
  }

  /** Legg våpenet mot et bakkepunkt {x, z} uten å skyte. Returnerer {az, el}. */
  legg(mål) {
    const m = this.munning();
    if (!m) return null;
    const dx = mål.x - m.x, dz = mål.z - m.z, yMål = this.hentP()?.grunnY(mål.x, mål.z) ?? 0;
    this.retning = { az: Math.atan2(dx, dz), el: løsElevasjon(m.y, Math.hypot(dx, dz), yMål) };
    return this.retning;
  }

  /**
   * Skyt en salve mot bakkepunktet {x, z}. sveip: [fra, til] i radianer relativt til målet – våpenet
   * føres jevnt fra side til side gjennom bygen. Returnerer bygens varighet i ms.
   */
  salve(mål, antall, { sveip = null, sikteHøyde = 0 } = {}) {
    const m = this.munning();
    antall = Math.min(antall, this.igjen - this.planlagt); // ikke flere enn det er igjen i båndet
    if (!m || antall <= 0 || !this.legg(mål)) return 0;
    // Skarpskytter: sikt på et punkt over bakken (midt på målet), ikke på bakken foran det
    if (sikteHøyde) this.retning.el += sikteHøyde / Math.hypot(mål.x - m.x, mål.z - m.z);
    const { az, el } = this.retning;
    const nå = performance.now(), intervall = 60000 / V.kadens, forsink = 60;
    const sveipAz = (i) => sveip ? sveip[0] + (sveip[1] - sveip[0]) * (antall > 1 ? i / (antall - 1) : 0.5) : 0;
    this.sveip = sveip ? { t0: nå + forsink, t1: nå + forsink + (antall - 1) * intervall, az, fra: sveip[0], til: sveip[1] } : null;
    let drift = 0;
    const førsteNr = this.avfyrt + this.planlagt + 1;
    for (let i = 0; i < antall; i++) {
      drift += gauss() * 0.3e-3;
      const a = az + sveipAz(i) + drift + gauss() * V.spredning.side;
      const e = el + i * V.klatring + gauss() * V.spredning.høyde;
      const bane = simuler(m, { x: V.v0 * Math.cos(e) * Math.sin(a), y: V.v0 * Math.sin(e), z: V.v0 * Math.cos(e) * Math.cos(a) }, { ...(V.ammo ? { tMaks: 12 } : {}), bakke: this.bakkeFn() });
      // Patronnummeret i båndet (samme nummerering som båndet tegnes med): hver tredje er sporlys
      this.teller++;
      const sporlys = V.sporlys !== false && (førsteNr + i) % 3 === 0;
      const s = { tStart: nå + forsink + i * intervall, bane, sporlys, frø: Math.random(), rikosjett: null };
      if (V.ammo) {
        // Granat (Carl Gustaf): egen effekt og virkning i et område rundt nedslaget
        s.ammo = V.ammo; s.virkning = V.ammo.virkning;
        s.slutt = s.tStart + (bane.treff?.t ?? bane.punkter.at(-1).t) * 1000 + effektVarighet(V.ammo.effekt);
      } else {
        if (bane.treff) s.sprut = lagSprut(bane.treff, materialeFraFarge(this.underlag(bane.treff.x, bane.treff.z)), s.frø);
        if (sporlys && bane.treff && Math.random() < 0.4) s.rikosjett = lagRikosjett(bane.treff);
        s.slutt = s.tStart + Math.max((bane.treff?.t ?? bane.punkter.at(-1).t) * 1000 + STØV_MS, RØYK_MS)
          + (s.rikosjett ? s.rikosjett.punkter.at(-1).t * 1000 : 0);
      }
      this.skudd.push(s);
      this.lyd?.skudd((forsink + i * intervall) / 1000, V.lyd);
    }
    return forsink + antall * intervall;
  }

  /**
   * Nr. 2 skyter med HK416 (5,56 mm) fra øyehøyde mot bildepunktet b. Skuddet legges i samme liste som
   * MG-skuddene, så nedslag og treff på fiender håndteres likt – men det rører ikke båndet.
   */
  rifleskudd(b, { v0 = 880, c = 0.0013, spredning = 0.6e-3 } = {}) {
    const p = this.hentP();
    if (!p?.kalibrert) return null;
    const fra = { x: 0.02, y: Math.max(0.2, p.kamerahøyde - 0.04), z: 0.3 };
    const az = p.asimut(b.x);
    const bakke = p.tilBakke(b.x, b.y);
    let el;
    if (bakke) {
      const mx = bakke.sideavvik, mz = bakke.avstand, D = Math.hypot(mx - fra.x, mz - fra.z), yT = p.grunnY(mx, mz);
      let lo = -0.6, hi = 0.3;
      if (yT) { const e = løsElevasjonMot(fra.y, D, yT, { v0, c }); lo = e; hi = e; } // mål på høyere/lavere bakke
      for (let i = 0; !yT && i < 26; i++) {
        const e = (lo + hi) / 2;
        const r = simuler({ x: 0, y: fra.y, z: 0 }, { x: 0, y: v0 * Math.sin(e), z: v0 * Math.cos(e) }, { c, tMaks: 6, dt: 0.004, lagreHver: 10 });
        ((r.treff ? r.treff.z : Infinity) < D ? (lo = e) : (hi = e));
      }
      el = (lo + hi) / 2;
    } else {
      el = p.elevasjon(b.y); // over horisonten: sikt etter vinkelen
    }
    const a = az + gauss() * spredning, e = el + gauss() * spredning;
    const bane = simuler(fra, { x: v0 * Math.cos(e) * Math.sin(a), y: v0 * Math.sin(e), z: v0 * Math.cos(e) * Math.cos(a) }, { c, bakke: this.bakkeFn() });
    const nå = performance.now();
    const s = { tStart: nå, bane, sporlys: false, frø: Math.random(), rikosjett: null, rifle: true, avfyrt: true };
    if (bane.treff) s.sprut = lagSprut(bane.treff, materialeFraFarge(this.underlag(bane.treff.x, bane.treff.z)), s.frø);
    s.slutt = s.tStart + (bane.treff?.t ?? bane.punkter.at(-1).t) * 1000 + STØV_MS;
    this.skudd.push(s);
    this.lyd?.skudd(0, 1.35);
    return s;
  }

  /** Avbryt skudd som ikke er avfyrt ennå. */
  stopp() {
    const nå = performance.now();
    const før = this.skudd.length;
    this.skudd = this.skudd.filter((s) => s.tStart <= nå);
    this.teller -= før - this.skudd.length; // skudd som aldri gikk av, skal ikke telle i båndet
    if (this.sveip) { this.retning.az = this.visRetning.az; this.sveip = null; }
  }

  /** Oppdater animasjon. Returnerer true hvis noe beveger seg (scenen må tegnes på nytt). */
  oppdater(nå) {
    // Skudd som går av nå: båndet rykker fram, hylse og lenke kastes ut
    const m = this.munning();
    if (m) this.sjekkKjeder(m);
    for (const sk of this.skudd) {
      if (sk.avfyrt || nå < sk.tStart || sk.rifle) continue;
      sk.avfyrt = true;
      this.avfyrt++;
      this.igjen = Math.max(0, this.igjen - 1);
      this.sisteAvfyring = sk.tStart;
      // Pipevarme og meldinger
      this.varmeVerdi = this.varme(sk.tStart) + 1; this.varmeT = sk.tStart;
      const h = this.varmeVerdi, g = this.pipeGrense;
      if (V.pipe && !this.pipeVarslet && h >= g.varsel) { this.pipeVarslet = true; this.påPipeVarsel?.(); }
      if (V.pipe && !this.pipeKrevd && h >= g.krav) { this.pipeKrevd = true; this.stopp(); this.påPipeKrav?.(); }
      if (!this.snartTomMeldt && this.igjen > 0 && this.igjen <= this.snartTomVed) { this.snartTomMeldt = true; this.påSnartTom?.(); }
      if (m) {
        this.kastUt(m, sk.tStart);
        const inn = this.båndInn, kv = this.kveil;
        if (inn && kv && kv.brukt < kv.punkter.length) {
          // MG3: neste patron løftes av kveilen og henger seg på det hengende stykket
          const pos = kv.punkter[kv.brukt], nr = kv.nr[kv.brukt];
          kv.brukt++;
          kv.feste = pos;
          inn.trekkInn(nr, 1, pos);
        } else if (inn) {
          // Fra kassen kommer en ny patron så lenge det er flere igjen enn det som ligger i båndet ute
          const iKassen = V.mating?.kasse ? this.igjen - (inn.lengde - 1) : 0;
          if (inn.lengde) inn.trekkInn(iKassen > 0 ? inn.nr.at(-1) + 1 : null);
          // (kveilen er tom: enden blir liggende der den er til båndet løfter den – se oppdaterKjeder)
        }
        if (V.båndUt) {
          const R = this.ramme(m), u = V.båndUt;
          if (!this.båndUt) this.båndUt = new Kjede(V.patron.deling, { radius: 0.005 });
          this.båndUt.skyvUt(R.punkt(u.x, u.y, u.z), R.vektor(1, -0.3, 0), 70);
          // Etter hver 50-skuddsseksjon faller den tomme delen av båndet ned
          if (V.seksjon && (V.ammunisjon - this.igjen) % V.seksjon === 0) { this.løsne(this.båndUt); this.båndUt = null; }
        }
      }
      if (this.igjen === 0) { this.stopp(); this.påTomt?.(); }
    }
    const hylserFlyr = this.oppdaterHylser(nå);
    const båndRykker = nå - this.sisteAvfyring < BÅND_RYKK_MS + 20;
    const båndBeveger = m ? this.oppdaterKjeder(m, nå) : false;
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
    return beveger || this.skudd.length > 0 || hylserFlyr || båndRykker || båndBeveger || this.glød(nå) > 0;
  }

  /** Lag båndene (kjedene) for våpenet hvis de mangler eller våpenet er byttet. */
  sjekkKjeder(m) {
    // Båndet, haugen og hylsene ligger i verdenskoordinater rundt våpenet. Har våpenet flyttet seg (ny
    // kamerahøyde, nytt synsfelt eller ny plass), legges de på nytt der det står nå – ellers blir haugen
    // liggende igjen i den gamle høyden og båndet går «oppover» fra matingen.
    const k = this.kjedeM;
    if (k && Math.hypot(m.x - k.x, m.y - k.y, m.z - k.z) > 0.01) {
      this.kjedeFor = null; this.hylser = []; this.løseBånd = []; this.båndUt = null;
    }
    if (this.kjedeFor === V.id) return;
    this.kjedeM = { x: m.x, y: m.y, z: m.z };
    if (this.kjedeVåpen !== V.id) { // nytt våpen: full ammunisjon, ingen løse bånd
      this.kjedeVåpen = V.id; this.igjen = V.ammunisjon ?? 200; this.løseBånd = []; this.båndUt = null;
      this.nyttBånd(); this.nyPipe();
    }
    this.kjedeFor = V.id;
    const R = this.ramme(m), mt = V.mating, pt = V.patron;
    const bakke = m.y - BAKKE_UNDER_LØP;
    const opt = { radius: pt.diameter / 2, dras: true };
    this.båndInn = new Kjede(pt.deling, opt);
    this.kveil = null;
    if (this.igjen <= 0 || !mt) return; // magasinvåpen: ikke noe bånd
    const F = R.punkt(mt.x, mt.y, mt.z);
    if (mt.kasse) {
      // Kasse: kort bånd fra kassens åpning opp til matingen, med litt slakk så det henger
      const K = R.punkt(mt.kasse.x, mt.kasse.y, mt.z);
      const avst = Math.hypot(K[0] - F[0], K[1] - F[1], K[2] - F[2]);
      const antall = Math.min(this.igjen, Math.max(3, Math.round(avst * (mt.slakk ?? 1.3) / pt.deling) + 1));
      // Senk midtpunktet til buen er like lang som båndet (ellers må ledd legges utenfor banen)
      const midt = [(F[0] + K[0]) / 2, (F[1] + K[1]) / 2, (F[2] + K[2]) / 2];
      const lengde = () => Math.hypot(midt[0] - F[0], midt[1] - F[1], midt[2] - F[2]) + Math.hypot(K[0] - midt[0], K[1] - midt[1], K[2] - midt[2]);
      for (let i = 0; i < 60 && lengde() < (antall - 1) * pt.deling; i++) midt[1] -= 0.003;
      this.kasseLengde = antall;
      this.båndInn.leggUt([F, midt, K], antall, this.avfyrt + 1);
    } else {
      this.leggKveil(R, F, bakke);
    }
    // La båndet falle på plass
    for (let i = 0; i < 120; i++) this.oppdaterKjeder(m, null, 1 / 60);
  }

  /**
   * MG3: båndet (resten av de 200) ligger i en haug på bakken til venstre for våpenet, lagt fram og
   * tilbake over seg selv – men ikke perfekt: hver fold har sin lengde, ligger litt forskjøvet og skrått,
   * og legger seg oppå det som ligger under. Haugen er et lager som ligger i ro; bare delen som henger
   * fra toppen av haugen opp til matingen simuleres. For hvert skudd løftes én patron av haugen og blir
   * en del av det hengende båndet. Det hengende båndet ligger oppå haugen (høydekart), ikke gjennom den.
   */
  leggKveil(R, F, bakke) {
    const mt = V.mating, pt = V.patron, d = pt.diameter, N = this.igjen;
    // Foldene (i våpenets ramme, x på tvers, z framover), fra bunnen og opp. Øverste fold ender nærmest
    // våpenet, der båndet går av haugen og opp i matingen.
    const snitt = 0.3, folder = Math.max(1, Math.ceil(N * pt.deling / (snitt - 0.02)) + 1);
    const hjørner = [];
    let z = mt.z + 0.02;
    for (let f = 0; f < folder; f++) {
      const motVåpenet = (folder - 1 - f) % 2 === 0;
      const lengde = snitt + (Math.random() - 0.5) * 0.14;
      const nær = mt.x - 0.06 - Math.random() * 0.035, fjern = nær - lengde;
      const z0 = z + (Math.random() - 0.5) * 0.07, z1 = z0 + (Math.random() - 0.5) * 0.06;
      z = (z0 + z1) / 2 * 0.6 + (mt.z + 0.02) * 0.4; // driver litt, men holder seg samlet
      hjørner.push(motVåpenet ? [fjern, z0] : [nær, z0], motVåpenet ? [nær, z1] : [fjern, z1]);
    }
    hjørner.reverse(); // båndet tas fra toppen
    const flat = new Kjede(pt.deling);
    flat.leggUt(hjørner.map(([x, zz]) => { const p = R.punkt(x, 0, zz); p[1] = bakke; return p; }), N + 1, 0);
    const xz = flat.p; // øverst først, y fylles inn under
    const fram = R.vektor(0, 0, 1);
    // Retning langs båndet (t) og patronens akse (c, framover) for ledd i
    const akser = (pk, i) => {
      const a = pk[Math.max(0, i - 1)], b = pk[Math.min(pk.length - 1, i + 1)];
      let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const lt = Math.hypot(...t) || 1; t = t.map((x) => x / lt);
      const dd = fram[0] * t[0] + fram[1] * t[1] + fram[2] * t[2];
      let c = [fram[0] - dd * t[0], fram[1] - dd * t[1], fram[2] - dd * t[2]];
      const lc = Math.hypot(...c) || 1; c = c.map((x) => x / lc);
      return { t, c };
    };
    // Legg de M øverste punktene oppå hverandre fra bunnen og opp; returnerer [punkter, høydekart]
    const stable = (M) => {
      const pk = xz.slice(0, M).map((p) => [...p]), kart = new Map(), støtte = [];
      for (let i = M - 1; i >= 0; i--) {
        const { t, c } = akser(pk, i);
        const under = haugFotavtrykk(pk[i], t, c, pt).reduce((m, k) => Math.max(m, kart.get(k) ?? bakke), bakke);
        // Henger ikke i lufta: et ledd ved siden av et høyere ledd synker høyst litt (båndet er stivt)
        let y = under + d / 2 + 0.0004;
        if (i < M - 1) y = Math.max(y, pk[i + 1][1] - pt.deling * 0.6);
        pk[i][1] = y; støtte[i] = y;
        for (const k of haugFotavtrykk(pk[i], t, c, pt)) kart.set(k, Math.max(kart.get(k) ?? bakke, y + d / 2));
      }
      // Glatt ut brå stigninger (båndet bøyer seg over kanten i stedet for å hoppe opp et lag)
      for (let i = 1; i < M; i++) pk[i][1] = Math.max(pk[i][1], pk[i - 1][1] - pt.deling * 0.6);
      return pk;
    };
    // Det hengende stykket: fra matingen ned til der båndet går av haugen
    const topp = stable(N + 1)[0];
    const ned = R.punkt(mt.x - 0.05, 0, mt.z + 0.02); ned[1] = topp[1] + 0.05;
    const heng = Math.hypot(ned[0] - F[0], ned[1] - F[1], ned[2] - F[2]) + Math.hypot(topp[0] - ned[0], topp[1] - ned[1], topp[2] - ned[2]);
    // Uten slakk: tyngden drar båndet ned, og da løftes flere patroner av haugen til det henger fritt
    const henger = Math.min(N, Math.max(4, Math.floor(heng / pt.deling) + 1));
    const iKveil = N - henger;
    const alle = stable(iKveil + 1), start = alle[0];
    this.båndInn.leggUt([F, ned, start], henger, this.avfyrt + 1);
    // Resten ligger i haugen (første punkt er der det hengende stykket slutter, så det hoppes over)
    const punkter = alle.slice(1);
    const data = new Float32Array(punkter.length * 13), nr = [];
    punkter.forEach((p, i) => {
      const { t, c } = akser(punkter, i);
      const bb = [c[1] * t[2] - c[2] * t[1], c[2] * t[0] - c[0] * t[2], c[0] * t[1] - c[1] * t[0]];
      const T = [p[0] - c[0] * pt.lengde * 0.55, p[1] - c[1] * pt.lengde * 0.55, p[2] - c[2] * pt.lengde * 0.55];
      const n = this.avfyrt + henger + 1 + i;
      nr.push(n);
      data.set([...t, ...bb, ...c, ...T, n % 3 === 0 ? 1 : 0], i * 13);
    });
    const akseListe = punkter.map((_, i) => akser(punkter, i));
    // Avstanden fra hvert punkt i haugen til det over (der båndet bøyer seg over en kant, er den litt
    // lengre enn delingen) – så et ledd ikke regnes som strukket bare fordi haugen er ujevn
    const avst = punkter.map((p, i) => { const a = i ? punkter[i - 1] : start; return Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]); });
    this.kveil = { punkter, akser: akseListe, avst, nr, data, brukt: 0, feste: start, kart: null, kartFor: -1 };
  }

  /** Høyden på båndhaugen (toppen av patronene som ligger igjen) – bakken der det hengende båndet ligger. */
  kveilBakke(bakke) {
    const kv = this.kveil;
    if (!kv || kv.brukt >= kv.punkter.length) return bakke;
    if (kv.kartFor !== kv.brukt) {
      const kart = new Map(), d = V.patron.diameter;
      // De neste patronene som skal løftes, ligger der båndet går av haugen – de holder ikke båndet oppe
      // (ellers blir enden som er festet i haugen, liggende lavere enn båndet rett ved siden av)
      for (let i = kv.brukt + 6; i < kv.punkter.length; i++) {
        const p = kv.punkter[i], { t, c } = kv.akser[i];
        for (const k of haugFotavtrykk(p, t, c, V.patron)) kart.set(k, Math.max(kart.get(k) ?? -Infinity, p[1] + d / 2));
      }
      kv.kart = kart; kv.kartFor = kv.brukt;
    }
    const kart = kv.kart;
    // Et ledd som ligger like høyt som patronene ved siden av (samme lag), skal ikke løftes opp på dem –
    // bare ledd som ligger oppå eller har sunket litt ned i haugen, holdes oppe av den
    const d = V.patron.diameter;
    return (x, z, y) => {
      const h = kart.get(haugNøkkel(x, z));
      return h == null || y < h - d * 0.1 ? bakke : Math.max(bakke, h);
    };
  }

  /** Simuler båndene: festet i matingen (og kassen), det tomme båndet i utgangen, og løse seksjoner. */
  oppdaterKjeder(m, nå, dtFast) {
    const dt = dtFast ?? Math.min(0.05, Math.max(0, (nå - (this.kjedeNå ?? nå)) / 1000));
    if (nå !== null) this.kjedeNå = nå;
    const R = this.ramme(m), mt = V.mating;
    const bakke = m.y - BAKKE_UNDER_LØP;
    // Våpenet rykker litt for hvert skudd (én liten forskyvning per skudd som dør ut på ~40 ms) –
    // ikke tilfeldig risting hvert beregningssteg, som pumper energi inn i båndet og får det til å piske
    if (nå !== null && this.sisteAvfyring !== this.ristFor) {
      this.ristFor = this.sisteAvfyring;
      this.ristV = [(Math.random() - 0.5) * 0.003, (Math.random() - 0.5) * 0.003, (Math.random() - 0.5) * 0.002];
    }
    const dø = nå === null || !this.ristV ? 0 : Math.max(0, 1 - (nå - this.sisteAvfyring) / 40);
    const rist = () => this.ristV ? this.ristV.map((x) => x * dø) : [0, 0, 0];
    let beveger = false;
    const inn = this.båndInn;
    if (inn?.lengde && mt) {
      const F = R.punkt(mt.x, mt.y, mt.z), K = mt.kasse ? R.punkt(mt.kasse.x, mt.kasse.y, mt.z) : null;
      // Halen sitter i kassen (eller ligger an mot kveilen) så lenge det er flere patroner der;
      // ellers henger den fritt
      const iKassen = K ? this.igjen - inn.lengde : 0;
      const kveilFeste = this.kveil?.feste;
      const hale = K && iKassen > 0 ? () => K : kveilFeste ? () => kveilFeste : null;
      const r = rist();
      // Avstandskontrollen (følg lederen) trengs bare når matingen drar: under skyting og like etter
      const dra = nå === null || nå - this.sisteAvfyring < 400;
      beveger = inn.oppdater(dt, { anker: () => [F[0] + r[0], F[1] + r[1], F[2] + r[2]], hale, bakke: this.kveilBakke(bakke), dra }) || beveger;
      // Strammes båndet mot kveilen/kassen mens matingen drar, løftes neste patron av kveilen eller dras
      // ut av kassen (i hvile vikles ikke kveilen av av seg selv)
      const haleGrense = () => { const kv = this.kveil; return 1.04 * Math.max(1, (kv?.avst?.[kv.brukt - 1] ?? 0) / inn.deling); };
      for (let ekstra = 0; ekstra < 12 && (dra || dtFast) && inn.haleStrekk > haleGrense(); ekstra++) {
        const kv = this.kveil;
        if (kv && kv.brukt < kv.punkter.length) {
          const pos = kv.punkter[kv.brukt];
          inn.leggTilHale(pos, kv.nr[kv.brukt]); kv.brukt++; kv.feste = pos;
        } else if (K && this.igjen - inn.lengde > 0 && inn.lengde < (this.kasseLengde ?? 99) + 2) {
          // Fra kassen dras det bare ut patroner når matingen trekker – ikke av tyngden alene
          inn.leggTilHale(K, inn.nr.at(-1) + 1);
        } else {
          // Kveilen er tom og båndet strammes: enden løftes fra bakken og henger fritt herfra
          if (kv?.feste) kv.feste = null;
          break;
        }
      }
    }
    if (this.båndUt?.lengde) {
      const u = V.båndUt, U = R.punkt(u.x, u.y, u.z), r = rist();
      beveger = this.båndUt.oppdater(dt, { anker: () => [U[0] + r[0], U[1] + r[1], U[2] + r[2]], bakke }) || beveger;
    }
    for (const k of this.løseBånd) {
      if (k.ro) continue;
      const b = k.oppdater(dt, { bakke });
      if (!b) k.roTid = (k.roTid ?? 0) + dt; else k.roTid = 0;
      if (k.roTid > 1) k.ro = true; // ligger stille: slutt å simulere
      beveger = beveger || b;
    }
    return beveger;
  }

  /** Våpenets akser i verden: punkt/vektor fra modellkoordinater (x høyre, y opp, z langs løpet). */
  ramme(m, { az, el } = this.visRetning) {
    const ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az);
    const side = [ca, 0, -sa], opp = [-se * sa, ce, -se * ca], fram = [ce * sa, se, ce * ca];
    const vektor = (x, y, z) => [side[0] * x + opp[0] * y + fram[0] * z, side[1] * x + opp[1] * y + fram[1] * z, side[2] * x + opp[2] * y + fram[2] * z];
    return { vektor, punkt: (x, y, z) => { const v = vektor(x, y, z); return [m.x + v[0], m.y + v[1], m.z + v[2]]; } };
  }

  /** Kast ut hylse og lenke for et skudd (verdenskoordinater, analytisk kastebane). */
  kastUt(m, t) {
    if (!V.utkast) return; // (Carl Gustaf: hylsen blir sittende til våpenet lades)
    const R = this.ramme(m), u = V.utkast, pt = V.patron;
    const r = (a, b) => a + Math.random() * (b - a);
    const bakke = m.y - BAKKE_UNDER_LØP;
    const lv = u.retning === "ned" ? [r(-0.4, 0.4), r(-3.2, -2.2), r(-0.6, 0.2)] : [r(2.5, 4), r(0.4, 1.2), r(-0.7, 0.1)];
    this.hylser.push({ t0: t, pos: R.punkt(u.x, u.y, u.z), vel: R.vektor(...lv), bakke, sprett: 0,
      spinn: r(15, 35) * (Math.random() < 0.5 ? -1 : 1), vinkel: Math.random() * 6.28, lengde: pt.hylse, tykkelse: pt.diameter, lenke: false });
    // Lenken løsner og kastes ut (M240: høyre side, M249: under). MG3/DM1: båndet går ut i ett stykke.
    const L = V.lenker;
    if (L) {
      const ll = L.retning === "ned" ? [r(-0.3, 0.3), r(-2.2, -1.2), r(-0.3, 0.3)] : [r(1.4, 2.4), r(-0.4, 0.4), r(-0.3, 0.3)];
      this.hylser.push({ t0: t, pos: R.punkt(L.x, L.y, L.z), vel: R.vektor(...ll), bakke, sprett: 0,
        spinn: r(8, 20), vinkel: Math.random() * 6.28, lengde: pt.diameter * 1.4, tykkelse: pt.diameter * 0.35, lenke: true });
    }
    while (this.hylser.length > MAKS_HYLSER) this.hylser.shift();
  }

  /** Høyden på hylsehaugen (m over bakken) i punktet (x, z): hylsene som ligger der fra før. */
  haug(x, z) {
    let h = 0;
    for (const o of this.hylser) {
      if (!o.ligger) continue;
      const d = Math.hypot(o.pos[0] - x, o.pos[2] - z);
      if (d < HAUG_R) h = Math.max(h, o.topp * (1 - d / HAUG_R) + o.tykkelse * 0.35);
    }
    return h;
  }

  /**
   * Flytt hylser som er i lufta; de spretter én gang og blir liggende. Landingshøyden tar hensyn til
   * hylsene som allerede ligger der, så de bygger en haug, og de legger seg litt på skrå og glir ned
   * langs sidene av haugen. Returnerer true hvis noen flyr.
   */
  oppdaterHylser(nå) {
    let flyr = false;
    for (const h of this.hylser) {
      if (h.ligger) continue;
      const τ = (nå - h.t0) / 1000;
      if (τ < 0) { flyr = true; continue; }
      const y = h.pos[1] + h.vel[1] * τ - 4.905 * τ * τ;
      const x = h.pos[0] + h.vel[0] * τ, z = h.pos[2] + h.vel[2] * τ;
      const gulv = h.bakke + (y < h.bakke + 0.12 ? this.haug(x, z) : 0);
      if (y > gulv) { flyr = true; continue; }
      // Treffer bakken/haugen: finn landingstidspunktet og sprett (eller bli liggende)
      const a = -4.905, b = h.vel[1], c = h.pos[1] - gulv;
      const τL = Math.max(0, (-b - Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a));
      const land = [h.pos[0] + h.vel[0] * τL, gulv, h.pos[2] + h.vel[2] * τL];
      h.vinkel += h.spinn * τL;
      if (h.sprett++ < 1 && !h.lenke) {
        const vy = -(b - 9.81 * τL) * 0.3;
        h.t0 += τL * 1000; h.pos = land; h.vel = [h.vel[0] * 0.35, vy, h.vel[2] * 0.35]; h.spinn *= 0.5;
        flyr = true;
      } else {
        // Glir litt ned langs haugen før den blir liggende, og legger seg på skrå
        const over = gulv - h.bakke;
        if (over > 0) {
          const v = Math.random() * 6.28, d = Math.min(HAUG_R * 0.8, over * 1.6) * Math.random();
          land[0] += Math.cos(v) * d; land[2] += Math.sin(v) * d;
          land[1] = h.bakke + this.haug(land[0], land[2]);
        }
        h.ligger = true; h.pos = land;
        h.tilt = (Math.random() - 0.5) * (over > 0 ? 0.9 : 0.25);
        h.topp = land[1] - h.bakke + h.tykkelse;
      }
    }
    return flyr;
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
      const pj = t?.y ? (x, y, z) => proj(x, y + t.y, z) : proj; // nedslaget ligger på bakken (eller hinderet) i treffhøyden
      if (t && sk.sprut) tegnNedslag(g, pj, pxm, t, sk.sprut, nå - (sk.tStart + t.t * 1000));
      if (sk.ammo) {
        // Granat: prosjektilet i lufta, så nedslaget (eksplosjon, røykteppe eller lysgranat)
        tegnGranatIFlukt(g, proj, pxm, sk, posVed, (nå - sk.tStart) / 1000);
        if (t) tegnGranatNedslag(g, pj, pxm, t, sk, nå - (sk.tStart + t.t * 1000));
      }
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

  /**
   * Patronbåndet: kommer inn i våpenet fra venstre (fra kassen, eller hengende ned mot bakken) og
   * rykker fram én patron per skudd. Hver tredje patron er sporlys (rød spiss), i takt med salven.
   */
  /** Båndets bane og patronene som ligger i det nå: {R, ved, L, F, runder:[{nr, q}]} (q i modellkoordinater). */
  båndRunder(m, nå) {
    const R = this.ramme(m), mt = V.mating, pt = V.patron;
    if (!mt) return { R, ved: () => [0, 0, 0], L: 0, F: [0, 0, 0], runder: [] };
    const F = [mt.x, mt.y, mt.z];
    let C, E;
    if (mt.kasse) { E = [mt.kasse.x, mt.kasse.y, mt.z]; C = [(mt.x + mt.kasse.x) / 2, Math.max(mt.y, mt.kasse.y) + 0.05, mt.z]; }
    else { E = [mt.x - 0.24, -BAKKE_UNDER_LØP, mt.z + 0.06]; C = [mt.x - 0.17, mt.y + 0.03, mt.z]; }
    // Kurven (kvadratisk Bézier) med buelengdetabell
    const B = (t) => [0, 1, 2].map((k) => (1 - t) * (1 - t) * F[k] + 2 * (1 - t) * t * C[k] + t * t * E[k]);
    const n = 48, pk = [], len = [0];
    for (let i = 0; i <= n; i++) { pk.push(B(i / n)); if (i) len.push(len[i - 1] + Math.hypot(pk[i][0] - pk[i - 1][0], pk[i][1] - pk[i - 1][1], pk[i][2] - pk[i - 1][2])); }
    const L = len[n];
    const ved = (s) => { let i = 1; while (i < n && len[i] < s) i++; const f = (s - len[i - 1]) / (len[i] - len[i - 1] || 1); return [0, 1, 2].map((k) => pk[i - 1][k] + (pk[i][k] - pk[i - 1][k]) * f); };
    // Hvor langt båndet er trukket inn (kontinuerlig): rykker fram på BÅND_RYKK_MS etter hvert skudd
    const fase = Math.min(1, Math.max(0, (nå - this.sisteAvfyring) / BÅND_RYKK_MS));
    const A = this.avfyrt - 1 + fase;
    const runder = [];
    for (let nr = Math.floor(A) + 1; ; nr++) {
      const s = (nr - A) * pt.deling;
      if (s > L) break;
      runder.push({ nr, q: ved(s) });
    }
    return { R, ved, L, F, runder };
  }

  /** Båndet i 2D (når 3D-patroner ikke er tilgjengelig). */
  tegnBånd(g, proj, pxm, m, nå) {
    const pt = V.patron;
    const { R, ved, L, F, runder } = this.båndRunder(m, nå);
    const P = (q) => proj(...R.punkt(q[0], q[1], q[2]));
    // Lenkene: mørk stripe langs båndet
    g.lineCap = "round";
    const lenkeZ = -pt.lengde * 0.15;
    const lenker = [];
    for (let s = 0; s <= L; s += L / 24) { const q = ved(s); const p = P([q[0], q[1], q[2] + lenkeZ]); if (p) lenker.push(p); }
    if (lenker.length > 1) {
      const k = pxm(R.punkt(...F)[2]);
      g.strokeStyle = "#232320"; g.lineWidth = Math.max(1, pt.diameter * 0.9 * k);
      g.beginPath(); lenker.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
    }
    // Patronene (lengst unna først)
    runder.reverse();
    for (const { nr, q } of runder) {
      const bunn = [q[0], q[1], q[2] - pt.lengde * 0.55], hals = [q[0], q[1], bunn[2] + pt.hylse], spiss = [q[0], q[1], bunn[2] + pt.lengde];
      const a = P(bunn), b = P(hals), c = P(spiss);
      if (!a || !b || !c) continue;
      const k = pxm(R.punkt(...q)[2]), w = Math.max(1.2, pt.diameter * k);
      g.strokeStyle = "#5c4618"; g.lineWidth = w + 1.2;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      g.strokeStyle = "#c9a04a"; g.lineWidth = w;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      g.strokeStyle = "rgba(255,240,190,.55)"; g.lineWidth = Math.max(0.8, w * 0.3); // glans
      g.beginPath(); g.moveTo(a.x, a.y - w * 0.2); g.lineTo(b.x, b.y - w * 0.2); g.stroke();
      g.strokeStyle = "#8f5a32"; g.lineWidth = Math.max(1, w * 0.8);              // kule
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(c.x, c.y); g.stroke();
      if (nr % 3 === 0) { // sporlys: rød spiss
        const d = P([q[0], q[1], spiss[2] - pt.lengde * 0.12]);
        if (d) { g.strokeStyle = "#c8201a"; g.lineWidth = Math.max(1, w * 0.75); g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(c.x, c.y); g.stroke(); }
      }
    }
  }

  /**
   * Patroner, lenker og hylser som 3D-instanser (verdenskoordinater) for modell3d.js.
   * Hver instans: akser A, B, C (C langs patronen fra bunnen) og bunnpunkt T, pluss sporlysflagg.
   */
  patronInstanser(m, nå) {
    const pt = V.patron, mesh = mesherFor(pt, V.bånd);
    const R = this.ramme(m), fram = R.vektor(0, 0, 1);
    // Ledd i et bånd: A langs båndet, C så nær våpenets lengderetning som båndet tillater
    const ledd = (k, i) => {
      const p = k.p, n = p.length;
      const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)];
      let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const lt = Math.hypot(...t) || 1; t = t.map((x) => x / lt);
      const d = fram[0] * t[0] + fram[1] * t[1] + fram[2] * t[2];
      let c = [fram[0] - d * t[0], fram[1] - d * t[1], fram[2] - d * t[2]];
      let lc = Math.hypot(...c);
      if (lc < 0.25) { c = [t[2], 0, -t[0]]; lc = Math.hypot(...c) || 1; } // båndet går langs løpet: legg patronen vannrett på tvers
      c = c.map((x) => x / lc);
      const bb = [c[1] * t[2] - c[2] * t[1], c[2] * t[0] - c[0] * t[2], c[0] * t[1] - c[1] * t[0]];
      const T = [p[i][0] - c[0] * pt.lengde * 0.55, p[i][1] - c[1] * pt.lengde * 0.55, p[i][2] - c[2] * pt.lengde * 0.55];
      return [...t, ...bb, ...c, ...T];
    };
    const inn = this.båndInn;
    const tomme = [this.båndUt, ...this.løseBånd].filter((k) => k?.lengde > 1);
    const nInn = inn ? inn.lengde : 0, nUt = tomme.reduce((n, k) => n + k.lengde, 0);
    const bånd = new Float32Array(nInn * 13), lenker = new Float32Array((nInn + nUt) * 13);
    for (let i = 0; i < nInn; i++) {
      const l = ledd(inn, i);
      bånd.set([...l, inn.nr[i] % 3 === 0 ? 1 : 0], i * 13);
      lenker.set([...l, 0], i * 13);
    }
    let o = nInn;
    for (const k of tomme) for (let i = 0; i < k.lengde; i++) lenker.set([...ledd(k, i), 0], (o++) * 13);
    // Hylser og lenker som flyr eller ligger
    const hylser = [], løse = [];
    for (const h of this.hylser) {
      if (!h.ligger && nå < h.t0) continue;
      const τ = h.ligger ? 0 : (nå - h.t0) / 1000;
      const c = h.ligger ? [...h.pos] : [h.pos[0] + h.vel[0] * τ, h.pos[1] + h.vel[1] * τ - 4.905 * τ * τ, h.pos[2] + h.vel[2] * τ];
      const θ = h.vinkel + (h.ligger ? 0 : h.spinn * τ);
      let d = h.ligger ? [Math.cos(θ) * Math.cos(h.tilt), Math.sin(h.tilt), Math.sin(θ) * Math.cos(h.tilt)]
        : [Math.cos(θ), Math.sin(θ * 0.7) * 0.6, Math.sin(θ)];
      const l = Math.hypot(...d); d = d.map((x) => x / l);
      if (h.ligger) c[1] += h.lenke ? 0.004 : pt.diameter / 2; // ligger oppå bakken/haugen
      let a = [d[2], 0, -d[0]]; // på tvers, vannrett
      const la = Math.hypot(...a); a = la > 1e-6 ? a.map((x) => x / la) : [1, 0, 0];
      const b = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]];
      const halv = h.lenke ? 0.021 * pt.diameter / 0.012 : mesh.hylselengde / 2;
      const T = [c[0] - d[0] * halv, c[1] - d[1] * halv, c[2] - d[2] * halv];
      (h.lenke ? løse : hylser).push(...a, ...b, ...d, ...T, 0);
    }
    const kv = this.kveil, kveil = kv ? kv.data.subarray(kv.brukt * 13) : new Float32Array(0);
    const kveilLedd = kv ? new Float32Array(kveil) : kveil;
    for (let i = 12; i < kveilLedd.length; i += 13) kveilLedd[i] = 0; // leddene har ingen sporlysflagg
    return [
      { mesh: "patron", data: bånd, risting: false },
      { mesh: "lenke", data: lenker, risting: false },
      { mesh: "patron", data: kveil, risting: false },
      { mesh: "lenke", data: kveilLedd, risting: false },
      { mesh: "hylse", data: new Float32Array(hylser), risting: false },
      { mesh: "lenke", data: new Float32Array(løse), risting: false },
    ];
  }

  /** MG-pipa i høyre kant, munningsflamme og krutrøyk. */
  tegnVåpen(v) {
    const m = this.munning();
    if (!m) return;
    const mgSkudd = this.skudd.filter((sk) => !sk.rifle); // HK416-skudd gir ikke rekyl/flamme på MG-en
    const { g, p, s, nå } = v;
    const proj0 = this.lagProj(v);
    const { az, el } = this.visRetning;
    const d = { x: Math.cos(el) * Math.sin(az), y: Math.sin(el), z: Math.cos(el) * Math.cos(az) };
    const side = { x: Math.cos(az), z: -Math.sin(az) };
    const P = (u, opp = 0, til = 0) => [m.x + d.x * u + side.x * til, m.y + d.y * u + opp, m.z + d.z * u + side.z * til];

    // Rekyl/vibrasjon mens det skytes
    const skyter = mgSkudd.some((sk) => nå - sk.tStart >= 0 && nå - sk.tStart < 70);
    const jx = skyter ? (Math.random() - 0.5) * 4 : 0, jy = skyter ? (Math.random() - 0.5) * 3 : 0;
    const proj = (x, y, z) => { const q = proj0(x, y, z); return q && { x: q.x + jx, y: q.y + jy }; };
    const pxm = (z) => p.f / z * s;

    // Krutrøyk (bak pipa)
    for (const sk of mgSkudd) {
      const a = (nå - sk.tStart) / 1000;
      if (a < 0 || a > RØYK_MS / 1000) continue;
      const [x, y, z] = P(0.05 + a * 0.25, 0.02 + a * 0.12, (sk.frø - 0.3) * a * 0.2);
      const q = proj(x, y, z);
      if (!q) continue;
      g.fillStyle = `rgba(210,210,205,${0.1 * (1 - a / (RØYK_MS / 1000))})`;
      g.beginPath(); g.arc(q.x, q.y, (0.015 + a * 0.06) * pxm(z), 0, Math.PI * 2); g.fill();
    }

    // Gresstue/kant i forgrunnen som våpenet står på (skjuler bipodføttene)
    tegnForgrunn(g, proj(...P(-0.13, -0.24, 0)), v, m);

    // Rekylfritt våpen: kraftig bakblast bak røret (støv og røyk) og blink ved munning og venturi
    if (V.rekylfri) {
      for (const sk of mgSkudd) {
        const a = (nå - sk.tStart) / 1000;
        if (a < 0 || a > 3) continue;
        for (let j = 0; j < 8; j++) {
          const u = -1.2 - j * 0.45 - a * 0.6, spre = (0.2 + j * 0.15) * (0.4 + a), side = ((sk.frø * 9 + j * 0.37) % 1 - 0.5) * spre * 2;
          const [x, , z] = P(u, 0, side), q = proj(x, m.y - 0.3 + a * 0.5 + j * 0.05, z);
          if (!q || z < 0.6) continue; // det meste av bakblasten er bak kameraet – tegn bare det som synes
          g.fillStyle = `rgba(${150 + j * 6},${135 + j * 6},${110 + j * 5},${0.28 * Math.pow(1 - a / 3, 1.4)})`;
          g.beginPath(); g.arc(q.x, q.y, Math.min(140, Math.max(4, (0.3 + j * 0.15) * (0.5 + a) * pxm(z))), 0, Math.PI * 2); g.fill();
        }
        if (a < 0.08) {
          const bak = P(-1.14), qb = proj(...bak);
          if (qb && bak[2] > 0.15) {
            g.save(); g.globalCompositeOperation = "lighter";
            const r = Math.max(10, 0.6 * pxm(bak[2]) * (1 - a / 0.08));
            const gr = g.createRadialGradient(qb.x, qb.y, 0, qb.x, qb.y, r);
            gr.addColorStop(0, "rgba(255,230,170,.9)"); gr.addColorStop(1, "rgba(255,120,30,0)");
            g.fillStyle = gr; g.beginPath(); g.arc(qb.x, qb.y, r, 0, Math.PI * 2); g.fill();
            g.restore();
          }
        }
      }
    }

    // Munningsdrag: trykkbølgen virvler opp støv og gress fra bakken foran munningen
    const bakkeY = m.y - 0.33; // bakken der tobeinsstøtta står
    for (const sk of mgSkudd) {
      const a = (nå - sk.tStart) / 1000;
      if (a < 0 || a > 0.8) continue;
      const [x, , z] = P(0.35 + sk.frø * 0.45 + a * 0.3, 0, (sk.frø - 0.5) * 0.4);
      const q = proj(x, bakkeY + 0.04 + a * 0.12, z);
      if (!q) continue;
      const r = (0.03 + a * 0.12) * pxm(z);
      g.fillStyle = `rgba(165,145,110,${0.1 * (1 - a / 0.8)})`;
      g.beginPath(); g.ellipse(q.x, q.y, r, r * 0.6, 0, 0, Math.PI * 2); g.fill();
    }

    // 3D-patroner/hylser tegnes sammen med våpenet (felles dybde). Uten det: 2D – hylser ut til høyre
    // ligger på våpenets bortside og tegnes før våpenet, nedover etter.
    this.modell?.settPatronmesher(mesherFor(V.patron, V.bånd));
    const i3d = !!this.modell?.kanTegnePatroner;
    const hylserFørst = V.utkast?.retning === "høyre";
    if (!i3d && hylserFørst) tegnHylser(g, proj, pxm, this.hylser, nå);
    if (this.modell) {
      // Ekte 3D-modell (assets/modeller) – samme perspektiv, samme rekyl
      this.modell.tegn(v, m, this.visRetning, { x: jx, y: jy }, i3d ? this.patronInstanser(m, nå) : [],
        { glød: this.glød(nå), sone: V.pipe ? [...V.pipe.z, V.pipe.r] : null });
      if (!i3d) {
        this.tegnBånd(g, proj, pxm, m, nå);
        if (!hylserFørst) tegnHylser(g, proj, pxm, this.hylser, nå);
      }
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
    for (const sk of mgSkudd) {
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

/** Hylser (messing) og lenker (mørke) i lufta og på bakken. */
function tegnHylser(g, proj, pxm, hylser, nå) {
  g.lineCap = "round";
  for (const h of hylser) {
    const τ = h.ligger ? 0 : Math.max(0, (nå - h.t0) / 1000);
    const c = h.ligger ? h.pos : [h.pos[0] + h.vel[0] * τ, h.pos[1] + h.vel[1] * τ - 4.905 * τ * τ, h.pos[2] + h.vel[2] * τ];
    if (!h.ligger && nå < h.t0) continue;
    const θ = h.vinkel + (h.ligger ? 0 : h.spinn * τ);
    const d = h.ligger ? [Math.cos(θ), 0, Math.sin(θ)] : [Math.cos(θ), Math.sin(θ * 0.7) * 0.6, Math.sin(θ)];
    const l = Math.hypot(...d), hl = h.lengde / 2 / l;
    const a = proj(c[0] - d[0] * hl, c[1] - d[1] * hl, c[2] - d[2] * hl), b = proj(c[0] + d[0] * hl, c[1] + d[1] * hl, c[2] + d[2] * hl);
    if (!a || !b) continue;
    const w = Math.max(1, h.tykkelse * pxm(c[2]));
    g.strokeStyle = h.lenke ? "#2a2a27" : h.ligger ? "#a88a3e" : "#d0a74c";
    g.lineWidth = w;
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x + 0.01, b.y); g.stroke();
  }
}

function lagRikosjett(treff) {
  const fart = Math.hypot(treff.vel.x, treff.vel.y, treff.vel.z) * (0.3 + Math.random() * 0.25);
  const retn = Math.atan2(treff.vel.x, treff.vel.z) + gauss() * 0.3;
  const opp = 0.06 + Math.random() * 0.35;
  const y0 = treff.y ?? 0;
  return simuler({ x: treff.x, y: y0 + 0.02, z: treff.z },
    { x: fart * Math.cos(opp) * Math.sin(retn), y: fart * Math.sin(opp), z: fart * Math.cos(opp) * Math.cos(retn) },
    { tMaks: 0.4 + Math.random() * 0.7, bakke: y0 ? () => y0 : null });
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
function tegnForgrunn(g, fot, v, m) {
  if (!fot) return;
  const { tilSkjerm, p } = v;
  // Nedre kant av bildet på skjermen. Panorama: et vanlig bilde (66°) rundt klokka 12, der våpenet
  // står i bildet der plasseringen tilsier (frac = andel av bildebredden fra venstre)
  let bunnH, bunnV;
  if (v.ramme) {
    const RB = p.rammeBredde * v.s, frac = 0.5 + (m.x / m.z) * p.f / p.rammeBredde;
    bunnH = { x: fot.x + (1 - frac) * RB, y: v.ramme.bunn }; bunnV = { x: fot.x - frac * RB, y: v.ramme.bunn };
  } else { bunnH = tilSkjerm(p.bredde, p.høyde); bunnV = tilSkjerm(0, p.høyde); }
  const B = bunnH.x - bunnV.x, bunn = bunnH.y;
  const topp = Math.min(fot.y, bunn - 4);
  // Gresskanten går mot bildets kant på den siden våpenet er (begge sider hvis det ligger midt i bildet)
  const sider = m.x > 0.3 ? [1] : m.x < -0.3 ? [-1] : [1, -1];
  for (const dir of sider) {
    const kant = dir > 0 ? bunnH.x : bunnV.x;
    const bak = dir > 0 ? Math.max(bunnV.x, fot.x - B * 0.22) : Math.min(bunnH.x, fot.x + B * 0.22);
    const gr = g.createLinearGradient(0, topp, 0, bunn);
    gr.addColorStop(0, "#3d4a25"); gr.addColorStop(1, "#1f2713");
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(bak, bunn);
    g.bezierCurveTo(bak + dir * B * 0.08, topp + (bunn - topp) * 0.15, fot.x - dir * B * 0.06, topp, fot.x, topp);
    g.lineTo(kant, topp - (bunn - topp) * 0.15);
    g.lineTo(kant, bunn);
    g.closePath(); g.fill();
    // Gresstrå langs kanten
    g.strokeStyle = "#2c3819"; g.lineWidth = 1.5;
    g.beginPath();
    const lengde = Math.abs(kant - fot.x) || 1;
    for (let x = fot.x - dir * B * 0.05, i = 0; dir * (kant - x) > 0; x += dir * 5, i++) {
      const y = topp - ((x - fot.x) * dir / lengde) * (bunn - topp) * 0.15;
      const h = 5 + ((i * 37) % 11);
      g.moveTo(x, y + 2); g.lineTo(x + ((i * 13) % 7) - 3, y - h);
    }
    g.stroke();
  }
}
