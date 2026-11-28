/**
 * Coarser tile levels for the most zoomed-out views, made from level 0.
 *
 * MapLibre draws nothing below a source's lowest level (Leaflet used to stretch level 0 instead), so
 * levels -1 (2x2 tiles of 512 units) and -2 (one tile of 1024 units) are made here, each tile 1024 px
 * like the rest. They go in public/tiles-low/<style>/ so public/tiles/ keeps only the real pyramid.
 * Run again only when the base map tiles change:
 *
 *   node scripts/build-low-tiles.ts
 */
import { mkdirSync, readdirSync } from "node:fs";
import sharp from "sharp";

const SIZE = 1024;

/** One tile at level `f` from the 2x2 tiles under it at level f + 1. */
async function downsample(dir: string, f: number, ty: number, tx: number) {
  const child = f + 1;
  const parts = await Promise.all(
    [0, 1].flatMap((dy) =>
      [0, 1].map(async (dx) => ({
        input: await sharp(`${dir}/${child}/${child},${ty * 2 + dy},${tx * 2 + dx}.webp`)
          .resize(SIZE / 2, SIZE / 2)
          .toBuffer(),
        left: (dx * SIZE) / 2,
        top: (dy * SIZE) / 2,
      })),
    ),
  );
  return sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: "#000" } })
    .composite(parts)
    .webp({ quality: 85 });
}

for (const style of readdirSync("public/tiles").filter((s) => !s.startsWith("."))) {
  for (const f of [-1, -2]) {
    const n = 2 ** (f + 2); // tiles per side: 4 at level 0
    // Level -1 reads level 0 from public/tiles; level -2 reads -1 from tiles-low.
    const src = f + 1 >= 0 ? `public/tiles/${style}` : `public/tiles-low/${style}`;
    mkdirSync(`public/tiles-low/${style}/${f}`, { recursive: true });
    for (let ty = 0; ty < n; ty++)
      for (let tx = 0; tx < n; tx++) {
        const out = `public/tiles-low/${style}/${f}/${f},${ty},${tx}.webp`;
        await (await downsample(src, f, ty, tx)).toFile(out);
        console.log(out);
      }
  }
}
