import { expect, test, type Page } from "@playwright/test";
import { guideCode, mapReady, openPanel, watchErrors } from "./helpers";

// Following a guide: the Guides tab, the numbered steps on the map and the Next step button.

const base = { v: 1, author: "Ada", lang: "en" };
const FLAMINGO = "hidden-package-019";
const FLAMINGO_2 = "hidden-package-020";
const popup = (page: Page) => page.locator(".maplibregl-popup:not(.tip) .maplibregl-popup-content");
const steps = (page: Page) => page.locator("#categories .guide-step");

/** Waits for the fly-to to end: the address bar follows the map, so it stops changing. */
async function still(page: Page) {
  let last = "";
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(() => location.search);
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [400] },
    )
    .toBe(true);
}

async function open(page: Page, guide: unknown) {
  await page.goto(`./#guide=${guideCode(guide)}`);
  await mapReady(page);
  await openPanel(page);
}

test("opens a guide link: tab shows steps, Next step focuses step 1, ticking marks it found", async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, {
    ...base,
    title: "Flamingo run",
    intro: "Two birds.",
    steps: [{ id: FLAMINGO }, { id: FLAMINGO_2 }],
  });

  await expect(page.getByRole("tab", { name: "Guides" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".guide-title")).toHaveText("Flamingo run");
  await expect(page.locator("#categories")).toContainText("by Ada");
  await expect(page.locator("#categories")).toContainText("Two birds.");
  await expect(page.locator("#categories")).toContainText("2 steps · 0 done");
  await expect(steps(page)).toHaveCount(2);

  await page.locator(".guide-next").click();
  await expect(popup(page).locator("h3")).toContainText("Cocaine Flamingo");
  await expect(popup(page).getByRole("button", { name: "Next step" })).toBeVisible();

  await openPanel(page); // a phone closes the panel when a location is shown
  await steps(page).first().getByRole("button", { name: "Tick" }).click();
  await expect(page.locator("#categories")).toContainText("2 steps · 1 done");
  await expect(steps(page).first()).toHaveAttribute("data-status", "done");
  await expect(steps(page).nth(1)).toHaveAttribute("data-status", "current");
  expect(await page.evaluate(() => localStorage.getItem("found"))).toContain(FLAMINGO);
  expect(errors).toEqual([]);
});

test("a removed id shows as removed and Next step skips it", async ({ page }) => {
  await open(page, { ...base, title: "Gone", steps: [{ id: "no-such-location-1" }, { id: FLAMINGO }] });
  await expect(steps(page).first()).toHaveAttribute("data-status", "removed");
  await expect(steps(page).first()).toContainText("This location was removed from the map");
  await page.locator(".guide-next").click();
  await expect(popup(page).locator("h3")).toContainText("Cocaine Flamingo");
});

test("a broken #guide= shows the notice and no console errors", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("./#guide=not-a-guide");
  await mapReady(page);
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await expect(page.locator("#categories .guide-error")).toBeVisible();
  expect(errors).toEqual([]);
});

test("reload keeps the guide", async ({ page }) => {
  await open(page, { ...base, title: "Sticky", steps: [{ id: FLAMINGO }] });
  await expect(page.locator(".guide-title")).toHaveText("Sticky");
  await page.mouse.wheel(0, -200); // moving the map makes the address bar sync
  await expect.poll(() => page.evaluate(() => location.search)).toContain("view=");
  expect(await page.evaluate(() => location.hash)).toMatch(/^#guide=/);
  await page.reload();
  await mapReady(page);
  await openPanel(page);
  await expect(page.locator(".guide-title")).toHaveText("Sticky");
});

test("HTML in the title, author, intro and a note renders as text", async ({ page }) => {
  const html = "<img src=x onerror=window.__x=1>";
  await open(page, { ...base, title: html, author: html, intro: html, steps: [{ note: html, x: 500, y: 450 }] });
  const panel = page.locator("#categories");
  await expect(page.locator(".guide-title")).toHaveText(html);
  await expect(panel.locator(".muted").first()).toContainText(html);
  await expect(panel.locator(".guide-intro")).toHaveText(html);
  await expect(steps(page).first()).toContainText(html);

  // Click the note's numbered marker on the map: its popup shows the note as text too.
  await steps(page).first().getByRole("button", { name: "Go" }).click();
  if (page.viewportSize()!.width < 800) await page.getByRole("button", { name: "Hide panel" }).click(); // the panel covers the map
  const map = (await page.locator("#map").boundingBox())!;
  await still(page);
  await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
  await expect(popup(page)).toContainText(html);
  expect(await page.evaluate(() => (window as unknown as { __x?: number }).__x)).toBeUndefined();
});

test("Stop following clears the panel and the URL", async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, { ...base, title: "Short", steps: [{ id: FLAMINGO }] });
  await page.mouse.wheel(0, -200);
  await expect.poll(() => page.evaluate(() => location.search)).toContain("view=");
  await page.getByRole("button", { name: "Stop following" }).click();
  await expect(page.locator("#categories .guide-empty")).toBeVisible();
  await expect(page.locator(".guide-title")).toHaveCount(0);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
  expect(await page.evaluate(() => location.search)).not.toContain("guide");
  expect(errors).toEqual([]);
});

test("Next step in a popup moves on from the current step", async ({ page }) => {
  await open(page, { ...base, title: "Two", steps: [{ id: FLAMINGO }, { id: FLAMINGO_2 }] });
  await page.locator(".guide-next").click();
  await expect(popup(page).locator("h3")).toHaveText("Cocaine Flamingo");
  await popup(page).getByRole("button", { name: "Next step" }).click();
  await expect(popup(page).locator("h3")).toContainText("beach party");
});

// Making a guide.

/** Searches for a location, then clicks the pin the map flew to (just below its popup). */
async function clickPin(page: Page, query: string) {
  await openPanel(page);
  await page.getByRole("combobox", { name: /search/i }).fill(query);
  // Click the location option itself: Enter picks the highlighted one, and the pointer resting over the
  // results list moves that highlight as they render, so it could pick a category or a namesake instead.
  await page
    .getByRole("option", { name: query })
    .filter({ hasNotText: /Show only/ })
    .first()
    .click();
  await expect(popup(page).locator("h3")).toContainText(query, { ignoreCase: true });
  await still(page);
  // The popup sits right above its pin.
  const box = (await page.locator(".maplibregl-popup:not(.tip)").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 12);
}

test("new guide: click two pins and add a placed note, reorder with the keyboard buttons, Share link opens the same 3 steps in a new page", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const errors = watchErrors(page);
  await page.goto("./");
  await mapReady(page);
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await page.getByRole("button", { name: "New guide" }).click();
  await page.getByLabel("Title").fill("My <b>run</b>");
  await page.getByLabel("Author").fill("Me");
  await expect(page.getByRole("button", { name: "Share link" })).toBeDisabled(); // no steps yet

  await clickPin(page, "Cocaine Flamingo");
  await clickPin(page, "Giant Grab");
  await openPanel(page);
  await expect(steps(page)).toHaveCount(2);

  await page.getByRole("button", { name: "+ Note step" }).click();
  await page.getByRole("textbox", { name: "+ Note step" }).fill("Meet <i>here</i>");
  await page.getByRole("button", { name: "Place on map" }).click();
  await expect(page.locator(".guide-editor [role=status]")).toContainText("Escape cancels");
  if (page.viewportSize()!.width < 800) {
    // placing hides a phone's panel; wait for it to slide off
    const side = page.locator("#side");
    await expect
      .poll(async () => (await side.boundingBox())!.x + (await side.boundingBox())!.width)
      .toBeLessThanOrEqual(0);
  }
  const map = (await page.locator("#map").boundingBox())!;
  await page.mouse.click(map.x + map.width * 0.9, map.y + map.height * 0.1);
  await expect(page.locator("body")).not.toHaveClass(/closed/); // a phone's panel comes back with the note
  await expect(steps(page)).toHaveCount(3);
  await expect(steps(page).nth(2)).toContainText("Meet <i>here</i>");

  await page.getByRole("button", { name: /^Move up: Meet/ }).click();
  await expect(steps(page).nth(1)).toContainText("Meet <i>here</i>");

  await page.getByRole("button", { name: "Share link" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#guide=./);

  const other = await context.newPage();
  await other.goto(link);
  await mapReady(other);
  await openPanel(other);
  await expect(other.locator(".guide-title")).toHaveText("My <b>run</b>");
  await expect(steps(other)).toHaveCount(3);
  await expect(steps(other).nth(0)).toContainText("Cocaine Flamingo");
  await expect(steps(other).nth(1)).toContainText("Meet <i>here</i>");
  await expect(steps(other).nth(2)).toContainText("Giant Grab");
  expect(errors).toEqual([]);
});

test("Escape cancels placing a note, and the draft is still there after a reload", async ({ page }) => {
  await page.goto("./");
  await mapReady(page);
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await page.getByRole("button", { name: "New guide" }).click();
  await page.getByLabel("Title").fill("Kept");
  await page.getByRole("button", { name: "+ Note step" }).click();
  await page.getByRole("textbox", { name: "+ Note step" }).fill("Nope");
  await page.getByRole("button", { name: "Place on map" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".guide-editor [role=status]")).not.toContainText("Escape cancels");
  await expect(steps(page)).toHaveCount(0);
  await page.reload();
  await mapReady(page);
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await page.getByRole("button", { name: "Edit your draft" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Kept");
});

test("Copy and edit turns a followed guide into a draft", async ({ page }) => {
  await open(page, { ...base, title: "Theirs", steps: [{ id: FLAMINGO }] });
  await page.getByRole("button", { name: "Copy and edit" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Theirs");
  await expect(steps(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Done editing" }).click();
  await expect(page.locator(".guide-title")).toHaveText("Theirs");
});

test("leaving the Guides tab while editing turns picking off: a pin click opens its popup and adds nothing", async ({
  page,
}) => {
  await page.goto("./");
  await mapReady(page);
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await page.getByRole("button", { name: "New guide" }).click();
  await page.getByRole("tab", { name: /^Crime/ }).click();
  await page.getByRole("combobox", { name: /search/i }).fill("Cocaine Flamingo");
  // Click the location option: Enter takes the highlighted one, which can be the category instead.
  await page
    .getByRole("option", { name: "Cocaine Flamingo" })
    .filter({ hasNotText: /Show only/ })
    .first()
    .click();
  await expect(popup(page).locator("h3")).toContainText("Cocaine Flamingo");
  await still(page);
  const box = (await page.locator(".maplibregl-popup:not(.tip)").boundingBox())!;
  await page.locator(".maplibregl-popup-close-button").click();
  await expect(popup(page)).toHaveCount(0);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 12);
  await expect(popup(page).locator("h3")).toContainText("Cocaine Flamingo");
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await expect(page.getByLabel("Title")).toBeVisible(); // still editing, with nothing added
  await expect(steps(page)).toHaveCount(0);
});

test("Copy and edit asks before replacing a draft that has something in it", async ({ page }) => {
  await open(page, { ...base, title: "Theirs", steps: [{ id: FLAMINGO }] });
  await page.getByRole("button", { name: "Copy and edit" }).click(); // no draft yet: no question
  await page.getByLabel("Title").fill("Mine");
  await page.getByRole("button", { name: "Done editing" }).click();

  await page.getByRole("button", { name: "Copy and edit" }).click();
  await expect(page.getByText("Replace your draft?").first()).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveCount(0); // not replaced yet
  await page.getByRole("button", { name: "Keep draft" }).click();
  await expect(page.getByRole("button", { name: "Copy and edit" })).toBeVisible();
  await page.getByRole("button", { name: "Edit your draft" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Mine");
  await page.getByRole("button", { name: "Done editing" }).click();

  await page.getByRole("button", { name: "Copy and edit" }).click();
  await expect(page.getByRole("button", { name: "Replace", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Title")).toHaveValue("Theirs");
});

test("Submit to gallery opens the guide form in a new tab with the title and share link", async ({ page, context }) => {
  await page.goto("./");
  await mapReady(page);
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await page.getByRole("button", { name: "New guide" }).click();
  await page.getByLabel("Title").fill("Submit me");
  await expect(page.getByRole("link", { name: "Submit to gallery" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("link", { name: "Submit to gallery" })).not.toHaveAttribute("href", /./);
  await page.getByRole("button", { name: "+ Note step" }).click();
  await page.getByRole("textbox", { name: "+ Note step" }).fill("Start here");
  await page.keyboard.press("Enter");
  await expect(steps(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Submit to gallery" })).not.toHaveAttribute("aria-disabled", "true");
  const popupPromise = context.waitForEvent("page");
  await context.route("https://github.com/**", (r) => r.fulfill({ body: "ok" }));
  await page.getByRole("link", { name: "Submit to gallery" }).click();
  const tab = await popupPromise;
  await tab.waitForLoadState();
  const url = new URL(tab.url());
  expect(url.pathname).toMatch(/\/issues\/new$/);
  expect(url.searchParams.get("template")).toBe("guide.yml");
  expect(url.searchParams.get("title")).toBe("Guide: Submit me");
  expect(url.searchParams.get("link")).toMatch(/#guide=./);
});

test("Submit to gallery with a link too long to pre-fill copies it and opens the form without it", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    const rnd = () => Array.from({ length: 190 }, () => Math.random().toString(36)[2]).join("");
    const steps = Array.from({ length: 100 }, () => ({ note: rnd() }));
    localStorage.setItem("guide-draft", JSON.stringify({ v: 1, title: "Long", author: "", lang: "en", steps }));
  });
  await page.goto("./");
  await mapReady(page);
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await page.getByRole("button", { name: "Edit your draft" }).click();
  const submit = page.getByRole("link", { name: "Submit to gallery" });
  await expect(submit).toHaveAttribute("href", /issues\/new/);
  await expect(submit).toHaveAttribute("target", "_blank");
  expect(new URL((await submit.getAttribute("href"))!).searchParams.has("link")).toBe(false);
  await context.route("https://github.com/**", (r) => r.fulfill({ body: "ok" }));
  const popup = context.waitForEvent("page");
  await submit.click();
  await popup;
  await expect(page.locator(".guide-editor .guide-error")).toContainText("copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/#guide=./);
});

test("while picking pins for a guide, a cluster click still zooms in", async ({ page }) => {
  test.skip(page.viewportSize()!.width < 800, "finds a cluster by hovering");
  await page.goto("./?kinds=package&view=1/500/480");
  await mapReady(page);
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await page.getByRole("button", { name: "New guide" }).click();
  await still(page);
  const before = await page.evaluate(() => new URLSearchParams(location.search).get("view"));
  // Hover across the map, right of the panel, until the tip names a cluster.
  const map = (await page.locator("#map").boundingBox())!;
  const side = (await page.locator("#side").boundingBox())!;
  let found: { x: number; y: number } | undefined;
  for (let y = map.y + 40; !found && y < map.y + map.height - 40; y += 24)
    for (let x = side.x + side.width + 40; !found && x < map.x + map.width - 40; x += 24) {
      await page.mouse.move(x, y);
      const tip = await page.evaluate(() => document.querySelector(".maplibregl-popup.tip")?.textContent ?? "");
      if (/locations/.test(tip)) found = { x, y };
    }
  expect(found).toBeDefined();
  await page.mouse.click(found!.x, found!.y);
  await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get("view"))).not.toBe(before);
  await expect(steps(page)).toHaveCount(0); // nothing added
});

test("Share link is disabled when the guide cannot be encoded", async ({ page }) => {
  await page.goto("./");
  await mapReady(page);
  await openPanel(page);
  await page.getByRole("tab", { name: "Guides" }).click();
  await page.getByRole("button", { name: "New guide" }).click();
  await page.getByLabel("Title").fill("Broken");
  await page.getByRole("button", { name: "+ Note step" }).click();
  await page.getByRole("textbox", { name: "+ Note step" }).fill("Somewhere");
  await page.keyboard.press("Enter");
  await expect(steps(page)).toHaveCount(1);
  await page.evaluate(() => {
    (window as unknown as { CompressionStream: unknown }).CompressionStream = class {
      constructor() {
        throw new Error("unsupported");
      }
    };
  });
  const share = page.getByRole("button", { name: "Share link" });
  await expect(share).toBeEnabled();
  await page.getByLabel("Title").fill("Broken now"); // the link is encoded again as the draft changes
  await expect(share).toBeDisabled();
});

test("the Guides tab asks for the gallery index once per page load", async ({ page }) => {
  let asked = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/guides/index.json")) asked++;
  });
  await page.goto("./");
  await mapReady(page);
  await openPanel(page);
  for (const tab of ["Guides", /^All/, "Guides"]) await page.getByRole("tab", { name: tab }).click();
  await expect(page.getByRole("button", { name: "New guide" })).toBeVisible();
  expect(asked).toBe(1);
});
