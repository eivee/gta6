/**
 * Packs each base map into one PMTiles file, offline/leonida-<style>.pmtiles, for mobile apps: MapLibre
 * Native reads it over HTTP range requests or from a file on the device (docs/mobile.md). The tiles in
 * public/ use this repo's own folder names (coords.ts), which no standard XYZ URL can address; inside
 * the archive they sit at plain Web Mercator z/x/y, the same grid the website asks MapLibre for.
 *
 * The files are too big for the Pages site, so .github/workflows/tiles.yml publishes them as assets of
 * the `tiles` release whenever the tiles change. Locally:
 *
 *   node scripts/build-pmtiles.ts
 */
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, writeSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { OFFSET, TILES, unitsToLngLat } from "../src/coords.ts";

/** Folder level f, row ty, column tx (public/tiles/<style>/f/f,ty,tx.webp) to Web Mercator z/x/y. */
export function folderToZxy(f: number, ty: number, tx: number) {
  const shift = (OFFSET / 1024) * 4 * 2 ** f;
  return { z: f + 5, x: tx + shift, y: ty + shift };
}

/** PMTiles v3 tile id: the tiles of every lower zoom, then the Hilbert index of x, y at zoom z. */
export function tileId(z: number, x: number, y: number) {
  const n = 2 ** z;
  let d = 0;
  for (let s = n / 2; s >= 1; s /= 2) {
    const rx = (x & s) > 0 ? 1 : 0,
      ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) [x, y] = [n - 1 - x, n - 1 - y];
      [x, y] = [y, x];
    }
  }
  return (4 ** z - 1) / 3 + d;
}

type Entry = { tileId: number; offset: number; length: number; runLength: number };

const varints = (values: number[]) => {
  const out: number[] = [];
  for (let v of values) {
    while (v >= 0x80) {
      out.push((v % 0x80) | 0x80);
      v = Math.floor(v / 0x80);
    }
    out.push(v);
  }
  return out;
};

/** A directory in the PMTiles v3 layout, gzipped. */
export function encodeDirectory(entries: Entry[]) {
  let last = 0;
  const ids = entries.map((e) => {
    const delta = e.tileId - last;
    last = e.tileId;
    return delta;
  });
  const offsets = entries.map((e, i) => {
    const prev = entries[i - 1];
    return i > 0 && e.offset === prev.offset + prev.length ? 0 : e.offset + 1;
  });
  return gzipSync(
    Buffer.from(
      varints([
        entries.length,
        ...ids,
        ...entries.map((e) => e.runLength),
        ...entries.map((e) => e.length),
        ...offsets,
      ]),
    ),
  );
}

/** The root directory, and the leaf directories when every entry won't fit in the first 16 KiB. */
function directories(entries: Entry[]) {
  const root = encodeDirectory(entries);
  if (127 + root.length <= 16384) return { root, leaves: Buffer.alloc(0) };
  for (let size = 4096; ; size *= 2) {
    const leaves: Buffer[] = [],
      rootEntries: Entry[] = [];
    let offset = 0;
    for (let i = 0; i < entries.length; i += size) {
      const leaf = encodeDirectory(entries.slice(i, i + size));
      rootEntries.push({ tileId: entries[i].tileId, offset, length: leaf.length, runLength: 0 });
      leaves.push(leaf);
      offset += leaf.length;
    }
    const root = encodeDirectory(rootEntries);
    if (127 + root.length <= 16384) return { root, leaves: Buffer.concat(leaves) };
  }
}

/** Writes one WebP raster archive from `tiles` (any order), sharing the bytes of identical tiles. */
export function writePmtiles(path: string, tiles: { z: number; x: number; y: number; file: string }[], meta: object) {
  const sorted = tiles.map((t) => ({ ...t, id: tileId(t.z, t.x, t.y) })).sort((a, b) => a.id - b.id);
  const seen = new Map<string, { offset: number; length: number }>();
  const data: Buffer[] = [];
  const entries: Entry[] = [];
  let dataLength = 0;
  for (const t of sorted) {
    const bytes = readFileSync(t.file);
    const hash = createHash("sha256").update(bytes).digest("hex");
    let at = seen.get(hash);
    if (!at) {
      at = { offset: dataLength, length: bytes.length };
      seen.set(hash, at);
      data.push(bytes);
      dataLength += bytes.length;
    }
    const prev = entries.at(-1);
    // Neighbouring ids with the same bytes (open sea) are one entry with a longer run.
    if (prev && prev.offset === at.offset && prev.tileId + prev.runLength === t.id) prev.runLength++;
    else entries.push({ tileId: t.id, offset: at.offset, length: at.length, runLength: 1 });
  }

  const { root, leaves } = directories(entries);
  const metadata = gzipSync(Buffer.from(JSON.stringify(meta)));
  const zooms = sorted.map((t) => t.z);
  const min = unitsToLngLat(TILES.minX, TILES.maxY),
    max = unitsToLngLat(TILES.maxX, TILES.minY),
    centre = unitsToLngLat((TILES.minX + TILES.maxX) / 2, (TILES.minY + TILES.maxY) / 2);

  const header = Buffer.alloc(127);
  header.write("PMTiles", 0, "ascii");
  header.writeUInt8(3, 7);
  const rootOffset = 127,
    metaOffset = rootOffset + root.length,
    leafOffset = metaOffset + metadata.length,
    dataOffset = leafOffset + leaves.length;
  [
    rootOffset,
    root.length,
    metaOffset,
    metadata.length,
    leafOffset,
    leaves.length,
    dataOffset,
    dataLength,
    sorted.length, // addressed tiles
    entries.length,
    seen.size, // distinct tile contents
  ].forEach((v, i) => header.writeBigUInt64LE(BigInt(v), 8 + i * 8));
  header.writeUInt8(1, 96); // clustered: tile data is in tile id order
  header.writeUInt8(2, 97); // directories and metadata are gzipped
  header.writeUInt8(1, 98); // tiles are stored as is
  header.writeUInt8(4, 99); // WebP
  header.writeUInt8(Math.min(...zooms), 100);
  header.writeUInt8(Math.max(...zooms), 101);
  const e7 = (v: number) => Math.round(v * 1e7);
  header.writeInt32LE(e7(min.lng), 102);
  header.writeInt32LE(e7(min.lat), 106);
  header.writeInt32LE(e7(max.lng), 110);
  header.writeInt32LE(e7(max.lat), 114);
  header.writeUInt8(Math.min(...zooms) + 2, 118);
  header.writeInt32LE(e7(centre.lng), 119);
  header.writeInt32LE(e7(centre.lat), 123);

  const fd = openSync(path, "w");
  for (const part of [header, root, metadata, leaves, ...data]) writeSync(fd, part);
  closeSync(fd);
  return { tiles: sorted.length, entries: entries.length, distinct: seen.size, bytes: dataOffset + dataLength };
}

/** Every tile of one base map, at its Web Mercator z/x/y. Levels below 0 live in public/tiles-low/. */
export function listTiles(style: string) {
  const out: { z: number; x: number; y: number; file: string }[] = [];
  for (const root of ["public/tiles-low", "public/tiles"]) {
    for (const level of readdirSync(`${root}/${style}`).filter((d) => /^-?\d+$/.test(d))) {
      for (const name of readdirSync(`${root}/${style}/${level}`)) {
        const m = /^(-?\d+),(\d+),(\d+)\.webp$/.exec(name);
        if (m) out.push({ ...folderToZxy(+m[1], +m[2], +m[3]), file: `${root}/${style}/${level}/${name}` });
      }
    }
  }
  return out;
}

if (import.meta.main) {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? "fbritoferreira/gta6").split("/");
  mkdirSync("offline", { recursive: true });
  for (const style of readdirSync("public/tiles").filter((s) => !s.startsWith("."))) {
    const r = writePmtiles(`offline/leonida-${style}.pmtiles`, listTiles(style), {
      name: `Open GTA 6 Map: Leonida (${style})`,
      attribution: `Open GTA 6 Map (CC BY 4.0), https://github.com/${owner}/${repo}`,
      type: "baselayer",
      tileSize: 512,
    });
    console.log(
      `offline/leonida-${style}.pmtiles: ${r.tiles} tiles, ${r.distinct} distinct, ${(r.bytes / 1e6).toFixed(1)} MB`,
    );
  }
}
