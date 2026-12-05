/**
 * The ground grid the tile renderer draws from (scripts/tiles/hdr6.py, BASE=cls_z5_pbase.npy), rebuilt
 * from the published vector layers in public/data (land.json, surface.json), so the tiles can be
 * redrawn without the poster pipeline's intermediate files.
 *
 * Grid: 32 px per map unit, origin at unit 168, 21248 x 20224 px, one byte a pixel:
 * 0 deep, 1 shallow, 2 land, 3 park, 4 city, 5 building, 6 paved, 7 beach.
 *
 *   node scripts/roads/ground.ts scripts/tiles/cls_z5_pbase.npy
 */
import { openSync, readFileSync, writeSync, closeSync } from "node:fs";
import sharp from "sharp";

const [out] = process.argv.slice(2);
const PX = 32,
  ORIGIN = 168,
  W = 21248,
  H = 20224,
  STRIP = 1024;
type Ring = [number, number][];
const land = JSON.parse(readFileSync("public/data/land.json", "utf8")) as Ring[][];
const surface = JSON.parse(readFileSync("public/data/surface.json", "utf8")) as {
  features: { properties: { layer: string }; geometry: { coordinates: Ring[] } }[];
};
const polys = (layer: string) =>
  surface.features.filter((f) => f.properties.layer === layer).map((f) => f.geometry.coordinates);
// Painted in order, later over earlier: each layer is nested in the ones before it (vectorize.py).
const LAYERS: [number, Ring[][]][] = [
  [1, polys("shallow")],
  [2, land],
  [3, polys("park")],
  [7, polys("sand")],
  [4, polys("urban")],
  [6, polys("paved")],
  [5, polys("building")],
];
const pathOf = (ps: Ring[][]) =>
  ps
    .map((p) =>
      p
        .map(
          (ring) =>
            "M" +
            ring.map(([x, y]) => `${((x - ORIGIN) * PX).toFixed(1)},${((y - ORIGIN) * PX).toFixed(1)}`).join("L") +
            "Z",
        )
        .join(""),
    )
    .join("");
const paths = LAYERS.map(([c, ps]) => [c, pathOf(ps)] as const);

// .npy v1.0 header, padded so the data starts on a 64-byte boundary.
let header = `{'descr': '|u1', 'fortran_order': False, 'shape': (${H}, ${W}), }`;
header += " ".repeat(64 - ((10 + header.length + 1) % 64)) + "\n";
const fd = openSync(out, "w");
const pre = Buffer.alloc(10);
pre.write("\x93NUMPY", 0, "latin1");
pre[6] = 1;
pre[7] = 0;
pre.writeUInt16LE(header.length, 8);
writeSync(fd, pre);
writeSync(fd, Buffer.from(header, "latin1"));

const counts = new Array(8).fill(0);
for (let top = 0; top < H; top += STRIP) {
  const h = Math.min(STRIP, H - top);
  const grid = new Uint8Array(W * h);
  for (const [c, d] of paths) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 ${top} ${W} ${h}" shape-rendering="crispEdges"><path d="${d}" fill="#fff" fill-rule="evenodd"/></svg>`;
    const m = await sharp(Buffer.from(svg), { limitInputPixels: false }).greyscale().raw().toBuffer();
    for (let i = 0; i < grid.length; i++) if (m[i] > 127) grid[i] = c;
  }
  for (let i = 0; i < grid.length; i++) counts[grid[i]]++;
  writeSync(fd, grid);
  console.log(`rows ${top}..${top + h}`);
}
closeSync(fd);
console.log("classes", counts.join(" "));
