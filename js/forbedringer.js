// Forbedringsforslag: knappen øverst til høyre åpner et vindu der man legger inn forslag og krysser
// av når de er utført.
//
// Lagring:
//   - Kjøres appen via tools/serve.mjs, lagres lista i prosjektmappa (data/forbedringer.json) via
//     /api/forbedringer. Da kan utviklingsverktøy (og Claude) lese forslagene direkte, og nettbrett og
//     PC som bruker samme server deler lista.
//   - Uten server (f.eks. GitHub Pages) lagres lista i nettleseren (localStorage).
//   Forslag som ligger i nettleseren flyttes over til fila første gang serveren er tilgjengelig.

const NØKKEL = "mgoy.forbedringer";
const API = "api/forbedringer";

const lokal = {
  hent() { try { return JSON.parse(localStorage.getItem(NØKKEL)) ?? []; } catch { return []; } },
  lagre(liste) { try { localStorage.setItem(NØKKEL, JSON.stringify(liste)); } catch {} },
  tøm() { try { localStorage.removeItem(NØKKEL); } catch {} },
};
const server = {
  async hent() {
    try {
      const r = await fetch(API, { cache: "no-store" });
      if (!r.ok) return null;
      const d = await r.json();
      return Array.isArray(d) ? d : null;
    } catch { return null; }
  },
  async lagre(liste) {
    try {
      const r = await fetch(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(liste) });
      return r.ok;
    } catch { return false; }
  },
};

const dato = (t) => new Date(t).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "numeric" });
const nyId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export async function startForbedringer({ knapp, dialog }) {
  let liste = [];
  let modus = "lokal"; // "server" | "lokal"
  const tekstfelt = dialog.querySelector("#fb-tekst");
  const ol = dialog.querySelector("#fb-liste");
  const info = dialog.querySelector("#fb-lagring");

  async function last() {
    const fraServer = await server.hent();
    if (fraServer) {
      modus = "server";
      // Flytt forslag som bare ligger i nettleseren over til fila
      const kjente = new Set(fraServer.map((f) => f.id));
      const bareLokale = lokal.hent().filter((f) => f?.id && !kjente.has(String(f.id)));
      liste = fraServer;
      if (bareLokale.length) {
        liste = [...fraServer, ...bareLokale.map((f) => ({ ...f, id: String(f.id) }))];
        if (await server.lagre(liste)) lokal.tøm();
      } else lokal.tøm();
    } else {
      modus = "lokal";
      liste = lokal.hent();
    }
  }

  /** Hent siste versjon, gjør endringen og lagre – så to enheter ikke overskriver hverandre. */
  async function endre(fn) {
    if (modus === "server") {
      const fersk = await server.hent();
      if (fersk) liste = fersk;
      fn();
      if (!(await server.lagre(liste))) {
        // Serveren svarer ikke lenger – ta vare på lista i nettleseren til den er tilbake
        modus = "lokal";
        lokal.lagre(liste);
      }
    } else {
      fn();
      lokal.lagre(liste);
    }
    oppdater();
  }

  function oppdater() {
    const åpne = liste.filter((f) => !f.utført).length;
    const teller = knapp.querySelector(".teller");
    teller.textContent = åpne ? String(åpne) : "";
    teller.hidden = !åpne;
    info.textContent = modus === "server"
      ? "Lagres i prosjektmappa (data/forbedringer.json) – delt mellom alle enheter som bruker denne serveren."
      : "Lagres bare i denne nettleseren på denne enheten (fant ikke den lokale serveren).";
    ol.replaceChildren();
    const sortert = [...liste].sort((a, b) => (a.utført - b.utført) || (b.opprettet - a.opprettet));
    if (!sortert.length) {
      const li = document.createElement("li");
      li.className = "tom";
      li.textContent = "Ingen forslag ennå.";
      ol.append(li);
    }
    for (const f of sortert) {
      const li = document.createElement("li");
      li.classList.toggle("utført", !!f.utført);
      const boks = document.createElement("input");
      boks.type = "checkbox";
      boks.checked = !!f.utført;
      boks.setAttribute("aria-label", "Utført");
      boks.addEventListener("change", () => endre(() => {
        const x = liste.find((y) => y.id === f.id);
        if (x) { x.utført = boks.checked; x.utførtDato = x.utført ? Date.now() : null; }
      }));
      const tekst = document.createElement("div");
      tekst.className = "fb-tekst";
      tekst.textContent = f.tekst;
      const meta = document.createElement("div");
      meta.className = "fb-meta";
      meta.textContent = `Lagt inn ${dato(f.opprettet)}` + (f.utført && f.utførtDato ? ` · utført ${dato(f.utførtDato)}` : "");
      tekst.append(meta);
      const slett = document.createElement("button");
      slett.className = "knapp liten";
      slett.textContent = "Slett";
      slett.addEventListener("click", () => {
        if (!confirm("Slette forslaget?")) return;
        endre(() => { liste = liste.filter((x) => x.id !== f.id); });
      });
      li.append(boks, tekst, slett);
      ol.append(li);
    }
  }

  async function leggTil() {
    const tekst = tekstfelt.value.trim();
    if (!tekst) { tekstfelt.focus(); return; }
    tekstfelt.value = "";
    await endre(() => liste.push({ id: nyId(), tekst, opprettet: Date.now(), utført: false, utførtDato: null }));
    tekstfelt.focus();
  }

  function eksporter() {
    const linjer = [...liste]
      .sort((a, b) => (a.utført - b.utført) || (a.opprettet - b.opprettet))
      .map((f) => `${f.utført ? "[x]" : "[ ]"} ${f.tekst.replace(/\n/g, " ")} (${dato(f.opprettet)})`);
    const blob = new Blob([`MGØY – forbedringsforslag\n\n${linjer.join("\n")}\n`], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `mgoy-forbedringer-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  knapp.addEventListener("click", async () => {
    dialog.showModal();
    tekstfelt.focus();
    await last(); // vis siste versjon (kan være endret fra en annen enhet)
    oppdater();
  });
  dialog.querySelector("#fb-legg-til").addEventListener("click", leggTil);
  dialog.querySelector("#fb-lukk").addEventListener("click", () => dialog.close());
  dialog.querySelector("#fb-eksport").addEventListener("click", eksporter);
  tekstfelt.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) leggTil(); });
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); }); // klikk utenfor lukker

  await last();
  oppdater();
}
