/**
 * Static list pages for search engines and for browsing without the map: one per category
 * (/c/<category-name>/, like /c/towable-atms/), one per district (/d/<district>/) and an index of both (/browse/). Each lists every
 * location in it, linking to its page in /l/ when it has one and to its pin on the map otherwise, so
 * every location page is reachable by links, not only through the sitemap. Every language has its
 * own copy under its prefix (page-lang.ts): /pl/c/towable-atms/.
 */
import {
  alternates,
  ENGLISH,
  groupName,
  inSentence,
  kindName,
  languageLinks,
  mapLink,
  type PageLang,
} from "./page-lang.ts";

export type HubItem = { id: string; name: string; kind: string; district: string; hasPage: boolean; detail: string };
export type HubKind = { key: string; name: string; group?: string };

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** "Vice City" -> "vice-city", for /d/<slug>/. */
export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Schema.org breadcrumbs, so results can show "Open GTA 6 Map › Meteorites" instead of a bare URL. */
export function breadcrumbLd(crumbs: [name: string, url: string][]) {
  const ld = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })),
  };
  return `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;
}

type Group = { heading: string; items: HubItem[] };

/** "../" back to the site root, where the map is, from a hub path in a language. */
const upOf = (loc: PageLang, path: string) => "../".repeat((loc.prefix + path).split("/").filter(Boolean).length);

/** One list page; links are relative to its path, so PR previews work too. */
export function buildHub(o: {
  siteUrl: string;
  path: string; // "c/meteorite/", without the language prefix
  loc?: PageLang;
  title: string;
  description: string;
  h1: string;
  intro: string;
  crumbs: [name: string, url: string][];
  groups: Group[];
  links?: string; // extra HTML after the intro (the browse index uses it)
}) {
  const loc = o.loc ?? ENGLISH;
  const up = "../".repeat((loc.prefix + o.path).split("/").filter(Boolean).length);
  const href = (it: HubItem) =>
    it.hasPage ? `${up}${loc.prefix}l/${it.id}/` : mapLink(loc, up, `id=${encodeURIComponent(it.id)}`);
  const url = `${o.siteUrl}/${loc.prefix}${o.path}`;
  return `<!doctype html>
<html lang="${loc.lang}" dir="${loc.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
<link rel="canonical" href="${url}">
${alternates(o.siteUrl, o.path)}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Open GTA 6 Map">
<meta property="og:title" content="${esc(o.h1)}">
<meta property="og:description" content="${esc(o.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${o.siteUrl}/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0F1D30">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='44' fill='%23FF5FA2'/><circle cx='50' cy='50' r='18' fill='%23fff'/></svg>">
${breadcrumbLd(o.crumbs)}
<link rel="stylesheet" href="${up}pages.css">
<script async src="${up}ga.js"></script>
</head>
<body class="hub">
<main>
<p class="crumb">${o.crumbs
    .slice(0, -1)
    .map(([name, u]) => `<a href="${up}${u.slice(o.siteUrl.length + 1)}">${esc(name)}</a>`)
    .join(" / ")}</p>
<h1>${esc(o.h1)}</h1>
<p>${esc(o.intro)}</p>
${o.links ?? ""}
${o.groups
  .filter((g) => g.items.length)
  .map(
    (g) =>
      `<h2>${esc(g.heading)} <span class="muted">(${g.items.length})</span></h2>\n<ul>\n${g.items
        .map(
          (it) =>
            `<li><a href="${href(it)}"><bdi>${esc(it.name)}</bdi></a>${it.detail ? ` <span class="muted"><bdi>${esc(it.detail)}</bdi></span>` : ""}</li>`,
        )
        .join("\n")}\n</ul>`,
  )
  .join("\n")}
<footer>${loc.t("hubFooter", { link: `<a href="${mapLink(loc, up, "").replace(/\?$/, "")}">Open GTA 6 Map</a>` })}
${languageLinks(loc, o.path)}</footer>
</main>
</body>
</html>
`;
}

/**
 * Every hub page as [path, html], paths without the language prefix: one per category with items,
 * one per district, and /browse/. Items carry names in the page's language already.
 */
export function buildHubs(items: HubItem[], kinds: HubKind[], groups: string[], siteUrl: string, loc = ENGLISH) {
  const { t } = loc;
  const byName = (a: HubItem, b: HubItem) => a.name.localeCompare(b.name, loc.lang, { numeric: true });
  const at = (path: string) => `${siteUrl}/${loc.prefix}${path}`;
  // The map has no language prefix: it takes ?lang=.
  const home: [string, string] = ["Open GTA 6 Map", `${siteUrl}/${loc.prefix ? `?lang=${loc.lang}` : ""}`];
  const browse: [string, string] = [t("browse"), at("browse/")];
  const districts = [...new Set(items.map((it) => it.district))].filter((d) => d !== "Leonida").sort();
  const pages: [path: string, html: string][] = [];

  const usedKinds = kinds.filter((k) => items.some((it) => it.kind === k.key));
  for (const k of usedKinds) {
    const its = items.filter((it) => it.kind === k.key);
    const path = `c/${slug(k.name)}/`;
    const name = kindName(loc, k.key, k.name);
    const vars = { name, n: its.length };
    const lower = { name: inSentence(loc, name), n: its.length };
    // Outside every district outline reads as "Elsewhere in Leonida", listed last.
    const where = [...new Set(its.map((it) => it.district))].sort((a, b) =>
      a === "Leonida" ? 1 : b === "Leonida" ? -1 : a.localeCompare(b),
    );
    pages.push([
      path,
      buildHub({
        siteUrl,
        path,
        loc,
        title: `${t("hubCatTitle", vars)} | GTA 6 Map`,
        description: t("hubCatDescription", lower),
        h1: t("hubCatH1", vars),
        intro: t("hubCatIntro", lower),
        links: `<a class="cta" href="${mapLink(loc, upOf(loc, path), `kinds=${encodeURIComponent(k.key)}`)}">${esc(t("hubCatShow", vars))}</a>`,
        crumbs: [home, browse, [name, at(path)]],
        groups: where.map((d) => ({
          heading: d === "Leonida" ? t("hubElsewhere") : d,
          items: its.filter((it) => it.district === d).sort(byName),
        })),
      }),
    ]);
  }

  for (const d of districts) {
    const its = items.filter((it) => it.district === d);
    const path = `d/${slug(d)}/`;
    pages.push([
      path,
      buildHub({
        siteUrl,
        path,
        loc,
        title: `${t("hubDistrictTitle", { district: d, n: its.length })} | GTA 6 Map`,
        description: t("hubDistrictDescription", { district: d, n: its.length }),
        h1: t("hubDistrictH1", { district: d }),
        intro: t("hubDistrictIntro", { district: d, n: its.length }),
        links: `<a class="cta" href="${mapLink(loc, upOf(loc, path), `district=${encodeURIComponent(d)}`)}">${esc(t("hubDistrictShow", { district: d }))}</a>`,
        crumbs: [home, browse, [d, at(path)]],
        groups: usedKinds.map((k) => ({
          heading: kindName(loc, k.key, k.name),
          items: its.filter((it) => it.kind === k.key).sort(byName),
        })),
      }),
    ]);
  }

  const count = (key: string) => items.filter((it) => it.kind === key).length;
  const list = (rows: [string, string, number][]) =>
    `<ul>\n${rows.map(([name, href, n]) => `<li><a href="${href}"><bdi>${esc(name)}</bdi></a> <span class="muted">${n}</span></li>`).join("\n")}\n</ul>`;
  pages.push([
    "browse/",
    buildHub({
      siteUrl,
      path: "browse/",
      loc,
      title: `${t("hubBrowseTitle")} | GTA 6 Map`,
      description: t("hubBrowseDescription", { n: items.length }),
      h1: t("hubBrowseH1"),
      intro: t("hubBrowseIntro", { n: items.length }),
      links: [
        ...groups.map((g) => {
          const rows = usedKinds
            .filter((k) => k.group === g)
            .map((k): [string, string, number] => [
              kindName(loc, k.key, k.name),
              `../c/${slug(k.name)}/`,
              count(k.key),
            ]);
          return rows.length ? `<h2>${esc(groupName(loc, g))}</h2>\n${list(rows)}` : "";
        }),
        `<h2>${esc(t("districts"))}</h2>\n${list(districts.map((d) => [d, `../d/${slug(d)}/`, items.filter((it) => it.district === d).length]))}`,
      ].join("\n"),
      crumbs: [home, browse],
      groups: [],
    }),
  ]);
  return pages;
}
