import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  buildNotFound,
  buildPage,
  buildRedirect,
  buildSitemap,
  buildSitemapIndex,
  hasPage,
  metaDescription,
  what,
  type Entry,
} from "./export-pages.ts";
import { pageLang } from "./page-lang.ts";
import { sourceHash, type L10n } from "../src/l10n.ts";

const card: Entry = {
  id: "hidden-package-001",
  kind: "card",
  x: 448.5,
  y: 690.4,
  name: "Los Santos Panic card: Marquise Bernard",
  type: "Los Santos Panic card",
  description: "On a barrel at Kenton's <shop>",
  screenshot: "screenshots/hidden-package-001.webp",
};
const kind = { key: "card", name: "Collectible cards", colour: "#ffd166" };
const site = "https://example.github.io/gta6";

describe("hasPage", () => {
  it("gives pages to locations with a description, screenshot or real-world address only", () => {
    expect(hasPage(card)).toBe(true);
    expect(hasPage({ ...card, description: "", screenshot: null })).toBe(false);
    expect(hasPage({ id: "L1", kind: "hotel", x: 1, y: 1, name: "Vice Regal", real_life: "The Ritz-Carlton" })).toBe(
      true,
    );
  });
});

describe("metaDescription", () => {
  it("names only the state for a place outside every district", () => {
    expect(metaDescription({ ...card, type: undefined, description: "" }, "Meteorite", "Leonida")).toBe(
      "Meteorite in Leonida.",
    );
  });

  it("leads with what and where", () => {
    expect(metaDescription({ ...card, description: "" }, "Los Santos Panic card", "Key Lento")).toBe(
      "Los Santos Panic card in Key Lento, Leonida.",
    );
  });

  it("stays under the length search engines show, cutting at a word", () => {
    const long = metaDescription({ ...card, description: "word ".repeat(80) }, "Card", "Key Lento");
    expect(long.length).toBeLessThanOrEqual(158);
    expect(long.endsWith("word...")).toBe(true);
  });
});

describe("buildPage", () => {
  const html = buildPage(card, kind, "Key Lento", [{ ...card, id: "fence-014", name: "Kenton" }], site);

  it("has a canonical URL, title and preview image for search and sharing", () => {
    expect(html).toContain(`<link rel="canonical" href="${site}/l/hidden-package-001/">`);
    expect(html).toContain("<title>Los Santos Panic card: Marquise Bernard, Key Lento | GTA 6 Map</title>");
    expect(html).toContain(`content="${site}/screenshots/hidden-package-001.webp"`);
  });

  it("sizes the screenshot so the text below it doesn't jump when it loads", () => {
    const sized = buildPage(card, kind, "Key Lento", [], site, undefined, { width: 960, height: 1280 });
    expect(sized).toMatch(/<img src="..\/..\/screenshots\/hidden-package-001.webp" width="960" height="1280" /);
  });

  it("links to the map and to nearby pages with relative URLs, so previews work too", () => {
    expect(html).toContain('href="../../?id=hidden-package-001"');
    expect(html).toContain('<a href="../fence-014/"><bdi>Kenton</bdi></a>');
  });

  it("escapes text from the data", () => {
    expect(html).toContain("Kenton&#39;s &lt;shop&gt;");
    expect(html).not.toContain("<shop>");
  });
});

describe("buildSitemap", () => {
  it("lists the home page and every location page", () => {
    const xml = buildSitemap(["a-1", "b-2"], site);
    expect(xml).toContain(`<loc>${site}/</loc>`);
    expect(xml).toContain(`<loc>${site}/l/b-2/</loc>`);
  });

  it("lists other pages too, like the category and district lists", () => {
    expect(buildSitemap([], site, ["c/meteorites/"])).toContain(`<loc>${site}/c/meteorites/</loc>`);
  });
});

describe("labels", () => {
  it("names places in the singular, from their service when they have one", () => {
    const hotel = buildPage(
      { id: "L1", kind: "hotel", x: 1, y: 1, name: "Vice Regal", real_life: "Ritz" },
      { key: "hotel", name: "Hotels", colour: "#fff" },
      "Vice Beach",
      [],
      site,
    );
    expect(hotel).toContain("<title>Vice Regal (Hotel), Vice Beach | GTA 6 Map</title>");
    expect(hotel).toContain(
      '<dd><bdi><a href="https://www.google.com/maps/search/?api=1&amp;query=Ritz" rel="noopener">Ritz</a></bdi></dd>',
    );
    expect(what({ id: "L2", kind: "transport", x: 1, y: 1, name: "Pier", service: "Marina" }, "Transport")).toBe(
      "Marina",
    );
  });

  it("shows what each nearby location is, so two called Bridge can be told apart", () => {
    const html = buildPage(
      card,
      kind,
      "Key Lento",
      [{ id: "under-the-bridge-001", kind: "bridge", x: 1, y: 1, name: "Bridge", type: "Under the bridge" }],
      site,
    );
    expect(html).toContain(
      '<a href="../under-the-bridge-001/"><bdi>Bridge</bdi></a> <span class="muted">Under the bridge</span>',
    );
  });
});

describe("buildRedirect", () => {
  it("sends a merged place's old URL on to its location, and keeps it out of search results", () => {
    const html = buildRedirect("clothing-001", site);
    expect(html).toContain('<meta http-equiv="refresh" content="0; url=../clothing-001/">');
    expect(html).toContain(`<link rel="canonical" href="${site}/l/clothing-001/">`);
    expect(html).toContain('content="noindex"');
  });
});

describe("buildNotFound", () => {
  const html = buildNotFound(site);
  it("links to the map absolutely, since it is served at any depth", () => {
    expect(html).toContain(`href="${site}/"`);
    expect(html).toContain('content="noindex"');
  });

  it("sends a missing /l/<id>/ page to the map at that id, in the page's language", () => {
    const go = (path: string) => {
      let to = "";
      runInNewContext(/<script>([\s\S]*?)<\/script>/.exec(html)![1], {
        location: { pathname: path, replace: (u: string) => (to = u) },
      });
      return to;
    };
    expect(go("/gta6/l/meteorite-001/")).toBe(`${site}/?id=meteorite-001`);
    expect(go("/gta6/pt-br/l/meteorite-001/")).toBe(`${site}/?lang=pt-BR&id=meteorite-001`);
    expect(go("/gta6/ar/l/meteorite-001")).toBe(`${site}/?lang=ar&id=meteorite-001`);
    expect(go("/gta6/c/nothing/")).toBe("");
  });
});

it("numbers the title when other pages share the name and district", () => {
  const html = buildPage(card, kind, "Key Lento", [], site, undefined, undefined, undefined, 12);
  expect(html).toContain("<title>Los Santos Panic card: Marquise Bernard #12, Key Lento | GTA 6 Map</title>");
});

describe("pages in other languages", () => {
  const l10n: L10n = {
    kinds: { card: "Cartões colecionáveis" },
    types: { "Los Santos Panic card": "Cartão Los Santos Panic" },
    names: { "Los Santos Panic card: Marquise Bernard": "Cartão Los Santos Panic: Marquise Bernard" },
    items: { "hidden-package-001": { d: "Num barril na <loja> do Kenton", h: sourceHash(card.description!) } },
  };
  const pt = pageLang("pt", l10n);
  const html = buildPage(card, kind, "Key Lento", [], site, undefined, undefined, pt);

  it("lives under the language's prefix, with links one level further up", () => {
    expect(html).toContain('<html lang="pt" dir="ltr">');
    expect(html).toContain(`<link rel="canonical" href="${site}/pt-pt/l/hidden-package-001/">`);
    expect(html).toContain('href="../../../?lang=pt&id=hidden-package-001"');
    expect(html).toContain('<img src="../../../screenshots/hidden-package-001.webp"');
    // The map has no prefix: its breadcrumb opens it in the language instead.
    expect(html).toContain('<p class="crumb"><a href="../../../?lang=pt">Open GTA 6 Map</a>');
  });

  it("shows the translated name with the original under it, and the translated description", () => {
    expect(html).toContain("<h1><bdi>Cartão Los Santos Panic: Marquise Bernard</bdi></h1>");
    expect(html).toContain('<p class="orig" lang="en" dir="ltr">Los Santos Panic card: Marquise Bernard</p>');
    expect(html).toContain("Num barril na &lt;loja&gt; do Kenton");
    expect(html).toContain("<dt>Categoria</dt><dd><bdi>Cartões colecionáveis</bdi></dd>");
  });

  it("points search engines and readers at every language", () => {
    expect(html).toContain(`<link rel="alternate" hreflang="pt-PT" href="${site}/pt-pt/l/hidden-package-001/">`);
    expect(html).toContain(`<link rel="alternate" hreflang="x-default" href="${site}/l/hidden-package-001/">`);
    expect(html).toContain('<a href="../../../ar/l/hidden-package-001/" hreflang="ar" lang="ar">العربية</a>');
  });

  it("reads right to left in Arabic", () => {
    expect(buildPage(card, kind, "Key Lento", [], site, undefined, undefined, pageLang("ar"))).toContain(
      '<html lang="ar" dir="rtl">',
    );
  });

  it("gets one sitemap per language, under an index", () => {
    expect(buildSitemap(["a-1"], site, ["c/x/"], "pl/")).toContain(`<loc>${site}/pl/l/a-1/</loc>`);
    expect(buildSitemap(["a-1"], site, [], "pl/")).not.toContain(`<loc>${site}/</loc>`);
    expect(buildSitemapIndex(["sitemap-en.xml", "sitemap-pl.xml"], site)).toContain(
      `<sitemap><loc>${site}/sitemap-pl.xml</loc></sitemap>`,
    );
  });
});
