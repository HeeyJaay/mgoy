// Fiendtlige kjøretøy: kjører langs en rute (eller rett mot oss), stopper ved enden, setter av soldater og
// skyter. Lett kjøretøy (bil/pickup) settes ut av spill av MG-ild; pansret kjøretøy tåler MG (gnister) og må
// tas med Carl Gustaf.
//
// Tegnes som enkle 3D-kasser (skrog, hytte/tårn, hjul eller belter) gjennom perspektivet, med skygge, støv bak
// når det kjører, røyk når det er skadet og brann når det er ødelagt.

const rand = (a, b) => a + Math.random() * (b - a);

const TYPER = {
  lett: { L: 4.8, B: 1.9, H: 1.0, hytte: { l: 2.2, b: 1.7, h: 0.75, x: 0.2 }, fart: [9, 13], farge: [104, 104, 78], treff: [10, 18], hjul: 4 },
  pansret: { L: 6.6, B: 2.8, H: 1.6, hytte: { l: 1.6, b: 1.5, h: 0.6, x: -0.6 }, fart: [6, 9], farge: [86, 92, 66], treff: [Infinity, Infinity], belter: true, kanon: 2.4 },
};

export class Kjøretøy {
  constructor({ x, z, type = "lett", rute = [], forsinkelse = 0, nå, avsitting = 0, grunn }) {
    const T = TYPER[type] ?? TYPER.lett;
    this.type = type; this.T = T;
    this.x = x; this.z = z;
    this.grunn = grunn;
    // Ruta: oppgitte punkter, ellers rett mot oss til 60 % av avstanden (minst 80 m unna)
    const d = Math.hypot(x, z);
    this.rute = rute.length ? rute.map((q) => ({ ...q })) : [{ x: x * Math.max(0.4, 80 / d), z: z * Math.max(0.4, 80 / d) }];
    this.ri = 0;
    this.fartMaks = rand(...T.fart); this.fart = 0;
    this.kurs = Math.atan2(this.rute[0].x - x, this.rute[0].z - z);
    this.avsitting = avsitting;
    this.treffGrense = Math.round(rand(...T.treff));
    this.treff = 0;
    this.modus = "venter"; this.t0 = nå + forsinkelse * 1000;
    this.blinkTil = 0; this.nesteSkudd = 0;
    this.gnister = [];
    this.frø = Math.random();
  }

  get levende() { return this.modus !== "skadet" && this.modus !== "ødelagt"; }
  get synlig() { return this.modus !== "venter"; }
  get avstand() { return Math.hypot(this.x, this.z); }
  get beveger() { return this.modus === "kjører"; }
  get treffhøyde() { return this.T.H + this.T.hytte.h; }
  get kjøretøy() { return true; }
  holdtNede() { return false; }
  trykk() { return 0; }
  undertrykk() {}

  /** Oppdater. Returnerer {avsitt: n} når soldater skal sitte av. */
  oppdater(nå, dt, lyd) {
    if (this.modus === "venter") { if (nå >= this.t0) this.modus = "kjører"; return null; }
    let hendelse = null;
    if (this.modus === "kjører") {
      const m = this.rute[this.ri], dx = m.x - this.x, dz = m.z - this.z, l = Math.hypot(dx, dz);
      const siste = this.ri === this.rute.length - 1;
      const brems = siste ? Math.min(1, l / 25) : 1;
      this.fart += (this.fartMaks * Math.max(0.15, brems) - this.fart) * Math.min(1, dt * 0.8);
      const ønsket = Math.atan2(dx, dz);
      let dk = ønsket - this.kurs; dk -= 2 * Math.PI * Math.round(dk / (2 * Math.PI));
      this.kurs += Math.max(-0.6 * dt, Math.min(0.6 * dt, dk)); // svinger rolig
      const steg = this.fart * dt;
      this.x += Math.sin(this.kurs) * steg; this.z += Math.cos(this.kurs) * steg;
      if (l < Math.max(4, steg * 2)) {
        if (siste) {
          this.modus = "står"; this.fart = 0; this.tStopp = nå;
          if (this.avsitting) hendelse = { avsitt: this.avsitting };
          this.avsitting = 0;
        } else this.ri++;
      }
    } else if (this.modus === "står") {
      // Pansret: skyter med våpenstasjonen i korte byger
      if (this.T.kanon && nå >= this.nesteSkudd) {
        this.blinkTil = nå + 60; lyd?.fjernskudd?.(this.avstand);
        this.nesteSkudd = nå + (Math.random() < 0.3 ? rand(120, 200) : rand(1500, 4000));
      }
    }
    this.gnister = this.gnister.filter((g) => nå - g.t0 < 400);
    return hendelse;
  }

  /** Lokale koordinater (langs kursen u, opp, på tvers w) -> verden. */
  verden(u, y, w) {
    const s = Math.sin(this.kurs), c = Math.cos(this.kurs);
    return [this.x + u * s + w * c, (this.grunn?.(this.x, this.z) ?? 0) + y, this.z + u * c - w * s];
  }

  /** Treffer kulestykket a→b ({x, y, z}) kjøretøyet? Returnerer andelen langs stykket, eller null. */
  kryss(a, b) {
    const s = Math.sin(this.kurs), c = Math.cos(this.kurs), g = this.grunn?.(this.x, this.z) ?? 0;
    const lok = (p) => { const dx = p.x - this.x, dz = p.z - this.z; return [dx * s + dz * c, p.y - g, dx * c - dz * s]; };
    const A = lok(a), Bv = lok(b), T = this.T;
    const min = [-T.L / 2, 0.3, -T.B / 2], maks = [T.L / 2, T.H + T.hytte.h * 0.8, T.B / 2];
    let t0 = 0, t1 = 1;
    for (let i = 0; i < 3; i++) {
      const d = Bv[i] - A[i];
      if (Math.abs(d) < 1e-9) { if (A[i] < min[i] || A[i] > maks[i]) return null; continue; }
      let ta = (min[i] - A[i]) / d, tb = (maks[i] - A[i]) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) return null;
    }
    return t0;
  }

  /** Kula traff (punkt {x, y, z}). granat = Carl Gustaf-virkning. Returnerer true hvis kjøretøyet nå er ute av spill. */
  truffet(nå, punkt, { granat = null } = {}) {
    if (!this.levende) return false;
    this.gnister.push({ ...punkt, t0: nå, pansret: this.type === "pansret" });
    if (granat) {
      // HEAT og HEDP slår gjennom panser; HE ødelegger bare lette kjøretøy
      if (this.type === "lett" || granat.effekt === "heat" || granat.effekt === "hedp") { this.modus = "ødelagt"; this.tUte = nå; return true; }
      return false;
    }
    if (this.type === "pansret") return false; // MG gjør ingenting med panseret
    if (++this.treff >= this.treffGrense) { this.modus = "skadet"; this.tUte = nå; this.fart = 0; return true; }
    return false;
  }

  /** Tegn kjøretøyet. F = farger fra Fiender (dis/luftperspektiv). */
  tegn(v, F) {
    const { g, p, tilSkjerm, s: skala, nå } = v;
    const proj = (u, y, w) => { const [X, Y, Z] = this.verden(u, y, w), q = p.punkt(X, Y, Z); return q ? tilSkjerm(q.x, q.y) : null; };
    const T = this.T, ute = !this.levende;
    const k = p.skalaVed(this.x, this.z) * skala; // px per meter
    // Skygge
    const sk = [[-T.L / 2 - 0.3, -T.B / 2 - 0.2], [T.L / 2 + 0.3, -T.B / 2 - 0.2], [T.L / 2 + 0.3, T.B / 2 + 0.6], [-T.L / 2 - 0.3, T.B / 2 + 0.6]].map(([u, w]) => proj(u, 0.02, w));
    if (sk.every(Boolean)) { g.fillStyle = "rgba(0,0,0,.28)"; g.beginPath(); sk.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath(); g.fill(); }
    // Støv bak når det kjører
    if (this.modus === "kjører" && this.fart > 2) {
      for (let i = 0; i < 4; i++) {
        const q = proj(-T.L / 2 - 1 - i * 1.5, 0.6 + i * 0.3, (Math.sin(nå / 300 + i) * 0.6));
        if (!q) continue;
        const r = Math.max(2, (0.8 + i * 0.6) * k);
        g.fillStyle = `rgba(${F.støv},${0.22 - i * 0.04})`; g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.fill();
      }
    }
    // Kasser: skrog og hytte/tårn – flatene sortert bakfra
    const kasse = (u0, u1, y0, y1, w0, w1, farge) => {
      const c = [[u0, y0, w0], [u1, y0, w0], [u1, y0, w1], [u0, y0, w1], [u0, y1, w0], [u1, y1, w0], [u1, y1, w1], [u0, y1, w1]];
      const flater = [[0, 1, 5, 4, 0.85], [1, 2, 6, 5, 0.7], [2, 3, 7, 6, 0.6], [3, 0, 4, 7, 0.75], [4, 5, 6, 7, 1.0]];
      const V = c.map(([u, y, w]) => this.verden(u, y, w));
      const sentrum = this.verden((u0 + u1) / 2, (y0 + y1) / 2, (w0 + w1) / 2);
      const synlige = flater.map((f) => {
        const m = [0, 1, 2].map((d) => (V[f[0]][d] + V[f[1]][d] + V[f[2]][d] + V[f[3]][d]) / 4);
        const n = m.map((x, d) => x - sentrum[d]);
        const tilKamera = [-m[0], p.kamerahøyde - m[1], -m[2]];
        return { f, dot: n[0] * tilKamera[0] + n[1] * tilKamera[1] + n[2] * tilKamera[2], dybde: Math.hypot(m[0], m[2]) };
      }).filter((q) => q.dot > 0).sort((a, b) => b.dybde - a.dybde);
      for (const { f } of synlige) {
        const q = f.slice(0, 4).map((i) => { const pp = p.punkt(...V[i]); return pp ? tilSkjerm(pp.x, pp.y) : null; });
        if (!q.every(Boolean)) continue;
        const l = f[4] * (ute ? 0.45 : 1);
        g.fillStyle = F.farge(farge.map((x) => x * l));
        g.strokeStyle = "rgba(0,0,0,.35)"; g.lineWidth = 0.6;
        g.beginPath(); q.forEach((pp, i) => (i ? g.lineTo(pp.x, pp.y) : g.moveTo(pp.x, pp.y))); g.closePath(); g.fill(); g.stroke();
      }
    };
    const f0 = T.farge, f1 = f0.map((x) => x * 0.8), hjul = [26, 26, 24];
    // Hjul / belter
    if (T.belter) kasse(-T.L / 2, T.L / 2, 0, 0.7, -T.B / 2, T.B / 2, hjul.map((x) => x * 1.4));
    else for (const u of [-T.L * 0.32, T.L * 0.32]) for (const w of [-T.B / 2 + 0.15, T.B / 2 - 0.15]) kasse(u - 0.38, u + 0.38, 0, 0.75, w - 0.15, w + 0.15, hjul);
    kasse(-T.L / 2, T.L / 2, T.belter ? 0.55 : 0.45, T.H, -T.B / 2, T.B / 2, f0);
    const h = T.hytte;
    kasse(h.x - h.l / 2, h.x + h.l / 2, T.H, T.H + h.h, -h.b / 2, h.b / 2, f1);
    if (T.kanon) { // kanon/våpenstasjon
      const a = proj(h.x, T.H + h.h * 0.6, 0), b = proj(h.x + T.kanon, T.H + h.h * 0.6, 0);
      if (a && b) { g.strokeStyle = "rgb(30,32,26)"; g.lineWidth = Math.max(1, 0.12 * k); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
      if (this.blinkTil > nå && b) {
        g.save(); g.globalCompositeOperation = "lighter";
        const r = Math.max(3, 0.5 * k), gl = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
        gl.addColorStop(0, "rgba(255,250,210,1)"); gl.addColorStop(1, "rgba(255,120,0,0)");
        g.fillStyle = gl; g.beginPath(); g.arc(b.x, b.y, r, 0, Math.PI * 2); g.fill(); g.restore();
      }
    }
    // Røyk (skadet) / brann (ødelagt)
    if (ute) {
      const alder = (nå - this.tUte) / 1000;
      for (let i = 0; i < 7; i++) {
        const τ = (alder * 0.6 + i / 7) % 1, q = proj(0, T.H + h.h + τ * 6, τ * 2 * Math.sin(this.frø * 9));
        if (!q) continue;
        const r = Math.max(2, (0.6 + τ * 2.2) * k);
        g.fillStyle = this.modus === "ødelagt" ? `rgba(30,28,26,${0.55 * (1 - τ)})` : `rgba(90,90,88,${0.4 * (1 - τ)})`;
        g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.fill();
      }
      if (this.modus === "ødelagt") {
        const q = proj(0, T.H, 0);
        if (q) {
          g.save(); g.globalCompositeOperation = "lighter";
          const r = Math.max(3, (1 + 0.3 * Math.sin(nå / 90)) * k), gl = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
          gl.addColorStop(0, "rgba(255,200,80,.9)"); gl.addColorStop(1, "rgba(255,60,0,0)");
          g.fillStyle = gl; g.beginPath(); g.arc(q.x, q.y, r, 0, Math.PI * 2); g.fill(); g.restore();
        }
      }
    }
    // Gnister / treff i panseret
    if (this.gnister.length) {
      g.save(); g.globalCompositeOperation = "lighter";
      for (const gn of this.gnister) {
        const a = (nå - gn.t0) / 400, q = p.punkt(gn.x, gn.y, gn.z);
        if (!q) continue;
        const Q = tilSkjerm(q.x, q.y), r = Math.max(1.5, (gn.pansret ? 0.25 : 0.12) * k) * (1 - a);
        g.fillStyle = gn.pansret ? `rgba(255,230,160,${1 - a})` : `rgba(230,220,200,${0.8 * (1 - a)})`;
        g.beginPath(); g.arc(Q.x, Q.y, r, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
  }
}
