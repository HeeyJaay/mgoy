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

### VR-briller (Meta Quest) og andre enheter

WebXR (VR) og GPS krever HTTPS når appen åpnes fra en annen enhet enn PC-en:

```
node tools/serve.mjs 8080 --https
```

starter i tillegg en HTTPS-server på port 8443 med et selvsignert sertifikat (lages med openssl i
`tools/sertifikat/`, holdes utenfor git). Åpne adressen som skrives ut (`https://<PC-ens IP>:8443`) i
Quest-nettleseren, godta sertifikatadvarselen én gang, og slipp porten gjennom Windows-brannmuren.
I Øv starter **🥽 VR** VR-modus. Uten VR-briller heter knappen **🥽 360°** og viser scenen i nettleseren
(dra for å se rundt).

## Struktur

| Fil | Innhold |
|---|---|
| `index.html`, `css/stil.css` | Oppsett og stil (høy kontrast, store knapper) |
| `js/ui.js` | Inngangsmodul: faner, scenetegning, kalibrering, knappepanel |
| `js/kommandoer.js` | **Kommandobuss** – all input som kommandoobjekter, med logg |
| `js/panorama.js` | Syr flere bilder sammen til et sylinderpanorama (punkter, matching, rotasjon, blending) |
| `js/terreng.js` | Bakgrunnsbilde, demobilder (vanlig og 360°-panorama) og perspektivmodell (hullkamera, sylinder- og 360°-panorama) |
| `js/bildeinfo.js` | Leser metadata fra bildefila: GPS-posisjon og kompassretning (EXIF), brennvidde, Photo Sphere-data (GPano) |
| `js/kart.js` | Kart (Kartverket topo via Leaflet i `vendor/leaflet/`): kamerasted, retning til klokka 12 og grunnpunkter med GPS-posisjon |
| `js/vr.js` | VR-modus (WebXR, Meta Quest) og 360°-visning i nettleseren; kontrolleren peker («Så i lendet») |
| `js/skytter.js` | Simulert skytter: svarer, legger våpenet og skyter salver på kommando |
| `js/ballistikk.js` | Kulebane for 7,62 mm (luftmotstand + tyngde), elevasjonsløser |
| `js/vapen.js` | Salver, sporlys (hvert 3. skudd), rikosjetter, MG-pipe og munningsflamme; kuler stopper i dekning og vegger |
| `js/nedslag.js` | Nedslag regnet fra kulebanen: innfallsvinkel og retning styrer sprutet, materialer (gress, jord, grus, snø, vann, tre, mur, betong, metall, glass, vegetasjon …), støv med vind, gnister, varige skademerker i vegger |
| `js/kjennetegn.js` | Kalibrer ③: linjer (trelinje/vei i bilde og kart), bygg (hjørner i kartet, fot og topp i bildet) og dekning (omriss i bildet med materiale) |
| `js/tilpasning.js` | «Tilpass til kartet»: retning, horisont, kamerahøyde (og synsfelt) tilpasset grunnpunkter, byggehjørner og linjer |
| `js/kjoretoy.js` | Fiendtlige kjøretøy (lett / pansret): kjører en rute, stopper, setter av soldater, tar skade |
| `js/grunnpunkter.js` | Grunnpunkter per terrengbilde, plassert i bildet, i skissen (kart ovenfra) og/eller i kartet (GPS); editor under Kalibrer ①/②, målangivelse fra grunnpunkt i Øv |
| `js/kalibrering.js` | Regner ut horisont (og kamerahøyde) fra grunnpunkter som ligger både i kartet og i bildet |
| `js/terrengdata.js` | Terrengmodell: høydedata (Kartverket DTM, ellers Terrarium), skog og bygninger (OpenStreetMap), terrenglinje/silhuett, relieffskisse |
| `js/granater.js` | 84 mm-ammunisjon til Carl Gustaf: typer, virkning og effekter (eksplosjon, røykteppe, lysgranat) |
| `js/modell3d.js` | 3D-modell av våpenet (WebGL) i samme perspektiv som scenen; faller tilbake til tegnet pipe |
| `js/lyd.js` | Syntetisk skuddlyd med terrengekko (Web Audio, ingen lydfiler) |
| `js/fiender.js` | Animerte fiendtlige soldater (infanteri, MG-lag, skarpskytter) og kjøretøy: kommer fra en startlinje, følger en rute eller rykker fram i byks, skyter tilbake, faller ved treff |
| `js/forbedringer.js` | Forbedringsforslag (knapp øverst til høyre), lagres i `data/forbedringer.json` via serveren, ellers i nettleseren |
| `js/scenario.js` | Scenario per bilde: grupper med type, antall, startlinje, rute og tid etter start |
| `js/aar.js` | Logg/AAR og eksport |
| `data/doktrine.json` | Kommandoord, rekkefølger, korreksjonssteg, svarfraser (**utkast – må kvalitetssikres**) |
| `data/scenarioer/*.json` | Øvelser som hendelseskjeder |
| `tools/serve.mjs` | Lokal utviklingsserver (+ API for forbedringsforslag, `--https` for Quest/nettbrett) |
| `vendor/leaflet/` | Leaflet 1.9.4 (BSD-2-lisens), lastes først når kartet åpnes |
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

### Panorama

Bildetypen gjenkjennes automatisk (kan endres under Kalibrer): 2:1 = 360°-panorama (equirektangulært),
bredere = mobilpanorama (sylindrisk), ellers vanlig bilde. I panorama er bildekolonnen proporsjonal med
retningen, og *r* er avstanden langs bakken:

```
x = xC + f · θ                        (θ = retning, f = bildebredde / panoramaets bredde i radianer)
y = yH + f · h / r                    (sylinder)
y = yH + f · atan(h / r)              (360°)
```

Linjer med lik avstand er fortsatt vannrette og klokkeretninger loddrette. `xC` (klokka 12) velges i
Kalibrer ③. 360°-panorama går rundt sideveis («Se rundt», ◀ ▶). Skyting og fiender foregår i sektoren foran.

### Sy panorama av flere bilder (`js/panorama.js`)

Flere bilder tatt fra samme sted (kameraet dreies) sys sammen i nettleseren, uten eksterne biblioteker eller opplasting:
Harris-hjørner og BRIEF-beskrivelser på sylinderbøyde gråtonebilder → matching (forholdstest + kryssjekk) →
ren rotasjon per bildepar med RANSAC og Horns metode → felles brennvidde finjusteres (EXIF 35 mm-ekvivalent er
utgangspunkt) → dreiningene justeres mot alle naboer → aksen kameraet ble dreid om blir loddrett (rett horisont) →
lysstyrken jevnes ut → sylinderpanorama med myke overganger. Resultatet får kjent synsfelt og horisont, og GPS/kompass
fra bildene. «Lagre panoramaet» gir en JPEG med GPano/MGOY-XMP, så synsfelt, horisont, GPS og kompass gjenkjennes
når fila lastes opp igjen.

### Kart og GPS

Under Kalibrer ① settes kamerastedet (fra bildets EXIF-GPS, innskrevet, trykk i kartet eller «Min posisjon»)
og kompassretningen til klokka 12 (fra bildet, glidebryter, pila i kartet eller «Rett inn etter grunnpunkter i
bildet»). Grunnpunkter trykket inn i kartet får retning og avstand fra kamerastedet og plasseres i bildet ut
fra det. Avstandene kan også brukes som kjent avstand (uten kart: «Uten kart: kjent avstand» under ②).

### Kalibreringsflyten (Kalibrer ①–⑤)

1. **Kart / GPS** – kamerasted, retning til klokka 12, *kamerahøyde over bakken* (liggende / stående / stilling / egen verdi,
   eller «Auto»), grunnpunkter i kartet og nedlasting av terrengdata.
2. **Grunnpunkter** – velg et grunnpunkt i lista (📷) og trykk på foten av det i bildet; lag nye grunnpunkter fra det du ser
   og plasser dem i kartet med 🌍. Så snart et grunnpunkt ligger i både kart og bilde, regnes horisonten ut.
3. **Linjer og bygg** – *linje*: tegn en trelinje, vei eller åkerkant i bildet og den samme i kartet. *Bygg*: trykk hjørnene
   i kartet, så foten og toppen av veggen ved hvert hjørne i bildet; bygget blir et hinder for kuler og siktelinjer og en
   dekning i bildet. *Dekning*: tegn omrisset av noe som skjuler det bak (hus, vegg, busker) og velg materiale. Fiender,
   sporlys og nedslag bak en dekning skjules, og treff i den gir nedslag og skademerker etter materialet.
   Zoom med 🔍, musehjulet eller to fingre; lupa viser hvor punktet havner, og det settes når du slipper.
4. **Horisont** – den gule linja er den beregnede horisonten (kan dras/justeres); den blå linja er terrenget fra høydedata.
   ◀ ▶ dreier retningen sideveis så terrenglinja passer med bildet. **🧮 Tilpass til kartet** justerer horisont og
   kamerahøyde (og om ønsket retningen og synsfeltet) så grunnpunktene, byggehjørnene og linjene i kartet havner der de
   er merket i bildet (robust minste kvadrat), og viser snittavviket i piksler og det verste punktet.
5. **Kontroll** – trykk i bildet for avstand og retning.

### Oppsett

Etter kalibreringen, før øvingen: **Min plass**, **våpen**, **skytter** (vanlig eller *Aktiv skytter*) og **fiender og
scenario**. Hver gruppe har navn, type (infanteri, MG-lag, skarpskytter, lett eller pansret kjøretøy), antall, tid etter
start og startlinje (dras i bildet eller i kartet ovenfra). En *rute* trykkes punkt for punkt; uten rute rykker gruppa rett
mot deg. Kjøretøy setter av soldater når de stopper. I Øv starter **▶ Start scenario** gruppene etter tur, eller en gruppe
sendes straks med knappen sin.

**Aktiv skytter:** skytteren speider selv. Ser han et mål (lettere når det beveger seg, skyter eller er nært), melder han
det og skyter. Når nr. 2 melder «Mål bekjempet», leter han straks rundt det bekjempede målet og melder det neste
(«Ser en til – 15 meter til venstre!»); ser han ingen, spør han («Ser du noen?»).

Horisonten beregnes slik: grunnpunkt *i* på avstand *D* og bakkehøyde Δ (fra terrengmodellen) ligger i bilderaden
`v = yH + f·(h − Δ)/D`, så hvert punkt gir et anslag på `yH`. Er kamerahøyden *h* valgt, brukes snittet; er den «Auto»,
velges *h* slik at anslagene stemmer best med hverandre (minst to punkter på ulik avstand).

### Terrengdata

«Last ned terreng» (kamerasted må være satt) henter høydedata fra Kartverkets terrengmodell (DTM 1 m via WCS på
Geonorge, samplet til et 15 m rutenett, ±3 km). Utenfor Norge, eller hvis Kartverket ikke svarer, brukes AWS Terrain
Tiles (Terrarium). Bygninger og skog (±1,5 km) hentes fra OpenStreetMap via Overpass. Flere Overpass-servere spørres
samtidig, og den første som svarer brukes. Svarer ingen, kan du prøve igjen med «Hent skog og bygninger» uten å laste
ned høydene på nytt. Dataene lagres per bilde i `localStorage` og brukes til:

- synsstråler mot terrenget (`Perspektiv.tilBakke`), så avstander i bakker og dalsøkk blir riktige. Strålen følges
  helt til den treffer terrenget (utenfor modellen fortsetter kanthøyden, og svaret merkes som et grovt anslag), og
  aldri flat mark når det finnes terrengdata. I ④ Kontroll vises også høydeforskjellen til punktet,
- kulebaner som slår ned i terrenget og stoppes av hus og skog (`simuler(…, {bakke})`), og skyting mot mål i høyden,
- fienders føtter på terrengets høyde,
- terrenglinja i Kalibrer ③ og relieffet i skissen.

Bare koordinatene til kamerastedet sendes til tjenestene, og først når du trykker på knappen. Skog regnes som 15 m høy og hus som 7 m hvis høyde mangler.

### Min plass (Oppsett)

Under «Min plass» velger du hvor nr. 2 ligger i forhold til skytteren: **venstre** (MG-en foran og til høyre for deg),
**høyre** (speilvendt) eller **bak** (skytteren ligger foran deg). Bildet ovenfra viser deg (blå), skytteren, våpenet,
klokkeretningene og hva bildet dekker. Trykk eller dra der for å flytte **munningen** (fremste punkt på løpet).
Skytteren legger seg bak våpenet. Valget huskes i nettleseren. Når våpenet flytter seg (ny plass, kamerahøyde eller
synsfelt), legges båndet, båndhaugen og hylsene ut på nytt der våpenet ligger.
