// Grunnpunkter: navngitte, lett gjenkjennelige punkter i terrenget («Låven», «Stor stein») som brukes
// i målangivelse: «Grunnpunkt låven, klokka 2, 100 m, infanteri».
//
// Et grunnpunkt kan være plassert i BILDET (u, v = bildekoordinater / bildestørrelse), i SKISSEN
// (sx = side, sz = avstand i meter, sett ovenfra), eller begge. Mangler den ene, regnes den ut fra den
// andre gjennom kalibreringen (flatt terreng). Et punkt fra KARTET (lat, lon) får skisseposisjonen regnet
// ut fra kamerasted og retning (kart.js). Lagres per terrengbilde i nettleseren.

const NØKKEL = "mgoy.grunnpunkter";
const nyId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export class Grunnpunkter {
  constructor() {
    this.liste = [];   // {id, navn, u?, v?, sx?, sz?}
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

  /** Nytt grunnpunkt plassert i bildet. */
  leggTil(navn, bx, by, p) {
    const gp = { id: nyId(), navn, u: bx / p.bredde, v: by / p.høyde };
    this.liste.push(gp);
    this.lagre();
    return gp;
  }

  /** Nytt grunnpunkt plassert i skissen (meter). */
  leggTilSkisse(navn, x, z) {
    const gp = { id: nyId(), navn, sx: x, sz: z };
    this.liste.push(gp);
    this.lagre();
    return gp;
  }

  settBilde(id, bx, by, p) {
    const gp = this.finn(id);
    if (gp) { gp.u = bx / p.bredde; gp.v = by / p.høyde; this.lagre(); }
  }

  settSkisse(id, x, z, lagre = true) {
    const gp = this.finn(id);
    if (gp) { gp.sx = x; gp.sz = z; if (lagre) this.lagre(); }
  }

  /**
   * Nytt grunnpunkt plassert i kartet. Skisseposisjonen (meter) regnes ut fra kamerasted og retning
   * (oppsett = Kartoppsett), så punktet også havner riktig i bildet.
   */
  leggTilKart(navn, lat, lon, oppsett) {
    const gp = { id: nyId(), navn, lat, lon };
    if (oppsett?.klar) Object.assign(gp, this.lokal(gp, oppsett));
    this.liste.push(gp);
    this.lagre();
    return gp;
  }

  settKart(id, lat, lon, oppsett) {
    const gp = this.finn(id);
    if (!gp) return;
    gp.lat = lat; gp.lon = lon;
    if (oppsett?.klar) Object.assign(gp, this.lokal(gp, oppsett));
    this.lagre();
  }

  /** Kamerasted eller retning er endret: regn skisseposisjonen på nytt for alle punkter fra kartet. */
  oppdaterFraKart(oppsett) {
    if (!oppsett?.klar) return;
    for (const gp of this.liste) if (this.harKart(gp)) Object.assign(gp, this.lokal(gp, oppsett));
    this.lagre();
  }

  lokal(gp, oppsett) {
    const q = oppsett.tilLokal(gp.lat, gp.lon);
    return { sx: q.x, sz: q.z };
  }

  harKart(gp) { return gp.lat != null && gp.lon != null; }

  fjern(id) {
    this.liste = this.liste.filter((g) => g.id !== id);
    this.lagre();
  }

  finn(id) { return this.liste.find((g) => g.id === id) ?? null; }

  harBilde(gp) { return gp.u != null && gp.v != null; }
  harSkisse(gp) { return gp.sx != null && gp.sz != null; }

  /** Bildepunkt {x, y} i bildepiksler (fra skissen hvis ikke plassert i bildet), eller null. */
  bildepunkt(gp, p) {
    if (this.harBilde(gp)) return { x: gp.u * p.bredde, y: gp.v * p.høyde };
    if (this.harSkisse(gp)) return p.tilBilde(gp.sz, gp.sx);
    return null;
  }

  /**
   * Bakkepunkt {x (side), z (avstand)} i meter som skytteren bruker. Bildeplasseringen går foran, fordi
   * kulebaner og fiender lever i bildets verden; ellers brukes skissen.
   */
  bakke(gp, p) {
    if (this.harBilde(gp)) {
      const r = p.tilBakke(gp.u * p.bredde, gp.v * p.høyde);
      if (r) return { x: r.sideavvik, z: r.avstand };
    }
    return this.harSkisse(gp) ? { x: gp.sx, z: gp.sz } : null;
  }

  /** Punkt i skissen {x, z}: skisseplasseringen, ellers regnet ut fra bildet. bak = også bak oss (panorama). */
  skissepunkt(gp, p, bak = false) {
    if (this.harSkisse(gp)) return { x: gp.sx, z: gp.sz };
    if (!this.harBilde(gp)) return null;
    const r = p.tilBakke(gp.u * p.bredde, gp.v * p.høyde, { bak });
    return r ? { x: r.sideavvik, z: r.avstand } : null;
  }

  /** Grunnpunktene sortert etter avstand (bildepiksler) fra bildepunktet (bx, by). */
  nærmest(bx, by, p) {
    return this.liste
      .map((g) => { const q = this.bildepunkt(g, p); return { gp: g, px: q ? Math.hypot(q.x - bx, q.y - by) : Infinity }; })
      .sort((a, b) => a.px - b.px);
  }
}
