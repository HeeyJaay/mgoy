// 3D-figurer: riggede soldatmodeller (glTF/.glb med skjelett og animasjoner, f.eks. fra Mixamo, gjort om med
// tools/mixamo-til-glb.py) tegnet med WebGL2 og kopiert inn i 2D-scenen.
//
// Hver soldat tegnes for seg i et lite utsnitt (skygge og gress foran føttene tegnes i 2D rundt figuren). Figuren
// er bare et par meter stor, så perspektivet innenfor den er uten betydning: den projiseres «parallelt» med to
// skjermvektorer – én meter til høyre og én meter opp der soldaten står – som regnes ut fra kalibreringens
// perspektiv. Da passer figuren både i vanlige bilder og panorama, med helning og alt.
//
// Animasjonene velges ut fra soldatens tilstand (se KLIPP) og glir over i hverandre. Mangler et klipp i modellen,
// brukes et som ligner. Et enkelt gevær festes til høyre hånd (MAKS_LEDD ledd i skjelettet).
//
// Modellkoordinater (glTF): y opp, figuren vender mot +z, venstre side er +x.

const MAKS_LEDD = 90;
const HØYDE = 1.78;          // m: figuren skaleres til denne høyden
const LØPEFART = 3.8;        // m/s som løpeklippet er laget for, hvis fila ikke sier det (avspillingen følger soldatens fart)
const MAKS_KASTEFART = 2;    // kaste-klippet spilles høyst så mye fortere enn det er laget; resten tar han liggende
const MAKS_FALLTID = 2.2;    // s: lengre dødsklipp spilles fortere

// Tilstand -> klipp (navn i .glb-fila) og reserve hvis klippet mangler
const RESERVE = {
  sta: ["sta", "ga", "lope"], lope: ["lope", "ga", "sta"], ga: ["ga", "lope", "sta"], kaste: ["kaste", "ligge"],
  ligge: ["ligge", "skyte_ligg", "sta"], reise: ["reise", "sta"], skyte_ligg: ["skyte_ligg", "ligge"],
  skyte_kne: ["skyte_kne", "kne", "sta"], kne: ["kne", "skyte_kne", "sta"], sikte: ["sikte", "sta"],
  falle: ["falle", "ligge"], falle_kne: ["falle_kne", "falle", "ligge"], falle_ligg: ["falle_ligg", "falle", "ligge"],
  krype: ["krype", "ligge"],
};
const LIGGENDE = new Set(["kaste", "ligge", "skyte_ligg", "krype", "falle_ligg"]);
const KNESTÅENDE = new Set(["skyte_kne", "kne", "falle_kne"]);
// Klipp der han sikter: figuren dreies så geværet (ikke hofta) peker mot oss – skyttere står skrått
const SIKTEKLIPP = new Set(["sikte", "skyte_kne", "skyte_ligg", "ligge", "kne", "kaste"]);

// ------------------------------------------------------------------ glb
async function lastGLB(url) {
  const svar = await fetch(url);
  if (!svar.ok) throw new Error(`${url}: ${svar.status}`);
  const buf = await svar.arrayBuffer(), dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error(`${url}: ikke glb`);
  let off = 12, json = null, bin = null;
  while (off + 8 <= buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = new Uint8Array(buf, off + 8, len).slice();
    off += 8 + len;
  }
  return { json, bin };
}

const TYPER = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5122: Int16Array, 5121: Uint8Array, 5120: Int8Array };
const KOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function aksessor(json, bin, i) {
  const a = json.accessors[i], bv = json.bufferViews[a.bufferView], T = TYPER[a.componentType], n = KOMP[a.type];
  const start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0), steg = bv.byteStride ?? 0, el = T.BYTES_PER_ELEMENT;
  let ut;
  if (!steg || steg === n * el) ut = start % el === 0 ? new T(bin.buffer, bin.byteOffset + start, a.count * n) : new T(bin.slice(start, start + a.count * n * el).buffer);
  else {
    ut = new T(a.count * n);
    const dv = new DataView(bin.buffer, bin.byteOffset);
    const les = { 5126: "getFloat32", 5125: "getUint32", 5123: "getUint16", 5122: "getInt16", 5121: "getUint8", 5120: "getInt8" }[a.componentType];
    for (let k = 0; k < a.count; k++) for (let j = 0; j < n; j++) ut[k * n + j] = dv[les](start + k * steg + j * el, true);
  }
  return { data: ut, n, normalisert: !!a.normalized, type: a.componentType, antall: a.count };
}

// ------------------------------------------------------------------ matriser (kolonnevis, som WebGL)
function trs(t, r, s, ut, o = 0) {
  const [x, y, z, w] = r, x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  ut[o] = (1 - (yy + zz)) * s[0]; ut[o + 1] = (xy + wz) * s[0]; ut[o + 2] = (xz - wy) * s[0]; ut[o + 3] = 0;
  ut[o + 4] = (xy - wz) * s[1]; ut[o + 5] = (1 - (xx + zz)) * s[1]; ut[o + 6] = (yz + wx) * s[1]; ut[o + 7] = 0;
  ut[o + 8] = (xz + wy) * s[2]; ut[o + 9] = (yz - wx) * s[2]; ut[o + 10] = (1 - (xx + yy)) * s[2]; ut[o + 11] = 0;
  ut[o + 12] = t[0]; ut[o + 13] = t[1]; ut[o + 14] = t[2]; ut[o + 15] = 1;
}
function mul(a, ao, b, bo, ut, o) {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    ut[o + c * 4 + r] = a[ao + r] * b[bo + c * 4] + a[ao + 4 + r] * b[bo + c * 4 + 1] + a[ao + 8 + r] * b[bo + c * 4 + 2] + a[ao + 12 + r] * b[bo + c * 4 + 3];
  }
}
const punktGjennom = (m, o, p) => [
  m[o] * p[0] + m[o + 4] * p[1] + m[o + 8] * p[2] + m[o + 12],
  m[o + 1] * p[0] + m[o + 5] * p[1] + m[o + 9] * p[2] + m[o + 13],
  m[o + 2] * p[0] + m[o + 6] * p[1] + m[o + 10] * p[2] + m[o + 14],
];

// ------------------------------------------------------------------ modell
class Modell {
  constructor(json, bin) {
    this.json = json;
    // Farten løkkene var laget for (m/s), skrevet av tools/mixamo-til-glb.py
    try { const e = json.scenes?.[json.scene ?? 0]?.extras?.mgoy; this.fart = (typeof e === "string" ? JSON.parse(e) : e)?.fart ?? {}; } catch { this.fart = {}; }
    const N = json.nodes.length;
    this.N = N;
    this.forelder = new Int32Array(N).fill(-1);
    json.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => (this.forelder[c] = i)));
    // Rekkefølge: foreldre før barn
    this.rekke = [];
    const besøk = (i) => { this.rekke.push(i); for (const c of json.nodes[i].children ?? []) besøk(c); };
    for (let i = 0; i < N; i++) if (this.forelder[i] < 0) besøk(i);
    // Hvilestilling (TRS) og eventuelle faste matriser
    this.T0 = new Float32Array(N * 3); this.R0 = new Float32Array(N * 4); this.S0 = new Float32Array(N * 3);
    this.fast = new Map();
    json.nodes.forEach((n, i) => {
      this.T0.set(n.translation ?? [0, 0, 0], i * 3); this.R0.set(n.rotation ?? [0, 0, 0, 1], i * 4); this.S0.set(n.scale ?? [1, 1, 1], i * 3);
      if (n.matrix) this.fast.set(i, Float32Array.from(n.matrix));
    });
    // Skjelett
    const skin = json.skins?.[0];
    if (!skin) throw new Error("modellen har ikke skjelett");
    this.ledd = skin.joints;
    if (this.ledd.length > MAKS_LEDD) throw new Error(`for mange ledd (${this.ledd.length} > ${MAKS_LEDD})`);
    this.invBind = skin.inverseBindMatrices != null ? aksessor(json, bin, skin.inverseBindMatrices).data : null;
    const navn = (i) => json.nodes[i].name ?? "";
    this.hånd = this.ledd.find((j) => /RightHand$/i.test(navn(j))) ?? null;
    this.venstreHånd = this.ledd.find((j) => /LeftHand$/i.test(navn(j))) ?? null;
    this.hode = this.ledd.find((j) => /(^|:)Head$/i.test(navn(j))) ?? null;
    // Mesher (med skjelett)
    this.primitiver = [];
    json.nodes.forEach((n) => {
      if (n.mesh == null) return;
      for (const p of json.meshes[n.mesh].primitives) {
        const A = p.attributes;
        if (A.POSITION == null || A.JOINTS_0 == null || A.WEIGHTS_0 == null) continue;
        this.primitiver.push({
          pos: aksessor(json, bin, A.POSITION), nor: A.NORMAL != null ? aksessor(json, bin, A.NORMAL) : null,
          uv: A.TEXCOORD_0 != null ? aksessor(json, bin, A.TEXCOORD_0) : null,
          col: A.COLOR_0 != null ? aksessor(json, bin, A.COLOR_0) : null,
          ledd: aksessor(json, bin, A.JOINTS_0), vekt: aksessor(json, bin, A.WEIGHTS_0),
          idx: p.indices != null ? aksessor(json, bin, p.indices) : null, materiale: json.materials?.[p.material] ?? null,
        });
      }
    });
    if (!this.primitiver.length) throw new Error("ingen mesh med skjelett");
    // Animasjoner
    this.klipp = new Map();
    for (const a of json.animations ?? []) {
      const kanaler = [];
      let lengde = 0;
      for (const c of a.channels) {
        if (c.target.node == null || !["translation", "rotation", "scale"].includes(c.target.path)) continue;
        const s = a.samplers[c.sampler], inn = aksessor(json, bin, s.input).data, ut = aksessor(json, bin, s.output);
        let verdier = ut.data;
        if (!(verdier instanceof Float32Array)) { // normaliserte heltall (rotasjoner)
          const maks = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[ut.type] ?? 1;
          verdier = Float32Array.from(verdier, (v) => Math.max(-1, v / maks));
        }
        lengde = Math.max(lengde, inn[inn.length - 1]);
        kanaler.push({ node: c.target.node, sti: c.target.path, tider: inn, verdier, steg: s.interpolation === "STEP", kubisk: s.interpolation === "CUBICSPLINE" });
      }
      const navn = (a.name ?? `klipp${this.klipp.size}`).toLowerCase().replace(/^.*\|/, "");
      this.klipp.set(navn, { navn, kanaler, lengde: Math.max(0.05, lengde) });
    }
    this.G = new Float32Array(N * 16);
    this.målHvile();
  }

  /** Finn klippet for et navn (med reserver). */
  klippFor(navn) {
    for (const n of RESERVE[navn] ?? [navn]) if (this.klipp.has(n)) return this.klipp.get(n);
    return this.klipp.values().next().value ?? null;
  }

  /** Lokale TRS for klippet ved tid t inn i bufferne T, R, S (startverdier fra hvilestillingen). */
  sample(klipp, t, T, R, S) {
    T.set(this.T0); R.set(this.R0); S.set(this.S0);
    if (!klipp) return;
    for (const k of klipp.kanaler) {
      const n = k.sti === "rotation" ? 4 : 3, tider = k.tider, m = tider.length;
      const mål = k.sti === "translation" ? T : k.sti === "rotation" ? R : S, o = k.node * n;
      const v = k.verdier, kub = k.kubisk ? 3 : 1, vo = k.kubisk ? n : 0; // CUBICSPLINE: [inn, verdi, ut]
      if (t <= tider[0] || m === 1) { for (let j = 0; j < n; j++) mål[o + j] = v[vo + j]; continue; }
      if (t >= tider[m - 1]) { for (let j = 0; j < n; j++) mål[o + j] = v[(m - 1) * n * kub + vo + j]; continue; }
      let lo = 0, hi = m - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tider[mid] <= t) lo = mid; else hi = mid; }
      const u = k.steg ? 0 : (t - tider[lo]) / (tider[hi] - tider[lo]);
      const a = lo * n * kub + vo, b = hi * n * kub + vo;
      if (n === 4) slerp(v, a, v, b, u, mål, o);
      else for (let j = 0; j < n; j++) mål[o + j] = v[a + j] + (v[b + j] - v[a + j]) * u;
    }
  }

  /** Globale matriser fra lokale TRS. */
  globale(T, R, S) {
    const G = this.G, tmp = Modell.tmp ??= new Float32Array(16);
    for (const i of this.rekke) {
      const lok = this.fast.get(i);
      if (lok) tmp.set(lok); else trs(T.subarray(i * 3, i * 3 + 3), R.subarray(i * 4, i * 4 + 4), S.subarray(i * 3, i * 3 + 3), tmp, 0);
      const f = this.forelder[i];
      if (f < 0) G.set(tmp, i * 16); else mul(G, f * 16, tmp, 0, G, i * 16);
    }
    return G;
  }

  /** Leddmatrisene (3 rader per ledd) for shaderen. */
  leddRader(G, ut) {
    const m = Modell.m ??= new Float32Array(16);
    this.ledd.forEach((j, i) => {
      if (this.invBind) mul(G, j * 16, this.invBind, i * 16, m, 0); else m.set(G.subarray(j * 16, j * 16 + 16));
      for (let r = 0; r < 3; r++) { ut[i * 12 + r * 4] = m[r]; ut[i * 12 + r * 4 + 1] = m[4 + r]; ut[i * 12 + r * 4 + 2] = m[8 + r]; ut[i * 12 + r * 4 + 3] = m[12 + r]; }
    });
    return ut;
  }

  /** Mål figuren i hvilestilling: skala til HØYDE og origo midt mellom føttene. */
  målHvile() {
    const T = new Float32Array(this.T0), R = new Float32Array(this.R0), S = new Float32Array(this.S0);
    const klipp = this.klippFor("sta");
    this.sample(klipp, 0, T, R, S);
    const G = this.globale(T, R, S), rader = this.leddRader(G, new Float32Array(MAKS_LEDD * 12));
    let min = [Infinity, Infinity, Infinity], maks = [-Infinity, -Infinity, -Infinity];
    for (const p of this.primitiver) {
      const P = p.pos.data, J = p.ledd.data, W = p.vekt.data, ws = p.vekt.normalisert ? (p.vekt.type === 5121 ? 255 : 65535) : 1;
      for (let v = 0; v < p.pos.antall; v += 3) {
        const q = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          const w = W[v * 4 + k] / ws; if (!w) continue;
          const j = J[v * 4 + k] * 12;
          for (let r = 0; r < 3; r++) q[r] += w * (rader[j + r * 4] * P[v * 3] + rader[j + r * 4 + 1] * P[v * 3 + 1] + rader[j + r * 4 + 2] * P[v * 3 + 2] + rader[j + r * 4 + 3]);
        }
        for (let r = 0; r < 3; r++) { min[r] = Math.min(min[r], q[r]); maks[r] = Math.max(maks[r], q[r]); }
      }
    }
    const h = maks[1] - min[1];
    this.skala = h > 0 ? HØYDE / h : 1;
    this.origo = [(min[0] + maks[0]) / 2, min[1], (min[2] + maks[2]) / 2];
  }
}

function slerp(a, ao, b, bo, u, ut, o) {
  let ax = a[ao], ay = a[ao + 1], az = a[ao + 2], aw = a[ao + 3], bx = b[bo], by = b[bo + 1], bz = b[bo + 2], bw = b[bo + 3];
  let d = ax * bx + ay * by + az * bz + aw * bw;
  if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let k0 = 1 - u, k1 = u;
  if (d < 0.9995) { const θ = Math.acos(d), s = Math.sin(θ); k0 = Math.sin((1 - u) * θ) / s; k1 = Math.sin(u * θ) / s; }
  let x = ax * k0 + bx * k1, y = ay * k0 + by * k1, z = az * k0 + bz * k1, w = aw * k0 + bw * k1;
  const l = Math.hypot(x, y, z, w) || 1;
  ut[o] = x / l; ut[o + 1] = y / l; ut[o + 2] = z / l; ut[o + 3] = w / l;
}

// ------------------------------------------------------------------ gevær (festes til høyre hånd)
// Kasser i geværets eget rom: z = langs løpet (framover), y = opp, x = til siden. Mål i meter.
function geværMesh() {
  const kasser = [
    [0, 0.02, 0.05, 0.05, 0.08, 0.42],   // kasse/mekanisme
    [0, 0.04, 0.42, 0.022, 0.022, 0.36], // løp
    [0, 0.0, -0.3, 0.045, 0.1, 0.26],    // kolbe
    [0, -0.08, 0.1, 0.035, 0.14, 0.07],  // magasin
    [0, -0.05, -0.04, 0.03, 0.1, 0.04],  // pistolgrep
    [0, 0.075, 0.08, 0.03, 0.03, 0.14],  // sikte
  ];
  const pos = [], nor = [], idx = [];
  for (const [cx, cy, cz, bx, by, bz] of kasser) {
    const s = [bx / 2, by / 2, bz / 2];
    for (const [ax, sg] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
      const n = [0, 0, 0]; n[ax] = sg;
      const u = (ax + 1) % 3, v = (ax + 2) % 3, base = pos.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = [0, 0, 0]; p[ax] = sg * s[ax]; p[u] = a * s[u]; p[v] = b * s[v];
        pos.push(cx + p[0], cy + p[1], cz + p[2]); nor.push(...n);
      }
      if (sg > 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3); else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint16Array(idx), munning: [0, 0.04, 0.6] };
}
// Geværet ligger i høyre hånd og peker mot venstre hånd (støttehånda), så det passer uansett hvordan
// håndleddene er rigget. grep = punktet i geværet som ligger i høyre hånd, maksHender = lengste avstand (m) mellom
// hendene før vi regner med at han har sluppet (faller): da peker det rett fram.
export const GEVÆR = { grep: [0, -0.05, -0.09], maksHender: 0.75 };

// ------------------------------------------------------------------ WebGL2
const VS = `#version 300 es
in vec3 aPos;
in vec3 aNor;
in vec2 aUV;
in vec4 aLedd;
in vec4 aVekt;
in vec4 aCol;
uniform vec4 uJ[${MAKS_LEDD * 3}];
uniform int uStiv;
uniform mat4 uStivM;
uniform vec3 uOrigo;
uniform float uSkala;
uniform vec2 uYaw;            // cos, sin
uniform vec2 uRett;
uniform vec2 uInn;            // verden: bort fra oss (x, z)
uniform vec2 uFot;
uniform vec4 uAkse;
uniform vec4 uRam;
out vec3 vNor;
out vec2 vUV;
out vec4 vCol;
mat4 ledd(float i) {
  int k = int(i + 0.5) * 3;
  vec4 a = uJ[k], b = uJ[k + 1], c = uJ[k + 2];
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
void main() {
  mat4 M = uStiv == 1 ? uStivM : aVekt.x * ledd(aLedd.x) + aVekt.y * ledd(aLedd.y) + aVekt.z * ledd(aLedd.z) + aVekt.w * ledd(aLedd.w);
  vec3 m = ((M * vec4(aPos, 1.0)).xyz - uOrigo) * uSkala;
  vec3 n = mat3(M) * aNor;
  vec3 w = vec3(uYaw.x * m.x + uYaw.y * m.z, m.y, -uYaw.y * m.x + uYaw.x * m.z);
  vNor = normalize(vec3(uYaw.x * n.x + uYaw.y * n.z, n.y, -uYaw.y * n.x + uYaw.x * n.z));
  vUV = aUV;
  vCol = aCol;
  float a = dot(w.xz, uRett), dyb = dot(w.xz, uInn);
  vec2 s = uFot + uAkse.xy * a + uAkse.zw * w.y;
  gl_Position = vec4(s.x * uRam.x + uRam.y, -(s.y * uRam.z + uRam.w), clamp(dyb / 4.0, -1.0, 1.0), 1.0);
}`;
const FS = `#version 300 es
precision mediump float;
in vec3 vNor;
in vec2 vUV;
in vec4 vCol;
uniform sampler2D uTex;
uniform int uHarTex;
uniform vec4 uFarge;
uniform vec3 uLys;            // mot sola (verden)
uniform vec3 uKamo;           // bakkefargen (0-1)
uniform vec3 uDis;
uniform float uLuft;
uniform float uMork;
out vec4 farge;
void main() {
  vec4 c = uFarge * vCol;
  if (uHarTex == 1) c *= texture(uTex, vUV);
  vec3 n = normalize(vNor);
  float dif = max(dot(n, uLys), 0.0);
  float him = mix(0.42, 0.62, n.y * 0.5 + 0.5);
  vec3 f = c.rgb * uMork;
  f = mix(f, f * (uKamo / max(0.15, dot(uKamo, vec3(0.3, 0.59, 0.11)))) , 0.18); // litt farge fra bakken
  f *= him + 0.75 * dif;
  f = mix(f, uDis, uLuft);
  farge = vec4(f, 1.0);
}`;

// ------------------------------------------------------------------ uniform
// Mixamo-figurene har gjerne politi-/SWAT-uniform. Blått og grått stoff farges om til et skogsmønster (lysheten fra
// teksturen beholdes, så folder og sømmer synes), og lys skrift på svart utstyr dempes. Ansikt og hud røres ikke.
export const UNIFORM = {
  kamuflasje: true,
  farger: [[96, 104, 66], [58, 70, 42], [92, 76, 52], [38, 40, 32]],   // grunnfarge, mørk grønn, brun, nesten svart
};
function kamufler(bmp) {
  const w = bmp.width, h = bmp.height, c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  const bilde = g.getImageData(0, 0, w, h), d = bilde.data;
  // Verdistøy på et 64×64-gitter (fast frø, så alle soldatene ser like ut)
  const tab = new Float32Array(64 * 64);
  let frø = 1234567;
  for (let i = 0; i < tab.length; i++) { frø = (frø * 1103515245 + 12345) >>> 0; tab[i] = (frø >>> 8) / 16777216; }
  const støy = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = tab[(xi & 63) + (yi & 63) * 64], b = tab[((xi + 1) & 63) + (yi & 63) * 64];
    const c2 = tab[(xi & 63) + ((yi + 1) & 63) * 64], e = tab[((xi + 1) & 63) + ((yi + 1) & 63) * 64];
    return a + (b - a) * fx + (c2 - a) * fy + (a - b - c2 + e) * fx * fy;
  };
  const F = UNIFORM.farger;
  let p1 = 0, p2 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, r = d[i], gg = d[i + 1], b = d[i + 2];
    const L = 0.3 * r + 0.59 * gg + 0.11 * b, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    const blå = Math.min(1, Math.max(0, (b - r - 8) / 35));
    if (blå > 0) {
      if ((x & 1) === 0) {   // mønsteret regnes for annenhver piksel
        const u = x / w, v = y / h;
        p1 = støy(u * 14, v * 14) * 0.65 + støy(u * 37, v * 37) * 0.35;
        p2 = støy(u * 14 + 17.3, v * 14 + 5.1) * 0.65 + støy(u * 37 + 3.7, v * 37 + 9.2) * 0.35;
      }
      const f = p1 > 0.62 ? F[1] : p2 > 0.6 ? F[2] : p1 < 0.3 ? F[3] : F[0];
      const k = Math.min(1.5, Math.max(0.45, L / 135));
      d[i] = r + (f[0] * k - r) * blå; d[i + 1] = gg + (f[1] * k - gg) * blå; d[i + 2] = b + (f[2] * k - b) * blå;
    } else if (L > 140 && (mx - mn) < 0.18 * mx) {
      d[i] = 44; d[i + 1] = 44; d[i + 2] = 38;             // lys skrift og merker på utstyret
    } else {
      d[i + 2] = b * 0.88;                                  // svart utstyr: litt mot oliven
    }
  }
  g.putImageData(bilde, 0, 0);
  return c;
}

class Tegner {
  constructor(modell) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 256;
    const gl = c.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("WebGL2 mangler");
    if (gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) < MAKS_LEDD * 3 + 24) throw new Error("for få uniforms til skjelettet");
    this.lerret = c; this.gl = gl; this.m = modell;
    const prog = gl.createProgram();
    for (const [type, kilde] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, kilde); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    this.prog = prog;
    this.u = {};
    for (const n of ["uJ", "uStiv", "uStivM", "uOrigo", "uSkala", "uYaw", "uRett", "uInn", "uFot", "uAkse", "uRam", "uTex", "uHarTex", "uFarge", "uLys", "uKamo", "uDis", "uLuft", "uMork"])
      this.u[n] = gl.getUniformLocation(prog, n);
    const loc = (n) => gl.getAttribLocation(prog, n);
    this.loc = { pos: loc("aPos"), nor: loc("aNor"), uv: loc("aUV"), ledd: loc("aLedd"), vekt: loc("aVekt"), col: loc("aCol") };
    this.deler = modell.primitiver.map((p) => this.lastOpp(p));
    const gv = geværMesh();
    this.gevær = this.lastOpp({ pos: { data: gv.pos, n: 3, type: 5126 }, nor: { data: gv.nor, n: 3, type: 5126 }, idx: { data: gv.idx, type: 5123, antall: gv.idx.length } }, true);
    this.geværMunning = gv.munning;
    this.rader = new Float32Array(MAKS_LEDD * 12);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  }

  lastOpp(p, stiv = false) {
    const gl = this.gl, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const attr = (loc, a, n, norm = false) => {
      if (loc < 0) return;
      if (!a) { gl.disableVertexAttribArray(loc); return; }
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a.data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, a.type ?? gl.FLOAT, norm, 0, 0);
    };
    attr(this.loc.pos, p.pos, 3);
    attr(this.loc.nor, p.nor, 3);
    attr(this.loc.uv, p.uv, 2, !!p.uv?.normalisert);
    attr(this.loc.ledd, stiv ? null : p.ledd, 4);
    attr(this.loc.vekt, stiv ? null : p.vekt, 4, !!p.vekt?.normalisert);
    attr(this.loc.col, p.col, p.col?.n ?? 4, !!p.col?.normalisert);
    if (!p.col && this.loc.col >= 0) gl.vertexAttrib4f(this.loc.col, 1, 1, 1, 1);
    if (!p.nor && this.loc.nor >= 0) gl.vertexAttrib3f(this.loc.nor, 0, 0, 1);
    if (!p.uv && this.loc.uv >= 0) gl.vertexAttrib2f(this.loc.uv, 0, 0);
    let antall, idxType = null;
    if (p.idx) {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.idx.data, gl.STATIC_DRAW);
      antall = p.idx.antall; idxType = p.idx.type;
    } else antall = p.pos.data.length / 3;
    gl.bindVertexArray(null);
    // Materiale: grunnfarge og tekstur
    const pbr = p.materiale?.pbrMetallicRoughness ?? {};
    const del = { vao, antall, idxType, farge: pbr.baseColorFactor ?? (stiv ? [0.12, 0.12, 0.11, 1] : [0.45, 0.47, 0.35, 1]), tex: null };
    const ti = pbr.baseColorTexture?.index;
    if (ti != null) this.lastTekstur(ti).then((t) => { del.tex = t; this.påEndring?.(); }).catch((e) => console.warn("Figur: tekstur", e));
    return del;
  }

  lastTekstur(i) {
    const kilde = this.m.json.textures[i].source;
    this.teksturer ??= new Map();
    if (!this.teksturer.has(kilde)) this.teksturer.set(kilde, this.lagTekstur(kilde));
    return this.teksturer.get(kilde);
  }
  async lagTekstur(kilde) {
    const json = this.m.json, bilde = json.images[kilde];
    const bv = json.bufferViews[bilde.bufferView], bin = Tegner.bin;
    const blob = new Blob([bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength)], { type: bilde.mimeType });
    let bmp = await createImageBitmap(blob, { imageOrientation: "none" });
    if (UNIFORM.kamuflasje && !/head|face|skin|eye|hair|hode|ansikt/i.test(bilde.name ?? "")) bmp = kamufler(bmp);
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return t;
  }

  /**
   * Tegn én figur inn i g. a = {fot:{x,y}, akse:[hx,hy,ox,oy], rett:[x,z], inn:[x,z], yaw, lys:[x,y,z], kamo:[r,g,b], dis:[r,g,b], luft}
   * (skjermenheter som g bruker). G = globale matriser. Returnerer munningen på skjermen {x, y}.
   */
  tegn(g, G, a) {
    const gl = this.gl, m = this.m, L = this.lerret;
    // Utsnittet: rundt alle leddene (og geværet), med 0,45 m margin for kropp og utstyr
    const [hx, hy, ox, oy] = a.akse;
    let x0 = a.fot.x, y0 = a.fot.y, x1 = a.fot.x, y1 = a.fot.y;
    const utvid = (q) => { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); };
    for (const j of m.ledd) utvid(this.tilSkjerm([G[j * 16 + 12], G[j * 16 + 13], G[j * 16 + 14]], a));
    const Mg = m.hånd != null ? this.geværMatrise(G) : null;
    if (Mg) utvid(this.tilSkjerm(punktGjennom(Mg, 0, this.geværMunning), a));
    const marg = 0.45 * Math.max(Math.hypot(hx, hy), Math.hypot(ox, oy));
    x0 -= marg; y0 -= marg; x1 += marg; y1 += marg;
    const T = g.getTransform(), C = g.canvas;
    const dx0 = Math.max(0, Math.floor(T.a * x0 + T.e)), dy0 = Math.max(0, Math.floor(T.d * y0 + T.f));
    const dx1 = Math.min(C.width, Math.ceil(T.a * x1 + T.e)), dy1 = Math.min(C.height, Math.ceil(T.d * y1 + T.f));
    const w = Math.min(2048, dx1 - dx0), h = Math.min(2048, dy1 - dy0);
    if (w <= 0 || h <= 0) return null;
    if (L.width < w || L.height < h) { L.width = Math.max(L.width, Math.ceil(w / 128) * 128); L.height = Math.max(L.height, Math.ceil(h / 128) * 128); }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.prog);
    const u = this.u;
    gl.uniform4fv(u.uJ, m.leddRader(G, this.rader));
    gl.uniform3fv(u.uOrigo, m.origo); gl.uniform1f(u.uSkala, m.skala);
    gl.uniform2f(u.uYaw, Math.cos(a.yaw), Math.sin(a.yaw));
    gl.uniform2fv(u.uRett, a.rett); gl.uniform2fv(u.uInn, a.inn);
    gl.uniform2f(u.uFot, a.fot.x, a.fot.y); gl.uniform4fv(u.uAkse, a.akse);
    gl.uniform4f(u.uRam, T.a * 2 / w, (T.e - dx0) * 2 / w - 1, T.d * 2 / h, (T.f - dy0) * 2 / h - 1);
    gl.uniform3fv(u.uLys, a.lys); gl.uniform3fv(u.uKamo, a.kamo); gl.uniform3fv(u.uDis, a.dis); gl.uniform1f(u.uLuft, a.luft);
    gl.uniform1i(u.uTex, 0); gl.activeTexture(gl.TEXTURE0);
    const del = (d, stiv) => {
      gl.uniform1i(u.uStiv, stiv ? 1 : 0);
      gl.uniform4fv(u.uFarge, d.farge); gl.uniform1f(u.uMork, 1);
      gl.uniform1i(u.uHarTex, d.tex ? 1 : 0);
      if (d.tex) gl.bindTexture(gl.TEXTURE_2D, d.tex);
      gl.bindVertexArray(d.vao);
      if (d.idxType) gl.drawElements(gl.TRIANGLES, d.antall, d.idxType, 0); else gl.drawArrays(gl.TRIANGLES, 0, d.antall);
    };
    for (const d of this.deler) del(d, false);
    // Geväret i høyre hånd
    let munning = null;
    if (Mg) {
      gl.uniformMatrix4fv(u.uStivM, false, Mg);
      del(this.gevær, true);
      const p = punktGjennom(Mg, 0, this.geværMunning);
      munning = this.tilSkjerm(p, a);
    }
    gl.bindVertexArray(null);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    g.drawImage(L, 0, L.height - h, w, h, dx0, dy0, w, h);
    g.restore();
    return munning;
  }

  /**
   * Geværets matrise (modellens rom). Geværet sitter fast i høyre hånd, slik Mixamo-animasjonene er laget for. Grepet
   * måles én gang i siktestillingen («sikte», ellers «sta»): der peker geværet fra høyre mot venstre hånd.
   */
  geværMatrise(G) {
    if (!this.grep) this.målGrep();
    const M = this.geværM ??= new Float32Array(16);
    mul(this.håndUtenSkala(G, this.håndM ??= new Float32Array(16)), 0, this.grep, 0, M, 0);
    return M;
  }
  håndUtenSkala(G, ut) {
    const j = this.m.hånd * 16;
    for (let c = 0; c < 3; c++) {
      const l = Math.hypot(G[j + c * 4], G[j + c * 4 + 1], G[j + c * 4 + 2]) || 1;
      for (let r = 0; r < 3; r++) ut[c * 4 + r] = G[j + c * 4 + r] / l;
      ut[c * 4 + 3] = 0;
    }
    ut[12] = G[j + 12]; ut[13] = G[j + 13]; ut[14] = G[j + 14]; ut[15] = 1;
    return ut;
  }
  målGrep() {
    const m = this.m, T = new Float32Array(m.T0), R = new Float32Array(m.R0), S = new Float32Array(m.S0);
    m.sample(m.klippFor("sikte"), 0, T, R, S);
    const G = m.globale(T, R, S), ref = this.geværMellomHender(G), H = this.håndUtenSkala(G, new Float32Array(16));
    const Hi = new Float32Array(16);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) Hi[c * 4 + r] = H[r * 4 + c];
    for (let r = 0; r < 3; r++) Hi[12 + r] = -(Hi[r] * H[12] + Hi[4 + r] * H[13] + Hi[8 + r] * H[14]);
    Hi[15] = 1;
    this.grep = new Float32Array(16);
    mul(Hi, 0, ref, 0, this.grep, 0);
  }
  /** Hvor mye geværet peker til siden for hofta i et sikteklipp (rad, ved slutten av kastet). Regnes ved lasting. */
  siktevri(klipp) {
    if (!klipp || !SIKTEKLIPP.has(klipp.navn) || this.m.hånd == null) return 0;
    if (klipp.vri == null) {
      const m = this.m, T = new Float32Array(m.T0), R = new Float32Array(m.R0), S = new Float32Array(m.S0);
      m.sample(klipp, klipp.navn === "kaste" ? klipp.lengde : 0, T, R, S);
      const M = this.geværMatrise(m.globale(T, R, S)), v = Math.atan2(M[8], M[10]);
      klipp.vri = Math.abs(v) < 0.7 ? v : 0;
    }
    return klipp.vri;
  }
  /** Geværet ved høyre hånd, pekende mot venstre hånd, oppover langs figurens y. */
  geværMellomHender(G) {
    const m = this.m, j = m.hånd * 16, k = 1 / m.skala;
    const pR = [G[j + 12], G[j + 13], G[j + 14]];
    let dir = [0, 0, 1];
    if (m.venstreHånd != null) {
      const l = m.venstreHånd * 16, d = [G[l + 12] - pR[0], G[l + 13] - pR[1], G[l + 14] - pR[2]], len = Math.hypot(...d);
      if (len * m.skala > 0.08 && len * m.skala < GEVÆR.maksHender) dir = d.map((x) => x / len);
    }
    let up = [0, 1, 0];
    const dp = dir[1];
    up = up.map((x, i) => x - dp * dir[i]);
    let ul = Math.hypot(...up);
    if (ul < 1e-3) { up = [0, 0, 1]; ul = 1; }
    up = up.map((x) => x / ul);
    const x = [up[1] * dir[2] - up[2] * dir[1], up[2] * dir[0] - up[0] * dir[2], up[0] * dir[1] - up[1] * dir[0]];
    const M = new Float32Array(16);
    M.set([x[0] * k, x[1] * k, x[2] * k, 0, up[0] * k, up[1] * k, up[2] * k, 0, dir[0] * k, dir[1] * k, dir[2] * k, 0]);
    const g = GEVÆR.grep;
    for (let i = 0; i < 3; i++) M[12 + i] = pR[i] - (x[i] * g[0] + up[i] * g[1] + dir[i] * g[2]) * k;
    M[15] = 1;
    return M;
  }

  tilSkjerm(p, a) {
    const m = this.m, c = Math.cos(a.yaw), s = Math.sin(a.yaw);
    const x = (p[0] - m.origo[0]) * m.skala, y = (p[1] - m.origo[1]) * m.skala, z = (p[2] - m.origo[2]) * m.skala;
    const wx = c * x + s * z, wz = -s * x + c * z;
    const u = wx * a.rett[0] + wz * a.rett[1];
    return { x: a.fot.x + a.akse[0] * u + a.akse[2] * y, y: a.fot.y + a.akse[1] * u + a.akse[3] * y };
  }
}
function eulerQ(x, y, z) {
  const cx = Math.cos(x / 2), sx = Math.sin(x / 2), cy = Math.cos(y / 2), sy = Math.sin(y / 2), cz = Math.cos(z / 2), sz = Math.sin(z / 2);
  return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}

// ------------------------------------------------------------------ animasjon per soldat
/** Klippet for soldatens tilstand: {navn, løkke, varighet (s), maksFart, hold}. forrige = navnet på klippet han var i. */
function klippForTilstand(s, forrige, m) {
  switch (s.modus) {
    case "reiser": return { navn: "reise", løkke: false, varighet: s.varighet / 1000 };
    case "løper": return { navn: "lope", løkke: true, fart: s.fart / (m.fart.lope ?? LØPEFART) };
    case "kaster": return { navn: "kaste", løkke: false, varighet: Math.max(0.6, s.varighet / 1000), maksFart: MAKS_KASTEFART };
    case "ligger": return { navn: "ligge", løkke: true };
    case "kneler": return { navn: "kne", løkke: true };
    case "skyter": return { navn: s.liggendeSkyting ? "skyte_ligg" : "skyte_kne", løkke: true };
    case "faller": case "død": {
      const navn = LIGGENDE.has(forrige) ? "falle_ligg" : KNESTÅENDE.has(forrige) ? "falle_kne" : "falle";
      return { navn, løkke: false, maksTid: MAKS_FALLTID, fall: true };
    }
  }
  return { navn: "sta", løkke: true };
}

// ------------------------------------------------------------------ offentlig
export class Figurer {
  constructor() {
    this.klar = false;
    this.feil = null;
    this.påKlar = null;
  }

  /** Last modellen (første fil som finnes). */
  async last(filer) {
    for (const url of filer) {
      try {
        const { json, bin } = await lastGLB(url);
        Tegner.bin = bin;
        const modell = new Modell(json, bin);
        this.tegner = new Tegner(modell);
        for (const k of modell.klipp.values()) this.tegner.siktevri(k);   // måler også grepet (bruker modellens G)
        this.tegner.påEndring = () => this.påKlar?.();
        this.modell = modell;
        this.T = new Float32Array(modell.N * 3); this.R = new Float32Array(modell.N * 4); this.S = new Float32Array(modell.N * 3);
        this.T2 = new Float32Array(modell.N * 3); this.R2 = new Float32Array(modell.N * 4); this.S2 = new Float32Array(modell.N * 3);
        this.klar = true; this.fil = url; this.feil = null;
        this.påKlar?.();
        return true;
      } catch (e) { this.feil = e; }
    }
    return false;
  }

  get klippnavn() { return this.modell ? [...this.modell.klipp.keys()] : []; }

  /** Tid inn i klippet for soldatens animasjon (s.anim holdes oppdatert her). */
  posisjon(s, nå) {
    const A = s.anim ??= {};
    if (A.t0 !== s.t0 || A.modus !== s.modus) {
      const fraModus = A.modus;
      A.t0 = s.t0; A.modus = s.modus;
      if (s.modus === "død" && fraModus === "faller" && A.def?.fall) return A;   // fallet spilles ferdig og blir liggende
      // Kastet ned spilles ferdig før han ligger (klippet kan være lengre enn tiden spillet gir kastet)
      if (s.modus === "ligger" && A.def?.navn === "kaste" && A.klipp && this.tid(A, nå) < A.klipp.lengde - 0.03) { A.kø = true; return A; }
      this.byttKlipp(A, s, nå);
      if (s.modus === "død" && !A.fra) A.start = nå - 1e5;   // var død fra før: ligg i sluttstillingen
    } else if (A.kø && this.tid(A, nå) >= A.klipp.lengde - 0.03) {
      A.kø = false;
      this.byttKlipp(A, s, nå, 250);
    }
    return A;
  }
  /** Ny tilstand: frys det forrige klippet der det var, og gli over til det nye. */
  byttKlipp(A, s, nå, overgang) {
    if (A.klipp) A.fra = { klipp: A.klipp, tid: this.tid(A, nå) };
    const k = klippForTilstand(s, A.klipp?.navn, this.modell);
    A.klipp = this.modell.klippFor(k.navn); A.def = k; A.start = nå; A.kø = false;
    A.overgang = overgang ?? Math.max(150, s.overgang || 0);
  }
  tid(A, nå) {
    const k = A.klipp, d = A.def;
    if (!k) return 0;
    const sek = (nå - A.start) / 1000;
    if (d.løkke) return (sek * (d.fart ?? 1) + (A.fase ?? 0)) % k.lengde;
    let fart = d.varighet ? k.lengde / Math.max(0.2, d.varighet) : d.maksTid ? Math.max(1, k.lengde / d.maksTid) : 1;
    if (d.maksFart) fart = Math.min(fart, d.maksFart);
    return Math.min(k.lengde, sek * fart);
  }

  /**
   * Tegn soldat s. a = ankeret (se Tegner.tegn) uten yaw – den regnes ut her. Returnerer munningen på skjermen.
   */
  tegn(g, s, nå, a) {
    const m = this.modell, A = this.posisjon(s, nå);
    A.fase ??= s.frø * 10;
    m.sample(A.klipp, this.tid(A, nå), this.T, this.R, this.S);
    const k = A.fra ? Math.min(1, (nå - A.start) / A.overgang) : 1;
    if (k < 1) {
      m.sample(A.fra.klipp, A.fra.tid, this.T2, this.R2, this.S2);
      const u = k * k * (3 - 2 * k);
      for (let i = 0; i < m.N; i++) {
        for (let j = 0; j < 3; j++) { this.T[i * 3 + j] = this.T2[i * 3 + j] + (this.T[i * 3 + j] - this.T2[i * 3 + j]) * u; this.S[i * 3 + j] = this.S2[i * 3 + j] + (this.S[i * 3 + j] - this.S2[i * 3 + j]) * u; }
        slerp(this.R2, i * 4, this.R, i * 4, u, this.R, i * 4);
      }
    } else A.fra = null;
    // Dukker (holdt nede): hodet ned mot bakken
    if (s.dukker && s.modus === "ligger" && m.hode != null) {
      const q = eulerQ(0.6, 0, 0), o = m.hode * 4, r = [this.R[o], this.R[o + 1], this.R[o + 2], this.R[o + 3]];
      const [x, y, z, w] = r, [qx, qy, qz, qw] = q;
      this.R[o] = w * qx + x * qw + y * qz - z * qy; this.R[o + 1] = w * qy - x * qz + y * qw + z * qx;
      this.R[o + 2] = w * qz + x * qy - y * qx + z * qw; this.R[o + 3] = w * qw - x * qx - y * qy - z * qz;
    }
    const G = m.globale(this.T, this.R, this.S);
    // Retning: mot målet for byksen når han løper, ellers mot oss. Dreier mykt.
    let mål;
    if (s.modus === "løper" && s.byksMål) mål = Math.atan2(s.byksMål.x - s.x, s.byksMål.z - s.z);
    else if (s.levende) mål = Math.atan2(-s.x, -s.z) - (A.klipp?.vri ?? 0);
    else mål = s.yaw ?? Math.atan2(-s.x, -s.z);
    if (s.yaw == null) s.yaw = mål;
    let d = ((mål - s.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const dt = Math.min(0.1, (nå - (s.yawT ?? nå)) / 1000);
    s.yaw += d * Math.min(1, dt * 6); s.yawT = nå;
    return this.tegner.tegn(g, G, { ...a, yaw: s.yaw });
  }
}
