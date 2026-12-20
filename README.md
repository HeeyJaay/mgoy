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
| `js/nedslag.js` | Nedslag regnet fra kulebanen: innfallsvinkel og retning styrer sprutet, materialer (gress, jord, grus, snø, vann, myr, tre, mur, betong, metall, glass, busker/trær …), farge fra bildet, fuktighet (tørt/normalt/vått), korn og klumper som spretter, dråpesøyler, blader og flis, støv med vind, gnister, varige skademerker i vegger |
| `js/figur.js` | 3D-fiender: laster en rigget modell (.glb med skjelett og animasjoner), velger animasjon etter tilstanden og tegner med WebGL2 inn i scenen; gevær i hendene |
| `js/partikler.js` | Tegner nedslagenes partikler med WebGL (støvskyer som flipbøker med lys og skygge, laget i appen; streker, blader, dråper, gnister) og kopierer dem inn i scenen; 2D som reserve |
| `js/lager.js` | Lager i IndexedDB for store data: terrengdata og malte masker (localStorage rommer bare ca. 5 MB) |
| `js/kjennetegn.js` | Kalibrer ⑧: linjer (trelinje/vei i bilde og kart), bygg (hjørner i kartet, fot og topp i bildet) og dekning/vegetasjon (omriss i bildet med materiale og innsyn) |
| `js/tilpasning.js` | «Tilpass til kartet»: retning, horisont, kamerahøyde (og synsfelt) tilpasset grunnpunkter, byggehjørner og linjer |
| `js/kjoretoy.js` | Fiendtlige kjøretøy (lett / pansret): kjører en rute, stopper, setter av soldater, tar skade |
| `js/grunnpunkter.js` | Grunnpunkter per terrengbilde, plassert i bildet, i skissen (kart ovenfra) og/eller i kartet (GPS); editor under Kalibrer ②/③, målangivelse fra grunnpunkt i Øv |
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
| `tools/mixamo-til-glb.py` | Gjør Mixamo-filer (FBX) om til `assets/figurer/soldat.glb` med Blender (se «3D-fiender») |
| `tools/lag-testfigur.mjs` | Lager en enkel testdukke med Mixamo-skjelett og alle animasjonene: `node tools/lag-testfigur.mjs` |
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
Kalibrer ⑥. 360°-panorama går rundt sideveis («Se rundt», ◀ ▶). Skyting og fiender foregår i sektoren foran.

### Sy panorama av flere bilder (`js/panorama.js`)

Flere bilder tatt fra samme sted (kameraet dreies) sys sammen i nettleseren, uten eksterne biblioteker eller opplasting:
Harris-hjørner og BRIEF-beskrivelser på sylinderbøyde gråtonebilder → matching (forholdstest + kryssjekk) →
ren rotasjon per bildepar med RANSAC og Horns metode → felles brennvidde finjusteres (EXIF 35 mm-ekvivalent er
utgangspunkt) → dreiningene justeres mot alle naboer → aksen kameraet ble dreid om blir loddrett (rett horisont) →
lysstyrken jevnes ut → sylinderpanorama med myke overganger. Resultatet får kjent synsfelt og horisont, og GPS/kompass
fra bildene. «Lagre panoramaet» gir en JPEG med GPano/MGOY-XMP, så synsfelt, horisont, GPS og kompass gjenkjennes
når fila lastes opp igjen.

### Kalibreringsflyten (Kalibrer ①–⑨)

1. **Posisjon** – egen posisjon (fra bildets EXIF-GPS, innskrevet, trykk i kartet, dra 📷 eller «Min posisjon») og
   *kameraets høyde over bakken* (liggende / stående / stilling / egen verdi, eller «Auto»).
2. **Punkter i bildet** – skriv navn og trykk på foten av tydelige punkter (hushjørner, veikryss, steiner, enkelttrær),
   både nært og langt unna og ut mot begge sider. «Uten kart: kjent avstand» er alternativet uten kart.
3. **Punkter i kartet** – punktene som mangler i kartet velges etter tur; trykk der de ligger. Retningen til klokka 12
   (glidebryter, pila i kartet eller «Rett inn etter punktene»). Punkter kan også lages bare i kartet.
4. **Ildsektor og terreng** – sektoren er bildets synsfelt rundt klokka 12 ut til valgt rekkevidde (gult i kartet). Området
   deles i ruter på 500 × 500 m; rutene i sektoren velges automatisk og kan slås av og på ved å trykke i kartet. Høydedata
   hentes for et større område (5–20 km, standard 10 km, for åser og fjell i horisonten), skog/kratt og bygninger bare for valgte ruter
   (`hentTerreng(…, {fliser, medSkog, medBygg})`).
5. **Beregn** – «Beregn og tilpass» finner retning, kameraets objektiv (synsfelt), kamerahøyde, *helning* (bildet tatt litt
   skrått, minst 3 punkter) og om ønsket egen posisjon
   (GPS-feil, minst 5 punkter) som gjør at punktene, byggehjørnene og linjene i kartet (med terrenghøyde og
   jordkrumning) havner der de er merket i bildet. Robust minste kvadrat (Cauchy) med Nelder–Mead; posisjonen har en
   myk grense (σ ≈ 15 m). Tilpasningen brukes bare når nok punkter stemmer, og den enkle horisontutregningen fra
   grunnpunktene overstyrer den ikke senere (`mgoy.tilpasset.<bilde>`).
6. **Horisont** – den blå linja er horisonten sett fra egen posisjon, regnet ut fra høydedataene, med toppene merket
   (høyde over havet, avstand og navn fra Kartverkets stedsnavn-API). Flytt opp/ned, drei sideveis og juster helningen (↺ ↻) til den passer.
7. **Høydeoverlay** – høydekurver (5 eller 10 m ekvidistanse) og avstandsbuer langs terrenget tegnes over bildet, bare
   der terrenget er synlig fra egen posisjon. Finjuster retning, horisont, helning, kamerahøyde og egen posisjon (2 m) til
   kurvene følger terrenget i bildet.
8. **Tegn** – *bygg* (hjørner i kartet, fot og topp i bildet, eventuelt skråtak), *vegetasjon og dekning* (skog, busker/
   kratt, høyt gress, hus/vegg, stein/voll, gjerde/nett, kjøretøy) med materiale og *innsyn* – det bak skimtes gjennom, og
   kuler går ofte gjennom vegetasjon og gjerder – og *linjer* (trelinje, vei) i bilde og kart for sikrere tilpasning.
   Vegetasjon kan **males** som i et tegneprogram: 🖌 pensel, 💨 spray (glissen dekning med hull) og 🧽 viskelær, med
   størrelse i skjermpiksler (zoom inn for finere strøk) og angre. Masken lagres som PNG i IndexedDB; avstanden til et
   malt punkt er der malingen under det møter bakken, så flere busker på ulik avstand kan males i samme lag.
9. **Kontroll** – avvik per punkt (ta bort feil punkter og beregn på nytt), trykk i bildet for avstand og retning.
   Deretter **Neste: oppsett**.

### Oppsett

Etter kalibreringen, før øvingen: **Min plass**, **våpen**, **skytter** (vanlig eller *Aktiv skytter*), **underlag**
(tørt, normalt eller vått – styrer støvet i nedslagene) og **fiender og scenario**. Hver gruppe har navn, type (infanteri, MG-lag, skarpskytter, lett eller pansret kjøretøy), antall, tid etter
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
ned høydene på nytt. Vann og myr hentes samtidig, så nedslag der får sprut og dråpesøyler (last ned terrenget på nytt
for å få dem med i et eldre oppsett). Dataene lagres per bilde i `localStorage` og brukes til:

- synsstråler mot terrenget (`Perspektiv.tilBakke`), så avstander i bakker og dalsøkk blir riktige. Strålen følges
  helt til den treffer terrenget (utenfor modellen fortsetter kanthøyden, og svaret merkes som et grovt anslag), og
  aldri flat mark når det finnes terrengdata. I ⑨ Kontroll vises også høydeforskjellen til punktet,
- kulebaner som slår ned i terrenget og stoppes av hus og skog (`simuler(…, {bakke})`), og skyting mot mål i høyden,
- fienders føtter på terrengets høyde,
- horisonten med topper i Kalibrer ⑥, høydeoverlayet i ⑦ og relieffet i skissen.

Bare koordinatene til kamerastedet sendes til tjenestene, og først når du trykker på knappen. Skog regnes som 15 m høy og hus som 7 m hvis høyde mangler.

### 3D-fiender

Fiendene tegnes med den riggede modellen `assets/figurer/soldat.glb` (Mixamo-figur, 69 ledd, ca. 19 000 trekanter).
Valget ligger under *Fiendefigurer* i Oppsett. Figurer som er lavere enn ca. 20 px på skjermen, tegnes fortsatt som
silhuetter. Animasjonen følger tilstanden:

| Tilstand | Klipp | Mixamo-animasjon |
|---|---|---|
| står | `sta` | idle (Pro Rifle Pack) |
| løper (byks) | `lope` | Rifle Run – farten følger soldatens fart (klippet er laget for 4,1 m/s) |
| kaster seg ned | `kaste` | Rifle Kneel To Prone – spilles ferdig før han ligger |
| ligger / skyter liggende | `ligge` | Prone Idle (hodet ned når han er holdt nede) |
| reiser seg | `reise` | Prone To Crouch Transition |
| skyter knestående | `skyte_kne` | idle crouching aiming |
| truffet | `falle`, `falle_kne`, `falle_ligg` | death from the front, death crouching headshot front, Prone Death – etter stillingen han var i |

I sikteklippene dreies figuren så geværet, ikke hofta, peker mot oss. Geværet sitter fast i høyre hånd. Grepet
måles i siktestillingen, der geværet går fra høyre til venstre hånd. Figuren projiseres med to skjermvektorer (én
meter til høyre og én opp der soldaten står), så den passer også i panorama og med helning. Den blå
SWAT-uniformen farges om til skogsmønster når modellen lastes (`UNIFORM` i `js/figur.js`).

**Lage modellen på nytt fra Mixamo** (mixamo.com, gratis Adobe-konto):

1. Last ned figuren som FBX → `kilder/mixamo/soldat.fbx`.
2. Last ned animasjonene med samme figur som FBX, 30 fps, inn i samme mappe. *With* eller *Without Skin* spiller
   ingen rolle, og *In Place* trengs ikke: skriptet gjør løkkene stillestående selv. Filene kan beholde
   Mixamo-navnene. `KLIPP` øverst i skriptet sier hvilke filer som brukes til hvert klipp (første som finnes),
   og `Navn@0.2-0.8` tar bare med en del av et klipp.
3. Kjør Blender-skriptet. Det overfører animasjonene ledd for ledd, fjerner forflytningen i løkkene og lagrer
   farten de var laget for. Det krymper også teksturene og reduserer meshen.

   ```
   "C:\Program Files\Blender Foundation\Blender 3.0\blender.exe" -b -P tools/mixamo-til-glb.py -- kilder/mixamo assets/figurer/soldat.glb
   ```

   Med `--alle` til slutt kommer hver FBX-fil i mappa med som et eget klipp, slik at du kan se gjennom dem.

`kilder/` holdes utenfor git. Testdukken (`assets/figurer/testfigur.glb`, laget med `tools/lag-testfigur.mjs`)
brukes bare når `soldat.glb` mangler og adressen har `?testfigur`.

### Nedslag

Nedslaget regnes ut fra kulebanen (treffvinkel og retning), underlaget og kulas energi:

- **Farge fra bildet:** fargen i bildet der kula treffer, blandes inn i jorda, støvet og bladene, så nedslaget får samme
  farge og lysstyrke som underlaget. Langt unna blandes alt mot disen over horisonten.
- **Støv:** skyer som blåses ut, folder seg og løser seg opp («flipbøker» med 16 bilder i 8 varianter, laget med
  støyfunksjoner på skjermkortet når appen starter), med lys fra sola og skygge under. Det første støvet går opp som en
  søyle, resten driver med vinden.
- **Underlaget** (Oppsett): *tørt* gir mye lyst støv og et lavt slør som henger i opptil 6 s, *vått* gir mørke klumper og
  nesten ikke støv.
- **Utkast:** mange små korn og få store, klumper i jord og myr, grus og stein spretter én gang før de blir liggende.
- **Vann og myr** (fra OpenStreetMap, ellers fargen i bildet): dråpesøyler (høyere jo brattere treffet er), sprut
  framover, en krone, dis og ringer. Myr gir mørk sprut og torvklumper.
- **Busker og trær:** blader som daler og flagrer med vinden, bark- og treflis.

Partiklene tegnes med WebGL (`js/partikler.js`) og legges inn i scenen lag for lag, så dekning i bildet fortsatt skjuler
nedslag bak den. Uten WebGL tegnes en enklere 2D-utgave.

### Min plass (Oppsett)

Under «Min plass» velger du hvor nr. 2 ligger i forhold til skytteren: **venstre** (MG-en foran og til høyre for deg),
**høyre** (speilvendt) eller **bak** (skytteren ligger foran deg). Bildet ovenfra viser deg (blå), skytteren, våpenet,
klokkeretningene og hva bildet dekker. Trykk eller dra der for å flytte **munningen** (fremste punkt på løpet).
Skytteren legger seg bak våpenet. Valget huskes i nettleseren. Når våpenet flytter seg (ny plass, kamerahøyde eller
synsfelt), legges båndet, båndhaugen og hylsene ut på nytt der våpenet ligger.
