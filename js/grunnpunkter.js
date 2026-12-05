// Grunnpunkter: navngitte, lett gjenkjennelige punkter i terrenget («Låven», «Stor stein») som brukes
// i målangivelse: «Grunnpunkt låven, klokka 2, 100 m, infanteri».
// Lagres per terrengbilde i nettleseren, som bildekoordinater relativt til bildestørrelsen
// (så de blir liggende på samme gjenstand selv om kalibreringen justeres).

const NØKKEL = "mgoy.grunnpunkter";
const nyId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export class Grunnpunkter {
  constructor() {
    this.liste = [];   // {id, navn, u, v}  (u, v = bildekoordinater / bildestørrelse)
    this.bildeId = null;
  }

  last(bildeId, standard = []) {
    this.bildeId = bildeId;
    let d = null;
    try { d = JSON.parse(localStorage.getItem(`${NØKKEL}.${bildeId}`)); } catch {}
    this.liste = Array.isArray(d) ? d : standard.map((g) => ({ id: nyId(), ...g }));
  }

  lagre() {
    try { localStorage.setItem(`${NØKKEL}.${this.bildeId}`, JSON.stringify(this.liste)); } catch {}
  }

  leggTil(navn, bx, by, p) {
    const gp = { id: nyId(), navn, u: bx / p.bredde, v: by / p.høyde };
    this.liste.push(gp);
    this.lagre();
    return gp;
  }

  fjern(id) {
    this.liste = this.liste.filter((g) => g.id !== id);
    this.lagre();
  }

  finn(id) { return this.liste.find((g) => g.id === id) ?? null; }

  /** Bildepunkt {x, y} i bildepiksler. */
  bildepunkt(gp, p) { return { x: gp.u * p.bredde, y: gp.v * p.høyde }; }

  /** Bakkepunkt {x (side), z (avstand)} i meter, eller null over horisonten. */
  bakke(gp, p) {
    const b = this.bildepunkt(gp, p), r = p.tilBakke(b.x, b.y);
    return r ? { x: r.sideavvik, z: r.avstand } : null;
  }

  /** Grunnpunktene sortert etter avstand (bildepiksler) fra bildepunktet (bx, by). */
  nærmest(bx, by, p) {
    return this.liste
      .map((g) => { const q = this.bildepunkt(g, p); return { gp: g, px: Math.hypot(q.x - bx, q.y - by) }; })
      .sort((a, b) => a.px - b.px);
  }
}
