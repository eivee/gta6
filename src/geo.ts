// Pure geometry on map units, shared by the app and the build scripts (no browser or build globals).

/** A district outline: one or more rings of [x, y] map units. */
export type Outline = { name: string; rings: [number, number][][] };

/** Map units to game coordinates (README: x = (gx + 16384) / 32, y = (16384 - gy) / 32). */
export const toGame = (x: number, y: number) => ({ gx: Math.round(x * 32 - 16384), gy: Math.round(16384 - y * 32) });

/** The district whose outline contains the point, by ray casting; undefined outside all of them. */
export function districtAt(x: number, y: number, districts: Outline[]): string | undefined {
  const inside = (ring: [number, number][]) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  return districts.find((d) => d.rings.some(inside))?.name;
}

/**
 * Looks the real-world place up on Google Maps (its documented search URL), to compare it with the game
 * in Street View. OpenStreetMap search was tried: it found 8 of 20 sampled addresses and no plus codes.
 */
export const realWorldMapUrl = (realLife: string, lat?: number, lng?: number) =>
  `https://www.google.com/maps/search/?api=1&query=${
    lat !== undefined && lng !== undefined ? `${lat},${lng}` : encodeURIComponent(realLife)
  }`;

/** Opens a Google Street View panorama by id (Maps URLs, map_action=pano). */
export const streetViewUrl = (pano: string) =>
  `https://www.google.com/maps/@?api=1&map_action=pano&pano=${encodeURIComponent(pano)}`;

/** One map unit is 32 game units (see toGame), and a game unit is a metre. */
const METRES_PER_UNIT = 32;

/** Length in metres of a route through map-unit points, in straight lines. */
export const routeMetres = (points: { x: number; y: number }[]): number =>
  points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0) * METRES_PER_UNIT;

/** "850 m (0.53 mi)" or "2.41 km (1.5 mi)", with the language's own numbers and unit names. */
export function formatDistance(metres: number, lang: string): string {
  const unit = (value: number, name: string, digits: number) =>
    new Intl.NumberFormat(lang, {
      style: "unit",
      unit: name,
      maximumFractionDigits: digits,
      numberingSystem: "latn",
    }).format(value);
  const metric = Math.round(metres) < 1000 ? unit(metres, "meter", 0) : unit(metres / 1000, "kilometer", 2);
  return `${metric} (${unit(metres / 1609.344, "mile", 2)})`;
}

/** A closed ring of `n` points around (x, y) at radius r, in map units: a search area drawn as a polygon. */
export const circle = (x: number, y: number, r: number, n = 48): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (2 * Math.PI * (i % n)) / n;
    return [x + r * Math.cos(a), y + r * Math.sin(a)];
  });
