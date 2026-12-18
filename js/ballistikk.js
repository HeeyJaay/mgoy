// Ytre ballistikk for våpnene skytteren kan ha (MG3, M240B, M249), forenklet punktmassemodell.
//
// Koordinater (meter): x = side (+ høyre), y = høyde over bakken, z = framover.
// Akselerasjon: a = g − c·|v|·v  (kvadratisk luftmotstand).
// Med c = 0,00087 1/m faller farten som v(s) = v0·e^(−c·s):
//   ~820 m/s ved munning, ~530 m/s på 500 m, ~340 m/s på 1000 m – i samme område som
//   publiserte tabeller for standard ball-ammunisjon. Godt nok til å gi riktig
//   flytid, banekrumning og nedslagsmønster i en visuell trener; ikke til skytetabeller.
// 5,56 mm (M249) mister farten raskere: c ≈ 0,0013 gir ~915 m/s ved munning og ~480 m/s på 500 m.
//
// UTKAST: tallene er typiske verdier fra åpne kilder og må kvalitetssikres mot reglement.

export const VÅPEN = {
  mg3: {
    id: "mg3", navn: "MG3", kaliber: "7,62 × 51 mm", modell: "assets/modeller/mg42/mg42",
    v0: 820, luftmotstand: 0.00087,
    kadens: 1150,          // skudd/min (standard sluttstykke: 1000–1300)
    sporlysBrenner: 900,   // m banelengde før sporlyset slukner
    spredning: { side: 1.0e-3, høyde: 0.7e-3 }, // rad (1σ), bipod, liggende
    klatring: 0.25e-3,     // rad per skudd – våpenet «klatrer» utover i salven
    flamme: { lengde: 1, tunger: [3, 5] }, // munningsbrems med hull: tunger til sidene
    lyd: 1,                // avspillingshastighet for skuddlyden
    // Mating og utkast, i modellens koordinater (m, origo i munningen, x høyre, y opp, z framover).
    // Båndet kommer inn fra venstre; uten kasse henger det ned mot bakken.
    // MG3 bruker DM1: et sammenhengende stålbånd (50 patroner) som ikke går i stykker – det tomme
    // båndet kommer ut på høyre side (båndUt). Hylsene faller ut under våpenet.
    patron: { type: "7.62", lengde: 0.071, diameter: 0.012, hylse: 0.051, deling: 0.0127 },
    mating: { x: -0.045, y: 0.02, z: -0.70, kasse: null },
    utkast: { x: 0, y: -0.05, z: -0.72, retning: "ned" },
    bånd: "dm1", båndUt: { x: 0.045, y: 0.02, z: -0.70 }, lenker: null,
    ammunisjon: 200, seksjon: 50, // 200-skuddsbånd skjøtt sammen av 4 × 50, ligger i kveil på bakken
    omlading_s: [8, 12], snartTom: [30, 40],
    // Pipevarme: «skudd» med avkjøling. varsel = «Vi trenger pipebytte», glød = pipa gløder,
    // krav = skytteren melder «PIPEBYTTE!» selv. z/r = synlig del av løp/kjølejakke som gløder.
    pipe: { varsel: [300, 400], glød: [400, 500], krav: [500, 600], kjøling: 0.5, byttetid_s: [6, 9], z: [-0.62, -0.06], r: 0.035 },
  },
  m240: {
    id: "m240", navn: "M240B", kaliber: "7,62 × 51 mm", modell: "assets/modeller/m240/m240",
    v0: 853, luftmotstand: 0.00087,
    kadens: 750,           // 650–950
    sporlysBrenner: 900,
    spredning: { side: 0.9e-3, høyde: 0.65e-3 },
    klatring: 0.2e-3,
    flamme: { lengde: 0.6, tunger: [0, 0] }, // konisk flammedemper: kort, samlet flamme
    lyd: 1.03,
    patron: { type: "7.62", lengde: 0.071, diameter: 0.012, hylse: 0.051, deling: 0.0127 },
    // Fra modellen: båndet går fra kassens åpning (oppe til høyre på kassen) skrått opp til matebordet
    mating: { x: -0.01, y: 0.017, z: -0.66, kasse: { x: -0.115, y: -0.03 }, slakk: 1.15 },
    // M13-lenker som løsner: hylsene ut under, lenkene ut på høyre side (motsatt av matingen)
    utkast: { x: 0, y: -0.06, z: -0.64, retning: "ned" },
    bånd: "m13", lenker: { x: 0.04, y: 0.03, z: -0.66, retning: "høyre" },
    ammunisjon: 100, omlading_s: [8, 12], snartTom: [30, 40], // 100-skuddskasse
    pipe: { varsel: [300, 400], glød: [400, 500], krav: [500, 600], kjøling: 0.5, byttetid_s: [7, 10], z: [-0.55, -0.05], r: 0.03 },
  },
  m249: {
    id: "m249", navn: "M249", kaliber: "5,56 × 45 mm", modell: "assets/modeller/m249/m249",
    v0: 915, luftmotstand: 0.0013,
    kadens: 800,           // 750–1000
    sporlysBrenner: 800,
    spredning: { side: 1.2e-3, høyde: 0.85e-3 },
    klatring: 0.3e-3,
    flamme: { lengde: 0.7, tunger: [4, 5] }, // slisset flammedemper: smale tunger
    lyd: 1.22,
    patron: { type: "5.56", lengde: 0.057, diameter: 0.0096, hylse: 0.045, deling: 0.0115 },
    // Fra modellen: båndet går opp langs venstre side av kassen og inn i matingen
    mating: { x: -0.035, y: 0.035, z: -0.63, kasse: { x: -0.087, y: -0.06 }, slakk: 1.1 },
    // M27-lenker: hylsene ut av utkastsåpningen på høyre side, lenkene faller ut under
    utkast: { x: 0.04, y: 0, z: -0.60, retning: "høyre" },
    bånd: "m27", lenker: { x: 0, y: -0.05, z: -0.63, retning: "ned" },
    ammunisjon: 200, omlading_s: [7, 10], snartTom: [30, 40], // 200-skuddskasse
    pipe: { varsel: [300, 400], glød: [400, 500], krav: [500, 600], kjøling: 0.5, byttetid_s: [6, 9], z: [-0.45, -0.05], r: 0.025 },
  },
};

// Skarpskytter: HK417 med kikkertsikte, demper og tobeinsstøtte. Enkeltskudd fra 20-skuddsmagasin,
// ingen sporlys. Skytteren tar ett skudd per kommando (serie på «PÅ»), med liten spredning.
VÅPEN.hk417 = {
  id: "hk417", navn: "HK417", kaliber: "7,62 × 51 mm", modell: "assets/modeller/hk417/hk417",
  skarpskytter: true, magasin: true,
  v0: 790, luftmotstand: 0.00087,
  kadens: 60,              // (brukes bare til tidsberegning – skytes enkeltskudd)
  sporlys: false, sporlysBrenner: 0,
  spredning: { side: 0.15e-3, høyde: 0.15e-3 }, // ca. 1 MOA
  klatring: 0,
  flamme: { lengde: 0.12, tunger: [0, 0] }, // demper: nesten ingen flamme
  lyd: 1.5,
  patron: { type: "7.62", lengde: 0.071, diameter: 0.012, hylse: 0.051, deling: 0.0127 },
  mating: null, utkast: { x: 0.025, y: 0.005, z: -0.74, retning: "høyre" }, bånd: null, lenker: null,
  ammunisjon: 20, omlading_s: [3, 4],
};

// Barrett M82A1 (12,7 × 99 mm, halvautomatisk): skarpskyttervåpen med kikkert, munningsbrems og
// tobeinsstøtte. Skytes som HK417 (enkeltskudd på kommando), fra 10-skuddsmagasin. Tung kule med lite
// luftmotstand per masse: flatere bane og mindre vindavdrift enn 7,62. UTKAST: typiske verdier.
VÅPEN.m82 = {
  id: "m82", navn: "M82A1", kaliber: "12,7 × 99 mm", modell: "assets/modeller/m82/m82",
  skarpskytter: true, magasin: true,
  v0: 853, luftmotstand: 0.00055,
  kadens: 60,              // (brukes bare til tidsberegning – skytes enkeltskudd)
  sporlys: false, sporlysBrenner: 0,
  spredning: { side: 0.25e-3, høyde: 0.25e-3 }, // ca. 1,5 MOA
  klatring: 0,
  flamme: { lengde: 1.4, tunger: [4, 6] }, // stor munningsbrems: kraftige tunger til sidene
  lyd: 0.75, // dypere smell
  patron: { type: "12.7", lengde: 0.138, diameter: 0.0204, hylse: 0.099, deling: 0.025 },
  mating: null, utkast: { x: 0.035, y: 0.005, z: -0.93, retning: "høyre" }, bånd: null, lenker: null,
  ammunisjon: 10, omlading_s: [4, 6],
};

// Carl Gustaf M2 (84 mm, rekylfri): ett skudd, så lader nr. 2. Ballistikken følger valgt ammunisjon
// (granater.js: AMMO) – velgAmmo() setter v0 og luftmotstand.
VÅPEN.cg = {
  id: "cg", navn: "Carl Gustaf", kaliber: "84 mm", modell: "assets/modeller/cg/cg",
  rekylfri: true, enkeltskudd: true, magasin: true, ammovalg: true,
  presisjon: { avstand: 0.02, side_m: 1.0 },
  v0: 240, luftmotstand: 0.0005,
  kadens: 60, sporlys: false, sporlysBrenner: 0,
  spredning: { side: 1.2e-3, høyde: 1.2e-3 }, klatring: 0,
  flamme: { lengde: 3.5, tunger: [0, 0] }, // stor munningsflamme
  lyd: 0.55,
  patron: { type: "7.62", lengde: 0.071, diameter: 0.012, hylse: 0.051, deling: 0.0127 }, // (brukes ikke)
  mating: null, utkast: null, bånd: null, lenker: null,
  ammunisjon: 1, omlading_s: [4, 6], // nr. 2 lader
};

/** Våpenet skytteren har nå. Endres med velgVåpen(); samme objekt hele tiden, så importen er «levende». */
export const AKTIVT = { ...VÅPEN.mg3 };
export function velgVåpen(id) {
  if (!VÅPEN[id]) return AKTIVT;
  for (const k of Object.keys(AKTIVT)) delete AKTIVT[k];
  return Object.assign(AKTIVT, VÅPEN[id]);
}

/** Velg ammunisjon (Carl Gustaf): prosjektilets fart og luftmotstand følger typen. */
export function velgAmmo(ammo) {
  if (!ammo) return AKTIVT;
  return Object.assign(AKTIVT, { ammo, v0: ammo.v0, luftmotstand: ammo.luftmotstand });
}

const G = 9.81;

/**
 * Simuler en bane til den treffer bakken (y = 0) eller tMaks er nådd.
 * bakke(x, z, y) -> høyden (m) på bakken/hindringen i (x, z); uten den er bakken flat på y = 0.
 * Returnerer {punkter:[{t,x,y,z,s}], treff:{t,x,y,z,s,vel}|null}. s = tilbakelagt banelengde.
 */
export function simuler(pos, vel, { tMaks = 4, dt = 0.002, lagreHver = 0.004, c = AKTIVT.luftmotstand, bakke = null, stoppZ = null } = {}) {
  let { x, y, z } = pos;
  let vx = vel.x, vy = vel.y, vz = vel.z;
  let t = 0, s = 0, neste = lagreHver;
  let g0 = bakke ? bakke(x, z, y) : 0;
  const punkter = [{ t: 0, x, y, z, s: 0 }];
  while (t < tMaks) {
    const v = Math.hypot(vx, vy, vz);
    vx += -c * v * vx * dt;
    vy += (-G - c * v * vy) * dt;
    vz += -c * v * vz * dt;
    const nx = x + vx * dt, ny = y + vy * dt, nz = z + vz * dt;
    const gy = bakke ? bakke(nx, nz, ny) : 0;
    if (ny <= gy && y > g0) {
      const f = Math.max(0, Math.min(1, (y - g0) / ((y - g0) - (ny - gy))));
      const yh = y + (ny - y) * f;
      x += (nx - x) * f; z += (nz - z) * f; s += v * dt * f; t += dt * f;
      punkter.push({ t, x, y: yh, z, s });
      return { punkter, treff: { t, x, y: yh, z, s, vel: { x: vx, y: vy, z: vz } } };
    }
    if (stoppZ != null && nz >= stoppZ) { // ønsket avstand nådd: returner høyden der
      const f = (stoppZ - z) / (nz - z);
      return { punkter, treff: null, ved: { t: t + dt * f, y: y + (ny - y) * f } };
    }
    g0 = gy;
    x = nx; y = ny; z = nz; s += v * dt; t += dt;
    if (t >= neste) { punkter.push({ t, x, y, z, s }); neste += lagreHver; }
  }
  punkter.push({ t, x, y, z, s });
  return { punkter, treff: null };
}

/** Interpoler posisjon ved tid t langs en simulert bane. */
export function posVed(punkter, t) {
  if (t <= 0) return punkter[0];
  let lo = 0, hi = punkter.length - 1;
  if (t >= punkter[hi].t) return punkter[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; (punkter[m].t <= t ? (lo = m) : (hi = m)); }
  const a = punkter[lo], b = punkter[hi], f = (t - a.t) / (b.t - a.t);
  return { t, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, s: a.s + (b.s - a.s) * f };
}

/**
 * Horisontal rekkevidde (m) til nedslag på flat mark for elevasjon `el` (rad), med munningen h meter
 * over bakken. Infinity hvis kulen ikke lander innen 8 s.
 */
export function rekkevidde(h, el) {
  const r = simuler({ x: 0, y: h, z: 0 }, { x: 0, y: AKTIVT.v0 * Math.sin(el), z: AKTIVT.v0 * Math.cos(el) },
    { tMaks: 8, dt: 0.004, lagreHver: 10 });
  return r.treff ? r.treff.z : Infinity;
}

/** Kulas høyde (m over kamerastedets bakke) etter horisontal avstand D, eller -Infinity hvis den ikke kommer så langt. */
export function høydeVed(h, el, D, { v0 = AKTIVT.v0, c = AKTIVT.luftmotstand } = {}) {
  const r = simuler({ x: 0, y: h, z: 0 }, { x: 0, y: v0 * Math.sin(el), z: v0 * Math.cos(el) },
    { tMaks: 10, dt: 0.004, lagreHver: 100, c, bakke: () => -1e6, stoppZ: D });
  return r.ved ? r.ved.y : -Infinity;
}

/** Elevasjon (rad) som treffer høyden yMål på avstand D (mål på høyere/lavere bakke enn kamerastedet). */
export function løsElevasjonMot(h, D, yMål, valg = {}) {
  let lo = -0.6, hi = 0.5;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    (høydeVed(h, m, D, valg) < yMål ? (lo = m) : (hi = m));
  }
  return (lo + hi) / 2;
}

/**
 * Finn elevasjonsvinkel (rad) som gir nedslag på horisontal avstand D fra munningen,
 * når munningen står h meter over bakken. Halveringsmetode.
 */
export function løsElevasjon(h, D, yMål = 0) {
  if (yMål) return løsElevasjonMot(h, D, yMål);
  let lo = -0.6, hi = 0.3;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    (rekkevidde(h, m) < D ? (lo = m) : (hi = m));
  }
  return (lo + hi) / 2;
}

export function gauss() {
  const u = 1 - Math.random(), v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
