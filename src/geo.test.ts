import { describe, expect, it } from "vitest";
import { circle } from "./geo";

describe("circle", () => {
  it("is a closed ring at the radius", () => {
    const ring = circle(100, 200, 10, 8);
    expect(ring).toHaveLength(9);
    expect(ring[0]).toEqual(ring[8]);
    for (const [x, y] of ring) expect(Math.hypot(x - 100, y - 200)).toBeCloseTo(10);
  });
});
