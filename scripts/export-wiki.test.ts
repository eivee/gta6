import type { Outline } from "../src/geo.ts";
import { describe, expect, it } from "vitest";
import {
  ARTICLES,
  buildCompletionMap,
  buildSection,
  buildWikiMaps,
  LEONIDA_TILES,
  replaceSection,
  SECTION_END,
  SECTION_START,
  WIKI_NAMES,
} from "./export-wiki.ts";

const square: Outline = {
  name: "Vice City",
  rings: [
    [
      [500, 500],
      [520, 500],
      [520, 520],
      [500, 520],
      [500, 500],
    ],
  ],
};
const kinds = [
  { key: "package", colour: "#ffb703", pinnable: true },
  { key: "shop", colour: "#000000", pinnable: false }, // a Places kind: not exported
];
const locations = [
  { id: "hidden-package-001", kind: "package", x: 510, y: 510, name: "Shipwreck", description: "Under [the] pier" },
  { id: "hidden-package-002", kind: "package", x: 300, y: 300, name: "Crate" },
  { id: "clothing-001", kind: "shop", x: 510, y: 510, name: "Stock 305" },
];

describe("buildWikiMaps", () => {
  const maps = buildWikiMaps(kinds, locations, [square]);

  it("makes one page per exported kind, named like the wiki's maps", () => {
    expect(maps.map((m) => m.title)).toEqual(["Map:GTA VI: Hidden Packages"]);
    expect(maps[0].json).toMatchObject(LEONIDA_TILES);
    expect(maps[0].json.categories).toEqual([
      { id: "1", listId: 1, name: "Hidden Package", color: "#ffb703", symbol: "", symbolColor: "" },
    ]);
    expect(maps[0].json.markerProgress).toBe(true);
  });

  it("links the district, falls back to Leonida, and strips wiki markup from text", () => {
    const [inTown, outside] = maps[0].json.markers;
    expect(inTown.popup.description).toBe("Location: [[Vice City]]<br/>Under the pier");
    expect(outside.popup.description).toBe("Location: [[State of Leonida|Leonida]]");
    expect(inTown.popup.link).toEqual({ url: "", label: "" });
    expect(inTown.position).toEqual([-64, 64]); // game coordinates, as Map:LeonidaDay uses
  });

  it("carries no credit or link", () => {
    expect(maps[0].json.description).toBe("");
  });

  it("has wiki names for every kind outside Places", () => {
    expect(Object.keys(WIKI_NAMES)).toHaveLength(41);
  });

  it("splits a kind into layers by type, and leaves out types no layer matches", () => {
    const at = { x: 1, y: 1, name: "x" };
    const fences = buildWikiMaps(
      [{ key: "fence", colour: "#111111", pinnable: false }],
      [
        { id: "f1", kind: "fence", type: "Fence", ...at },
        { id: "p1", kind: "fence", type: "Pay 'n' Spray", ...at },
        { id: "o1", kind: "fence", type: "Something else", ...at },
      ],
      [square],
    )[0].json;
    expect(fences.categories.map((c) => c.name)).toEqual(["Fence", "Pay 'n' Spray"]);
    expect(fences.markers.map((m) => m.categoryId)).toEqual(["1", "2"]);
    expect(fences.showLegend).toBe(true);
  });
});

describe("buildCompletionMap", () => {
  const completionKinds = [
    { key: "gang", colour: "#d62828", pinnable: true },
    { key: "weapon", colour: "#8d99ae", pinnable: true },
  ];
  const items = [
    { id: "gang-operation-001", kind: "gang", x: 510, y: 510, name: "Gang op" },
    { id: "weapon-spawn-001", kind: "weapon", x: 300, y: 300, name: "Pistol" },
    { id: "weapon-spawn-002", kind: "weapon", x: 301, y: 300, name: "Shotgun" },
  ];
  const map = buildCompletionMap(completionKinds, items, [square]);

  it("is one page with a layer per completion item, named as the article names them", () => {
    expect(map.title).toBe("Map:GTA VI: 100% Completion");
    expect(map.json.categories.map((c) => c.name)).toEqual(["Gang Operations", "Weapons"]);
  });

  it("shows the layer control, which single-category maps leave out", () => {
    expect(map.json.showLegend).toBe(true);
    expect(buildWikiMaps(kinds, locations, [square])[0].json.showLegend).toBe(false);
  });

  it("puts each marker in its layer, with ids unique across layers", () => {
    expect(map.json.markers.map((m) => m.categoryId)).toEqual(["1", "2", "2"]);
    expect(new Set(map.json.markers.map((m) => m.id)).size).toBe(3);
  });
});

describe("article blocks", () => {
  const bank = [
    {
      id: "bank-001",
      kind: "bank",
      type: "Bank",
      x: 510,
      y: 510,
      name: "Fleeca",
      description: "Small bank.; Security: High",
    },
    { id: "atm-001", kind: "bank", type: "ATM", x: 300, y: 300, name: "ATM" },
  ];

  it("lists the matching locations with their district, details and a LeonidaDayMap", () => {
    const section = buildSection({ title: "Bank Jobs", kind: "bank", type: /^bank$/i }, bank, [square]);
    expect(section.startsWith(SECTION_START)).toBe(true);
    expect(section.endsWith(SECTION_END)).toBe(true);
    expect(section).toContain(
      "{{LeonidaDayMap\n|width=100%\n|height=600\n|x:-64, y:64, title:Fleeca, description:Vice City\n}}",
    );
    expect(section).not.toMatch(/Open GTA 6 Map|<ref>|https?:/);
    expect(section).toContain("|[[Vice City]]");
    expect(section).toContain("|Small bank.<br/>'''Security:''' High");
    expect(section).toContain("{{LeonidaDayMap|x:-64, y:64|width=300|height=200|zoom=3}}");
    expect(section).not.toContain("ATM");
  });

  it("draws only the map and a count when mapOnly is set", () => {
    const section = buildSection({ title: "Bank Jobs", kind: "bank", type: /^bank$/i, mapOnly: true }, bank, [square]);
    expect(section).toContain("|x:-64, y:64, title:Fleeca, description:Vice City");
    expect(section).not.toContain("==Locations==");
    expect(section.endsWith(SECTION_END)).toBe(true);
  });

  it("leaves out locations whose description doesn't match, such as ordinary vehicle spawns", () => {
    const at = { kind: "vehicle", type: "Standout vehicle", x: 510, y: 510 };
    const article = ARTICLES.find((a) => a.title === "Standout Vehicles")!;
    const section = buildSection(
      article,
      [
        { id: "v1", name: "Grady's Slamvan", description: "Set: Retro; Aging Slamvan.", ...at },
        { id: "v2", name: "Buzzard", description: "On the roof.", ...at },
      ],
      [square],
    );
    expect(section).toContain("title:Grady's Slamvan");
    expect(section).not.toContain("Buzzard");
  });

  it("puts only the Peewees easter eggs on the scavenger hunt page", () => {
    const at = { kind: "easteregg", type: "Easter Egg", x: 510, y: 510 };
    const article = ARTICLES.find((a) => a.title === "Peewees Scavenger Hunt")!;
    const section = buildSection(
      article,
      [
        { id: "e1", name: "Peewees Letters Reward", description: "Go to the Peewees in Belville.", ...at },
        { id: "e2", name: "Martha's Letter", description: "A hidden story.", ...at },
      ],
      [square],
    );
    expect(section).toContain("title:Peewees Letters Reward");
    expect(section).not.toContain("Martha");
  });

  it("replaces only the block, and leaves a page without markers alone", () => {
    const page = `Intro text.\n${SECTION_START}\nold table\n${SECTION_END}\n[[Category:GTA VI]]`;
    expect(replaceSection(page, `${SECTION_START}\nnew\n${SECTION_END}`)).toBe(
      `Intro text.\n${SECTION_START}\nnew\n${SECTION_END}\n[[Category:GTA VI]]`,
    );
    expect(replaceSection("Hand-written page.", "x")).toBeUndefined();
  });

  it("still finds the markers older pages were made with", () => {
    const old =
      "<!-- Open GTA 6 Map: from here to the end marker is updated from https://github.com/fbritoferreira/gta6 (CC BY 4.0). Edit the text outside it. -->\nold\n<!-- Open GTA 6 Map: end -->";
    expect(replaceSection(`Intro.\n${old}\nOutro.`, "new")).toBe("Intro.\nnew\nOutro.");
  });
});
