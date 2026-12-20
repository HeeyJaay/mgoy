// Partikler: tegner støv, utkast, dråper, blader og gnister fra nedslagene. Med WebGL tegnes alt på et eget
// (usynlig) lerret og kopieres så inn i 2D-scenen – samme metode som våpenmodellen (modell3d.js). Det gir
// tusenvis av partikler, myke kanter og lys på støvet uten at nettbrettet blir tregt under lange byger.
//
// Støvskyene er «flipbøker»: 16 bilder per variant av en sky som blåses ut, folder seg og løser seg opp.
// De lages én gang i appen med en støyfunksjon på skjermkortet (ingen bildefiler). Hvert bilde lagrer
// tettheten og helningen i den (gradienten), så skyene får lys og skygge fra sola når de tegnes.
// Uten WebGL tegnes det samme enklere i 2D (myke runde skyer og streker).
//
// Bruk (fra nedslag.js / vapen.js):  const T = tegnerFor(g); T.gruppe(dybde); T.sky(…); T.strek(…); …; T.tegn();
// Koordinatene er de samme som 2D-scenen bruker (skjermpunkter fra proj()); T.tegn() kopierer inn i g.

const RUTE = 128, BILDER = 16, VARIANTER = 8; // atlas: 16 × 8 ruter à 128 px = 2048 × 1024
export const SKYVARIANTER = VARIANTER;
const SOL = [-0.5, 0.866];                    // retning mot sola i skjermen, y opp (opp til venstre, som skyggene)

// (Shaderkoden må være ren ASCII.)
const STØY = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s / 0.97;
}`;

// Lager atlaset: én rute per (bilde, variant). f = 0 rett etter nedslaget, 1 = nesten oppløst.
const ATLAS_VS = `attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;
const ATLAS_FS = `precision highp float;
${STØY}
float dens(vec2 p, float f, float s) {
  vec2 o = vec2(s * 7.13, s * 3.71);
  float R = mix(0.62, 0.95, sqrt(f));
  vec2 q = p / R;
  vec2 w = vec2(fbm(q * 1.1 + o + f * 0.7), fbm(q * 1.1 + o + vec2(5.2, 1.3) - f * 0.6)) - 0.5;
  float n = fbm(q * 2.0 + w * (1.2 + 1.6 * f) + o * 1.3 + vec2(0.0, -f * 0.9));
  float r = length(q + w * 0.35);
  float kant = 1.0 - smoothstep(0.2 + 0.15 * f, 1.0, r + (n - 0.5) * (0.6 + 0.5 * f));
  float d = kant * (0.3 + 1.0 * n);
  d *= smoothstep(0.0, 0.3, n + 0.45 - 0.7 * f);
  d *= 1.0 - 0.3 * f;
  d *= 1.0 - smoothstep(0.82, 1.0, length(p));
  return clamp(d * 1.2, 0.0, 1.0);
}
void main() {
  vec2 c = gl_FragCoord.xy / ${RUTE}.0;
  float bilde = floor(c.x), variant = floor(c.y);
  vec2 p = fract(c) * 2.0 - 1.0;
  float f = bilde / ${BILDER - 1}.0, s = variant + 1.0;
  float e = 0.03;
  float d = dens(p, f, s);
  float gx = (dens(p + vec2(e, 0.0), f, s) - dens(p - vec2(e, 0.0), f, s)) / (2.0 * e);
  float gy = (dens(p + vec2(0.0, e), f, s) - dens(p - vec2(0.0, e), f, s)) / (2.0 * e);
  gl_FragColor = vec4(d, clamp(gx * 0.08 + 0.5, 0.0, 1.0), clamp(gy * 0.08 + 0.5, 0.0, 1.0), 1.0);
}`;

const VS = `attribute vec2 aPos;
attribute vec2 aUV;
attribute vec4 aCol;
attribute vec4 aPar;
uniform vec4 uRam;
varying vec2 vUV;
varying vec4 vCol;
varying vec4 vPar;
void main() {
  vUV = aUV; vCol = aCol; vPar = aPar;
  gl_Position = vec4(aPos.x * uRam.x + uRam.y, -(aPos.y * uRam.z + uRam.w), 0.0, 1.0);
}`;

// Typer: 0 sky (atlas, lys/skygge), 1 strek, 2 strek som lyser (gnist), 3 blad, 4 myk prikk, 5 lysende prikk
const FS = `precision mediump float;
uniform sampler2D uAtlas;
uniform vec2 uSol;
varying vec2 vUV;
varying vec4 vCol;
varying vec4 vPar;
vec4 rute(float bilde, float variant, vec2 uv) {
  vec2 t = (uv * 0.5 + 0.5) * ${(RUTE - 2) / RUTE} + ${1 / RUTE};
  return texture2D(uAtlas, vec2((bilde + t.x) / ${BILDER}.0, (variant + t.y) / ${VARIANTER}.0));
}
void main() {
  float type = vPar.x;
  if (type < 0.5) {
    float fr = clamp(vPar.y, 0.0, ${BILDER - 1}.0), f0 = floor(fr), f1 = min(f0 + 1.0, ${BILDER - 1}.0);
    vec4 s = mix(rute(f0, vPar.z, vUV), rute(f1, vPar.z, vUV), fr - f0);
    float c = cos(vPar.w), sn = sin(vPar.w);
    vec2 L = vec2(c * uSol.x + sn * uSol.y, -sn * uSol.x + c * uSol.y);
    vec2 gr = (s.gb - 0.5) / 0.08;
    vec3 n = normalize(vec3(-gr * 0.22, 1.0));
    float lam = dot(n, normalize(vec3(L, 0.8)));
    float opp = sn * vUV.x + c * vUV.y;
    float lys = (0.72 + 0.4 * lam) * mix(0.86, 1.06, clamp(opp * 0.5 + 0.5, 0.0, 1.0));
    float a = clamp(s.r * vCol.a, 0.0, 1.0);
    gl_FragColor = vec4(vCol.rgb * lys * a, a);
  } else if (type < 2.5) {
    vec2 q = vec2(max(abs(vUV.x) - vPar.y, 0.0), vUV.y);
    float a = clamp(vPar.z + 0.5 - length(q), 0.0, 1.0) * vCol.a;
    gl_FragColor = type < 1.5 ? vec4(vCol.rgb * a, a) : vec4(vCol.rgb * a, 0.0);
  } else if (type < 3.5) {
    float a = clamp((1.0 - length(vUV)) * vPar.z, 0.0, 1.0) * vCol.a;
    gl_FragColor = vec4(vCol.rgb * vPar.y * a, a);
  } else {
    float a = (1.0 - smoothstep(0.15, 1.0, length(vUV))) * vCol.a;
    gl_FragColor = type < 4.5 ? vec4(vCol.rgb * a, a) : vec4(vCol.rgb * a, 0.0);
  }
}`;

const PER_HJØRNE = 12, PER_FIRKANT = PER_HJØRNE * 4, MAKS_FIRKANTER = 16000;

class GLTegner {
  constructor() {
    const c = document.createElement("canvas");
    c.width = 512; c.height = 512;
    const gl = c.getContext("webgl", { antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("WebGL mangler");
    this.lerret = c; this.gl = gl;
    this.prog = this.program(VS, FS);
    this.loc = {}; for (const a of ["aPos", "aUV", "aCol", "aPar"]) this.loc[a] = gl.getAttribLocation(this.prog, a);
    this.u = {}; for (const n of ["uRam", "uAtlas", "uSol"]) this.u[n] = gl.getUniformLocation(this.prog, n);
    this.atlas = this.lagAtlas();
    this.data = new Float32Array(MAKS_FIRKANTER * PER_FIRKANT);
    this.ut = new Float32Array(MAKS_FIRKANTER * PER_FIRKANT);
    this.vbuf = gl.createBuffer();
    const idx = new Uint16Array(MAKS_FIRKANTER / 4 * 6 * 4); // nok for 16 000 firkanter i bolker på 16 383
    const bolk = Math.min(MAKS_FIRKANTER, 16383);
    for (let i = 0; i < bolk; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    this.bolk = bolk;
    this.ibuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx.subarray(0, bolk * 6), gl.STATIC_DRAW);
    this.nullstill();
  }

  program(vs, fs) {
    const gl = this.gl, prog = gl.createProgram();
    for (const [type, kilde] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, kilde); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    return prog;
  }

  /** Lag støvatlaset på skjermkortet (én gang). */
  lagAtlas() {
    const gl = this.gl, B = RUTE * BILDER, H = RUTE * VARIANTER;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, B, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const prog = this.program(ATLAS_VS, ATLAS_FS);
    gl.useProgram(prog);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, B, H);
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(a);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb); gl.deleteBuffer(b); gl.deleteProgram(prog);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return tex;
  }

  nullstill() {
    this.n = 0; this.grupper = [];
    this.minX = Infinity; this.minY = Infinity; this.maxX = -Infinity; this.maxY = -Infinity;
  }

  /** Start en ny gruppe (ett nedslag). Gruppene tegnes bakerst først. */
  gruppe(dybde) {
    const s = this.grupper.at(-1);
    if (s) s.slutt = this.n;
    this.grupper.push({ dybde, start: this.n, slutt: this.n });
  }

  hjørne(o, x, y, u, v, c, a, p0, p1, p2, p3) {
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = u; d[o + 3] = v;
    d[o + 4] = c[0] / 255; d[o + 5] = c[1] / 255; d[o + 6] = c[2] / 255; d[o + 7] = a;
    d[o + 8] = p0; d[o + 9] = p1; d[o + 10] = p2; d[o + 11] = p3;
    if (x < this.minX) this.minX = x; if (x > this.maxX) this.maxX = x;
    if (y < this.minY) this.minY = y; if (y > this.maxY) this.maxY = y;
  }
  /** Firkant med midtpunkt (x, y), halvakser ax (langs) og ay (på tvers), dreid φ (mot klokka på skjermen). */
  firkant(x, y, ax, ay, φ, uMaks, vMaks, c, a, p0, p1, p2, p3) {
    if (this.n >= MAKS_FIRKANTER || !(a > 0.002)) return;
    if (!this.grupper.length) this.gruppe(0);
    const cs = Math.cos(φ), sn = Math.sin(φ), o = this.n * PER_FIRKANT;
    const P = (u, v) => [x + u * ax * cs - v * ay * sn, y - (u * ax * sn + v * ay * cs)];
    let q = P(-1, -1); this.hjørne(o, q[0], q[1], -uMaks, -vMaks, c, a, p0, p1, p2, p3);
    q = P(1, -1); this.hjørne(o + PER_HJØRNE, q[0], q[1], uMaks, -vMaks, c, a, p0, p1, p2, p3);
    q = P(1, 1); this.hjørne(o + 2 * PER_HJØRNE, q[0], q[1], uMaks, vMaks, c, a, p0, p1, p2, p3);
    q = P(-1, 1); this.hjørne(o + 3 * PER_HJØRNE, q[0], q[1], -uMaks, vMaks, c, a, p0, p1, p2, p3);
    this.n++;
  }

  /** Støvsky: radius r (skjermenheter), aspekt = bredde/høyde, fase 0–1 (bildet i flipboka), variant 0–7. */
  sky(x, y, r, aspekt, φ, c, a, fase, variant) {
    // Teksturen dekker i snitt omtrent halve ruta: skru opp, så skya blir like synlig som en jevn sky
    this.firkant(x, y, r * Math.sqrt(aspekt), r / Math.sqrt(aspekt), φ, 1, 1, c, Math.min(1, a * 1.8), 0, fase * (BILDER - 1), variant % VARIANTER, φ);
  }
  /** Strek (kastet partikkel med bevegelsesuskarphet) fra (x0, y0) til (x1, y1), bredde w. */
  strek(x0, y0, x1, y1, w, c, a, lyser = false) {
    const sc = this.sc, dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
    let r = w / 2;
    const rMin = 0.55 / sc;
    if (r < rMin) { a *= r / rMin; r = rMin; }
    const pad = r + 1 / sc, φ = L > 1e-6 ? Math.atan2(-dy, dx) : 0;
    this.firkant((x0 + x1) / 2, (y0 + y1) / 2, L / 2 + pad, pad, φ, (L / 2 + pad) * sc, pad * sc, c, a, lyser ? 2 : 1, L / 2 * sc, r * sc, 0);
  }
  /** Blad: ellipse b × h, dreid φ, lys = 0–1 (hvor mye det vender mot oss/sola). */
  blad(x, y, b, h, φ, c, a, lys) {
    const sc = this.sc, min = 0.6 / sc;
    if (b < min) { a *= b / min; b = min; }
    if (h < min) { a *= h / min; h = min; }
    this.firkant(x, y, b, h, φ, 1, 1, c, a, 3, lys, Math.max(1, Math.min(b, h) * sc), 0);
  }
  /** Myk prikk (dråpe, glimt) med radius r. */
  prikk(x, y, r, c, a, lyser = false) {
    const min = 0.7 / this.sc;
    if (r < min) { a *= (r / min) ** 2; r = min; }
    this.firkant(x, y, r, r, 0, 1, 1, c, a, lyser ? 5 : 4, 0, 0, 0);
  }

  /** Kopier alt som er lagt inn siden sist, inn i 2D-scenen g. */
  tegn() {
    const g = this.g, n = this.n;
    if (!g || !n) { this.nullstill(); return; }
    const T = g.getTransform(), C = g.canvas;
    const dx0 = Math.max(0, Math.floor(T.a * this.minX + T.e)), dy0 = Math.max(0, Math.floor(T.d * this.minY + T.f));
    const dx1 = Math.min(C.width, Math.ceil(T.a * this.maxX + T.e)), dy1 = Math.min(C.height, Math.ceil(T.d * this.maxY + T.f));
    const w = Math.min(4096, dx1 - dx0), h = Math.min(4096, dy1 - dy0);
    if (w <= 0 || h <= 0) { this.nullstill(); return; }
    const gl = this.gl, L = this.lerret;
    if (L.width < w || L.height < h) { L.width = Math.max(L.width, Math.ceil(w / 256) * 256); L.height = Math.max(L.height, Math.ceil(h / 256) * 256); }
    // Gruppene bakerst først
    this.grupper.at(-1).slutt = n;
    const rekke = this.grupper.slice().sort((a, b) => b.dybde - a.dybde);
    let m = 0;
    for (const gr of rekke) { this.ut.set(this.data.subarray(gr.start * PER_FIRKANT, gr.slutt * PER_FIRKANT), m * PER_FIRKANT); m += gr.slutt - gr.start; }

    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform4f(this.u.uRam, T.a * 2 / w, (T.e - dx0) * 2 / w - 1, T.d * 2 / h, (T.f - dy0) * 2 / h - 1);
    gl.uniform2f(this.u.uSol, SOL[0], SOL[1]);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(this.u.uAtlas, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.ut.subarray(0, m * PER_FIRKANT), gl.STREAM_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibuf);
    const S = PER_HJØRNE * 4;
    const lok = [["aPos", 2, 0], ["aUV", 2, 8], ["aCol", 4, 16], ["aPar", 4, 32]];
    for (let start = 0; start < m; start += this.bolk) {
      const k = Math.min(this.bolk, m - start), base = start * 4 * S;
      for (const [navn, ant, off] of lok) {
        gl.enableVertexAttribArray(this.loc[navn]);
        gl.vertexAttribPointer(this.loc[navn], ant, gl.FLOAT, false, S, base + off);
      }
      gl.drawElements(gl.TRIANGLES, k * 6, gl.UNSIGNED_SHORT, 0);
    }
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    g.drawImage(L, 0, L.height - h, w, h, dx0, dy0, w, h);
    g.restore();
    this.nullstill();
  }
}

// ------------------------------------------------------------------ 2D (uten WebGL)
const puffer = new Map();
function puff(c) {
  const nøkkel = c.map((v) => v | 0).join(",");
  if (puffer.has(nøkkel)) return puffer.get(nøkkel);
  const l = document.createElement("canvas"); l.width = l.height = 64;
  const g = l.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${nøkkel},1)`); gr.addColorStop(0.45, `rgba(${nøkkel},.7)`); gr.addColorStop(1, `rgba(${nøkkel},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  if (puffer.size > 300) puffer.clear();
  puffer.set(nøkkel, l);
  return l;
}
const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

class Tegner2D {
  gruppe() {}
  tegn() { const g = this.g; if (g) { g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; } }
  sky(x, y, r, aspekt, φ, c, a, fase) {
    const g = this.g, rx = r * Math.sqrt(aspekt) * (1 - 0.25 * fase), ry = r / Math.sqrt(aspekt) * (1 - 0.25 * fase);
    g.globalAlpha = Math.min(1, a) * 0.8;
    g.drawImage(puff(c), x - rx, y - ry, rx * 2, ry * 2);
    g.globalAlpha = 1;
  }
  strek(x0, y0, x1, y1, w, c, a, lyser) {
    const g = this.g;
    g.globalAlpha = Math.min(1, a * Math.min(1, w * this.sc)); g.globalCompositeOperation = lyser ? "lighter" : "source-over";
    g.strokeStyle = rgb(c); g.lineWidth = Math.max(1 / this.sc, w); g.lineCap = "round";
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1 + 0.01, y1); g.stroke();
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  }
  blad(x, y, b, h, φ, c, a, lys) {
    const g = this.g;
    g.globalAlpha = Math.min(1, a); g.fillStyle = rgb(c.map((v) => v * lys));
    g.beginPath(); g.ellipse(x, y, Math.max(0.5, b), Math.max(0.5, h), -φ, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
  }
  prikk(x, y, r, c, a, lyser) {
    const g = this.g;
    g.globalAlpha = Math.min(1, a); g.globalCompositeOperation = lyser ? "lighter" : "source-over";
    g.fillStyle = rgb(c); g.beginPath(); g.arc(x, y, Math.max(0.6, r), 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  }
}

let gl = undefined, todim = null;
/** Tegneren for 2D-konteksten g (WebGL om mulig). */
export function tegnerFor(g) {
  if (gl === undefined) {
    try { gl = new GLTegner(); } catch (e) { console.warn("Partikler: WebGL mangler, tegner i 2D", e); gl = null; }
  }
  const T = gl ?? (todim ??= new Tegner2D());
  if (T.g !== g && gl && T.n) T.tegn(); // noe ligger igjen fra en annen flate
  T.g = g;
  T.sc = Math.abs(g.getTransform().a) || 1; // enhetspiksler per skjermenhet
  return T;
}

/** Lag WebGL-lerretet og støvatlaset på forhånd (når nettleseren har tid), så første nedslag ikke hakker. */
export function forvarm() {
  const kjør = () => { if (gl === undefined) tegnerFor(document.createElement("canvas").getContext("2d")); };
  if (window.requestIdleCallback) requestIdleCallback(kjør, { timeout: 4000 }); else setTimeout(kjør, 1500);
}

/** Til feilsøking: atlaset som bilde (data-URL). */
export function atlasSomBilde() {
  if (!gl) return null;
  const G = gl.gl, B = RUTE * BILDER, H = RUTE * VARIANTER, fb = G.createFramebuffer();
  G.bindFramebuffer(G.FRAMEBUFFER, fb);
  G.framebufferTexture2D(G.FRAMEBUFFER, G.COLOR_ATTACHMENT0, G.TEXTURE_2D, gl.atlas, 0);
  const px = new Uint8Array(B * H * 4);
  G.readPixels(0, 0, B, H, G.RGBA, G.UNSIGNED_BYTE, px);
  G.bindFramebuffer(G.FRAMEBUFFER, null); G.deleteFramebuffer(fb);
  const c = document.createElement("canvas"); c.width = B; c.height = H;
  const id = c.getContext("2d").createImageData(B, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < B; x++) {
    const i = ((H - 1 - y) * B + x) * 4, o = (y * B + x) * 4, d = px[i];
    id.data[o] = id.data[o + 1] = id.data[o + 2] = 255 - d; id.data[o + 3] = 255;
  }
  c.getContext("2d").putImageData(id, 0, 0);
  return c.toDataURL();
}
