import { toBase64Url } from "./progress";
import { describe, expect, it } from "vitest";
import {
  currentStep,
  decodeGuide,
  encodeGuide,
  guideKey,
  parseGuide,
  stepStatus,
  type Guide,
  type StepCtx,
} from "./guide";

const guide: Guide = {
  v: 1,
  title: "Quick run",
  author: "me",
  intro: "Start here",
  lang: "en",
  license: "CC-BY-4.0",
  steps: [{ id: "bank-001", tip: "Go early" }, { note: "Wait for dark" }, { note: "Meet here", x: 10.5, y: 20 }],
};

const ctx = (over: Partial<StepCtx> = {}): StepCtx => ({
  resolve: (id) => id,
  trackable: () => true,
  found: () => false,
  ticked: new Set(),
  ...over,
});

describe("guide links", () => {
  it("round-trips a guide through encode and decode", async () => {
    expect(await decodeGuide(await encodeGuide(guide))).toEqual(guide);
  });

  it("200 pin steps encode to under 3,000 characters", async () => {
    const steps = Array.from({ length: 200 }, (_, i) => ({ id: `hidden-package-${String(i + 1).padStart(3, "0")}` }));
    expect((await encodeGuide({ ...guide, steps })).length).toBeLessThan(3000);
  });

  it("decodeGuide returns undefined for garbage, truncation and wrong version", async () => {
    const code = await encodeGuide(guide);
    expect(await decodeGuide("!!!")).toBeUndefined();
    expect(await decodeGuide(code.slice(0, code.length / 2))).toBeUndefined();
    expect(await decodeGuide(toBase64Url(new TextEncoder().encode("not deflate data")))).toBeUndefined();
    expect(await decodeGuide(await encodeGuide({ ...guide, v: 2 } as unknown as Guide))).toBeUndefined();
  });
});

describe("decompression cap", () => {
  it("returns undefined for a deflate stream over 1,000,000 bytes", async () => {
    const zeros = new Blob([new Uint8Array(1_000_001)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const code = toBase64Url(new Uint8Array(await new Response(zeros).arrayBuffer()));
    expect(await decodeGuide(code)).toBeUndefined();
  });

  it("guideKey changes when the guide changes", () => {
    expect(guideKey(guide)).not.toBe(guideKey({ ...guide, title: "Other" }));
  });
});

describe("parseGuide", () => {
  it("accepts the limits and trims", () => {
    expect(parseGuide({ ...guide, title: " " + "a".repeat(80) + " " })?.title).toHaveLength(80);
    expect(parseGuide({ ...guide, steps: [{ id: "a", tip: "  " }] })?.steps).toEqual([{ id: "a" }]);
  });

  it("rejects each limit + 1", () => {
    const bad = (g: unknown) => expect(parseGuide(g)).toBeUndefined();
    bad({ ...guide, title: "a".repeat(81) });
    bad({ ...guide, intro: "a".repeat(501) });
    bad({ ...guide, author: "a".repeat(41) });
    bad({ ...guide, steps: [{ id: "a", tip: "a".repeat(201) }] });
    bad({ ...guide, steps: [{ note: "a".repeat(201) }] });
    bad({ ...guide, steps: Array.from({ length: 1001 }, () => ({ note: "n" })) });
    bad({ ...guide, steps: [{ note: "n", x: NaN, y: 1 }] });
    bad({ ...guide, steps: [{ note: "n", x: 1 }] });
  });

  it("pins the language tag and location ids", () => {
    const bad = (g: unknown) => expect(parseGuide(g)).toBeUndefined();
    expect(parseGuide({ ...guide, lang: "pt-BR" })?.lang).toBe("pt-BR");
    expect(parseGuide({ ...guide, steps: [{ id: "a".repeat(64) }] })).toBeDefined();
    bad({ ...guide, lang: "" });
    bad({ ...guide, lang: "english" });
    bad({ ...guide, lang: "en-" + "a".repeat(8) + "-bb-cc" });
    bad({ ...guide, lang: "<b>" });
    bad({ ...guide, steps: [{ id: "a".repeat(65) }] });
    bad({ ...guide, steps: [{ id: "a b" }] });
    bad({ ...guide, steps: [{ id: "" }] });
  });
});

describe("stepStatus", () => {
  const pin = { id: "a" };
  it("trackable pins follow found, not ticked", () => {
    expect(stepStatus(pin, 0, ctx({ found: () => true }))).toBe("done");
    expect(stepStatus(pin, 0, ctx({ ticked: new Set([0]) }))).toBe("todo");
  });
  it("non-trackable pins and notes need a tick", () => {
    const c = (t: number[]) => ctx({ trackable: () => false, ticked: new Set(t) });
    expect(stepStatus(pin, 0, c([]))).toBe("todo");
    expect(stepStatus(pin, 0, c([0]))).toBe("done");
    expect(stepStatus({ note: "n" }, 1, c([]))).toBe("todo");
    expect(stepStatus({ note: "n" }, 1, c([1]))).toBe("done");
  });
  it("unknown ids are removed; renamed ids use the new id", () => {
    expect(stepStatus(pin, 0, ctx({ resolve: () => undefined }))).toBe("removed");
    const c = ctx({ resolve: () => "b", found: (id) => id === "b" });
    expect(stepStatus(pin, 0, c)).toBe("done");
  });
});

describe("currentStep", () => {
  it("skips removed and done steps", () => {
    const g: Guide = { ...guide, steps: [{ id: "gone" }, { id: "done" }, { id: "todo" }] };
    const c = ctx({
      resolve: (id) => (id === "gone" ? undefined : id),
      found: (id) => id === "done",
    });
    expect(currentStep(g, c)).toBe(2);
    expect(currentStep(g, ctx({ resolve: (id) => id, found: () => true }))).toBe(-1);
  });
});
