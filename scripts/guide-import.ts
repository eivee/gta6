/**
 * Imports a gallery guide from a submitted issue: `pnpm guide:import <issue-number>`.
 * Writes public/guides/<slug>.json and public/guides/index.json, prints the slug, never commits.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { decodeGuide, type Guide } from "../src/guide.ts";
import { slug } from "./export-hubs.ts";

/** The text under a `### Heading` of the issue form's markdown. */
const section = (body: string, heading: string) =>
  new RegExp(`^### ${heading}\\s*\\n([\\s\\S]*?)(?=^### |(?![\\s\\S]))`, "m").exec(body)?.[1].trim();

export type GalleryEntry = { slug: string; title: string; author: string; lang: string; steps: number };

/** The public/guides/index.json entries for these guides (by slug), sorted by title then slug. */
export const galleryIndex = (guides: Record<string, Guide>): GalleryEntry[] =>
  Object.entries(guides)
    .map(([s, g]) => ({ slug: s, title: g.title, author: g.author, lang: g.lang, steps: g.steps.length }))
    .sort((a, b) => a.title.localeCompare(b.title) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

export function parseIssue(body: string): { link?: string; licensed: boolean } {
  const link = section(body, "Share link");
  return {
    link: link && link !== "_No response_" ? link : undefined,
    licensed: /^- \[[xX]\] I agree/m.test(section(body, "Licence") ?? ""),
  };
}

export async function importGuide(
  body: string,
  ids: Set<string>,
  existing: Set<string>,
): Promise<{ slug: string; guide: Guide } | { error: string }> {
  const { link, licensed } = parseIssue(body);
  if (!licensed) return { error: "the licence box is not ticked" };
  const data = link?.split("#guide=")[1]?.trim();
  if (!data) return { error: "no #guide= link" };
  const guide = await decodeGuide(data);
  if (!guide) return { error: "the guide link does not decode to a valid guide" };
  const unknown = guide.steps.flatMap((s) => ("id" in s && !ids.has(s.id) ? [s.id] : []));
  if (unknown.length) return { error: `unknown pin ids: ${unknown.join(", ")}` };
  const base = slug(guide.title) || "guide";
  let name = base;
  // "index" is public/guides/index.json, not a guide
  for (let n = 2; existing.has(name) || name === "index"; n++) name = `${base}-${n}`;
  return { slug: name, guide: { ...guide, license: "CC-BY-4.0" } };
}

if (import.meta.main) {
  const issue = process.argv[2];
  if (!/^\d+$/.test(issue ?? "")) {
    console.error("Usage: pnpm guide:import <issue-number>");
    process.exit(1);
  }
  let body: string;
  try {
    body = (
      JSON.parse(execFileSync("gh", ["issue", "view", issue, "--json", "body"], { encoding: "utf8" })) as {
        body: string;
      }
    ).body;
  } catch {
    console.error(`Cannot read issue #${issue}: is the GitHub CLI installed and signed in, and does the issue exist?`);
    process.exit(1);
  }
  const read = (p: string) => JSON.parse(readFileSync(p, "utf8")) as { id: string }[];
  const ids = new Set([...read("public/data/locations.json"), ...read("public/data/places.json")].map((e) => e.id));
  const dir = "public/guides";
  const existing = new Set(
    readdirSync(dir).flatMap((f) => (f.endsWith(".json") && f !== "index.json" ? [f.slice(0, -5)] : [])),
  );
  const r = await importGuide(body, ids, existing);
  if ("error" in r) {
    console.error(`Cannot import issue #${issue}: ${r.error}`);
    process.exit(1);
  }
  writeFileSync(`${dir}/${r.slug}.json`, JSON.stringify(r.guide, null, 2) + "\n");
  existing.add(r.slug);
  const guides = Object.fromEntries(
    [...existing].map((s) => [s, JSON.parse(readFileSync(`${dir}/${s}.json`, "utf8")) as Guide]),
  );
  const index = galleryIndex(guides);
  writeFileSync(`${dir}/index.json`, JSON.stringify(index, null, 2) + "\n");
  console.log(r.slug);
}
