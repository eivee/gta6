import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findDuplicates, possibleDuplicates, validateData } from "./validate-data";

/** Writes a tiny public/ tree; each override replaces one file's contents. */
function fixture(overrides: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), "gta6-data-"));
  mkdirSync(join(root, "data"));
  mkdirSync(join(root, "icons/pins"), { recursive: true });
  mkdirSync(join(root, "screenshots"));
  writeFileSync(join(root, "screenshots/bank-001.webp"), "");
  writeFileSync(join(root, "icons/pins/bank.webp"), "");
  const files: Record<string, unknown> = {
    "data/categories.json": { kinds: [{ key: "bank" }, { key: "food" }] },
    "data/locations.json": [
      { id: "bank-001", kind: "bank", name: "Bank", x: 1, y: 1, screenshot: "screenshots/bank-001.webp" },
    ],
    "data/places.json": [{ id: "L1", kind: "food", name: "Diner", x: 2, y: 2 }],
    "icons/pins/index.json": ["bank"],
    ...overrides,
  };
  for (const [path, value] of Object.entries(files)) writeFileSync(join(root, path), JSON.stringify(value));
  for (const { key } of (files["data/categories.json"] as { kinds: { key: string }[] }).kinds)
    writeFileSync(join(root, `icons/${key}.svg`), "<svg/>");
  return root;
}

describe("validateData", () => {
  it("passes on the real data", () => {
    expect(validateData("public")).toEqual([]);
  });

  it("passes on a valid fixture", () => {
    expect(validateData(fixture())).toEqual([]);
  });

  it("reports a location filed as other when its id type usually isn't", () => {
    const root = fixture({
      "data/categories.json": { kinds: [{ key: "bank" }, { key: "food" }, { key: "other" }] },
      "data/locations.json": [
        { id: "bank-001", kind: "bank", name: "A", x: 1, y: 1, screenshot: "screenshots/bank-001.webp" },
        { id: "bank-002", kind: "bank", name: "B", x: 5, y: 5 },
        { id: "bank-003", kind: "other", name: "C", x: 9, y: 9 },
      ],
    });
    expect(validateData(root).join()).toContain("bank-003 (usually bank)");
  });

  it("reports a cocaine flamingo filed as a hidden package", () => {
    const root = fixture({
      "data/categories.json": { kinds: [{ key: "bank" }, { key: "food" }, { key: "package" }] },
      "data/locations.json": [
        { id: "bank-001", kind: "bank", name: "Bank", x: 1, y: 1, screenshot: "screenshots/bank-001.webp" },
        { id: "hidden-package-001", kind: "package", name: "Cocaine Flamingo (floating)", x: 5, y: 5 },
      ],
    });
    expect(validateData(root).join()).toContain(`hidden-package-001 ("Cocaine Flamingo (floating)")`);
  });

  it("reports an id from data/removed.json that is back in the data", () => {
    const root = fixture({ "data/removed.json": [{ id: "L1", reason: "duplicate" }] });
    expect(validateData(root).join()).toContain("back in the data:\n  L1");
    expect(validateData(fixture({ "data/removed.json": [{ id: "x-1" }] })).join()).toContain(
      "without an id and a reason",
    );
  });

  it("reports a type left as a category slug", () => {
    const root = fixture({
      "data/locations.json": [
        {
          id: "bank-001",
          kind: "bank",
          name: "Bank",
          type: "card-ed-comics",
          x: 1,
          y: 1,
          screenshot: "screenshots/bank-001.webp",
        },
      ],
    });
    expect(validateData(root).join()).toContain('bank-001 ("card-ed-comics")');
  });

  it("reports a type spelled two ways or filed in two categories", () => {
    const at = { x: 1, y: 1, screenshot: "screenshots/bank-001.webp" };
    const root = fixture({
      "data/locations.json": [
        { id: "bank-001", kind: "bank", name: "ATM", type: "ATM", ...at },
        { id: "bank-002", kind: "food", name: "ATM", type: "ATM", ...at },
        { id: "bank-003", kind: "food", name: "Cafe", type: "Cafe Takeout", ...at },
        { id: "bank-004", kind: "food", name: "Café", type: "Café and takeout", ...at },
        { id: "bank-005", kind: "food", name: "Café", type: "Café takeout", ...at },
      ],
    });
    const out = validateData(root).join();
    expect(out).toContain('bank "ATM" / food "ATM"');
    expect(out).toContain('food "Cafe Takeout" / food "Café takeout"');
    expect(out).not.toContain("Café and takeout");
  });

  it("reports a location described as Ultimate Edition only without the edition flag", () => {
    const at = { x: 1, y: 1, screenshot: "screenshots/bank-001.webp" };
    const root = fixture({
      "data/locations.json": [
        { id: "bank-001", kind: "bank", name: "Vault", description: "Ultimate Edition only.", ...at },
        {
          id: "bank-002",
          kind: "bank",
          name: "Marina",
          description: "The Ultimate Edition boat is docked here.",
          ...at,
        },
        {
          id: "bank-003",
          kind: "bank",
          name: "Shop",
          description: "Part of the Ultimate Edition.",
          edition: "ultimate",
          ...at,
        },
      ],
    });
    const out = validateData(root).join();
    expect(out).toContain('bank-001 ("Vault")');
    expect(out).not.toContain("bank-002");
    expect(out).not.toContain("bank-003");
  });

  it("reports a loot box that says a member found something in it", () => {
    const at = { x: 1, y: 1, screenshot: "screenshots/bank-001.webp" };
    const root = fixture({
      "data/categories.json": { kinds: [{ key: "bank" }, { key: "food" }, { key: "loot" }] },
      "data/locations.json": [
        { id: "bank-001", kind: "loot", name: "Box", description: "A member found the Bambi card here.", ...at },
        { id: "bank-003", kind: "loot", name: "Box 3", description: "Members found cash.", ...at },
        { id: "bank-004", kind: "loot", name: "Box 4", description: "Two members found it.", ...at },
        { id: "bank-002", kind: "bank", name: "Safe", description: "A member found cash.", ...at },
      ],
    });
    const out = validateData(root).join();
    expect(out).toContain("  bank-001");
    expect(out).toContain("  bank-003");
    expect(out).not.toContain("bank-002");
    expect(out).not.toContain("  bank-004");
  });

  it("reports an edition the map doesn't know", () => {
    const root = fixture({
      "data/locations.json": [
        {
          id: "bank-001",
          kind: "bank",
          name: "Bank",
          edition: "deluxe",
          x: 1,
          y: 1,
          screenshot: "screenshots/bank-001.webp",
        },
      ],
    });
    expect(validateData(root).join()).toContain('bank-001 ("deluxe")');
  });

  it("reports a place whose same_as points nowhere", () => {
    const root = fixture({
      "data/places.json": [{ id: "L1", kind: "food", name: "Diner", x: 2, y: 2, same_as: "nope-001" }],
    });
    expect(validateData(root).join()).toContain("L1 (same_as nope-001)");
  });

  it("reports a name with a stray space", () => {
    const root = fixture({ "data/places.json": [{ id: "L1", kind: "food", name: "Turn ", x: 2, y: 2 }] });
    expect(validateData(root).join()).toContain('L1 ("Turn ")');
  });

  it("reports a screenshot file that no location uses", () => {
    const root = fixture();
    writeFileSync(join(root, "screenshots/old-001.jpg"), "");
    expect(validateData(root).join()).toContain("screenshots/old-001.jpg");
  });

  it("reports a missing screenshot", () => {
    const root = fixture({
      "data/locations.json": [{ id: "bank-001", kind: "bank", screenshot: "screenshots/nope.webp" }],
    });
    expect(validateData(root).join()).toContain("screenshots/nope.webp");
  });

  it("reports a screenshot path with a leading slash, which breaks under /<repo>/ on Pages", () => {
    const root = fixture({
      "data/locations.json": [{ id: "bank-001", kind: "bank", screenshot: "/screenshots/bank-001.webp" }],
    });
    expect(validateData(root).join()).toContain("no leading /");
  });

  it("reports a category without a badge icon", () => {
    const root = fixture();
    rmSync(join(root, "icons/food.svg"));
    expect(validateData(root).join("\n")).toMatch(/without an icons\/<kind>\.svg[\s\S]*food/);
  });

  it("reports a kind that isn't in categories.json", () => {
    const root = fixture({ "data/places.json": [{ id: "L1", kind: "spaceport" }] });
    expect(validateData(root).join()).toContain("spaceport");
  });

  it("reports an id used twice across locations and places", () => {
    const root = fixture({ "data/places.json": [{ id: "bank-001", kind: "food" }] });
    expect(validateData(root).join()).toContain("Duplicate ids");
  });

  it("reports an entry missing a field instead of crashing", () => {
    const root = fixture({ "data/places.json": [{ id: "L9", kind: "food", x: 1, y: 1 }] });
    expect(validateData(root).join()).toContain("missing a field");
  });

  it("reports a pin listed without a file", () => {
    const root = fixture({ "icons/pins/index.json": ["bank", "ghost"] });
    expect(validateData(root).join()).toContain("ghost");
  });
});

describe("findDuplicates", () => {
  const at = (id: string, name: string, x: number, kind = "food") => ({ id, kind, name, x, y: 100 });

  it("reports the same kind and name at the same spot", () => {
    expect(
      findDuplicates([at("bar-002", "The Rusty Anchor", 441.9), at("food-002", "The Rusty Anchor", 441.6)]),
    ).toEqual(['bar-002 and food-002 ("The Rusty Anchor")']);
  });

  it("ignores the same name further apart, a different kind, or a generic name", () => {
    expect(findDuplicates([at("a", "Conch King", 100), at("b", "Conch King", 105)])).toEqual([]);
    expect(findDuplicates([at("a", "Fleeca Field", 100, "building"), at("b", "Fleeca Field", 100, "waink")])).toEqual(
      [],
    );
    const atms = [1, 2, 3, 4].map((n) => at(`atm-${n}`, "ATM", 100 + n / 10, "shop"));
    expect(findDuplicates(atms)).toEqual([]);
  });

  it("reports a duplicate in a fixture through validateData", () => {
    const root = fixture({
      "data/places.json": [
        { id: "L1", kind: "food", name: "Hank's Waffles", x: 10, y: 10 },
        { id: "L2", kind: "food", name: "Hank's Waffles", x: 10.2, y: 10 },
      ],
    });
    expect(validateData(root).join()).toContain("L1 and L2");
  });
});

describe("possibleDuplicates", () => {
  const at = (id: string, kind: string, name: string, x: number, y: number) => ({ id, kind, name, x, y });
  it("flags a same-named pair close together, and any two at the very same spot", () => {
    const found = possibleDuplicates([
      at("L1", "shop", "Xero Gas Station", 10, 10),
      at("L2", "shop", "Xero Gas Station", 10.6, 10),
      at("arcade-1", "arcade", "Bang For Your Buck", 5, 5),
      at("arcade-2", "arcade", "Street Trash 3", 5, 5),
      at("L3", "shop", "Binco", 10, 10.5), // near, different name: not flagged
      at("L4", "food", "Xero Gas Station", 10, 10), // other category: not flagged
    ]);
    expect(found).toEqual([
      'L1 and L2, 0.60 apart ("Xero Gas Station" / "Xero Gas Station")',
      'arcade-1 and arcade-2, 0.00 apart ("Bang For Your Buck" / "Street Trash 3")',
    ]);
  });
  it("skips a pair already checked and kept", () => {
    const list = [
      at("a-1", "arcade", "One", 5, 5),
      at("a-2", "arcade", "Two", 5, 5),
      at("a-3", "arcade", "Three", 5, 5),
    ];
    expect(possibleDuplicates(list, [["a-1", "a-2"]])).toEqual([
      'a-1 and a-3, 0.00 apart ("One" / "Three")',
      'a-2 and a-3, 0.00 apart ("Two" / "Three")',
    ]);
  });
});

describe("validateData guides", () => {
  const g = { v: 1, title: "T", author: "A", lang: "en", license: "CC-BY-4.0", steps: [{ id: "bank-001" }] };
  const withGuides = (files: Record<string, unknown>) => {
    const root = fixture();
    mkdirSync(join(root, "guides"));
    for (const [f, v] of Object.entries(files)) writeFileSync(join(root, "guides", f), JSON.stringify(v));
    return root;
  };
  const entry = { slug: "t", title: "T", author: "A", lang: "en", steps: 1 };

  it("passes a valid gallery", () => {
    expect(validateData(withGuides({ "t.json": g, "index.json": [entry] }))).toEqual([]);
  });
  it("flags a guide with an unknown id and a missing index entry", () => {
    const out = validateData(withGuides({ "t.json": { ...g, steps: [{ id: "nope" }] }, "index.json": [] })).join();
    expect(out).toContain("nope");
    expect(out).toContain("index.json");
  });
  it("reports unparseable guide files instead of throwing", () => {
    const root = withGuides({ "index.json": [] });
    writeFileSync(join(root, "guides/bad.json"), "{");
    expect(validateData(root).join()).toContain("bad.json is not valid JSON");
  });
  it("flags a guide without a licence", () => {
    const bare = { ...g, license: undefined };
    expect(validateData(withGuides({ "t.json": bare, "index.json": [entry] })).join()).toContain("t.json");
  });
});
