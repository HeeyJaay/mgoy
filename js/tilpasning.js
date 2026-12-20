// Tilpasning av kalibreringen til kartet: finner kompassretning, horisont, kamerahøyde og (valgfritt) synsfelt
// som gjør at grunnpunkter, byggenes hjørner og linjer (trelinje, vei …) fra kartet havner der de er i bildet.
//
// Hvert kartpunkt projiseres gjennom kameramodellen (samme som Perspektiv) med terrenghøyden fra terrengmodellen
// og jordkrumning. Feilen er avstanden i piksler til der punktet er merket i bildet. For linjer er feilen avstanden
// fra hvert punkt på bildestreken til den projiserte kartstreken (punktene trenger ikke svare til hverandre).
// En robust feilfunksjon (Cauchy) gjør at ett feilplassert punkt ikke drar alt med seg. Minimeres med
// Nelder–Mead, etter et grovsøk i retning.

const RAD = Math.PI / 180, M_PER_GRAD = 111320;
const KRUM = (1 - 0.13) / (2 * 6371000);
const C = 25; // px: over dette teller feilen gradvis mindre (robust)

/**
 * p = Perspektiv, oppsett = Kartoppsett (lat, lon, retning), dem = Terrengmodell|null.
 * punkter = [{navn, lat, lon, hy (m over bakken), x, y (bildepiksler), vekt}]
 * linjer  = [{navn, kart: [[lat, lon], …], bilde: [[x, y], …]}]
 * frie    = {retning, kamH, fov, posisjon, helning}  (horisonten er alltid fri)
 * Returnerer {retning, yH, kamH, fov, helning, pos: {ø, n} (flytting av kameraet i m), rest, n, detaljer: [{navn, feil}]} eller {feil}.
 */
export function tilpass({ p, oppsett, dem, punkter = [], linjer = [], frie = {} }) {
  if (!oppsett?.harSted) return { feil: "Sett kamerastedet i kartet først." };
  const B = p.bredde, type = p.type, xC = p.xC, omløp = p.omløp;
  const cosL = Math.cos(oppsett.lat * RAD);
  const enu = (lat, lon) => [(lon - oppsett.lon) * M_PER_GRAD * cosL, (lat - oppsett.lat) * M_PER_GRAD];
  const [dø, dn] = dem ? enu(dem.lat, dem.lon) : [0, 0];
  const grunn = (ø, n) => dem ? dem.absHøyde(ø - dø, n - dn) - dem.h0 : 0;

  const P = punkter.map((q) => { const [ø, n] = enu(q.lat, q.lon); return { id: q.id, navn: q.navn, ø, n, g: grunn(ø, n) + (q.hy ?? 0), x: q.x, y: q.y, vekt: q.vekt ?? 1 }; });
  const L = [];
  for (const l of linjer) {
    if (l.kart.length < 2 || l.bilde.length < 2) continue;
    const km = l.kart.map(([lat, lon]) => enu(lat, lon));
    let lengde = 0; for (let i = 1; i < km.length; i++) lengde += Math.hypot(km[i][0] - km[i - 1][0], km[i][1] - km[i - 1][1]);
    const steg = Math.max(3, lengde / 160), kart = [];
    for (let i = 1; i < km.length; i++) {
      const [a0, b0] = km[i - 1], [a1, b1] = km[i], d = Math.hypot(a1 - a0, b1 - b0), n = Math.max(1, Math.ceil(d / steg));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) { const t = k / n, ø = a0 + (a1 - a0) * t, nn = b0 + (b1 - b0) * t; kart.push([ø, nn, grunn(ø, nn)]); }
    }
    let lb = 0; for (let i = 1; i < l.bilde.length; i++) lb += Math.hypot(l.bilde[i][0] - l.bilde[i - 1][0], l.bilde[i][1] - l.bilde[i - 1][1]);
    const sb = Math.max(6, lb / 50), bilde = [];
    for (let i = 1; i < l.bilde.length; i++) {
      const [x0, y0] = l.bilde[i - 1], [x1, y1] = l.bilde[i], d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(d / sb));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) { const t = k / n; bilde.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]); }
    }
    L.push({ id: l.id, navn: l.navn, kart, bilde });
  }
  const frihet = P.length * 2 + L.length * 2;
  if (!frihet) return { feil: "Ingen grunnpunkter, bygg eller linjer er plassert både i kartet og i bildet ennå." };

  const fri = { retning: !!frie.retning, kamH: !!frie.kamH, fov: !!frie.fov && type !== "equirekt", pos: !!frie.posisjon, hel: !!frie.helning };
  // Egen posisjon (to ukjente) krever mange punkter for å være bestemt; helningen punkter ut mot begge sider
  if (fri.pos && P.length + L.length < 5) fri.pos = false;
  if (fri.hel && P.length + L.length < 3) fri.hel = false;
  const nFri = 1 + fri.retning + fri.kamH + fri.fov + 2 * fri.pos + fri.hel;
  if (frihet < nFri + 1) {
    // For lite å gå på: lås posisjonen, helningen og synsfeltet først, så retningen
    fri.pos = false;
    fri.hel = false;
    if (fri.fov) fri.fov = false;
    if (frihet < 1 + fri.retning + fri.kamH + 1 && fri.retning) fri.retning = false;
    if (frihet < 1 + fri.kamH + 1) return { feil: "For få punkter: legg inn flere grunnpunkter, hjørner eller linjer (eller velg kamerahøyde selv)." };
  }

  // Startverdier
  const start = { ψ: oppsett.retning ?? 0, yH: p.horisontY, lnh: Math.log(Math.max(0.2, p.kamerahøyde ?? 1.6)), F: p.fovGrader, cø: 0, cn: 0, hel: p.helning ?? 0 };
  const pakk = (s) => [s.ψ, s.yH / 10, s.lnh * 10, s.F, s.cø / 2, s.cn / 2, s.hel * 2].filter((_, i) => [fri.retning, true, fri.kamH, fri.fov, fri.pos, fri.pos, fri.hel][i]);
  const pakkUt = (v) => {
    const s = { ...start }; let i = 0;
    if (fri.retning) s.ψ = v[i++]; s.yH = v[i++] * 10; if (fri.kamH) s.lnh = v[i++] / 10; if (fri.fov) s.F = v[i++];
    if (fri.pos) { s.cø = v[i++] * 2; s.cn = v[i++] * 2; }
    if (fri.hel) s.hel = v[i++] / 2;
    return s;
  };
  // Bakken under kameraet når det er flyttet (i forhold til bakken på GPS-posisjonen)
  let gKbuf = null;
  const gK = (s) => { if (!gKbuf || gKbuf[0] !== s.cø || gKbuf[1] !== s.cn) gKbuf = [s.cø, s.cn, grunn(s.cø, s.cn)]; return gKbuf[2]; };

  const projiser = (s, ø0, n0, g0) => {
    const ø = ø0 - s.cø, n = n0 - s.cn, g = s.cø || s.cn ? g0 - gK(s) : g0;
    const ψ = s.ψ * RAD, c = Math.cos(ψ), si = Math.sin(ψ);
    const x = ø * c - n * si, z = ø * si + n * c, r = Math.hypot(x, z);
    const y = g - KRUM * r * r, h = Math.exp(s.lnh);
    // Rettet bildepunkt (u, v), så helningen (samme som Perspektiv.fraRett)
    const ρ = s.hel * RAD;
    if (type === "pinhole") {
      if (z < 1) return null;
      const f = (B / 2) / Math.tan(s.F * RAD / 2), du = f * x / z, dv = f * (h - y) / z;
      if (!ρ) return [B / 2 + du, s.yH + dv];
      const c = Math.cos(ρ), si2 = Math.sin(ρ);
      return [B / 2 + du * c + dv * si2, s.yH - du * si2 + dv * c];
    }
    if (r < 1) return null;
    const θ = Math.atan2(x, z);
    const f = type === "sylinder" ? B / (s.F * RAD) : B / (2 * Math.PI);
    const v = type === "sylinder" ? s.yH + f * (h - y) / r : s.yH + f * Math.atan2(h - y, r);
    return [xC + f * θ, ρ ? v - f * Math.tan(ρ) * Math.sin(θ) : v];
  };
  const du = (a) => (omløp ? a - B * Math.round(a / B) : a);
  const ρ = (d2) => C * C * Math.log(1 + d2 / (C * C));
  const FMAKS = type === "pinhole" ? 120 : 360;
  const POS_SIGMA = 15; // m: typisk usikkerhet i GPS-posisjonen – flytting koster mer jo lenger det er
  const strafF = (s) => (s.F < 20 ? (20 - s.F) ** 2 * 100 : s.F > FMAKS ? (s.F - FMAKS) ** 2 * 100 : 0)
    + (Math.abs(s.hel) > 15 ? (Math.abs(s.hel) - 15) ** 2 * 100 : 0)
    + (s.lnh < Math.log(0.15) ? 1e4 : s.lnh > Math.log(80) ? 1e4 : 0)
    + (fri.pos ? 0.5 * C * C * ((s.cø * s.cø + s.cn * s.cn) / (POS_SIGMA * POS_SIGMA)) : 0);

  const kost = (s, detalj = null) => {
    let sum = strafF(s);
    for (const q of P) {
      const r = projiser(s, q.ø, q.n, q.g);
      const d2 = r ? du(r[0] - q.x) ** 2 + (r[1] - q.y) ** 2 : 1e6;
      sum += ρ(d2) * q.vekt;
      detalj?.push({ id: q.id, navn: q.navn, feil: Math.sqrt(d2), bilde: [q.x, q.y], kart: r });
    }
    for (const l of L) {
      const pr = l.kart.map(([ø, n, g]) => projiser(s, ø, n, g));
      let ls = 0, lm = 0;
      for (const [bx, by] of l.bilde) {
        let best = 1e6;
        for (let i = 1; i < pr.length; i++) {
          const a = pr[i - 1], b = pr[i];
          if (!a || !b) continue;
          const ax = a[0], ay = a[1], dx = b[0] - ax, dy = b[1] - ay, ll = dx * dx + dy * dy;
          let t = ll > 0 ? ((bx - ax) * dx + (by - ay) * dy) / ll : 0; t = Math.max(0, Math.min(1, t));
          const ex = du(ax + dx * t - bx), ey = ay + dy * t - by, d2 = ex * ex + ey * ey;
          if (d2 < best) best = d2;
        }
        ls += ρ(best); lm += Math.sqrt(best);
      }
      sum += ls / l.bilde.length * 4; // en linje teller som ca. fire punkter
      detalj?.push({ id: l.id, navn: l.navn, feil: lm / l.bilde.length, linje: true, kartlinje: pr });
    }
    return sum;
  };

  // Grovsøk i retning (±25°)
  let s0 = { ...start };
  if (fri.retning) {
    let best = kost(s0), bestψ = s0.ψ;
    for (let d = -25; d <= 25; d += 0.5) { const s = { ...s0, ψ: start.ψ + d }; const k = kost(s); if (k < best) { best = k; bestψ = s.ψ; } }
    s0.ψ = bestψ;
  }
  // Horisonten: grovsøk loddrett (±15 % av bildehøyden)
  {
    let best = kost(s0), bestY = s0.yH;
    for (let d = -0.15; d <= 0.15; d += 0.005) { const s = { ...s0, yH: start.yH + d * p.høyde }; const k = kost(s); if (k < best) { best = k; bestY = s.yH; } }
    s0.yH = bestY;
  }
  // Helningen: grovsøk (±8°), med horisonten søkt på nytt for hver helning
  if (fri.hel) {
    const søkY = (s) => { let b = kost(s), y = s.yH; for (let d = -0.05; d <= 0.05; d += 0.005) { const k = kost({ ...s, yH: s0.yH + d * p.høyde }); if (k < b) { b = k; y = s0.yH + d * p.høyde; } } return [b, y]; };
    let [best, bestY] = søkY(s0), bestH = s0.hel;
    for (let hh = -8; hh <= 8; hh += 0.5) { const [k, y] = søkY({ ...s0, hel: hh }); if (k < best) { best = k; bestH = hh; bestY = y; } }
    s0.hel = bestH; s0.yH = bestY;
  }
  Object.assign(start, s0);
  const steg = [fri.retning ? 1.5 : null, p.høyde * 0.01 / 10, fri.kamH ? 1.5 : null, fri.fov ? 3 : null, fri.pos ? 2 : null, fri.pos ? 2 : null, fri.hel ? 1 : null].filter((v) => v != null);
  let v = nelderMead((x) => kost(pakkUt(x)), pakk(start), steg, 1500);
  v = nelderMead((x) => kost(pakkUt(x)), v, steg.map((x) => x / 4), 900); // omstart: Nelder–Mead stopper ofte for tidlig
  const s = pakkUt(v);
  const detaljer = [];
  kost(s, detaljer);
  const rest = Math.sqrt(detaljer.reduce((a, d) => a + d.feil * d.feil, 0) / Math.max(1, detaljer.length));
  const fs = detaljer.map((d) => d.feil).sort((a, b) => a - b), median = fs.length ? fs[Math.floor((fs.length - 1) / 2)] : 0;
  // Hvor godt bestemt er løsningen? Spredning i avstand (kamerahøyde) og sideveis (retning/synsfelt).
  const avst = P.map((q) => Math.hypot(q.ø, q.n)).filter((d) => d > 1);
  const xs = [...P.map((q) => q.x), ...L.flatMap((l) => l.bilde.map((b) => b[0]))];
  const spredning = {
    avstand: avst.length ? Math.max(...avst) / Math.min(...avst) : 1,
    side: xs.length ? (Math.max(...xs) - Math.min(...xs)) / B : 0,
  };
  return { retning: ((s.ψ % 360) + 360) % 360, yH: s.yH, kamH: Math.exp(s.lnh), fov: s.F, helning: s.hel, pos: { ø: s.cø, n: s.cn }, rest, median, spredning, n: P.length, linjer: L.length, detaljer, fri };
}

/** Nelder–Mead: minimer f fra x0 med startsteg per parameter. */
function nelderMead(f, x0, steg, maks = 600) {
  const n = x0.length;
  let S = [x0.slice()];
  for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += steg[i]; S.push(x); }
  let F = S.map(f);
  for (let it = 0; it < maks; it++) {
    const o = [...S.keys()].sort((a, b) => F[a] - F[b]);
    S = o.map((i) => S[i]); F = o.map((i) => F[i]);
    if (Math.abs(F[n] - F[0]) < 1e-7 * (1 + Math.abs(F[0])) && it > 40) break;
    const c = Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i][j] / n;
    const pkt = (t) => c.map((cj, j) => cj + t * (S[n][j] - cj));
    const xr = pkt(-1), fr = f(xr);
    if (fr < F[0]) { const xe = pkt(-2), fe = f(xe); if (fe < fr) { S[n] = xe; F[n] = fe; } else { S[n] = xr; F[n] = fr; } }
    else if (fr < F[n - 1]) { S[n] = xr; F[n] = fr; }
    else {
      const xk = fr < F[n] ? pkt(-0.5) : pkt(0.5), fk = f(xk);
      if (fk < Math.min(fr, F[n])) { S[n] = xk; F[n] = fk; }
      else { for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = f(S[i]); } }
    }
  }
  let b = 0; for (let i = 1; i <= n; i++) if (F[i] < F[b]) b = i;
  return S[b];
}
