// Gjør om Wavefront OBJ-modeller av våpnene til et kompakt format som appen laster med WebGL.
// Bruk: node tools/obj-til-modell.mjs <modell-id> [<modell-id> …]     (f.eks. mg42, m240, m249, eller "alle")
// Lager <ut>.json (beskrivelse) og <ut>.bin (posisjoner, normaler, materialer, indekser).
//
// Koordinater ut: meter, origo i munningen på løpets akse, x høyre (sett bakfra), y opp, z framover
// langs løpet – samme akser som resten av simulatoren. Hver kildemodell har egne akser og enheter,
// beskrevet i MODELLER under. Leser fila linje for linje, så store OBJ-filer (50+ MB) går fint.
import { createReadStream } from "node:fs";
import { writeFile, mkdir } from "node:fs/promises";
import { createInterface } from "node:readline";
import { dirname } from "node:path";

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
};

const GLATT_GRADER = 40; // kanter skarpere enn dette får egne normaler når normalene regnes ut

async function konverter(id) {
  const M = MODELLER[id];
  if (!M) throw new Error(`ukjent modell «${id}» (kjenner ${Object.keys(MODELLER).join(", ")})`);
  const t0 = Date.now();

  // ---- 1. Les OBJ: alle hjørner/normaler, flater bare fra valgte grupper
  const V = [], N = [];
  const flater = []; // {v:[…], n:[…], mat}
  let gruppe = "", plast = false;
  const valgt = M.grupper ? new Set(M.grupper) : null;
  for await (const linje of createInterface({ input: createReadStream(M.kilde), crlfDelay: Infinity })) {
    const c0 = linje.charCodeAt(0);
    if (c0 === 118) { // v, vn, vt
      if (linje.startsWith("v ")) { const p = linje.trim().split(/\s+/); V.push(+p[1], +p[2], +p[3]); }
      else if (linje.startsWith("vn ")) { const p = linje.trim().split(/\s+/); N.push(+p[1], +p[2], +p[3]); }
    } else if (linje.startsWith("g ") || linje.startsWith("o ")) {
      gruppe = linje.slice(2).trim();
      plast = !!M.plast?.includes(gruppe);
    } else if (linje.startsWith("f ") && (!valgt || valgt.has(gruppe))) {
      const v = [], n = [];
      for (const t of linje.slice(2).trim().split(/\s+/)) {
        const [vi, , ni] = t.split("/");
        v.push(+vi < 0 ? V.length / 3 + +vi : +vi - 1);
        n.push(ni ? (+ni < 0 ? N.length / 3 + +ni : +ni - 1) : -1);
      }
      flater.push({ v, n, mat: plast ? 1 : 0 });
    }
  }
  if (!flater.length) throw new Error("fant ingen flater (sjekk gruppenavn)");

  // ---- 2. Transformer til simulatorens akser (meter, x høyre, y opp, z framover)
  // +z framover: (x, y, z) -> (−x, y, z); −z framover: (x, y, z) -> (x, y, −z). Begge speiler den
  // høyrehendte kilden over til simulatorens venstrehendte akser.
  const fz = M.framover === "+z" ? 1 : -1;
  const T = (i) => [-fz * V[3 * i] * M.skala, V[3 * i + 1] * M.skala, fz * V[3 * i + 2] * M.skala];
  const TN = (i) => [-fz * N[3 * i], N[3 * i + 1], fz * N[3 * i + 2]];

  // Brukte hjørner, munning og løpets akse
  const brukt = new Set(); for (const f of flater) for (const i of f.v) brukt.add(i);
  let munning, akse;
  if (M.munning !== undefined) {
    munning = fz * M.munning * M.skala;
    akse = { x: -fz * M.akse.x * M.skala, y: M.akse.y * M.skala };
  } else {
    // Munningen = fremste punkt; aksen = midten av det som ligger innen 3 mm bak munningen
    munning = -Infinity;
    for (const i of brukt) munning = Math.max(munning, T(i)[2]);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const i of brukt) { const [x, y, z] = T(i); if (z > munning - 0.003) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    akse = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  }
  const flytt = (p) => [p[0] - akse.x, p[1] - akse.y, p[2] - munning];

  // ---- 2b. Fjern det faste patronbåndet (valgfritt): små, løse deler (patroner, lenker) i området ved
  // matingen. Finner sammenhengende deler (felles hjørner) og dropper dem som er på størrelse med en
  // patron eller lenke og ligger til venstre for/over løpets akse.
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
    const [z0, z1] = M.fjernBånd.z;
    const bort = new Set();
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

  // ---- 3. Forenkling (valgfritt): slå sammen hjørner i et rutenett
  let pos = new Map(); // kildeindeks -> [x,y,z] (transformert)
  for (const i of brukt) pos.set(i, flytt(T(i)));
  let fl = flater;
  if (M.rutenett) {
    const celle = new Map(), ny = new Map(); let n = 0;
    const sum = [];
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
        fl.push({ v: t, n: [-1, -1, -1], mat: f.mat });
      }
    }
  }

  // ---- 4. Trekanter og normaler (fra fila, ellers regnet ut med glatting innen GLATT_GRADER)
  const tri = [];
  for (const f of fl) for (let i = 1; i + 1 < f.v.length; i++) tri.push({ v: [f.v[0], f.v[i], f.v[i + 1]], n: [f.n[0], f.n[i], f.n[i + 1]], mat: f.mat });
  const harNormaler = N.length > 0 && tri.every((t) => t.n[0] >= 0);
  const ut = { pos: [], nor: [], mat: [], idx: [] };
  const nøkler = new Map();
  const leggTil = (p, n, mat, k) => {
    let i = nøkler.get(k);
    if (i === undefined) { i = ut.pos.length / 3; nøkler.set(k, i); ut.pos.push(...p); ut.nor.push(...n); ut.mat.push(mat); }
    return i;
  };
  const enhet = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  if (harNormaler) {
    for (const t of tri) for (let j = 0; j < 3; j++) ut.idx.push(leggTil(pos.get(t.v[j]), enhet(TN(t.n[j])), t.mat, `${t.v[j]}/${t.n[j]}/${t.mat}`));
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
        const k = `${t.v[j]}/${Math.round(n[0] * 50)},${Math.round(n[1] * 50)},${Math.round(n[2] * 50)}/${t.mat}`;
        ut.idx.push(leggTil(pos.get(t.v[j]), n, t.mat, k));
      }
    });
  }

  // ---- 5. Skriv json + bin
  const antall = ut.pos.length / 3;
  const Indeks = antall < 65536 ? Uint16Array : Uint32Array;
  const biter = [
    ["posisjon", new Float32Array(ut.pos)],
    ["normal", Int16Array.from(ut.nor, (x) => Math.round(x * 32767))],
    ["materiale", Uint8Array.from(ut.mat)],
    ["indeks", Indeks.from(ut.idx)],
  ];
  const meta = { kilde: M.kilde.split("/").pop(), enhet: "m", hjørner: antall, trekanter: ut.idx.length / 3, buffere: {} };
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
  console.log(`${id}: ${antall} hjørner, ${ut.idx.length / 3} trekanter, ${(offset / 1024 / 1024).toFixed(2)} MB, ${((Date.now() - t0) / 1000).toFixed(1)} s` + (fjernet ? ` (fjernet ${fjernet} flater bånd)` : ""));
  console.log(`  utstrekning (m): x ${min[0].toFixed(3)}…${maks[0].toFixed(3)}  y ${min[1].toFixed(3)}…${maks[1].toFixed(3)}  z ${min[2].toFixed(3)}…${maks[2].toFixed(3)}`);
}

const ider = process.argv.slice(2);
if (!ider.length) { console.error(`Bruk: node tools/obj-til-modell.mjs <${Object.keys(MODELLER).join("|")}|alle> …`); process.exit(1); }
for (const id of ider[0] === "alle" ? Object.keys(MODELLER) : ider) await konverter(id);
