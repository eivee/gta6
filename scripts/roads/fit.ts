/**
 * Fits Rockstar's printable Leonida map to map units by overlapping its water with the water in our
 * day tiles (zoom 0, 4 px per unit): poster px = sx * u + tx, py = sy * v + ty.
 *
 *   node scripts/roads/fit.ts <poster.jpg> <fit.json>
 */
import { writeFileSync } from "node:fs";
import sharp from "sharp";

const [poster, out] = process.argv.slice(2);
const PW = 1400; // poster working width
const { data: pd, info } = await sharp(poster, { limitInputPixels: false })
  .toColourspace("srgb")
  .resize(PW)
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const PH = info.height;
const k = PW / 2805,
  K = (v: number) => Math.round(v * k);
// 1 = land, 0 = sea, 2 = ignore (frame, legend, seal).
const pm = new Uint8Array(PW * PH);
for (let i = 0; i < PW * PH; i++) {
  const r = pd[i * 3],
    b = pd[i * 3 + 2];
  pm[i] = b > 150 && r < 140 && b - r > 60 ? 0 : 1;
}
const ignore = (x0: number, y0: number, x1: number, y1: number) => {
  for (let y = Math.max(0, y0); y < Math.min(PH, y1); y++)
    for (let x = Math.max(0, x0); x < Math.min(PW, x1); x++) pm[y * PW + x] = 2;
};
ignore(0, 0, K(110), PH);
ignore(PW - K(110), 0, PW, PH);
ignore(0, 0, PW, K(120));
ignore(0, PH - K(150), PW, PH);
ignore(K(195), K(150), K(650), K(730));
ignore(K(2560), K(365), K(2890), K(585));
ignore(K(1920), K(2985), K(2620), K(3620));

// Our day tiles at zoom 0: 4x4 tiles of 1024 px over 1024 units.
const parts = [];
for (let y = 0; y < 4; y++)
  for (let x = 0; x < 4; x++)
    parts.push({ input: `public/tiles/day/0/0,${y},${x}.webp`, left: x * 1024, top: y * 1024 });
const T = 4096;
const td = await sharp({ create: { width: T, height: T, channels: 3, background: "#000" } })
  .composite(parts)
  .removeAlpha()
  .raw()
  .toBuffer();
const pts: [number, number, number][] = []; // u, v, land
for (let y = 600; y < 3300; y += 6)
  for (let x = 600; x < 3400; x += 6) {
    const i = (y * T + x) * 3,
      r = td[i],
      b = td[i + 2];
    pts.push([x / 4, y / 4, r < 120 && b > td[i + 1] && b > 110 ? 0 : 1]);
  }
const score = (f: number[]) => {
  let ok = 0,
    n = 0;
  for (const [u, v, l] of pts) {
    const px = Math.round(f[0] * u + f[2]),
      py = Math.round(f[1] * v + f[3]);
    if (px < 0 || py < 0 || px >= PW || py >= PH) continue;
    const p = pm[py * PW + px];
    if (p === 2) continue;
    n++;
    if (p === l) ok++;
  }
  return n > pts.length * 0.15 ? ok / n : 0;
};
// Start near the scale the old pipeline used (about 14 px per unit at 5775 wide), search offsets wide.
let best = { f: [0, 0, 0, 0], sc: 0 };
for (let s = 3.2; s <= 3.7; s += 0.05)
  for (let tx = -1000; tx <= -300; tx += 10)
    for (let ty = -1000; ty <= -300; ty += 10) {
      const sc = score([s, s, tx, ty]);
      if (sc > best.sc) best = { f: [s, s, tx, ty], sc };
    }
console.log("coarse", best);
for (const [ds, dt] of [
  [0.02, 4],
  [0.008, 2],
  [0.003, 1],
  [0.001, 0.4],
  [0.0004, 0.15],
])
  for (let improved = true; improved;) {
    improved = false;
    for (let j = 0; j < 4; j++)
      for (const sgn of [1, -1]) {
        const f = [...best.f];
        f[j] += sgn * (j < 2 ? ds : dt);
        if (j === 0) f[2] -= sgn * ds * 496; // scale about the middle of the map
        if (j === 1) f[3] -= sgn * ds * 480;
        const sc = score(f);
        if (sc > best.sc) {
          best = { f, sc };
          improved = true;
        }
      }
  }
console.log("fine", best);
const m = 5775 / PW;
writeFileSync(
  out,
  JSON.stringify(
    { sx: best.f[0] * m, sy: best.f[1] * m, tx: best.f[2] * m, ty: best.f[3] * m, agreement: best.sc },
    null,
    2,
  ) + "\n",
);
