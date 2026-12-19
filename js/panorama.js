// Syr flere bilder tatt fra samme sted (kameraet dreies rundt) sammen til ett sylinderpanorama.
//
// Fremgangsmåte (alt i nettleseren, ingen eksterne biblioteker):
//  1. Hvert bilde gjøres om til gråtoner, nedskalert og «bøyd» til sylinderform (dreining blir da bare forskyvning,
//     så punktene ser like ut i begge bildene). Der finnes hjørnepunkter (Harris), og hvert punkt får en binær
//     beskrivelse av omgivelsene (BRIEF).
//  2. Punktene matches mellom alle bildepar (Hamming-avstand, forholdstest og kryssjekk).
//  3. For hvert par regnes kameraets dreining ut (ren rotasjon – kameraet står på samme sted) med RANSAC og Horns
//     kvaternionmetode. Brennvidden fra bildefila (35 mm-ekvivalent) er utgangspunkt og finjusteres, så synsfeltet
//     blir kjent nøyaktig også når kameraet ikke oppgir det.
//  4. Bildene kobles i et tre (sterkeste par først), og dreiningene justeres mot alle naboer.
//  5. Panoramaet rettes opp: aksen kameraet ble dreid rundt blir loddrett, så horisonten blir en rett linje.
//  6. Lysstyrken jevnes ut mellom bildene, og bildene projiseres inn i et sylinderpanorama med myke overganger.
// Resultatet passer rett inn i appens sylindermodell: x = xC + f·θ, y = yH + f·tan(høydevinkel), med kjent f.

import { lesBildeinfo } from "./bildeinfo.js";

const RAD = Math.PI / 180;
const TREKK_MAKS = 900;     // lengste side ved punktsøk
const RENDER_MAKS = 2000;   // lengste side på kildebildene ved sying
const UT_MAKS_B = 6144, UT_MAKS_PIKSLER = 16e6;
const STANDARD_FOV = 66;    // langs lengste side når kameraet ikke oppgir brennvidde
const PUNKTER = 1200;
const pause = () => new Promise((r) => setTimeout(r, 0));

// ------------------------------------------------------------------ inngang fra filer (nettleseren)

/** Les filene og sy dem sammen. fremdrift(tekst, andel 0–1). */
export async function syFiler(filer, { fremdrift = () => {} } = {}) {
  const bilder = [];
  for (const [k, fil] of filer.entries()) {
    fremdrift(`Leser bilde ${k + 1} av ${filer.length} …`, (k / filer.length) * 0.1);
    const info = await lesBildeinfo(fil);
    const bm = await createImageBitmap(fil, { imageOrientation: "from-image" });
    const s = Math.min(1, RENDER_MAKS / Math.max(bm.width, bm.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bm.width * s); c.height = Math.round(bm.height * s);
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(bm, 0, 0, c.width, c.height);
    bm.close?.();
    const id = g.getImageData(0, 0, c.width, c.height);
    bilder.push({ navn: fil.name, width: c.width, height: c.height, data: id.data, info, størrelse: fil.size });
    await pause();
  }
  return syBilder(bilder, { fremdrift });
}

// ------------------------------------------------------------------ hovedalgoritmen (også testbar i Node)

/**
 * bilder: [{navn, width, height, data (RGBA), info: {brennvidde35?, gps?, kamera?}}]
 * Returnerer {bredde, høyde, data, fov (grader), horisont (andel av høyden), retning (kompass midt i, eller null),
 *  gps, rapport} eller {feil}.
 */
export async function syBilder(bilder, { fremdrift = () => {} } = {}) {
  if (bilder.length < 2) return { feil: "Velg minst to bilder." };
  // Brennvidde i piksler (på bildets nåværende oppløsning)
  for (const b of bilder) {
    const diag = Math.hypot(b.width, b.height);
    b.harExif = !!b.info?.brennvidde35;
    b.f0 = b.harExif ? b.info.brennvidde35 * diag / 43.27 : (Math.max(b.width, b.height) / 2) / Math.tan(STANDARD_FOV / 2 * RAD);
    b.cx = b.width / 2; b.cy = b.height / 2;
  }

  // 1. Punkter
  for (const [k, b] of bilder.entries()) {
    fremdrift(`Finner kjennetegn i bilde ${k + 1} av ${bilder.length} …`, 0.1 + 0.25 * k / bilder.length);
    Object.assign(b, finnPunkter(b));
    await pause();
  }

  // 2.–3. Par
  const par = [];
  const nPar = bilder.length * (bilder.length - 1) / 2;
  for (let i = 0, t = 0; i < bilder.length; i++) {
    for (let j = i + 1; j < bilder.length; j++, t++) {
      fremdrift(`Sammenligner bildene (${t + 1} av ${nPar}) …`, 0.35 + 0.25 * t / nPar);
      const m = match(bilder[i], bilder[j]);
      if (m.length >= 12) {
        const A = m.map(([a]) => [bilder[i].px[a * 2], bilder[i].px[a * 2 + 1]]);
        const B = m.map(([, b]) => [bilder[j].px[b * 2], bilder[j].px[b * 2 + 1]]);
        par.push({ i, j, A, B });
      }
      await pause();
    }
  }
  // Grov rotasjon med romslig terskel (brennvidden kan være unøyaktig)
  for (const q of par) Object.assign(q, ransac(q, bilder, 1, 12));
  const gode = par.filter((q) => q.inn.length >= 8 && troverdig(q.R));
  if (!gode.length) return { feil: "Fant ingen bilder som overlapper. Ta bildene fra samme sted, og la hvert bilde overlappe det forrige med omtrent en tredjedel." };

  // Brennvidden finjusteres (felles skalering k for alle bildene)
  fremdrift("Finner kameraets synsfelt …", 0.62);
  await pause();
  const exif = bilder.every((b) => b.harExif);
  const k = finnBrennvidde(gode, bilder, exif ? [0.88, 1.12] : [0.6, 1.6]);
  for (const b of bilder) b.f = b.f0 * k;

  // Endelig rotasjon per par
  for (const q of par) Object.assign(q, ransac(q, bilder, k, 3));
  const kanter = par.filter((q) => q.inn.length >= 8 && troverdig(q.R)).sort((a, b) => b.inn.length - a.inn.length);

  // 4. Tre fra roten (bildet med flest gode naboer)
  const vekt = bilder.map((_, i) => kanter.filter((q) => q.i === i || q.j === i).reduce((s, q) => s + q.inn.length, 0));
  const rot = vekt.indexOf(Math.max(...vekt));
  const R = bilder.map(() => null);
  R[rot] = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let endret = true;
  while (endret) {
    endret = false;
    for (const q of kanter) {
      // q.R: stråle i bilde j -> stråle i bilde i
      if (R[q.i] && !R[q.j]) { R[q.j] = mulM(R[q.i], q.R); endret = true; }
      else if (R[q.j] && !R[q.i]) { R[q.i] = mulM(R[q.j], trans(q.R)); endret = true; }
    }
  }
  const med = bilder.map((_, i) => !!R[i]);
  // Juster hver dreining mot alle naboene (lukker også runden i 360°-panorama)
  for (let it = 0; it < 6; it++) {
    for (let j = 0; j < bilder.length; j++) {
      if (j === rot || !med[j]) continue;
      const a = [], b = [];
      for (const q of kanter) {
        if (q.i !== j && q.j !== j) continue;
        const annen = q.i === j ? q.j : q.i;
        if (!med[annen]) continue;
        for (const n of q.inn) {
          const [pj, pa] = q.i === j ? [q.A[n], q.B[n]] : [q.B[n], q.A[n]];
          a.push(stråle(bilder[j], pj));
          b.push(mulV(R[annen], stråle(bilder[annen], pa)));
        }
      }
      if (a.length >= 3) R[j] = horn(a, b);
    }
  }
  const brukt = bilder.map((b, i) => ({ b, i })).filter((o) => med[o.i]);
  const utelatt = bilder.filter((_, i) => !med[i]).map((b) => b.navn);
  if (brukt.length < 2) return { feil: "Bildene overlapper for lite til å sys sammen." };

  // 5. Rett opp: loddrett akse
  fremdrift("Retter opp horisonten …", 0.68);
  await pause();
  const F = brukt.map(({ i }) => mulV(R[i], [0, 0, 1]));
  const O = brukt.map(({ i }) => mulV(R[i], [0, -1, 0]));
  const sumO = norm(O.reduce((s, v) => add(s, v), [0, 0, 0]));
  let opp = sumO;
  if (brukt.length >= 3) {
    // Kameraets synsretninger ligger på en sirkel rundt aksen det ble dreid om (også når det holdes litt opp eller
    // ned). Normalen til sirkelens plan (minste egenvektor av den sentrerte spredningen) er den loddrette aksen.
    const m = scale(F.reduce((s, v) => add(s, v), [0, 0, 0]), 1 / F.length);
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const f0 of F) { const f = sub(f0, m); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r][c] += f[r] * f[c]; }
    const e = jacobi(C), rek = [0, 1, 2].sort((a, b) => e.val[a] - e.val[b]);
    const n = [0, 1, 2].map((r) => e.vec[r][rek[0]]);
    // Bare når buen er tydelig (bildene spredt nok sideveis) og aksen ikke er urimelig skrå
    if (e.val[rek[1]] / Math.max(1e-12, e.val[rek[2]]) > 0.01 && Math.abs(dot(n, sumO)) > Math.cos(25 * RAD)) opp = dot(n, sumO) < 0 ? scale(n, -1) : n;
  }
  const Yd = scale(opp, -1);
  let Z0 = sub(F.reduce((s, v) => add(s, v), [0, 0, 0]), scale(opp, dot(F.reduce((s, v) => add(s, v), [0, 0, 0]), opp)));
  if (Math.hypot(...Z0) < 1e-6) Z0 = sub(F[0], scale(opp, dot(F[0], opp)));
  Z0 = norm(Z0);
  const X0 = cross(Yd, Z0);

  // Dekning rundt: 0,5°-bøtter
  const N = 720, dekket = new Uint8Array(N);
  const vinkelX = (d, X, Z) => Math.atan2(dot(d, X), dot(d, Z));
  for (const { b, i } of brukt) {
    const kant = kantpunkter(b, 24).map((p) => vinkelX(mulV(R[i], stråle(b, p)), X0, Z0));
    const c = vinkelX(F[brukt.findIndex((o) => o.i === i)], X0, Z0);
    let lo = 0, hi = 0;
    for (const v of kant) { const d = vinkelDiff(v, c); lo = Math.min(lo, d); hi = Math.max(hi, d); }
    for (let a = lo; a <= hi; a += Math.PI / N) dekket[((Math.floor((c + a) / (2 * Math.PI) * N) % N) + N) % N] = 1;
  }
  let full = dekket.every(Boolean), A, midt;
  if (full) { A = 2 * Math.PI; midt = vinkelX(mulV(R[rot], [0, 0, 1]), X0, Z0); }
  else {
    // Største hull -> resten er panoramaet
    let best = 0, bestStart = 0;
    for (let s = 0; s < N; s++) {
      if (dekket[s] || !dekket[(s - 1 + N) % N]) continue;
      let l = 0; while (l < N && !dekket[(s + l) % N]) l++;
      if (l > best) { best = l; bestStart = s; }
    }
    A = (N - best) / N * 2 * Math.PI;
    midt = ((bestStart + best + (N - best) / 2) / N) * 2 * Math.PI;
  }
  const Z = norm(add(scale(Z0, Math.cos(midt)), scale(X0, Math.sin(midt))));
  const X = cross(Yd, Z);

  // Loddrett utsnitt: der alle bildene har innhold
  const hh = (d) => dot(d, Yd) / Math.hypot(dot(d, X), dot(d, Z));
  const topper = [], bunner = [];
  for (const { b, i } of brukt) {
    const t = [], u = [];
    for (let s = 0; s <= 24; s++) {
      const x = b.width * s / 24;
      t.push(hh(mulV(R[i], stråle(b, [x, 0]))));
      u.push(hh(mulV(R[i], stråle(b, [x, b.height]))));
    }
    topper.push(Math.max(...t)); bunner.push(Math.min(...u));
  }
  let topp = Math.max(...topper), bunn = Math.min(...bunner);
  const typisk = median(brukt.map(({ b }) => b.height / b.f));
  if (bunn - topp < 0.5 * typisk) { topp = median(topper); bunn = median(bunner); }
  if (bunn <= topp) return { feil: "Bildene ligger for ulikt i høyden (holdt for skjevt) til å sys sammen." };

  // Størrelse på panoramaet
  let fUt = median(brukt.map(({ b }) => b.f));
  let W = Math.round(A * fUt), H = Math.round((bunn - topp) * fUt);
  const s = Math.min(1, UT_MAKS_B / W, Math.sqrt(UT_MAKS_PIKSLER / (W * H)));
  fUt *= s; W = Math.round(A * fUt); H = Math.round((bunn - topp) * fUt);
  const θ0 = -A / 2;

  // 6. Lysstyrke
  fremdrift("Jevner ut lysstyrken …", 0.72);
  await pause();
  const kam = brukt.map(({ b, i }) => ({ b, Rt: trans(R[i]) }));
  const gain = lysstyrke(kam, { X, Yd, Z, θ0, topp, A, H: bunn - topp });

  // Sying
  const ut = new Uint8ClampedArray(W * H * 4);
  for (let v = 0; v < H; v++) {
    const h = topp + v / fUt;
    for (let u = 0; u < W; u++) {
      const θ = θ0 + u / fUt, sθ = Math.sin(θ), cθ = Math.cos(θ);
      const dx = X[0] * sθ + Yd[0] * h + Z[0] * cθ, dy = X[1] * sθ + Yd[1] * h + Z[1] * cθ, dz = X[2] * sθ + Yd[2] * h + Z[2] * cθ;
      let sr = 0, sg = 0, sb = 0, sw = 0;
      for (let k2 = 0; k2 < kam.length; k2++) {
        const { b, Rt } = kam[k2];
        const cz = Rt[6] * dx + Rt[7] * dy + Rt[8] * dz;
        if (cz <= 0) continue;
        const px = b.cx + b.f * (Rt[0] * dx + Rt[1] * dy + Rt[2] * dz) / cz;
        const py = b.cy + b.f * (Rt[3] * dx + Rt[4] * dy + Rt[5] * dz) / cz;
        if (px < 0 || py < 0 || px > b.width - 1.001 || py > b.height - 1.001) continue;
        const w = (Math.min(px, b.width - 1 - px) + 1) * (Math.min(py, b.height - 1 - py) + 1);
        const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, o = (y0 * b.width + x0) * 4, o2 = o + b.width * 4, d = b.data;
        const g = gain[k2] * w;
        for (let c = 0; c < 3; c++) {
          const val = (d[o + c] * (1 - fx) + d[o + 4 + c] * fx) * (1 - fy) + (d[o2 + c] * (1 - fx) + d[o2 + 4 + c] * fx) * fy;
          if (c === 0) sr += val * g; else if (c === 1) sg += val * g; else sb += val * g;
        }
        sw += w;
      }
      const o = (v * W + u) * 4;
      if (sw > 0) { ut[o] = sr / sw; ut[o + 1] = sg / sw; ut[o + 2] = sb / sw; ut[o + 3] = 255; }
      else { ut[o] = ut[o + 1] = ut[o + 2] = 0; ut[o + 3] = 255; }
    }
    if (v % 40 === 0) { fremdrift("Syr panoramaet …", 0.75 + 0.25 * v / H); await pause(); }
  }

  // Kompass og GPS fra bildene
  let retning = null, gps = null;
  for (const { b, i } of brukt) {
    if (!gps && b.info?.gps) gps = { lat: b.info.gps.lat, lon: b.info.gps.lon };
    if (retning == null && typeof b.info?.gps?.retning === "number") {
      const θi = vinkelX(mulV(R[i], [0, 0, 1]), X, Z);
      retning = ((b.info.gps.retning - θi / RAD) % 360 + 360) % 360;
    }
  }
  const fovEnkelt = 2 * Math.atan(Math.max(bilder[0].width, bilder[0].height) / 2 / bilder[0].f) / RAD;
  const kamera = bilder.find((b) => b.info?.kamera)?.info.kamera ?? null;
  return {
    bredde: W, høyde: H, data: ut,
    fov: A / RAD, horisont: -topp / (bunn - topp), retning, gps,
    rapport: { brukt: brukt.map(({ b }) => b.navn), utelatt, fovEnkelt, exif, k, kamera, full,
      par: par.map((q) => ({ i: q.i, j: q.j, treff: q.A.length, inn: q.inn.length })), punkter: bilder.map((b) => b.antall) },
  };
}

// ------------------------------------------------------------------ punkter og beskrivelser

/** Gråtone, nedskalert og bøyd til sylinderform; Harris-hjørner og BRIEF-beskrivelser. */
function finnPunkter(b) {
  const sk = Math.min(1, TREKK_MAKS / Math.max(b.width, b.height));
  const w = Math.round(b.width * sk), h = Math.round(b.height * sk);
  // Gråtone i redusert oppløsning (snitt over blokker)
  const grå = new Float32Array(w * h), d = b.data;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y / sk), y1 = Math.max(y0 + 1, Math.floor((y + 1) / sk));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x / sk), x1 = Math.max(x0 + 1, Math.floor((x + 1) / sk));
      let s = 0, n = 0;
      for (let yy = y0; yy < Math.min(y1, b.height); yy++) for (let xx = x0; xx < Math.min(x1, b.width); xx++) {
        const o = (yy * b.width + xx) * 4; s += 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]; n++;
      }
      grå[y * w + x] = s / Math.max(1, n) / 255;
    }
  }
  // Sylinderform (samme størrelse): u,v -> θ = (u-cx)/f, h = (v-cy)/f -> x = cx + f·tanθ, y = cy + f·h/cosθ
  const f = b.f0 * sk, cx = w / 2, cy = h / 2;
  const syl = new Float32Array(w * h).fill(-1);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const θ = (u - cx) / f, hh = (v - cy) / f;
    if (Math.abs(θ) >= Math.PI / 2 - 0.01) continue;
    const x = cx + f * Math.tan(θ), y = cy + f * hh / Math.cos(θ);
    if (x < 0 || y < 0 || x > w - 1.001 || y > h - 1.001) continue;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, o = y0 * w + x0;
    syl[v * w + u] = (grå[o] * (1 - fx) + grå[o + 1] * fx) * (1 - fy) + (grå[o + w] * (1 - fx) + grå[o + w + 1] * fx) * fy;
  }
  const gyldig = (i) => syl[i] >= 0;
  const img = syl.map((v) => (v < 0 ? 0 : v));
  // Harris
  const Ixx = new Float32Array(w * h), Iyy = new Float32Array(w * h), Ixy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!gyldig(i - 1) || !gyldig(i + 1) || !gyldig(i - w) || !gyldig(i + w)) continue;
    const gx = (img[i + 1] - img[i - 1]) / 2, gy = (img[i + w] - img[i - w]) / 2;
    Ixx[i] = gx * gx; Iyy[i] = gy * gy; Ixy[i] = gx * gy;
  }
  for (const a of [Ixx, Iyy, Ixy]) { boks(a, w, h, 2); boks(a, w, h, 1); }
  const Rh = new Float32Array(w * h);
  let maksR = 0;
  for (let i = 0; i < w * h; i++) { const tr = Ixx[i] + Iyy[i]; Rh[i] = Ixx[i] * Iyy[i] - Ixy[i] * Ixy[i] - 0.04 * tr * tr; if (Rh[i] > maksR) maksR = Rh[i]; }
  // Glattet bilde for BRIEF
  const glatt = img.slice(); boks(glatt, w, h, 2); boks(glatt, w, h, 2);
  // Lokale maksima, fordelt i et rutenett
  const KANT = 18, RX = 12, RY = 9, perRute = Math.ceil(PUNKTER / (RX * RY)), terskel = maksR * 1e-5;
  const ruter = Array.from({ length: RX * RY }, () => []);
  for (let y = KANT; y < h - KANT; y++) for (let x = KANT; x < w - KANT; x++) {
    const i = y * w + x, r = Rh[i];
    if (r <= terskel || !gyldig(i)) continue;
    let maks = true;
    for (let dy = -3; dy <= 3 && maks; dy++) for (let dx = -3; dx <= 3; dx++) if ((dx || dy) && Rh[i + dy * w + dx] > r) { maks = false; break; }
    if (!maks) continue;
    // Hele beskrivelsesområdet må ligge i gyldig del av sylinderbildet
    if (!gyldig(i - 15 * w - 15) || !gyldig(i - 15 * w + 15) || !gyldig(i + 15 * w - 15) || !gyldig(i + 15 * w + 15)) continue;
    ruter[Math.min(RY - 1, Math.floor(y / h * RY)) * RX + Math.min(RX - 1, Math.floor(x / w * RX))].push([r, x, y]);
  }
  const valgt = [];
  for (const r of ruter) { r.sort((a, c) => c[0] - a[0]); valgt.push(...r.slice(0, perRute)); }
  const n = valgt.length, desk = new Uint32Array(n * 8), px = new Float32Array(n * 2);
  valgt.forEach(([, x, y], k) => {
    for (let bit = 0; bit < 256; bit++) {
      const [ax, ay, bx, by] = MØNSTER[bit];
      if (glatt[(y + ay) * w + x + ax] < glatt[(y + by) * w + x + bx]) desk[k * 8 + (bit >> 5)] |= 1 << (bit & 31);
    }
    // Tilbake til piksel i originalbildet (full oppløsning)
    const θ = (x - cx) / f, hh = (y - cy) / f;
    px[k * 2] = (cx + f * Math.tan(θ)) / sk;
    px[k * 2 + 1] = (cy + f * hh / Math.cos(θ)) / sk;
  });
  return { desk, px, antall: n };
}

/** Boksglatting (separabel) på stedet. */
function boks(a, w, h, r) {
  const t = new Float32Array(a.length);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += a[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      t[y * w + x] = s / (2 * r + 1);
      s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      a[y * w + x] = s / (2 * r + 1);
      s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x];
    }
  }
}

// Fast BRIEF-mønster (256 par innenfor ±13 piksler)
const MØNSTER = (() => {
  let s = 0x9e3779b9;
  const rnd = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = () => { let v; do { v = Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()) * 5.5; } while (Math.abs(v) > 13); return Math.round(v); };
  return Array.from({ length: 256 }, () => [g(), g(), g(), g()]);
})();

function popcnt(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }

/** Beste treff fra a til b: [indeks, avstand, nest beste]. */
function besteTreff(a, b) {
  const ut = new Int32Array(a.antall), d1 = new Uint16Array(a.antall), d2 = new Uint16Array(a.antall);
  for (let i = 0; i < a.antall; i++) {
    let b1 = 999, b2 = 999, bi = -1;
    const o = i * 8;
    for (let j = 0; j < b.antall; j++) {
      const p = j * 8;
      let d = 0;
      for (let k = 0; k < 8 && d < b2; k++) d += popcnt(a.desk[o + k] ^ b.desk[p + k]);
      if (d < b1) { b2 = b1; b1 = d; bi = j; } else if (d < b2) b2 = d;
    }
    ut[i] = bi; d1[i] = b1; d2[i] = b2;
  }
  return { ut, d1, d2 };
}

/** Match punktene i to bilder: forholdstest og kryssjekk. Returnerer [[ia, ib], …]. */
function match(a, b) {
  const ab = besteTreff(a, b), ba = besteTreff(b, a), ut = [];
  for (let i = 0; i < a.antall; i++) {
    const j = ab.ut[i];
    if (j < 0 || ba.ut[j] !== i) continue;
    if (ab.d1[i] > 80 || ab.d1[i] > 0.85 * ab.d2[i]) continue;
    ut.push([i, j]);
  }
  return ut;
}

// ------------------------------------------------------------------ geometri

/** Enhetsstråle i kameraets koordinater (x høyre, y ned, z fram) for piksel p. */
function stråle(b, p, f = b.f ?? b.f0) { return norm([p[0] - b.cx, p[1] - b.cy, f]); }

/** RANSAC for ren rotasjon mellom bilde i (A) og j (B). R: stråle i j -> stråle i i. terskel i piksler. */
function ransac(q, bilder, k, terskel) {
  const bi = bilder[q.i], bj = bilder[q.j];
  const a = q.B.map((p) => stråle(bj, p, bj.f0 * k)), b = q.A.map((p) => stråle(bi, p, bi.f0 * k));
  const fM = (bi.f0 + bj.f0) / 2 * k, cosT = Math.cos(terskel / fM), n = a.length;
  let best = [], bestR = null;
  let s = 12345;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  for (let it = 0; it < 400; it++) {
    const x = Math.floor(rnd() * n); let y = Math.floor(rnd() * n);
    if (y === x) y = (y + 1) % n;
    // To punkter som ligger for tett gir dårlig bestemt rotasjon
    if (dot(a[x], a[y]) > Math.cos(0.02)) continue;
    const R = horn([a[x], a[y]], [b[x], b[y]]);
    const inn = [];
    for (let m = 0; m < n; m++) if (dot(mulV(R, a[m]), b[m]) > cosT) inn.push(m);
    if (inn.length > best.length) { best = inn; bestR = R; }
  }
  for (let r = 0; r < 2 && best.length >= 3; r++) {
    bestR = horn(best.map((m) => a[m]), best.map((m) => b[m]));
    best = []; for (let m = 0; m < n; m++) if (dot(mulV(bestR, a[m]), b[m]) > cosT) best.push(m);
  }
  return { inn: best, R: bestR };
}

/** Kameraet dreies mest sideveis: rull under 20° og forskjell i opp/ned-vinkel under 30° mellom to bilder. */
function troverdig(R) {
  if (!R) return false;
  const opp = mulV(R, [0, -1, 0]);
  return opp[1] < -Math.cos(30 * RAD);
}

/** Felles skalering av brennvidden som gir minst avvik over alle par. */
function finnBrennvidde(par, bilder, [lo, hi]) {
  const kost = (k) => {
    let sum = 0;
    for (const q of par) {
      const bi = bilder[q.i], bj = bilder[q.j];
      const a = q.inn.map((m) => stråle(bj, q.B[m], bj.f0 * k)), b = q.inn.map((m) => stråle(bi, q.A[m], bi.f0 * k));
      const R = horn(a, b), f = (bi.f0 + bj.f0) / 2 * k;
      for (let m = 0; m < a.length; m++) {
        const v = Math.acos(Math.min(1, dot(mulV(R, a[m]), b[m]))) * f;
        sum += Math.min(v * v, 100);
      }
    }
    return sum;
  };
  let bestK = 1, best = kost(1);
  for (let k = lo; k <= hi + 1e-9; k += 0.02) { const c = kost(k); if (c < best) { best = c; bestK = k; } }
  for (let k = bestK - 0.02; k <= bestK + 0.02; k += 0.002) { const c = kost(k); if (c < best) { best = c; bestK = k; } }
  return bestK;
}

/** Lysstyrke: forsterkning per bilde (Brown & Lowe) ut fra overlappene i et lite prøvepanorama. */
function lysstyrke(kam, { X, Yd, Z, θ0, topp, A, H }) {
  const n = kam.length, W = 400, Hp = Math.max(20, Math.round(400 * H / A));
  const I = Array.from({ length: n }, () => new Float64Array(n)), Nn = Array.from({ length: n }, () => new Float64Array(n));
  const verdi = new Float64Array(n), har = new Uint8Array(n);
  for (let v = 0; v < Hp; v++) for (let u = 0; u < W; u++) {
    const θ = θ0 + A * u / W, h = topp + H * v / Hp, sθ = Math.sin(θ), cθ = Math.cos(θ);
    const d = [X[0] * sθ + Yd[0] * h + Z[0] * cθ, X[1] * sθ + Yd[1] * h + Z[1] * cθ, X[2] * sθ + Yd[2] * h + Z[2] * cθ];
    har.fill(0);
    for (let k = 0; k < n; k++) {
      const { b, Rt } = kam[k], c = mulV(Rt, d);
      if (c[2] <= 0) continue;
      const px = Math.round(b.cx + b.f * c[0] / c[2]), py = Math.round(b.cy + b.f * c[1] / c[2]);
      if (px < 0 || py < 0 || px >= b.width || py >= b.height) continue;
      const o = (py * b.width + px) * 4;
      verdi[k] = 0.299 * b.data[o] + 0.587 * b.data[o + 1] + 0.114 * b.data[o + 2]; har[k] = 1;
    }
    for (let i = 0; i < n; i++) if (har[i]) for (let j = 0; j < n; j++) if (j !== i && har[j]) { I[i][j] += verdi[i]; Nn[i][j]++; }
  }
  // Minimer Σ N_ij [(g_i·Ī_ij − g_j·Ī_ji)²/σN² + (1 − g_i)²/σg²]
  const σN = 10, σg = 0.1, M = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i === j || !Nn[i][j]) continue;
    const N = Nn[i][j], Iij = I[i][j] / N, Iji = I[j][i] / Math.max(1, Nn[j][i]);
    M[i][i] += N * (Iij * Iij / σN ** 2 + 1 / σg ** 2);
    M[i][j] -= N * Iij * Iji / σN ** 2;
    M[i][n] += N / σg ** 2;
  }
  for (let i = 0; i < n; i++) if (!M[i][i]) { M[i][i] = 1; M[i][n] = 1; }
  const g = løs(M);
  return g.map((x) => (Number.isFinite(x) && x > 0.3 && x < 3 ? x : 1));
}

/** Gauss-eliminasjon på utvidet matrise (n × n+1). */
function løs(M) {
  const n = M.length;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c || !M[c][c]) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return Array.from({ length: n }, (_, i) => M[i][n] / M[i][i]);
}

/** Horns metode: rotasjon R som minimerer Σ|b − R·a|². */
export function horn(a, b) {
  let Sxx = 0, Sxy = 0, Sxz = 0, Syx = 0, Syy = 0, Syz = 0, Szx = 0, Szy = 0, Szz = 0;
  for (let i = 0; i < a.length; i++) {
    const [ax, ay, az] = a[i], [bx, by, bz] = b[i];
    Sxx += ax * bx; Sxy += ax * by; Sxz += ax * bz;
    Syx += ay * bx; Syy += ay * by; Syz += ay * bz;
    Szx += az * bx; Szy += az * by; Szz += az * bz;
  }
  const N = [
    [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx],
    [Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
    [Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
    [Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz],
  ];
  const e = jacobi(N);
  let m = 0; for (let i = 1; i < 4; i++) if (e.val[i] > e.val[m]) m = i;
  const [w, x, y, z] = [0, 1, 2, 3].map((r) => e.vec[r][m]);
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}

/** Jacobis metode for symmetrisk matrise. Egenvektor nr. i er kolonne i i vec. */
export function jacobi(A0) {
  const n = A0.length, a = A0.map((r) => r.slice()), v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sveip = 0; sveip < 60; sveip++) {
    let av = 0; for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) av += a[p][q] ** 2;
    if (av < 1e-22) break;
    for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-30) continue;
      const θ = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = (θ >= 0 ? 1 : -1) / (Math.abs(θ) + Math.sqrt(θ * θ + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const kp = a[k][p], kq = a[k][q]; a[k][p] = c * kp - s * kq; a[k][q] = s * kp + c * kq; }
      for (let k = 0; k < n; k++) { const pk = a[p][k], qk = a[q][k]; a[p][k] = c * pk - s * qk; a[q][k] = s * pk + c * qk; }
      for (let k = 0; k < n; k++) { const kp = v[k][p], kq = v[k][q]; v[k][p] = c * kp - s * kq; v[k][q] = s * kp + c * kq; }
    }
  }
  return { val: a.map((r, i) => r[i]), vec: v };
}

function kantpunkter(b, n) {
  const ut = [];
  for (let s = 0; s <= n; s++) { const t = s / n; ut.push([0, b.height * t], [b.width, b.height * t], [b.width * t, 0], [b.width * t, b.height]); }
  return ut;
}
const vinkelDiff = (a, b) => { let d = a - b; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); return d; };
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mulV = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const trans = (R) => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
const mulM = (A, B) => {
  const C = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return C;
};

// ------------------------------------------------------------------ lagre som JPEG med panoramadata (XMP)

/**
 * JPEG av panoramaet med XMP (GPano + MGOY), så appen kjenner igjen synsfelt, horisont, kompass og GPS når fila
 * lastes opp igjen. Returnerer en Blob.
 */
export async function panoramaSomJpeg(lerret, r) {
  const blob = await new Promise((ok) => lerret.toBlob(ok, "image/jpeg", 0.92));
  const full = Math.round(lerret.width * 360 / r.fov), fullH = Math.round(full / 2);
  const attr = {
    "GPano:ProjectionType": "cylindrical",
    "GPano:FullPanoWidthPixels": full, "GPano:FullPanoHeightPixels": fullH,
    "GPano:CroppedAreaImageWidthPixels": lerret.width, "GPano:CroppedAreaImageHeightPixels": lerret.height,
    "GPano:CroppedAreaLeftPixels": Math.round((full - lerret.width) / 2), "GPano:CroppedAreaTopPixels": 0,
    "MGOY:Synsfelt": r.fov.toFixed(3), "MGOY:Horisont": r.horisont.toFixed(5),
  };
  if (r.retning != null) attr["GPano:PoseHeadingDegrees"] = r.retning.toFixed(2);
  if (r.gps) { attr["MGOY:Lat"] = r.gps.lat.toFixed(7); attr["MGOY:Lon"] = r.gps.lon.toFixed(7); }
  const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`
    + `<rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" xmlns:MGOY="https://heeyjaay.github.io/mgoy/ns/1.0/" `
    + Object.entries(attr).map(([k, v]) => `${k}="${v}"`).join(" ") + `/></rdf:RDF></x:xmpmeta>`;
  const hode = new TextEncoder().encode("http://ns.adobe.com/xap/1.0/\0"), kropp = new TextEncoder().encode(xmp);
  const len = 2 + hode.length + kropp.length;
  const seg = new Uint8Array(2 + len);
  seg[0] = 0xff; seg[1] = 0xe1; seg[2] = len >> 8; seg[3] = len & 0xff;
  seg.set(hode, 4); seg.set(kropp, 4 + hode.length);
  const jpg = new Uint8Array(await blob.arrayBuffer());
  return new Blob([jpg.slice(0, 2), seg, jpg.slice(2)], { type: "image/jpeg" });
}
