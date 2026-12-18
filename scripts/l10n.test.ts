import { describe, expect, it } from "vitest";
import { apply, check, extract, review, serialize, unanswered, WORK_FILE } from "./l10n";
import type { L10n } from "../src/l10n";

const src = {
  groups: ["Crime"],
  kinds: [{ key: "bank", name: "Banks and vaults" }],
  items: [
    {
      id: "bank-001",
      kind: "bank",
      name: "Fleeca - Key Lento",
      type: "Bank",
      x: 1,
      y: 1,
      description: "A small bank near Jason's safehouse. Teller robbery; Take value: $10,000 - $30,000",
    },
    {
      id: "bank-002",
      kind: "bank",
      name: "Vault (rooftop)",
      type: "Bank",
      x: 2,
      y: 2,
      description: "A small bank near Jason's safehouse. Teller robbery; Take value: $5,000",
    },
  ],
};

describe("extract and apply", () => {
  it("asks for each English text once and spreads the answer to every location that has it", () => {
    const work = extract(src, {});
    expect(work.dicts).toEqual({
      "group:Crime": "Crime",
      "kind:bank": "Banks and vaults",
      "type:Bank": "Bank",
      "fact:Take value": "Take value",
    });
    expect(Object.keys(work.names)).toEqual(["Fleeca - Key Lento", "Vault (rooftop)"]);
    expect(work.descriptions).toEqual([{ d0: "A small bank near Jason's safehouse. Teller robbery" }]);

    const tr = {
      dicts: { "group:Crime": "Преступления", "kind:bank": "Банки", "type:Bank": "Банк", "fact:Take value": "Добыча" },
      names: { "Fleeca - Key Lento": "Fleeca - Key Lento", "Vault (rooftop)": "Хранилище (на крыше)" },
      descriptions: [{ d0: "Небольшой банк у убежища Jason. Ограбление кассы" }],
    };
    const l10n = apply(src, {}, work, tr);
    expect(l10n.kinds).toEqual({ bank: "Банки" });
    expect(l10n.facts).toEqual({ "Take value": "Добыча" });
    expect(l10n.names?.["Vault (rooftop)"]).toBe("Хранилище (на крыше)");
    expect(Object.keys(l10n.items ?? {})).toEqual(["bank-001", "bank-002"]);

    // Nothing left to do, and the file reads back the same.
    const again = extract(src, l10n);
    expect(again).toEqual({ dicts: {}, names: {}, descriptions: [] });
    expect(JSON.parse(serialize(l10n))).toEqual(l10n);
  });

  it("re-extracts a description whose English changed, and check counts it as outdated", () => {
    const l10n: L10n = { items: { "bank-001": { d: "Старый перевод", h: "zzzzzz" } } };
    expect(extract(src, l10n).descriptions[0]).toEqual({ d0: "A small bank near Jason's safehouse. Teller robbery" });
    expect(check(src, l10n, "ru").coverage.stale).toBe(1);
  });

  it("ignores keys a translator invented and empty answers", () => {
    const work = extract(src, {});
    const l10n = apply(src, {}, work, {
      dicts: { "kind:nope": "x", "kind:bank": " " },
      names: { Other: "y" },
      descriptions: [{ d9: "z" }],
    });
    expect(l10n.kinds).toEqual({});
    expect(l10n.names).toEqual({});
    expect(l10n.items).toEqual({});
  });
});

describe("review", () => {
  it("passes a faithful translation", () => {
    expect(review("Behind Jason's car, 2 floors up.", "За машиной Jason, 2 этажа вверх.", "ru")).toEqual({
      errors: [],
      warnings: [],
    });
  });
  it("reads numbers loosely: decimal commas, times and thousands separators", () => {
    expect(review("About $1.5K, costs $10,000, from 23.00", "Около $1,5 тыс., стоит $10 000, с 23:00", "ru")).toEqual({
      errors: [],
      warnings: [],
    });
  });
  it("warns about a lost number, a translated name and untranslated text", () => {
    expect(review("Take the 3rd door near Ocean View.", "Третья дверь у Оушен-Вью.", "ru").warnings).toEqual([
      "numbers 3 missing",
      "names not kept: Ocean, View",
    ]);
    expect(review("On the roof.", "On the roof.", "ru").warnings).toEqual(["no Cyrillic: left in English?"]);
    expect(review("On the roof.", "On the roof.", "ar").warnings).toEqual(["no Arabic script: left in English?"]);
    expect(review("On the roof of Vice Regal.", "على سطح Vice Regal.", "ar").warnings).toEqual([]);
  });
  it("calls an empty translation an error", () => {
    expect(review("On the roof.", " ", "ru").errors).toEqual(["empty translation"]);
  });
});

describe("work files", () => {
  it("lists what a translator left unanswered", () => {
    const work = extract(src, {});
    const tr = { dicts: { "group:Crime": "Преступления" }, names: {}, descriptions: [{ d0: " " }] };
    expect(unanswered(work, tr)).toEqual([
      "dicts: 3 of 4 unanswered",
      "names: 2 of 2 unanswered",
      "descriptions-00: 1 of 1 unanswered",
    ]);
  });
  it("knows which files a new extract must clear, answers included", () => {
    const names = ["dicts.json", "names.out.json", "descriptions-03.out.json", "descriptions-03.out.json.part.json"];
    expect(names.filter((f) => WORK_FILE.test(f))).toEqual(names);
    expect(["glossary.md", "INSTRUCTIONS.md", "names-part0.json"].filter((f) => WORK_FILE.test(f))).toEqual([]);
  });
});
