// Terreng: bakgrunnsbilde + perspektivmodell (bildekoordinater <-> bakkekoordinater).
//
// Modell: flatt terreng, nivellert pinhole-kamera i høyde h.
//   Et bakkepunkt på avstand D og sideavvik X (m, + = høyre) havner i bildet på
//     y = yH + k / D            der k = f·h (piksler·meter)
//     x = xC + f · X / D
//   yH = horisontlinjen, xC = bildets midte (klokka 12), f = brennvidde i piksler.
// Kalibrering: horisont + ett punkt med kjent avstand gir k. f utledes fra antatt
// horisontalt synsfelt (FOV), og kamerahøyden h = k/f vises som kontroll.
// Alle koordinater her er i BILDEPIKSLER (uavhengig av skjermstørrelse).

const LAGRINGSNØKKEL = "mgoy.kalibrering";

export class Perspektiv {
  constructor(bredde, høyde) {
    this.bredde = bredde;
    this.høyde = høyde;
    this.horisontY = høyde * 0.42;
    this.ref = null;          // {x, y, avstand}
    this.fovGrader = 66;      // typisk mobil/nettbrett-kamera, justerbar
  }

  get xC() { return this.bredde / 2; }
  get f() { return (this.bredde / 2) / Math.tan((this.fovGrader * Math.PI / 180) / 2); }
  get k() { return this.ref ? (this.ref.y - this.horisontY) * this.ref.avstand : null; }
  get kalibrert() { return !!this.ref && this.ref.y > this.horisontY + 1; }
  /** Beregnet kamerahøyde i meter – brukes som fornuftssjekk. */
  get kamerahøyde() { return this.kalibrert ? this.k / this.f : null; }

  /** Bildepunkt -> {avstand, sideavvik} i meter, eller null over/på horisonten. */
  tilBakke(x, y) {
    if (!this.kalibrert) return null;
    const dy = y - this.horisontY;
    if (dy <= 0.5) return null;
    const avstand = this.k / dy;
    return { avstand, sideavvik: (x - this.xC) * avstand / this.f };
  }

  /** {avstand, sideavvik} -> bildepunkt {x, y}. */
  tilBilde(avstand, sideavvik = 0) {
    if (!this.kalibrert || avstand <= 0) return null;
    return {
      x: this.xC + this.f * sideavvik / avstand,
      y: this.horisontY + this.k / avstand,
    };
  }

  /**
   * Vilkårlig 3D-punkt -> bildepunkt. Koordinater i meter med origo på bakken rett under kameraet:
   * x = sideavvik (+ høyre), y = høyde over bakken, z = avstand framover.
   */
  punkt(x, y, z) {
    if (!this.kalibrert || z <= 0.02) return null;
    return {
      x: this.xC + this.f * x / z,
      y: this.horisontY + this.f * (this.kamerahøyde - y) / z,
    };
  }

  /** Piksler per meter for et objekt på gitt avstand. */
  skala(avstand) { return this.f / avstand; }

  /** Retningsvinkel (grader, + = høyre) for en bildekolonne. Konstant retning = loddrett linje. */
  vinkelForX(x) { return Math.atan((x - this.xC) / this.f) * 180 / Math.PI; }
  xForVinkel(grader) { return this.xC + this.f * Math.tan(grader * Math.PI / 180); }

  /** Klokkeretning (1–12) nærmest gitt vinkel. Klokka 12 = midt i bildet, 1 time = 30°. */
  static klokke(grader) {
    const t = Math.round(grader / 30);
    return ((12 + t - 1) % 12 + 12) % 12 + 1;
  }
  static vinkelForKlokke(klokke) {
    let t = klokke % 12; // 12 -> 0
    if (t > 6) t -= 12;
    return t * 30;
  }

  // --- lagring (relativt til bildestørrelse, så den tåler ny oppløsning) ---
  tilJSON() {
    return {
      horisont: this.horisontY / this.høyde,
      ref: this.ref && { x: this.ref.x / this.bredde, y: this.ref.y / this.høyde, avstand: this.ref.avstand },
      fov: this.fovGrader,
    };
  }
  fraJSON(d) {
    if (!d) return;
    this.horisontY = d.horisont * this.høyde;
    this.ref = d.ref ? { x: d.ref.x * this.bredde, y: d.ref.y * this.høyde, avstand: d.ref.avstand } : null;
    if (d.fov) this.fovGrader = d.fov;
  }
  lagre(bildeId) {
    try { localStorage.setItem(`${LAGRINGSNØKKEL}.${bildeId}`, JSON.stringify(this.tilJSON())); } catch {}
  }
  hent(bildeId) {
    try {
      const d = JSON.parse(localStorage.getItem(`${LAGRINGSNØKKEL}.${bildeId}`));
      if (d) { this.fraJSON(d); return true; }
    } catch {}
    return false;
  }
}

/** Holder aktivt bakgrunnsbilde og tilhørende perspektivmodell. */
export class Terreng {
  constructor() {
    this.bilde = null;       // HTMLCanvasElement | ImageBitmap | HTMLImageElement
    this.bildeId = null;
    this.perspektiv = null;
  }

  sett(bilde, bildeId, standardKalibrering = null, standardGrunnpunkter = null) {
    this.bilde = bilde;
    this.piksler = null;
    this.standardGrunnpunkter = standardGrunnpunkter;
    this.bildeId = bildeId;
    this.perspektiv = new Perspektiv(bilde.width, bilde.height);
    if (!this.perspektiv.hent(bildeId) && standardKalibrering) {
      this.perspektiv.fraJSON(standardKalibrering);
    }
  }

  /** Gjennomsnittsfarge {r, g, b} i en liten rute rundt bildepunktet (x, y), eller null utenfor bildet. */
  farge(x, y, r = 2) {
    if (!this.bilde) return null;
    if (!this.piksler) {
      const c = document.createElement("canvas");
      c.width = this.bilde.width; c.height = this.bilde.height;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(this.bilde, 0, 0);
      this.piksler = g.getImageData(0, 0, c.width, c.height);
    }
    const { width: B, height: H, data } = this.piksler;
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= B || y >= H) return null;
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j++) {
      for (let i = Math.max(0, x - r); i <= Math.min(B - 1, x + r); i++) {
        const o = (j * B + i) * 4;
        sr += data[o]; sg += data[o + 1]; sb += data[o + 2]; n++;
      }
    }
    return { r: sr / n, g: sg / n, b: sb / n };
  }

  /** Fargen på bakken i bakkepunktet (x = sideavvik, z = avstand i meter). */
  bakkefarge(x, z) {
    const q = this.perspektiv?.tilBilde(z, x);
    return q ? this.farge(q.x, q.y) : null;
  }

  /** Last bilde fra fil (opplasting eller kamera). Skalerer ned store bilder. */
  async lastFil(fil) {
    const bitmap = await createImageBitmap(fil, { imageOrientation: "from-image" });
    const maks = 2048;
    const s = Math.min(1, maks / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bitmap.width * s);
    c.height = Math.round(bitmap.height * s);
    c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
    bitmap.close?.();
    this.sett(c, `fil:${fil.name}:${fil.size}`);
  }

  lastDemo() {
    const { bilde, kalibrering, grunnpunkter } = lagDemobilde();
    this.sett(bilde, "demo-v3", kalibrering, grunnpunkter);
  }
}

// ---------------------------------------------------------------------------
// Innebygd demobilde, tegnet prosedyrisk med samme perspektivmodell
// (så standardkalibreringen stemmer eksakt). Ingen eksterne filer.
// ---------------------------------------------------------------------------
function lagDemobilde() {
  const B = 1600, H = 1000;
  const c = document.createElement("canvas");
  c.width = B; c.height = H;
  const g = c.getContext("2d");

  const p = new Perspektiv(B, H);
  p.horisontY = H * 0.35;
  p.fovGrader = 66;
  // Demoen er tatt fra en stilling på en høyde (10 m over sletta),
  // så dybden blir lesbar. k = f·h. Referansepunkt på 300 m.
  const k = p.f * 10;
  p.ref = { x: B / 2, y: p.horisontY + k / 300, avstand: 300 };

  let frø = 7;
  const tilf = () => ((frø = (frø * 16807) % 2147483647) / 2147483647);

  // Himmel
  const himmel = g.createLinearGradient(0, 0, 0, p.horisontY);
  himmel.addColorStop(0, "#8fb3d1");
  himmel.addColorStop(1, "#dfe6e8");
  g.fillStyle = himmel;
  g.fillRect(0, 0, B, p.horisontY + 2);

  // Fjerne åser (bak horisonten)
  g.fillStyle = "#7c8f8c";
  g.beginPath(); g.moveTo(0, p.horisontY);
  for (let x = 0; x <= B; x += 40) g.lineTo(x, p.horisontY - 25 - 30 * Math.sin(x / 260) - 12 * Math.sin(x / 70));
  g.lineTo(B, p.horisontY); g.fill();

  // Bakke: bånd etter avstand (gjør dybden lesbar)
  const bånd = [[2000, "#7d8a55"], [1000, "#73844c"], [600, "#6a7d44"], [350, "#62773d"], [200, "#5b7037"], [100, "#556a32"], [40, "#4f632d"]];
  g.fillStyle = "#83905b";
  g.fillRect(0, p.horisontY, B, H - p.horisontY);
  for (const [d, farge] of bånd) {
    const y = p.tilBilde(d).y;
    g.fillStyle = farge;
    g.fillRect(0, y, B, H - y);
  }

  // Grusvei som går skrått innover (sideavvik endres med avstand)
  g.fillStyle = "#a59a7c";
  g.beginPath();
  const vei = [];
  for (let d = 15; d <= 1500; d *= 1.08) vei.push([d, -40 + d * 0.12]);
  vei.forEach(([d, s], i) => { const q = p.tilBilde(d, s - 3); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); });
  vei.slice().reverse().forEach(([d, s]) => { const q = p.tilBilde(d, s + 3); g.lineTo(q.x, q.y); });
  g.fill();

  // Skogkant på ca. 550–650 m
  const tre = (d, s, høydeM, farge) => {
    const q = p.tilBilde(d, s), m = p.skala(d);
    const h = høydeM * m, b = høydeM * 0.45 * m;
    g.fillStyle = farge;
    g.beginPath(); g.moveTo(q.x, q.y - h); g.lineTo(q.x - b / 2, q.y); g.lineTo(q.x + b / 2, q.y); g.fill();
  };
  const trær = [];
  for (let s = -600; s <= 600; s += 6) trær.push([560 + tilf() * 90, s + tilf() * 5, 12 + tilf() * 8]);
  for (let i = 0; i < 25; i++) trær.push([150 + tilf() * 350, -260 + tilf() * 180, 8 + tilf() * 8]); // lund venstre
  for (let i = 0; i < 12; i++) trær.push([220 + tilf() * 120, 90 + tilf() * 80, 8 + tilf() * 6]);  // lund høyre
  trær.sort((a, b) => b[0] - a[0]).forEach(([d, s, h]) => tre(d, s, h, tilf() < 0.5 ? "#2f4a2a" : "#36532f"));

  // Låve ved ca. 400 m, klokka 1
  {
    const d = 420, s = 110, q = p.tilBilde(d, s), m = p.skala(d);
    g.fillStyle = "#8c3b2e"; g.fillRect(q.x - 10 * m, q.y - 7 * m, 20 * m, 7 * m);
    g.fillStyle = "#5a2a22"; g.beginPath();
    g.moveTo(q.x - 11 * m, q.y - 7 * m); g.lineTo(q.x, q.y - 11 * m); g.lineTo(q.x + 11 * m, q.y - 7 * m); g.fill();
  }

  // Steiner / busker i forgrunnen
  for (let i = 0; i < 60; i++) {
    const d = 20 + tilf() * 250, s = (tilf() - 0.5) * d * 1.4, q = p.tilBilde(d, s), m = p.skala(d);
    g.fillStyle = tilf() < 0.5 ? "#4a5a2c" : "#6e6d62";
    g.beginPath(); g.ellipse(q.x, q.y, 0.8 * m, 0.4 * m, 0, 0, Math.PI * 2); g.fill();
  }

  // Grunnpunkter i demoen (bakkepunkt ved foten av gjenstanden)
  const gp = (navn, d, s) => { const q = p.tilBilde(d, s); return { navn, u: q.x / B, v: q.y / H }; };
  const grunnpunkter = [
    gp("Låven", 420, 110),
    gp("Lunden til venstre", 330, -170),
    gp("Lunden til høyre", 280, 130),
    gp("Skogkanten", 560, 0),
    gp("Veien", 250, -10),
  ];

  return { bilde: c, kalibrering: p.tilJSON(), grunnpunkter };
}
