// Simulert skytter. Lytter på kommandobussen, svarer med fraser fra doktrine.json,
// legger våpenet og skyter salver.
//
// Forløp (UTKAST – må avstemmes mot reglement/instruktør):
//   målmelding  -> «Sett!», legger våpenet (med et realistisk avstandsestimatfeil) og skyter en innskytingssalve
//   korreksjon  -> justerer siktepunktet med stegene i doktrinen og skyter en ny salve
//   på          -> virkningsild: salver med jevne mellomrom til «stans» (maks 8)
//   stans/fare  -> stanser ilden
import { gauss } from "./ballistikk.js";

const MAKS_VIRKNINGSSALVER = 8;

export class Skytter {
  constructor(buss, doktrine, { påSvar, våpen } = {}) {
    this.doktrine = doktrine;
    this.påSvar = påSvar ?? (() => {});
    this.våpen = våpen;
    this.tilstand = "klar"; // klar | har_mål | virkning
    this.sikte = null;      // {avstand (m), vinkel (rad, + = høyre)}
    this.tidtakere = new Set();
    this.virkningssalver = 0;
    buss.på("*", (k, post) => this.motta(k, post));
  }

  motta(k, post) {
    if (!post.gyldig) return;
    const steg = this.doktrine.korreksjon.steg_meter;
    switch (k.type) {
      case "målmelding": {
        this.stoppIld();
        const vinkel = klokkeTilRad(k.retning);
        // Skytteren finner målet, men avstandsbedømmelsen er ikke perfekt
        this.sikte = {
          avstand: Math.max(30, k.avstand * (1 + gauss() * 0.06)),
          vinkel: vinkel + gauss() * 3 / k.avstand,
        };
        this.tilstand = "har_mål";
        this.svar("målmelding", rand(500, 900));
        this.etter(rand(1600, 2400), () => this.salve());
        break;
      }
      case "korreksjon": {
        if (!this.sikte) { this.svar("målmelding_ikke_sett", rand(400, 700)); return; }
        this.stoppIld();
        const s = this.sikte;
        if (k.retning === "venstre") s.vinkel -= steg.side / s.avstand;
        if (k.retning === "høyre") s.vinkel += steg.side / s.avstand;
        if (k.retning === "kortere") s.avstand = Math.max(30, s.avstand - steg.dybde);
        if (k.retning === "lenger") s.avstand += steg.dybde;
        this.tilstand = "har_mål";
        this.svar("korreksjon", rand(300, 600));
        this.etter(rand(900, 1400), () => this.salve());
        break;
      }
      case "på": {
        if (!this.sikte) { this.svar("målmelding_ikke_sett", rand(400, 700)); return; }
        this.stoppIld();
        this.tilstand = "virkning";
        this.virkningssalver = 0;
        this.svar("på", rand(300, 500));
        this.etter(rand(500, 800), () => this.salve());
        break;
      }
      case "stans":
        this.stoppIld();
        this.tilstand = this.sikte ? "har_mål" : "klar";
        this.svar("stans", rand(300, 500));
        break;
      case "fare":
        this.stoppIld();
        this.svar("fare", rand(250, 450));
        break;
    }
  }

  salve() {
    if (!this.sikte || !this.våpen) return;
    const { avstand, vinkel } = this.sikte;
    const virkning = this.tilstand === "virkning";
    const antall = virkning ? Math.round(rand(6, 9)) : Math.round(rand(4, 6));
    this.våpen.salve({ x: avstand * Math.sin(vinkel), z: avstand * Math.cos(vinkel) }, antall);
    if (virkning && ++this.virkningssalver < MAKS_VIRKNINGSSALVER) {
      this.etter(rand(1800, 2800), () => this.salve());
    } else if (virkning) {
      this.tilstand = "har_mål";
    }
  }

  stoppIld() {
    for (const t of this.tidtakere) clearTimeout(t);
    this.tidtakere.clear();
    this.våpen?.stopp();
    if (this.tilstand === "virkning") this.tilstand = "har_mål";
  }

  svar(nøkkel, forsinkelse) {
    const liste = this.doktrine.svarfraser[nøkkel] ?? [];
    if (!liste.length) return;
    const tekst = liste[Math.floor(Math.random() * liste.length)];
    setTimeout(() => this.påSvar(tekst, this.tilstand), forsinkelse);
  }

  etter(ms, fn) {
    const t = setTimeout(() => { this.tidtakere.delete(t); fn(); }, ms);
    this.tidtakere.add(t);
  }
}

function klokkeTilRad(klokke) {
  let t = klokke % 12;
  if (t > 6) t -= 12;
  return t * 30 * Math.PI / 180;
}
const rand = (a, b) => a + Math.random() * (b - a);
