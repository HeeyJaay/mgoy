// Kjedefysikk for patronbåndet: en kjede av punkter (ett per patron) med fast avstand (deling), tyngdekraft,
// luftdemping og bakke med friksjon. Verlet-integrasjon med flere avstandsrunder per steg.
//
// Brukes to steder:
//   - båndet INN i våpenet: første punkt er festet i matingen. Når et skudd går av, forsvinner første
//     patron inn i våpenet og neste blir rykket fram til matingen – rykket forplanter seg nedover kjeden.
//     Hver avfyring gir i tillegg små tilfeldige støt (våpenet rister og napper i båndet), så båndet
//     danser. Halen ligger enten fri på bakken (MG3) eller er festet i ammunisjonskassen (M240/M249).
//   - det tomme DM1-båndet UT av MG3 på høyre side: første punkt er festet i utgangen, og for hvert
//     skudd skyves et nytt ledd ut, så båndet presses ut, henger ned og legger seg på bakken.
//
// Alle posisjoner er i verdenskoordinater (m), så båndet henger etter når våpenet svinges.

const G = 9.81;
const STEG = 1 / 240;          // s per fysikksteg
const DEMPING = 0.985;         // luftmotstand per steg
const RUNDER = 12;             // avstandsrunder per steg (stivhet)
const FRIKSJON = 0.55;         // andel av sidefarten som tapes ved bakkekontakt per steg

export class Kjede {
  /**
   * @param {number} deling  avstand mellom leddene (m)
   * @param {object} o  { radius: høyde over bakken for et ledd som ligger (m) }
   */
  constructor(deling, { radius = 0.006 } = {}) {
    this.deling = deling;
    this.radius = radius;
    this.p = [];   // [x,y,z] nå
    this.q = [];   // [x,y,z] forrige steg (Verlet)
    this.nr = [];  // patronnummer (for sporlys), eller 0
    this.sover = []; // ledd som ligger urørt i kveilen til båndet strammes (holdes i ro, simuleres ikke)
    this.rest = 0; // tid som ikke er simulert ennå (s)
    this.uro = 0;  // hvor mye som beveger seg (for å vite om scenen må tegnes på nytt)
  }

  get lengde() { return this.p.length; }

  /** Legg kjeden ut langs punktene i `bane` (liste av [x,y,z]) med riktig deling. */
  leggUt(bane, antall, nrFra = 1) {
    this.p = []; this.q = []; this.nr = []; this.sover = [];
    let i = 0, rest = 0;
    let a = bane[0];
    this.p.push([...a]); this.q.push([...a]); this.nr.push(nrFra);
    for (let k = 1; k < antall; k++) {
      let igjen = this.deling;
      while (i + 1 < bane.length) {
        const b = bane[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) - rest;
        if (l >= igjen) { rest += igjen; break; }
        igjen -= l; rest = 0; i++; a = bane[i];
      }
      const b = bane[Math.min(i + 1, bane.length - 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1, f = Math.min(1, rest / L);
      const pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      this.p.push(pt); this.q.push([...pt]); this.nr.push(nrFra + k);
    }
    this.sover = this.p.map(() => false);
  }

  /** Legg kjeden direkte i gitte punkter (ett per ledd). sover[i] = true: ligger i ro til det strammes. */
  settPunkter(punkter, nr, sover) {
    this.p = punkter.map((p) => [...p]); this.q = punkter.map((p) => [...p]);
    this.nr = [...nr]; this.sover = [...sover];
  }

  /**
   * Simuler fram til nå. anker() -> [x,y,z] for første ledd; hale() -> [x,y,z] | null for siste ledd
   * (festet i kassen), bakke = høyden på bakken (m).
   */
  oppdater(dt, { anker = null, hale = null, bakke }) {
    this.rest = Math.min(this.rest + dt, 0.1);
    let uro = 0;
    while (this.rest >= STEG) {
      this.rest -= STEG;
      const n = this.p.length;
      for (let i = 0; i < n; i++) {
        if (this.sover[i]) continue;
        const p = this.p[i], q = this.q[i];
        const vx = (p[0] - q[0]) * DEMPING, vy = (p[1] - q[1]) * DEMPING, vz = (p[2] - q[2]) * DEMPING;
        q[0] = p[0]; q[1] = p[1]; q[2] = p[2];
        p[0] += vx; p[1] += vy - G * STEG * STEG; p[2] += vz;
      }
      const A = anker?.(), H = hale?.();
      // Ledd i kveilen våkner når båndet foran dem er stramt
      for (let i = 1; i < n; i++) {
        if (!this.sover[i] || this.sover[i - 1]) continue;
        const a = this.p[i - 1], b = this.p[i];
        if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > this.deling * 1.03) this.sover[i] = false;
      }
      for (let r = 0; r < RUNDER; r++) {
        if (A) { this.p[0][0] = A[0]; this.p[0][1] = A[1]; this.p[0][2] = A[2]; }
        if (H) { const s = this.p[n - 1]; s[0] = H[0]; s[1] = H[1]; s[2] = H[2]; }
        for (let i = 0; i + 1 < n; i++) {
          const a = this.p[i], b = this.p[i + 1];
          const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
          const l = Math.hypot(dx, dy, dz) || 1e-9, k = (l - this.deling) / l;
          // Første ledd er festet: hele korreksjonen på det neste. Ellers deles den. Sovende ledd står i ro.
          const wa = (i === 0 && A) || this.sover[i] ? 0 : 0.5;
          const wb = (H && i + 1 === n - 1) || this.sover[i + 1] ? 0 : 0.5;
          const sum = wa + wb;
          if (!sum) continue;
          a[0] += dx * k * wa / sum; a[1] += dy * k * wa / sum; a[2] += dz * k * wa / sum;
          b[0] -= dx * k * wb / sum; b[1] -= dy * k * wb / sum; b[2] -= dz * k * wb / sum;
        }
        // Bakken
        const gulv = bakke + this.radius;
        for (let i = A ? 1 : 0; i < n; i++) {
          if (this.sover[i]) continue;
          const p = this.p[i];
          if (p[1] < gulv) {
            p[1] = gulv;
            const q = this.q[i];
            q[0] += (p[0] - q[0]) * FRIKSJON; q[2] += (p[2] - q[2]) * FRIKSJON;
            if (q[1] < gulv) q[1] = gulv;
          }
        }
      }
      // Hvor mye kjeden faktisk flyttet seg i dette steget (etter festing, avstander og bakke)
      uro = 0;
      for (let i = 1; i < n; i++) {
        const p = this.p[i], q = this.q[i];
        uro = Math.max(uro, Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]));
      }
    }
    this.uro = uro / STEG; // ca. m/s
    return this.uro > 0.01;
  }

  /**
   * Et skudd: første patron trekkes inn i våpenet. nyttNr: en ny patron kommer ut av kassen i halen
   * (null = ingen flere – båndet blir kortere).
   */
  trekkInn(nyttNr, styrke = 1) {
    if (!this.p.length) return;
    this.p.shift(); this.q.shift(); this.nr.shift(); this.sover.shift();
    if (this.sover.length) this.sover[0] = false;
    if (nyttNr != null && this.p.length) {
      const n = this.p.length, s = this.p[n - 1], f = this.p[n - 2] ?? s;
      const ny = [2 * s[0] - f[0], 2 * s[1] - f[1], 2 * s[2] - f[2]]; // i forlengelsen av kjeden
      this.p.push(ny); this.q.push([...ny]); this.nr.push(nyttNr); this.sover.push(false);
    }
    this.støt(styrke);
  }

  /** Et skudd: et nytt tomt ledd skyves ut i utgangen (DM1-båndet ut av MG3). */
  skyvUt(anker, retning, maks, styrke = 1) {
    const ny = [anker[0], anker[1], anker[2]];
    // Leddene som allerede er ute, får et dytt utover
    for (let i = 0; i < Math.min(4, this.p.length); i++) {
      const p = this.p[i], f = 0.004 * styrke * (1 - i / 4);
      p[0] += retning[0] * f; p[1] += retning[1] * f; p[2] += retning[2] * f;
    }
    this.p.unshift(ny); this.q.unshift([...ny]); this.nr.unshift(0); this.sover.unshift(false);
    if (this.p.length > maks) { this.p.pop(); this.q.pop(); this.nr.pop(); this.sover.pop(); }
    this.støt(styrke * 0.6);
  }

  /**
   * Våpenet rister og napper. Når en patron rykkes inn, blir neste dratt hardt mot kanten av
   * mateåpningen og hopper opp og til siden; støtet forplanter seg og dør ut nedover båndet.
   * Støtet gis som fart (m/s) ved å flytte forrige posisjon (Verlet).
   */
  støt(styrke) {
    const n = Math.min(12, this.p.length);
    const side = (Math.random() - 0.5) * 2; // hvilken vei denne patronen slår ut
    for (let i = 1; i < n; i++) {
      if (this.sover[i]) continue;
      const q = this.q[i], d = Math.exp(-(i - 1) / 2.2); // sterkest nærmest åpningen
      const opp = styrke * (0.5 + Math.random() * 0.7) * d;                 // hopper opp
      const sv = styrke * (side * 0.5 + (Math.random() - 0.5) * 0.5) * d;   // og hit og dit
      const fram = styrke * (Math.random() - 0.5) * 0.3 * d;
      q[0] -= sv * STEG; q[1] -= opp * STEG; q[2] -= fram * STEG;
    }
  }
}
