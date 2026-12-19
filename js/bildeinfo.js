// Leser metadata fra bildefiler uten eksterne biblioteker:
//  - EXIF: GPS-posisjon, kompassretning (GPSImgDirection) og brennvidde (35 mm-ekvivalent)
//  - XMP (GPano, Google Photo Sphere / 360-kamera): projeksjon, beskjæring og kompassretning
// Alt er valgfritt – mangler noe, returneres det bare ikke.

/** Les metadata fra en fil (JPEG). Returnerer {gps?: {lat, lon, retning?}, brennvidde35?, gpano?}. */
export async function lesBildeinfo(fil) {
  const info = {};
  let buf;
  try { buf = await fil.slice(0, 1024 * 1024).arrayBuffer(); } catch { return info; }
  try { Object.assign(info, lesExif(new DataView(buf))); } catch {}
  try {
    const gp = lesGPano(buf);
    if (gp) {
      info.gpano = gp;
      // Panorama sydd i MGØY: GPS ligger i XMP (lerretet tar ikke med EXIF)
      if (!info.gps && gp.lat != null && gp.lon != null) info.gps = { lat: gp.lat, lon: gp.lon };
    }
  } catch {}
  return info;
}

function lesExif(dv) {
  if (dv.getUint16(0) !== 0xffd8) return {};
  let o = 2;
  while (o + 4 < dv.byteLength) {
    const merke = dv.getUint16(o), len = dv.getUint16(o + 2);
    if ((merke & 0xff00) !== 0xff00) break;
    if (merke === 0xffe1 && dv.getUint32(o + 4) === 0x45786966) return lesTiff(dv, o + 10); // "Exif"
    if (merke === 0xffda) break; // bildedata starter
    o += 2 + len;
  }
  return {};
}

function lesTiff(dv, t) {
  const le = dv.getUint16(t) === 0x4949;
  const u16 = (o) => dv.getUint16(t + o, le), u32 = (o) => dv.getUint32(t + o, le);
  const ifd = (o) => {
    const n = u16(o), tagger = {};
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12, tag = u16(e), type = u16(e + 2), antall = u32(e + 4);
      const størrelse = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }[type] ?? 1;
      const v = størrelse * antall <= 4 ? e + 8 : u32(e + 8);
      const les = (k) => type === 3 ? u16(v + k * 2) : type === 4 ? u32(v + k * 4)
        : type === 5 || type === 10 ? u32(v + k * 8) / (u32(v + k * 8 + 4) || 1)
        : dv.getUint8(t + v + k);
      tagger[tag] = type === 2
        ? String.fromCharCode(...Array.from({ length: Math.max(0, antall - 1) }, (_, k) => dv.getUint8(t + v + k)))
        : antall === 1 ? les(0) : Array.from({ length: antall }, (_, k) => les(k));
    }
    return tagger;
  };
  const ut = {};
  const ifd0 = ifd(u32(4));
  const kamera = [ifd0[0x010f], ifd0[0x0110]].filter((s) => typeof s === "string" && s.trim()).map((s) => s.trim());
  if (kamera.length) ut.kamera = kamera[1]?.startsWith(kamera[0]) ? kamera[1] : kamera.join(" ");
  if (ifd0[0x8769]) {
    const ex = ifd(ifd0[0x8769]);
    if (ex[0xa405]) ut.brennvidde35 = ex[0xa405];
  }
  if (ifd0[0x8825]) {
    const g = ifd(ifd0[0x8825]);
    const grader = (a) => Array.isArray(a) ? a[0] + (a[1] ?? 0) / 60 + (a[2] ?? 0) / 3600 : null;
    const lat = grader(g[2]), lon = grader(g[4]);
    if (lat != null && lon != null && (lat || lon)) {
      ut.gps = { lat: g[1] === "S" ? -lat : lat, lon: g[3] === "W" ? -lon : lon };
      if (typeof g[0x11] === "number") ut.gps.retning = g[0x11];
    }
  }
  return ut;
}

function lesGPano(buf) {
  const tekst = new TextDecoder("latin1").decode(new Uint8Array(buf));
  if (!tekst.includes("GPano:")) return null;
  const felt = (navn) => {
    const m = tekst.match(new RegExp(`GPano:${navn}(?:="([^"]*)"|>([^<]*)<)`));
    return m ? (m[1] ?? m[2]) : null;
  };
  const tall = (navn) => { const v = felt(navn); return v != null && v !== "" && isFinite(+v) ? +v : null; };
  const mgoy = (navn) => { const m = tekst.match(new RegExp(`MGOY:${navn}="([^"]*)"`)); return m && isFinite(+m[1]) ? +m[1] : null; };
  return {
    projeksjon: felt("ProjectionType"),
    fullBredde: tall("FullPanoWidthPixels"),
    fullHøyde: tall("FullPanoHeightPixels"),
    bredde: tall("CroppedAreaImageWidthPixels"),
    høyde: tall("CroppedAreaImageHeightPixels"),
    venstre: tall("CroppedAreaLeftPixels") ?? 0,
    topp: tall("CroppedAreaTopPixels") ?? 0,
    retning: tall("PoseHeadingDegrees"),
    synsfelt: mgoy("Synsfelt"), horisont: mgoy("Horisont"), lat: mgoy("Lat"), lon: mgoy("Lon"),
  };
}
