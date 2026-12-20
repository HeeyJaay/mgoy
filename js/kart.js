// Kart: kamerasted (GPS), kompassretning til klokka 12 og grunnpunkter med kartposisjon.
//
// Kartoppsett er ren matte + lagring: lat/lon <-> lokale meter rundt kamerastedet, der
//   x = sideavvik (+ høyre for klokka 12), z = avstand framover (mot klokka 12)
// – samme koordinater som resten av simulatoren (skisse, kulebaner, fiender). Avstander under noen
// kilometer: flat jord (ekvirektangulær tilnærming) er mer enn nøyaktig nok.
//
// KartVisning viser Kartverkets topografiske kart (Leaflet, lastes først når kartet åpnes) over
// scenen, med kamerasted, synsfelt, klokka 12-pil og grunnpunkter som kan dras.

const NØKKEL = "mgoy.kart";
const M_PER_GRAD = 111320;
const RAD = Math.PI / 180;

export class Kartoppsett {
  constructor() {
    this.lat = null; this.lon = null;
    this.retning = null; // grader fra nord (med klokka) til klokka 12
    this.bildeId = null;
  }

  /** Hent lagret oppsett for bildet, ellers fra bildets metadata (EXIF/GPano). */
  last(bildeId, standard = {}) {
    this.bildeId = bildeId;
    let d = null;
    try { d = JSON.parse(localStorage.getItem(`${NØKKEL}.${bildeId}`)); } catch {}
    d ??= standard;
    this.lat = d.lat ?? null; this.lon = d.lon ?? null; this.retning = d.retning ?? null;
  }
  lagre() {
    try { localStorage.setItem(`${NØKKEL}.${this.bildeId}`, JSON.stringify({ lat: this.lat, lon: this.lon, retning: this.retning })); } catch {}
  }

  get harSted() { return this.lat != null && this.lon != null; }
  get klar() { return this.harSted && this.retning != null; }

  /** Øst/nord i meter fra kamerastedet. */
  østNord(lat, lon) {
    return { ø: (lon - this.lon) * M_PER_GRAD * Math.cos(this.lat * RAD), n: (lat - this.lat) * M_PER_GRAD };
  }
  /** Kompasspeiling (grader) og avstand (m) fra kamerastedet. */
  peiling(lat, lon) {
    const { ø, n } = this.østNord(lat, lon);
    return { grader: ((Math.atan2(ø, n) / RAD) % 360 + 360) % 360, avstand: Math.hypot(ø, n) };
  }
  /** lat/lon -> lokale meter {x, z}. */
  tilLokal(lat, lon) {
    const { ø, n } = this.østNord(lat, lon), ψ = this.retning * RAD;
    return { x: ø * Math.cos(ψ) - n * Math.sin(ψ), z: ø * Math.sin(ψ) + n * Math.cos(ψ) };
  }
  /** Lokale meter {x, z} -> {lat, lon}. */
  fraLokal(x, z) {
    const ψ = this.retning * RAD;
    const ø = x * Math.cos(ψ) + z * Math.sin(ψ), n = -x * Math.sin(ψ) + z * Math.cos(ψ);
    return { lat: this.lat + n / M_PER_GRAD, lon: this.lon + ø / (M_PER_GRAD * Math.cos(this.lat * RAD)) };
  }
  /** Punkt i gitt kompassretning og avstand fra kamerastedet. */
  iRetning(grader, avstand) {
    const ø = Math.sin(grader * RAD) * avstand, n = Math.cos(grader * RAD) * avstand;
    return [this.lat + n / M_PER_GRAD, this.lon + ø / (M_PER_GRAD * Math.cos(this.lat * RAD))];
  }
}

/** Les «59.7441, 10.2045» eller «59,7441 10,2045» (også bare ett tall). */
export function lesKoordinater(tekst) {
  const tall = String(tekst).trim().replace(/(\d),(\d)/g, "$1.$2").split(/[\s;,]+/).filter(Boolean).map(Number);
  return tall.filter((t) => Number.isFinite(t));
}

// ---------------------------------------------------------------------------------------------
// Leaflet-kartet

const KARTVERKET_TOPO = "https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/{z}/{y}/{x}.png";

let leafletLastes = null;
function lastLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletLastes ??= new Promise((ok, feil) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "vendor/leaflet/leaflet.css";
    document.head.append(css);
    const s = document.createElement("script");
    s.src = "vendor/leaflet/leaflet.js";
    s.onload = () => ok(window.L);
    s.onerror = () => feil(new Error("Klarte ikke å laste kartbiblioteket"));
    document.head.append(s);
  });
  return leafletLastes;
}

/**
 * Kartet over scenen. hendelser:
 *  trykk(lat, lon)              – trykk i kartet
 *  flyttSted(lat, lon)          – kamerastedet dratt
 *  flyttRetning(grader)         – klokka 12-pila dratt
 *  flyttPunkt(id, lat, lon)     – grunnpunkt dratt
 *  velgPunkt(id)                – grunnpunkt trykket
 */
export class KartVisning {
  constructor(element, hendelser) {
    this.el = element;
    this.h = hendelser;
    this.kart = null;
    this.lag = null;
    this.sentrert = null; // bildeId kartet sist ble sentrert for
  }

  async vis(på) {
    this.el.hidden = !på;
    if (!på) return;
    const L = await lastLeaflet();
    if (!this.kart) {
      this.kart = L.map(this.el, { zoomControl: true, attributionControl: true }).setView([59.74, 10.2], 13);
      L.tileLayer(KARTVERKET_TOPO, { maxZoom: 18, attribution: "© Kartverket" }).addTo(this.kart);
      this.lag = L.layerGroup().addTo(this.kart);
      this.kart.on("click", (e) => this.h.trykk?.(e.latlng.lat, e.latlng.lng));
      this.kart.on("zoomend", () => { if (this.sisteTegn) this.tegn(...this.sisteTegn); }); // pila følger zoomen
    }
    this.kart.invalidateSize();
  }

  /** Sentrer på kamerastedet (eller på grunnpunktene / Norge) første gang for et bilde. */
  sentrer(oppsett, punkter, bildeId) {
    if (!this.kart || this.sentrert === bildeId) return;
    this.sentrert = bildeId;
    if (oppsett.harSted) this.kart.setView([oppsett.lat, oppsett.lon], 15);
    else if (punkter.length) this.kart.fitBounds(punkter.map((q) => [q.lat, q.lon]), { maxZoom: 15, padding: [40, 40] });
    else this.kart.setView([65, 13], 4);
  }

  flyTil(lat, lon, zoom = 15) { this.kart?.setView([lat, lon], Math.max(zoom, this.kart.getZoom())); }

  /**
   * Tegn alt på nytt. punkter = [{id, navn, lat, lon, fraKart, valgt, avstand}], synsfelt = grader
   * (360 = hele runden). former = [{navn, punkter: [[lat, lon]], lukket, farge, aktiv}] – linjer og bygg
   * fra Kalibrer ③ (hjørnene nummereres).
   */
  tegn(oppsett, punkter, synsfelt, former = [], { låst = false } = {}) {
    const L = window.L;
    if (!this.kart || !L) return;
    this.sisteTegn = [oppsett, punkter, synsfelt, former, { låst }];
    this.lag.clearLayers();
    for (const f of former) {
      if (!f.punkter.length) continue;
      if (f.enkel) { // flate uten hjørnemerker og navn (ildsektor, kartruter)
        L.polygon(f.punkter, { color: f.farge, weight: f.vekt ?? 1.5, opacity: 0.9, fillColor: f.fyllfarge ?? f.farge, fillOpacity: f.fyll ?? 0.2,
          dashArray: f.stiplet ? "4 4" : null, interactive: false }).addTo(this.lag);
        continue;
      }
      const stil = { color: f.farge, weight: f.aktiv ? 5 : f.stiplet ? 3 : 4, opacity: 0.95, fillOpacity: 0.25, interactive: false, dashArray: f.stiplet ? "8 6" : f.aktiv && f.lukket ? "6 4" : null };
      if (f.lukket && f.punkter.length >= 3) L.polygon(f.punkter, stil).addTo(this.lag);
      else if (f.punkter.length >= 2) L.polyline(f.punkter, stil).addTo(this.lag);
      f.punkter.forEach((q, i) => {
        L.marker(q, { interactive: false, icon: L.divIcon({ className: "kart-hjørne", html: f.lukket ? String(i + 1) : "", iconSize: [16, 16], iconAnchor: [8, 8] }) })
          .addTo(this.lag).getElement()?.style.setProperty("--farge", f.farge);
      });
      L.marker(f.punkter[0], { interactive: false, icon: L.divIcon({ className: "kart-ring", html: esc(f.navn), iconSize: [120, 16], iconAnchor: [-10, 20] }) }).addTo(this.lag);
    }
    if (oppsett.harSted) {
      const sted = [oppsett.lat, oppsett.lon];
      for (const r of [100, 200, 300, 500, 1000]) {
        L.circle(sted, { radius: r, color: "#333", weight: 1, opacity: 0.45, fill: false, interactive: false }).addTo(this.lag);
        L.marker(oppsett.iRetning(oppsett.retning ?? 0, r), { interactive: false,
          icon: L.divIcon({ className: "kart-ring", html: `${r} m`, iconSize: [50, 16], iconAnchor: [-4, 8] }) }).addTo(this.lag);
      }
      if (oppsett.retning != null) {
        const R = 1200;
        if (synsfelt < 359) {
          const fra = oppsett.retning - synsfelt / 2, steg = Math.max(2, synsfelt / 40);
          const kant = [sted];
          for (let g = fra; g <= fra + synsfelt + 1e-6; g += steg) kant.push(oppsett.iRetning(g, R));
          L.polygon(kant, { color: "#c8a000", weight: 1, fillColor: "#ffd400", fillOpacity: 0.12, interactive: false }).addTo(this.lag);
        }
        L.polyline([sted, oppsett.iRetning(oppsett.retning, R)], { color: "#c8a000", weight: 3, dashArray: "8 6", interactive: false }).addTo(this.lag);
        // Pila kan dras for å endre retningen
        const pil = L.marker(oppsett.iRetning(oppsett.retning, this.pilAvstand()), {
          draggable: !låst, interactive: !låst, icon: L.divIcon({ className: "kart-pil", html: "12", iconSize: [34, 34], iconAnchor: [17, 17] }),
          title: "Dra for å endre retningen til klokka 12",
        }).addTo(this.lag);
        pil.on("drag", (e) => {
          const { lat, lng } = e.target.getLatLng();
          this.h.flyttRetning?.(oppsett.peiling(lat, lng).grader, true);
        });
        pil.on("dragend", (e) => {
          const { lat, lng } = e.target.getLatLng();
          this.h.flyttRetning?.(oppsett.peiling(lat, lng).grader, false);
        });
      }
      const kamera = L.marker(sted, {
        draggable: !låst, interactive: !låst, title: låst ? "Egen stilling" : "Kamerastedet – dra for å flytte",
        icon: L.divIcon({ className: "kart-kamera", html: "📷", iconSize: [34, 34], iconAnchor: [17, 17] }),
      }).addTo(this.lag);
      kamera.on("dragend", (e) => { const { lat, lng } = e.target.getLatLng(); this.h.flyttSted?.(lat, lng); });
    }
    for (const q of punkter) {
      const m = L.marker([q.lat, q.lon], {
        draggable: !låst,
        icon: L.divIcon({
          className: `kart-gp${q.fraKart ? "" : " beregnet"}${q.valgt ? " valgt" : ""}`,
          html: `<span class="prikk"></span><span class="navn">${esc(q.navn)}${q.avstand != null ? ` <small>${Math.round(q.avstand / 10) * 10} m</small>` : ""}</span>`,
          iconSize: [16, 16], iconAnchor: [8, 8],
        }),
        title: q.fraKart ? q.navn : `${q.navn} (fra bildet/skissen – dra for å plassere i kartet)`,
      }).addTo(this.lag);
      m.on("click", () => this.h.velgPunkt?.(q.id));
      m.on("dragend", (e) => { const { lat, lng } = e.target.getLatLng(); this.h.flyttPunkt?.(q.id, lat, lng); });
    }
  }

  /** Avstanden til klokka 12-pila: litt innenfor kartutsnittet. */
  pilAvstand() {
    if (!this.kart) return 300;
    const b = this.kart.getBounds();
    const h = b.getNorth() - b.getSouth();
    return Math.max(30, Math.min(1000, h * M_PER_GRAD * 0.3));
  }
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
