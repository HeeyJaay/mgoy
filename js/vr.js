// VR: scenen rundt hodet i VR-briller (WebXR, f.eks. Meta Quest-nettleseren), eller som
// forhåndsvisning i nettleseren (dra for å se rundt) når det ikke finnes VR-briller.
//
// Terrengbildet tegnes som en kule rundt betrakteren: for hver piksel regnes synsretningen om til et
// punkt i bildet med samme projeksjon som Perspektiv (hullkamera, sylinder eller equirektangulært),
// så retninger og avstander stemmer med resten av simulatoren. Klokka 12 er rett fram når økta starter.
//
// Sporlys, nedslag, fiender og grunnpunkter tegnes med den vanlige 2D-koden inn i et overlegg (et utsnitt
// av bildet rundt der man ser), som legges oppå bildet i samme projeksjon.
//
// Kontrolleren peker: avtrekkeren gir «Så i lendet» mot punktet man peker på (samme som klikk i bildet).
// Kommandoer gis fortsatt fra nettbrettet/PC-en.

const RAD = Math.PI / 180;
const OVERLEGG_B = 1536, OVERLEGG_H = 768;   // piksler i overlegget
const OVERLEGG_GRADER = [110, 55];          // utsnittet overlegget dekker (bredde, høyde)

const VS = `#version 300 es
in vec2 aPos;
out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 farge;
uniform sampler2D uBilde;
uniform sampler2D uOverlegg;
uniform mat4 uInvP;
uniform mat3 uRot;
uniform int uType;        // 0 hullkamera, 1 sylinder, 2 equirektangulaert
uniform vec2 uStr;        // bildets bredde og hoyde (piksler)
uniform vec3 uProj;       // xC, horisontY, f
uniform float uHel;       // helning (rad), + = horisonten stiger mot hoyre i bildet
uniform int uOmlop;
uniform vec4 uOv;         // overleggets utsnitt i bildet: x0, y0, bredde, hoyde
uniform float uOvPa;
uniform vec3 uPeker;
uniform float uPekerPa;
const float PI = 3.14159265;
void main() {
  vec4 c = uInvP * vec4(vNdc, 1.0, 1.0);
  vec3 w = normalize(uRot * (c.xyz / c.w));
  vec3 d = vec3(w.x, w.y, -w.z);       // WebXR: -z framover. Simulatoren: +z framover (klokka 12)
  float l = length(d.xz);
  float x, y;
  bool gyldig = true;
  if (uType == 0) {
    if (d.z <= 0.001) gyldig = false;
    x = uProj.x + uProj.z * d.x / d.z;
    y = uProj.y - uProj.z * d.y / max(d.z, 0.001);
  } else {
    x = uProj.x + uProj.z * atan(d.x, d.z);
    y = uType == 1 ? uProj.y - uProj.z * d.y / max(l, 0.001) : uProj.y - uProj.z * atan(d.y, l);
  }
  // Helning: fra rettede koordinater til bildet (som Perspektiv.fraRett)
  if (uHel != 0.0) {
    if (uType == 0) {
      float du = x - uProj.x, dv = y - uProj.y, c = cos(uHel), s = sin(uHel);
      x = uProj.x + du * c + dv * s; y = uProj.y - du * s + dv * c;
    } else {
      y -= uProj.z * tan(uHel) * sin((x - uProj.x) / uProj.z);
    }
  }
  float u = x / uStr.x, v = y / uStr.y;
  // Teksturderiverte uten hopp der u går rundt (ellers blir sommen bak en strek i laveste mipmapniva)
  vec2 gx = vec2(dFdx(u), dFdx(v)), gy = vec2(dFdy(u), dFdy(v));
  if (uOmlop == 1) {
    float u2 = fract(u + 0.5);
    if (abs(dFdx(u2)) < abs(gx.x)) gx.x = dFdx(u2);
    if (abs(dFdy(u2)) < abs(gy.x)) gy.x = dFdy(u2);
    u = fract(u);
  }
  // Utenfor bildet: himmel over horisonten, mork bakke under
  vec3 rgb = d.y > 0.0 ? mix(vec3(0.62, 0.70, 0.76), vec3(0.36, 0.50, 0.66), clamp(d.y * 2.0, 0.0, 1.0))
                       : mix(vec3(0.22, 0.25, 0.17), vec3(0.10, 0.11, 0.08), clamp(-d.y * 2.0, 0.0, 1.0));
  if (gyldig && u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0) rgb = textureGrad(uBilde, vec2(u, v), gx, gy).rgb;
  if (uOvPa > 0.5 && gyldig) {
    float xo = x;
    if (uOmlop == 1) xo += uStr.x * floor((uOv.x + uOv.z * 0.5 - x) / uStr.x + 0.5);
    vec2 t = vec2((xo - uOv.x) / uOv.z, (y - uOv.y) / uOv.w);
    if (t.x >= 0.0 && t.x <= 1.0 && t.y >= 0.0 && t.y <= 1.0) {
      vec4 o = texture(uOverlegg, t);
      rgb = rgb * (1.0 - o.a) + o.rgb;
    }
  }
  if (uPekerPa > 0.5) {
    float a = acos(clamp(dot(d, uPeker), -1.0, 1.0)) / (PI / 180.0);
    if (a < 0.25) rgb = vec3(1.0, 0.15, 0.1);
    else if (a > 0.55 && a < 0.7) rgb = mix(rgb, vec3(1.0, 0.2, 0.1), 0.8);
  }
  farge = vec4(rgb, 1.0);
}`;

export class VR {
  /**
   * terreng: Terreng. steg(nå): oppdater simulatoren (brukes når nettleserens vanlige tegneløkke står
   * stille under VR). tegnOverlegg(v): tegn sporlys/fiender/... med v = {g, p, tilSkjerm, s, nå}.
   * pek(b): «Så i lendet» mot bildepunktet b. melding(tekst): vis en kort melding.
   */
  constructor({ terreng, steg, tegnOverlegg, pek, melding, beholder }) {
    Object.assign(this, { terreng, steg, tegnOverlegg, pek, melding, beholder });
    this.økt = null;
    this.forhånd = null;  // forhåndsvisning: {yaw, pitch, fov, dra}
    this.lerret = document.createElement("canvas");
    this.lerret.className = "vr-lerret";
    this.lerret.hidden = true;
    beholder.append(this.lerret);
    this.ov = document.createElement("canvas");
    this.ov.width = OVERLEGG_B; this.ov.height = OVERLEGG_H;
    this.ovG = this.ov.getContext("2d");
    this.ovSenter = null; // [yaw, pitch] overlegget er sentrert på (rad)
    this.peker = null;    // retning [x, y, z] kontrolleren peker (simulatorkoordinater)
    this.bildeLastet = null;
  }

  static async støttet() {
    try { return !!(await navigator.xr?.isSessionSupported("immersive-vr")); } catch { return false; }
  }

  get aktiv() { return !!(this.økt || this.forhånd); }

  // ------------------------------------------------------------------------------------- WebGL
  initGL() {
    if (this.gl) return true;
    const gl = this.lerret.getContext("webgl2", { xrCompatible: true, antialias: false, alpha: false });
    if (!gl) return false;
    this.gl = gl;
    const lag = (type, kilde) => {
      const s = gl.createShader(type); gl.shaderSource(s, kilde); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, lag(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, lag(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, "aPos");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    this.prog = prog;
    this.u = {};
    for (const n of ["uBilde", "uOverlegg", "uInvP", "uRot", "uType", "uStr", "uProj", "uHel", "uOmlop", "uOv", "uOvPa", "uPeker", "uPekerPa"]) this.u[n] = gl.getUniformLocation(prog, n);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // én trekant over hele flaten
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tekstur = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      return t;
    };
    this.tBilde = tekstur();
    this.tOv = tekstur();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, OVERLEGG_B, OVERLEGG_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return true;
  }

  lastBilde() {
    const gl = this.gl, b = this.terreng.bilde;
    if (this.bildeLastet === b) return;
    this.bildeLastet = b;
    let kilde = b;
    const maks = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (b.width > maks || b.height > maks) {
      const s = maks / Math.max(b.width, b.height), c = document.createElement("canvas");
      c.width = Math.floor(b.width * s); c.height = Math.floor(b.height * s);
      c.getContext("2d").drawImage(b, 0, 0, c.width, c.height);
      kilde = c;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tBilde);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, kilde);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }

  // ------------------------------------------------------------------------- bilde <-> retning
  /** Retning [x, y, z] (simulatorkoordinater) -> bildepunkt {x, y}, eller null. */
  bildepunkt(d) {
    const p = this.terreng.perspektiv, l = Math.hypot(d[0], d[2]);
    if (!p.panorama) {
      if (d[2] <= 0.001) return null;
      return p.bildeFraRett(p.xC + p.f * d[0] / d[2], p.horisontY - p.f * d[1] / d[2]);
    }
    const x = p.xC + p.f * Math.atan2(d[0], d[2]);
    const y = p.type === "sylinder" ? p.horisontY - p.f * d[1] / Math.max(l, 1e-3) : p.horisontY - p.f * Math.atan2(d[1], l);
    return p.bildeFraRett(x, y);
  }

  /** Tegn overlegget (sporlys, fiender, ...) for et utsnitt sentrert på [yaw, pitch]. */
  tegnOverleggFor(yaw, pitch, nå) {
    const p = this.terreng.perspektiv;
    let x0, y0, w, h;
    if (p.panorama) {
      w = p.f * OVERLEGG_GRADER[0] * RAD; h = w * OVERLEGG_H / OVERLEGG_B;
      x0 = p.xC + p.f * yaw - w / 2;
      const yS = this.bildepunkt([0, Math.sin(pitch), Math.cos(pitch)]).y;
      y0 = yS - h / 2;
    } else {
      // Vanlig bilde: hele bildet (det er ikke større enn 2048 piksler)
      w = Math.max(p.bredde, p.høyde * OVERLEGG_B / OVERLEGG_H); h = w * OVERLEGG_H / OVERLEGG_B;
      x0 = (p.bredde - w) / 2; y0 = (p.høyde - h) / 2;
    }
    const k = OVERLEGG_B / w, B = p.bredde, cx = x0 + w / 2;
    const tilSkjerm = (x, y) => {
      if (p.omløp) x += B * Math.round((cx - x) / B);
      return { x: (x - x0) * k, y: (y - y0) * k };
    };
    const g = this.ovG;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, OVERLEGG_B, OVERLEGG_H);
    if (p.kalibrert) this.tegnOverlegg({ g, p, tilSkjerm, s: k, nå, ramme: { venstre: 0, høyre: OVERLEGG_B, topp: 0, bunn: OVERLEGG_H } });
    this.ovUtsnitt = [x0, y0, w, h];
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tOv);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.ov);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  tegnVisning(invP, rot, viewport) {
    const gl = this.gl, p = this.terreng.perspektiv;
    gl.viewport(viewport.x, viewport.y, viewport.width, viewport.height);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tBilde); gl.uniform1i(this.u.uBilde, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tOv); gl.uniform1i(this.u.uOverlegg, 1);
    gl.uniformMatrix4fv(this.u.uInvP, false, invP);
    gl.uniformMatrix3fv(this.u.uRot, false, rot);
    gl.uniform1i(this.u.uType, p.type === "pinhole" ? 0 : p.type === "sylinder" ? 1 : 2);
    gl.uniform2f(this.u.uStr, p.bredde, p.høyde);
    gl.uniform3f(this.u.uProj, p.xC, p.horisontY, p.f);
    gl.uniform1f(this.u.uHel, (p.helning || 0) * Math.PI / 180);
    gl.uniform1i(this.u.uOmlop, p.omløp ? 1 : 0);
    const o = this.ovUtsnitt;
    gl.uniform1f(this.u.uOvPa, o ? 1 : 0);
    if (o) gl.uniform4f(this.u.uOv, o[0], o[1], o[2], o[3]);
    gl.uniform1f(this.u.uPekerPa, this.peker ? 1 : 0);
    if (this.peker) gl.uniform3f(this.u.uPeker, ...this.peker);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Oppdater simulatoren og overlegget for et bilde der hodet ser i retningen fram ([x, y, z]). */
  forberedBilde(nå, fram) {
    this.steg(nå);
    const yaw = Math.atan2(fram[0], fram[2]), pitch = Math.atan2(fram[1], Math.hypot(fram[0], fram[2]));
    const p = this.terreng.perspektiv;
    // Flytt overlegget når hodet har snudd seg et stykke (vanlig bilde: alltid hele bildet)
    let flyttet = false;
    if (!this.ovSenter || (p.panorama && (Math.abs(vinkelAvvik(yaw, this.ovSenter[0])) > 20 * RAD || Math.abs(pitch - this.ovSenter[1]) > 12 * RAD))) {
      this.ovSenter = p.panorama ? [yaw, Math.max(-20 * RAD, Math.min(10 * RAD, pitch))] : [0, 0];
      flyttet = true;
    }
    // I brillene (72–90 bilder/s) tegnes og lastes overlegget opp annethvert bilde
    this.bildeNr = (this.bildeNr ?? 0) + 1;
    if (this.økt && !flyttet && this.bildeNr % 2) return;
    this.tegnOverleggFor(this.ovSenter[0], this.ovSenter[1], nå);
  }

  // ------------------------------------------------------------------------------- WebXR-økt
  async start() {
    if (!this.terreng.bilde) return;
    if (!(await VR.støttet())) { this.forhåndsvis(true); return; }
    if (!this.initGL()) { this.melding("WebGL2 mangler – VR kan ikke vises"); return; }
    const økt = await navigator.xr.requestSession("immersive-vr", { optionalFeatures: ["local"] });
    this.økt = økt;
    await this.gl.makeXRCompatible();
    økt.updateRenderState({ baseLayer: new XRWebGLLayer(økt, this.gl) });
    this.rom = await økt.requestReferenceSpace("local");
    this.lastBilde();
    this.ovSenter = null;
    økt.addEventListener("select", (e) => this.velg(e.frame, e.inputSource));
    økt.addEventListener("end", () => { this.økt = null; this.peker = null; this.melding("VR avsluttet"); });
    økt.requestAnimationFrame((t, f) => this.xrBilde(t, f));
  }

  stopp() {
    this.økt?.end();
    this.forhåndsvis(false);
  }

  xrBilde(t, frame) {
    const økt = frame.session;
    økt.requestAnimationFrame((t2, f2) => this.xrBilde(t2, f2));
    const pose = frame.getViewerPose(this.rom);
    if (!pose) return;
    const lag = økt.renderState.baseLayer, gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, lag.framebuffer);
    this.lastBilde();
    // Kontrolleren som peker (første med stråle)
    this.peker = null;
    for (const kilde of økt.inputSources) {
      if (kilde.targetRayMode !== "tracked-pointer") continue;
      const sp = frame.getPose(kilde.targetRaySpace, this.rom);
      if (sp) { this.peker = retningFraKvaternion(sp.transform.orientation); break; }
    }
    this.forberedBilde(performance.now(), retningFraKvaternion(pose.transform.orientation));
    for (const view of pose.views) {
      this.tegnVisning(inverter4(view.projectionMatrix), rotasjon3(view.transform.orientation), lag.getViewport(view));
    }
  }

  velg(frame, kilde) {
    const sp = frame?.getPose(kilde.targetRaySpace, this.rom);
    if (!sp) return;
    const b = this.bildepunkt(retningFraKvaternion(sp.transform.orientation));
    if (b) this.pek(b);
  }

  // ------------------------------------------------------- forhåndsvisning uten VR-briller
  forhåndsvis(på) {
    if (!på) {
      if (this.forhånd) { cancelAnimationFrame(this.forhånd.raf); this.forhånd = null; }
      this.lerret.hidden = true;
      return;
    }
    if (!this.initGL()) { this.melding("WebGL2 mangler – VR kan ikke vises"); return; }
    this.lastBilde();
    this.ovSenter = null;
    this.forhånd = { yaw: 0, pitch: -3 * RAD, fov: 80, dra: null, raf: 0 };
    this.lerret.hidden = false;
    if (!this.lyttere) this.lagLyttere();
    const løkke = () => {
      if (!this.forhånd) return;
      this.forhånd.raf = requestAnimationFrame(løkke);
      this.forhåndBilde();
    };
    løkke();
  }

  forhåndBilde() {
    const f = this.forhånd, c = this.lerret, gl = this.gl;
    const dpr = Math.min(2, window.devicePixelRatio || 1), r = c.getBoundingClientRect();
    if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) {
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const ty = Math.tan(f.fov / 2 * RAD), tx = ty * c.width / c.height;
    // Invers projeksjon: ndc (x, y) -> kameraretning (x·tx, y·ty, -1)
    const invP = [tx, 0, 0, 0, 0, ty, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];
    const kv = kvaternionFraYawPitch(f.yaw, f.pitch);
    this.lastBilde();
    this.forberedBilde(performance.now(), retningFraKvaternion(kv));
    this.tegnVisning(invP, rotasjon3(kv), { x: 0, y: 0, width: c.width, height: c.height });
  }

  /** Retning (simulatorkoordinater) gjennom skjermpunktet i forhåndsvisningen. */
  forhåndRetning(ev) {
    const f = this.forhånd, r = this.lerret.getBoundingClientRect();
    const nx = ((ev.clientX - r.left) / r.width) * 2 - 1, ny = 1 - ((ev.clientY - r.top) / r.height) * 2;
    const ty = Math.tan(f.fov / 2 * RAD), tx = ty * r.width / r.height;
    const m = rotasjon3(kvaternionFraYawPitch(f.yaw, f.pitch));
    const k = [nx * tx, ny * ty, -1];
    const w = [0, 1, 2].map((i) => m[i] * k[0] + m[3 + i] * k[1] + m[6 + i] * k[2]);
    const l = Math.hypot(...w);
    return [w[0] / l, w[1] / l, -w[2] / l];
  }

  lagLyttere() {
    this.lyttere = true;
    const c = this.lerret;
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    c.addEventListener("pointerdown", (e) => {
      if (!this.forhånd) return;
      c.setPointerCapture(e.pointerId);
      this.forhånd.dra = { x: e.clientX, y: e.clientY, yaw: this.forhånd.yaw, pitch: this.forhånd.pitch, flyttet: false };
    });
    c.addEventListener("pointermove", (e) => {
      const f = this.forhånd;
      if (!f) return;
      this.peker = this.forhåndRetning(e);
      if (!f.dra) return;
      const dx = e.clientX - f.dra.x, dy = e.clientY - f.dra.y;
      if (Math.hypot(dx, dy) > 6) f.dra.flyttet = true;
      const grPerPx = f.fov / c.getBoundingClientRect().height;
      f.yaw = f.dra.yaw - dx * grPerPx * RAD;
      f.pitch = Math.max(-80 * RAD, Math.min(80 * RAD, f.dra.pitch + dy * grPerPx * RAD));
    });
    const slipp = (e) => {
      const f = this.forhånd;
      if (!f?.dra) return;
      const flyttet = f.dra.flyttet;
      f.dra = null;
      if (!flyttet) { const b = this.bildepunkt(this.forhåndRetning(e)); if (b) this.pek(b); }
    };
    c.addEventListener("pointerup", slipp);
    c.addEventListener("pointercancel", slipp);
    c.addEventListener("pointerleave", () => { if (this.forhånd && !this.forhånd.dra) this.peker = null; });
    c.addEventListener("wheel", (e) => {
      if (!this.forhånd) return;
      e.preventDefault();
      this.forhånd.fov = Math.max(20, Math.min(100, this.forhånd.fov * (e.deltaY < 0 ? 0.9 : 1.1)));
    }, { passive: false });
  }
}

// ------------------------------------------------------------------------------ hjelpere
const vinkelAvvik = (a, b) => { let d = a - b; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); return d; };

/** Kvaternion (DOMPointReadOnly eller {x,y,z,w}) -> 3×3 rotasjonsmatrise, kolonnevis. */
function rotasjon3(q) {
  const { x, y, z, w } = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
  ];
}
/** Retningen -z (WebXR framover) rotert med kvaternionen, i simulatorkoordinater (+z framover). */
function retningFraKvaternion(q) {
  const m = rotasjon3(q);
  return [-m[6], -m[7], m[8]];
}
/** Kvaternion for å snu (yaw, + = høyre) og se opp/ned (pitch, + = opp). */
function kvaternionFraYawPitch(yaw, pitch) {
  // WebXR: rotasjon om y med -yaw (høyre = mot +x, fra -z), deretter om x med pitch
  const cy = Math.cos(-yaw / 2), sy = Math.sin(-yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
  return { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
}
/** Invers av 4×4-matrise (kolonnevis). */
function inverter4(m) {
  const a = m, inv = new Float32Array(16);
  inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
  inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
  inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
  inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
  inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
  inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
  inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
  inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
  inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
  inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
  inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
  inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
  inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
  inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
  inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
  inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
  const det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
  for (let i = 0; i < 16; i++) inv[i] /= det;
  return inv;
}
