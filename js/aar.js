// AAR (etter-handling-gjennomgang). V1: viser kommandologgen med tidsstempel.
import { kommandoTilTekst } from "./kommandoer.js";

export function formaterTid(ms) {
  const s = ms / 1000;
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`;
}

export function loggLinje(post, doktrine) {
  const tekst = post.gyldig ? kommandoTilTekst(post.kommando, doktrine) : `Ugyldig: ${post.feil}`;
  return { tid: formaterTid(post.tRel), tekst, kilde: post.kilde, gyldig: post.gyldig };
}

/** Eksporter loggen som JSON-tekst (for senere analyse). */
export function eksporter(buss) {
  return JSON.stringify(buss.logg, null, 2);
}
