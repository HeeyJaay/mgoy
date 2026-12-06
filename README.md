# MGØY – MG-3 2-er-trener (arbeidstittel)

Nettleserbasert treningsapp der brukeren er nr. 2 ved siden av en (simulert) MG-3-skytter.
Laget for opplæring i NROF Drammen. Primær enhet: Samsung Galaxy Tab S8 (Chrome). Fungerer også på PC.

Ren HTML/CSS/JS med ES-moduler – ingen byggesteg, ingen eksterne tjenester. Kan hostes på GitHub Pages.

## Kjøre lokalt

ES-moduler og `fetch` virker ikke fra `file://`, så start en lokal server:

```
node tools/serve.mjs 8080
```

og åpne http://localhost:8080.

## Struktur

| Fil | Innhold |
|---|---|
| `index.html`, `css/stil.css` | Oppsett og stil (høy kontrast, store knapper) |
| `js/ui.js` | Inngangsmodul: faner, scenetegning, kalibrering, knappepanel |
| `js/kommandoer.js` | **Kommandobuss** – all input som kommandoobjekter, med logg |
| `js/terreng.js` | Bakgrunnsbilde, demobilde og perspektivmodell |
| `js/skytter.js` | Simulert skytter: svarer, legger våpenet og skyter salver på kommando |
| `js/ballistikk.js` | Kulebane for 7,62 mm (luftmotstand + tyngde), elevasjonsløser |
| `js/vapen.js` | Salver, sporlys (hvert 3. skudd), nedslag, rikosjetter, MG-pipe og munningsflamme |
| `js/grunnpunkter.js` | Grunnpunkter per terrengbilde, plassert i bildet og/eller i skissen (kart ovenfra); editor under Kalibrer ④, målangivelse fra grunnpunkt i Øv |
| `js/granater.js` | 84 mm-ammunisjon til Carl Gustaf: typer, virkning og effekter (eksplosjon, røykteppe, lysgranat) |
| `js/modell3d.js` | 3D-modell av våpenet (WebGL) i samme perspektiv som scenen; faller tilbake til tegnet pipe |
| `js/lyd.js` | Syntetisk skuddlyd med terrengekko (Web Audio, ingen lydfiler) |
| `js/fiender.js` | Animerte fiendtlige soldater: kommer opp fra en tegnet startlinje, rykker fram i byks, skyter tilbake, faller ved treff |
| `js/forbedringer.js` | Forbedringsforslag (knapp øverst til høyre), lagres i `data/forbedringer.json` via serveren, ellers i nettleseren |
| `js/scenario.js` | Scenariomotor (stub) |
| `js/aar.js` | Logg/AAR og eksport |
| `data/doktrine.json` | Kommandoord, rekkefølger, korreksjonssteg, svarfraser (**utkast – må kvalitetssikres**) |
| `data/scenarioer/*.json` | Øvelser som hendelseskjeder |
| `tools/serve.mjs` | Lokal utviklingsserver (+ API for forbedringsforslag) |
| `tools/obj-til-modell.mjs` | Gjør om OBJ-modellene (MG42, M240B, M249) til `assets/modeller/…/*.json + *.bin`: `node tools/obj-til-modell.mjs alle` |
| `assets/modeller/` | Våpenmodeller (kjøpt, med rettigheter): `mg42/` (brukes for MG3), `m240/`, `m249/`, `hk416/` (nr. 2, med rødpunktsikte fra `optikk/` og tekstur), `hk417/` (skarpskytter, med kikkert og demper), `cg/` (Carl Gustaf M2 og 84 mm-ammunisjon). `kilde/` har original-OBJ; for M240/M249 og HK416-teksturen (TGA) ligger kildene bare lokalt (for store for git) |

## Kommandobuss

All brukerinput går gjennom `Kommandobuss.send(kommando, kilde)`:

```js
{ type: "målmelding", hva: "infanteri", retning: 11, avstand: 200 }
{ type: "korreksjon", retning: "venstre" }
{ type: "på" }
{ type: "fare", ord: "panser" }
{ type: "stans" }
```

Knappene lager disse objektene i v1. En senere talemodul skal bare kalle
`window.mgoy.buss.send({...}, "tale")` – spill-logikken endres ikke.
Hver kommando logges med tidsstempel, kilde og om den var gyldig (se `doktrine.json → kommandotyper`).

## Perspektivmodell

Flatt terreng, nivellert kamera. Et bakkepunkt på avstand *D* og sideavvik *X* havner i bildet på

```
y = yH + k / D        x = xC + f · X / D
```

- `yH` – horisontlinjen (dras av brukeren)
- `k = f · h` – fra ett punkt med kjent avstand
- `f` – brennvidde i piksler, fra kameraets synsfelt (standard 66°, justerbart)
- `xC` – bildets midte = klokka 12. Klokkeretninger er loddrette linjer i bildet.

Beregnet kamerahøyde `h = k / f` vises som kontroll på at kalibreringen er fornuftig.
Kalibrering lagres per bilde i `localStorage`.
