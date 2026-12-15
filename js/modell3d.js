// 3D-modell av våpenet, tegnet med WebGL på et eget (usynlig) lerret og så kopiert inn i 2D-scenen.
// Projeksjonen er den samme hullkameramodellen som resten av simulatoren bruker (terreng.js: punkt()),
// så modellen ligger nøyaktig der kulebanen starter.
//
// I samme tegneomgang (felles dybdebuffer) tegnes patronbåndet, hylser og lenker som instanser av
// små mesher fra patroner.js – så en hylse bak mekanismen skjules av den, og båndet ligger foran.
//
// Modellfila lages med tools/obj-til-modell.mjs: meter, origo i munningen, x høyre, y opp, z langs løpet.
// Materialer: 0 stål, 1 plast, 2 messing, 3 kobber, 4 spiss (rød ved sporlys), 5 lenke, 6 tekstur
// (fargen fra modellens teksturbilde), 7 glass (linser).

// (Shaderkoden må være ren ASCII – GLSL tåler ikke æøå, heller ikke i kommentarer.)
const VS = `
attribute vec3 aPos;
attribute vec3 aNor;
attribute float aMat;
attribute vec2 aUV;
attribute vec3 iA;
attribute vec3 iB;
attribute vec3 iC;
attribute vec3 iT;
attribute float iFlagg;
uniform mat3 uRot;
uniform vec3 uMunning;
uniform vec4 uProj;
uniform vec2 uStr;
uniform vec2 uDybde;
uniform vec2 uVri;
varying vec3 vNor;
varying vec3 vVerden;
varying float vMat;
varying vec3 vLok;
varying vec2 vUV;
void main() {
  vLok = aPos;
  vUV = aUV;
  vec3 lok = iA * aPos.x + iB * aPos.y + iC * aPos.z + iT;
  vec3 w = uMunning + uRot * lok;
  // Panorama: kameraet dreies mot retningen modellen ligger i (uVri = cos, sin), så hullkameraet
  // stemmer med panoramaets projeksjon rundt modellen
  vec3 c = vec3(w.x * uVri.x - w.z * uVri.y, w.y, w.x * uVri.y + w.z * uVri.x);
  float z = c.z;
  float B = uProj.z;
  gl_Position = vec4(
    (2.0 * uProj.x / uStr.x - 1.0) * z + 2.0 * B * c.x / uStr.x,
    (1.0 - 2.0 * uProj.y / uStr.y) * z - 2.0 * B * (uProj.w - c.y) / uStr.y,
    uDybde.x * z - uDybde.y,
    z);
  vNor = uRot * (iA * aNor.x + iB * aNor.y + iC * aNor.z);
  vVerden = w;
  float m = aMat;
  if (m > 3.5 && m < 4.5 && iFlagg < 0.5) m = 3.0;
  vMat = m;
}`;

const FS = `
precision mediump float;
varying vec3 vNor;
varying vec3 vVerden;
varying float vMat;
varying vec3 vLok;
varying vec2 vUV;
uniform sampler2D uTekstur;
uniform vec3 uKamera;
uniform vec3 uSol;
uniform float uGlod;
uniform vec3 uSone;
uniform vec4 uHull;
uniform vec2 uHullZ;
void main() {
  if (uHull.w > 0.5 && vLok.z > uHullZ.x && vLok.z < uHullZ.y && length(vLok.xy - uHull.xy) < uHull.z) discard;
  vec3 n = normalize(vNor);
  vec3 tilOye = normalize(uKamera - vVerden);
  if (dot(n, tilOye) < 0.0) n = -n;
  vec3 farge; float styrke; float eksp; vec3 glansFarge = vec3(1.0); float metall = 0.0;
  if (vMat < 0.5) { farge = vec3(0.13, 0.135, 0.125); styrke = 0.35; eksp = 45.0; }
  else if (vMat < 1.5) { farge = vec3(0.055, 0.055, 0.05); styrke = 0.12; eksp = 20.0; }
  else if (vMat < 2.5) { farge = vec3(0.50, 0.36, 0.13); styrke = 1.1; eksp = 26.0; glansFarge = vec3(1.0, 0.86, 0.55); metall = 0.45; }
  else if (vMat < 3.5) { farge = vec3(0.40, 0.19, 0.10); styrke = 0.7; eksp = 30.0; glansFarge = vec3(1.0, 0.72, 0.52); metall = 0.3; }
  else if (vMat < 4.5) { farge = vec3(0.55, 0.06, 0.04); styrke = 0.3; eksp = 20.0; }
  else if (vMat < 5.5) { farge = vec3(0.10, 0.10, 0.095); styrke = 0.35; eksp = 30.0; }
  else if (vMat < 6.5) { farge = pow(texture2D(uTekstur, vUV).rgb, vec3(1.35)) * 0.75; styrke = 0.3; eksp = 30.0; }
  else { farge = vec3(0.02, 0.05, 0.06); styrke = 1.4; eksp = 60.0; glansFarge = vec3(0.7, 0.9, 1.0); metall = 0.8; }
  float diff = max(dot(n, uSol), 0.0);
  float himmel = 0.5 + 0.5 * n.y;
  vec3 h = normalize(uSol + tilOye);
  float glans = styrke * pow(max(dot(n, h), 0.0), eksp);
  vec3 r = reflect(-tilOye, n);
  float speil = metall * (0.25 + 0.75 * clamp(r.y * 0.5 + 0.5, 0.0, 1.0));
  float kant = pow(1.0 - max(dot(n, tilOye), 0.0), 3.0) * 0.08;
  vec3 c = farge * (0.35 + 0.75 * himmel) + farge * 1.6 * diff + glansFarge * (glans + speil * 0.35) + vec3(kant);
  if (uGlod > 0.0 && vMat < 0.5) {
    float langs = smoothstep(uSone.x, uSone.x + 0.12, vLok.z) * (1.0 - smoothstep(uSone.y - 0.15, uSone.y, vLok.z));
    float naer = 1.0 - smoothstep(uSone.z * 0.6, uSone.z * 1.3, length(vLok.xy));
    float w = langs * naer * uGlod;
    vec3 glo = mix(vec3(0.45, 0.03, 0.0), vec3(0.95, 0.32, 0.06), uGlod); // mørk rød -> oransje
    c = mix(c, glo * 1.15, w * 0.75);
  }
  gl_FragColor = vec4(pow(c, vec3(1.0 / 1.1)), 1.0);
}`;

const INSTANS_FLYT = 13; // A(3) B(3) C(3) T(3) flagg(1)

/** Last modellen. Returnerer en VåpenModell, eller null hvis WebGL eller fila mangler. */
export async function lastVåpenmodell(prefiks) {
  try {
    const [meta, bin] = await Promise.all([
      fetch(`${prefiks}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch(`${prefiks}.bin`).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }),
    ]);
    const modell = new VåpenModell(meta, bin);
    if (meta.tekstur) {
      const bilde = new Image();
      bilde.onload = () => { modell.settTekstur(bilde); modell.påTekstur?.(); };
      bilde.src = `${prefiks.slice(0, prefiks.lastIndexOf("/") + 1)}${meta.tekstur}`;
    }
    return modell;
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
    this.inst = gl.getExtension("ANGLE_instanced_arrays"); // null -> patroner/hylser tegnes i 2D som før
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
    this.loc = {};
    for (const a of ["aPos", "aNor", "aMat", "aUV", "iA", "iB", "iC", "iT", "iFlagg"]) this.loc[a] = gl.getAttribLocation(prog, a);
    this.u = {};
    for (const navn of ["uRot", "uMunning", "uProj", "uStr", "uDybde", "uKamera", "uSol", "uGlod", "uSone", "uTekstur", "uHull", "uHullZ", "uVri"]) this.u[navn] = gl.getUniformLocation(prog, navn);
    this.sikte = meta.sikte ?? null; // optikkens akse {x, y, zBak, zFram} i modellkoordinater

    const indeks = buf("indeks");
    if (indeks instanceof Uint32Array && !gl.getExtension("OES_element_index_uint")) throw new Error("32-bits indekser støttes ikke");
    this.våpenmesh = this.lastOpp({ pos: buf("posisjon"), nor: buf("normal"), mat: buf("materiale"), idx: indeks, uv: meta.buffere.uv ? buf("uv") : null });
    // Tekstur (hvit 1×1 til bildet er lastet)
    this.tekstur = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tekstur);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128]));
    this.instansBuffer = gl.createBuffer();
    this.patronmesher = null;
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }

  /** Sett teksturbildet (HTMLImageElement/ImageBitmap). */
  settTekstur(bilde) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tekstur);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // OBJ: v = 0 nederst
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bilde);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  /** Last en mesh {pos, nor, mat, idx, uv?} opp til grafikkortet. */
  lastOpp(m) {
    const gl = this.gl;
    const b = (mål, data) => { const x = gl.createBuffer(); gl.bindBuffer(mål, x); gl.bufferData(mål, data, gl.STATIC_DRAW); return x; };
    return {
      uv: m.uv ? b(gl.ARRAY_BUFFER, m.uv) : null,
      pos: b(gl.ARRAY_BUFFER, m.pos), nor: b(gl.ARRAY_BUFFER, m.nor), mat: b(gl.ARRAY_BUFFER, m.mat),
      idx: b(gl.ELEMENT_ARRAY_BUFFER, m.idx), antall: m.idx.length,
      idxType: m.idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
    };
  }

  /** Patron-, hylse- og lenkemesher (fra patroner.js) for våpenets kaliber. */
  settPatronmesher(mesher) {
    if (!this.inst || this.patronmesher?.kilde === mesher) return;
    this.patronmesher = { kilde: mesher, patron: this.lastOpp(mesher.patron), hylse: this.lastOpp(mesher.hylse), lenke: this.lastOpp(mesher.lenke) };
  }
  get kanTegnePatroner() { return !!(this.inst && this.patronmesher); }

  bindMesh(m) {
    const gl = this.gl, L = this.loc;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.pos); gl.enableVertexAttribArray(L.aPos); gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.nor); gl.enableVertexAttribArray(L.aNor); gl.vertexAttribPointer(L.aNor, 3, gl.SHORT, true, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.mat); gl.enableVertexAttribArray(L.aMat); gl.vertexAttribPointer(L.aMat, 1, gl.UNSIGNED_BYTE, false, 0, 0);
    if (L.aUV >= 0) {
      if (m.uv) { gl.bindBuffer(gl.ARRAY_BUFFER, m.uv); gl.enableVertexAttribArray(L.aUV); gl.vertexAttribPointer(L.aUV, 2, gl.FLOAT, false, 0, 0); }
      else { gl.disableVertexAttribArray(L.aUV); gl.vertexAttrib2f(L.aUV, 0, 0); }
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
  }

  /** Instansattributtene: konstante (identitet) for våpenet, fra buffer for patroner/hylser. */
  settInstanser(data) {
    const gl = this.gl, L = this.loc, I = this.inst;
    const navn = ["iA", "iB", "iC", "iT", "iFlagg"], str = [3, 3, 3, 3, 1];
    if (!data) {
      for (const n of navn) { if (L[n] < 0) continue; gl.disableVertexAttribArray(L[n]); I?.vertexAttribDivisorANGLE(L[n], 0); }
      if (L.iA >= 0) gl.vertexAttrib3f(L.iA, 1, 0, 0);
      if (L.iB >= 0) gl.vertexAttrib3f(L.iB, 0, 1, 0);
      if (L.iC >= 0) gl.vertexAttrib3f(L.iC, 0, 0, 1);
      if (L.iT >= 0) gl.vertexAttrib3f(L.iT, 0, 0, 0);
      if (L.iFlagg >= 0) gl.vertexAttrib1f(L.iFlagg, 0);
      return;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instansBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    let o = 0;
    navn.forEach((n, i) => {
      if (L[n] >= 0) {
        gl.enableVertexAttribArray(L[n]);
        gl.vertexAttribPointer(L[n], str[i], gl.FLOAT, false, INSTANS_FLYT * 4, o * 4);
        I.vertexAttribDivisorANGLE(L[n], 1);
      }
      o += str[i];
    });
  }

  /**
   * Tegn våpenet (og eventuelt patroner, hylser og lenker) inn i 2D-scenen.
   * v = scenevisningen ({g, p, tilSkjerm, s}), m = munningen {x,y,z}, retning {az, el},
   * risting = skjermforskyvning {x, y} i CSS-piksler (rekyl).
   * instanser = [{mesh: "patron"|"hylse"|"lenke", data: Float32Array (13 tall per instans, verdenskoordinater), risting: bool}]
   */
  tegn(v, m, { az, el, rull = 0 }, risting = { x: 0, y: 0 }, instanser = [], { glød = 0, sone = null, nær = 0.12, gjennomsikt = 0 } = {}) {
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
    // Panorama: hullkamera rettet mot modellens retning θ0 (bildekolonnen xC + f·θ0)
    const θ0 = p.panorama ? Math.atan2(m.x, m.z) : 0;
    const o = v.tilSkjerm(p.xC + p.f * θ0, p.horisontY), B = s * p.f;
    const proj = (r) => gl.uniform4f(this.u.uProj, o.x + r.x, o.y + r.y, B, p.kamerahøyde);
    gl.uniform2f(this.u.uVri, Math.cos(θ0), Math.sin(θ0));
    const ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az);
    let rot = [ca, 0, -sa, -se * sa, ce, -se * ca, ce * sa, se, ce * ca]; // kolonner: side, opp, framover
    if (rull) { // vri om løpets akse (kant)
      const cr = Math.cos(rull), sr = Math.sin(rull), sd = rot.slice(0, 3), op = rot.slice(3, 6);
      rot = [...sd.map((x, i) => x * cr + op[i] * sr), ...op.map((x, i) => -sd[i] * sr + x * cr), ...rot.slice(6)];
    }
    const fjern = 20;
    gl.uniform2f(this.u.uStr, W, H);
    gl.uniform2f(this.u.uDybde, (fjern + nær) / (fjern - nær), 2 * fjern * nær / (fjern - nær));
    gl.uniform3f(this.u.uKamera, 0, p.kamerahøyde, 0);
    const sol = [-0.35, 0.85, 0.4], l = Math.hypot(...sol);
    gl.uniform3f(this.u.uSol, sol[0] / l, sol[1] / l, sol[2] / l);

    // Våpenet (pipa kan gløde: sone = [z fra, z til, radius] i modellkoordinater)
    proj(risting);
    gl.uniform1f(this.u.uGlod, sone ? glød : 0);
    // Gjennomsiktig sikte: skjær bort alt innenfor radiusen rundt siktets akse (linsene), så man ser gjennom
    const si = this.sikte;
    gl.uniform4f(this.u.uHull, si?.x ?? 0, si?.y ?? 0, gjennomsikt, gjennomsikt && si ? 1 : 0);
    gl.uniform2f(this.u.uHullZ, (si?.zBak ?? 0) - 0.01, (si?.zFram ?? 0) + 0.01);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tekstur); gl.uniform1i(this.u.uTekstur, 0);
    if (sone) gl.uniform3f(this.u.uSone, sone[0], sone[1], sone[2]);
    gl.uniformMatrix3fv(this.u.uRot, false, rot);
    gl.uniform3f(this.u.uMunning, m.x, m.y, m.z);
    this.settInstanser(null);
    this.bindMesh(this.våpenmesh);
    gl.drawElements(gl.TRIANGLES, this.våpenmesh.antall, this.våpenmesh.idxType, 0);

    // Patroner, hylser og lenker (verdenskoordinater)
    if (this.kanTegnePatroner) {
      gl.uniform1f(this.u.uGlod, 0);
      gl.uniform4f(this.u.uHull, 0, 0, 0, 0);
      gl.uniformMatrix3fv(this.u.uRot, false, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
      gl.uniform3f(this.u.uMunning, 0, 0, 0);
      for (const ins of instanser) {
        const n = ins.data.length / INSTANS_FLYT;
        if (!n) continue;
        const mesh = this.patronmesher[ins.mesh];
        proj(ins.risting ? risting : { x: 0, y: 0 });
        this.bindMesh(mesh);
        this.settInstanser(ins.data);
        this.inst.drawElementsInstancedANGLE(gl.TRIANGLES, mesh.antall, mesh.idxType, 0, n);
      }
      this.settInstanser(null);
    }

    g.drawImage(this.lerret, 0, 0, W, H);
  }
}
