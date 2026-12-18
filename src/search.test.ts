import { describe, expect, it } from "vitest";
import { buildIndex, distance, normalize, search, type Searchable } from "./search";

const items: Searchable[] = [
  {
    id: "L1",
    kind: "hotel",
    name: "Vice Regal",
    area: "Washington Beach, Vice Beach",
    district: "Vice Beach",
    real_life: "The Ritz-Carlton Bal Harbour",
  },
  {
    id: "hidden-package-001",
    kind: "card",
    name: "Los Santos Panic card: Marquise Bernard",
    type: "Los Santos Panic card",
    district: "Key Lento",
  },
  { id: "fleeca-002", kind: "bank", name: "Fleeca - Key Lento", type: "Bank", district: "Key Lento" },
  { id: "bank-009", kind: "bank", name: "Keystone Savings", type: "Bank", district: "Vice City" },
  { id: "treasure-005", kind: "treasure", name: "Nuestra Señora Lujuriosa Treasure", district: "Key Lento" },
];
const categories = [
  { kind: "card", name: "Collectible cards" },
  { kind: "bank", name: "Banks and vaults" },
  { kind: "treasure", name: "Treasures" },
];
const names: Record<string, string> = {
  hotel: "Hotels",
  card: "Collectible cards",
  bank: "Banks and vaults",
  treasure: "Treasures",
};
const index = buildIndex(items, (k) => names[k]);
const find = (q: string) => search(index, q, ["Vice City", "Vice Beach", "Key Lento"], categories);

describe("search", () => {
  it("finds a place by the real-world place it is based on", () => {
    expect(find("ritz").items.map((i) => i.id)).toEqual(["L1"]);
  });

  it("offers the district itself, with how many locations are in it", () => {
    expect(find("key lento").districts).toEqual([{ name: "Key Lento", count: 3 }]);
  });

  it("matches every word anywhere, so 'card key lento' finds cards in Key Lento", () => {
    expect(find("card key lento").items.map((i) => i.id)).toEqual(["hidden-package-001"]);
  });

  it("offers a category to show on its own", () => {
    expect(find("bank").categories).toEqual([{ kind: "bank", name: "Banks and vaults", count: 2 }]);
  });

  it("ranks names that start with the query first", () => {
    expect(find("key").items[0].id).toBe("bank-009");
  });

  it("ignores accents and punctuation", () => {
    expect(find("senora").items.map((i) => i.id)).toEqual(["treasure-005"]);
    expect(normalize("Pay 'n' Spray")).toBe("pay n spray");
  });

  it("returns nothing for one character, and counts what it left out", () => {
    expect(find("k").items).toEqual([]);
    expect(search(index, "e", [], []).items).toEqual([]);
    expect(search(index, "key lento", [], [], 1)).toMatchObject({ more: 2 });
  });

  it("allows a typo or two when nothing matches as typed, and says so", () => {
    expect(find("ritz").fuzzy).toBe(false);
    expect(find("keystnoe").items.map((i) => i.id)).toEqual(["bank-009"]);
    expect(find("keystnoe").fuzzy).toBe(true);
    expect(find("tresure").categories.map((c) => c.kind)).toEqual(["treasure"]);
    expect(find("key lneto").districts.map((d) => d.name)).toEqual(["Key Lento"]);
  });

  it("does not guess on short words", () => {
    expect(find("kez").items).toEqual([]);
  });
});

describe("distance", () => {
  it("counts edits and stops early past the limit", () => {
    expect(distance("hiden", "hidden", 2)).toBe(1);
    expect(distance("waink", "wank", 2)).toBe(1);
    expect(distance("lneto", "lento", 2)).toBe(1);
    expect(distance("abcdef", "uvwxyz", 1)).toBe(2);
  });
});

describe("search in a translated map", () => {
  const ru: Searchable[] = [
    {
      id: "loot-001",
      kind: "loot",
      name: "Yellow Loot Box (rooftop)",
      label: "Жёлтый ящик (на крыше)",
      description: "On the roof of the motel.",
      l10n: { description: "На крыше мотеля." },
      district: "Vice Beach",
    },
    { id: "veh-001", kind: "vehicle", name: "Southwind", description: "Parked behind the bar." },
    { id: "safe-001", kind: "safe", name: "Safe (Lake Tallaloko cabin)", label: "Сейф (хижина на Lake Tallaloko)" },
  ];
  const cats = [
    { kind: "loot", name: "Жёлтые ящики", alt: "Yellow loot boxes" },
    { kind: "safe", name: "Сейфы", alt: "Safes" },
  ];
  const catNames: Record<string, string> = {
    loot: "Жёлтые ящики Yellow loot boxes",
    vehicle: "Машины Vehicles",
    safe: "Сейфы Safes",
  };
  const idx = buildIndex(ru, (k) => catNames[k]);
  const q = (s: string) => search(idx, s, ["Vice Beach"], cats);

  it("keeps Cyrillic and folds ё and й", () => {
    expect(normalize("Жёлтый, ящик!")).toBe("желтыи ящик");
    expect(normalize("Straße")).toBe("strasse");
  });
  it("folds Polish ł and the Arabic spellings people type interchangeably", () => {
    expect(normalize("Łódź, Żółć")).toBe("lodz zolc");
    expect(normalize("أَسْلِحَة إطلاق")).toBe("اسلحه اطلاق");
    expect(normalize("مستشفى مسؤول ٣٥")).toBe("مستشفي مسوول 35");
    expect(normalize("صراف آلي (Bank of Liberty)")).toBe("صراف الي bank of liberty");
  });
  it("finds by the translated name, the original name and the translated description", () => {
    expect(q("желтый ящик").items.map((i) => i.id)).toEqual(["loot-001"]);
    expect(q("yellow loot").items.map((i) => i.id)).toEqual(["loot-001"]);
    expect(q("мотеля").items.map((i) => i.id)).toEqual(["loot-001"]);
    expect(q("southwind").items.map((i) => i.id)).toEqual(["veh-001"]);
  });
  it("finds categories by either language", () => {
    expect(q("сейф").categories.map((c) => c.kind)).toEqual(["safe"]);
    expect(q("safes").categories.map((c) => c.kind)).toEqual(["safe"]);
  });
  it("forgives a typo in Russian", () => {
    const r = q("сейфф");
    expect(r.fuzzy).toBe(true);
    expect(r.items.map((i) => i.id)).toEqual(["safe-001"]);
  });
});
