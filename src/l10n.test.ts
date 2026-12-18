import { describe, expect, it } from "vitest";
import { localize, sourceHash, type L10n } from "./l10n";

const bank = {
  id: "bank-001",
  name: "Fleeca - Key Lento",
  type: "Bank",
  description: "A small bank. Teller robbery; Take value: $10,000 - $30,000",
};
const l10n: L10n = {
  types: { Bank: "Банк" },
  names: { "Yellow Loot Box (rooftop)": "Жёлтый ящик (на крыше)" },
  items: { "bank-001": { d: "Небольшой банк. Ограбление кассы", h: sourceHash(bank.description) } },
};

describe("localize", () => {
  it("translates a descriptive name and keeps a proper one", () => {
    expect(localize({ id: "loot-1", name: "Yellow Loot Box (rooftop)" }, l10n).label).toBe("Жёлтый ящик (на крыше)");
    expect(localize({ id: "veh-1", name: "Southwind" }, l10n)).toEqual({ label: "Southwind" });
  });

  it("uses a description translation made from the current English", () => {
    expect(localize(bank, l10n)).toEqual({
      label: "Fleeca - Key Lento",
      l10n: { type: "Банк", description: "Небольшой банк. Ограбление кассы" },
    });
  });

  it("drops a description translation once the English has changed", () => {
    const changed = { ...bank, description: "A small bank with a vault. Teller robbery; Take value: $10,000" };
    expect(localize(changed, l10n).l10n).toEqual({ type: "Банк", description: undefined });
  });

  it("hashes the prose only, so a changed fact doesn't invalidate the translation", () => {
    expect(sourceHash("A small bank. Teller robbery; Take value: $1")).toBe(sourceHash(bank.description));
  });

  it("works with no translation at all", () => {
    expect(localize(bank, {})).toEqual({ label: "Fleeca - Key Lento" });
  });
});
