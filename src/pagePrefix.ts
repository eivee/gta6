import type { Lang } from "./i18n.ts";

/** The path prefix of each language: lowercase tags, as URLs conventionally are. */
export const PREFIX: Record<Lang, string> = {
  en: "",
  ru: "ru/",
  fr: "fr/",
  de: "de/",
  es: "es/",
  pt: "pt-pt/",
  "pt-BR": "pt-br/",
  pl: "pl/",
  ar: "ar/",
};
