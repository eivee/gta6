// A guide: a shareable ordered list of steps (pins and notes), kept in the link like progress is.

import { checksum, fromBase64Url, toBase64Url } from "./progress.ts";

export type PinStep = { id: string; tip?: string };
export type NoteStep = { note: string; x?: number; y?: number };
export type Step = PinStep | NoteStep;
export type Guide = {
  v: 1;
  title: string;
  author: string;
  intro?: string;
  lang: string;
  license?: "CC-BY-4.0";
  steps: Step[];
};

export const LIMITS = { title: 80, author: 40, intro: 500, text: 200, steps: 1000 };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A trimmed string within max characters, or undefined. */
const str = (v: unknown, max: number) => {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t.length <= max ? t : undefined;
};

/** A location id, and a short BCP 47 style language tag. */
const ID = /^[a-z0-9-]{1,64}$/i;
const LANG = /^(?=.{2,16}$)[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;

function parseStep(raw: unknown): Step | undefined {
  if (!isObj(raw)) return undefined;
  if (typeof raw.id === "string") {
    if (!ID.test(raw.id)) return undefined;
    if (raw.tip === undefined) return { id: raw.id };
    const tip = str(raw.tip, LIMITS.text);
    if (tip === undefined) return undefined;
    return tip ? { id: raw.id, tip } : { id: raw.id };
  }
  const note = str(raw.note, LIMITS.text);
  if (!note) return undefined;
  if (raw.x === undefined && raw.y === undefined) return { note };
  const { x, y } = raw;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  return { note, x, y };
}

/** Validates a decoded guide. Anything over a limit is rejected, never truncated. */
export function parseGuide(raw: unknown): Guide | undefined {
  if (!isObj(raw) || raw.v !== 1 || !Array.isArray(raw.steps) || raw.steps.length > LIMITS.steps) return undefined;
  const title = str(raw.title, LIMITS.title);
  const author = str(raw.author, LIMITS.author);
  if (!title || author === undefined || typeof raw.lang !== "string" || !LANG.test(raw.lang)) return undefined;
  const g: Guide = { v: 1, title, author, lang: raw.lang, steps: [] };
  if (raw.intro !== undefined) {
    const intro = str(raw.intro, LIMITS.intro);
    if (intro === undefined) return undefined;
    if (intro) g.intro = intro;
  }
  if (raw.license !== undefined) {
    if (raw.license !== "CC-BY-4.0") return undefined;
    g.license = raw.license;
  }
  for (const s of raw.steps) {
    const step = parseStep(s);
    if (!step) return undefined;
    g.steps.push(step);
  }
  return g;
}

const MAX_BYTES = 1_000_000;

/** Runs bytes through a stream; throws once the output passes max, so a deflate bomb cannot freeze the tab. */
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, max = Infinity) {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error("too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export async function encodeGuide(g: Guide): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(g));
  return toBase64Url(await pipe(json, new CompressionStream("deflate-raw")));
}

export async function decodeGuide(s: string): Promise<Guide | undefined> {
  try {
    const json = await pipe(fromBase64Url(s), new DecompressionStream("deflate-raw"), MAX_BYTES);
    return parseGuide(JSON.parse(new TextDecoder().decode(json)));
  } catch {
    return undefined;
  }
}

/** Keys the ticks stored for one guide. */
export const guideKey = (g: Guide) => checksum([JSON.stringify(g)]);

export type StepCtx = {
  resolve(id: string): string | undefined;
  trackable(id: string): boolean;
  found(id: string): boolean;
  ticked: Set<number>;
};

export function stepStatus(step: Step, i: number, ctx: StepCtx): "done" | "todo" | "removed" {
  if ("id" in step) {
    const id = ctx.resolve(step.id);
    if (id === undefined) return "removed";
    if (ctx.trackable(id)) return ctx.found(id) ? "done" : "todo";
  }
  return ctx.ticked.has(i) ? "done" : "todo";
}

/** Index of the first step still to do, or -1. */
export const currentStep = (g: Guide, ctx: StepCtx) => g.steps.findIndex((s, i) => stepStatus(s, i, ctx) === "todo");
