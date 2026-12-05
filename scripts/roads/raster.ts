// Small raster helpers on flat typed arrays (row-major, width w, height h), shared by the road tracer.

export type Mask = Uint8Array<ArrayBufferLike>;

/** Square dilation by r pixels (a max filter, done as two 1-D passes). */
export function dilate(m: Mask, w: number, h: number, r: number): Mask {
  if (r <= 0) return m.slice();
  const tmp = new Uint8Array(w * h),
    out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let last = -1e9; // last set pixel seen
    for (let x = 0; x < w; x++) {
      if (m[row + x]) last = x;
      if (x - last <= r) tmp[row + x] = 1;
    }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) {
      if (m[row + x]) last = x;
      if (last - x <= r) tmp[row + x] = 1;
    }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) {
      if (tmp[y * w + x]) last = y;
      if (y - last <= r) out[y * w + x] = 1;
    }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) {
      if (tmp[y * w + x]) last = y;
      if (last - y <= r) out[y * w + x] = 1;
    }
  }
  return out;
}

export function erode(m: Mask, w: number, h: number, r: number): Mask {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) inv[i] = m[i] ? 0 : 1;
  const d = dilate(inv, w, h, r);
  for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1;
  return d;
}

export const close = (m: Mask, w: number, h: number, r: number) => erode(dilate(m, w, h, r), w, h, r);

/** Chessboard distance to the nearest unset pixel, capped at 255. */
export function distance(m: Mask, w: number, h: number): Uint8Array {
  const d = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!m[i]) continue;
      let v = 255;
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[i - w] + 1);
        if (x > 0) v = Math.min(v, d[i - w - 1] + 1);
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + 1);
      }
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) v = 1;
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + 1);
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + 1);
        if (x > 0) v = Math.min(v, d[i + w - 1] + 1);
      }
      d[i] = v;
    }
  return d;
}

/** 8-connected components: a label per pixel (0 = background) and the count. */
export function components(m: Mask, w: number, h: number): { lab: Int32Array; n: number } {
  const lab = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let n = 0;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || lab[s]) continue;
    n++;
    let top = 0;
    stack[top++] = s;
    lab[s] = n;
    while (top) {
      const i = stack[--top],
        x = i % w,
        y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (m[j] && !lab[j]) {
            lab[j] = n;
            stack[top++] = j;
          }
        }
      }
    }
  }
  return { lab, n };
}

/** Zhang-Suen thinning, in place; the one-pixel border is left alone. */
export function skeletonize(m: Mask, w: number) {
  const del: number[] = [];
  let changed = true;
  // Candidate list: set pixels; shrinks as the strokes thin.
  let cand: number[] = [];
  for (let i = 0; i < m.length; i++) {
    const x = i % w;
    if (m[i] && x > 0 && x < w - 1 && i >= w && i < m.length - w) cand.push(i);
  }
  while (changed) {
    changed = false;
    for (const pass of [0, 1]) {
      del.length = 0;
      const next: number[] = [];
      for (const i of cand) {
        if (!m[i]) continue;
        const p2 = m[i - w],
          p3 = m[i - w + 1],
          p4 = m[i + 1],
          p5 = m[i + w + 1],
          p6 = m[i + w],
          p7 = m[i + w - 1],
          p8 = m[i - 1],
          p9 = m[i - w - 1];
        const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (b < 2 || b > 6) {
          if (b > 0) next.push(i);
          continue;
        }
        const a =
          +(!p2 && p3) +
          +(!p3 && p4) +
          +(!p4 && p5) +
          +(!p5 && p6) +
          +(!p6 && p7) +
          +(!p7 && p8) +
          +(!p8 && p9) +
          +(!p9 && p2);
        if (a !== 1) {
          next.push(i);
          continue;
        }
        if (pass === 0 ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0 : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0)
          del.push(i);
        else next.push(i);
      }
      for (const i of del) m[i] = 0;
      if (del.length) changed = true;
      cand = next;
    }
  }
}

/** Square max filter of radius r over a label image (each pixel takes a label found within r). */
export function maxFilter(lab: Int32Array, w: number, h: number, r: number): Int32Array {
  let cur = lab;
  for (const horizontal of [true, false]) {
    const next = new Int32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (let o = -r; o <= r; o++) {
          const xx = horizontal ? x + o : x,
            yy = horizontal ? y : y + o;
          if (xx >= 0 && xx < w && yy >= 0 && yy < h) {
            const c = cur[yy * w + xx];
            if (c > v) v = c;
          }
        }
        next[y * w + x] = v;
      }
    cur = next;
  }
  return cur;
}
