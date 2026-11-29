// Nedslagsmodell. V1-stub – fylles ut når spesifikasjonen for nedslag/korreksjon foreligger.
// Grensesnitt (forslag): gitt et siktepunkt på bakken returneres en liste nedslag
// i bakkekoordinater {avstand, sideavvik}, som terreng.js tegner skalert etter avstand.
// Spredning er en forenklet treningsparameter (fra scenario), ikke våpendata.

export function nedslag(siktepunkt, { antall = 0, spredningSide = 0, spredningDybde = 0 } = {}) {
  const gauss = () => {
    const u = 1 - Math.random(), v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return Array.from({ length: antall }, () => ({
    avstand: siktepunkt.avstand + gauss() * spredningDybde,
    sideavvik: siktepunkt.sideavvik + gauss() * spredningSide,
  }));
}
