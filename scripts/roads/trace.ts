/**
 * Every road and railway traced from Rockstar's printable Leonida map, in map units.
 *
 * The map is classified pixel by pixel against its own palette; labels, shields, the grid, runways
 * and the legend are masked out; what's left of the road colours is thinned to centre lines and
 * walked into a graph (junction to junction). Short spurs are pruned, gaps under labels bridged,
 * and each road gets a kind from its colour, width and surroundings. fit.json (scripts/roads/fit.ts)
 * turns poster pixels into map units.
 *
 *   node scripts/roads/trace.ts <poster.jpg> <fit.json> <out dir> [older roads.json]
 *
 * Writes <out>/roads.geojson and <out>/rails.geojson (with the width and caps scripts/tiles/hdr6.py reads)
 * and <out>/roads.json and <out>/rails.json, the published copies in public/data. With an older road
 * set, that network is the base and the poster corrects it (see "Correcting an older road set").
 */
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { simplify, smooth, trace, type Line } from "./lines.ts";
import { close, components, dilate, distance, maxFilter, type Mask } from "./raster.ts";

const [posterPath, fitPath, outDir, fillPath] = process.argv.slice(2);
const fit = JSON.parse(readFileSync(fitPath, "utf8")) as { sx: number; sy: number; tx: number; ty: number };
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);

const { data: P, info } = await sharp(posterPath, { limitInputPixels: false })
  .toColourspace("srgb")
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const W = info.width,
  H = info.height,
  N = W * H;
const k = W / 2805; // the layout below is measured on the 2805 px poster
const K = (v: number) => Math.max(1, Math.round(v * k));
log("poster", W, H);

// --- Classes ---------------------------------------------------------------------------------
// Nearest colour in the poster's palette (the same palette scripts/tiles/pcls.py uses).
const DEEP = 0,
  SHALLOW = 1,
  LAND = 2,
  PARK = 3,
  CITY = 4,
  BUILDING = 5,
  ROAD = 6,
  BEACH = 7,
  HIGHWAY = 8,
  RAIL = 9;
const LABEL = 10,
  SHADE = 11;
const REF: [number, number, number, number][] = [
  [0, 170, 199, DEEP],
  [13, 178, 204, DEEP],
  [33, 182, 206, DEEP],
  [12, 151, 173, SHADE],
  [11, 131, 139, SHADE],
  [56, 185, 208, SHALLOW],
  [84, 189, 206, SHALLOW],
  [115, 195, 211, SHALLOW],
  [84, 153, 133, LAND],
  [69, 142, 113, LAND],
  [52, 116, 98, LAND],
  [102, 162, 154, LAND],
  [40, 95, 80, LAND],
  [113, 142, 111, PARK],
  [125, 150, 105, PARK],
  [148, 164, 172, CITY],
  [135, 150, 160, CITY],
  [169, 190, 201, BUILDING],
  [60, 125, 158, BUILDING],
  [110, 140, 185, BUILDING],
  [204, 209, 216, ROAD],
  [190, 195, 208, ROAD],
  [194, 179, 143, BEACH],
  [210, 195, 160, BEACH],
  [254, 254, 254, HIGHWAY],
  [240, 242, 245, HIGHWAY],
  [125, 30, 45, RAIL],
  [150, 60, 70, RAIL],
  [37, 30, 41, LABEL],
  [54, 61, 72, SHADE],
  [91, 86, 96, SHADE],
  [22, 21, 23, LABEL],
  [233, 238, 208, LABEL],
  [235, 120, 140, LABEL],
  [70, 90, 170, LABEL],
  [52, 98, 120, LABEL],
  [62, 100, 122, LABEL],
];
const lut = new Uint8Array(1 << 15); // 5 bits a channel
for (let q = 0; q < lut.length; q++) {
  const r = ((q >> 10) << 3) + 4,
    g = (((q >> 5) & 31) << 3) + 4,
    b = ((q & 31) << 3) + 4;
  let best = 0,
    bd = 1e9;
  for (const [cr, cg, cb, c] of REF) {
    const d = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  lut[q] = best;
}
const cls = new Uint8Array(N);
for (let i = 0; i < N; i++) cls[i] = lut[((P[i * 3] >> 3) << 10) | ((P[i * 3 + 1] >> 3) << 5) | (P[i * 3 + 2] >> 3)];
log("classified");

// Outside the frame, the legend, compass, seal and title: nothing.
const outside = new Uint8Array(N); // the frame, legend, compass, seal: no roads here, in any pass
const blank = (x0: number, y0: number, x1: number, y1: number) => {
  for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
    cls.fill(DEEP, y * W + Math.max(0, x0), y * W + Math.min(W, x1));
    outside.fill(1, y * W + Math.max(0, x0), y * W + Math.min(W, x1));
  }
};
blank(0, 0, W, K(110));
blank(0, H - K(140), W, H);
blank(0, 0, K(100), H);
blank(W - K(100), 0, W, H);
blank(K(220), K(195), K(650), K(730));
blank(K(365), K(2560), K(585), K(2890));
blank(K(1920), K(2985), K(2620), K(3620));

const mask = (f: (c: number) => boolean): Mask => {
  const m = new Uint8Array(N);
  for (let i = 0; i < N; i++) m[i] = f(cls[i]) ? 1 : 0;
  return m;
};

// --- What isn't a road -----------------------------------------------------------------------
const white = mask((c) => c === ROAD || c === HIGHWAY);
const labelPx = mask((c) => c === LABEL);
const darkPx = mask((c) => c === LABEL || c === SHADE);
const removed = new Uint8Array(N);

// Lettering: small, compact white blobs right against a label outline. (A piece of highway lane cut
// off by a shield is as small, but long.)
{
  const near = dilate(labelPx, W, H, K(3));
  const { lab, n } = components(white, W, H);
  const size = new Int32Array(n + 1),
    touch = new Uint8Array(n + 1),
    x0 = new Int32Array(n + 1).fill(W),
    x1 = new Int32Array(n + 1),
    y0 = new Int32Array(n + 1).fill(H),
    y1 = new Int32Array(n + 1);
  for (let i = 0; i < N; i++)
    if (lab[i]) {
      const c = lab[i],
        x = i % W,
        y = (i - x) / W;
      size[c]++;
      if (near[i]) touch[c] = 1;
      if (x < x0[c]) x0[c] = x;
      if (x > x1[c]) x1[c] = x;
      if (y < y0[c]) y0[c] = y;
      if (y > y1[c]) y1[c] = y;
    }
  const max = K(40) ** 2 / 4;
  const letter = (c: number) => touch[c] && size[c] < max && Math.max(x1[c] - x0[c], y1[c] - y0[c]) < K(30);
  for (let i = 0; i < N; i++) if (lab[i] && letter(lab[i])) removed[i] = 1;
  log("lettering");
}
// Thick white: big names, shields and runways. No road on the poster is this wide. Names and shields
// are pure white with a dark outline (judged on pure white, so a soft glow doesn't hide the outline);
// runways and aprons are huge solid light areas.
/** County-name letter boxes: too big to guess what runs underneath, so nothing is extended across them. */
const bigLetters = new Uint8Array(N);
/** Runways, taxiways and aprons: light like roads, but not roads. */
const runways = new Uint8Array(N);
function dropThick(white: Mask, letters: boolean) {
  const d = distance(white, W, H);
  const thick = new Uint8Array(N);
  const T = letters ? K(2.6) : K(3.2); // letter strokes are about 15 px; carriageways 7
  for (let i = 0; i < N; i++) thick[i] = d[i] > T ? 1 : 0;
  // Each thick core with the white around it. Cores are judged apart, so a name painted across a
  // highway is still a name. Lettering and shields have a dark outline; runways are huge and solid;
  // wide highway junctions have neither, so they stay.
  const { lab: core, n } = components(thick, W, H);
  const lab = maxFilter(core, W, H, T + K(1));
  for (let i = 0; i < N; i++) if (!white[i]) lab[i] = 0;
  const near = maxFilter(lab, W, H, K(3));
  const ring = new Int32Array(n + 1),
    dark = new Int32Array(n + 1),
    size = new Int32Array(n + 1),
    depth = new Float64Array(n + 1);
  const x0 = new Int32Array(n + 1).fill(W),
    x1 = new Int32Array(n + 1),
    y0 = new Int32Array(n + 1).fill(H),
    y1 = new Int32Array(n + 1);
  for (let i = 0; i < N; i++) {
    if (lab[i]) {
      const c = lab[i],
        x = i % W,
        y = (i - x) / W;
      size[c]++;
      depth[c] += d[i];
      if (x < x0[c]) x0[c] = x;
      if (x > x1[c]) x1[c] = x;
      if (y < y0[c]) y0[c] = y;
      if (y > y1[c]) y1[c] = y;
    } else if (near[i]) {
      ring[near[i]]++;
      if (darkPx[i]) dark[near[i]]++;
    }
  }
  const bw = x1.map((v, c) => v - x0[c]),
    bh = y1.map((v, c) => v - y0[c]);
  const drop = new Uint8Array(n + 1);
  for (let c = 1; c <= n; c++)
    drop[c] = letters
      ? Math.max(bw[c], bh[c]) < K(120) && // letters and shields are compact; a wide highway is long
        (dark[c] > 0.15 * Math.max(ring[c], 1) || // lettering and shields, outlined
          (Math.max(bw[c], bh[c]) < K(90) && dark[c] > 0.06 * Math.max(ring[c], 1))) // a letter with a drop shadow
        ? 1
        : 0
      : size[c] > K(40) ** 2 && depth[c] / size[c] > K(3.6) // runways and aprons
        ? 1
        : 0;
  const small = new Uint8Array(N),
    big = new Uint8Array(N);
  for (let i = 0; i < N; i++)
    if (lab[i] && drop[lab[i]]) (Math.max(bw[lab[i]], bh[lab[i]]) > K(45) ? big : small)[i] = 1;
  const halo = dilate(small, W, H, K(10)),
    wide = dilate(big, W, H, K(20));
  for (let i = 0; i < N; i++)
    if ((halo[i] || wide[i]) && (white[i] || darkPx[i])) {
      removed[i] = 1;
      if (!letters) runways[i] = 1;
    }
  // A county name's letters are drawn with a 3-D edge whose highlights read as road: clear each big
  // letter's whole box. The poster shows no road there anyway.
  for (let c = 1; c <= n; c++) {
    if (!drop[c] || Math.max(bw[c], bh[c]) <= K(45)) continue;
    const m = K(8);
    for (let y = Math.max(0, y0[c] - m); y <= Math.min(H - 1, y1[c] + m); y++) {
      removed.fill(1, y * W + Math.max(0, x0[c] - m), y * W + Math.min(W, x1[c] + m + 1));
      bigLetters.fill(1, y * W + Math.max(0, x0[c] - m), y * W + Math.min(W, x1[c] + m + 1));
    }
  }
  log(
    "thick",
    n,
    "blobs,",
    drop.reduce((s, v) => s + v, 0),
    "dropped",
  );
}
// Paper white: letter fill and highway lanes. The glow around names is a shade darker, so it stays out.
const paper = new Uint8Array(N);
for (let i = 0; i < N; i++)
  paper[i] = !outside[i] && P[i * 3] >= 248 && P[i * 3 + 1] >= 248 && P[i * 3 + 2] >= 246 ? 1 : 0;
dropThick(close(paper, W, H, 1), true); // closing mends JPEG specks inside the letters
dropThick(white, false);
// What highways must not be traced through: lettering, shields and runways (not the cream labels,
// which are never paper white).
const notHighway = removed.slice();

/** Pixels where more than `share` of the (2r+1)² window around them is set (summed-area table). */
function density(m: Mask, r: number, share: number): Mask {
  const sat = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += m[y * W + x];
      sat[(y + 1) * (W + 1) + x + 1] = sat[y * (W + 1) + x + 1] + row;
    }
  }
  const out = new Uint8Array(N);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r),
        x1 = Math.min(W, x + r + 1),
        y0 = Math.max(0, y - r),
        y1 = Math.min(H, y + r + 1);
      const s = sat[y1 * (W + 1) + x1] - sat[y0 * (W + 1) + x1] - sat[y1 * (W + 1) + x0] + sat[y0 * (W + 1) + x0];
      out[y * W + x] = s > share * (x1 - x0) * (y1 - y0) ? 1 : 0;
    }
  return out;
}
// Where label outline pixels cluster there is lettering. Only the light pixels hugging the letters go
// (their glow); the streets showing between and around the letters stay.
{
  const lettered = dilate(density(labelPx, K(5), 0.15), W, H, K(4));
  const hug = dilate(labelPx, W, H, K(2));
  for (let i = 0; i < N; i++) if (lettered[i] && hug[i]) removed[i] = 1;
  log("labels");
}
// The grid: light lines at a fixed spacing, found where they cross open water.
{
  const lum = (i: number) => P[i * 3] + P[i * 3 + 1] + P[i * 3 + 2];
  const lines: { axis: 0 | 1; at: number }[] = [];
  const found: number[][] = [];
  for (const axis of [0, 1] as const) {
    const len = axis === 0 ? W : H,
      other = axis === 0 ? H : W;
    const frac = new Float64Array(len);
    for (let a = K(4); a < len - K(4); a++) {
      let hit = 0,
        water = 0;
      for (let b = 0; b < other; b += 2) {
        const i = axis === 0 ? b * W + a : a * W + b;
        if (cls[i] !== DEEP && cls[i] !== SHALLOW) continue;
        water++;
        const s = axis === 0 ? 1 : W;
        if (lum(i) - (lum(i - K(4) * s) + lum(i + K(4) * s)) / 2 > 15) hit++;
      }
      frac[a] = water > other * 0.05 ? hit / water : 0;
    }
    const sorted = [...frac].sort((p, q) => p - q),
      med = sorted[len >> 1];
    const hits: number[] = [];
    for (let a = K(130); a < len - K(130); a++)
      if (frac[a] > 3 * med + 0.08 && (hits.length === 0 || a - hits[hits.length - 1] > K(10))) hits.push(a);
    found.push(hits);
  }
  // Square cells: the spacing comes from the axis with the most lines crossing water.
  const most = found[0].length >= found[1].length ? found[0] : found[1];
  const gaps = most
    .slice(1)
    .map((v, i) => v - most[i])
    .sort((p, q) => p - q);
  const step = gaps[gaps.length >> 1];
  for (const axis of [0, 1] as const) {
    const hits = found[axis],
      len = axis === 0 ? W : H;
    if (!step || !hits.length) continue;
    // The phase most hits agree on (a stray hit doesn't move it).
    const agree = (ph: number) => hits.filter((h) => Math.abs(((h - ph + step / 2) % step) - step / 2) <= K(3)).length;
    const phase = hits.map((h) => h % step).reduce((b, ph) => (agree(ph) > agree(b) ? ph : b), hits[0] % step);
    for (let a = phase; a < len; a += step) lines.push({ axis, at: a });
    log("grid", axis ? "rows" : "columns", hits.join(" "), "step", step, "phase", phase);
  }
  for (const { axis, at } of lines)
    for (let o = -K(3); o <= K(3); o++) {
      const a = at + o;
      if (axis === 0) {
        if (a >= 0 && a < W) for (let y = 0; y < H; y++) removed[y * W + a] = notHighway[y * W + a] = 1;
      } else if (a >= 0 && a < H) {
        removed.fill(1, a * W, a * W + W);
        notHighway.fill(1, a * W, a * W + W);
      }
    }
}

// --- Centre lines ----------------------------------------------------------------------------
// Roads: road and highway colours that weren't masked, with one pixel of closing to mend antialiasing.
const urban = density(
  mask((c) => c === CITY || c === BUILDING),
  K(12),
  0.3,
);
// Near highway white: a divided highway's centre line can run down its grey median.
const hwyNear = dilate(
  mask((c) => c === HIGHWAY),
  W,
  H,
  K(2),
);
const widthD = distance(white, W, H);
let roadMask: Mask = new Uint8Array(N);
for (let i = 0; i < N; i++) roadMask[i] = white[i] && !removed[i] ? 1 : 0;
roadMask = close(roadMask, W, H, 1);
// Highways on their own, from paper-white lanes: the lanes of one carriageway merge into one stroke,
// and a highway runs on under the cream labels that cut the streets. Streets are what's left.
let hwyMask: Mask = new Uint8Array(N);
for (let i = 0; i < N; i++) hwyMask[i] = paper[i] && !notHighway[i] ? 1 : 0;
hwyMask = close(hwyMask, W, H, K(1.5));
const hwyArea = hwyMask.slice();
{
  const keepOut = dilate(hwyMask, W, H, K(1));
  for (let i = 0; i < N; i++) if (keepOut[i]) roadMask[i] = 0;
}
log("road mask");
// DEBUG_CROP=left,top,width,height writes the masks there, for checking what was taken out.
if (process.env.DEBUG_CROP) {
  const [l, tp, w, h] = process.env.DEBUG_CROP.split(",").map(Number);
  const img = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (tp + y) * W + l + x,
        o = (y * w + x) * 3;
      img[o] = roadMask[i] ? 255 : hwyMask[i] ? 200 : 0;
      img[o + 1] = removed[i] ? 160 : 0;
      img[o + 2] = white[i] ? 120 : 0;
    }
  await sharp(img, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toFile(`${outDir}/debug.png`);
}
const roadVotes = (pts: number[]) => {
  let hw = 0,
    wide = 0,
    town = 0;
  for (const i of pts) {
    if (hwyNear[i]) hw++;
    if (widthD[i] >= K(1.4)) wide++;
    if (urban[i]) town++;
  }
  return [hw, wide, town, pts.length];
};
// The poster barely draws main roads wider than streets, so a main road is a long through road
// (a continuous stroke across many junctions), or a shorter one drawn clearly wide.
const roadKind = ([hw, wide, town, n]: number[]) =>
  hw > 0.6 * n ? "highway" : n > K(110) || (wide > 0.6 * n && n > K(40)) ? "main" : town > 0.5 * n ? "street" : "minor";
const roadArea = roadMask.slice(); // trace() thins the mask in place
const roads = trace(roadMask, W, H, roadVotes, K(7));
for (const l of roads) l.kind = roadKind(l.votes);
for (const l of roads) if (l.kind === "highway") l.kind = "main"; // highways come from their own pass
const highways = trace(hwyMask, W, H, (pts) => [pts.length], K(6)).filter((l) => l.votes[0] > K(12)); // ramps stay; paper-white specks go
for (const l of highways) l.kind = "highway";
log("highways", highways.length);
log("roads", roads.length);

let railMask: Mask = mask((c) => c === RAIL);
for (let i = 0; i < N; i++) if (removed[i]) railMask[i] = 0;
railMask = close(railMask, W, H, 1);
const rails = trace(railMask, W, H, (pts) => [pts.length], K(10));
for (const l of rails) l.kind = "rail";
log("rails", rails.length);

// --- Gaps under labels -----------------------------------------------------------------------
// Two loose ends facing each other across a short gap are one road broken by a label or the grid.
function bridge(lines: Line[], reach: number): Line[] {
  type End = { l: Line; at: 0 | 1; p: [number, number]; d: [number, number] };
  const ends: End[] = [];
  for (const l of lines)
    for (const at of [0, 1] as const) {
      if (!l.free[at] || l.px.length < 4) continue;
      const pts = at === 0 ? l.px : [...l.px].reverse();
      const p = pts[0],
        q = pts[Math.min(pts.length - 1, 8)];
      const dl = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
      ends.push({ l, at, p, d: [(p[0] - q[0]) / dl, (p[1] - q[1]) / dl] });
    }
  const cell = (x: number) => Math.floor(x / reach);
  const grid = new Map<string, End[]>();
  for (const e of ends) {
    const k = `${cell(e.p[0])},${cell(e.p[1])}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(e);
  }
  const used = new Set<End>(),
    added: Line[] = [];
  for (const e of ends) {
    if (used.has(e)) continue;
    let best: End | undefined,
      bd = reach;
    for (let gx = -1; gx <= 1; gx++)
      for (let gy = -1; gy <= 1; gy++)
        for (const f of grid.get(`${cell(e.p[0]) + gx},${cell(e.p[1]) + gy}`) ?? []) {
          if (f === e || f.l === e.l || used.has(f)) continue;
          const vx = f.p[0] - e.p[0],
            vy = f.p[1] - e.p[1],
            dist = Math.hypot(vx, vy);
          if (dist >= bd || dist < 1) continue;
          const ux = vx / dist,
            uy = vy / dist;
          // Both ends point along the gap, at each other.
          if (e.d[0] * ux + e.d[1] * uy > 0.85 && -(f.d[0] * ux + f.d[1] * uy) > 0.85) {
            best = f;
            bd = dist;
          }
        }
    if (!best) continue;
    used.add(e);
    used.add(best);
    e.l.free[e.at] = false;
    best.l.free[best.at] = false;
    added.push({
      px: [e.p, best.p],
      kind: e.l.kind === best.l.kind ? e.l.kind : "minor",
      free: [false, false],
      nodes: [0, 0],
      votes: [],
    });
  }
  return added;
}

/**
 * A road that stops where a label, shield or the grid was taken out carries on underneath it: walk
 * straight on from the loose end through the taken-out area, and if a road is met on the far side
 * within `reach`, join it.
 */
function extend(lines: Line[], area: Mask, reach: number): Line[] {
  const added: Line[] = [];
  for (const l of lines)
    for (const at of [0, 1] as const) {
      if (!l.free[at] || l.px.length < 6) continue;
      const pts = at === 0 ? l.px : [...l.px].reverse();
      const p = pts[0],
        q = pts[Math.min(pts.length - 1, 10)];
      const len = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (len < 5) continue;
      const dx = (p[0] - q[0]) / len,
        dy = (p[1] - q[1]) / len;
      let hit: [number, number] | undefined,
        inside = 0;
      for (let s = 3; s <= reach; s++) {
        const x = Math.round(p[0] + dx * s),
          y = Math.round(p[1] + dy * s);
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        const i = y * W + x;
        if (bigLetters[i]) break;
        if (removed[i]) {
          inside++;
          continue;
        }
        if (area[i]) {
          if (inside > K(2)) hit = [x, y];
          break;
        }
        if (s > K(3)) break; // left the taken-out area without meeting a road
      }
      if (!hit) continue;
      l.free[at] = false;
      added.push({ px: [p, hit], kind: l.kind, free: [false, false], nodes: [0, 0], votes: [] });
    }
  return added;
}
highways.push(...bridge(highways, K(100))); // under a shield
highways.push(...extend(highways, hwyArea, K(190)));
roads.push(...bridge(roads, K(30)));
roads.push(...extend(roads, roadArea, K(110)));
roads.push(...highways);

// --- Correcting an older road set ---------------------------------------------------------------
// The tracing above breaks roads wherever the poster's drawing does (labels, shields, faint streets),
// so with an older road set (the community network the map used before) that network is the base and
// the poster corrects it:
//   - every road, highways too, is walked point by point: where the poster shows road colour under it, it is
//     confirmed; under a label, shield or county name the poster can't say, so it stays; where the
//     poster shows open ground for more than a map unit, that stretch goes;
//   - the poster's own highways, and traced roads longer than a few map units, are then added wherever
//     the older network has nothing near (short traced pieces are mostly lettering and drawing noise).
if (fillPath) {
  type FC = { features: { properties: { kind: string }; geometry: { coordinates: [number, number][] } }[] };
  const old = JSON.parse(readFileSync(fillPath, "utf8")) as FC;
  const toPx = ([u, v]: [number, number]): [number, number] => [fit.sx * u + fit.tx, fit.sy * v + fit.ty];
  const unit = fit.sx; // px per map unit
  const apron = density(white, K(8), 0.6); // wide light areas: road colour there says nothing
  const at = (x: number, y: number) => Math.min(N - 1, Math.max(0, Math.round(y) * W + Math.round(x)));
  /** 1: road colour near, 0: the poster can't tell (label, shield), -1: open ground or off the map. */
  const status = (x: number, y: number, reach: number) => {
    let hidden = false;
    for (let dy = -reach; dy <= reach; dy++)
      for (let dx = -reach; dx <= reach; dx++) {
        const xx = Math.round(x) + dx,
          yy = Math.round(y) + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) return -1;
        const i = yy * W + xx;
        if (outside[i] || runways[i] || apron[i]) return -1;
        if (white[i]) return 1;
        if (removed[i] || bigLetters[i] || labelPx[i]) hidden = true;
      }
    return hidden ? 0 : -1;
  };
  const along = (c: [number, number][], step: number) => {
    const pts: [number, number][] = [];
    for (let i = 1; i < c.length; i++) {
      const p = c[i - 1],
        q = c[i],
        n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
      for (let k = i === 1 ? 0 : 1; k <= n; k++)
        pts.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
    }
    return pts;
  };
  const length = (p: [number, number][]) =>
    p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
  const traced = roads.splice(0);
  // Highways come from the poster first: it draws them as solid white lanes, bridges and causeways
  // over water included. Older highways only fill what the poster can't show (under a shield or label).
  // Short white loops away from any older highway are racetracks, quarry and yard tracks, not highways.
  const oldHighway = new Uint8Array(N);
  for (const f of old.features)
    if (f.properties.kind === "highway")
      for (const [x, y] of along(f.geometry.coordinates.map(toPx), 4)) {
        const r = Math.round(unit * 1.5);
        for (let dy = -r; dy <= r; dy += 3)
          for (let dx = -r; dx <= r; dx += 3) {
            const xx = Math.round(x) + dx,
              yy = Math.round(y) + dy;
            if (xx >= 0 && yy >= 0 && xx < W && yy < H) oldHighway[yy * W + xx] = 1;
          }
      }
  const base: Line[] = traced.filter(
    (l) => l.kind === "highway" && (length(l.px) > unit * 6 || l.px.some(([x, y]) => oldHighway[at(x, y)])),
  );
  const paint = (lines: Line[], radius: number) => {
    const m = new Uint8Array(N);
    for (const l of lines)
      for (const [x, y] of along(l.px, 3))
        for (let dy = -radius; dy <= radius; dy += 2)
          for (let dx = -radius; dx <= radius; dx += 2) {
            const xx = Math.round(x) + dx,
              yy = Math.round(y) + dy;
            if (xx >= 0 && yy >= 0 && xx < W && yy < H) m[yy * W + xx] = 1;
          }
    return m;
  };
  const posterHighway = paint(base, Math.round(unit * 1.2));
  let dropped = 0;
  for (const f of old.features) {
    const isHighway = f.properties.kind === "highway";
    // Older highways can sit a few px off the poster's; a wider look keeps them whole.
    const reach = isHighway ? K(6) : K(2.5);
    const pts = along(f.geometry.coordinates.map(toPx), 4);
    let run: [number, number][] = [],
      confirmed = 0,
      bad: [number, number][] = [];
    const flush = () => {
      if (run.length > 1 && length(run) > unit && confirmed > 0.4 * run.length)
        base.push({ px: run, kind: f.properties.kind, free: [false, false], nodes: [0, 0], votes: [] });
      else if (run.length > 1) dropped++;
      run = [];
      confirmed = 0;
    };
    for (const p of pts) {
      if (isHighway && posterHighway[at(p[0], p[1])]) {
        flush(); // the poster's own highway is here
        bad = [];
        continue;
      }
      const s = status(p[0], p[1], reach);
      if (s < 0) {
        bad.push(p);
        if (length(bad) > unit) {
          flush(); // a long stretch over open ground: not a road
          continue;
        }
      } else {
        if (bad.length && length(bad) <= unit) run.push(...bad); // a short gap is drawing noise
        bad = [];
        if (s > 0) confirmed++;
      }
      if (s >= 0) run.push(p);
    }
    flush();
  }
  // Other traced roads where the network so far has nothing within about a map unit.
  const taken = paint(base, Math.round(unit * 0.8));
  let added = 0;
  for (const l of traced) {
    if (l.kind === "highway") continue; // already in
    let run: [number, number][] = [];
    const flush = () => {
      if (run.length > 1 && length(run) > unit * (l.kind === "highway" ? 1.2 : 3)) {
        base.push({ ...l, px: run, free: [false, false] });
        added++;
      }
      run = [];
    };
    for (const p of along(l.px, 3)) {
      const i = at(p[0], p[1]);
      if (i >= 0 && i < N && !taken[i] && !apron[i] && !runways[i]) run.push(p);
      else flush();
    }
    flush();
  }
  roads.push(...base);
  log("older network corrected:", dropped, "stretches dropped; traced roads added:", added, "; total", base.length);
}
rails.push(...bridge(rails, K(40)));
log("bridged");

// --- Map units -------------------------------------------------------------------------------
/** Douglas-Peucker, in pixels. */
const toUnits = ([x, y]: [number, number]) => [
  +((x - fit.tx) / fit.sx).toFixed(3),
  +((y - fit.ty) / fit.sy).toFixed(3),
];
const WIDTH: Record<string, number> = { highway: 0.5, main: 0.62, street: 0.42, minor: 0.3, rail: 0.2 };
const features = (lines: Line[]) =>
  lines.map((l) => ({
    type: "Feature",
    properties: { kind: l.kind, width: WIDTH[l.kind], caps: [true, true] },
    geometry: { type: "LineString", coordinates: smooth(smooth(simplify(l.px, 0.8))).map(toUnits) },
  }));
writeFileSync(`${outDir}/roads.geojson`, JSON.stringify({ type: "FeatureCollection", features: features(roads) }));
writeFileSync(`${outDir}/rails.geojson`, JSON.stringify({ type: "FeatureCollection", features: features(rails) }));
// The published data (public/data/roads.json, rails.json): kind only, two decimals.
const published = (lines: Line[], rail: boolean) =>
  JSON.stringify({
    type: "FeatureCollection",
    features: lines.map((l) => ({
      type: "Feature",
      properties: rail ? {} : { kind: l.kind },
      geometry: {
        type: "LineString",
        coordinates: smooth(smooth(simplify(l.px, 0.8)))
          .map(toUnits)
          .map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]),
      },
    })),
  });
writeFileSync(`${outDir}/roads.json`, published(roads, false));
writeFileSync(`${outDir}/rails.json`, published(rails, true));
// DEBUG_MISSED=1 writes <out>/missed.png: poster road pixels (outside lettering, shields, runways and
// the grid) with no traced line within a few px, in red, over a faded poster.
if (process.env.DEBUG_MISSED) {
  const all = [...roads, ...rails];
  const d = all
    .map(
      (l) =>
        "M" +
        smooth(smooth(simplify(l.px, 0.8)))
          .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
          .join("L"),
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><path d="${d}" stroke="#fff" stroke-width="${2 * K(3) + 1}" fill="none" stroke-linecap="round"/></svg>`;
  const drawn = await sharp(Buffer.from(svg), { limitInputPixels: false }).greyscale().raw().toBuffer();
  const img = Buffer.alloc(N * 3);
  let road = 0,
    missed = 0;
  for (let i = 0; i < N; i++) {
    const g = (P[i * 3] + P[i * 3 + 1] + P[i * 3 + 2]) / 9 + 150;
    img[i * 3] = img[i * 3 + 1] = img[i * 3 + 2] = g;
    if (white[i] && !notHighway[i]) {
      road++;
      if (drawn[i] < 128) {
        missed++;
        img[i * 3] = 230;
        img[i * 3 + 1] = img[i * 3 + 2] = 20;
      }
    }
  }
  log("road pixels", road, "missed", missed, `(${((missed / road) * 100).toFixed(1)}%)`);
  await sharp(img, { raw: { width: W, height: H, channels: 3 }, limitInputPixels: false })
    .png()
    .toFile(`${outDir}/missed.png`);
}
const count: Record<string, number> = {};
for (const l of roads) count[l.kind] = (count[l.kind] ?? 0) + 1;
log("wrote", count, "rails", rails.length);
