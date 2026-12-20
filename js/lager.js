// Lager for store data (terrengdata, malte masker) i IndexedDB. localStorage rommer bare ca. 5 MB per nettsted,
// og høydedata for 10–20 km eller masker malt i bildet blir fort større enn det.

const DB = "mgoy", LAGER = "data";
let dbLøfte = null;

function åpne() {
  if (!dbLøfte) {
    dbLøfte = new Promise((ok, feil) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(LAGER);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => feil(r.error);
    });
    dbLøfte.catch(() => { dbLøfte = null; });
  }
  return dbLøfte;
}

async function gjør(modus, f) {
  const db = await åpne();
  return new Promise((ok, feil) => {
    const tx = db.transaction(LAGER, modus), r = f(tx.objectStore(LAGER));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = () => feil(tx.error);
    tx.onabort = () => feil(tx.error);
  });
}

/** Verdien som er lagret under nøkkelen, eller undefined. */
export const hentData = (nøkkel) => gjør("readonly", (s) => s.get(nøkkel)).catch(() => undefined);
/** Lagre en verdi (objekt, streng, Blob …). Gir true når den er lagret. */
export const lagreData = (nøkkel, verdi) => gjør("readwrite", (s) => s.put(verdi, nøkkel)).then(() => true, () => false);
export const slettData = (nøkkel) => gjør("readwrite", (s) => s.delete(nøkkel)).catch(() => {});
