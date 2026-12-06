// Gjør om Wavefront OBJ-modeller av våpnene til et kompakt format som appen laster med WebGL.
// Bruk: node tools/obj-til-modell.mjs <modell-id> [<modell-id> …]     (f.eks. mg42, hk416, eller "alle")
// Lager <ut>.json (beskrivelse), <ut>.bin (posisjoner, normaler, materialer, indekser, ev. UV) og ev. en
// tekstur (<ut>.png).
//
// Koordinater ut: meter, origo i munningen på løpets akse, x høyre (sett bakfra), y opp, z framover
// langs løpet – samme akser som resten av simulatoren. Hver kildemodell har egne akser og enheter,
// beskrevet i MODELLER under. Leser fila linje for linje, så store OBJ-filer (50+ MB) går fint.
//
// Materialkoder (se modell3d.js): 0 stål, 1 plast, 6 tekstur, 7 glass (linse).
import { createReadStream, readFileSync } from "node:fs";
import { writeFile, mkdir } from "node:fs/promises";
import { createInterface } from "node:readline";
import { dirname } from "node:path";
import { deflateSync, inflateSync } from "node:zlib";

const MODELLER = {
  // MG42 (3ds Max, høyrehendt, y opp, munningen mot +z). Akse og munning målt i modellen,
  // lengden skalert til virkelig totallengde 1,22 m.
  mg42: {
    kilde: "assets/modeller/mg42/kilde/Mg42.obj", ut: "assets/modeller/mg42/mg42",
    skala: 1.22 / 8956.14, framover: "+z", akse: { x: -469.5, y: 1739 }, munning: 4615.85,
    plast: ["MG42pad", "MG42grip"],
  },
  // M240B (Blender-eksport av spillmodell, meter, y opp, munningen mot +z). Fila har mange varianter
  // og detaljnivåer; «1.002» er standard M240B med kolbe og utfelt tobeinsstøtte i høyeste detaljnivå.
  m240: {
    kilde: "assets/modeller/m240/kilde/cha_m240_complete.obj", ut: "assets/modeller/m240/m240",
    grupper: ["1.002_Cylinder.030"], skala: 1, framover: "+z",
    fjernBånd: { z: [-0.82, -0.5] }, // det faste båndet i modellen – appen tegner et animert bånd selv
  },
  // M249 (3ds Max, centimeter, y opp, munningen mot −z). Ingen normaler i fila – regnes ut.
  // Svært detaljert (340 000 flater), så den forenkles med et rutenett på 1,5 mm.
  m249: {
    kilde: "assets/modeller/m249/kilde/m249_hp.obj", ut: "assets/modeller/m249/m249",
    skala: 0.01, framover: "-z", rutenett: 0.0015,
    fjernBånd: { z: [-0.8, -0.45] },
  },
  // HK416 (Maya, y opp, munningen mot +z). Enhetene stemmer ikke med «centimeters» i fila, så den
  // skaleres til virkelig lengde (14,5"-pipe, kolbe ute: ca. 0,87 m). Klappsiktene er fjernet; et
  // rødpunktsikte (scope05) er montert på skinna over kassen. Basisfargen tas fra teksturen.
  hk416: {
    kilde: "assets/modeller/hk416/kilde/hk_416.obj", ut: "assets/modeller/hk416/hk416",
    lengde: 0.87, framover: "+z", utelat: ["hk_416 hk_416_sights"],
    tekstur: { fil: "assets/modeller/hk416/kilde/hk_416_basecolor.tga", ut: "assets/modeller/hk416/hk416.png", krymp: 2 },
    tillegg: [{
      navn: "rødpunkt", kilde: "assets/modeller/optikk/kilde/scope05.obj", skala: 0.01, framover: "+z",
      fot: [0, 22.4, 4], // skinna over kassen (kildekoordinater i HK416-modellen)
      sikteAkse: [0, 4.06], // rørets akse i optikkmodellen (x, y) – symmetrisk tverrsnitt, målt på innsiden
      fjernInnenfor: 1.8, // linser og indre ringer (alt innenfor 1,8 cm fra aksen) – så man ser rett gjennom
    }],
  },
  // HK417A1 (Blender, y opp, munningen mot −x). Med demper, kikkertsikte og tobeinsstøtte. Skaleres til
  // ca. 1,12 m med demper. Løse patroner/hylser i modellen fjernes; støttebena felles ned.
  hk417: {
    kilde: "assets/modeller/hk417/kilde/hk417a1_parts.obj", ut: "assets/modeller/hk417/hk417",
    lengde: 1.12, framover: "-x", utelat: ["hk417a1_empty_shell", "hk417a1_bullet"],
    materialer: { lense: 7 },
    roter: {
      hk417a1_bipod_leg_L: { akse: "z", grader: 82, pivot: [-11.15, 0.68, 0.45], spre: [0, 0, 0.55] },
      hk417a1_bipod_leg_R: { akse: "z", grader: 82, pivot: [-11.15, 0.68, -0.45], spre: [0, 0, -0.55] },
    },
    sikte: { gruppe: "hk417a1_scope" },
  },
  // Barrett M82A1 (Blender, meter, y opp, munningen mot +x). Tobeinsstøtta er felt ut. Den løse patronen
  // i modellen fjernes. Teksturen har bare påskrifter på svart, så den brukes ikke; modellen er svært
  // detaljert (455 000 trekanter) og forenkles med et rutenett på 2 mm.
  m82: {
    kilde: "assets/modeller/m82/kilde/Barrett_M82A1.obj", ut: "assets/modeller/m82/m82",
    skala: 1, framover: "+x", utelat: [".50_BMG_bullet_Circle.044", ".50_BMG_hull_Circle.002"],
    materialer: { "Scope_glass_Circle.089": 7 }, rutenett: 0.002,
    plast: ["Recoil_pad_Plane.021", "Pistol_grip_Cube.009", "Rear_hand_grip_Plane"],
    sikte: { gruppe: "Scope_base_Circle.049" },
  },
  // Carl Gustaf M2 (Maya, centimeter, y opp, munningen mot +z). Kikkertsiktet på venstre side har egen
  // tekstur; de to teksturene legges side om side i ett bilde (UV skaleres).
  cg: {
    kilde: "assets/modeller/cg/kilde/CarlGustafM2.obj", ut: "assets/modeller/cg/cg",
    skala: 0.01, framover: "+z", materialer: { "CGM2_ScopeBase CGM2_ScopeGlass01": 7, "CGM2_ScopeBase CGM2_ScopeGlass02": 7 },
    tekstur: { ut: "assets/modeller/cg/cg.png", størrelse: 1024, deler: [
      { fil: "assets/modeller/cg/kilde/CGM2_BaseColor.png" },
      { fil: "assets/modeller/cg/kilde/CGM2Scope_BaseColor.png", grupper: (g) => g.startsWith("CGM2_Scope") },
    ] },
    sikte: { gruppe: "CGM2_ScopeBase" },
  },
  // 84 mm-ammunisjon til Carl Gustaf (Maya, centimeter, munningen/spissen mot +z). Én modell per type,
  // brukt til bildene i ammovalget.
  ...Object.fromEntries([
    ["heat751", ["Cal_84mm_HEAT751"]],
    ["hedp502", ["Cal_84mm_HEDP502", "Cal_84mm_HEDP502Warhead"]],
    ["he441", ["Cal_84mm_HE441B", "Cal_84mm_HE441B Cal_84mm_HE441BTop", "Cal_84mm_HE441BWarhead"]],
    ["smoke469", ["Cal_84mm_SMOKE469C", "Cal_84mm_SMOKE469CWarhead"]],
    ["illum545", ["Cal_84mm_ILLUM545C", "Cal_84mm_ILLUM545C Cal_84mm_ILLUM545CTop", "Cal_84mm_ILLUM545CWarhead"]],
  ].map(([id, grupper]) => [`ammo_${id}`, {
    kilde: "assets/modeller/cg/kilde/Ammo_M84mm.obj", ut: `assets/modeller/cg/ammo_${id}`, grupper,
    skala: 0.01, framover: "+z",
    tekstur: { ut: "assets/modeller/cg/ammo.png", størrelse: 512, deler: [{ fil: "assets/modeller/cg/kilde/Cal_84mm_BaseColor.png" }] },
  }])),
};

const GLATT_GRADER = 40; // kanter skarpere enn dette får egne normaler når normalene regnes ut

/** Kildeakser -> simulatorens akser (meter). Alle speiler den høyrehendte kilden til venstrehendt. */
function aksefunksjon(framover) {
  switch (framover) {
    case "+z": return ([x, y, z]) => [-x, y, z];
    case "-z": return ([x, y, z]) => [x, y, -z];
    case "-x": return ([x, y, z]) => [-z, y, -x];
    case "+x": return ([x, y, z]) => [z, y, x];
  }
  throw new Error(`ukjent framover «${framover}»`);
}

/** Les en OBJ: alle hjørner/normaler/UV, flater fra valgte grupper (uten utelatte). */
async function lesObj(M) {
  const V = [], N = [], T = [];
  const flater = []; // {v:[…], n:[…], t:[…], mat, gruppe}
  let gruppe = "", mtl = "";
  const valgt = M.grupper ? new Set(M.grupper) : null, utelat = new Set(M.utelat ?? []);
  for await (const linje of createInterface({ input: createReadStream(M.kilde), crlfDelay: Infinity })) {
    const c0 = linje.charCodeAt(0);
    if (c0 === 118) { // v, vn, vt
      const p = linje.trim().split(/\s+/);
      if (p[0] === "v") V.push(+p[1], +p[2], +p[3]);
      else if (p[0] === "vn") N.push(+p[1], +p[2], +p[3]);
      else if (p[0] === "vt") T.push(+p[1], +p[2]);
    } else if (linje.startsWith("g ") || linje.startsWith("o ")) {
      gruppe = linje.slice(2).trim();
    } else if (linje.startsWith("usemtl ")) {
      mtl = linje.slice(7).trim();
    } else if (linje.startsWith("f ") && (!valgt || valgt.has(gruppe)) && !utelat.has(gruppe)) {
      const v = [], n = [], t = [];
      for (const s of linje.slice(2).trim().split(/\s+/)) {
        const [vi, ti, ni] = s.split("/");
        v.push(+vi < 0 ? V.length / 3 + +vi : +vi - 1);
        t.push(ti ? (+ti < 0 ? T.length / 2 + +ti : +ti - 1) : -1);
        n.push(ni ? (+ni < 0 ? N.length / 3 + +ni : +ni - 1) : -1);
      }
      let mat = M.tekstur ? 6 : M.plast?.includes(gruppe) ? 1 : 0;
      if (M.materialer?.[mtl] !== undefined) mat = M.materialer[mtl];
      if (M.materialer?.[gruppe] !== undefined) mat = M.materialer[gruppe];
      // Hvilken teksturdel flaten bruker (når flere teksturer legges side om side)
      const del = M.tekstur?.deler ? Math.max(0, M.tekstur.deler.findIndex((d) => d.grupper?.(gruppe))) : 0;
      flater.push({ v, n, t, mat, gruppe, del });
    }
  }
  if (!flater.length) throw new Error(`${M.kilde}: fant ingen flater (sjekk gruppenavn)`);
  return { V, N, T, flater };
}

/** Roter grupper (f.eks. støtteben) i kildekoordinater: om akse x/y/z gjennom pivot, og flytt (spre). */
function roterGrupper(M, V, flater) {
  if (!M.roter) return;
  const gjort = new Set();
  for (const f of flater) {
    const r = M.roter[f.gruppe];
    if (!r) continue;
    const a = r.grader * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), [px, py, pz] = r.pivot;
    for (const i of f.v) {
      if (gjort.has(i)) continue;
      gjort.add(i);
      let x = V[3 * i] - px, y = V[3 * i + 1] - py, z = V[3 * i + 2] - pz;
      if (r.akse === "z") [x, y] = [x * c - y * s, x * s + y * c];
      else if (r.akse === "x") [y, z] = [y * c - z * s, y * s + z * c];
      else [x, z] = [x * c + z * s, -x * s + z * c];
      const [dx, dy, dz] = r.spre ?? [0, 0, 0];
      V[3 * i] = x + px + dx; V[3 * i + 1] = y + py + dy; V[3 * i + 2] = z + pz + dz;
    }
  }
}

/**
 * Bygg trekanter for én modell (eller ett tillegg). normaliser: flytt origo til munningen/løpets akse.
 * Returnerer {ut: {pos, nor, mat, uv, idx}, tilSim (kildepunkt -> simulatorpunkt), fjernet}.
 */
async function bygg(M, { normaliser = true } = {}) {
  const { V, N, T: VT, flater } = await lesObj(M);
  roterGrupper(M, V, flater);
  // Fjern flater som ligger helt inne i et rør (linser, indre ringer) – kildekoordinater
  if (M.fjernInnenfor && M.sikteAkse) {
    const [ax, ay] = M.sikteAkse, r = M.fjernInnenfor;
    for (let i = flater.length - 1; i >= 0; i--) {
      if (flater[i].v.every((j) => Math.hypot(V[3 * j] - ax, V[3 * j + 1] - ay) < r)) flater.splice(i, 1);
    }
  }
  const akser = aksefunksjon(M.framover);
  const brukt = new Set(); for (const f of flater) for (const i of f.v) brukt.add(i);

  // Skala: fast, eller fra ønsket totallengde langs løpet
  let skala = M.skala;
  if (M.lengde) {
    let z0 = Infinity, z1 = -Infinity;
    for (const i of brukt) { const z = akser([V[3 * i], V[3 * i + 1], V[3 * i + 2]])[2]; z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    skala = M.lengde / (z1 - z0);
  }
  const T = (i) => akser([V[3 * i], V[3 * i + 1], V[3 * i + 2]]).map((x) => x * skala);
  const TN = (i) => akser([N[3 * i], N[3 * i + 1], N[3 * i + 2]]);

  // Munning og løpets akse
  let munning = 0, akse = { x: 0, y: 0 };
  if (normaliser) {
    if (M.munning !== undefined) {
      const m = akser([M.akse.x, M.akse.y, 0]).map((x) => x * skala), mz = akser([0, 0, M.munning])[2] * skala;
      munning = M.framover === "+z" || M.framover === "-z" ? mz : 0;
      akse = { x: m[0], y: m[1] };
    } else {
      // Munningen = fremste punkt; aksen = midten av det som ligger innen 3 mm bak munningen
      munning = -Infinity;
      for (const i of brukt) munning = Math.max(munning, T(i)[2]);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const i of brukt) { const [x, y, z] = T(i); if (z > munning - 0.003) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
      akse = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    }
  }
  const flytt = (p) => [p[0] - akse.x, p[1] - akse.y, p[2] - munning];
  const tilSim = (kp) => flytt(akser(kp).map((x) => x * skala));

  // Fjern det faste patronbåndet (valgfritt): små, løse deler i området ved matingen
  let fjernet = 0;
  if (M.fjernBånd) {
    const forelder = new Map();
    const finn = (a) => { let r = a; while (forelder.get(r) !== r) r = forelder.get(r); let x = a; while (forelder.get(x) !== r) { const n = forelder.get(x); forelder.set(x, r); x = n; } return r; };
    for (const f of flater) for (const i of f.v) if (!forelder.has(i)) forelder.set(i, i);
    for (const f of flater) { const r0 = finn(f.v[0]); for (const i of f.v) { const r = finn(i); if (r !== r0) forelder.set(r, r0); } }
    const boks = new Map();
    for (const i of forelder.keys()) {
      const r = finn(i), p = flytt(T(i));
      let b = boks.get(r); if (!b) boks.set(r, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
      for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], p[k]); b[k + 3] = Math.max(b[k + 3], p[k]); }
    }
    const [z0, z1] = M.fjernBånd.z, bort = new Set();
    for (const [r, b] of boks) {
      const dx = b[3] - b[0], dy = b[4] - b[1], dz = b[5] - b[2];
      const liten = dz < 0.085 && Math.max(dx, dy) < 0.045 && Math.min(dx, dy) < 0.022;
      const ved = b[2] > z0 && b[5] < z1 && (b[0] + b[3]) / 2 < 0.01;
      if (liten && ved) bort.add(r);
    }
    const før = flater.length;
    for (let i = flater.length - 1; i >= 0; i--) if (bort.has(finn(flater[i].v[0]))) flater.splice(i, 1);
    fjernet = før - flater.length;
    brukt.clear(); for (const f of flater) for (const i of f.v) brukt.add(i);
  }

  // Forenkling (valgfritt): slå sammen hjørner i et rutenett
  let pos = new Map();
  for (const i of brukt) pos.set(i, flytt(T(i)));
  let fl = flater;
  if (M.rutenett) {
    const celle = new Map(), ny = new Map(), sum = []; let n = 0;
    for (const [i, p] of pos) {
      const k = `${Math.round(p[0] / M.rutenett)},${Math.round(p[1] / M.rutenett)},${Math.round(p[2] / M.rutenett)}`;
      let c = celle.get(k);
      if (c === undefined) { c = n++; celle.set(k, c); sum.push([0, 0, 0, 0]); }
      ny.set(i, c); const s = sum[c]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    pos = new Map(sum.map((s, c) => [c, [s[0] / s[3], s[1] / s[3], s[2] / s[3]]]));
    const sett = new Set();
    fl = [];
    for (const f of flater) {
      const v = f.v.map((i) => ny.get(i));
      for (let i = 1; i + 1 < v.length; i++) {
        const t = [v[0], v[i], v[i + 1]];
        if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
        const k = [...t].sort((a, b) => a - b).join(",");
        if (sett.has(k)) continue;
        sett.add(k);
        fl.push({ v: t, n: [-1, -1, -1], t: [-1, -1, -1], mat: f.mat });
      }
    }
  }

  // Trekanter og normaler (fra fila, ellers regnet ut med glatting innen GLATT_GRADER)
  const tri = [];
  for (const f of fl) for (let i = 1; i + 1 < f.v.length; i++) tri.push({ v: [f.v[0], f.v[i], f.v[i + 1]], n: [f.n[0], f.n[i], f.n[i + 1]], t: [f.t[0], f.t[i], f.t[i + 1]], mat: f.mat, del: f.del ?? 0 });
  const harNormaler = N.length > 0 && tri.every((t) => t.n[0] >= 0);
  const medUV = !!M.tekstur;
  const ut = { pos: [], nor: [], mat: [], uv: [], idx: [] };
  const nøkler = new Map();
  const leggTil = (p, n, mat, uv, k) => {
    let i = nøkler.get(k);
    if (i === undefined) { i = ut.pos.length / 3; nøkler.set(k, i); ut.pos.push(...p); ut.nor.push(...n); ut.mat.push(mat); ut.uv.push(...uv); }
    return i;
  };
  const enhet = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  // UV: med flere teksturer side om side skaleres u inn i sin del (del i av n)
  const nDeler = M.tekstur?.deler?.length ?? 1;
  const uvFor = (ti, del = 0) => {
    if (!medUV || ti < 0) return [0, 0];
    let u = VT[2 * ti], v = VT[2 * ti + 1];
    if (nDeler > 1) u = (Math.min(0.999, Math.max(0.001, u - Math.floor(u))) + del) / nDeler;
    return [u, v];
  };
  if (harNormaler) {
    for (const t of tri) for (let j = 0; j < 3; j++) {
      ut.idx.push(leggTil(pos.get(t.v[j]), enhet(TN(t.n[j])), t.mat, uvFor(t.t[j], t.del), `${t.v[j]}/${t.n[j]}/${medUV ? `${t.t[j]}.${t.del}` : ""}/${t.mat}`));
    }
  } else {
    const fn = tri.map((t) => {
      const [a, b, c] = t.v.map((i) => pos.get(i));
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; // arealvektet
    });
    const fu = fn.map(enhet);
    const naboer = new Map();
    tri.forEach((t, ti) => t.v.forEach((i) => { let a = naboer.get(i); if (!a) naboer.set(i, a = []); a.push(ti); }));
    const grense = Math.cos(GLATT_GRADER * Math.PI / 180);
    tri.forEach((t, ti) => {
      for (let j = 0; j < 3; j++) {
        const s = [0, 0, 0];
        for (const tj of naboer.get(t.v[j])) {
          const d = fu[ti][0] * fu[tj][0] + fu[ti][1] * fu[tj][1] + fu[ti][2] * fu[tj][2];
          if (d >= grense) { s[0] += fn[tj][0]; s[1] += fn[tj][1]; s[2] += fn[tj][2]; }
        }
        const n = enhet(s);
        const k = `${t.v[j]}/${Math.round(n[0] * 50)},${Math.round(n[1] * 50)},${Math.round(n[2] * 50)}/${medUV ? `${t.t[j]}.${t.del}` : ""}/${t.mat}`;
        ut.idx.push(leggTil(pos.get(t.v[j]), n, t.mat, uvFor(t.t[j], t.del), k));
      }
    });
  }

  // Sikte (kikkert i modellen): aksen = midten av gruppens boks, og dens lengde
  let sikte = null;
  if (M.sikte?.gruppe) {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const f of flater) if (f.gruppe === M.sikte.gruppe) for (const i of f.v) { const p = flytt(T(i)); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], p[k]); b[k + 3] = Math.max(b[k + 3], p[k]); } }
    // Høyden måles ved okularet (bakerste 2 cm), der tårnene ikke drar midten opp
    let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity;
    for (const f of flater) if (f.gruppe === M.sikte.gruppe) for (const i of f.v) { const p = flytt(T(i)); if (p[2] < b[2] + 0.02) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); } }
    sikte = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zBak: b[2], zFram: b[5] };
  }
  return { ut, tilSim, akser, skala, fjernet, sikte, medUV };
}

/** Les en TGA (24/32 bit, ukomprimert eller RLE) og krymp den med en heltallsfaktor. Returnerer {b, h, rgb}. */
function lesTga(fil, krymp = 1) {
  let d = readFileSync(fil);
  const idLen = d[0], type = d[2], B = d.readUInt16LE(12), H = d.readUInt16LE(14), bpp = d[16], desc = d[17];
  if (type !== 2 && type !== 10) throw new Error(`${fil}: bare ukomprimert eller RLE-TGA støttes (type ${type})`);
  const px = bpp / 8, ovenfra = (desc & 0x20) !== 0;
  let start = 18 + idLen;
  if (type === 10) {
    // RLE: pakker med en teller (øverste bit: gjentatt piksel) – pakk ut til rå piksler først
    const ut = Buffer.alloc(B * H * px);
    let i = start, o = 0;
    while (o < ut.length) {
      const hode = d[i++], antall = (hode & 0x7f) + 1;
      if (hode & 0x80) { for (let k = 0; k < antall; k++) { d.copy(ut, o, i, i + px); o += px; } i += px; }
      else { d.copy(ut, o, i, i + antall * px); o += antall * px; i += antall * px; }
    }
    d = ut; start = 0;
  }
  const b = Math.floor(B / krymp), h = Math.floor(H / krymp), rgb = Buffer.alloc(b * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) {
    let r = 0, g = 0, bl = 0;
    for (let j = 0; j < krymp; j++) for (let i = 0; i < krymp; i++) {
      const sy = y * krymp + j, kildeY = ovenfra ? sy : H - 1 - sy; // PNG: øverste rad først
      const o = start + (kildeY * B + x * krymp + i) * px;
      bl += d[o]; g += d[o + 1]; r += d[o + 2];
    }
    const n = krymp * krymp, o = (y * b + x) * 3;
    rgb[o] = Math.round(r / n); rgb[o + 1] = Math.round(g / n); rgb[o + 2] = Math.round(bl / n);
  }
  return { b, h, rgb };
}

/** Les en PNG (8 bit, RGB/RGBA, ikke interlacet) og skaler den til størrelse × størrelse. */
function lesPng(fil, størrelse) {
  const d = readFileSync(fil);
  let o = 8, B = 0, H = 0, type = 0;
  const idat = [];
  while (o < d.length) {
    const len = d.readUInt32BE(o), typ = d.toString("ascii", o + 4, o + 8), data = d.subarray(o + 8, o + 8 + len);
    if (typ === "IHDR") { B = data.readUInt32BE(0); H = data.readUInt32BE(4); type = data[9]; if (data[8] !== 8 || data[12]) throw new Error(`${fil}: bare 8-bit, ikke-interlacet PNG`); }
    else if (typ === "IDAT") idat.push(data);
    o += 12 + len;
  }
  const px = type === 6 ? 4 : type === 2 ? 3 : 0;
  if (!px) throw new Error(`${fil}: fargetype ${type} støttes ikke`);
  const raw = inflateSync(Buffer.concat(idat)), rad = B * px, ut = Buffer.alloc(B * H * px);
  for (let y = 0; y < H; y++) {
    const f = raw[y * (rad + 1)], kilde = raw.subarray(y * (rad + 1) + 1, (y + 1) * (rad + 1));
    for (let x = 0; x < rad; x++) {
      const a = x >= px ? ut[y * rad + x - px] : 0, b = y ? ut[(y - 1) * rad + x] : 0, c = x >= px && y ? ut[(y - 1) * rad + x - px] : 0;
      let v = kilde[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      ut[y * rad + x] = v & 255;
    }
  }
  // Skaler ned (gjennomsnitt over ruter)
  const rgb = Buffer.alloc(størrelse * størrelse * 3), kx = B / størrelse, ky = H / størrelse;
  for (let y = 0; y < størrelse; y++) for (let x = 0; x < størrelse; x++) {
    let r = 0, g = 0, bl = 0, n = 0;
    for (let j = Math.floor(y * ky); j < Math.floor((y + 1) * ky); j++) for (let i = Math.floor(x * kx); i < Math.floor((x + 1) * kx); i++) {
      const q = (j * B + i) * px; r += ut[q]; g += ut[q + 1]; bl += ut[q + 2]; n++;
    }
    const q = (y * størrelse + x) * 3; rgb[q] = r / n; rgb[q + 1] = g / n; rgb[q + 2] = bl / n;
  }
  return { b: størrelse, h: størrelse, rgb };
}

function skrivPng(fil, { b, h, rgb }) {
  const raw = Buffer.alloc((b * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (b * 3 + 1) + 1, y * b * 3, (y + 1) * b * 3);
  const tabell = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tabell[n] = c >>> 0; }
  const crc = (bf) => { let x = 0xffffffff; for (const v of bf) x = tabell[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const bit = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(b, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return writeFile(fil, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bit("IHDR", ih), bit("IDAT", deflateSync(raw, { level: 9 })), bit("IEND", Buffer.alloc(0))]));
}

async function konverter(id) {
  const M = MODELLER[id];
  if (!M) throw new Error(`ukjent modell «${id}» (kjenner ${Object.keys(MODELLER).join(", ")})`);
  const t0 = Date.now();
  const hoved = await bygg(M);
  const ut = hoved.ut;
  let sikte = hoved.sikte;

  // Tillegg (optikk): bygges for seg, og flyttes så foten (midt under) står på oppgitt punkt
  for (const A of M.tillegg ?? []) {
    const del = await bygg(A, { normaliser: false });
    const p = del.ut.pos, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], p[i + k]); b[k + 3] = Math.max(b[k + 3], p[i + k]); }
    const fot = hoved.tilSim(A.fot);
    const d = [fot[0] - (b[0] + b[3]) / 2, fot[1] - b[1], fot[2] - (b[2] + b[5]) / 2];
    const o = ut.pos.length / 3;
    for (let i = 0; i < p.length; i += 3) ut.pos.push(p[i] + d[0], p[i + 1] + d[1], p[i + 2] + d[2]);
    ut.nor.push(...del.ut.nor); ut.mat.push(...del.ut.mat);
    for (let i = 0; i < p.length / 3; i++) ut.uv.push(0, 0);
    for (const i of del.ut.idx) ut.idx.push(i + o);
    if (A.sikteAkse) {
      const a = del.tilSim([A.sikteAkse[0], A.sikteAkse[1], 0]);
      sikte = { x: a[0] + d[0], y: a[1] + d[1], zBak: b[2] + d[2], zFram: b[5] + d[2] };
    }
  }

  // Tekstur (én fil, eller flere lagt side om side)
  let tekstur = null;
  if (M.tekstur) {
    let bilde;
    if (M.tekstur.deler) {
      const S = M.tekstur.størrelse, deler = M.tekstur.deler.map((d) => lesPng(d.fil, S));
      bilde = { b: S * deler.length, h: S, rgb: Buffer.alloc(S * deler.length * S * 3) };
      deler.forEach((d, i) => { for (let y = 0; y < S; y++) d.rgb.copy(bilde.rgb, (y * bilde.b + i * S) * 3, y * S * 3, (y + 1) * S * 3); });
    } else bilde = lesTga(M.tekstur.fil, M.tekstur.krymp ?? 1);
    await mkdir(dirname(M.tekstur.ut), { recursive: true });
    await skrivPng(M.tekstur.ut, bilde);
    tekstur = M.tekstur.ut.split("/").pop();
  }

  // Skriv json + bin
  const antall = ut.pos.length / 3;
  const Indeks = antall < 65536 ? Uint16Array : Uint32Array;
  const biter = [
    ["posisjon", new Float32Array(ut.pos)],
    ["normal", Int16Array.from(ut.nor, (x) => Math.round(x * 32767))],
    ["materiale", Uint8Array.from(ut.mat)],
    ["indeks", Indeks.from(ut.idx)],
  ];
  if (tekstur) biter.push(["uv", new Float32Array(ut.uv)]);
  const meta = { kilde: M.kilde.split("/").pop(), enhet: "m", hjørner: antall, trekanter: ut.idx.length / 3, buffere: {} };
  if (tekstur) meta.tekstur = tekstur;
  if (sikte) meta.sikte = Object.fromEntries(Object.entries(sikte).map(([k, v]) => [k, +v.toFixed(4)]));
  const deler = [];
  let offset = 0;
  for (const [navn, a] of biter) {
    offset = Math.ceil(offset / 4) * 4;
    meta.buffere[navn] = { type: a.constructor.name, offset, lengde: a.length };
    deler.push([offset, a]);
    offset += a.byteLength;
  }
  const bin = new Uint8Array(offset);
  for (const [o, a] of deler) bin.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o);
  await mkdir(dirname(M.ut), { recursive: true });
  await writeFile(`${M.ut}.bin`, bin);
  await writeFile(`${M.ut}.json`, JSON.stringify(meta, null, 2) + "\n");

  const min = [Infinity, Infinity, Infinity], maks = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ut.pos.length; i++) { const k = i % 3; min[k] = Math.min(min[k], ut.pos[i]); maks[k] = Math.max(maks[k], ut.pos[i]); }
  console.log(`${id}: ${antall} hjørner, ${ut.idx.length / 3} trekanter, ${(offset / 1024 / 1024).toFixed(2)} MB, ${((Date.now() - t0) / 1000).toFixed(1)} s` + (hoved.fjernet ? ` (fjernet ${hoved.fjernet} flater bånd)` : ""));
  console.log(`  utstrekning (m): x ${min[0].toFixed(3)}…${maks[0].toFixed(3)}  y ${min[1].toFixed(3)}…${maks[1].toFixed(3)}  z ${min[2].toFixed(3)}…${maks[2].toFixed(3)}` + (sikte ? `  sikte ${JSON.stringify(meta.sikte)}` : ""));
}

const ider = process.argv.slice(2);
if (!ider.length) { console.error(`Bruk: node tools/obj-til-modell.mjs <${Object.keys(MODELLER).join("|")}|alle> …`); process.exit(1); }
for (const id of ider[0] === "alle" ? Object.keys(MODELLER) : ider) await konverter(id);
