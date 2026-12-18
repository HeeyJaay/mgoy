// Kalibrering fra grunnpunkter som ligger både i kartet og i bildet.
//
// Et grunnpunkt i kartet gir avstand D og retning fra kamerastedet; plasseres foten av det i bildet (rad v),
// vet vi hvor langt under horisonten det skal ligge: v = yH + f·(kamH − Δ)/D   (Δ = bakkens høyde i punktet
// relativt til kamerastedet, fra terrengmodellen). Er kamerahøyden kjent, gir hvert punkt et anslag på
// horisontraden yH. Er den ukjent, velges kamH slik at anslagene stemmer best med hverandre (minst to punkter
// på ulik avstand).

/** Radene (piksler) under horisonten for et bakkepunkt med høydeforskjell til kameraet (h) på avstand D. */
function nedFor(p, h, D) {
  return p.type === "equirekt" ? p.f * Math.atan(h / D) : p.f * h / D;
}

/**
 * punkter: [{navn, x, z (m, lokalt), v (bilderad, piksler)}]. Returnerer
 * {yH, kamH, n, rest (rms, piksler), brukt: [{navn, d, v, feil}]} eller {feil: tekst}.
 */
export function horisontFraPunkter(p, punkter, { kamH = null, dem = null, minAvstand = 25 } = {}) {
  const pk = [];
  for (const q of punkter) {
    const D = p.type === "pinhole" ? q.z : Math.hypot(q.x, q.z);
    if (!(D >= minAvstand)) continue;
    if (p.type === "pinhole" && Math.abs(Math.atan2(q.x, q.z)) > 85 * Math.PI / 180) continue;
    pk.push({ navn: q.navn, D, v: q.v, delta: dem ? dem.høyde(q.x, q.z) : 0 });
  }
  if (!pk.length) return { feil: "Ingen grunnpunkter som både ligger i kartet og i bildet (og er minst 25 m unna)." };

  const anslag = (kam) => pk.map((q) => q.v - nedFor(p, kam - q.delta, q.D));
  const snitt = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const varians = (a) => { const m = snitt(a); return a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length; };

  let kam = kamH;
  if (kam == null) {
    if (pk.length < 2) return { feil: "Velg kamerahøyde, eller plasser minst to grunnpunkter på ulik avstand.", n: pk.length };
    const dmin = Math.min(...pk.map((q) => q.D)), dmaks = Math.max(...pk.map((q) => q.D));
    if (dmaks < dmin * 1.15) return { feil: "Grunnpunktene ligger omtrent like langt unna – velg kamerahøyde selv.", n: pk.length };
    // Grovt søk (logaritmisk), så finsøk rundt beste verdi
    let best = 0.3, bestC = Infinity;
    for (let i = 0; i <= 240; i++) { const k = 0.3 * Math.pow(100 / 0.3, i / 240); const c = varians(anslag(k)); if (c < bestC) { bestC = c; best = k; } }
    let lo = best * 0.97, hi = best * 1.03;
    for (let i = 0; i < 40; i++) {
      const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
      varians(anslag(a)) < varians(anslag(b)) ? (hi = b) : (lo = a);
    }
    kam = (lo + hi) / 2;
  }
  const a = anslag(kam), yH = snitt(a);
  const rest = Math.sqrt(varians(a));
  return { yH, kamH: kam, n: pk.length, rest, brukt: pk.map((q, i) => ({ navn: q.navn, d: q.D, v: q.v, feil: a[i] - yH })) };
}
