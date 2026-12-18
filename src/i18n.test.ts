import { describe, expect, it } from "vitest";
import { dirOf, format, pickLang, t } from "./i18n";
import { en } from "./i18n/en";
import { ru } from "./i18n/ru";
import { fr } from "./i18n/fr";
import { de } from "./i18n/de";
import { es } from "./i18n/es";
import { pt } from "./i18n/pt";
import { ptBR } from "./i18n/pt-BR";
import { pl } from "./i18n/pl";
import { ar } from "./i18n/ar";

describe("pickLang", () => {
  it("prefers the URL, then the stored choice, then the browser", () => {
    expect(pickLang("de", "fr", ["ru-RU"])).toBe("de");
    expect(pickLang(null, "fr", ["ru-RU"])).toBe("fr");
    expect(pickLang(null, null, ["ru-RU", "en"])).toBe("ru");
  });
  it("skips unknown languages and falls back to English", () => {
    expect(pickLang("xx", "toString", ["it", "nl"])).toBe("en");
    expect(pickLang(null, null, ["it", "FR-ca"])).toBe("fr");
    expect(pickLang(null, null, ["pt-BR"])).toBe("pt-BR");
    expect(pickLang(null, null, ["pt-br"])).toBe("pt-BR");
    expect(pickLang(null, null, ["pt-PT"])).toBe("pt");
    expect(pickLang(null, null, ["pt"])).toBe("pt");
    expect(pickLang(null, null, ["ar-AE"])).toBe("ar");
    expect(pickLang(null, null, ["es-MX"])).toBe("es");
    expect(pickLang(null, null, [])).toBe("en");
  });
});

describe("dirOf", () => {
  it("is right to left for Arabic only", () => {
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("pl")).toBe("ltr");
    expect(dirOf("en")).toBe("ltr");
  });
});

describe("t", () => {
  it("fills placeholders and leaves unknown ones as they are", () => {
    expect(t("countOf", { got: 3, total: 10 }, "ru")).toBe("3 из 10");
    expect(format("{a} and {b}", { a: 1 })).toBe("1 and {b}");
  });
  it("defaults to English in tests, where there is no browser", () => {
    expect(t("filters")).toBe("Filters");
  });
});

describe("dictionaries", () => {
  // Every language must keep the placeholders the English string has, or values would go missing.
  const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const [name, dict] of Object.entries({ ru, fr, de, es, pt, ptBR, pl, ar })) {
    it(`${name} keeps every placeholder`, () => {
      for (const key of Object.keys(en) as (keyof typeof en)[])
        expect(holes(dict[key]), `${name}.${key}`).toEqual(holes(en[key]));
    });
  }
});
