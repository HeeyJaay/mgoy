// Scenario: fiendegrupper som dukker opp fra hver sin startlinje til hver sin tid og beveger seg langs en rute.
//
// En gruppe = {id, navn, type, antall, linje: {a: {x, z}, b: {x, z}} | null, rute: [{x, z}, …], tid (s etter start),
// avsitting (soldater som sitter av et kjøretøy)}. Koordinatene er lokale meter (x = side, z = framover), samme
// som resten av simulatoren. Uten rute rykker infanteriet rett mot oss; med rute følger de den, og stopper og
// slåss ved siste punkt. Kjøretøy kjører ruta (eller rett mot oss) og stopper ved enden.
// Lagres per terrengbilde.

const NØKKEL = "mgoy.scenario";
const nyId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const FIENDETYPER = {
  infanteri: { navn: "Infanteri", antall: 6, maks: 20, ikon: "👥" },
  mg: { navn: "MG-lag", antall: 3, maks: 4, ikon: "🔫" },
  skarpskytter: { navn: "Skarpskytter", antall: 1, maks: 2, ikon: "🎯" },
  lett: { navn: "Lett kjøretøy", antall: 1, maks: 4, kjøretøy: "lett", avsitting: 4, ikon: "🚙" },
  pansret: { navn: "Pansret kjøretøy", antall: 1, maks: 3, kjøretøy: "pansret", avsitting: 6, ikon: "🛡" },
};

export class Scenario {
  constructor() { this.grupper = []; this.bildeId = null; this.kjører = null; }

  last(bildeId) {
    this.bildeId = bildeId;
    let d = null;
    try { d = JSON.parse(localStorage.getItem(`${NØKKEL}.${bildeId}`)); } catch {}
    this.grupper = Array.isArray(d?.grupper) ? d.grupper : [];
    this.kjører = null;
  }
  lagre() { try { localStorage.setItem(`${NØKKEL}.${this.bildeId}`, JSON.stringify({ grupper: this.grupper })); } catch {} }

  nyGruppe(type = "infanteri") {
    const T = FIENDETYPER[type];
    const nr = this.grupper.length + 1;
    const tid = this.grupper.length ? Math.max(...this.grupper.map((g) => g.tid)) + 30 : 0;
    const g = { id: nyId(), navn: `Gruppe ${nr}`, type, antall: T.antall, linje: null, rute: [], tid, avsitting: T.avsitting ?? 0 };
    this.grupper.push(g); this.lagre();
    return g;
  }
  finn(id) { return this.grupper.find((g) => g.id === id) ?? null; }
  fjern(id) { this.grupper = this.grupper.filter((g) => g.id !== id); this.lagre(); }
  get klare() { return this.grupper.filter((g) => g.linje); }

  /** Start scenarioet: gruppene sendes etter tur. send(gruppe) kalles når en gruppe skal dukke opp. */
  start(nå, send) {
    this.kjører = { t0: nå, igjen: this.klare.slice().sort((a, b) => a.tid - b.tid), send };
  }
  stopp() { this.kjører = null; }

  /** Kalles jevnlig. Returnerer gruppene som ble sendt nå. */
  oppdater(nå) {
    const k = this.kjører;
    if (!k) return [];
    const ut = [];
    while (k.igjen.length && (nå - k.t0) / 1000 >= k.igjen[0].tid) { const g = k.igjen.shift(); k.send(g); ut.push(g); }
    if (!k.igjen.length) this.kjører = { ...k, ferdig: true };
    return ut;
  }

  /** «Gruppe 2 om 25 s» – neste gruppe som venter, eller null. */
  neste(nå) {
    const k = this.kjører;
    if (!k?.igjen.length) return null;
    return { gruppe: k.igjen[0], s: Math.max(0, Math.ceil(k.igjen[0].tid - (nå - k.t0) / 1000)) };
  }
}

/** Midten av en startlinje. */
export const midt = (l) => ({ x: (l.a.x + l.b.x) / 2, z: (l.a.z + l.b.z) / 2 });
