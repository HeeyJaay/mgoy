// Kommandobuss: ALL brukerinput går gjennom hit som kommandoobjekter.
// Knappene (v1) og en senere talemodul skal lage nøyaktig de samme objektene,
// f.eks. {type:"målmelding", hva:"infanteri", retning:11, avstand:200}.

export class Kommandobuss {
  constructor(doktrine) {
    this.doktrine = doktrine;
    this.lyttere = new Map(); // type -> Set<fn>, "*" = alle
    this.logg = [];
    this.start = performance.now();
  }

  /** Abonner på en kommandotype ("*" for alle). Returnerer avmeldingsfunksjon. */
  på(type, fn) {
    if (!this.lyttere.has(type)) this.lyttere.set(type, new Set());
    this.lyttere.get(type).add(fn);
    return () => this.lyttere.get(type).delete(fn);
  }

  /**
   * Send en kommando. kilde: "knapp" | "tale" | "system".
   * Returnerer loggposten, eller null hvis kommandoen var ugyldig.
   */
  send(kommando, kilde = "knapp") {
    const feil = this.valider(kommando);
    const post = {
      t: Date.now(),
      tRel: Math.round(performance.now() - this.start), // ms siden øktstart
      kilde,
      kommando: { ...kommando },
      gyldig: !feil,
      feil: feil || undefined,
    };
    this.logg.push(post);
    for (const type of [kommando.type, "*"]) {
      for (const fn of this.lyttere.get(type) ?? []) {
        try { fn(post.kommando, post); } catch (e) { console.error(e); }
      }
    }
    return feil ? null : post;
  }

  valider(k) {
    if (!k || typeof k.type !== "string") return "mangler type";
    const def = this.doktrine.kommandotyper[k.type];
    if (!def) return `ukjent type «${k.type}»`;
    // Valgfrie felt (f.eks. klokke når målet er «ved» grunnpunktet) kan mangle
    const mangler = def.felt.filter((f) => !def.valgfri?.includes(f) && (k[f] === undefined || k[f] === null));
    return mangler.length ? `mangler felt: ${mangler.join(", ")}` : null;
  }

  nullstillLogg() {
    this.logg = [];
    this.start = performance.now();
  }
}

/** Lager lesbar norsk tekst av et kommandoobjekt (brukes i logg/AAR). */
export function kommandoTilTekst(k, doktrine) {
  const finn = (liste, id) => liste.find((x) => x.id === id)?.tekst ?? id;
  switch (k.type) {
    case "målmelding": {
      const deler = {
        retning: `klokka ${k.retning}`,
        avstand: `${k.avstand} m`,
        hva: finn(doktrine.målmelding.måltyper, k.hva).toLowerCase(),
      };
      const s = doktrine.målmelding.rekkefølge.map((f) => deler[f]).join(", ");
      return s.charAt(0).toUpperCase() + s.slice(1);
    }
    case "korreksjon": {
      const r = finn(doktrine.korreksjon.retninger, k.retning);
      return (k.mye ? `Mye ${r.toLowerCase()}` : r) + "!";
    }
    case "sveip": return "Sveip!";
    case "skyt": return "Begynn å skyt!";
    case "gjenta": return "Gjenta byge!";
    case "lad_om": return "Lad om!";
    case "ammo": return `Ammunisjon: ${k.ammo}!`;
    case "pipebytte": return "Klar for pipebytte!";
    case "så_i_lendet": return `Så i lendet! (peker ${Math.round(k.vinkel * 180 / Math.PI)}°${k.avstand ? `, ca. ${Math.round(k.avstand / 10) * 10} m` : ""})`;
    case "grunnpunkt": return `${k.navn}!`;
    case "gp_mål": return `${k.grunnpunkt}, ${k.avstand ? `klokka ${k.klokke}, ${k.avstand} m` : "ved grunnpunktet"}, ${finn(doktrine.målmelding.måltyper, k.hva).toLowerCase()}`;
    case "på": return "På!";
    case "fare": return finn(doktrine.fareord, k.ord).toUpperCase() + "!";
    case "stans": return "Stans!";
    case "bekjempet": return "Mål bekjempet!";
    case "neste_mål": return `Neste mål, ${finn(doktrine.korreksjon.retninger, k.retning).toLowerCase()}!`;
    default: return JSON.stringify(k);
  }
}
