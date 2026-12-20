/**
 * Static pages for the gallery guides in public/guides/: an index at /guides/ and one page per guide at
 * /g/<slug>/, in every language under its prefix (page-lang.ts). The guide's own text stays in its
 * language (marked with lang=), the page around it is in the page's. Written only when there is a guide.
 */
import type { Guide } from "../src/guide.ts";
import { breadcrumbLd, buildHub } from "./export-hubs.ts";
import { alternates, languageLinks, mapLink, type PageLang } from "./page-lang.ts";
import { LANGS } from "../src/i18n.ts";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const DESCRIPTION_MAX = 155;

/** The guide's language by its own name where the site has one, else its tag. */
const langName = (tag: string) => (Object.hasOwn(LANGS, tag) ? LANGS[tag as keyof typeof LANGS] : tag);

const homeCrumb = (siteUrl: string, loc: PageLang): [string, string] => [
  "Open GTA 6 Map",
  `${siteUrl}/${loc.prefix ? `?lang=${loc.lang}` : ""}`,
];

/** /guides/: every guide, sorted by title. */
export function buildGuideIndex(guides: { slug: string; guide: Guide }[], siteUrl: string, loc: PageLang) {
  const { t } = loc;
  const sorted = [...guides].sort(
    (a, b) => a.guide.title.localeCompare(b.guide.title) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
  );
  return buildHub({
    siteUrl,
    path: "guides/",
    loc,
    title: `${t("hubGuides")} | GTA 6 Map`,
    description: t("hubGuidesIntro"),
    h1: t("hubGuides"),
    intro: t("hubGuidesIntro"),
    links: `<ul>\n${sorted
      .map(
        ({ slug, guide }) =>
          `<li><a href="../g/${esc(slug)}/"><bdi lang="${esc(guide.lang)}" dir="auto">${esc(guide.title)}</bdi></a> <span class="muted">${guide.author ? `<bdi lang="${esc(guide.lang)}" dir="auto">${esc(guide.author)}</bdi> · ` : ""}<bdi lang="${esc(guide.lang)}">${esc(langName(guide.lang))}</bdi> · ${esc(t("pageGuideSteps"))}: ${guide.steps.length}</span></li>`,
      )
      .join("\n")}\n</ul>`,
    crumbs: [homeCrumb(siteUrl, loc), [t("hubGuides"), `${siteUrl}/${loc.prefix}guides/`]],
    groups: [],
  });
}

/** /g/<slug>/: one guide, its steps in order. `items` names the pins; a pin links to its page only when it has one. */
export function buildGuidePage(
  slug: string,
  guide: Guide,
  items: Map<string, { name: string; hasPage: boolean }>,
  siteUrl: string,
  loc: PageLang,
) {
  const { t } = loc;
  const path = `g/${slug}/`;
  const url = `${siteUrl}/${loc.prefix}${path}`;
  const up = "../".repeat((loc.prefix + path).split("/").filter(Boolean).length);
  const own = `lang="${esc(guide.lang)}" dir="auto"`;
  const description = (guide.intro || t("hubGuidesIntro")).slice(0, DESCRIPTION_MAX);
  // No author: the credit is just the licence.
  const byLine = guide.author
    ? esc(t("pageGuideBy", { author: "\u0000" })).replace("\u0000", `<bdi ${own}>${esc(guide.author)}</bdi>`)
    : "CC BY 4.0";
  const step = (s: Guide["steps"][number]) => {
    if (!("id" in s)) return `<li><span ${own}>${esc(s.note)}</span></li>`;
    const it = items.get(s.id);
    const name = esc(it?.name ?? s.id);
    const tip = s.tip ? ` <span class="muted" ${own}>${esc(s.tip)}</span>` : "";
    return `<li>${it?.hasPage ? `<a href="../../l/${encodeURIComponent(s.id)}/"><bdi>${name}</bdi></a>` : `<bdi>${name}</bdi>`}${tip}</li>`;
  };
  return `<!doctype html>
<html lang="${loc.lang}" dir="${loc.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`${guide.title} | GTA 6 Map`)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
${alternates(siteUrl, path)}
<meta property="og:type" content="article">
<meta property="og:site_name" content="Open GTA 6 Map">
<meta property="og:title" content="${esc(guide.title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${siteUrl}/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0F1D30">
${breadcrumbLd([homeCrumb(siteUrl, loc), [t("hubGuides"), `${siteUrl}/${loc.prefix}guides/`], [guide.title, url]])}
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='44' fill='%23FF5FA2'/><circle cx='50' cy='50' r='18' fill='%23fff'/></svg>">
<link rel="stylesheet" href="${up}pages.css">
<script async src="${up}ga.js"></script>
</head>
<body class="hub">
<main>
<p class="crumb"><a href="${up}${loc.prefix ? `?lang=${loc.lang}` : ""}">Open GTA 6 Map</a> / <a href="../../guides/">${esc(t("hubGuides"))}</a></p>
<h1 ${own}>${esc(guide.title)}</h1>
<p class="muted">${byLine}</p>
${guide.intro ? `<p ${own}>${esc(guide.intro)}</p>` : ""}
<a class="cta" href="${esc(mapLink(loc, up, `guide=${encodeURIComponent(slug)}`))}">${esc(t("pageOpenOnMap"))}</a>
<h2>${esc(t("pageGuideSteps"))} <span class="muted">(${guide.steps.length})</span></h2>
<ol>
${guide.steps.map(step).join("\n")}
</ol>
<footer>${esc(t("pageFooter"))}
${languageLinks(loc, path)}</footer>
</main>
</body>
</html>
`;
}
