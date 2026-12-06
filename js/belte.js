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
const MAKS_RYKKFART = 0.4;    // m/s – mest fart et ledd kan få av at båndet dras
const HVILEFART = 0.05;       // m/s – et ledd på bakken som går saktere enn dette, blir liggende (statisk friksjon)

export class Kjede {
  static følgLederen = true; // (kan slås av for feilsøking)
  static maks = 1.005;       // lengre enn dette: dras inn til delingen
  static småFart = 1;        // andel av små rettinger som blir fart
  static friksjon = true;    // statisk friksjon på bakken
  /**
   * @param {number} deling  avstand mellom leddene (m)
   * @param {object} o  { radius: høyde over bakken for et ledd som ligger (m), dras: båndet inn i våpenet }
   */
  constructor(deling, { radius = 0.006, dras = false } = {}) {
    this.deling = deling;
    this.radius = radius;
    this.dras = dras; // båndet dras av våpenet: kan ikke strekkes (følg lederen fra matingen)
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
      let pt;
      if (i + 1 < bane.length) {
        const b = bane[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1, f = Math.min(1, rest / L);
        pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      } else {
        // Banen er brukt opp: fortsett rett fram (ikke legg ledd oppå hverandre – de ville skutt fra hverandre)
        const s = this.p.at(-1), f0 = this.p.at(-2) ?? bane.at(-2) ?? s;
        let d = [s[0] - f0[0], s[1] - f0[1], s[2] - f0[2]];
        const l = Math.hypot(...d) || 1; d = d.map((x) => x / l);
        pt = [s[0] + d[0] * this.deling, s[1] + d[1] * this.deling, s[2] + d[2] * this.deling];
      }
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
  oppdater(dt, { anker = null, hale = null, bakke, dra = true }) {
    // bakke: høyde (tall) eller funksjon (x, z) -> høyde – f.eks. toppen av en båndhaug der leddet ligger
    const gulvVed = typeof bakke === "function" ? (p) => bakke(p[0], p[2], p[1]) + this.radius : (() => { const g = bakke + this.radius; return () => g; })();
    this.rest = Math.min(this.rest + dt, 0.1);
    let uro = 0;
    // Fri ende (ikke festet i kasse/kveil): et bånd med 15–20+ patroner er tungt og henger roligere;
    // bare de siste 5–10 patronene kan piske litt rundt. Tyngden gir mer demping og mindre fart fra rykk.
    this.friHale = !!anker && !hale;
    const tung = this.friHale && this.p.length > 10;
    const demping = !this.friHale ? DEMPING : tung ? 0.93 : 0.965;
    while (this.rest >= STEG) {
      this.rest -= STEG;
      const n = this.p.length;
      for (let i = 0; i < n; i++) {
        if (this.sover[i]) continue;
        const p = this.p[i], q = this.q[i];
        const vx = (p[0] - q[0]) * demping, vy = (p[1] - q[1]) * demping, vz = (p[2] - q[2]) * demping;
        q[0] = p[0]; q[1] = p[1]; q[2] = p[2];
        p[0] += vx; p[1] += vy - G * STEG * STEG; p[2] += vz;
      }
      const A = anker?.(), H = hale?.();
      // Ledd som ligger i ro, våkner når båndet på en av sidene er stramt (dras i)
      for (let i = 1; i < n; i++) {
        if (!this.sover[i]) continue;
        const b = this.p[i];
        for (const j of [i - 1, i + 1]) {
          if (j < 0 || j >= n || this.sover[j]) continue;
          const a = this.p[j];
          if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > this.deling * 1.01) { this.sover[i] = false; break; }
        }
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
        for (let i = A ? 1 : 0; i < n; i++) {
          if (this.sover[i]) continue;
          const p = this.p[i], gulv = gulvVed(p);
          if (p[1] < gulv) {
            p[1] = gulv;
            const q = this.q[i];
            q[0] += (p[0] - q[0]) * FRIKSJON; q[2] += (p[2] - q[2]) * FRIKSJON;
            if (q[1] < gulv) q[1] = gulv;
          }
        }
      }
      // Båndet kan ikke strekkes: avstanden mellom patronene er fast. Fra matingen og utover dras hvert
      // ledd etter det foran (følg lederen), så et stramt bånd alltid drar resten med seg – også ledd
      // som ligger i ro i kveilen. Ved store rykk blir en liten del av flyttingen fart (ellers piskes båndet opp).
      if (A && this.dras && Kjede.følgLederen) {
        // Mens våpenet drar og båndet er festet i begge ender (kasse/kveil): gå fra matingen og fra
        // halen vekselvis. I hvile bare fra matingen – vekselvise pass gir små motsatte rettinger som
        // aldri dør ut; strekk mot kveilen/kassen tas da opp ved at en patron til løftes ut.
        // (I hvile retter passene bare store strekk, så de ikke gir evig dirring – se under.)
        const pass = H ? (dra ? [1, -1, 1, -1, 1, -1, 1] : [1, -1, 1]) : [1];
        for (const retning of pass) {
          const fra = retning > 0 ? 1 : n - 2, til = retning > 0 ? (H ? n - 1 : n) : 0;
          for (let i = fra; retning > 0 ? i < til : i > til; i += retning) {
            const a = this.p[i - retning], b = this.p[i]; // a = leddet vi følger, b = det som dras
            const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
            const l = Math.hypot(dx, dy, dz);
            if (l <= this.deling * (dra ? Kjede.maks : 1.08)) continue; // i hvile: bare store strekk
            if (this.sover[i]) {
              // Ligger i ro på bakken: løftes først når det blir dratt i – og da med en gang
              if (retning < 0 || l <= this.deling * 1.01) continue;
              this.sover[i] = false;
            }
            let mx, my, mz;
            const gulvB = gulvVed(b), høyde = a[1] - gulvB;
            if (b[1] <= gulvB + 0.001 && høyde > -0.001 && høyde < this.deling * 0.98) {
              // Ledd som ligger på bakken, glir bortover langs bakken (tyngden holder det nede) –
              // det løftes først når leddet foran drar det opp. (Ligger leddet foran lavere – nedenfor
              // kanten av en båndhaug – dras det rett mot det i stedet.)
              const h = Math.sqrt(this.deling * this.deling - Math.max(0, høyde) * Math.max(0, høyde));
              const lh = Math.hypot(dx, dz) || 1e-9;
              mx = b[0] - (a[0] + dx / lh * h); my = b[1] - gulvB; mz = b[2] - (a[2] + dz / lh * h);
            } else {
              const k = (l - this.deling) / l;
              mx = dx * k; my = dy * k; mz = dz * k;
            }
            b[0] -= mx; b[1] -= my; b[2] -= mz;
            // Hvor mye av flyttingen som blir fart (Verlet: det som ikke flyttes med i forrige posisjon).
            // Små rettinger blir fart som vanlig (det motvirker tyngden, så båndet kommer til ro).
            // Store rykk gir høyst MAKS_RYKKFART – ellers slenges ledd som dras langt på én gang.
            const lm = Math.abs(mx) + Math.abs(my) + Math.abs(mz);
            const fart = lm > 0.002 ? Math.min(1, (tung ? 0.5 : 1) * MAKS_RYKKFART * STEG / lm) : Kjede.småFart;
            const q = this.q[i];
            q[0] -= mx * (1 - fart); q[1] -= my * (1 - fart); q[2] -= mz * (1 - fart);
            this.sover[i] = false;
          }
        }
      }
      // Statisk friksjon: patroner som ligger på bakken og nesten står stille, blir liggende (som i
      // kveilen) til båndet faktisk drar i dem. Ellers flytter avstandskontrollen dem litt fram og tilbake
      // hvert steg – særlig når båndet er festet i begge ender – og båndet slutter aldri å svinge.
      if (this.dras && A && Kjede.friksjon) {
        const siste = H ? n - 2 : n - 1;
        for (let i = 4; i <= siste; i++) {
          if (this.sover[i]) continue;
          const p = this.p[i], q = this.q[i];
          if (p[1] > gulvVed(p) + 0.0008) continue;
          if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) > HVILEFART * STEG) continue;
          this.sover[i] = true; q[0] = p[0]; q[1] = p[1]; q[2] = p[2];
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
    return this.uro > 0.05; // under 5 cm/s (0,2 mm per steg) synes ikke
  }

  /**
   * Et skudd: første patron trekkes inn i våpenet. nyttNr: en ny patron kommer ut av kassen i halen
   * (null = ingen flere – båndet blir kortere).
   */
  trekkInn(nyttNr, styrke = 1, nyPos = null) {
    if (!this.p.length) return;
    this.p.shift(); this.q.shift(); this.nr.shift(); this.sover.shift();
    if (this.sover.length) this.sover[0] = false;
    if (nyttNr != null && this.p.length) {
      const n = this.p.length, s = this.p[n - 1], f = this.p[n - 2] ?? s;
      const ny = nyPos ? [...nyPos] : [2 * s[0] - f[0], 2 * s[1] - f[1], 2 * s[2] - f[2]]; // ellers i forlengelsen
      this.p.push(ny); this.q.push([...ny]); this.nr.push(nyttNr); this.sover.push(false);
    }
    this.støt(styrke);
  }

  /** Legg et ledd til i halen (en patron som løftes av kveilen eller dras ut av kassen). */
  leggTilHale(pos, nr) {
    this.p.push([...pos]); this.q.push([...pos]); this.nr.push(nr); this.sover.push(false);
  }

  /** Hvor mye siste ledd er strukket ut over delingen (1 = riktig). */
  get haleStrekk() {
    const n = this.p.length;
    if (n < 2) return 1;
    const a = this.p[n - 2], b = this.p[n - 1];
    return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / this.deling;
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
    // Et tungt, fritt hengende bånd hopper lite; de siste få patronene kan slå mer
    if (this.friHale) styrke *= this.p.length > 10 ? 0.05 : 0.35;
    const n = Math.min(12, this.p.length);
    const side = (Math.random() - 0.5) * 2; // hvilken vei denne patronen slår ut
    for (let i = 1; i < n; i++) {
      if (this.sover[i]) continue;
      const q = this.q[i], p = this.p[i], d = Math.exp(-(i - 1) / 2.2); // sterkest nærmest åpningen
      if ((p[1] - q[1]) / STEG > 0.4) continue; // allerede på vei opp: ikke bygg opp mer fart
      const opp = styrke * (0.5 + Math.random() * 0.7) * d;                 // hopper opp
      const sv = styrke * (side * 0.5 + (Math.random() - 0.5) * 0.5) * d;   // og hit og dit
      const fram = styrke * (Math.random() - 0.5) * 0.3 * d;
      q[0] -= sv * STEG; q[1] -= opp * STEG; q[2] -= fram * STEG;
    }
  }
}
