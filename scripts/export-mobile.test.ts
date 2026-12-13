import { describe, expect, it } from "vitest";
import { lngLatToUnits } from "../src/coords.ts";
import { buildStyle, toFeature } from "./export-mobile.ts";

const SITE = "https://example.github.io/gta6";
const card = { key: "card", name: "Collectible cards", colour: "#ffd166", group: "Collectibles" };

describe("export-mobile", () => {
  it("places a location at the longitude and latitude the website draws it at", () => {
    const f = toFeature(
      { id: "card-001", kind: "card", x: 448.5, y: 690.4, name: "Card", screenshot: "screenshots/a.webp", pin: null },
      card,
      "Key Lento",
      SITE,
    );
    const [lng, lat] = f.geometry.coordinates;
    const back = lngLatToUnits({ lng, lat });
    expect(back.x).toBeCloseTo(448.5, 2);
    expect(back.y).toBeCloseTo(690.4, 2);
    expect(f.properties).toMatchObject({
      group: "Collectibles",
      screenshot: `${SITE}/screenshots/a.webp`,
      url: `${SITE}/?id=card-001`,
      district: "Key Lento",
    });
  });

  it("points the style at absolute URLs, as MapLibre Native needs", () => {
    const s = buildStyle("night", SITE, "https://github.com/o/r/releases/download/tiles/leonida-night.pmtiles", "");
    expect(s.sources.base.url).toBe("pmtiles://https://github.com/o/r/releases/download/tiles/leonida-night.pmtiles");
    expect(s.sprite).toBe(`${SITE}/mobile/sprite`);
    expect(s.sources.locations.data).toBe(`${SITE}/mobile/geojson/all.geojson`);
  });
});
