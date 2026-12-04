// Simulert skytter. Lytter på kommandobussen, svarer med fraser fra doktrine.json,
// legger våpenet og skyter salver.
//
// Forløp (UTKAST – må avstemmes mot reglement/instruktør):
//   målmelding  -> «Sett!», legger våpenet (med et realistisk avstandsestimatfeil) og skyter en innskytingssalve
//   korreksjon  -> flytter siktepunktet 2–5 m (venstre/høyre, kort = lenger unna, lang = nærmere).
//                  Snur korreksjonen på samme akse (høyre -> venstre, kort -> lang), sikter skytteren
//                  midt mellom de to forrige siktepunktene (gaffel). Fortsetter den samme vei, flytter
//                  han videre 2–5 m.
//   på          -> virkningsild: ekstra lange byger med jevne mellomrom til «stans» (maks 8)
//   stans/fare  -> stanser ilden
import { gauss } from "./ballistikk.js";

const MAKS_VIRKNINGSSALVER = 8;
const INNSKYTING_SKUDD = [4, 6];
const VIRKNING_SKUDD = [14, 22]; // «PÅ» gir ekstra lange byger

export class Skytter {
  constructor(buss, doktrine, { påSvar, våpen } = {}) {
    this.doktrine = doktrine;
    this.påSvar = påSvar ?? (() => {});
    this.våpen = våpen;
    this.tilstand = "klar"; // klar | har_mål | virkning
    this.sikte = null;      // {avstand (m), vinkel (rad, + = høyre)}
    this.tidtakere = new Set();
    this.virkningssalver = 0;
    this.nullstillGaffel();
    buss.på("*", (k, post) => this.motta(k, post));
  }

  motta(k, post) {
    if (!post.gyldig) return;
    switch (k.type) {
      case "målmelding": {
        this.stoppIld();
        const vinkel = klokkeTilRad(k.retning);
        // Skytteren finner målet, men avstandsbedømmelsen er ikke perfekt
        this.sikte = {
          avstand: Math.max(30, k.avstand * (1 + gauss() * 0.06)),
          vinkel: vinkel + gauss() * 3 / k.avstand,
        };
        this.nullstillGaffel();
        this.tilstand = "har_mål";
        this.svar("målmelding", rand(500, 900));
        this.etter(rand(1600, 2400), () => this.salve());
        break;
      }
      case "korreksjon": {
        if (!this.sikte) { this.svar("målmelding_ikke_sett", rand(400, 700)); return; }
        this.stoppIld();
        this.korriger(k.retning);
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
    const antall = Math.round(rand(...(virkning ? VIRKNING_SKUDD : INNSKYTING_SKUDD)));
    this.våpen.salve({ x: avstand * Math.sin(vinkel), z: avstand * Math.cos(vinkel) }, antall);
    if (virkning && ++this.virkningssalver < MAKS_VIRKNINGSSALVER) {
      this.etter(rand(1800, 2800), () => this.salve());
    } else if (virkning) {
      this.tilstand = "har_mål";
    }
  }

  nullstillGaffel() {
    // Per akse: verdien før siste korreksjon og retningen (+1/−1) på siste korreksjon.
    this.gaffel = { side: { forrige: null, retning: 0 }, dybde: { forrige: null, retning: 0 } };
  }

  /** Flytt siktepunktet etter en korreksjon. Side regnes i vinkel, dybde i meter. */
  korriger(retning) {
    const s = this.sikte, kd = this.doktrine.korreksjon;
    const akse = retning === "venstre" || retning === "høyre" ? "side" : "dybde";
    const fortegn = retning === "høyre" || retning === "kort" ? 1 : -1; // kort = skyt lenger unna
    const h = this.gaffel[akse];
    const nå = akse === "side" ? s.vinkel : s.avstand;
    const tilEnhet = (meter) => (akse === "side" ? meter / s.avstand : meter);
    let ny;
    if (h.retning === -fortegn && h.forrige !== null && Math.random() < (kd.midtpunkt_sannsynlighet ?? 1)) {
      // Snudd retning: sikt midt mellom de to forrige nedslagene (litt menneskelig unøyaktighet)
      ny = (nå + h.forrige) / 2 + tilEnhet(gauss() * 0.4);
    } else {
      ny = nå + fortegn * tilEnhet(rand(kd.steg_meter.min, kd.steg_meter.maks));
    }
    h.forrige = nå;
    h.retning = fortegn;
    if (akse === "side") s.vinkel = ny; else s.avstand = Math.max(30, ny);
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
