import { describe, expect, it } from "vitest";
import { circle, formatDistance, routeMetres } from "./geo";

describe("circle", () => {
  it("is a closed ring at the radius", () => {
    const ring = circle(100, 200, 10, 8);
    expect(ring).toHaveLength(9);
    expect(ring[0]).toEqual(ring[8]);
    for (const [x, y] of ring) expect(Math.hypot(x - 100, y - 200)).toBeCloseTo(10);
  });
});

describe("routeMetres", () => {
  it("adds up the straight lines between points", () => {
    expect(
      routeMetres([
        { x: 0, y: 0 },
        { x: 3, y: 4 },
        { x: 3, y: 14 },
      ]),
    ).toBeCloseTo(15 * 32);
  });
  it("is nothing for fewer than two points", () => {
    expect(routeMetres([])).toBe(0);
    expect(routeMetres([{ x: 5, y: 5 }])).toBe(0);
  });
});

describe("formatDistance", () => {
  it("shows metres below a kilometre and kilometres from there, with miles", () => {
    expect(formatDistance(850, "en")).toBe("850 m (0.53 mi)");
    expect(formatDistance(999.7, "en")).toBe("1 km (0.62 mi)");
    expect(formatDistance(2414, "en")).toBe("2.41 km (1.5 mi)");
  });
  it("follows the language's number format, with Western digits in Arabic", () => {
    expect(formatDistance(2414, "de")).toContain("2,41");
    expect(formatDistance(2414, "ar")).toContain("2.41");
  });
});
