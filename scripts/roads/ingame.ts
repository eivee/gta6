/**
 * Roads traced from the in-game map tiles (the same tiles as the day base map, scripts/tiles/ingame.ts).
 *
 * The game map has no labels: streets are flat light grey, highways cream, so a colour test finds them.
 * Level 4 of those tiles is 16 px per map unit on our grid. Light areas far wider than any road (runways,
 * aprons, plazas) are taken out, the rest is thinned to centre lines and joined into whole roads
 * (lines.ts), and each road gets a kind from its colour and drawn width.
 *
 *   node --max-old-space-size=12000 scripts/roads/ingame.ts <tiles/day folder> <out>
 *
 * Writes <out>/roads.geojson (for the night tile renderer) and <out>/roads.json (for public/data/).
 */
import { readdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { simplify, smooth, trace, type Line } from "./lines.ts";
import { close, components, dilate, distance } from "./raster.ts";

const [src, outDir] = process.argv.slice(2);
const L = 4,
  PX = 16; // px per map unit at level 4
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);

// --- The level-4 mosaic -----------------------------------------------------------------------
const names = readdirSync(`${src}/${L}`).map((n) => n.replace(".jpg", "").split(",").map(Number));
const r0 = Math.min(...names.map((n) => n[1])),
  c0 = Math.min(...names.map((n) => n[2]));
const W = (Math.max(...names.map((n) => n[2])) - c0 + 1) * 256,
  H = (Math.max(...names.map((n) => n[1])) - r0 + 1) * 256,
  N = W * H;
const road = new Uint8Array(N),
  cream = new Uint8Array(N);
for (const [, r, c] of names) {
  const d = await sharp(`${src}/${L}/${L},${r},${c}.jpg`).removeAlpha().raw().toBuffer();
  const ox = (c - c0) * 256,
    oy = (r - r0) * 256;
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const k = (y * 256 + x) * 3,
        R = d[k],
        G = d[k + 1],
        B = d[k + 2],
        i = (oy + y) * W + ox + x;
      // Streets: light, nearly neutral grey (tinted green or blue by the hillshade). Highways: a light warm
      // cream; sand is darker and warmer.
      const grey = Math.min(R, G, B) >= 178 && B - R < 30 && Math.max(R, G, B) - Math.min(R, G, B) < 36;
      const yellow = R >= 200 && G >= R - 14 && R - B >= 12 && R - B <= 45;
      if (grey || yellow) road[i] = 1;
      if (yellow) cream[i] = 1;
    }
}
log(`mosaic ${W}x${H}`);

// --- Mask ----------------------------------------------------------------------------------------
// Highways close wider: their lane markings would split one carriageway into braided lanes.
const m = close(road, W, H, 1);
const lanes = close(cream, W, H, 3);
for (let i = 0; i < N; i++) if (lanes[i]) m[i] = 1;
// Light areas no road is as wide as: grow their cores back to their edges and take them out.
const half = distance(m, W, H);
const core = new Uint8Array(N);
for (let i = 0; i < N; i++) if (half[i] > 13) core[i] = 1;
const blobs = dilate(core, W, H, 14);
for (let i = 0; i < N; i++) if (blobs[i]) m[i] = 0;
// Specks: helipads, icons, bits of pale roof.
{
  const { lab, n } = components(m, W, H);
  const size = new Int32Array(n + 1);
  for (let i = 0; i < N; i++) size[lab[i]]++;
  for (let i = 0; i < N; i++) if (lab[i] && size[lab[i]] < 120) m[i] = 0;
}
const width = distance(m, W, H); // half-width in px, read along each centre line for its kind
const hwy = dilate(cream, W, H, 2);
log("mask");

// votes: [highway px, half-width sum, unused, px] (strokes() reads [0] against [3] for highways)
const vote = (pts: number[]) => {
  let h = 0,
    w = 0;
  for (const i of pts) {
    h += hwy[i];
    w += width[i];
  }
  return [h, w, 0, pts.length];
};
let lines = trace(m, W, H, vote, 2 * PX).filter((l) => l.px.length > PX / 2);
log(`${lines.length} lines`);

// --- Kinds ---------------------------------------------------------------------------------------
// Mean half-width at level 4 sorts them: about 1 px a track or path, 2 to 3 a street, 4 and up a main road.
for (const l of lines) {
  const [h, w, , n] = l.votes,
    meanHalf = w / n;
  l.kind = h > 0.6 * n ? "highway" : meanHalf >= 3.5 ? "main" : meanHalf < 1.5 ? "minor" : "street";
}
// A highway-coloured line joined to nothing is pale sand along a beach.
lines = lines.filter((l) => !(l.kind === "highway" && l.free[0] && l.free[1]));
const count = (k: string) => lines.filter((l) => l.kind === k).length;
log(`highway ${count("highway")}, main ${count("main")}, street ${count("street")}, minor ${count("minor")}`);

// --- Output --------------------------------------------------------------------------------------
const toUnits = ([x, y]: [number, number]) => [(x + c0 * 256) / PX, (y + r0 * 256) / PX];
const WIDTH: Record<string, number> = { highway: 0.5, main: 0.62, street: 0.42, minor: 0.3 };
const line = (l: Line) => smooth(smooth(simplify(l.px, 0.8))).map(toUnits);
writeFileSync(
  `${outDir}/roads.geojson`,
  JSON.stringify({
    type: "FeatureCollection",
    features: lines.map((l) => ({
      type: "Feature",
      properties: { kind: l.kind, width: WIDTH[l.kind], caps: [true, true] },
      geometry: { type: "LineString", coordinates: line(l).map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]) },
    })),
  }),
);
writeFileSync(
  `${outDir}/roads.json`,
  JSON.stringify({
    type: "FeatureCollection",
    features: lines.map((l) => ({
      type: "Feature",
      properties: { kind: l.kind },
      geometry: { type: "LineString", coordinates: line(l).map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]) },
    })),
  }),
);
log("written");
