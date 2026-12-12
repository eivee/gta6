/**
 * The sync packs details into descriptions as "; Label: value" parts ("A Fleeca bank. Teller robbery;
 * Take value: $10,000 - $30,000"). These are the labels it uses; anything else stays in the prose, so a
 * sentence like "Walk through the door: ..." isn't mistaken for one.
 */
const LABELS = new Set([
  "Take value",
  "Security",
  "Style",
  "Gang",
  "Inventory",
  "Robbery",
  "Unlocked",
  "Specialty",
  "Parking spots",
  "Code",
  "Price",
  "Key valuables",
  "Narcotics",
  "Jewelry",
  "Marked bills",
  "Computer password",
  "Set",
  "Missable",
]);

/** Splits a description into its prose and its labelled facts, in order. */
export function splitFacts(description: string): { text: string; facts: [label: string, value: string][] } {
  const prose: string[] = [];
  const facts: [string, string][] = [];
  for (const part of description.split(/;\s+/)) {
    const m = /^([A-Z][A-Za-z ]+): (.+)$/.exec(part.trim());
    if (m && LABELS.has(m[1])) facts.push([m[1], m[2].trim()]);
    else prose.push(part);
  }
  return { text: prose.join("; ").trim(), facts };
}
