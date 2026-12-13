import { describe, expect, it } from "vitest";
import { tilePath } from "../src/coords.ts";
import { folderToZxy, tileId } from "./build-pmtiles.ts";

describe("build-pmtiles", () => {
  it("numbers tiles as PMTiles v3 does", () => {
    expect(tileId(0, 0, 0)).toBe(0);
    expect([tileId(1, 0, 0), tileId(1, 0, 1), tileId(1, 1, 1), tileId(1, 1, 0)]).toEqual([1, 2, 3, 4]);
    expect(tileId(2, 0, 0)).toBe(5);
    expect(tileId(3, 7, 0)).toBe(84); // last tile at zoom 3
  });

  it("puts each tile file at the z/x/y the website asks for", () => {
    for (const [f, ty, tx] of [
      [-2, 0, 0],
      [-1, 1, 0],
      [0, 3, 2],
      [5, 100, 37],
    ]) {
      const { z, x, y } = folderToZxy(f, ty, tx);
      const folder = f < 0 ? "tiles-low" : "tiles";
      expect(tilePath("night", z, x, y)).toBe(`${folder}/night/${f}/${f},${ty},${tx}.webp`);
    }
  });
});
