import { describe, expect, it } from "vitest";
import { lngLatToUnits, tilePath, toLeafletZoom, toMapZoom, unitsToLngLat } from "./coords";

describe("coords", () => {
  it("round-trips map units through longitude and latitude", () => {
    for (const [x, y] of [
      [0, 0],
      [160, 160],
      [832, 800],
      [1024, 1024],
      [496.25, 480.75],
    ]) {
      const back = lngLatToUnits(unitsToLngLat(x, y));
      expect(back.x).toBeCloseTo(x, 6);
      expect(back.y).toBeCloseTo(y, 6);
    }
  });

  it("keeps y growing southwards, like the map", () => {
    expect(unitsToLngLat(500, 800).lat).toBeLessThan(unitsToLngLat(500, 200).lat);
    expect(unitsToLngLat(800, 500).lng).toBeGreaterThan(unitsToLngLat(200, 500).lng);
  });

  it("converts zoom both ways so old ?view= links keep their meaning", () => {
    expect(toMapZoom(-1)).toBe(3);
    expect(toMapZoom(7)).toBe(11);
    expect(toLeafletZoom(toMapZoom(2.5))).toBe(2.5);
  });

  it("maps tile requests onto the existing tile folders", () => {
    // Folder 0 is 4x4 tiles of 256 units; at MapLibre level 5 the square starts at tile 12.
    expect(tilePath("day", 5, 12, 12)).toBe("tiles/day/0/0,0,0.webp");
    expect(tilePath("night", 5, 15, 13)).toBe("tiles/night/0/0,1,3.webp");
    expect(tilePath("day", 10, 384 + 82, 384 + 70)).toBe("tiles/day/5/5,70,82.webp");
    expect(tilePath("day", 4, 6, 7)).toBe("tiles-low/day/-1/-1,1,0.webp");
    expect(tilePath("day", 3, 3, 3)).toBe("tiles-low/day/-2/-2,0,0.webp");
  });
});
