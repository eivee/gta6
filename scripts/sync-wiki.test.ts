import { describe, expect, it } from "vitest";
import { SECTION_END, SECTION_START } from "./export-wiki.ts";
import { editorPins, fixMapEmbeds, sameJson } from "./sync-wiki.ts";

describe("sameJson", () => {
  it("treats re-indented JSON as unchanged, so the wiki isn't edited for formatting", () => {
    expect(sameJson('{\n\t"a": [1, 2]\n}', '{"a":[1,2]}')).toBe(true);
  });

  it("sees a changed value, a missing page, or unparsable content as needing an edit", () => {
    expect(sameJson('{"a":[1,2]}', '{"a":[1,3]}')).toBe(false);
    expect(sameJson(undefined, '{"a":1}')).toBe(false);
    expect(sameJson("not json", '{"a":1}')).toBe(false);
  });
});

describe("fixMapEmbeds", () => {
  const tag = (t: string) => `<map width="100%" height="600px">${t}</map>`;

  it("swaps {{Map|data=Map:GTA VI: ...}} for <map>, which draws our tiled pages", () => {
    expect(fixMapEmbeds("==Interactive Map==\n{{Map|data=Map:GTA VI: Stunt Jumps}}\n")).toBe(
      `==Interactive Map==\n${tag("Map:GTA VI: Stunt Jumps")}\n`,
    );
    expect(fixMapEmbeds("{{ map | categories=1 | data = Map:GTA VI: BASE Jumps |80%}}")).toBe(
      tag("Map:GTA VI: BASE Jumps"),
    );
  });

  it("leaves other games' image maps and existing <map> tags alone", () => {
    const page = `{{Map|data=Map:GTA V: Nuclear Waste}}\n${tag("Map:GTA VI: Knife Flights")}`;
    expect(fixMapEmbeds(page)).toBe(page);
  });
});

describe("editorPins", () => {
  const page = (...pins: string[]) =>
    `Intro x:9, y:9\n${SECTION_START}\n${pins.map((p) => `|${p}, title:A`).join("\n")}\n${SECTION_END}`;
  const block = (...pins: string[]) => page(...pins).slice(page().indexOf(SECTION_START));

  it("finds pins an editor added inside the block, so the sync does not delete them", () => {
    const current = page("x:1, y:2", "x:-2807, y:977");
    expect(editorPins(current, page("x:1, y:2"), block("x:1, y:2"))).toEqual(["x:-2807,y:977"]);
  });

  it("lets the sync drop its own old pins and ignores pins outside the block", () => {
    expect(editorPins(page("x:1, y:2", "x:3, y:4"), page("x:1, y:2", "x:3, y:4"), block("x:1, y:2"))).toEqual([]);
    expect(editorPins(page("x:1, y:2"), undefined, block("x:1,y:2"))).toEqual([]);
  });
});
