import { expect, test, type Page } from "@playwright/test";

// Interface languages and translated map data (src/i18n.ts, src/l10n.ts).

const mapReady = (page: Page) => page.locator("#map[data-ready]").waitFor();
const popup = (page: Page) => page.locator(".maplibregl-popup:not(.tip) .maplibregl-popup-content");
const openPanel = async (page: Page) => {
  if ((await page.locator("body").getAttribute("class"))?.includes("closed"))
    await page.locator(".ctl-filters").click();
};

for (const [lang, filters, name] of [
  ["fr", "Filtres", "Coffre à butin jaune (toit de la station-service)"],
  ["de", "Filter", "Gelbe Beutekiste (Tankstellendach)"],
  ["es", "Filtros", "Caja de botín amarilla (tejado de la gasolinera)"],
  ["pt", "Filtros", "Caixa de saque amarela (telhado da bomba de gasolina)"],
  ["pt-BR", "Filtros", "Caixa de saque amarela (telhado do posto de gasolina)"],
  ["pl", "Filtry", "Żółta skrzynka z łupem (dach stacji benzynowej)"],
  ["ar", "عوامل التصفية", "صندوق غنائم أصفر (سطح محطة الوقود)"],
] as const)
  test(`?lang=${lang} shows the interface and the data in that language`, async ({ page }) => {
    await page.goto(`./?lang=${lang}&id=yellow-loot-box-9115`);
    await mapReady(page);
    await expect(page.locator(".ctl-filters")).toContainText(filters);
    await expect(popup(page).locator("h3")).toHaveText(name);
    await expect(popup(page).locator(".pop-orig")).toHaveText("Yellow Loot Box (gas station roof)");
  });

test("?lang=ru shows the interface and the data in Russian, and the choice sticks", async ({ page }) => {
  await page.goto("./?lang=ru&id=yellow-loot-box-9115");
  await mapReady(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.locator(".ctl-filters")).toContainText("Фильтры");
  // A descriptive name is translated, with the original under it; the description is in Russian.
  await expect(popup(page).locator("h3")).toContainText("ящик");
  await expect(popup(page).locator(".pop-orig")).toHaveText("Yellow Loot Box (gas station roof)");
  await expect(popup(page).locator(".pop-body > p:not(.pop-orig, .pop-edition)").first()).toContainText(/[а-яё]/i);

  // Reopening without ?lang keeps Russian.
  await page.goto("./");
  await mapReady(page);
  await expect(page.locator(".ctl-filters")).toContainText("Фильтры");
});

test("search works in Russian and in English on the Russian map", async ({ page }) => {
  await page.goto("./?lang=ru");
  await mapReady(page);
  await openPanel(page);
  const q = page.locator("#q");
  await q.fill("сейфы");
  await expect(page.locator("#results [role=group][aria-label=Категории] [role=option]").first()).toContainText(
    "Сейфы",
  );
  await q.fill("safes");
  await expect(page.locator("#results [role=group][aria-label=Категории] [role=option]").first()).toContainText(
    "Сейфы",
  );
  await q.fill("ritz");
  await expect(page.locator("#results [role=option]", { hasText: "Vice Regal" })).toBeVisible();
});

test("the language menu switches and reloads", async ({ page }) => {
  await page.goto("./?lang=ru");
  await mapReady(page);
  await openPanel(page);
  await page.locator("[popovertarget=more-menu]").click();
  await page.locator("select.lang").selectOption("de");
  await mapReady(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.locator(".ctl-filters")).toContainText("Filter");
});

test("?lang=ar reads right to left: the panel and the controls swap sides", async ({ page }) => {
  await page.goto("./?lang=ar");
  await mapReady(page);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator(".maplibregl-ctrl-top-right .ctl-filters")).toHaveCount(1);
  await expect(page.locator(".maplibregl-ctrl-bottom-left .maplibregl-ctrl-zoom-in")).toHaveCount(1);
  await openPanel(page);
  const box = (await page.locator("#side").boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(width - (box.x + box.width)).toBeLessThan(16);
});

test("other languages read left to right", async ({ page }) => {
  await page.goto("./?lang=pl");
  await mapReady(page);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.locator(".maplibregl-ctrl-top-left .ctl-filters")).toHaveCount(1);
});

test("search works in Arabic and in English on the Arabic map", async ({ page }) => {
  await page.goto("./?lang=ar");
  await mapReady(page);
  await openPanel(page);
  const q = page.locator("#q");
  const firstCategory = page.locator("#results [role=group][aria-label=الفئات] [role=option]").first();
  await q.fill("خزنات");
  await expect(firstCategory).toContainText("الخزنات");
  await q.fill("safes");
  await expect(firstCategory).toContainText("الخزنات");
});

test("an embed's ?lang= doesn't change the language the full map opens in", async ({ page }) => {
  await page.goto("./?embed=1&lang=ar");
  await mapReady(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await page.goto("./");
  await mapReady(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("location and list pages exist in every language, under its prefix", async ({ page }) => {
  await page.goto("./pt-pt/l/yellow-loot-box-9115/");
  await expect(page.locator("html")).toHaveAttribute("lang", "pt");
  await expect(page.locator("h1")).toHaveText("Caixa de saque amarela (telhado da bomba de gasolina)");
  await expect(page.locator(".orig")).toHaveText("Yellow Loot Box (gas station roof)");
  await expect(page.locator('link[rel="alternate"][hreflang="ar"]')).toHaveAttribute(
    "href",
    /\/ar\/l\/yellow-loot-box-9115\/$/,
  );
  // "Open on the map" opens the map in the page's language.
  await page.getByRole("link", { name: "Abrir no mapa" }).click();
  await mapReady(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "pt");
  await expect(popup(page).locator("h3")).toHaveText("Caixa de saque amarela (telhado da bomba de gasolina)");

  await page.goto("./ar/c/collectible-cards/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("h1")).toContainText("GTA 6");
  // The language links lead to the same page in English.
  await page.locator(".langs").getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/c\/collectible-cards\/$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
