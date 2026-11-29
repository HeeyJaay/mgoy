// Scenariomotor. V1-stub – øvelser beskrives som hendelseskjeder i data/scenarioer/*.json.

export async function lastScenario(navn) {
  const svar = await fetch(`data/scenarioer/${navn}.json`);
  if (!svar.ok) throw new Error(`Fant ikke scenario «${navn}»`);
  return svar.json();
}
