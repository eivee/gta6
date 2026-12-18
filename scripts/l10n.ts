/**
 * Data translations (public/data/l10n-<lang>.json, read by src/l10n.ts).
 *
 *   pnpm l10n:extract <lang> [dir]  writes what still needs translating to dir (default l10n-work/<lang>):
 *                                   dicts.json (categories, groups, types, fact labels), names.json and
 *                                   descriptions-NN.json, each a { key: English } object to translate.
 *   pnpm l10n:apply <lang> [dir]    reads the translated files back from dir (same names, ending in
 *                                   .out.json, same keys, translated values) and merges them in.
 *   pnpm l10n:check <lang>          reports coverage and likely mistakes; exits 1 on errors.
 *
 * Only English that has no up-to-date translation is extracted, so after a data sync the work is
 * the new and changed entries alone. Identical descriptions are translated once.
 *
 * Names: a translator returns the name unchanged for a proper name (vehicle, shop, brand, place)
 * and a translation for a descriptive one. Both are stored, so a name is never asked about twice.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { splitFacts } from "../src/facts.ts";
import { sourceHash, type L10n } from "../src/l10n.ts";
import { mergePlaces } from "../src/merge.ts";

type Entry = { id: string; kind: string; name: string; type?: string; description?: string; x: number; y: number };
type Source = {
  groups: string[];
  kinds: { key: string; name: string }[];
  items: Entry[];
};
export type Work = {
  dicts: Record<string, string>;
  names: Record<string, string>;
  /** Batches of unique description prose, keyed d<n>. */
  descriptions: Record<string, string>[];
};

const FACT_LABELS = (description: string) => splitFacts(description).facts.map(([label]) => label);

export function readSource(root: string): Source {
  const read = <T>(f: string) => JSON.parse(readFileSync(join(root, "data", f), "utf8")) as T;
  const cats = read<{ groups: string[]; kinds: { key: string; name: string }[] }>("categories.json");
  const { items } = mergePlaces(read<Entry[]>("locations.json"), read<Entry[]>("places.json"));
  return { groups: cats.groups, kinds: cats.kinds, items };
}

/** Dictionary keys in the work file: "group:Collectibles", "kind:flamingo", "type:Bank", "fact:Security". */
function dictEntries(src: Source): [key: string, english: string][] {
  const types = new Set<string>(),
    facts = new Set<string>();
  for (const it of src.items) {
    if (it.type) types.add(it.type);
    if (it.description) for (const f of FACT_LABELS(it.description)) facts.add(f);
  }
  return [
    ...src.groups.map((g): [string, string] => [`group:${g}`, g]),
    ...src.kinds.map((k): [string, string] => [`kind:${k.key}`, k.name]),
    ...[...types].sort().map((t): [string, string] => [`type:${t}`, t]),
    ...[...facts].sort().map((f): [string, string] => [`fact:${f}`, f]),
  ];
}

const SECTION = { group: "groups", kind: "kinds", type: "types", fact: "facts" } as const;
const dictHas = (l10n: L10n, key: string) => {
  const [section, ...rest] = key.split(":");
  return !!l10n[SECTION[section as keyof typeof SECTION]]?.[rest.join(":")];
};

/** Everything without an up-to-date translation. */
export function extract(src: Source, l10n: L10n, batchSize = 700): Work {
  const dicts = Object.fromEntries(dictEntries(src).filter(([key]) => !dictHas(l10n, key)));
  const names = Object.fromEntries(
    [...new Set(src.items.map((it) => it.name))].filter((n) => !l10n.names?.[n]).map((n) => [n, n]),
  );
  const prose = new Set<string>();
  for (const it of src.items) {
    if (!it.description) continue;
    const text = splitFacts(it.description).text;
    const tr = l10n.items?.[it.id];
    if (text && !(tr && tr.h === sourceHash(it.description))) prose.add(text);
  }
  const all = [...prose];
  const descriptions: Record<string, string>[] = [];
  for (let i = 0; i < all.length; i += batchSize)
    descriptions.push(Object.fromEntries(all.slice(i, i + batchSize).map((text, j) => [`d${i + j}`, text])));
  return { dicts, names, descriptions };
}

/** Merges translated work back: tr has the same keys as work, with translated values. */
export function apply(src: Source, l10n: L10n, work: Work, tr: Work): L10n {
  const next: Required<L10n> = {
    groups: { ...l10n.groups },
    kinds: { ...l10n.kinds },
    types: { ...l10n.types },
    facts: { ...l10n.facts },
    names: { ...l10n.names },
    items: { ...l10n.items },
  };
  for (const [key, value] of Object.entries(tr.dicts)) {
    const [section, ...rest] = key.split(":");
    const target = SECTION[section as keyof typeof SECTION];
    if (target && key in work.dicts && value.trim()) next[target][rest.join(":")] = value.trim();
  }
  for (const [name, value] of Object.entries(tr.names))
    if (name in work.names && value.trim()) next.names[name] = value.trim();
  // English prose to its translation, then to every location that has that prose.
  const byText = new Map<string, string>();
  work.descriptions.forEach((batch, i) => {
    for (const [key, text] of Object.entries(batch)) {
      const value = tr.descriptions[i]?.[key];
      if (value?.trim()) byText.set(text, value.trim());
    }
  });
  for (const it of src.items) {
    if (!it.description) continue;
    const d = byText.get(splitFacts(it.description).text);
    if (d) next.items[it.id] = { d, h: sourceHash(it.description) };
  }
  return sortKeys(next);
}

/** What the translator left unanswered, per work file: missing or empty values. */
export function unanswered(work: Work, tr: Work): string[] {
  const gaps = (name: string, w: Record<string, string>, t: Record<string, string> | undefined) => {
    const n = Object.keys(w).filter((k) => !t?.[k]?.trim()).length;
    return n ? [`${name}: ${n} of ${Object.keys(w).length} unanswered`] : [];
  };
  return [
    ...gaps("dicts", work.dicts, tr.dicts),
    ...gaps("names", work.names, tr.names),
    ...work.descriptions.flatMap((b, i) => gaps(`descriptions-${String(i).padStart(2, "0")}`, b, tr.descriptions[i])),
  ];
}

/** Work files from an earlier extract, answers included: stale answers must never meet new English. */
export const WORK_FILE = /^(dicts|names|descriptions-\d+)(\.out)?\.json(\.part\.json)?$/;

/** Stable key order, so a re-run changes only what changed. */
function sortKeys(l10n: Required<L10n>): Required<L10n> {
  const sorted = <T>(o: Record<string, T>) =>
    Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return {
    groups: sorted(l10n.groups),
    kinds: sorted(l10n.kinds),
    types: sorted(l10n.types),
    facts: sorted(l10n.facts),
    names: sorted(l10n.names),
    items: sorted(l10n.items),
  };
}

/** One entry per line: readable diffs for a file this size. */
export function serialize(l10n: L10n): string {
  const section = (o: Record<string, unknown>) =>
    Object.entries(o)
      .map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
      .join(",\n");
  const parts = Object.entries(l10n).map(
    ([name, o]) => `  ${JSON.stringify(name)}: {\n${section(o as Record<string, unknown>)}\n  }`,
  );
  return `{\n${parts.join(",\n")}\n}\n`;
}

const NUMBERS = /\d[\d,.]*/g;
/** Languages not written in Latin letters: a translation with none of their script was likely left in English. */
const SCRIPTS: Record<string, [RegExp, string]> = {
  ru: [/[а-яё]/i, "Cyrillic"],
  ar: [/[\u0600-\u06ff]/, "Arabic script"],
};
/** A capitalised word inside a sentence, or a word with a capital after its first letter: likely a name. */
const NAME_WORDS = /(?<=[a-z,;:)] )[A-Z][\w'’.-]*[\w]|\b[A-Za-z]*[a-z][A-Z][\w'’-]*/g;

/**
 * Likely mistakes in one translation of English prose, for a person to look at. Numbers are compared
 * loosely (1.5 and 1,5, 23.00 and 23:00, 10,000 and 10 000 are the same), yet a faithful translation
 * can still drop one ("24/7" is "круглосуточно"), so these are warnings. Errors are reserved for what
 * is certainly broken: a translation with nothing in it.
 */
export function review(en: string, tr: string, lang: string): { errors: string[]; warnings: string[] } {
  const errors: string[] = [],
    warnings: string[] = [];
  if (!tr.trim()) errors.push("empty translation");
  const flat = (s: string) => s.replace(/(\d)[ \u00a0,](?=\d{3}\b)/g, "$1").replace(/(\d)[,:](?=\d)/g, "$1.");
  const nums = (s: string) => (flat(s).match(NUMBERS) ?? []).map((n) => n.replace(/[,.]$/, ""));
  const trNums = new Set(nums(tr));
  const missing = [...new Set(nums(en))].filter((n) => !trNums.has(n));
  if (missing.length) warnings.push(`numbers ${missing.join(", ")} missing`);
  const names = [...new Set((en.match(NAME_WORDS) ?? []).map((w) => w.replace(/['’]s$/, "")))].filter(
    (w) => !tr.includes(w),
  );
  if (names.length) warnings.push(`names not kept: ${names.join(", ")}`);
  const script = SCRIPTS[lang];
  if (script && !script[0].test(tr)) warnings.push(`no ${script[1]}: left in English?`);
  return { errors, warnings };
}

export function check(src: Source, l10n: L10n, lang: string) {
  const errors: string[] = [],
    warnings: string[] = [];
  const dicts = dictEntries(src);
  const missingDicts = dicts.filter(([key]) => !dictHas(l10n, key)).map(([key]) => key);
  const names = new Set(src.items.map((it) => it.name));
  const missingNames = [...names].filter((n) => !l10n.names?.[n]);
  let withProse = 0,
    current = 0,
    stale = 0;
  const ids = new Set(src.items.map((it) => it.id));
  for (const it of src.items) {
    if (!it.description || !splitFacts(it.description).text) continue;
    withProse++;
    const tr = l10n.items?.[it.id];
    if (!tr) continue;
    if (tr.h !== sourceHash(it.description)) {
      stale++;
      continue;
    }
    current++;
    const r = review(splitFacts(it.description).text, tr.d, lang);
    errors.push(...r.errors.map((e) => `${it.id}: ${e}`));
    warnings.push(...r.warnings.map((w) => `${it.id}: ${w}`));
  }
  const orphans = Object.keys(l10n.items ?? {}).filter((id) => !ids.has(id));
  return {
    coverage: {
      dicts: [dicts.length - missingDicts.length, dicts.length],
      names: [names.size - missingNames.length, names.size],
      descriptions: [current, withProse],
      stale,
      orphans: orphans.length,
    },
    missingDicts,
    errors,
    warnings,
  };
}

const LANG = /^[a-z]{2}(-[A-Z]{2})?$/;
const l10nPath = (lang: string) => join("public/data", `l10n-${lang}.json`);
const readL10n = (lang: string): L10n =>
  existsSync(l10nPath(lang)) ? (JSON.parse(readFileSync(l10nPath(lang), "utf8")) as L10n) : {};

function readWork(dir: string, suffix: string, missing: string[] = []): Work {
  const read = (f: string) => {
    if (existsSync(join(dir, f + suffix)))
      return JSON.parse(readFileSync(join(dir, f + suffix), "utf8")) as Record<string, string>;
    missing.push(f + suffix);
    return {};
  };
  const batches = readdirSync(dir)
    .filter((f) => /^descriptions-\d+\.json$/.test(f))
    .sort();
  return {
    dicts: read("dicts"),
    names: read("names"),
    descriptions: batches.map((f) => read(f.replace(/\.json$/, ""))),
  };
}

if (import.meta.main) {
  const [cmd, lang, dirArg] = process.argv.slice(2);
  if (!["extract", "apply", "check"].includes(cmd) || !LANG.test(lang ?? "") || lang === "en") {
    console.error("Usage: node scripts/l10n.ts extract|apply|check <lang> [dir]");
    process.exit(2);
  }
  const dir = dirArg ?? join("l10n-work", lang);
  const src = readSource("public");
  const l10n = readL10n(lang);
  if (cmd === "extract") {
    const work = extract(src, l10n);
    mkdirSync(dir, { recursive: true });
    for (const f of readdirSync(dir)) if (WORK_FILE.test(f)) rmSync(join(dir, f));
    const write = (f: string, o: Record<string, string>) =>
      writeFileSync(join(dir, f), JSON.stringify(o, null, 1) + "\n");
    write("dicts.json", work.dicts);
    write("names.json", work.names);
    work.descriptions.forEach((b, i) => write(`descriptions-${String(i).padStart(2, "0")}.json`, b));
    console.log(
      `${dir}: ${Object.keys(work.dicts).length} dictionary entries, ${Object.keys(work.names).length} names, ` +
        `${work.descriptions.reduce((n, b) => n + Object.keys(b).length, 0)} descriptions in ${work.descriptions.length} files`,
    );
  } else if (cmd === "apply") {
    const work = readWork(dir, ".json");
    const missing: string[] = [];
    const tr = readWork(dir, ".out.json", missing);
    // An empty work file needs no answer; any other without one means the round isn't finished.
    const needed = missing.filter((f) => {
      const name = f.replace(/\.out\.json$/, "");
      const w = name === "dicts" ? work.dicts : name === "names" ? work.names : work.descriptions[+name.slice(13)];
      return Object.keys(w ?? {}).length > 0;
    });
    if (needed.length) {
      console.error(`No translations yet in ${dir} for: ${needed.join(", ")}. Nothing was applied.`);
      process.exit(1);
    }
    const before = JSON.stringify(l10n);
    const next = apply(src, l10n, work, tr);
    writeFileSync(l10nPath(lang), serialize(next));
    const gaps = unanswered(work, tr);
    console.log(
      `${l10nPath(lang)} ${JSON.stringify(next) === before ? "unchanged" : "updated"}` +
        (gaps.length ? `; left for next time:\n${gaps.map((g) => `  ${g}`).join("\n")}` : ""),
    );
  } else {
    const r = check(src, l10n, lang);
    const pct = ([a, b]: number[]) => `${a}/${b} (${b ? ((100 * a) / b).toFixed(1) : "100"}%)`;
    console.log(
      `${lang}: dictionaries ${pct(r.coverage.dicts)}, names ${pct(r.coverage.names)}, descriptions ${pct(r.coverage.descriptions)}, ` +
        `${r.coverage.stale} outdated, ${r.coverage.orphans} for removed locations`,
    );
    if (r.warnings.length)
      console.log(`\n${r.warnings.length} warnings:\n${r.warnings.map((w) => `  ${w}`).join("\n")}`);
    if (r.errors.length) {
      console.error(`\n${r.errors.length} errors:\n${r.errors.map((e) => `  ${e}`).join("\n")}`);
      process.exit(1);
    }
  }
}
