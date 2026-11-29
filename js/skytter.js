// Simulert skytter. V1-stub: lytter på kommandobussen og svarer med fraser fra doktrine.json.
// Realistisk oppførsel (reaksjonstid, misforståelser, sikting) kommer når spesifikasjonen er klar.

export class Skytter {
  constructor(buss, doktrine, { påSvar } = {}) {
    this.doktrine = doktrine;
    this.påSvar = påSvar ?? (() => {});
    this.tilstand = "klar"; // klar | har_mål | skyter
    this.mål = null;
    buss.på("*", (k, post) => this.motta(k, post));
  }

  motta(k, post) {
    if (!post.gyldig) return;
    const fraser = this.doktrine.svarfraser;
    let nøkkel = k.type;
    switch (k.type) {
      case "målmelding": this.mål = k; this.tilstand = "har_mål"; break;
      case "på": if (this.tilstand === "har_mål") this.tilstand = "skyter"; break;
      case "stans": this.tilstand = this.mål ? "har_mål" : "klar"; break;
      case "korreksjon":
        if (!this.mål) nøkkel = "målmelding_ikke_sett";
        break;
    }
    const liste = fraser[nøkkel] ?? [];
    if (liste.length) {
      const tekst = liste[Math.floor(Math.random() * liste.length)];
      setTimeout(() => this.påSvar(tekst, this.tilstand), 400 + Math.random() * 500);
    }
  }
}
