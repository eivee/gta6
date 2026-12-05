// Centre lines from a road mask, shared by the road tracers (trace.ts: the poster; ingame.ts: the game map).
import { components, skeletonize, type Mask } from "./raster.ts";

/** A traced line: pixels, the junctions at its ends (0 = a loose end), and counts for picking its kind. */
export type Line = {
  px: [number, number][];
  kind: string;
  free: [boolean, boolean];
  nodes: [number, number];
  votes: number[];
};

export function trace(m: Mask, W: number, H: number, vote: (pts: number[]) => number[], spur: number): Line[] {
  const N = W * H;
  skeletonize(m, W);
  const nb = (i: number) =>
    m[i - W - 1] + m[i - W] + m[i - W + 1] + m[i - 1] + m[i + 1] + m[i + W - 1] + m[i + W] + m[i + W + 1];
  const junction = new Uint8Array(N);
  const pix: number[] = [];
  for (let i = W; i < N - W; i++)
    if (m[i]) {
      pix.push(i);
      if (nb(i) >= 3) junction[i] = 1;
    }
  const { lab: jl, n: jn } = components(junction, W, H);
  const cx = new Float64Array(jn + 1),
    cy = new Float64Array(jn + 1),
    cn = new Int32Array(jn + 1);
  for (const i of pix)
    if (jl[i]) {
      cx[jl[i]] += i % W;
      cy[jl[i]] += Math.floor(i / W);
      cn[jl[i]]++;
    }
  const node = (j: number): [number, number] => [cx[j] / cn[j], cy[j] / cn[j]];
  const seen = new Uint8Array(N);
  const OFF = [-W, 1, W, -1, -W - 1, -W + 1, W + 1, W - 1]; // 4-neighbours first
  const lines: Line[] = [];
  const walk = (start: number, from: number /* junction label or 0 */) => {
    const order = [start];
    seen[start] = 1;
    let cur = start,
      endNode = 0;
    for (;;) {
      let next = -1;
      for (const o of OFF) {
        const j = cur + o;
        if (!m[j]) continue;
        if (jl[j]) {
          if (jl[j] !== from || order.length > 2) {
            endNode = jl[j];
          }
          continue;
        }
        if (!seen[j]) {
          next = j;
          break;
        }
      }
      if (next < 0) break;
      seen[next] = 1;
      order.push(next);
      cur = next;
      endNode = 0;
    }
    const px: [number, number][] = order.map((i) => [i % W, Math.floor(i / W)]);
    if (from) px.unshift(node(from));
    if (endNode) px.push(node(endNode));
    lines.push({ px, kind: "", free: [!from, !endNode], nodes: [from, endNode], votes: vote(order) });
  };
  // From every junction, then from loose ends, then whatever is left (loops).
  for (const i of pix) {
    if (!jl[i]) continue;
    for (const o of OFF) {
      const j = i + o;
      if (m[j] && !jl[j] && !seen[j]) walk(j, jl[i]);
    }
  }
  for (const i of pix) if (!jl[i] && !seen[i] && nb(i) <= 1) walk(i, 0);
  for (const i of pix) if (!jl[i] && !seen[i]) walk(i, 0);
  // Junction pairs touching directly (no pixels between) still need a link.
  // Spurs: short lines with a loose end are skeleton noise from wide or ragged strokes.
  const len = (l: Line) =>
    l.px.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l.px[i - 1][0], p[1] - l.px[i - 1][1]) : 0), 0);
  return strokes(lines.filter((l) => !((l.free[0] || l.free[1]) && len(l) < spur) && len(l) > 1.5));
}

/**
 * Joins the junction-to-junction pieces into whole roads: at each junction, the two pieces that carry
 * on straightest are one road. A road's kind is then voted over its whole length, so a main road stays
 * a main road through every junction instead of flickering piece by piece.
 */
export function strokes(lines: Line[]): Line[] {
  type End = { i: number; end: 0 | 1 };
  const atNode = new Map<number, End[]>();
  lines.forEach((l, i) => {
    for (const end of [0, 1] as const) {
      const nd = l.nodes[end];
      if (!nd) continue;
      if (!atNode.has(nd)) atNode.set(nd, []);
      atNode.get(nd)!.push({ i, end });
    }
  });
  const away = ({ i, end }: End) => {
    const p = lines[i].px,
      a = end === 0 ? p[0] : p[p.length - 1],
      b = end === 0 ? p[Math.min(p.length - 1, 12)] : p[Math.max(0, p.length - 13)];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  };
  // A highway never runs on into a street: only pieces of the same class join (votes[0] / votes[3]
  // is the share of highway pixels; rails have one vote and always match).
  const isHwy = (i: number) => lines[i].votes.length > 1 && lines[i].votes[0] > 0.6 * lines[i].votes[3];
  const sameClass = (a: End, b: End) => isHwy(a.i) === isHwy(b.i);
  const partner = new Map<string, End>();
  const key = (e: End) => `${e.i}:${e.end}`;
  for (const ends of atNode.values()) {
    const pairs: [number, End, End][] = [];
    for (let a = 0; a < ends.length; a++)
      for (let b = a + 1; b < ends.length; b++) {
        if (ends[a].i === ends[b].i) continue;
        const da = away(ends[a]),
          db = away(ends[b]);
        pairs.push([da[0] * db[0] + da[1] * db[1], ends[a], ends[b]]);
      }
    pairs.sort((p, q) => p[0] - q[0]);
    for (const [dot, a, b] of pairs)
      // Two pieces meeting alone are one road whatever the bend (thinning leaves such corner nodes).
      if ((dot < -0.6 || ends.length === 2) && sameClass(a, b) && !partner.has(key(a)) && !partner.has(key(b))) {
        partner.set(key(a), b);
        partner.set(key(b), a);
      }
  }
  const used = new Uint8Array(lines.length),
    out: Line[] = [];
  const follow = (start: End) => {
    // Walk from `start` (the end we enter by) to the far end of the chain.
    const px: [number, number][] = [],
      votes = lines[start.i].votes.map(() => 0);
    let cur: End | undefined = start;
    const first = start;
    let last = start;
    while (cur && !used[cur.i]) {
      used[cur.i] = 1;
      const l = lines[cur.i],
        p = cur.end === 0 ? l.px : [...l.px].reverse();
      px.push(...(px.length ? p.slice(1) : p));
      l.votes.forEach((v, k) => (votes[k] += v));
      last = { i: cur.i, end: (1 - cur.end) as 0 | 1 };
      cur = partner.get(key(last));
    }
    const f = lines[first.i],
      e = lines[last.i];
    out.push({
      px,
      kind: "",
      votes,
      free: [f.free[first.end], e.free[last.end]],
      nodes: [f.nodes[first.end], e.nodes[last.end]],
    });
  };
  // Chains start at an end with no partner; whatever is left is a loop.
  lines.forEach((_, i) => {
    for (const end of [0, 1] as const) if (!used[i] && !partner.has(key({ i, end }))) follow({ i, end });
  });
  lines.forEach((_, i) => {
    if (!used[i]) follow({ i, end: 0 });
  });
  return out;
}

/** Douglas-Peucker: drops points within eps of the line through their neighbours. */
export function simplify(pts: [number, number][], eps: number): [number, number][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a],
      [bx, by] = pts[b];
    const dx = bx - ax,
      dy = by - ay,
      L = Math.hypot(dx, dy) || 1;
    let worst = -1,
      wd = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > wd) {
        wd = d;
        worst = i;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
/** One round of Chaikin corner cutting, ends kept: smooths the pixel staircase. */
export const smooth = (p: [number, number][]): [number, number][] =>
  p.length < 3
    ? p
    : [
        p[0],
        ...p
          .slice(0, -1)
          .flatMap((a, i): [number, number][] => {
            const b = p[i + 1];
            return [
              [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
              [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75],
            ];
          })
          .slice(1, -1),
        p[p.length - 1],
      ];
