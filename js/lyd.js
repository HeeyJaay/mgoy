// Lyd: syntetiserte MG-skudd (Web Audio), ingen lydfiler.
// Hvert skudd = skarpt smell (støy med svært kort hale) + trykkbølge (lavpasset støy)
// + dunk (synkende sinus), lett mettet. Terrengekko via konvolusjon med generert impulsrespons.
// Nettlesere krever at lyd startes av en brukerhandling – kall init() fra et trykk.

const NØKKEL = "mgoy.lyd";

export class Lyd {
  constructor() {
    this.ctx = null;
    this.på = localStorage.getItem(NØKKEL) !== "av";
    this.skuddBuffere = [];
  }

  init() {
    if (this.ctx) { if (this.ctx.state === "suspended") this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());

    const komp = ctx.createDynamicsCompressor();
    komp.threshold.value = -10; komp.ratio.value = 8; komp.attack.value = 0.001; komp.release.value = 0.15;
    this.master = ctx.createGain();
    this.master.gain.value = this.på ? 0.9 : 0;
    this.master.connect(komp).connect(ctx.destination);

    this.tørr = ctx.createGain(); this.tørr.gain.value = 1; this.tørr.connect(this.master);
    const ekko = ctx.createConvolver(); ekko.buffer = this.lagImpulsrespons();
    this.ekkoInn = ctx.createGain(); this.ekkoInn.gain.value = 0.45;
    this.ekkoInn.connect(ekko).connect(this.master);

    this.skuddBuffere = Array.from({ length: 5 }, () => this.lagSkudd());
  }

  settPå(på) {
    this.på = på;
    localStorage.setItem(NØKKEL, på ? "på" : "av");
    if (this.master) this.master.gain.setTargetAtTime(på ? 0.9 : 0, this.ctx.currentTime, 0.02);
  }

  /** Spill et skudd om `forsinkelse` sekunder. */
  skudd(forsinkelse = 0, hastighet = 1) {
    if (!this.ctx || !this.skuddBuffere.length) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.skuddBuffere[Math.floor(Math.random() * this.skuddBuffere.length)];
    src.playbackRate.value = hastighet * (0.95 + Math.random() * 0.1); // lettere kaliber = lysere smell
    src.connect(this.tørr);
    src.connect(this.ekkoInn);
    src.start(this.ctx.currentTime + Math.max(0, forsinkelse));
  }

  /** Fiendtlig geværskudd på `avstand` meter: svakere, mørkere og forsinket med lydens hastighet. */
  fjernskudd(avstand) {
    if (!this.ctx || !this.skuddBuffere.length) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.skuddBuffere[Math.floor(Math.random() * this.skuddBuffere.length)];
    src.playbackRate.value = 1.25 + Math.random() * 0.15; // lettere våpen enn MG-en
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 600 + 3000 * Math.exp(-avstand / 400);
    const styrke = ctx.createGain();
    styrke.gain.value = Math.min(0.5, 35 / Math.max(35, avstand));
    src.connect(lp).connect(styrke);
    styrke.connect(this.tørr);
    styrke.connect(this.ekkoInn);
    src.start(ctx.currentTime + avstand / 340);
  }

  lagSkudd() {
    const sr = this.ctx.sampleRate, n = Math.floor(sr * 0.45);
    const buf = this.ctx.createBuffer(2, n, sr);
    const kanaler = [buf.getChannelData(0), buf.getChannelData(1)];
    const f0 = 95 + Math.random() * 30;
    for (let k = 0; k < 2; k++) {
      const d = kanaler[k];
      let lp1 = 0, lp2 = 0, hpForrige = 0, fase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const støy = Math.random() * 2 - 1;
        // Smell: høypasset støy, ~4 ms hale
        const hp = støy - hpForrige; hpForrige = støy;
        const smell = hp * Math.exp(-t / 0.004) * 0.9;
        // Trykkbølge: lavpasset støy, ~35 ms hale, 1 ms innsving
        lp1 += 0.12 * (støy - lp1);
        const kropp = lp1 * 3.2 * Math.exp(-t / 0.035) * Math.min(1, t / 0.001);
        // Dunk: synkende sinus
        const f = 40 + f0 * Math.exp(-t / 0.03);
        fase += 2 * Math.PI * f / sr;
        const dunk = Math.sin(fase) * Math.exp(-t / 0.07) * 0.9;
        // Mekanisk hale / rasling
        lp2 += 0.35 * (støy - lp2);
        const hale = lp2 * Math.exp(-t / 0.12) * 0.12;
        const x = smell + kropp + dunk + hale;
        d[i] = Math.tanh(2.2 * x) / Math.tanh(2.2);
      }
    }
    return buf;
  }

  // Terreng: noen tydelige tidlige refleksjoner (skogkant, åser) + diffus hale.
  lagImpulsrespons() {
    const sr = this.ctx.sampleRate, n = Math.floor(sr * 2.4);
    const buf = this.ctx.createBuffer(2, n, sr);
    const refleksjoner = [0.18, 0.31, 0.55, 0.9];
    for (let k = 0; k < 2; k++) {
      const d = buf.getChannelData(k);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const a = 0.25 + 0.75 * Math.min(1, t / 0.08); // demp de aller første ms
        lp += (0.08 + 0.3 * Math.exp(-t / 0.4)) * ((Math.random() * 2 - 1) - lp); // mørkere med tiden
        d[i] = lp * Math.exp(-t / 0.55) * a * 0.6;
      }
      for (const r of refleksjoner) {
        const start = Math.floor((r + (k ? 0.012 : 0)) * sr), len = Math.floor(0.05 * sr);
        for (let i = 0; i < len && start + i < n; i++) {
          d[start + i] += (Math.random() * 2 - 1) * Math.exp(-i / (0.012 * sr)) * 0.5 * Math.exp(-r / 0.6);
        }
      }
    }
    return buf;
  }
}
