import { describe, expect, it } from "vitest";
import { encodeGuide, type Guide } from "../src/guide.ts";
import { galleryIndex, importGuide, parseIssue } from "./guide-import.ts";

const guide = (over: Partial<Guide> = {}): Guide => ({
  v: 1,
  title: "Cards: Vice City!",
  author: "Ann",
  lang: "en",
  steps: [{ id: "a" }, { note: "hi" }],
  ...over,
});

const issue = async (g: Guide, ticked = true) =>
  `### Share link\n\nhttps://x.test/#guide=${await encodeGuide(g)}\n\n### Notes\n\n_No response_\n\n### Licence\n\n- [${ticked ? "X" : " "}] I agree to publish this guide under CC BY 4.0, and it is my own work.\n`;

const ids = new Set(["a"]);

describe("parseIssue", () => {
  it("reads the link and the licence tick", async () => {
    const p = parseIssue(await issue(guide()));
    expect(p.licensed).toBe(true);
    expect(p.link).toBeTruthy();
    expect(parseIssue("### Licence\n\n- [x] I agree").licensed).toBe(true);
    expect(parseIssue("### Share link\n\n_No response_").link).toBeUndefined();
  });
});

describe("importGuide", () => {
  it("imports and sets the licence", async () => {
    const r = await importGuide(await issue(guide()), ids, new Set());
    expect(r).toMatchObject({ slug: "cards-vice-city", guide: { license: "CC-BY-4.0" } });
  });
  it("refuses without licence", async () => {
    expect(await importGuide(await issue(guide(), false), ids, new Set())).toHaveProperty("error");
  });
  it("refuses a missing or broken link", async () => {
    expect(await importGuide("### Share link\n\nhttps://x.test/?guide=foo\n", ids, new Set())).toHaveProperty("error");
    const bad = "### Share link\n\nhttps://x.test/#guide=!!!\n\n### Licence\n\n- [X] I agree";
    expect(await importGuide(bad, ids, new Set())).toHaveProperty("error");
  });
  it("refuses unknown ids", async () => {
    const r = await importGuide(await issue(guide({ steps: [{ id: "zzz" }] })), ids, new Set());
    expect(r).toMatchObject({ error: "unknown pin ids: zzz" });
  });
  it("slugs clash to -2", async () => {
    const r = await importGuide(await issue(guide()), ids, new Set(["cards-vice-city", "cards-vice-city-2"]));
    expect(r).toMatchObject({ slug: "cards-vice-city-3" });
    const r2 = await importGuide(await issue(guide()), ids, new Set(["cards-vice-city"]));
    expect(r2).toMatchObject({ slug: "cards-vice-city-2" });
  });
  it("never takes the index slug", async () => {
    const r = await importGuide(await issue(guide({ title: "Index" })), ids, new Set());
    expect(r).toMatchObject({ slug: "index-2" });
  });
  it("falls back to guide for a title with no latin letters", async () => {
    const r = await importGuide(await issue(guide({ title: "指南" })), ids, new Set());
    expect(r).toMatchObject({ slug: "guide" });
  });
});

describe("galleryIndex", () => {
  it("sorts by title, then slug, whatever the input order", () => {
    const a = guide({ title: "Same" });
    const index = galleryIndex({ "same-2": a, "same-1": a, aaa: guide({ title: "Zed" }) });
    expect(index.map((e) => e.slug)).toEqual(["same-1", "same-2", "aaa"]);
    expect(index[0]).toEqual({ slug: "same-1", title: "Same", author: "Ann", lang: "en", steps: 2 });
  });
});
