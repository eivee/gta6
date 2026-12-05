/**
 * Base map tiles from the in-game map, recoloured into the map's two palettes: day (cream land, turquoise
 * water, lavender town) and night.
 *
 * The source tiles are 256 px on the same grid as ours: level L has 4 * 2^(L-2) px per unit from the same
 * origin (checked by water overlap, 97% agreement). So our 1024 px tile (f, y, x) is source level f + 2, the
 * 4x4 block from row 4y and col 4x. Our level 5 has no level 8 to read: it is level 6, 2x2 tiles scaled up.
 * Tiles outside the source grid are open sea.
 *
 *   node scripts/tiles/ingame.ts <source tiles>/day    # then: node scripts/build-low-tiles.ts
 */
import { existsSync, readdirSync } from "node:fs";
import sharp from "sharp";

const [src] = process.argv.slice(2);
if (!src) throw new Error("usage: node scripts/tiles/ingame.ts <tiles/day folder>");
const SEA = { r: 47, g: 144, b: 176 }; // the source's open sea

const ramp = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
type RGB = [number, number, number];
const mix = (c: RGB, d: RGB, t: number): RGB => [
  c[0] + (d[0] - c[0]) * t,
  c[1] + (d[1] - c[1]) * t,
  c[2] + (d[2] - c[2]) * t,
];

/** How much of each class a source pixel is, by colour (blended at edges), and its lightness. */
function classes(R: number, G: number, B: number) {
  const lo = Math.min(R, G, B),
    spread = Math.max(R, G, B) - lo,
    green = ramp(15, 45, G - Math.max(R, B)),
    water = ramp(25, 70, B - R) * ramp(-30, 0, B - G) * (1 - ramp(120, 140, R));
  return {
    k: (0.3 * R + 0.59 * G + 0.11 * B) / 255,
    water,
    green,
    sand: ramp(30, 45, R - B) * ramp(140, 170, R) * (1 - ramp(-20, -8, G - R) * ramp(195, 210, R)),
    town: ramp(135, 150, lo) * (1 - ramp(22, 34, spread)) * (1 - green),
    building: ramp(18, 30, B - R) * ramp(125, 140, R) * (1 - water),
    street: ramp(172, 198, lo) * (1 - ramp(30, 44, spread)),
    highway: ramp(195, 210, R) * ramp(8, 16, R - B) * (1 - ramp(42, 52, R - B)) * ramp(-18, -10, G - R),
  };
}
type Classes = ReturnType<typeof classes>;

/** Day: the brand palette, with the hillshade kept as a light touch on the cream land. */
function day({ k, water, sand, town, building, street, highway }: Classes): RGB {
  const shade = Math.min(1, 0.9 + 0.22 * ramp(0.35, 0.65, k));
  let c: RGB = [250 * shade, 238 * shade, 210 * shade];
  c = mix(c, [234, 226, 242], town);
  c = mix(c, [206, 196, 232], building);
  c = mix(c, [250, 214, 130], sand);
  c = mix(c, mix([2, 90, 144], [84, 208, 216], ramp(0.47, 0.65, k)), water);
  c = mix(c, [255, 255, 255], street);
  return mix(c, [246, 200, 104], highway);
}

/** Night: dark colours shaded by the source lightness. */
function night({ k, water, green, sand, street, highway }: Classes): RGB {
  let c: RGB = [26 + 30 * k, 34 + 36 * k, 56 + 44 * k]; // land: slate, keeping the hillshade
  c = mix(c, [18 + 14 * k, 40 + 30 * k, 38 + 20 * k], green);
  c = mix(c, [44 + 40 * k, 40 + 34 * k, 36 + 22 * k], sand);
  c = mix(c, [5 + 12 * k, 14 + 22 * k, 30 + 34 * k], water);
  c = mix(c, [150 * k, 168 * k, 200 * k], street);
  return mix(c, [255 * k, 186 * k, 84 * k], highway);
}

function recolour(src: Buffer, palette: (c: Classes) => RGB): Buffer {
  const out = Buffer.alloc(src.length);
  for (let i = 0; i < src.length; i += 3) out.set(palette(classes(src[i], src[i + 1], src[i + 2])), i);
  return out;
}

async function tile(f: number, y: number, x: number) {
  const L = Math.min(f + 2, 6),
    n = f + 2 > 6 ? 2 : 4, // source tiles per side of one of ours
    step = 1024 / n;
  const parts = [];
  for (let dy = 0; dy < n; dy++)
    for (let dx = 0; dx < n; dx++) {
      const file = `${src}/${L}/${L},${n * y + dy},${n * x + dx}.jpg`;
      if (!existsSync(file)) continue;
      const input = n === 4 ? file : await sharp(file).resize(step, step, { kernel: "lanczos3" }).toBuffer();
      parts.push({ input, left: dx * step, top: dy * step });
    }
  const source = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: SEA } })
    .composite(parts)
    .removeAlpha()
    .raw()
    .toBuffer();
  const raw = { raw: { width: 1024, height: 1024, channels: 3 as const } };
  const name = `${f}/${f},${y},${x}.webp`;
  for (const [style, palette] of [
    ["day", day],
    ["night", night],
  ] as const)
    await sharp(recolour(source, palette), raw).webp({ quality: 82 }).toFile(`public/tiles/${style}/${name}`);
}

// The tile set stays the one the map already serves (TILES bounds); only the pictures change.
const jobs = readdirSync("public/tiles/day")
  .filter((d) => /^\d+$/.test(d))
  .flatMap((d) =>
    readdirSync(`public/tiles/day/${d}`).map(
      (name) => name.replace(".webp", "").split(",").map(Number) as [number, number, number],
    ),
  );
let done = 0;
const queue = [...jobs];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let j = queue.pop(); j; j = queue.pop()) {
      await tile(...j);
      if (++done % 1000 === 0) console.log(`${done} / ${jobs.length}`);
    }
  }),
);
console.log(`${done} tiles`);
