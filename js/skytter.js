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
//   «mye» + korr-> større steg (15–25 m til siden, 2,5× i dybden), ingen midtpunkt-gaffel
//   sveip       -> 2–4 vanlige byger fram og tilbake over 10–20 m av målområdet
//   skyt        -> «Begynn å skyt»: innskytingssalve dit han sikter, selv om han ikke ser målet
//   gjenta      -> ny byge på samme sted
//   (stille)    -> ingen melding 7–10 s etter en innskytingssalve: «Korrigering?», så ny salve etter 4–8 s
//   så_i_lendet -> nr. 2 peker med flat hånd: skytteren svinger våpenet dit og svarer «Følger.»
//   grunnpunkt  -> legger våpenet på grunnpunktet, «Sett grunnpunkt.»
//   gp_mål      -> mål angitt fra grunnpunkt (klokke + avstand fra grunnpunktet): leter der,
//                  «Sett!» + innskytingssalve hvis han ser målet, ellers «Ser ikke målet!»
//   på          -> 2–3 lange byger, så venter han. Ingen melding: «Meld nedslag!» / «Hvor treffer jeg?»
//   (snart tom) -> 30–40 skudd igjen: «Snart tom!»
//   (tomt)/lad_om -> «Tomt! Lader om!» / «Lader om!», lader om (8–12 s) og melder «Klar!».
//                  Mens han lader, svarer han «Lader!» på ildkommandoer; nr. 2 dekker med HK416.
//   (pipevarme) -> 300–400 skudd jevn ild: «Vi trenger pipebytte!». Nr. 2 melder «Klar for pipebytte»
//                  (pipebytte) -> han bytter pipe mens nr. 2 dekker. Reagerer ikke nr. 2, gløder pipa
//                  ved 400–500, og ved 500–600 roper han «PIPEBYTTE!» og bytter selv.
//   Skarpskytter (HK417): ett siktet skudd per målmelding/korreksjon/gjenta, en serie på 3–5 siktede
//                  skudd på «PÅ», mer presis på målet, magasinbytte («Magasin!») uten at nr. 2 må dekke.
//   Carl Gustaf: ett skudd per kommando (serie på 2–3 på «PÅ», med lading imellom). Etter hvert skudd
//                  roper han «Ladd!» og nr. 2 lader (4–6 s). ammo: valgt type lades neste gang – er
//                  våpenet ladd med en annen type, lader han om med en gang.
//   stans/fare  -> stanser ilden
//
// Ser skytteren virkelige mål (fiender), legger han seg på målet nærmest meldt retning og avstand
// med liten feil, så første salve kommer nær målet. Faller målet han skyter på, stanser han selv.
//
// AKTIV SKYTTER (aktiv = true): skytteren speider selv. Ser han et mål når han ikke har noe å skyte på, melder
// han det («Mål! Klokka 1, 300 meter, infanteri!») og skyter innskytingssalve som vanlig. Når nr. 2 melder
// «Mål bekjempet», leter han straks etter flere mål like ved det som ble bekjempet: ser han ett, melder han det
// («Ser en til – 15 meter til venstre!») og skyter like etter; ser han ingen, spør han («Ser du noen?»).
// Hvor lett han oppdager et mål, avhenger av avstand, bevegelse, munningsflammer og om målet ligger nede.
import { gauss, løsElevasjon, rekkevidde, AKTIVT, velgAmmo } from "./ballistikk.js";
import { AMMO } from "./granater.js";

const MIN_AVSTAND = 30, MAKS_AVSTAND = 2000;


const INNSKYTING_SKUDD = [4, 6];
const VIRKNING_SKUDD = [14, 22]; // «PÅ» gir ekstra lange byger

export class Skytter {
  constructor(buss, doktrine, { påSvar, våpen, fiender, påLading } = {}) {
    this.doktrine = doktrine;
    this.påSvar = påSvar ?? (() => {});
    this.påLading = påLading ?? (() => {}); // (opptatt: bool, grunn) – nr. 2 dekker med HK416
    this.opptatt = null; // null | "lader" | "pipe"
    if (våpen) {
      våpen.påTomt = () => this.tomt();
      våpen.påSnartTom = () => this.svar("snart_tom", rand(200, 500));
      våpen.påPipeVarsel = () => this.svar("pipebytte_trengs", rand(300, 700));
      våpen.påPipeKrav = () => this.byttPipe(true);
    }
    this.våpen = våpen;
    this.fiender = fiender;
    this.mål = null;        // soldaten skytteren skyter på (hvis han ser en)
    this.tilstand = "klar"; // klar | har_mål | virkning
    this.sikte = null;      // {avstand (m), vinkel (rad, + = høyre)}
    this.tidtakere = new Set();
    this.virkningssalver = 0;
    this.aktiv = false;
    this.nullstillGaffel();
    buss.på("*", (k, post) => this.motta(k, post));
    setInterval(() => this.speid(), 700);
  }

  /** Slå «Aktiv skytter» av/på. */
  settAktiv(på) { this.aktiv = !!på; }

  /**
   * Aktiv skytter: se etter mål når han ikke har noe å skyte på. Sannsynligheten for å oppdage et mål i løpet av
   * en speiderunde (0,7 s) øker med nærhet, bevegelse og munningsflammer, og synker når målet ligger nede.
   */
  speid() {
    if (!this.aktiv || this.opptatt || this.tilstand !== "klar" || this.tidtakere.size || !this.våpen) return;
    const nå = performance.now();
    let best = null, bestP = 0;
    for (const s of this.levendeMål()) {
      if (Math.abs(Math.atan2(s.x, s.z)) > 1.2) continue; // utenfor det han ser framover
      const p = this.oppdagSjanse(s, nå);
      if (Math.random() < p && p > bestP) { best = s; bestP = p; }
    }
    if (best) this.engasjer(best, "aktiv_mål");
  }

  oppdagSjanse(s, nå) {
    let f = Math.min(1.2, 180 / Math.max(30, s.avstand));
    if (s.kjøretøy) f *= s.beveger ? 4 : 2.5;
    else {
      if (s.beveger) f *= 2;
      if ((s.blinkTil ?? 0) > nå - 800) f *= 3;
      if (s.pose?.hode[1] < 0.6) f *= 0.35;
      if (s.holdtNede?.(nå)) f *= 0.3;
    }
    return 1 - Math.exp(-f * 0.7);
  }

  /** Legg på målet, meld det og skyt innskytingssalve. */
  engasjer(s, frase, flett = {}) {
    this.stoppIld();
    this.leggPå(s);
    this.nullstillGaffel();
    this.tilstand = "har_mål";
    const D = s.avstand, kl = klokke(Math.atan2(s.x, s.z));
    const hva = s.kjøretøy ? "kjøretøy" : s.type === "mg" ? "MG" : s.type === "skarpskytter" ? "skarpskytter" : "infanteri";
    this.svar(frase, rand(250, 600), { kl, avst: Math.round(D / 50) * 50, hva, ...flett });
    this.etter(rand(1500, 2300), () => this.salve());
  }

  /**
   * Aktiv skytter etter «Mål bekjempet»: let rundt referansepunktet {x, z} (det bekjempede målet). Er ett mål
   * mye nærmere oss enn de andre, tas det først (det er farligst). Er de omtrent like langt unna, tas det som ligger
   * nærmest sideveis fra det forrige – så skytteren flytter ilden langs linja i stedet for å hoppe fram og tilbake.
   */
  søkNær(ref) {
    if (!ref || this.opptatt) return;
    const D = Math.hypot(ref.x, ref.z), v = Math.atan2(ref.x, ref.z), nå = performance.now();
    const sett = [];
    for (const s of this.levendeMål()) {
      const side = (Math.atan2(s.x, s.z) - v) * D, dybde = s.avstand - D;
      if (Math.abs(side) > 80 || Math.abs(dybde) > Math.max(60, 0.35 * D)) continue;
      // Han ser rett dit, så sjansen er stor – men en som ligger med hodet nede kan han gå glipp av
      const p = s.kjøretøy ? 1 : s.holdtNede?.(nå) ? 0.4 : s.pose?.hode[1] < 0.6 ? 0.75 : 0.97;
      if (Math.random() > p) continue;
      sett.push({ s, side: Math.abs(side) });
    }
    let best = null;
    if (sett.length) {
      sett.sort((a, b) => a.s.avstand - b.s.avstand);
      const [nærmest, neste] = sett, margin = Math.max(25, 0.15 * nærmest.s.avstand);
      if (!neste || neste.s.avstand - nærmest.s.avstand > margin) best = nærmest.s; // klart nærmest oss
      else best = sett.filter((o) => o.s.avstand - nærmest.s.avstand <= margin).sort((a, b) => a.side - b.side)[0].s;
    }
    if (best) {
      const side = (Math.atan2(best.x, best.z) - v) * D, dybde = best.avstand - D, deler = [];
      if (Math.abs(side) >= 4) deler.push(`${Math.max(5, Math.round(Math.abs(side) / 5) * 5)} meter til ${side < 0 ? "venstre" : "høyre"}`);
      if (Math.abs(dybde) >= 10) deler.push(`${Math.round(Math.abs(dybde) / 10) * 10} meter ${dybde > 0 ? "lenger bort" : "nærmere"}`);
      this.engasjer(best, "aktiv_nytt", { side: deler.length ? deler.join(", ") : "like ved" });
    } else {
      this.mål = null;
      this.tilstand = "klar";
      this.svar("aktiv_ingen", rand(500, 900));
    }
  }

  motta(k, post) {
    if (!post.gyldig) return;
    this.avbrytVenting();
    this.venteganger = 0;
    if (k.type !== "ammo") this.fortsettSerie = false;
    if (this.opptatt && ILDKOMMANDOER.has(k.type)) {
      // Kan ikke skyte mens han lader – men tar imot målet så han er klar
      if (k.type === "målmelding") {
        const soldat = this.finnMål(klokkeTilRad(k.retning), k.avstand);
        if (soldat) this.leggPå(soldat);
      }
      this.svar(this.opptatt === "pipe" ? "opptatt_pipe" : "lader", rand(300, 500));
      return;
    }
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
        // Skarpskytteren bruker litt lenger tid på å sikte før skuddet
        this.etter(AKTIVT.skarpskytter ? rand(...this.doktrine.skarpskytter.sikte_s) * 1000 : rand(1600, 2400), () => this.salve());
        break;
      }
      case "bekjempet": {
        this.stoppIld();
        const ref = this.mål ? { x: this.mål.x, z: this.mål.z } : this.sikte ? { x: this.sikte.avstand * Math.sin(this.sikte.vinkel), z: this.sikte.avstand * Math.cos(this.sikte.vinkel) } : null;
        this.mål = null;
        this.tilstand = this.sikte ? "har_mål" : "klar";
        this.svar("bekjempet", rand(300, 500));
        if (this.aktiv) this.etter(rand(700, 1200), () => this.søkNær(ref));
        break;
      }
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
        this.korriger(k.retning, !!k.mye);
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
        const [b0, b1] = AKTIVT.enkeltskudd ? [2, 3] : AKTIVT.skarpskytter ? this.doktrine.skarpskytter.serie : this.doktrine.virkning.byger;
        this.fortsettSerie = false;
        this.virkningMaks = b0 + Math.floor(Math.random() * (b1 - b0 + 1));
        this.svar("på", rand(300, 500));
        this.etter(rand(500, 800), () => this.salve());
        break;
      }
      case "sveip": {
        if (AKTIVT.skarpskytter || AKTIVT.enkeltskudd) { this.svar("ikke_skarp", rand(300, 500)); break; }
        if (!this.sikte) { this.svar("målmelding_ikke_sett", rand(400, 700)); return; }
        this.stoppIld();
        this.tilstand = "har_mål";
        this.svar("sveip", rand(300, 500));
        this.etter(rand(600, 900), () => this.sveip());
        break;
      }
      case "så_i_lendet": {
        // Svinger våpenet i pekeretningen (mot pekt bakkepunkt, ellers 300 m) uten å skyte
        const d = k.avstand ?? 300;
        this.lendet = { vinkel: k.vinkel, avstand: d };
        this.våpen?.legg({ x: d * Math.sin(k.vinkel), z: d * Math.cos(k.vinkel) });
        this.svar("så_i_lendet", rand(300, 600));
        break;
      }
      case "grunnpunkt": {
        this.grunnpunkt = { navn: k.navn, x: k.x, z: k.z };
        this.våpen?.legg({ x: k.x, z: k.z });
        this.svar("grunnpunkt", rand(500, 900));
        break;
      }
      case "gp_mål": {
        this.stoppIld();
        const gp = k.x !== undefined ? { x: k.x, z: k.z } : this.grunnpunkt;
        if (!gp) { this.svar("grunnpunkt_ikke_sett", rand(400, 700)); break; }
        // Uten avstand (og klokke) er målet ved selve grunnpunktet: han leter rundt det
        const ved = !k.avstand;
        const mål = ved ? { x: gp.x, z: gp.z } : fraGrunnpunkt(gp, k.klokke, k.avstand);
        const D = Math.hypot(mål.x, mål.z);
        const gd = this.doktrine.grunnpunkt;
        const radius = ved ? Math.max(gd.ved_m, 0.05 * D) : Math.max(gd.søkeradius_m, gd.søkeradius_andel * k.avstand, 0.04 * D);
        let soldat = null, best = Infinity;
        for (const s of this.levendeMål()) {
          const dd = Math.hypot(s.x - mål.x, s.z - mål.z);
          if (dd < radius && dd < best) { soldat = s; best = dd; }
        }
        this.nullstillGaffel();
        this.tilstand = "har_mål";
        if (soldat) {
          this.leggPå(soldat);
          this.svar("målmelding", rand(700, 1100));
          this.etter(rand(1800, 2600), () => this.salve());
        } else {
          // Legger våpenet dit han ble vist, men ser ingenting å skyte på
          this.mål = null;
          this.sikte = { avstand: Math.max(MIN_AVSTAND, D), vinkel: Math.atan2(mål.x, mål.z) };
          this.våpen?.legg(mål);
          this.svar("målmelding_ikke_sett", rand(800, 1200));
        }
        break;
      }
      case "skyt":
      case "gjenta": {
        if (!this.sikte) { this.svar("hvor", rand(300, 600)); break; }
        this.stoppIld();
        this.tilstand = "har_mål";
        this.svar(k.type, rand(250, 450));
        this.etter(rand(600, 900), () => this.salve());
        break;
      }
      case "lad_om":
        if (this.opptatt) { this.svar(this.opptatt === "pipe" ? "opptatt_pipe" : "lader", rand(300, 500)); break; }
        this.ladOm(AKTIVT.magasin ? "magasin" : "lad_om");
        break;
      case "ammo":
        this.byttAmmo(k.ammo);
        break;
      case "pipebytte":
        if (!AKTIVT.pipe) { this.svar("ikke_pipe", rand(300, 500)); break; }
        if (this.opptatt) { this.svar(this.opptatt === "pipe" ? "opptatt_pipe" : "lader", rand(300, 500)); break; }
        this.byttPipe(false);
        break;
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
    const skarp = !!(AKTIVT.skarpskytter || AKTIVT.enkeltskudd), sk = this.doktrine.skarpskytter;
    const antall = skarp ? 1 : Math.round(rand(...(virkning ? VIRKNING_SKUDD : INNSKYTING_SKUDD)));
    // Skarpskytteren sikter midt på målet (lavere når det ligger); MG-en legger ilden på bakken.
    // Carl Gustaf: etter ammunisjonen (HEAT/HEDP mot målet, HE/røyk/lys på bakken ved målet).
    const midt = this.mål ? Math.min(1, Math.max(0.12, this.mål.treffhøyde * 0.55)) : 0.5;
    const sikteHøyde = AKTIVT.ammo ? (AKTIVT.ammo.sikteHøyde ? midt : 0) : skarp ? midt : 0;
    this.våpen.salve({ x: avstand * Math.sin(vinkel), z: avstand * Math.cos(vinkel) }, antall, { sikteHøyde });
    if (virkning && AKTIVT.enkeltskudd && this.virkningssalver + 1 < this.virkningMaks) {
      // Carl Gustaf: neste skudd i serien når nr. 2 har ladd (se ferdig())
      this.virkningssalver++;
      this.fortsettSerie = true;
    } else if (virkning && ++this.virkningssalver < this.virkningMaks) {
      this.etter(skarp ? rand(...sk.mellom_s) * 1000 : rand(1800, 2800), () => this.salve());
    } else if (virkning) {
      // Ferdig med bygene: vent på melding, og be om nedslag hvis den ikke kommer
      this.tilstand = "har_mål";
      this.ventPåNedslag(antall * 60000 / AKTIVT.kadens);
    } else {
      this.ventPåMelding(antall * 60000 / AKTIVT.kadens);
    }
  }

  /** Etter en innskytingssalve: kommer ingen melding, spør skytteren og skyter igjen. */
  ventPåMelding(bygeMs) {
    const v = this.doktrine.venting;
    this.avbrytVenting();
    if (!v || (this.venteganger ?? 0) >= v.maks_ganger) return;
    this.venteTimer = setTimeout(() => {
      this.venteganger = (this.venteganger ?? 0) + 1;
      this.svar("spør_korreksjon", 0);
      this.venteTimer = setTimeout(() => { this.venteTimer = null; this.salve(); }, rand(...v.skyt_igjen_etter_s) * 1000);
    }, bygeMs + rand(...v.spør_etter_s) * 1000);
  }

  /** Etter «PÅ»-bygene: «Meld nedslag!» hvis nr. 2 ikke sier noe (høyst et par ganger). */
  ventPåNedslag(bygeMs, gang = 0) {
    const v = this.doktrine.virkning;
    this.avbrytVenting();
    if (gang >= v.maks_spørsmål) return;
    const ventS = gang === 0 ? v.spør_etter_s : v.spør_igjen_etter_s;
    this.venteTimer = setTimeout(() => {
      this.svar("spør_nedslag", 0);
      this.ventPåNedslag(0, gang + 1);
    }, bygeMs + rand(...ventS) * 1000);
  }

  avbrytVenting() {
    clearTimeout(this.venteTimer);
    this.venteTimer = null;
  }

  /**
   * Sveip: 2–4 vanlige byger fram og tilbake over målområdet. Bredden følger antall fiender han ser
   * rundt siktepunktet (10–20 m), sentrert på dem.
   */
  sveip() {
    if (!this.sikte || !this.våpen) return;
    const sv = this.doktrine.sveip, { avstand: D, vinkel } = this.sikte;
    const sider = this.levendeMål()
      .map((s) => ({ side: (Math.atan2(s.x, s.z) - vinkel) * D, dybde: Math.abs(s.avstand - D) }))
      .filter((m) => Math.abs(m.side) <= sv.søk_side_m && m.dybde <= Math.max(30, 0.15 * D))
      .map((m) => m.side);
    const [bMin, bMaks] = sv.bredde_m;
    let midt = 0, bredde = bMin;
    if (sider.length) {
      const lo = Math.min(...sider), hi = Math.max(...sider);
      midt = (lo + hi) / 2;
      bredde = Math.max(bMin + sv.bredde_per_fiende_m * (sider.length - 1), hi - lo + 2 * sv.margin_m);
    }
    bredde = Math.min(bMaks, Math.max(bMin, bredde));
    const n = sv.byger[0] + Math.floor(Math.random() * (sv.byger[1] - sv.byger[0] + 1));
    let retning = Math.random() < 0.5 ? 1 : -1, t = 0;
    const skuddMs = 60000 / AKTIVT.kadens;
    for (let i = 0; i < n; i++) {
      const fra = (midt - retning * bredde / 2) / D, til = (midt + retning * bredde / 2) / D;
      const antall = Math.round(rand(...sv.skudd_per_byge));
      this.etter(t, () => this.våpen.salve({ x: D * Math.sin(vinkel), z: D * Math.cos(vinkel) }, antall, { sveip: [fra, til] }));
      t += antall * skuddMs + rand(...sv.pause_s) * 1000;
      retning = -retning;
    }
    this.sveiperTil = performance.now() + t;
  }

  /** Levende, synlige soldater og kjøretøy (tom liste hvis ingen fiender). */
  levendeMål() {
    return this.fiender?.alleMål?.() ?? (this.fiender?.soldater ?? []).filter((s) => s.levende && s.synlig);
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
    const mm = this.doktrine.målmelding, skarp = !!AKTIVT.skarpskytter;
    const d = soldat.avstand;
    this.mål = soldat;
    let fa = skarp ? mm.skarpskytter_avstandsfeil_andel ?? 0.01 : mm.avstandsfeil_andel ?? 0.03;
    let fs = skarp ? mm.skarpskytter_sidefeil_m ?? 0.3 : mm.sidefeil_m ?? 1.5;
    if (AKTIVT.presisjon) { fa = AKTIVT.presisjon.avstand; fs = AKTIVT.presisjon.side_m; }
    this.sikte = {
      avstand: Math.max(30, d * (1 + gauss() * fa)),
      vinkel: Math.atan2(soldat.x, soldat.z) + gauss() * fs / d,
    };
  }

  /** Kalles når en soldat faller. Var det målet (eller en nær siktepunktet), stanser skytteren. */
  soldatFalt(soldat) {
    if (!this.sikte || this.tilstand === "klar") return;
    if (performance.now() < (this.sveiperTil ?? 0)) return; // sveiper over flere mål – fortsetter
    const sx = this.sikte.avstand * Math.sin(this.sikte.vinkel), sz = this.sikte.avstand * Math.cos(this.sikte.vinkel);
    const nær = Math.hypot(soldat.x - sx, soldat.z - sz) < Math.max(12, this.sikte.avstand * 0.05);
    if (soldat !== this.mål && !nær) return;
    this.stoppIld();
    this.mål = soldat; // referanse for «neste mål»
    this.tilstand = "har_mål";
    this.svar("mål_nede", rand(400, 800));
    // Aktiv skytter: sier ikke nr. 2 noe, leter han videre selv etter en stund
    if (this.aktiv) this.etter(rand(6000, 9000), () => { if (this.mål === soldat) this.søkNær({ x: soldat.x, z: soldat.z }); });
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
  korriger(retning, mye = false) {
    const s = this.sikte, kd = this.doktrine.korreksjon;
    const akse = retning === "venstre" || retning === "høyre" ? "side" : "dybde";
    const fortegn = retning === "høyre" || retning === "kort" ? 1 : -1; // kort = skyt lenger unna
    const h = this.gaffel[akse];
    const nå = akse === "side" ? s.vinkel : s.avstand;
    const snudd = !mye && h.retning === -fortegn && h.forrige !== null && Math.random() < (kd.midtpunkt_sannsynlighet ?? 1);
    const steg = mye ? kd.mye.steg_meter : kd.steg_meter;
    let ny;
    if (akse === "side") {
      const meterTilRad = (m) => m / s.avstand;
      ny = snudd ? (nå + h.forrige) / 2 + meterTilRad(gauss() * 0.4)
        : nå + fortegn * meterTilRad(rand(steg.min, steg.maks));
      s.vinkel = ny;
    } else {
      const d = kd.dybde;
      const munningH = this.våpen?.munning?.()?.y ?? 0.5;
      const L = this.treffområde(munningH, s.avstand, d.spredning_rad);
      const maks = Math.max(d.min_m, d.maks_andel_av_avstand * s.avstand);
      ny = snudd ? (nå + h.forrige) / 2 + gauss() * Math.min(0.05 * L, 0.03 * s.avstand)
        : nå + fortegn * (mye ? kd.mye.dybde_faktor : 1) * Math.min(maks, Math.max(d.min_m, rand(...d.andel_av_treffområde) * L));
      s.avstand = Math.max(MIN_AVSTAND, Math.min(MAKS_AVSTAND, ny));
    }
    h.forrige = nå;
    h.retning = fortegn;
  }

  /** Båndet/kassen er tom: stans, lad om og meld klar. */
  /** Bakoverkompatibelt navn: lader eller bytter pipe. */
  get lader() { return !!this.opptatt; }

  /** Båndet/kassen er tom: stans, lad om og meld klar. */
  tomt() { this.ladOm(AKTIVT.ammovalg ? "ladd" : AKTIVT.magasin ? "magasin" : "tomt"); }

  /** Lad om (tomt, eller på kommando «Lad om!»). */
  ladOm(frase = "lad_om") {
    if (this.opptatt) return;
    this.stoppIld();
    this.opptatt = "lader";
    // Magasinbytte på HK417 går fort – nr. 2 trenger ikke dekke
    if (!AKTIVT.magasin) this.påLading(true, frase === "tomt" ? "tomt" : "lader");
    this.svar(frase, rand(200, 400));
    clearTimeout(this.ladeTimer);
    this.ladeTimer = setTimeout(() => {
      this.våpen?.ladOm();
      this.ferdig();
    }, rand(...(AKTIVT.omlading_s ?? [8, 12])) * 1000);
  }

  /** Pipebytte: nr. 2 meldte klar (selv = false), eller skytteren må selv fordi pipa er for varm. */
  byttPipe(selv = false) {
    if (this.opptatt) return;
    this.stoppIld();
    this.opptatt = "pipe";
    this.påLading(true, "pipe");
    this.svar(selv ? "pipebytte" : "bytter_pipe", rand(150, 400));
    clearTimeout(this.ladeTimer);
    this.ladeTimer = setTimeout(() => {
      this.våpen?.pipebytte();
      this.ferdig();
    }, rand(...(AKTIVT.pipe?.byttetid_s ?? [6, 9])) * 1000);
  }

  ferdig() {
    this.opptatt = null;
    this.tilstand = this.sikte ? "har_mål" : "klar";
    if (!AKTIVT.magasin) this.påLading(false);
    this.svar("klar", 0);
    // Carl Gustaf på «PÅ»: neste skudd i serien når våpenet er ladd
    if (this.fortsettSerie && this.sikte) {
      this.fortsettSerie = false;
      this.tilstand = "virkning";
      this.etter(rand(900, 1500), () => this.salve());
    }
  }

  /** Carl Gustaf: velg ammunisjon. Er våpenet ladd med en annen type, lades det om nå. */
  byttAmmo(id) {
    const ammo = AMMO[id];
    if (!ammo || !AKTIVT.ammovalg) return;
    const ladd = this.våpen?.igjen > 0 && !this.opptatt;
    const forrige = AKTIVT.ammo?.id;
    velgAmmo(ammo);
    if (ladd && forrige && forrige !== id) {
      this.stoppIld();
      this.opptatt = "lader";
      this.svar("ammo_bytte", rand(200, 400), { ammo: ammo.kort });
      clearTimeout(this.ladeTimer);
      this.ladeTimer = setTimeout(() => { this.våpen?.ladOm(); this.ferdig(); }, rand(...(AKTIVT.omlading_s ?? [4, 6])) * 1000);
    } else if (forrige !== id) this.svar("ammo_neste", rand(200, 400), { ammo: ammo.kort });
  }

  stoppIld() {
    this.avbrytVenting();
    for (const t of this.tidtakere) clearTimeout(t);
    this.tidtakere.clear();
    this.våpen?.stopp();
    if (this.tilstand === "virkning") this.tilstand = "har_mål";
  }

  svar(nøkkel, forsinkelse, flett = {}) {
    const liste = this.doktrine.svarfraser[nøkkel] ?? [];
    if (!liste.length) return;
    const tekst = liste[Math.floor(Math.random() * liste.length)].replace(/\{(\w+)\}/g, (_, k) => flett[k] ?? "");
    setTimeout(() => this.påSvar(tekst, this.tilstand), forsinkelse);
  }

  etter(ms, fn) {
    const t = setTimeout(() => { this.tidtakere.delete(t); fn(); }, ms);
    this.tidtakere.add(t);
  }
}

/** Bakkepunkt angitt fra grunnpunkt: klokka 12 = rett bort fra oss langs siktelinja, 3 = høyre. */
export function fraGrunnpunkt(gp, klokke, avstand) {
  const l = Math.hypot(gp.x, gp.z) || 1;
  const ux = gp.x / l, uz = gp.z / l;     // framover (bort fra oss)
  const rx = uz, rz = -ux;                // til høyre
  const θ = (klokke % 12) * Math.PI / 6;
  return { x: gp.x + avstand * (Math.sin(θ) * rx + Math.cos(θ) * ux), z: gp.z + avstand * (Math.sin(θ) * rz + Math.cos(θ) * uz) };
}

const ILDKOMMANDOER = new Set(["målmelding", "korreksjon", "på", "sveip", "skyt", "gjenta", "neste_mål", "gp_mål"]);

function klokke(rad) {
  const t = Math.round(rad * 180 / Math.PI / 30);
  return ((12 + t - 1) % 12 + 12) % 12 + 1;
}

function klokkeTilRad(klokke) {
  let t = klokke % 12;
  if (t > 6) t -= 12;
  return t * 30 * Math.PI / 180;
}
const rand = (a, b) => a + Math.random() * (b - a);
