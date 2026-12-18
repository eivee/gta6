// Search across everything a player might type: a location's name, what it is, its district or area,
// the real-world place it is based on, or its description. Results come back grouped: districts to
// zoom to, categories to show on their own, and locations ranked by how well their name matches.

export type Searchable = {
  id: string;
  kind: string;
  name: string;
  type?: string;
  area?: string;
  real_life?: string;
  description?: string;
  district?: string;
  /** The translated name, when it differs (src/l10n.ts); both the name and it are searched. */
  label?: string;
  l10n?: { type?: string; description?: string };
};

/**
 * Lowercase, accents removed, punctuation to spaces: "Señora's" and "senoras" match. Cyrillic stays,
 * with ё and й folded into е and и the same way (their marks are accents too), so "ёлка" finds "елка".
 * Polish ł, which has no decomposed form, becomes l. Arabic stays too, without its vowel marks and
 * tatweel, with the hamza forms of alif (أ إ آ) as plain ا, ؤ and ئ as و and ي, ة as ه and ى as ي,
 * the spellings people type interchangeably; Arabic-Indic digits become 0-9.
 */
export const normalize = (s: string) =>
  s
    .replace(/ß/g, "ss")
    .replace(/ł/gi, "l")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .normalize("NFD")
    .replace(/[\p{M}\u0640]/gu, "") // combining marks (accents, Arabic vowel marks) and tatweel
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase()
    .replace(/[^a-z0-9а-я\u0621-\u064a]+/g, " ")
    .trim();

type Entry<T> = { it: T; name: string; text: string };

export function buildIndex<T extends Searchable>(items: T[], categoryName: (kind: string) => string) {
  return items.map((it): Entry<T> => ({
    it,
    name: normalize(it.label && it.label !== it.name ? `${it.label} ${it.name}` : it.name),
    text: normalize(
      [
        it.label,
        it.name,
        it.l10n?.type,
        it.type,
        categoryName(it.kind),
        it.district,
        it.area,
        it.real_life,
        it.l10n?.description,
        it.description,
      ].join(" "),
    ),
  }));
}

/** Lower is better: the name starts with the query, then a name word does, then the name has it, then anything else. */
function rank(name: string, query: string, words: string[], fuzzy: boolean) {
  if (name.startsWith(query)) return 0;
  if (words.every((w) => name.split(" ").some((n) => n.startsWith(w)))) return 1;
  if (words.every((w) => has(name, w, fuzzy))) return 2;
  return 3;
}

/** Edit distance between a and b, a swap of two neighbouring letters counting as one edit. Gives up
 * (returning max + 1) once it must exceed max. */
export function distance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    [before, prev] = [prev, row];
  }
  return prev[b.length];
}

/**
 * A query word that is in the text, or, when fuzzy, one or two typos away from the start of a word in it
 * ("hiden" finds "hidden", "wank" finds "waink"). Words under 4 letters must match exactly.
 */
function has(text: string, w: string, fuzzy: boolean, near = new Map<string, boolean>()) {
  if (text.includes(w)) return true;
  if (!fuzzy || w.length < 4) return false;
  const max = w.length < 7 ? 1 : 2;
  return text.split(" ").some((t) => {
    // The same few thousand words recur across entries, so each is compared once per search.
    let hit = near.get(t);
    if (hit === undefined) {
      hit = [-1, 0, 1].some((d) => w.length + d <= t.length && distance(w, t.slice(0, w.length + d), max) <= max);
      near.set(t, hit);
    }
    return hit;
  });
}

export type Results<T> = {
  districts: { name: string; count: number }[];
  categories: { kind: string; name: string; count: number }[];
  items: T[];
  more: number;
  /** Nothing matched as typed, so these allow a typo or two. */
  fuzzy: boolean;
};

export function search<T extends Searchable>(
  index: Entry<T>[],
  rawQuery: string,
  districts: string[],
  categories: { kind: string; name: string; alt?: string }[],
  limit = 30,
): Results<T> {
  const query = normalize(rawQuery);
  const words = query.split(" ").filter(Boolean);
  if (!words.length || query.length < 2) return { districts: [], categories: [], items: [], more: 0, fuzzy: false };
  const exact = find(index, query, words, districts, categories, limit, false);
  return exact.districts.length || exact.categories.length || exact.items.length
    ? exact
    : find(index, query, words, districts, categories, limit, true);
}

function find<T extends Searchable>(
  index: Entry<T>[],
  query: string,
  words: string[],
  districts: string[],
  categories: { kind: string; name: string; alt?: string }[],
  limit: number,
  fuzzy: boolean,
): Results<T> {
  const near = new Map(words.map((w) => [w, new Map<string, boolean>()]));
  const matches = index.filter((e) => words.every((w) => has(e.text, w, fuzzy, near.get(w))));
  matches.sort(
    (a, b) => rank(a.name, query, words, fuzzy) - rank(b.name, query, words, fuzzy) || a.name.length - b.name.length,
  );

  const byDistrict = new Map<string, number>();
  for (const e of index) if (e.it.district) byDistrict.set(e.it.district, (byDistrict.get(e.it.district) ?? 0) + 1);
  const byKind = new Map<string, number>();
  for (const e of index) byKind.set(e.it.kind, (byKind.get(e.it.kind) ?? 0) + 1);
  const named = (name: string) => words.every((w) => has(normalize(name), w, fuzzy));

  return {
    districts: districts.filter(named).map((name) => ({ name, count: byDistrict.get(name) ?? 0 })),
    categories: categories
      .filter((c) => named(c.name) || (!!c.alt && named(c.alt)))
      .map((c) => ({ kind: c.kind, name: c.name, count: byKind.get(c.kind) ?? 0 })),
    items: matches.slice(0, limit).map((e) => e.it),
    more: Math.max(0, matches.length - limit),
    fuzzy,
  };
}
