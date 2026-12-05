// 3D-modell av våpenet, tegnet med WebGL på et eget (usynlig) lerret og så kopiert inn i 2D-scenen.
// Projeksjonen er den samme hullkameramodellen som resten av simulatoren bruker (terreng.js: punkt()),
// så modellen ligger nøyaktig der kulebanen starter.
//
// Modellfila lages med tools/obj-til-modell.mjs: meter, origo i munningen, x høyre, y opp, z langs løpet.

// (Shaderkoden må være ren ASCII – GLSL tåler ikke æøå, heller ikke i kommentarer.)
const VS = `
attribute vec3 aPos;
attribute vec3 aNor;
attribute float aMat;
uniform mat3 uRot;
uniform vec3 uMunning;
uniform vec4 uProj;
uniform vec2 uStr;
uniform vec2 uDybde;
varying vec3 vNor;
varying vec3 vVerden;
varying float vMat;
void main() {
  vec3 w = uMunning + uRot * aPos;
  float z = w.z;
  float B = uProj.z;
  gl_Position = vec4(
    (2.0 * uProj.x / uStr.x - 1.0) * z + 2.0 * B * w.x / uStr.x,
    (1.0 - 2.0 * uProj.y / uStr.y) * z - 2.0 * B * (uProj.w - w.y) / uStr.y,
    uDybde.x * z - uDybde.y,
    z);
  vNor = uRot * aNor;
  vVerden = w;
  vMat = aMat;
}`;

const FS = `
precision mediump float;
varying vec3 vNor;
varying vec3 vVerden;
varying float vMat;
uniform vec3 uKamera;
uniform vec3 uSol;
void main() {
  vec3 n = normalize(vNor);
  vec3 tilOye = normalize(uKamera - vVerden);
  if (dot(n, tilOye) < 0.0) n = -n;
  bool plast = vMat > 0.5;
  vec3 farge = plast ? vec3(0.055, 0.055, 0.05) : vec3(0.13, 0.135, 0.125);
  float diff = max(dot(n, uSol), 0.0);
  float himmel = 0.5 + 0.5 * n.y;
  vec3 h = normalize(uSol + tilOye);
  float glans = plast ? 0.12 * pow(max(dot(n, h), 0.0), 20.0) : 0.35 * pow(max(dot(n, h), 0.0), 45.0);
  float kant = pow(1.0 - max(dot(n, tilOye), 0.0), 3.0) * 0.08;
  vec3 c = farge * (0.35 + 0.75 * himmel) + farge * 1.6 * diff + vec3(glans + kant);
  gl_FragColor = vec4(pow(c, vec3(1.0 / 1.1)), 1.0);
}`;

/** Last modellen. Returnerer en VåpenModell, eller null hvis WebGL eller fila mangler. */
export async function lastVåpenmodell(prefiks) {
  try {
    const [meta, bin] = await Promise.all([
      fetch(`${prefiks}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch(`${prefiks}.bin`).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }),
    ]);
    return new VåpenModell(meta, bin);
  } catch (e) {
    console.warn("Fant ikke 3D-modellen av våpenet – bruker tegnet pipe:", e);
    return null;
  }
}

class VåpenModell {
  constructor(meta, bin) {
    const lerret = document.createElement("canvas");
    const gl = lerret.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("WebGL mangler");
    this.lerret = lerret;
    this.gl = gl;
    const typer = { Float32Array, Int16Array, Uint8Array, Uint16Array, Uint32Array };
    const buf = (navn) => { const b = meta.buffere[navn]; return new typer[b.type](bin, b.offset, b.lengde); };

    const prog = gl.createProgram();
    for (const [type, kilde] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, kilde);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.prog = prog;

    const attributt = (navn, data, størrelse, type, normalisert) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, navn);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, størrelse, type, normalisert, 0, 0);
    };
    attributt("aPos", buf("posisjon"), 3, gl.FLOAT, false);
    attributt("aNor", buf("normal"), 3, gl.SHORT, true);
    attributt("aMat", buf("materiale"), 1, gl.UNSIGNED_BYTE, false);

    const indeks = buf("indeks");
    this.indeksType = indeks instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    if (this.indeksType === gl.UNSIGNED_INT && !gl.getExtension("OES_element_index_uint")) throw new Error("32-bits indekser støttes ikke");
    this.antall = indeks.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indeks, gl.STATIC_DRAW);

    this.u = {};
    for (const navn of ["uRot", "uMunning", "uProj", "uStr", "uDybde", "uKamera", "uSol"]) this.u[navn] = gl.getUniformLocation(prog, navn);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }

  /**
   * Tegn våpenet inn i 2D-scenen.
   * v = scenevisningen ({g, p, tilSkjerm, s}), m = munningen {x,y,z}, retning {az, el},
   * risting = skjermforskyvning {x, y} i CSS-piksler (rekyl).
   */
  tegn(v, m, { az, el }, risting = { x: 0, y: 0 }) {
    const { g, p, s } = v;
    const gl = this.gl;
    const dpr = window.devicePixelRatio || 1;
    const W = g.canvas.width / dpr, H = g.canvas.height / dpr;
    const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
    if (this.lerret.width !== bw || this.lerret.height !== bh) { this.lerret.width = bw; this.lerret.height = bh; }
    gl.viewport(0, 0, bw, bh);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Bildets origo og skala i CSS-piksler (samme som tilSkjerm i ui.js)
    const o = v.tilSkjerm(0, 0);
    const A = o.x + s * p.xC + risting.x, C = o.y + s * p.horisontY + risting.y, B = s * p.f;
    const ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az);
    // Kolonner: side (x), opp (y), framover (z)
    const rot = [ca, 0, -sa, -se * sa, ce, -se * ca, ce * sa, se, ce * ca];
    const nær = 0.12, fjern = 20;
    gl.uniformMatrix3fv(this.u.uRot, false, rot);
    gl.uniform3f(this.u.uMunning, m.x, m.y, m.z);
    gl.uniform4f(this.u.uProj, A, C, B, p.kamerahøyde);
    gl.uniform2f(this.u.uStr, W, H);
    gl.uniform2f(this.u.uDybde, (fjern + nær) / (fjern - nær), 2 * fjern * nær / (fjern - nær));
    gl.uniform3f(this.u.uKamera, 0, p.kamerahøyde, 0);
    const sol = [-0.35, 0.85, 0.4], l = Math.hypot(...sol);
    gl.uniform3f(this.u.uSol, sol[0] / l, sol[1] / l, sol[2] / l);
    gl.drawElements(gl.TRIANGLES, this.antall, this.indeksType, 0);

    g.drawImage(this.lerret, 0, 0, W, H);
  }
}
