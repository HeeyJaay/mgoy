// Forbedringsforslag: enkel liste som lagres lokalt i nettleseren (localStorage).
// Knappen øverst til høyre åpner et vindu der man legger inn forslag og krysser av når de er utført.

const NØKKEL = "mgoy.forbedringer";

function hent() {
  try { return JSON.parse(localStorage.getItem(NØKKEL)) ?? []; } catch { return []; }
}
function lagre(liste) {
  try { localStorage.setItem(NØKKEL, JSON.stringify(liste)); } catch {}
}
const dato = (t) => new Date(t).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "numeric" });

export function startForbedringer({ knapp, dialog }) {
  let liste = hent();
  const tekstfelt = dialog.querySelector("#fb-tekst");
  const ol = dialog.querySelector("#fb-liste");

  function oppdater() {
    const åpne = liste.filter((f) => !f.utført).length;
    knapp.querySelector(".teller").textContent = åpne ? String(åpne) : "";
    knapp.querySelector(".teller").hidden = !åpne;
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
      li.classList.toggle("utført", f.utført);
      const boks = document.createElement("input");
      boks.type = "checkbox";
      boks.checked = f.utført;
      boks.setAttribute("aria-label", "Utført");
      boks.addEventListener("change", () => {
        f.utført = boks.checked;
        f.utførtDato = f.utført ? Date.now() : null;
        lagre(liste); oppdater();
      });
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
        liste = liste.filter((x) => x !== f);
        lagre(liste); oppdater();
      });
      li.append(boks, tekst, slett);
      ol.append(li);
    }
  }

  function leggTil() {
    const tekst = tekstfelt.value.trim();
    if (!tekst) { tekstfelt.focus(); return; }
    liste.push({ id: crypto.randomUUID?.() ?? String(Date.now()), tekst, opprettet: Date.now(), utført: false, utførtDato: null });
    lagre(liste);
    tekstfelt.value = "";
    oppdater();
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

  knapp.addEventListener("click", () => { oppdater(); dialog.showModal(); tekstfelt.focus(); });
  dialog.querySelector("#fb-legg-til").addEventListener("click", leggTil);
  dialog.querySelector("#fb-lukk").addEventListener("click", () => dialog.close());
  dialog.querySelector("#fb-eksport").addEventListener("click", eksporter);
  tekstfelt.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) leggTil(); });
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); }); // klikk utenfor lukker
  oppdater();
}
