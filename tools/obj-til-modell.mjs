// Gjør om en Wavefront OBJ-modell av våpenet til et kompakt format som appen laster med WebGL.
// Bruk: node tools/obj-til-modell.mjs <inn.obj> <ut-prefiks>
//   f.eks. node tools/obj-til-modell.mjs assets/modeller/mg42/kilde/Mg42.obj assets/modeller/mg42/mg42
// Lager <ut-prefiks>.json (beskrivelse) og <ut-prefiks>.bin (posisjoner, normaler, materialer, indekser).
//
// Koordinater ut: meter, origo i munningen på løpets akse, x høyre (sett bakfra), y opp, z framover
// langs løpet – samme akser som resten av simulatoren. Kildemodellen (3ds Max, høyrehendt, y opp,
// munningen mot +z) speiles derfor i x.
import { readFile, writeFile } from "node:fs/promises";

const [inn, ut] = process.argv.slice(2);
if (!inn || !ut) { console.error("Bruk: node tools/obj-til-modell.mjs <inn.obj> <ut-prefiks>"); process.exit(1); }

// Kalibrering for MG42-modellen (Mg42.obj, 2021): løpets akse og munning målt i modellen,
// lengden skalert til våpenets virkelige totallengde 1,22 m.
const AKSE = { x: -469.5, y: 1739 }, MUNNING_Z = 4615.85, MODELL_LENGDE = 8956.14, VIRKELIG_LENGDE = 1.22;
const S = VIRKELIG_LENGDE / MODELL_LENGDE;
// Materialer: 0 = parkerisert stål, 1 = svart plast (kolbe, grep)
const PLAST = new Set(["MG42pad", "MG42grip"]);

const V = [], N = [];
const nøkler = new Map(); // "v/vn" -> ny indeks
const pos = [], nor = [], mat = [], idx = [];
let gruppe = "", materiale = 0;
const deler = [];

for (const linje of (await readFile(inn, "utf8")).split(/\r?\n/)) {
  const p = linje.trim().split(/\s+/);
  switch (p[0]) {
    case "v": V.push(p.slice(1, 4).map(Number)); break;
    case "vn": N.push(p.slice(1, 4).map(Number)); break;
    case "g": case "o":
      if (p[1] && p[1] !== gruppe) {
        gruppe = p[1];
        materiale = PLAST.has(gruppe) ? 1 : 0;
        nøkler.clear(); // ingen deling av hjørner mellom deler
        deler.push({ navn: gruppe, start: idx.length, antall: 0 });
      }
      break;
    case "f": {
      const hj = p.slice(1).map((t) => {
        const [vi, , ni] = t.split("/");
        const v = +vi < 0 ? V.length + +vi : +vi - 1;
        const n = ni ? (+ni < 0 ? N.length + +ni : +ni - 1) : -1;
        const k = `${v}/${n}`;
        let i = nøkler.get(k);
        if (i === undefined) {
          i = pos.length / 3;
          nøkler.set(k, i);
          const [x, y, z] = V[v];
          pos.push(-(x - AKSE.x) * S, (y - AKSE.y) * S, (z - MUNNING_Z) * S);
          const [nx, ny, nz] = n >= 0 ? N[n] : [0, 1, 0];
          const l = Math.hypot(nx, ny, nz) || 1;
          nor.push(-nx / l, ny / l, nz / l);
          mat.push(materiale);
        }
        return i;
      });
      for (let i = 1; i + 1 < hj.length; i++) idx.push(hj[0], hj[i], hj[i + 1]);
      deler.at(-1).antall = idx.length - deler.at(-1).start;
      break;
    }
  }
}

const antallHjørner = pos.length / 3;
const Indeks = antallHjørner < 65536 ? Uint16Array : Uint32Array;
const biter = [
  ["posisjon", new Float32Array(pos)],
  ["normal", Int16Array.from(nor, (x) => Math.round(x * 32767))],
  ["materiale", Uint8Array.from(mat)],
  ["indeks", Indeks.from(idx)],
];
const json = { kilde: inn.replace(/\\/g, "/").split("/").pop(), enhet: "m", hjørner: antallHjørner, trekanter: idx.length / 3, deler, buffere: {} };
const deler_ = [];
let offset = 0;
for (const [navn, a] of biter) {
  offset = Math.ceil(offset / 4) * 4; // justering for typed arrays
  json.buffere[navn] = { type: a.constructor.name, offset, lengde: a.length };
  deler_.push([offset, a]);
  offset += a.byteLength;
}
const bin = new Uint8Array(offset);
for (const [o, a] of deler_) bin.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o);
await writeFile(`${ut}.bin`, bin);
await writeFile(`${ut}.json`, JSON.stringify(json, null, 2) + "\n");

const min = [0, 1, 2].map((k) => Math.min(...pos.filter((_, i) => i % 3 === k)));
const maks = [0, 1, 2].map((k) => Math.max(...pos.filter((_, i) => i % 3 === k)));
console.log(`${antallHjørner} hjørner, ${idx.length / 3} trekanter, ${(offset / 1024).toFixed(0)} kB`);
console.log("utstrekning (m):", min.map((x) => x.toFixed(3)), maks.map((x) => x.toFixed(3)));
