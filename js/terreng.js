import { lesBildeinfo } from "./bildeinfo.js";

// Terreng: bakgrunnsbilde + perspektivmodell (bildekoordinater <-> bakkekoordinater).
//
// Tre bildetyper (Perspektiv.type):
//  "pinhole"  – vanlig bilde, nivellert hullkamera:
//                 y = yH + k / D            der k = f·h (piksler·meter), D = avstand framover (z)
//                 x = xC + f · X / D        X = sideavvik (m, + = høyre)
//  "sylinder" – mobilpanorama: bildekolonnen er proporsjonal med retningen, raden som i hullkameraet,
//               men med avstanden r langs bakken i stedet for z:
//                 x = xC + f·θ,  y = yH + f·h / r       (f = bildebredde / panoramaets bredde i radianer)
//  "equirekt" – 360°-panorama (2:1): x = xC + f·θ,  y = yH + f·atan(h / r)   (f = bredde / 2π)
// For alle typer er linjer med lik avstand vannrette og klokkeretninger loddrette.
// Kalibrering: horisont + ett punkt med kjent avstand gir kamerahøyden h. For hullkameraet utledes f
// fra antatt horisontalt synsfelt (FOV); for sylinderpanorama fra hvor mange grader panoramaet dekker.
// Alle koordinater her er i BILDEPIKSLER (uavhengig av skjermstørrelse). I et 360°-panorama går
// x-aksen rundt: x og x ± bredde er samme retning.

const LAGRINGSNØKKEL = "mgoy.kalibrering";
const RAD = Math.PI / 180;

export class Perspektiv {
  constructor(bredde, høyde, type = "pinhole") {
    this.bredde = bredde;
    this.høyde = høyde;
    this.type = type;
    this.horisontY = type === "equirekt" ? høyde / 2 : høyde * 0.42;
    this.ref = null;          // {x, y, avstand}
    // Hullkamera: horisontalt synsfelt. Sylinder: grader panoramaet dekker. Equirekt: alltid 360.
    this.fovGrader = type === "pinhole" ? 66 : type === "sylinder" ? 180 : 360;
    this.senterU = 0.5;       // klokka 12 som andel av bildebredden (panorama)
    // Helning (grader): kameraet holdt litt skrått, + = horisonten i bildet stiger mot høyre. Modellen regner i
    // «rettede» bildekoordinater (som om kameraet var vannrett); tilRett/fraRett går mellom dem og bildet.
    this.helning = 0;
    this.kamH = null;         // kjent kamerahøyde over bakken (m); null = utledes fra referansepunktet
    this.kamHAuto = true;     // true: kamH er ikke valgt av brukeren, men regnes ut fra grunnpunktene
    this.dem = null;          // Terrengmodell (terrengdata.js): høyde over kamerastedets bakke, hindringer
    // Dekning tegnet i bildet (hus, vegg, busker): [{id, navn, materiale, poly: [[x, y], …] i bildepiksler,
    // dybde(x, y) -> avstand (m; hullkamera: framover, panorama: langs bakken) til flaten i bildepunktet; malte
    // dekninger har i tillegg inne(x, y) i stedet for poly]
    this.dekninger = [];
  }

  /** Den nærmeste dekningen som dekker bildepunktet (x, y), eller null. */
  dekningVed(x, y) {
    let best = null, bestD = Infinity;
    for (const d of this.dekninger) {
      if ((d.innsyn ?? 0) >= 0.5) continue; // man ser gjennom (høyt gress, gjerde): siktelinjen går videre
      if (!(d.inne ? d.inne(x, y) : punktIPoly(x, y, d.poly))) continue;
      const D = d.dybde(x, y);
      if (D < bestD) { best = d; bestD = D; }
    }
    return best;
  }

  get harHelning() { return Math.abs(this.helning) > 1e-4; }
  /**
   * Bildepunkt -> rettet punkt [u, v] (som om kameraet var holdt vannrett). Hullkamera: dreiing om (xC, horisontY).
   * Panorama: loddrett forskyvning som følger sinus til retningen (et skrått panorama gir en bølgete horisont).
   */
  tilRett(x, y) {
    if (!this.harHelning) return [x, y];
    const ρ = this.helning * RAD;
    if (this.panorama) return [x, y + this.f * Math.tan(ρ) * Math.sin((x - this.xC) / this.f)];
    const dx = x - this.xC, dy = y - this.horisontY, c = Math.cos(ρ), s = Math.sin(ρ);
    return [this.xC + dx * c - dy * s, this.horisontY + dx * s + dy * c];
  }
  /** Rettet punkt [u, v] -> bildepunkt [x, y]. */
  fraRett(u, v) {
    if (!this.harHelning) return [u, v];
    const ρ = this.helning * RAD;
    if (this.panorama) return [u, v - this.f * Math.tan(ρ) * Math.sin((u - this.xC) / this.f)];
    const du = u - this.xC, dv = v - this.horisontY, c = Math.cos(ρ), s = Math.sin(ρ);
    return [this.xC + du * c + dv * s, this.horisontY - du * s + dv * c];
  }
  /** Bilderaden der den (rettede) raden v krysser bildekolonnen x – for å tegne vannrette linjer i bildet. */
  linje(v, x0, x1, n = 24) {
    const ut = [];
    for (let i = 0; i <= n; i++) { const u = x0 + (x1 - x0) * i / n; ut.push(this.fraRett(u, v)); }
    return ut;
  }
  /** Horisontraden (rettet) som gjør at horisonten går gjennom bildepunktet (x, y). */
  horisontGjennom(x, y) {
    if (!this.harHelning) return y;
    const ρ = this.helning * RAD;
    return this.panorama ? y + this.f * Math.tan(ρ) * Math.sin((x - this.xC) / this.f) : y + (x - this.xC) * Math.tan(ρ);
  }
  /** Ligger bildepunktet under horisonten (med margin i piksler)? */
  underHorisont(x, y, margin = 0) { return this.tilRett(x, y)[1] > this.horisontY + margin; }
  /** Retning og høydevinkel (rad) for et bildepunkt, med helningen tatt med. */
  vinkler(x, y) { const [u, v] = this.tilRett(x, y); return { θ: this.asimut(u), e: this.elevasjon(v) }; }

  /** Punktet på synsstrålen gjennom det rettede punktet (x, y) som ligger i dybden D (m), som et tilBakke-svar. */
  punktPåDybde(x, y, D, d = null) {
    const h = this.kamerahøyde;
    if (!this.panorama) {
      const side = (x - this.xC) / this.f * D;
      return { avstand: D, sideavvik: side, r: Math.hypot(D, side), y: h - (y - this.horisontY) / this.f * D, på: "dekning", dekning: d, utenfor: false };
    }
    const θ = this.asimut(x), e = this.elevasjon(y);
    return { avstand: D * Math.cos(θ), sideavvik: D * Math.sin(θ), r: D, y: h + Math.tan(e) * D, på: "dekning", dekning: d, utenfor: false };
  }

  get panorama() { return this.type !== "pinhole"; }
  /** Går rundt (360°) – x-aksen er periodisk. */
  get omløp() { return this.panorama && this.fovGrader >= 359.5; }
  get xC() { return this.panorama ? this.senterU * this.bredde : this.bredde / 2; }
  get f() {
    return this.panorama ? this.bredde / (this.fovGrader * RAD)
      : (this.bredde / 2) / Math.tan((this.fovGrader * RAD) / 2);
  }
  /** Bredden (bildepiksler) av et vanlig 66°-bilde rundt klokka 12 – brukes for å plassere våpenet. */
  get rammeBredde() { return this.panorama ? 2 * this.f * Math.tan(33 * RAD) : this.bredde; }
  /** k = f·h for pinhole/sylinder (y - yH = k / avstand). */
  get k() { return this.kalibrert ? this.f * this.kamerahøyde : null; }
  get kalibrert() { return this.kamH != null || (!!this.ref && this.ref.y > this.horisontY + 1); }
  /** Kamerahøyde i meter: oppgitt (kamH), ellers regnet ut fra referansepunktet og horisonten. */
  get kamerahøyde() {
    if (this.kamH != null) return this.kamH;
    if (!this.kalibrert) return null;
    const dy = this.ref.y - this.horisontY;
    return this.type === "equirekt" ? this.ref.avstand * Math.tan(dy / this.f) : dy * this.ref.avstand / this.f;
  }

  // asimut, elevasjon, yForAvstand, avstandForY og xForVinkel regner i rettede koordinater (se tilRett).
  /** Retning (rad, + = høyre) for en (rettet) bildekolonne; i 360° pakket inn i (-π, π]. */
  asimut(x) {
    if (!this.panorama) return Math.atan((x - this.xC) / this.f);
    let θ = (x - this.xC) / this.f;
    if (this.omløp) θ = θ - 2 * Math.PI * Math.round(θ / (2 * Math.PI));
    return θ;
  }
  /** Høydevinkel (rad, + = opp) for en bilderad. */
  elevasjon(y) {
    const d = (this.horisontY - y) / this.f;
    return this.type === "equirekt" ? d : Math.atan(d);
  }
  /** Retningsvektor [x, y, z] fra kameraet gjennom bildepunktet. */
  stråle(x, y) { const [u, v] = this.tilRett(x, y); return this.stråleRett(u, v); }
  stråleRett(x, y) {
    if (!this.panorama) return [(x - this.xC) / this.f, -(y - this.horisontY) / this.f, 1];
    const θ = this.asimut(x), e = this.elevasjon(y);
    return [Math.sin(θ) * Math.cos(e), Math.sin(e), Math.cos(θ) * Math.cos(e)];
  }
  /** Bilderaden der bakken ligger på avstand d (pinhole: z, panorama: langs bakken). */
  yForAvstand(d) {
    const h = this.kamerahøyde;
    if (h == null || d <= 0) return null;
    return this.type === "equirekt" ? this.horisontY + this.f * Math.atan(h / d) : this.horisontY + this.f * h / d;
  }
  avstandForY(y) {
    const h = this.kamerahøyde, dy = y - this.horisontY;
    if (h == null || dy <= 0.5) return null;
    if (this.type === "equirekt") { const e = dy / this.f; return e >= Math.PI / 2 ? 0.01 : h / Math.tan(e); }
    return this.f * h / dy;
  }

  /**
   * Bildepunkt -> {avstand (z, framover), sideavvik (x), r (langs bakken)} i meter, eller null over
   * horisonten. I panorama gis bare punkter foran (|retning| < 87°) – spillet foregår i sektoren foran.
   */
  tilBakke(x, y, { bak = false, utenDekning = false } = {}) {
    if (!this.kalibrert) return null;
    const [u, v] = this.tilRett(x, y);
    let r = this.dem ? this.tilBakkeTerreng(u, v, bak) : this.tilBakkeFlat(u, v, bak);
    // Dekning (hus, vegg, busker tegnet i bildet) som ligger nærmere enn bakken bak: siktelinjen stopper der
    if (!utenDekning && this.dekninger.length) {
      const d = this.dekningVed(x, y);
      if (d) {
        const D = d.dybde(x, y), rr = r ? (this.panorama ? r.r : r.avstand) : Infinity;
        if (D > 0.5 && D < rr) r = this.punktPåDybde(u, v, D, d);
      }
    }
    return r;
  }

  tilBakkeFlat(x, y, bak) {
    const r0 = this.avstandForY(y);
    if (r0 == null) return null;
    if (!this.panorama) return { avstand: r0, sideavvik: (x - this.xC) * r0 / this.f, r: Math.hypot(r0, (x - this.xC) * r0 / this.f) };
    const θ = this.asimut(x);
    if (!bak && Math.cos(θ) < 0.05) return null;
    return { avstand: r0 * Math.cos(θ), sideavvik: r0 * Math.sin(θ), r: r0 };
  }

  /**
   * Som tilBakke, men mot terrengmodellen: følg synsstrålen til den treffer bakken eller et hus/skog (høyden fra
   * this.dem, med jordkrumning). Treffer den en vegg eller skogkant, stopper den der – det er dit kulene går.
   * Svaret har da på: "bygg"|"skog" og y = høyden av treffpunktet. Utenfor modellen fortsetter terrenget med
   * høyden langs kanten, så en stråle som går nedover alltid treffer – da merkes svaret med utenfor: true
   * (avstanden er et grovt anslag). Aldri flat mark her: ser man ned i en dal, ville flat mark gi alt for korte
   * avstander.
   */
  tilBakkeTerreng(x, y, bak) {
    const [dx, dy, dz] = this.stråleRett(x, y), h = this.kamerahøyde, hd = Math.hypot(dx, dz);
    if (hd < 1e-6) return null;
    if (this.panorama) { if (!bak && Math.cos(this.asimut(x)) < 0.05) return null; }
    else if (dz <= 1e-4) return null;
    const sx = dx / hd, sz = dz / hd, helning = dy / hd, R = this.dem.radius;
    const maks = helning < 0 ? Math.max(20000, R * 6) : R;
    const krum = (1 - 0.13) / (2 * 6371000); // jordkrumning minus lysbrytning
    const dem = this.dem, medH = dem.hindringer?.length > 0, RH = 1600; // hus og skog finnes innenfor ca. 1,5 km
    const høydeStråle = (s) => h + helning * s + krum * s * s;
    const over = (s) => høydeStråle(s) - (medH && s < RH ? dem.overflate(sx * s, sz * s) : dem.høyde(sx * s, sz * s));
    const svar = (t) => {
      const x = sx * t, z = sz * t, y = høydeStråle(t), g = dem.høyde(x, z);
      const q = medH && t < RH && y - g > 0.3 ? dem.hindringVed(x, z) : null;
      return { avstand: z, sideavvik: x, r: t, utenfor: t > R, y: q ? y : g, på: q?.t ?? null };
    };
    let s = 0.5, forrige = 0, steg = 0.5;
    if (over(s) <= 0) return svar(s);
    while (s < maks) {
      // Små steg der det kan stå hus (et hus er sjelden mer enn 6–8 m dypt), større lenger ut
      forrige = s; s += steg; steg = Math.min(medH && s < RH ? 3 : s < R ? 15 : 100, steg * 1.04);
      if (over(s) <= 0) {
        let lo = forrige, hi = s;
        for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; (over(m) > 0 ? (lo = m) : (hi = m)); }
        return svar(hi); // hi: første punkt på/i flaten (så et hus regnes som truffet)
      }
    }
    return null;
  }

  /** Avstanden som dekningen måles i: framover (hullkamera) eller langs bakken (panorama). */
  dybde(x, z) { return this.panorama ? Math.hypot(x, z) : z; }

  /** Høyden (m) av bakken i punktet (x, z) over kamerastedets bakke. 0 uten terrengmodell. */
  grunnY(x, z) { return this.dem ? this.dem.høyde(x, z) : 0; }

  /** {avstand, sideavvik} -> bildepunkt {x, y}. */
  tilBilde(avstand, sideavvik = 0) {
    if (!this.kalibrert) return null;
    if (!this.panorama && avstand <= 0) return null;
    return this.punkt(sideavvik, this.grunnY(sideavvik, avstand), avstand);
  }

  /**
   * Vilkårlig 3D-punkt -> bildepunkt. Koordinater i meter med origo på bakken rett under kameraet:
   * x = sideavvik (+ høyre), y = høyde over bakken, z = avstand framover.
   */
  punkt(x, y, z) {
    if (!this.kalibrert) return null;
    const h = this.kamerahøyde;
    if (!this.panorama) {
      if (z <= 0.02) return null;
      return this.bildeFraRett(this.xC + this.f * x / z, this.horisontY + this.f * (h - y) / z);
    }
    const r = Math.hypot(x, z);
    if (r <= 0.02) return null;
    const θ = Math.atan2(x, z);
    const dy = this.type === "equirekt" ? Math.atan2(h - y, r) : (h - y) / r;
    return this.bildeFraRett(this.xC + this.f * θ, this.horisontY + this.f * dy);
  }
  bildeFraRett(u, v) { const [x, y] = this.fraRett(u, v); return { x, y }; }

  /** Piksler per meter for et objekt på gitt avstand. */
  skala(avstand) { return this.f / avstand; }
  /** Piksler per meter i bakkepunktet (x, z). */
  skalaVed(x, z) { return this.f / (this.panorama ? Math.max(0.02, Math.hypot(x, z)) : z); }

  /** Retningsvinkel (grader, + = høyre) for en bildekolonne. Konstant retning = loddrett linje. */
  vinkelForX(x) { return this.asimut(x) / RAD; }
  xForVinkel(grader) { return this.panorama ? this.xC + this.f * grader * RAD : this.xC + this.f * Math.tan(grader * RAD); }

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
      type: this.type,
      horisont: this.horisontY / this.høyde,
      ref: this.ref && { x: this.ref.x / this.bredde, y: this.ref.y / this.høyde, avstand: this.ref.avstand },
      fov: this.fovGrader,
      senter: this.senterU,
      kamH: this.kamH,
      kamHAuto: this.kamHAuto,
      helning: this.helning || 0,
    };
  }
  fraJSON(d) {
    if (!d) return;
    if (d.type && d.type !== this.type) return; // kalibrering for en annen bildetype passer ikke
    this.horisontY = d.horisont * this.høyde;
    this.ref = d.ref ? { x: d.ref.x * this.bredde, y: d.ref.y * this.høyde, avstand: d.ref.avstand } : null;
    if (d.fov) this.fovGrader = d.fov;
    if (d.senter != null) this.senterU = d.senter;
    this.kamH = d.kamH ?? null;
    this.kamHAuto = d.kamHAuto ?? (d.kamH == null);
    this.helning = d.helning ?? 0;
  }
  lagre(bildeId) {
    try { localStorage.setItem(`${LAGRINGSNØKKEL}.${bildeId}`, JSON.stringify(this.tilJSON())); } catch {}
  }
  hent(bildeId) {
    try {
      const d = JSON.parse(localStorage.getItem(`${LAGRINGSNØKKEL}.${bildeId}`));
      if (d && (d.type ?? "pinhole") === this.type) { this.fraJSON(d); return true; }
    } catch {}
    return false;
  }
}

export function punktIPoly(x, y, p) {
  let inne = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inne = !inne;
  }
  return inne;
}

const TYPENØKKEL = "mgoy.bildetype";

/** Gjett bildetype og standardverdier fra størrelse og metadata. */
function oppdagType(B, H, info = {}) {
  const gp = info.gpano;
  if (gp?.projeksjon === "equirectangular" && gp.fullBredde) {
    const bredde = gp.bredde ?? B, høyde = gp.høyde ?? H;
    return {
      type: "equirekt",
      fov: Math.min(360, 360 * bredde / gp.fullBredde),
      horisont: ((gp.fullHøyde ?? gp.fullBredde / 2) / 2 - gp.topp) / høyde,
    };
  }
  if (gp?.projeksjon === "cylindrical" && gp.synsfelt) {
    // Sydd i MGØY: kjent synsfelt og horisont
    return { type: "sylinder", fov: gp.synsfelt * B / (gp.bredde ?? B), horisont: gp.horisont ?? 0.5 };
  }
  const a = B / H;
  if (a > 1.9 && a < 2.1) return { type: "equirekt", fov: 360, horisont: 0.5 };
  if (a >= 2.1) {
    // Mobilpanorama: anta ca. 60° loddrett synsfelt (telefonen holdes stående og sveipes)
    const grader = Math.round(Math.min(360, Math.max(90, (a * 2 * Math.tan(30 * RAD)) / RAD)) / 5) * 5;
    return { type: "sylinder", fov: grader };
  }
  if (info.brennvidde35) {
    const bredde35 = 43.27 * B / Math.hypot(B, H); // 35 mm-ekvivalent bredde langs bildets bredde
    return { type: "pinhole", fov: Math.round(2 * Math.atan(bredde35 / (2 * info.brennvidde35)) / RAD) };
  }
  return { type: "pinhole" };
}

/** Holder aktivt bakgrunnsbilde og tilhørende perspektivmodell. */
export class Terreng {
  constructor() {
    this.bilde = null;       // HTMLCanvasElement | ImageBitmap | HTMLImageElement
    this.bildeId = null;
    this.perspektiv = null;
    this.info = {};          // metadata fra fila (GPS, kompass, GPano)
  }

  sett(bilde, bildeId, standardKalibrering = null, standardGrunnpunkter = null, info = {}) {
    this.bilde = bilde;
    this.piksler = null;
    this.standardGrunnpunkter = standardGrunnpunkter;
    this.bildeId = bildeId;
    this.info = info;
    this.oppdaget = standardKalibrering?.type ? { type: standardKalibrering.type } : oppdagType(bilde.width, bilde.height, info);
    let lagret = null;
    try { lagret = JSON.parse(localStorage.getItem(`${LAGRINGSNØKKEL}.${bildeId}`)); } catch {}
    let type = lagret?.type ?? standardKalibrering?.type ?? this.oppdaget.type;
    try { type = localStorage.getItem(`${TYPENØKKEL}.${bildeId}`) ?? type; } catch {}
    this.lagPerspektiv(type, standardKalibrering);
  }

  lagPerspektiv(type, standardKalibrering = null) {
    const p = new Perspektiv(this.bilde.width, this.bilde.height, type);
    if (type === this.oppdaget.type) {
      if (this.oppdaget.fov) p.fovGrader = this.oppdaget.fov;
      if (this.oppdaget.horisont != null) p.horisontY = this.oppdaget.horisont * p.høyde;
    }
    if (!p.hent(this.bildeId) && standardKalibrering) p.fraJSON(standardKalibrering);
    this.perspektiv = p;
  }

  /** Bytt bildetype (vanlig bilde / mobilpanorama / 360°). Kalibreringen starter på nytt. */
  byttType(type) {
    if (!this.bilde || type === this.perspektiv?.type) return;
    try { localStorage.setItem(`${TYPENØKKEL}.${this.bildeId}`, type); } catch {}
    try { localStorage.removeItem(`${LAGRINGSNØKKEL}.${this.bildeId}`); } catch {}
    this.lagPerspektiv(type);
  }

  /** Gjennomsnittsfarge {r, g, b} i en liten rute rundt bildepunktet (x, y), eller null utenfor bildet. */
  farge(x, y, r = 2) {
    if (!this.bilde) return null;
    if (!this.piksler) {
      // Store panorama: les fargene fra en nedskalert kopi
      this.pikselSkala = Math.min(1, 2048 / this.bilde.width);
      const c = document.createElement("canvas");
      c.width = Math.round(this.bilde.width * this.pikselSkala); c.height = Math.round(this.bilde.height * this.pikselSkala);
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(this.bilde, 0, 0, c.width, c.height);
      this.piksler = g.getImageData(0, 0, c.width, c.height);
    }
    const { width: B, height: H, data } = this.piksler;
    if (this.perspektiv?.omløp) x = ((x % this.bilde.width) + this.bilde.width) % this.bilde.width;
    x = Math.round(x * this.pikselSkala); y = Math.round(y * this.pikselSkala);
    r = Math.max(1, Math.round(r * Math.max(0.5, this.pikselSkala)));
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

  /** Last bilde fra fil (opplasting eller kamera). Skalerer ned store bilder (panorama får mer plass). */
  async lastFil(fil) {
    const [bitmap, info] = await Promise.all([
      createImageBitmap(fil, { imageOrientation: "from-image" }),
      lesBildeinfo(fil),
    ]);
    const panorama = bitmap.width / bitmap.height > 1.9 || info.gpano;
    const maks = panorama ? 6144 : 2048;
    const s = Math.min(1, maks / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bitmap.width * s);
    c.height = Math.round(bitmap.height * s);
    c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
    bitmap.close?.();
    this.sett(c, `fil:${fil.name}:${fil.size}`, null, null, info);
  }

  /** Bruk et panorama sydd i appen (lerret + resultat fra panorama.js). */
  settSydd(lerret, r, bildeId) {
    const full = Math.round(lerret.width * 360 / r.fov);
    const info = {
      gpano: {
        projeksjon: "cylindrical", fullBredde: full, fullHøyde: Math.round(full / 2),
        bredde: lerret.width, høyde: lerret.height, venstre: Math.round((full - lerret.width) / 2), topp: 0,
        retning: r.retning, synsfelt: r.fov, horisont: r.horisont,
      },
    };
    if (r.gps) info.gps = r.gps;
    this.sett(lerret, bildeId, null, null, info);
  }

  lastDemo() {
    const { bilde, kalibrering, grunnpunkter } = lagDemobilde();
    this.sett(bilde, "demo-v3", kalibrering, grunnpunkter);
  }

  lastDemoPanorama() {
    const { bilde, kalibrering, grunnpunkter } = lagDemopanorama();
    this.sett(bilde, "demo-pano-v1", kalibrering, grunnpunkter);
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

// Demo-panorama (360°, equirektangulært) med samme terreng rundt hele stillingen.
function lagDemopanorama() {
  const B = 4096, H = 2048;
  const c = document.createElement("canvas");
  c.width = B; c.height = H;
  const g = c.getContext("2d");

  const p = new Perspektiv(B, H, "equirekt");
  p.horisontY = H / 2;
  const hKamera = 10, refD = 300;
  p.ref = { x: B / 2, y: p.horisontY + p.f * Math.atan(hKamera / refD), avstand: refD };

  let frø = 11;
  const tilf = () => ((frø = (frø * 16807) % 2147483647) / 2147483647);
  // Tegn noe som kan krysse sømmen bak oss tre ganger (x - B, x, x + B)
  const rundt = (tegn) => { for (const dx of [-B, 0, B]) { g.save(); g.translate(dx, 0); tegn(); g.restore(); } };

  const himmel = g.createLinearGradient(0, 0, 0, p.horisontY);
  himmel.addColorStop(0, "#5f8fbf"); himmel.addColorStop(0.7, "#a9c3da"); himmel.addColorStop(1, "#e2e8ea");
  g.fillStyle = himmel; g.fillRect(0, 0, B, p.horisontY + 2);

  g.fillStyle = "#7c8f8c";
  g.beginPath(); g.moveTo(0, p.horisontY);
  for (let x = 0; x <= B; x += 16) {
    const θ = x / B * 2 * Math.PI;
    g.lineTo(x, p.horisontY - 22 - 26 * Math.sin(θ * 3 + 1) - 10 * Math.sin(θ * 11) - 6 * Math.sin(θ * 23));
  }
  g.lineTo(B, p.horisontY); g.fill();

  const bånd = [[2000, "#7d8a55"], [1000, "#73844c"], [600, "#6a7d44"], [350, "#62773d"], [200, "#5b7037"], [100, "#556a32"], [40, "#4f632d"], [15, "#475a28"]];
  g.fillStyle = "#83905b"; g.fillRect(0, p.horisontY, B, H - p.horisontY);
  for (const [d, farge] of bånd) { const y = p.yForAvstand(d); g.fillStyle = farge; g.fillRect(0, y, B, H - y); }

  // Grusvei fra stillingen og innover mot klokka 12–1
  g.fillStyle = "#a59a7c";
  g.beginPath();
  const vei = [];
  for (let d = 15; d <= 1500; d *= 1.08) vei.push([d, -40 + d * 0.12]);
  vei.forEach(([d, s], i) => { const q = p.tilBilde(d, s - 3); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); });
  vei.slice().reverse().forEach(([d, s]) => { const q = p.tilBilde(d, s + 3); g.lineTo(q.x, q.y); });
  g.fill();

  const tre = (r, θ, høydeM, farge) => {
    const q = p.punkt(r * Math.sin(θ), 0, r * Math.cos(θ)), m = p.skala(r);
    const h = høydeM * m, b = høydeM * 0.45 * m;
    rundt(() => { g.fillStyle = farge; g.beginPath(); g.moveTo(q.x, q.y - h); g.lineTo(q.x - b / 2, q.y); g.lineTo(q.x + b / 2, q.y); g.fill(); });
  };
  const trær = [];
  // Skogkant rundt det meste av stillingen, nærmere bak oss
  for (let θ = -Math.PI; θ < Math.PI; θ += 0.004) {
    const bak = Math.abs(θ) > 2.2;
    trær.push([(bak ? 120 : 560) + tilf() * (bak ? 40 : 90), θ + tilf() * 0.003, 12 + tilf() * 8]);
  }
  for (let i = 0; i < 25; i++) { const x = -260 + tilf() * 180, z = 150 + tilf() * 350; trær.push([Math.hypot(x, z), Math.atan2(x, z), 8 + tilf() * 8]); }
  for (let i = 0; i < 12; i++) { const x = 90 + tilf() * 80, z = 220 + tilf() * 120; trær.push([Math.hypot(x, z), Math.atan2(x, z), 8 + tilf() * 6]); }
  // Lund til venstre (klokka 9) og til høyre (klokka 3)
  for (let i = 0; i < 20; i++) trær.push([230 + tilf() * 60, -Math.PI / 2 + (tilf() - 0.5) * 0.25, 9 + tilf() * 7]);
  for (let i = 0; i < 15; i++) trær.push([320 + tilf() * 50, Math.PI / 2 + (tilf() - 0.5) * 0.2, 9 + tilf() * 7]);
  trær.sort((a, b) => b[0] - a[0]).forEach(([r, θ, h]) => tre(r, θ, h, tilf() < 0.5 ? "#2f4a2a" : "#36532f"));

  // Låve ved ca. 400 m, klokka 1
  {
    const d = 420, s = 110, q = p.tilBilde(d, s), m = p.skala(Math.hypot(d, s));
    g.fillStyle = "#8c3b2e"; g.fillRect(q.x - 10 * m, q.y - 7 * m, 20 * m, 7 * m);
    g.fillStyle = "#5a2a22"; g.beginPath();
    g.moveTo(q.x - 11 * m, q.y - 7 * m); g.lineTo(q.x, q.y - 11 * m); g.lineTo(q.x + 11 * m, q.y - 7 * m); g.fill();
  }
  // Stor stein klokka 10 og hytte klokka 2–3
  {
    const r = 180, θ = -Math.PI / 3, q = p.punkt(r * Math.sin(θ), 0, r * Math.cos(θ)), m = p.skala(r);
    g.fillStyle = "#8a8a80"; g.beginPath(); g.ellipse(q.x, q.y - 1.2 * m, 2.6 * m, 1.6 * m, 0, Math.PI, 0); g.fill();
    const r2 = 260, θ2 = 75 * RAD, q2 = p.punkt(r2 * Math.sin(θ2), 0, r2 * Math.cos(θ2)), m2 = p.skala(r2);
    g.fillStyle = "#7a5a3a"; g.fillRect(q2.x - 4 * m2, q2.y - 4 * m2, 8 * m2, 4 * m2);
    g.fillStyle = "#3a2a20"; g.beginPath();
    g.moveTo(q2.x - 5 * m2, q2.y - 4 * m2); g.lineTo(q2.x, q2.y - 7 * m2); g.lineTo(q2.x + 5 * m2, q2.y - 4 * m2); g.fill();
  }
  for (let i = 0; i < 160; i++) {
    const r = 20 + tilf() * 250, θ = (tilf() - 0.5) * 2 * Math.PI, q = p.punkt(r * Math.sin(θ), 0, r * Math.cos(θ)), m = p.skala(r);
    g.fillStyle = tilf() < 0.5 ? "#4a5a2c" : "#6e6d62";
    g.beginPath(); g.ellipse(q.x, q.y, 0.8 * m, 0.4 * m, 0, 0, Math.PI * 2); g.fill();
  }

  const gp = (navn, x, z) => { const q = p.punkt(x, 0, z); return { navn, u: q.x / B, v: q.y / H }; };
  const polar = (r, θ) => [r * Math.sin(θ), r * Math.cos(θ)];
  const grunnpunkter = [
    gp("Låven", 110, 420),
    gp("Skogkanten", 0, 560),
    gp("Veien", -10, 250),
    gp("Stor stein", ...polar(180, -Math.PI / 3)),
    gp("Hytta", ...polar(260, 75 * RAD)),
  ];
  return { bilde: c, kalibrering: p.tilJSON(), grunnpunkter };
}
