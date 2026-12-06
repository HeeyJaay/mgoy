// 3D-geometri for patroner, tomhylser, lenker og båndledd – laget fra virkelige mål, ikke fra modellfiler.
// Lenker (M13/M27): to åpne ringer og en bøyle – løsner og kastes ut enkeltvis.
// DM1-bånd (MG3): en stålbøyle på ca. 2,4 cm rundt hylsen med en glippe på den ene siden, og en
// spiralfjær som binder leddene sammen – båndet går ut av våpenet i ett stykke.
// Patroner og hylser er rotasjonssymmetriske og «dreies» fram fra et profil (avstand fra bunnen, radius).
// Mål i millimeter (omtrentlige verdier fra åpne kilder), geometrien ut i meter.
//
// Koordinater: z langs patronen (bunnen i z = 0, spissen framover), x/y på tvers.
// Materialer: 2 = messing, 3 = kobber (kule), 4 = spiss (rød hvis sporlys, ellers kobber), 5 = lenke (stål).

export const MESSING = 2, KOBBER = 3, SPISS = 4, LENKE = 5;

// Ytre profil for hylsen: [z, r] fra bunnen. Avtrekkerspor, kropp, skulder, hals.
const KALIBRE = {
  "7.62": {
    hylse: [[0, 0], [0, 5.95], [1.3, 6.0], [1.45, 5.0], [2.6, 5.0], [3.2, 5.97], [39.6, 5.77], [43.4, 4.39], [51.2, 4.39]],
    indre: [[51.2, 3.95], [44.5, 3.95], [40.5, 5.25], [6, 5.45], [6, 0]],
    kule: { fra: 51.2, r: 3.91, ogive: 56.5, lengde: 71.1, spiss: 66 },
    lenke: { r: 6.35, ringer: [[7, 13], [29, 35]] },
  },
  // 12,7 × 99 mm (.50 BMG) – brukes bare til tomhylser (Barrett M82A1 skyter fra magasin)
  "12.7": {
    hylse: [[0, 0], [0, 10.2], [2.0, 10.2], [2.2, 8.8], [4.0, 8.8], [4.8, 10.2], [77.3, 9.05], [83.5, 7.1], [99.3, 7.1]],
    indre: [[99.3, 6.5], [84.5, 6.5], [78, 8.3], [8, 8.6], [8, 0]],
    kule: { fra: 99.3, r: 6.48, ogive: 108, lengde: 138, spiss: 128 },
    lenke: { r: 10.5, ringer: [[12, 22], [60, 70]] },
  },
  "5.56": {
    hylse: [[0, 0], [0, 4.75], [1.1, 4.8], [1.25, 4.15], [2.2, 4.15], [2.8, 4.79], [36.5, 4.5], [39.5, 3.2], [44.7, 3.2]],
    indre: [[44.7, 2.85], [40.3, 2.85], [37.2, 4.1], [5, 4.3], [5, 0]],
    kule: { fra: 44.7, r: 2.85, ogive: 47.5, lengde: 57.4, spiss: 53.5 },
    lenke: { r: 5.05, ringer: [[6, 11], [25, 30]] },
  },
};

const SEGMENTER = 14; // rundt omkretsen – nok på de størrelsene de vises i

/**
 * Dreier et profil rundt z-aksen. profil = [{z, r, mat}] (mm); hard = indekser der profilet har en
 * skarp kant (egne normaler på hver side). Returnerer {pos, nor, mat, idx}.
 */
function drei(profil, { del = 1, vinkelFra = 0, vinkelTil = 2 * Math.PI } = {}) {
  const pos = [], nor = [], mat = [], idx = [];
  const n = SEGMENTER, hel = vinkelTil - vinkelFra >= 2 * Math.PI - 1e-6;
  const sider = hel ? n : n; // antall segmenter langs vinkelen
  for (let i = 0; i + 1 < profil.length; i++) {
    const a = profil[i], b = profil[i + 1];
    const dz = b.z - a.z, dr = b.r - a.r, l = Math.hypot(dz, dr) || 1;
    // Normal for denne stripen (vinkelrett på profilet), flat langs profilet = skarpe kanter mellom stripene
    const nz = -dr / l, nr = dz / l;
    const start = pos.length / 3;
    for (let j = 0; j <= sider; j++) {
      const φ = vinkelFra + (vinkelTil - vinkelFra) * j / sider, c = Math.cos(φ), s = Math.sin(φ);
      for (const p of [a, b]) {
        pos.push(p.r * c / 1000, p.r * s / 1000, p.z / 1000);
        nor.push(nr * c, nr * s, nz);
        mat.push(a.mat ?? del);
      }
    }
    for (let j = 0; j < sider; j++) {
      const k = start + j * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  return { pos, nor, mat, idx };
}

/** Slå sammen flere mesher til én. */
function slå(...m) {
  const ut = { pos: [], nor: [], mat: [], idx: [] };
  for (const d of m) {
    const o = ut.pos.length / 3;
    ut.pos.push(...d.pos); ut.nor.push(...d.nor); ut.mat.push(...d.mat);
    for (const i of d.idx) ut.idx.push(i + o);
  }
  return ut;
}

/** Glatt ut normalene langs en kurvet del av profilet ved å dele det i mange korte biter. */
function ogive(k, steg = 7) {
  const pk = [];
  for (let i = 0; i <= steg; i++) {
    const t = i / steg;
    const z = k.ogive + (k.lengde - k.ogive) * t;
    const r = Math.max(0.25, k.r * Math.pow(1 - Math.pow(t, 1.7), 0.62));
    pk.push({ z, r, mat: z >= k.spiss ? SPISS : KOBBER });
  }
  pk.push({ z: k.lengde, r: 0, mat: SPISS });
  return pk;
}

/** Roter en mesh 90° om y-aksen (z -> x) og flytt den: brukes for fjæra langs båndet. */
function langsBåndet(m, dy, dz) {
  const ut = { pos: [], nor: [], mat: m.mat, idx: m.idx };
  for (let i = 0; i < m.pos.length; i += 3) {
    ut.pos.push(m.pos[i + 2], m.pos[i + 1] + dy, -m.pos[i] + dz);
    ut.nor.push(m.nor[i + 2], m.nor[i + 1], -m.nor[i]);
  }
  return ut;
}

/** Lag mesher for et kaliber og en båndtype: {patron, hylse, lenke, …} med typede arrays. */
export function lagPatronmesher(kaliber = "7.62", båndtype = "m13", deling = 0.0127) {
  const K = KALIBRE[kaliber] ?? KALIBRE["7.62"];
  const ytre = K.hylse.map(([z, r]) => ({ z, r, mat: MESSING }));
  const kule = [{ z: K.kule.fra, r: K.kule.r, mat: KOBBER }, { z: K.kule.ogive, r: K.kule.r, mat: KOBBER }, ...ogive(K.kule).slice(1)];
  const patron = slå(drei(ytre), drei([{ z: K.kule.fra, r: K.hylse.at(-1)[1], mat: MESSING }, { z: K.kule.fra, r: K.kule.r, mat: KOBBER }]), drei(kule));
  // Tomhylse: ytre + munning + innside (åpen i fronten)
  const munning = [{ z: K.hylse.at(-1)[0], r: K.hylse.at(-1)[1], mat: MESSING }, { z: K.indre[0][0], r: K.indre[0][1], mat: MESSING }];
  const hylse = slå(drei(ytre), drei(munning), drei(K.indre.map(([z, r]) => ({ z, r, mat: MESSING }))));
  // Lenke: to åpne ringer rundt hylsen (åpning nedover) og en bøyle som binder dem sammen
  const L = K.lenke, åpning = 0.9;
  const ringer = L.ringer.map(([z0, z1]) =>
    drei([{ z: z0, r: L.r, mat: LENKE }, { z: z1, r: L.r, mat: LENKE }], { vinkelFra: -Math.PI / 2 + åpning / 2, vinkelTil: 1.5 * Math.PI - åpning / 2 }));
  const bøyle = drei([{ z: L.ringer[0][1], r: L.r + 0.3, mat: LENKE }, { z: L.ringer[1][0], r: L.r + 0.3, mat: LENKE }],
    { vinkelFra: Math.PI / 2 - 0.35, vinkelTil: Math.PI / 2 + 0.35 });
  let lenke = slå(...ringer, bøyle);
  if (båndtype === "dm1") {
    // DM1-ledd: bred bøyle med glippe nedover + spiralfjær langs båndet øverst
    const r = L.r + 0.15, glippe = 1.1;
    const bøyle1 = drei([{ z: 12, r, mat: LENKE }, { z: 36, r, mat: LENKE }], { vinkelFra: -Math.PI / 2 + glippe / 2, vinkelTil: 1.5 * Math.PI - glippe / 2 });
    const kant = (z) => drei([{ z, r: r - 0.5, mat: LENKE }, { z, r, mat: LENKE }], { vinkelFra: -Math.PI / 2 + glippe / 2, vinkelTil: 1.5 * Math.PI - glippe / 2 });
    const halv = deling * 1000 / 2 + 0.3;
    const fjær = langsBåndet(drei([{ z: -halv, r: 1.3, mat: LENKE }, { z: halv, r: 1.3, mat: LENKE }]), (r + 1.0) / 1000, 24 / 1000);
    lenke = slå(bøyle1, kant(12), kant(36), fjær);
  }
  const typet = (m) => ({
    pos: new Float32Array(m.pos), nor: Int16Array.from(m.nor, (x) => Math.round(x * 32767)),
    mat: Uint8Array.from(m.mat), idx: Uint16Array.from(m.idx),
  });
  return { patron: typet(patron), hylse: typet(hylse), lenke: typet(lenke), lengde: K.kule.lengde / 1000, hylselengde: K.hylse.at(-1)[0] / 1000 };
}
