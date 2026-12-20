/**
 * Writes a static page per location for search engines: dist/l/<id>/index.html, and the same in every
 * other language under its prefix (dist/pt-pt/l/<id>/, page-lang.ts), plus the sitemaps and robots.txt. Plain HTML and CSS, no JavaScript, each with "Open on the map" linking to /?id=<id>.
 * Also the site's 404.html (the one page with a line of script, to forward a missing /l/<id>/).
 *
 * Only locations worth a page get one: those with a description or screenshot, and places matched to
 * a real-world address. The rest would be a name and a category, which search engines rank poorly.
 * Runs as part of `pnpm build`, after the site itself is built.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { districtAt, realWorldMapUrl, toGame, type Outline } from "../src/geo.ts";
import { mergePlaces } from "../src/merge.ts";
import { splitChallenge, splitFacts } from "../src/facts.ts";
import { breadcrumbLd, buildHubs, slug } from "./export-hubs.ts";
import { buildGuideIndex, buildGuidePage } from "./export-guides.ts";
import type { Guide } from "../src/guide.ts";
import { SITE_URL } from "./site.ts";
import { LANGS, type Lang } from "../src/i18n.ts";
import type { L10n } from "../src/l10n.ts";
import type { Key } from "../src/i18n/en.ts";
import {
  alternates,
  ENGLISH,
  factName,
  kindName as kindIn,
  languageLinks,
  localized,
  mapLink,
  pageLang,
  PAGES_CSS,
  PREFIX,
  typeName,
  type PageLang,
} from "./page-lang.ts";

export type Entry = {
  service?: string;
  id: string;
  kind: string;
  x: number;
  y: number;
  name: string;
  type?: string;
  description?: string;
  screenshot?: string | null;
  area?: string;
  real_life?: string;
};
type Kind = { key: string; name: string; colour: string; group?: string };

const NEARBY = 5;
const DESCRIPTION_MAX = 155;

/** One-of names for the Places categories, which are named in the plural. */
const PLACE_KIND: Record<string, Key> = {
  safehouse: "placeSafehouse",
  shop: "placeShop",
  food: "placeFood",
  hotel: "placeHotel",
  transport: "placeTransport",
  civic: "placeCivic",
  leisure: "placeLeisure",
  nature: "placeNature",
  building: "placeBuilding",
};

/** What a location is, singular: its type, a place's service, or its category. */
export const what = (it: Entry & { service?: string }, kindName: string, loc = ENGLISH) =>
  (it.type && typeName(loc, it.type)) || it.service || (PLACE_KIND[it.kind] && loc.t(PLACE_KIND[it.kind])) || kindName;

/** The name, plus what it is unless the name already says (cards are named "<set> card: <player>"). */
const label = (name: string, w: string) => (name.toLowerCase().includes(w.toLowerCase()) ? name : `${name} (${w})`);

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Locations with something to say, and places matched to a real-world address. */
export const hasPage = (it: Entry) => !!(it.description || it.screenshot || it.real_life);

/** The search snippet: what and where, then the description, cut at a word near 155 characters. */
export function metaDescription(it: Entry, category: string, district: string, loc = ENGLISH) {
  const what = (it.type && typeName(loc, it.type)) || category;
  // Outside every district the "district" is the state itself: "in Leonida", not "in Leonida, Leonida".
  const lead = district === "Leonida" ? loc.t("pageLeadState", { what }) : loc.t("pageLead", { what, district });
  const rest =
    localized(loc, it).description ??
    it.description ??
    (it.real_life ? loc.t("pageBasedOn", { place: it.real_life }) : "");
  const full = rest ? `${lead} ${rest}` : lead;
  if (full.length <= DESCRIPTION_MAX) return full;
  return `${full.slice(0, full.lastIndexOf(" ", DESCRIPTION_MAX - 1))}...`;
}

export function buildPage(
  it: Entry,
  kind: Kind,
  district: string,
  nearby: Entry[],
  siteUrl: string,
  kindName: (key: string) => string = () => kind.name,
  /** The screenshot's pixel size, so the page reserves its space before it loads (no layout shift). */
  shot?: { width: number; height: number },
  loc: PageLang = ENGLISH,
  /** Set when other pages share this name and district, so the title still tells them apart. */
  nth?: number,
) {
  const { t } = loc;
  const path = `l/${it.id}/`;
  const url = `${siteUrl}/${loc.prefix}${path}`;
  const up = "../".repeat((loc.prefix + path).split("/").filter(Boolean).length);
  const home = `${up}${loc.prefix}`;
  const kName = kindIn(loc, kind.key, kind.name);
  const category = what(it, kName, loc);
  const { name, description } = localized(loc, it);
  const heading = `${label(name, category)}${nth ? ` #${nth}` : ""}, ${district}`;
  const title = `${heading} | GTA 6 Map`;
  const image = it.screenshot ? `${siteUrl}/${it.screenshot}` : `${siteUrl}/og.jpg`;
  const { gx, gy } = toGame(it.x, it.y);
  const { text: english, facts: details } = splitFacts(it.description ?? "");
  const CHALLENGE = factName(loc, "Challenge");
  const { text, challenge } = splitChallenge(description ?? english, CHALLENGE);
  const REAL = t("pageRealLife");
  const facts = [
    ...(challenge ? [[CHALLENGE, challenge]] : []),
    ...details.map(([k, v]) => [factName(loc, k), v]),
    [t("pageCategory"), kName],
    [t("pageDistrict"), district],
    ...(it.area ? [[t("pageArea"), it.area]] : []),
    ...(it.real_life ? [[REAL, it.real_life]] : []),
    [t("pageCoords"), `X ${gx.toLocaleString("en")}, Y ${gy.toLocaleString("en")}`],
  ];
  return `<!doctype html>
<html lang="${loc.lang}" dir="${loc.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(metaDescription(it, category, district, loc))}">
<link rel="canonical" href="${url}">
${alternates(siteUrl, path)}
<meta property="og:type" content="article">
<meta property="og:site_name" content="Open GTA 6 Map">
<meta property="og:title" content="${esc(heading)}">
<meta property="og:description" content="${esc(metaDescription(it, category, district, loc))}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0F1D30">
${breadcrumbLd([
  ["Open GTA 6 Map", `${siteUrl}/${loc.prefix}`],
  [kName, `${siteUrl}/${loc.prefix}c/${slug(kind.name)}/`],
  [name, url],
])}
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='44' fill='%23FF5FA2'/><circle cx='50' cy='50' r='18' fill='%23fff'/></svg>">
<link rel="stylesheet" href="${up}pages.css">
<script async src="${up}ga.js"></script>
</head>
<body class="loc">
<main>
<p class="crumb"><a href="${up}${loc.prefix ? `?lang=${loc.lang}` : ""}">Open GTA 6 Map</a> / ${district === "Leonida" ? esc(district) : `<a href="${home}d/${slug(district)}/">${esc(district)}</a>`} / <a href="${home}c/${slug(kind.name)}/">${esc(kName)}</a></p>
<h1><bdi>${esc(name)}</bdi></h1>
${name !== it.name ? `<p class="orig" lang="en" dir="ltr">${esc(it.name)}</p>` : ""}
<p class="kind"><span class="dot" style="background:${kind.colour}" aria-hidden="true"></span>${esc(t("pageWhatWhere", { what: category, district }))}</p>
${it.screenshot ? `<img src="${up}${esc(it.screenshot)}"${shot ? ` width="${shot.width}" height="${shot.height}"` : ""} alt="${esc(t("pageShotAlt", { name }))}" loading="lazy">` : ""}
${text ? `<p dir="auto">${esc(text)}</p>` : ""}
<a class="cta" href="${mapLink(loc, up, `id=${encodeURIComponent(it.id)}`)}">${esc(t("pageOpenOnMap"))}</a>
<dl>
${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd><bdi>${k === REAL ? `<a href="${esc(realWorldMapUrl(v))}" rel="noopener">${esc(v)}</a>` : esc(v)}</bdi></dd>`).join("\n")}
</dl>
${
  nearby.length
    ? `<h2>${esc(t("pageNearby"))}</h2>\n<ul>\n${nearby.map((n) => `<li><a href="../${n.id}/"><bdi>${esc(localized(loc, n).name)}</bdi></a> <span class="muted">${esc(what(n, kindIn(loc, n.kind, kindName(n.kind)), loc))}</span></li>`).join("\n")}\n</ul>`
    : ""
}
<footer>${esc(t("pageFooter"))}
${languageLinks(loc, path)}</footer>
</main>
</body>
</html>
`;
}

/**
 * GitHub Pages serves this for any missing path, at any depth, so every link is absolute. A missing
 * /l/<id>/ page opens the map at that id instead: the map knows merged ids, and an unknown one just
 * shows the map.
 */
export function buildNotFound(siteUrl: string) {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found | GTA 6 Map</title>
<style>
body{margin:0;background:#091321;color:#F5EFE6;font:400 16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:560px;margin:0 auto;padding:64px 18px}h1{font-size:28px;margin:0 0 8px}p{color:#8C9BB5}
a.cta{display:inline-block;margin-top:12px;padding:12px 20px;border-radius:999px;background:#F5EFE6;color:#0F1D30;font-weight:600;text-decoration:none}
</style>
<script>
const m = location.pathname.match(new RegExp("/(?:([a-z]{2}(?:-[a-z]{2})?)/)?l/([A-Za-z0-9-]+)/?$"));
const langs = ${JSON.stringify(
    Object.fromEntries(
      Object.entries(PREFIX)
        .filter(([, p]) => p)
        .map(([l, p]) => [p.slice(0, -1), l]),
    ),
  )};
if (m) location.replace(${JSON.stringify(siteUrl + "/?")} + (langs[m[1]] ? "lang=" + langs[m[1]] + "&" : "") + "id=" + m[2]);
</script>
<main>
<h1>That page isn't on the map</h1>
<p>The link may be mistyped, or the location may have moved. Search the map for it instead.</p>
<a class="cta" href="${siteUrl}/">Open the map</a>
</main>
`;
}

/** A page that sends visitors and search engines on to another location's page. */
export function buildRedirect(to: string, siteUrl: string, prefix = "") {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Moved</title>
<link rel="canonical" href="${siteUrl}/${prefix}l/${to}/">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=../${to}/">
<p><a href="../${to}/">This location has moved.</a></p>
`;
}

/**
 * One language's pages: location pages (by id) and any other pages (paths like "c/meteorite/"), under
 * its prefix. The English one also lists the home page. One per language keeps each under the
 * 50,000 URLs a sitemap may hold.
 */
export function buildSitemap(ids: string[], siteUrl: string, paths: string[] = [], prefix = "") {
  const urls = [
    ...(prefix ? [] : [`${siteUrl}/`]),
    ...paths.map((p) => `${siteUrl}/${prefix}${p}`),
    ...ids.map((id) => `${siteUrl}/${prefix}l/${id}/`),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}
</urlset>
`;
}

/** sitemap.xml, pointing at each language's sitemap. */
export function buildSitemapIndex(files: string[], siteUrl: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${files.map((f) => `  <sitemap><loc>${siteUrl}/${f}</loc></sitemap>`).join("\n")}
</sitemapindex>
`;
}

if (import.meta.main) {
  const read = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
  const siteUrl = SITE_URL;
  const kinds = new Map(read<{ kinds: Kind[] }>("public/data/categories.json").kinds.map((k) => [k.key, k]));
  const districts = read<Outline[]>("public/data/districts.json");
  const { items: all, merged } = mergePlaces(
    read<Entry[]>("public/data/locations.json"),
    read<Entry[]>("public/data/places.json"),
  );
  const pages = all.filter((it) => hasPage(it) && kinds.has(it.kind) && /^[A-Za-z0-9-]+$/.test(it.id));
  const paged = new Set(pages.map((p) => p.id));
  const districtOf = new Map(all.map((it) => [it.id, districtAt(it.x, it.y, districts) ?? "Leonida"]));

  // Worked out once and reused by every language: nearby pages and screenshot sizes.
  const extras = new Map<string, { nearby: Entry[]; shot?: { width: number; height: number }; nth?: number }>();
  // 206 "Meteorite Fragment" pages out in Leonida would share a title: number them by their id.
  const key = (it: Entry) => `${it.name}|${districtOf.get(it.id)}`;
  const shared = new Map<string, number>();
  for (const it of pages) shared.set(key(it), (shared.get(key(it)) ?? 0) + 1);
  for (const it of pages) {
    const nearby = pages
      .filter((o) => o !== it)
      .map((o) => ({ o, d: (o.x - it.x) ** 2 + (o.y - it.y) ** 2 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, NEARBY)
      .map(({ o }) => o);
    const meta = it.screenshot ? await sharp(`public/${it.screenshot}`).metadata() : undefined;
    extras.set(it.id, {
      nearby,
      shot: meta?.width && meta.height ? { width: meta.width, height: meta.height } : undefined,
      nth: shared.get(key(it))! > 1 ? Number(/\d+$/.exec(it.id)?.[0]) || undefined : undefined,
    });
  }

  // Gallery guides: none, no pages.
  const guides = read<{ slug: string }[]>("public/guides/index.json").map(({ slug }) => ({
    slug,
    guide: read<Guide>(`public/guides/${slug}.json`),
  }));

  const sitemaps: string[] = [];
  let hubCount = 0;
  for (const lang of Object.keys(LANGS) as Lang[]) {
    const l10nFile = `public/data/l10n-${lang}.json`;
    const loc = pageLang(lang, lang === "en" ? {} : read<L10n>(l10nFile));
    const dir = `dist/${loc.prefix}`;
    for (const it of pages) {
      const { nearby, shot, nth } = extras.get(it.id)!;
      mkdirSync(`${dir}l/${it.id}`, { recursive: true });
      writeFileSync(
        `${dir}l/${it.id}/index.html`,
        buildPage(
          it,
          kinds.get(it.kind)!,
          districtOf.get(it.id)!,
          nearby,
          siteUrl,
          (k) => kinds.get(k)?.name ?? k,
          shot,
          loc,
          nth,
        ),
      );
    }
    // A place folded into a location keeps its old URL working, pointing at the location's page.
    for (const [from, to] of merged) {
      if (!paged.has(to) || !/^[A-Za-z0-9-]+$/.test(from)) continue;
      mkdirSync(`${dir}l/${from}`, { recursive: true });
      writeFileSync(`${dir}l/${from}/index.html`, buildRedirect(to, siteUrl, loc.prefix));
    }
    // Category, district and browse pages: they link every location, so none is reachable only by sitemap.
    const hubs = buildHubs(
      all
        .filter((it) => kinds.has(it.kind) && /^[A-Za-z0-9-]+$/.test(it.id))
        .map((it) => {
          const { name, description } = localized(loc, it);
          const prose = description ?? it.description;
          return {
            id: it.id,
            name,
            kind: it.kind,
            district: districtOf.get(it.id)!,
            hasPage: paged.has(it.id),
            // Where it is, when known: many share a name ("Meteorite Fragment"), so the type alone doesn't help.
            detail: prose
              ? prose.split(/[.;。]/)[0].slice(0, 80)
              : it.type && it.type !== it.name
                ? typeName(loc, it.type)
                : "",
          };
        }),
      [...kinds.values()],
      read<{ groups: string[] }>("public/data/categories.json").groups,
      siteUrl,
      loc,
    );
    if (guides.length) {
      const names = new Map(
        all.map((it) => [it.id, { name: localized(loc, it).name, hasPage: paged.has(it.id) }] as const),
      );
      const pick = (g: Guide) =>
        new Map(
          g.steps.flatMap((s) => {
            const n = "id" in s ? names.get(merged.get(s.id) ?? s.id) : undefined;
            return n ? [[(s as { id: string }).id, n] as const] : [];
          }),
        );
      hubs.push(["guides/", buildGuideIndex(guides, siteUrl, loc)]);
      for (const { slug: s, guide } of guides)
        hubs.push([`g/${s}/`, buildGuidePage(s, guide, pick(guide), siteUrl, loc)]);
    }
    for (const [path, html] of hubs) {
      mkdirSync(`${dir}${path}`, { recursive: true });
      writeFileSync(`${dir}${path}index.html`, html);
    }
    hubCount += hubs.length;
    const file = `sitemap-${loc.prefix.slice(0, -1) || "en"}.xml`;
    writeFileSync(
      `dist/${file}`,
      buildSitemap(
        pages.map((p) => p.id),
        siteUrl,
        hubs.map(([path]) => path),
        loc.prefix,
      ),
    );
    sitemaps.push(file);
  }
  writeFileSync("dist/sitemap.xml", buildSitemapIndex(sitemaps, siteUrl));
  writeFileSync("dist/pages.css", PAGES_CSS);
  writeFileSync("dist/404.html", buildNotFound(siteUrl));
  // GitHub Pages serves the site at the domain named in CNAME and redirects the github.io address to it.
  const host = new URL(siteUrl).hostname;
  if (!host.endsWith(".github.io")) writeFileSync("dist/CNAME", `${host}\n`);
  writeFileSync("dist/robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`);
  console.log(
    `location pages: ${pages.length} x ${sitemaps.length} languages, list pages: ${hubCount}, sitemaps, robots.txt, 404.html`,
  );
}
