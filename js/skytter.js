// Simulert skytter. Lytter på kommandobussen, svarer med fraser fra doktrine.json,
// legger våpenet og skyter salver.
//
// Forløp (UTKAST – må avstemmes mot reglement/instruktør):
//   målmelding  -> «Sett!», legger våpenet (med et realistisk avstandsestimatfeil) og skyter en innskytingssalve
//   korreksjon  -> venstre/høyre: flytter siktepunktet 2–5 m til siden.
//                  kort/lang: flytter nedslagene en andel (30–60 %) av treffområdets lengde lenger unna/
//                  nærmere. Treffområdet regnes ut fra kulebanen, så steget følger nedslagsvinkelen:
//                  langt liggende på flat mark, kort fra overhøyde.
//                  Snur korreksjonen på samme akse (høyre -> venstre, kort -> lang), sikter skytteren
//                  midt mellom de to forrige siktepunktene (gaffel). Fortsetter den samme vei, tar han
//                  et nytt steg.
//   på          -> virkningsild: ekstra lange byger med jevne mellomrom til «stans» (maks 8)
//   bekjempet   -> «Mål bekjempet!», stanser ilden
//   neste_mål   -> skifter til nærmeste stående soldat til venstre/høyre for forrige mål.
//                  Ingen innen rimelig avstand (neste_mål_maks_side_m) -> «HVOR?»
//   stans/fare  -> stanser ilden
//
// Ser skytteren virkelige mål (fiender), legger han seg på målet nærmest meldt retning og avstand
// med liten feil, så første salve kommer nær målet. Faller målet han skyter på, stanser han selv.
import { gauss, løsElevasjon, rekkevidde } from "./ballistikk.js";

const MIN_AVSTAND = 30, MAKS_AVSTAND = 2000;

const MAKS_VIRKNINGSSALVER = 8;
const INNSKYTING_SKUDD = [4, 6];
const VIRKNING_SKUDD = [14, 22]; // «PÅ» gir ekstra lange byger

export class Skytter {
  constructor(buss, doktrine, { påSvar, våpen, fiender } = {}) {
    this.doktrine = doktrine;
    this.påSvar = påSvar ?? (() => {});
    this.våpen = våpen;
    this.fiender = fiender;
    this.mål = null;        // soldaten skytteren skyter på (hvis han ser en)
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
        const mm = this.doktrine.målmelding;
        const meldtVinkel = klokkeTilRad(k.retning);
        const soldat = this.finnMål(meldtVinkel, k.avstand);
        if (soldat) {
          this.leggPå(soldat);
        } else {
          // Ingen synlige mål der: bruk meldt avstand, men avstandsbedømmelsen er ikke perfekt
          this.mål = null;
          this.sikte = {
            avstand: Math.max(30, k.avstand * (1 + gauss() * (mm.meldt_avstandsfeil_andel ?? 0.06))),
            vinkel: meldtVinkel + gauss() * 3 / k.avstand,
          };
        }
        this.nullstillGaffel();
        this.tilstand = "har_mål";
        this.svar("målmelding", rand(500, 900));
        this.etter(rand(1600, 2400), () => this.salve());
        break;
      }
      case "bekjempet":
        this.stoppIld();
        this.mål = null;
        this.tilstand = this.sikte ? "har_mål" : "klar";
        this.svar("bekjempet", rand(300, 500));
        break;
      case "neste_mål": {
        this.stoppIld();
        const neste = this.finnNeste(k.retning);
        if (!neste) { this.svar("hvor", rand(300, 600)); break; }
        this.leggPå(neste);
        this.nullstillGaffel();
        this.tilstand = "har_mål";
        this.svar("neste_mål", rand(400, 700));
        this.etter(rand(1200, 1800), () => this.salve());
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

  /** Stående/synlige soldater (tom liste hvis ingen fiender). */
  levendeMål() {
    return (this.fiender?.soldater ?? []).filter((s) => s.levende && s.synlig);
  }

  /** Soldaten nærmest meldt retning og avstand, hvis noen er rimelig nær. */
  finnMål(vinkel, avstand) {
    let best = null, bestPoeng = Infinity;
    for (const s of this.levendeMål()) {
      const dv = Math.abs(Math.atan2(s.x, s.z) - vinkel);       // en halv klokketime = 0,26 rad
      const dd = Math.abs(Math.log(s.avstand / avstand));        // forholdet mellom avstandene
      if (dv > 0.3 || dd > 0.5) continue;
      const poeng = dv / 0.26 + dd / 0.25;
      if (poeng < bestPoeng) { best = s; bestPoeng = poeng; }
    }
    return best;
  }

  /** Nærmeste stående soldat til venstre/høyre for forrige mål (eller siktepunkt). */
  finnNeste(retning) {
    const ref = this.mål ? { avstand: this.mål.avstand, vinkel: Math.atan2(this.mål.x, this.mål.z) } : this.sikte;
    if (!ref) return null;
    const fortegn = retning === "høyre" ? 1 : -1;
    const maks = this.doktrine.målmelding.neste_mål_maks_side_m ?? 30;
    let best = null, bestSide = Infinity;
    for (const s of this.levendeMål()) {
      if (s === this.mål) continue;
      const side = (Math.atan2(s.x, s.z) - ref.vinkel) * ref.avstand * fortegn; // m til riktig side
      const dybde = Math.abs(s.avstand - ref.avstand);
      if (side < 0.5 || dybde > Math.max(40, ref.avstand * 0.3)) continue;
      if (side < bestSide) { best = s; bestSide = side; }
    }
    return best && bestSide <= maks ? best : null;
  }

  /** Legg våpenet på en soldat med liten feil. */
  leggPå(soldat) {
    const mm = this.doktrine.målmelding;
    const d = soldat.avstand;
    this.mål = soldat;
    this.sikte = {
      avstand: Math.max(30, d * (1 + gauss() * (mm.avstandsfeil_andel ?? 0.03))),
      vinkel: Math.atan2(soldat.x, soldat.z) + gauss() * (mm.sidefeil_m ?? 1.5) / d,
    };
  }

  /** Kalles når en soldat faller. Var det målet (eller en nær siktepunktet), stanser skytteren. */
  soldatFalt(soldat) {
    if (!this.sikte || this.tilstand === "klar") return;
    const sx = this.sikte.avstand * Math.sin(this.sikte.vinkel), sz = this.sikte.avstand * Math.cos(this.sikte.vinkel);
    const nær = Math.hypot(soldat.x - sx, soldat.z - sz) < Math.max(12, this.sikte.avstand * 0.05);
    if (soldat !== this.mål && !nær) return;
    this.stoppIld();
    this.mål = soldat; // referanse for «neste mål»
    this.tilstand = "har_mål";
    this.svar("mål_nede", rand(400, 800));
  }

  nullstillGaffel() {
    // Per akse: verdien før siste korreksjon og retningen (+1/−1) på siste korreksjon.
    this.gaffel = { side: { forrige: null, retning: 0 }, dybde: { forrige: null, retning: 0 } };
  }

  /**
   * Lengden (m) på treffområdet på bakken ved skuddavstand D: hvor langt nedslagene i en salve
   * sprer seg i dybden. Regnes fra elevasjonsspredningen og kulebanen, så den følger nedslagsvinkelen.
   */
  treffområde(munningH, D, spredningRad) {
    const el = løsElevasjon(munningH, D);
    const lang = rekkevidde(munningH, el + spredningRad), kort = rekkevidde(munningH, el - spredningRad);
    return Math.min(lang, MAKS_AVSTAND * 2) - kort;
  }

  /**
   * Flytt siktepunktet etter en korreksjon.
   * Side regnes i vinkel (2–5 m i målets avstand). Dybde regnes i meter langs bakken, med steg som
   * en andel av treffområdets lengde (se doktrine.json: korreksjon.dybde).
   */
  korriger(retning) {
    const s = this.sikte, kd = this.doktrine.korreksjon;
    const akse = retning === "venstre" || retning === "høyre" ? "side" : "dybde";
    const fortegn = retning === "høyre" || retning === "kort" ? 1 : -1; // kort = skyt lenger unna
    const h = this.gaffel[akse];
    const nå = akse === "side" ? s.vinkel : s.avstand;
    const snudd = h.retning === -fortegn && h.forrige !== null && Math.random() < (kd.midtpunkt_sannsynlighet ?? 1);
    let ny;
    if (akse === "side") {
      const meterTilRad = (m) => m / s.avstand;
      ny = snudd ? (nå + h.forrige) / 2 + meterTilRad(gauss() * 0.4)
        : nå + fortegn * meterTilRad(rand(kd.steg_meter.min, kd.steg_meter.maks));
      s.vinkel = ny;
    } else {
      const d = kd.dybde;
      const munningH = this.våpen?.munning?.()?.y ?? 0.5;
      const L = this.treffområde(munningH, s.avstand, d.spredning_rad);
      const maks = Math.max(d.min_m, d.maks_andel_av_avstand * s.avstand);
      ny = snudd ? (nå + h.forrige) / 2 + gauss() * Math.min(0.05 * L, 0.03 * s.avstand)
        : nå + fortegn * Math.min(maks, Math.max(d.min_m, rand(...d.andel_av_treffområde) * L));
      s.avstand = Math.max(MIN_AVSTAND, Math.min(MAKS_AVSTAND, ny));
    }
    h.forrige = nå;
    h.retning = fortegn;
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
