// Translations of the map data, one file per language: public/data/l10n-<lang>.json. The upstream
// data files stay untouched, so syncing them never conflicts with a translation.
//
// Names follow one rule in every language: a proper name (a vehicle, a shop, a brand, a district)
// stays as the game shows it; a descriptive one ("Yellow Loot Box (rooftop)") is translated, and the
// original is shown under it. Only translated names are listed in `names`.
//
// A description's translation carries a hash of the English prose it was made from. When the English
// changes upstream the hash no longer matches and the English shows until it is translated again,
// rather than a translation of something that is no longer there.
import { checksum } from "./progress.ts";
import { splitFacts } from "./facts.ts";

export type L10n = {
  /** Category group ("Collectibles") to its translation. */
  groups?: Record<string, string>;
  /** Category key ("flamingo") to its translated name. */
  kinds?: Record<string, string>;
  /** A location's type ("Clothes shop") to its translation. */
  types?: Record<string, string>;
  /** A fact label from a description ("Take value") to its translation. */
  facts?: Record<string, string>;
  /** Descriptive names only: English name to translation. */
  names?: Record<string, string>;
  /** Location id to the translated prose of its description and the hash of the English it came from. */
  items?: Record<string, { d: string; h: string }>;
};

/** The hash a description translation must carry: of the English prose, facts left out. */
export const sourceHash = (description: string) => checksum([splitFacts(description).text]);

/** What a location shows in the current language; fields with no usable translation are left out. */
export function localize(
  it: { id: string; name: string; type?: string; description?: string },
  l10n: L10n,
): { label: string; l10n?: { type?: string; description?: string } } {
  const label = l10n.names?.[it.name] || it.name;
  const type = it.type ? l10n.types?.[it.type] : undefined;
  const tr = l10n.items?.[it.id];
  const description = tr && it.description && tr.h === sourceHash(it.description) ? tr.d : undefined;
  return type || description ? { label, l10n: { type, description } } : { label };
}
