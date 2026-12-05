// Ytre ballistikk for 7,62 × 51 mm fra MG-3, forenklet punktmassemodell.
//
// Koordinater (meter): x = side (+ høyre), y = høyde over bakken, z = framover.
// Akselerasjon: a = g − c·|v|·v  (kvadratisk luftmotstand).
// Med c = 0,00087 1/m faller farten som v(s) = v0·e^(−c·s):
//   ~820 m/s ved munning, ~530 m/s på 500 m, ~340 m/s på 1000 m – i samme område som
//   publiserte tabeller for standard ball-ammunisjon. Godt nok til å gi riktig
//   flytid, banekrumning og nedslagsmønster i en visuell trener; ikke til skytetabeller.

export const MG3 = {
  v0: 820,              // m/s
  luftmotstand: 0.00087, // 1/m
  kadens: 1150,          // skudd/min (MG-3 med standard sluttstykke: 1000–1300)
  sporlysBrenner: 900,   // m banelengde før sporlyset slukner
  spredning: { side: 1.0e-3, høyde: 0.7e-3 }, // rad (1σ), bipod, liggende
  klatring: 0.25e-3,     // rad per skudd – våpenet «klatrer» utover i salven
};

const G = 9.81;

/**
 * Simuler en bane til den treffer bakken (y = 0) eller tMaks er nådd.
 * Returnerer {punkter:[{t,x,y,z,s}], treff:{t,x,z,fart,vel}|null}. s = tilbakelagt banelengde.
 */
export function simuler(pos, vel, { tMaks = 4, dt = 0.002, lagreHver = 0.004, c = MG3.luftmotstand } = {}) {
  let { x, y, z } = pos;
  let vx = vel.x, vy = vel.y, vz = vel.z;
  let t = 0, s = 0, neste = lagreHver;
  const punkter = [{ t: 0, x, y, z, s: 0 }];
  while (t < tMaks) {
    const v = Math.hypot(vx, vy, vz);
    vx += -c * v * vx * dt;
    vy += (-G - c * v * vy) * dt;
    vz += -c * v * vz * dt;
    const nx = x + vx * dt, ny = y + vy * dt, nz = z + vz * dt;
    if (ny <= 0) {
      const f = y / (y - ny);
      x += (nx - x) * f; z += (nz - z) * f; s += v * dt * f; t += dt * f;
      punkter.push({ t, x, y: 0, z, s });
      return { punkter, treff: { t, x, z, s, vel: { x: vx, y: vy, z: vz } } };
    }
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
  const r = simuler({ x: 0, y: h, z: 0 }, { x: 0, y: MG3.v0 * Math.sin(el), z: MG3.v0 * Math.cos(el) },
    { tMaks: 8, dt: 0.004, lagreHver: 10 });
  return r.treff ? r.treff.z : Infinity;
}

/**
 * Finn elevasjonsvinkel (rad) som gir nedslag på horisontal avstand D fra munningen,
 * når munningen står h meter over bakken. Halveringsmetode.
 */
export function løsElevasjon(h, D) {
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
