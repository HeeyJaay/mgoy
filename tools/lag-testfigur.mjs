// Lager assets/figurer/testfigur.glb: en enkel dukke (kasser) med samme skjelett og leddnavn som Mixamo
// ("mixamorig:Hips" …) og de samme animasjonene som appen bruker (sta, lope, ga, kaste, ligge, reise, skyte_ligg,
// skyte_kne, falle, krype). Brukes til å teste 3D-figurene før den ekte modellen er på plass.
//   node tools/lag-testfigur.mjs
import { writeFileSync, mkdirSync } from "node:fs";

// Ledd: navn, forelder, posisjon i forhold til forelderen (m). Figuren vender mot +z, venstre er +x.
const LEDD = [
  ["Hips", null, [0, 0.95, 0]],
  ["Spine", "Hips", [0, 0.1, 0]], ["Spine1", "Spine", [0, 0.12, 0]], ["Spine2", "Spine1", [0, 0.12, 0]],
  ["Neck", "Spine2", [0, 0.16, 0]], ["Head", "Neck", [0, 0.08, 0]],
  ["LeftShoulder", "Spine2", [0.06, 0.12, 0]], ["LeftArm", "LeftShoulder", [0.12, 0, 0]], ["LeftForeArm", "LeftArm", [0, -0.28, 0]], ["LeftHand", "LeftForeArm", [0, -0.25, 0]],
  ["RightShoulder", "Spine2", [-0.06, 0.12, 0]], ["RightArm", "RightShoulder", [-0.12, 0, 0]], ["RightForeArm", "RightArm", [0, -0.28, 0]], ["RightHand", "RightForeArm", [0, -0.25, 0]],
  ["LeftUpLeg", "Hips", [0.1, -0.05, 0]], ["LeftLeg", "LeftUpLeg", [0, -0.42, 0]], ["LeftFoot", "LeftLeg", [0, -0.42, 0]], ["LeftToeBase", "LeftFoot", [0, -0.05, 0.12]],
  ["RightUpLeg", "Hips", [-0.1, -0.05, 0]], ["RightLeg", "RightUpLeg", [0, -0.42, 0]], ["RightFoot", "RightLeg", [0, -0.42, 0]], ["RightToeBase", "RightFoot", [0, -0.05, 0.12]],
];
const indeks = Object.fromEntries(LEDD.map(([n], i) => [n, i]));
const global = LEDD.map(() => null);
LEDD.forEach(([n, f, t], i) => { const p = f ? global[indeks[f]] : [0, 0, 0]; global[i] = [p[0] + t[0], p[1] + t[1], p[2] + t[2]]; });

// Kasser: ledd, senter (i forhold til leddet), størrelse, farge
const UNI = [0.36, 0.4, 0.26], MØRK = [0.25, 0.27, 0.18], HUD = [0.55, 0.43, 0.34], HJELM = [0.3, 0.33, 0.22], STØVEL = [0.12, 0.11, 0.1];
const KASSER = [
  ["Hips", [0, 0.02, 0], [0.32, 0.18, 0.2], UNI], ["Spine", [0, 0.06, 0], [0.3, 0.14, 0.19], UNI],
  ["Spine1", [0, 0.06, 0], [0.34, 0.14, 0.22], MØRK], ["Spine2", [0, 0.08, 0], [0.4, 0.18, 0.23], MØRK],
  ["Neck", [0, 0.04, 0], [0.1, 0.1, 0.1], HUD], ["Head", [0, 0.1, 0.01], [0.19, 0.22, 0.21], HUD], ["Head", [0, 0.17, 0], [0.24, 0.1, 0.26], HJELM],
  ["LeftArm", [0, -0.14, 0], [0.1, 0.3, 0.1], UNI], ["LeftForeArm", [0, -0.12, 0], [0.085, 0.26, 0.085], UNI], ["LeftHand", [0, -0.05, 0], [0.07, 0.1, 0.05], HUD],
  ["RightArm", [0, -0.14, 0], [0.1, 0.3, 0.1], UNI], ["RightForeArm", [0, -0.12, 0], [0.085, 0.26, 0.085], UNI], ["RightHand", [0, -0.05, 0], [0.07, 0.1, 0.05], HUD],
  ["LeftUpLeg", [0, -0.21, 0], [0.14, 0.44, 0.15], UNI], ["LeftLeg", [0, -0.21, 0], [0.11, 0.42, 0.12], UNI], ["LeftFoot", [0, -0.04, 0.05], [0.1, 0.09, 0.24], STØVEL],
  ["RightUpLeg", [0, -0.21, 0], [0.14, 0.44, 0.15], UNI], ["RightLeg", [0, -0.21, 0], [0.11, 0.42, 0.12], UNI], ["RightFoot", [0, -0.04, 0.05], [0.1, 0.09, 0.24], STØVEL],
];

const pos = [], nor = [], farge = [], ledd = [], vekt = [], idx = [];
for (const [navn, c, s, f] of KASSER) {
  const j = indeks[navn], g = global[j];
  for (const [ax, sg] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const n = [0, 0, 0]; n[ax] = sg;
    const u = (ax + 1) % 3, v = (ax + 2) % 3, base = pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 0, 0]; p[ax] = sg * s[ax] / 2; p[u] = a * s[u] / 2; p[v] = b * s[v] / 2;
      pos.push(g[0] + c[0] + p[0], g[1] + c[1] + p[1], g[2] + c[2] + p[2]); nor.push(...n); farge.push(...f, 1);
      ledd.push(j, 0, 0, 0); vekt.push(1, 0, 0, 0);
    }
    if (sg > 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3); else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
}

// --- animasjoner (rotasjoner i grader om x = nikke fram/bak, z = til siden)
const q = (x = 0, y = 0, z = 0) => {
  [x, y, z] = [x, y, z].map((v) => v * Math.PI / 360);
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
};
// Holde gevær: armene fram
const HOLD = { LeftArm: q(-70, 0, -15), LeftForeArm: q(-70), RightArm: q(-55, 0, 20), RightForeArm: q(-85) };
const STÅ = { ...HOLD, Spine2: q(5) };
const LIGG = { Hips: q(88), Neck: q(-55), Head: q(-15), LeftArm: q(-160, 0, -20), LeftForeArm: q(-20), RightArm: q(-150, 0, 25), RightForeArm: q(-35), LeftUpLeg: q(0, 0, 8), RightUpLeg: q(0, 0, -8), LeftFoot: q(40), RightFoot: q(40) };
const LIGG_SKYT = { ...LIGG, Spine2: q(-20), Neck: q(-45), LeftArm: q(-150, 0, -25), RightArm: q(-140, 0, 30), RightForeArm: q(-60) };
const KNE = { ...HOLD, Hips: q(0), LeftUpLeg: q(-85), LeftLeg: q(85), RightUpLeg: q(-5), RightLeg: q(95), RightFoot: q(-40), Spine: q(10) };
const DØD = { Hips: q(-86), Neck: q(20), LeftArm: q(-20, 0, -70), RightArm: q(-10, 0, 80), RightForeArm: q(-30), LeftUpLeg: q(-15, 0, 10), LeftLeg: q(25), RightUpLeg: q(5, 0, -12) };
const KROK = { ...HOLD, Hips: q(35), Spine: q(10), LeftUpLeg: q(-80), LeftLeg: q(110), RightUpLeg: q(-60), RightLeg: q(100), Neck: q(-30) };
const HOFTE = { STÅ: [0, 0.95, 0], LIGG: [0, 0.14, 0], KNE: [0, 0.52, 0], DØD: [0, 0.12, -0.5], KROK: [0, 0.55, 0.25] };

function løpeNøkkel(φ) {
  const a = Math.sin(φ), b = Math.cos(φ);
  return {
    pose: { ...HOLD, Spine: q(14), LeftUpLeg: q(-40 * a + 5), LeftLeg: q(45 + 35 * Math.max(0, -b)), RightUpLeg: q(40 * a + 5), RightLeg: q(45 + 35 * Math.max(0, b)), LeftFoot: q(10), RightFoot: q(10) },
    hofte: [0, 0.9 + 0.05 * Math.abs(b), 0],
  };
}
function gåNøkkel(φ) {
  const a = Math.sin(φ);
  return { pose: { ...HOLD, Spine: q(4), LeftUpLeg: q(-25 * a), LeftLeg: q(10 + 20 * Math.max(0, a)), RightUpLeg: q(25 * a), RightLeg: q(10 + 20 * Math.max(0, -a)) }, hofte: [0, 0.94 + 0.02 * Math.abs(Math.cos(φ)), 0] };
}
const KLIPP = {
  sta: [[0, STÅ, HOFTE.STÅ], [1.5, { ...STÅ, Spine2: q(7) }, [0, 0.945, 0]], [3, STÅ, HOFTE.STÅ]],
  lope: [0, 1, 2, 3, 4].map((i) => { const k = løpeNøkkel(i / 4 * Math.PI * 2); return [i * 0.17, k.pose, k.hofte]; }),
  ga: [0, 1, 2, 3, 4].map((i) => { const k = gåNøkkel(i / 4 * Math.PI * 2); return [i * 0.27, k.pose, k.hofte]; }),
  kaste: [[0, STÅ, HOFTE.STÅ], [0.35, KROK, HOFTE.KROK], [0.8, LIGG, [0, 0.14, 0.9]]],
  ligge: [[0, LIGG, HOFTE.LIGG], [2, { ...LIGG, Neck: q(-60) }, HOFTE.LIGG], [4, LIGG, HOFTE.LIGG]],
  reise: [[0, LIGG, HOFTE.LIGG], [0.45, KROK, [0, 0.55, -0.1]], [0.9, STÅ, HOFTE.STÅ]],
  skyte_ligg: [[0, LIGG_SKYT, HOFTE.LIGG], [0.08, { ...LIGG_SKYT, Spine2: q(-17) }, [0, 0.14, -0.02]], [0.3, LIGG_SKYT, HOFTE.LIGG]],
  skyte_kne: [[0, KNE, HOFTE.KNE], [0.08, { ...KNE, Spine2: q(-4) }, [0, 0.52, -0.02]], [0.3, KNE, HOFTE.KNE]],
  falle: [[0, STÅ, HOFTE.STÅ], [0.3, { ...STÅ, Hips: q(-25), LeftLeg: q(40), RightLeg: q(30) }, [0, 0.75, -0.15]], [0.8, DØD, HOFTE.DØD]],
  krype: [0, 1, 2, 3, 4].map((i) => { const a = Math.sin(i / 4 * Math.PI * 2); return [i * 0.3, { ...LIGG, LeftUpLeg: q(-25 * Math.max(0, a), 0, 25), LeftLeg: q(60 * Math.max(0, a)), RightUpLeg: q(-25 * Math.max(0, -a), 0, -25), RightLeg: q(60 * Math.max(0, -a)), LeftArm: q(-150 + 20 * a, 0, -25), RightArm: q(-150 - 20 * a, 0, 25) }, HOFTE.LIGG]; }),
};

// --- glb
const deler = [];
let lengde = 0;
const legg = (typed) => { const pad = (4 - (lengde % 4)) % 4; if (pad) { deler.push(new Uint8Array(pad)); lengde += pad; } const off = lengde; deler.push(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength)); lengde += typed.byteLength; return off; };
const json = { asset: { version: "2.0", generator: "MGØY lag-testfigur" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], skins: [], accessors: [], bufferViews: [], buffers: [], animations: [], materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 } }] };
const aks = (typed, type, ct, mm = false, mål = undefined) => {
  const off = legg(typed);
  json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: typed.byteLength, ...(mål ? { target: mål } : {}) });
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
  const a = { bufferView: json.bufferViews.length - 1, componentType: ct, count: typed.length / n, type };
  if (mm) { a.min = [...Array(n)].map((_, k) => Math.min(...[...typed].filter((_, i) => i % n === k))); a.max = [...Array(n)].map((_, k) => Math.max(...[...typed].filter((_, i) => i % n === k))); }
  json.accessors.push(a);
  return json.accessors.length - 1;
};
// Noder: leddene, så meshen
LEDD.forEach(([n, , t], i) => json.nodes.push({ name: `mixamorig:${n}`, translation: t, children: [] }));
LEDD.forEach(([, f], i) => { if (f) json.nodes[indeks[f]].children.push(i); });
json.nodes.forEach((n) => { if (!n.children.length) delete n.children; });
const ib = new Float32Array(LEDD.length * 16);
global.forEach((g, i) => { ib.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -g[0], -g[1], -g[2], 1], i * 16); });
json.skins.push({ joints: LEDD.map((_, i) => i), inverseBindMatrices: aks(ib, "MAT4", 5126), skeleton: 0 });
const attr = {
  POSITION: aks(new Float32Array(pos), "VEC3", 5126, true, 34962), NORMAL: aks(new Float32Array(nor), "VEC3", 5126, false, 34962),
  COLOR_0: aks(new Float32Array(farge), "VEC4", 5126, false, 34962), JOINTS_0: aks(new Uint8Array(ledd), "VEC4", 5121, false, 34962),
  WEIGHTS_0: aks(new Float32Array(vekt), "VEC4", 5126, false, 34962),
};
json.meshes.push({ name: "dukke", primitives: [{ attributes: attr, indices: aks(new Uint16Array(idx), "SCALAR", 5123, false, 34963), material: 0 }] });
json.nodes.push({ name: "dukke", mesh: 0, skin: 0 });
json.scenes[0].nodes = [0, json.nodes.length - 1];
for (const [navn, nøkler] of Object.entries(KLIPP)) {
  const tider = new Float32Array(nøkler.map((k) => k[0])), inn = aks(tider, "SCALAR", 5126, true);
  const samplers = [], channels = [];
  LEDD.forEach(([n], j) => {
    const r = new Float32Array(nøkler.flatMap((k) => k[1][n] ?? [0, 0, 0, 1]));
    samplers.push({ input: inn, output: aks(r, "VEC4", 5126), interpolation: "LINEAR" });
    channels.push({ sampler: samplers.length - 1, target: { node: j, path: "rotation" } });
  });
  samplers.push({ input: inn, output: aks(new Float32Array(nøkler.flatMap((k) => k[2])), "VEC3", 5126), interpolation: "LINEAR" });
  channels.push({ sampler: samplers.length - 1, target: { node: 0, path: "translation" } });
  json.animations.push({ name: navn, samplers, channels });
}
const bin = new Uint8Array(Math.ceil(lengde / 4) * 4);
let o = 0; for (const d of deler) { bin.set(d, o); o += d.length; }
json.buffers.push({ byteLength: bin.length });
let jtekst = new TextEncoder().encode(JSON.stringify(json));
const jpad = (4 - (jtekst.length % 4)) % 4;
const jbuf = new Uint8Array(jtekst.length + jpad).fill(0x20); jbuf.set(jtekst);
const total = 12 + 8 + jbuf.length + 8 + bin.length;
const ut = new Uint8Array(total), dv = new DataView(ut.buffer);
dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
dv.setUint32(12, jbuf.length, true); dv.setUint32(16, 0x4e4f534a, true); ut.set(jbuf, 20);
dv.setUint32(20 + jbuf.length, bin.length, true); dv.setUint32(24 + jbuf.length, 0x004e4942, true); ut.set(bin, 28 + jbuf.length);
mkdirSync(new URL("../assets/figurer/", import.meta.url), { recursive: true });
writeFileSync(new URL("../assets/figurer/testfigur.glb", import.meta.url), ut);
console.log(`testfigur.glb: ${ut.length} byte, ${LEDD.length} ledd, ${pos.length / 3} hjørner, klipp: ${Object.keys(KLIPP).join(", ")}`);
