import { deflateRawSync } from "node:zlib";
import type { Page } from "@playwright/test";

/** Waits until the map has loaded its icons, pins and handlers. */
export const mapReady = (page: Page) => page.locator("#map[data-ready]").waitFor();

/** Fails the test on any console error or failed request for the site's own files. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith("http://localhost")) errors.push(`${r.status()} ${r.url()}`);
  });
  return errors;
}

/** Phones start with the panel slid off screen (still "visible" to Playwright), so check the class. */
export async function openPanel(page: Page) {
  if ((await page.locator("body").getAttribute("class"))?.includes("closed"))
    await page.locator(".ctl-filters").click();
}

/**
 * A #guide= code, built the way src/guide.ts does: raw deflate, then base64url. Built in Node, so a test can
 * open the link as a fresh page load: from an open page at "/", a "#guide=" goto only changes the fragment.
 */
export const guideCode = (guide: unknown) => deflateRawSync(JSON.stringify(guide)).toString("base64url");
