/**
 * The language a static page is written in (export-pages.ts, export-hubs.ts). English pages stay at
 * the site root, where their URLs are already linked and indexed; every other language has the same
 * pages under a prefix: /pt-pt/c/meteorites/, /ar/l/<id>/. Slugs stay English in every language, so
 * one location or category has the same path everywhere and the pages can point at each other.
 */
import { dirOf, LANGS, t as translate, type Lang } from "../src/i18n.ts";
import { localize, type L10n } from "../src/l10n.ts";
import type { Key } from "../src/i18n/en.ts";

/** The path prefix of each language: lowercase tags, as URLs conventionally are. */
export const PREFIX: Record<Lang, string> = {
  en: "",
  ru: "ru/",
  fr: "fr/",
  de: "de/",
  es: "es/",
  pt: "pt-pt/",
  "pt-BR": "pt-br/",
  pl: "pl/",
  ar: "ar/",
};

/** hreflang values: European Portuguese is pt-PT there, where the app's own tag is plain pt. */
const HREFLANG: Record<Lang, string> = {
  en: "en",
  ru: "ru",
  fr: "fr",
  de: "de",
  es: "es",
  pt: "pt-PT",
  "pt-BR": "pt-BR",
  pl: "pl",
  ar: "ar",
};

export type PageLang = {
  lang: Lang;
  /** "pt-pt/", or "" for English. */
  prefix: string;
  dir: "ltr" | "rtl";
  t: (key: Key, vars?: Record<string, string | number>) => string;
  /** The map data translation; empty for English. */
  l10n: L10n;
};

export const pageLang = (lang: Lang, l10n: L10n = {}): PageLang => ({
  lang,
  prefix: PREFIX[lang],
  dir: dirOf(lang),
  t: (key, vars) => translate(key, vars, lang),
  l10n,
});

export const ENGLISH = pageLang("en");

/** A category name in the middle of a sentence. English pages have always lowercased it whole; German
 * nouns keep their capital; elsewhere only the first letter drops, so "WAiNK" in a name survives. */
export function inSentence(p: PageLang, name: string) {
  if (p.lang === "en") return name.toLowerCase();
  if (p.lang === "de" || /^.[A-Z]/.test(name)) return name;
  return name.charAt(0).toLowerCase() + name.slice(1);
}

/** A category's name, group name, type or fact label in the page's language. */
export const kindName = (p: PageLang, key: string, english: string) => p.l10n.kinds?.[key] || english;
export const groupName = (p: PageLang, english: string) => p.l10n.groups?.[english] || english;
export const typeName = (p: PageLang, english: string) => p.l10n.types?.[english] || english;
export const factName = (p: PageLang, english: string) => p.l10n.facts?.[english] || english;

/** A location's name and description prose in the page's language (translated only when current). */
export function localized(p: PageLang, it: { id: string; name: string; description?: string }) {
  const { label, l10n } = localize(it, p.l10n);
  return { name: label, description: l10n?.description };
}

/** The map URL for a page `up` levels deep: the map opens in the page's language. */
export const mapLink = (p: PageLang, up: string, query: string) =>
  `${up}?${p.lang === "en" ? "" : `lang=${encodeURIComponent(p.lang)}&`}${query}`;

/** <link rel="alternate"> to the same page in every language, English as the default. */
export function alternates(siteUrl: string, path: string) {
  return [
    ...(Object.keys(PREFIX) as Lang[]).map(
      (l) => `<link rel="alternate" hreflang="${HREFLANG[l]}" href="${siteUrl}/${PREFIX[l]}${path}">`,
    ),
    `<link rel="alternate" hreflang="x-default" href="${siteUrl}/${path}">`,
  ].join("\n");
}

/** A row of links to this page in the other languages, each named in its own language. */
export function languageLinks(p: PageLang, path: string) {
  const up = "../".repeat((p.prefix + path).split("/").filter(Boolean).length);
  return `<nav class="langs">${(Object.keys(PREFIX) as Lang[])
    .map((l) =>
      l === p.lang
        ? `<span lang="${l}">${LANGS[l]}</span>`
        : `<a href="${up}${PREFIX[l]}${path}" hreflang="${HREFLANG[l]}" lang="${l}">${LANGS[l]}</a>`,
    )
    .join(" · ")}</nav>`;
}

/**
 * The stylesheet every location and list page shares (dist/pages.css). In its own file, it is
 * downloaded once and cached, instead of repeated in each of the 80,000-odd pages.
 */
export const PAGES_CSS = `:root{--gulf:#0F1D30;--deep:#091321;--bone:#F5EFE6;--sand:#F2D7A6;--haze:#8C9BB5;--teal:#3FE0D0;--line:rgba(245,239,230,.12)}
*{box-sizing:border-box}body{margin:0;background:var(--deep);color:var(--bone);font:400 16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:720px;margin:0 auto;padding:28px 18px 48px}a{color:var(--teal)}
.crumb{font-size:14px;color:var(--haze)}.crumb a{color:var(--haze)}
h1{font-size:30px;line-height:1.2;margin:10px 0 4px}.hub h1{margin-bottom:8px}.kind{color:var(--sand);margin:0 0 18px}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-inline-end:8px}
.orig{color:var(--haze);margin:0 0 6px}
img{display:block;width:100%;height:auto;border-radius:12px;border:1px solid var(--line);margin:0 0 18px;background:var(--gulf)}
.cta{display:inline-block;margin:6px 0 24px;padding:12px 20px;border-radius:999px;background:var(--bone);color:var(--gulf);font-weight:600;text-decoration:none}.hub .cta{margin-bottom:8px}
dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0 0 24px}dt{color:var(--haze)}dd{margin:0}
h2{font-size:18px;margin:28px 0 8px;color:var(--sand)}ul{padding-inline-start:20px}li{margin:2px 0}.muted{color:var(--haze);font-size:14px}
footer{margin-top:36px;font-size:13px;color:var(--haze)}.langs{margin-top:10px;line-height:1.9}
`;
