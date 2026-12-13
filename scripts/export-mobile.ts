/**
 * Writes dist/mobile/: what a mobile app needs to show the map with MapLibre Native (docs/mobile.md).
 *
 *   style-night.json, style-day.json  MapLibre styles: base map, district outlines and pins
 *   geojson/all.geojson                every location and place as longitude/latitude points
 *   geojson/<kind>.geojson             the same, one file per category
 *   geojson/districts.geojson          district outlines
 *   sprite.png/.json, sprite@2x.*      the pin images, as MapLibre sprites
 *   version.json                       a hash per data file, to fetch only what changed
 *
 * The base map comes from the PMTiles files of the `tiles` release (scripts/build-pmtiles.ts), as
 * MapLibre Native needs absolute URLs. Runs as part of `pnpm build`, after the site itself is built.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { TILES, unitsToLngLat } from "../src/coords.ts";
import { pinFor, usualKinds } from "../src/data.ts";
import { districtAt, type Outline } from "../src/geo.ts";
import { mergePlaces } from "../src/merge.ts";

type Kind = { key: string; name: string; colour: string; group: string };
type Spot = {
  id: string;
  kind: string;
  x: number;
  y: number;
  name: string;
  type?: string;
  description?: string;
  screenshot?: string | null;
  edition?: string;
  area?: string;
  real_life?: string;
};

// The sea at the tiles' edge, so the map doesn't end in a hard line where the tiles stop.
const BACKGROUND: Record<string, string> = { night: "#09182c", day: "#045990" };
// The website stops clustering at this zoom (map.ts CLUSTER_BELOW); below it pins would bury the map.
const PINS_FROM = 7;
const PIN = { width: 28, height: 32 }; // icons/pins/*.webp are drawn at twice this
const lngLat = (x: number, y: number) => {
  const p = unitsToLngLat(x, y);
  return [+p.lng.toFixed(6), +p.lat.toFixed(6)];
};
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex").slice(0, 16);

export function toFeature(
  it: Spot & { pin: string | null },
  kind: Kind,
  district: string | undefined,
  siteUrl: string,
): GeoJSON.Feature<GeoJSON.Point> {
  return {
    type: "Feature",
    id: it.id,
    geometry: { type: "Point", coordinates: lngLat(it.x, it.y) },
    properties: {
      id: it.id,
      kind: it.kind,
      group: kind.group,
      colour: kind.colour,
      name: it.name,
      type: it.type ?? null,
      description: it.description || null,
      screenshot: it.screenshot ? `${siteUrl}/${it.screenshot}` : null,
      pin: it.pin,
      district: district ?? null,
      edition: it.edition ?? null,
      real_life: it.real_life ?? null,
      x: it.x,
      y: it.y,
      url: `${siteUrl}/?id=${encodeURIComponent(it.id)}`,
    },
  };
}

export function buildStyle(style: string, siteUrl: string, tilesUrl: string, attribution: string) {
  const centre = lngLat((TILES.minX + TILES.maxX) / 2, (TILES.minY + TILES.maxY) / 2);
  return {
    version: 8,
    name: `Open GTA 6 Map (${style})`,
    center: centre,
    zoom: 4,
    sprite: `${siteUrl}/mobile/sprite`,
    sources: {
      base: { type: "raster", url: `pmtiles://${tilesUrl}`, tileSize: 512, attribution },
      districts: { type: "geojson", data: `${siteUrl}/mobile/geojson/districts.geojson` },
      locations: { type: "geojson", data: `${siteUrl}/mobile/geojson/all.geojson` },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": BACKGROUND[style] } },
      { id: "base", type: "raster", source: "base" },
      {
        id: "district-line",
        type: "line",
        source: "districts",
        paint: { "line-color": "#F5EFE6", "line-width": 1.5, "line-dasharray": [3, 4], "line-opacity": 0.5 },
      },
      // Places (shops, bars, bus stops...) are off by default on the website too: drop the group test to show them.
      // Zoomed out, every location is a small dot in its category's colour; from PINS_FROM on, a pin where
      // there is one. Locations without a pin keep the dot, a little bigger.
      {
        id: "dots",
        type: "circle",
        source: "locations",
        filter: [
          "all",
          ["!=", ["get", "group"], "Places"],
          ["any", ["<", ["zoom"], PINS_FROM], ["!", ["to-boolean", ["get", "pin"]]]],
        ],
        paint: {
          "circle-radius": ["step", ["zoom"], 2.5, PINS_FROM, 6],
          "circle-color": ["get", "colour"],
          "circle-stroke-color": "#0b1220",
          "circle-stroke-width": ["step", ["zoom"], 0.5, PINS_FROM, 1.5],
        },
      },
      {
        id: "pins",
        type: "symbol",
        source: "locations",
        minzoom: PINS_FROM,
        filter: ["all", ["!=", ["get", "group"], "Places"], ["to-boolean", ["get", "pin"]]],
        layout: {
          "icon-image": ["get", "pin"],
          "icon-anchor": "bottom",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
      },
    ],
  };
}

/** The pins packed into one image, at `scale` (1 or 2), with the JSON that says where each sits. */
export async function buildSprite(names: string[], scale: number) {
  const w = PIN.width * scale,
    h = PIN.height * scale,
    cols = 10;
  const index: Record<string, { x: number; y: number; width: number; height: number; pixelRatio: number }> = {};
  const parts = await Promise.all(
    names.map(async (name, i) => {
      const x = (i % cols) * w,
        y = Math.floor(i / cols) * h;
      index[name] = { x, y, width: w, height: h, pixelRatio: scale };
      const input = await sharp(`public/icons/pins/${name}.webp`)
        .resize(w, h, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      return { input, left: x, top: y };
    }),
  );
  const png = await sharp({
    create: {
      width: cols * w,
      height: Math.ceil(names.length / cols) * h,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(parts)
    .png()
    .toBuffer();
  return { png, json: JSON.stringify(index) };
}

/** Every file under `dir`, as paths relative to it. */
const walk = (dir: string, prefix = ""): string[] =>
  readdirSync(`${dir}/${prefix}`).flatMap((n) =>
    statSync(`${dir}/${prefix}${n}`).isDirectory() ? walk(dir, `${prefix}${n}/`) : [`${prefix}${n}`],
  );

if (import.meta.main) {
  const read = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? "fbritoferreira/gta6").split("/");
  const siteUrl = `https://${owner.toLowerCase()}.github.io/${repo}`;
  const repoUrl = `https://github.com/${owner}/${repo}`;
  const attribution = `<a href="${repoUrl}">Open GTA 6 Map</a> (CC BY 4.0)`;
  const out = "dist/mobile";
  mkdirSync(`${out}/geojson`, { recursive: true });

  const kinds = new Map(read<{ kinds: Kind[] }>("public/data/categories.json").kinds.map((k) => [k.key, k]));
  const districts = read<Outline[]>("public/data/districts.json");
  const pinNames = read<string[]>("public/icons/pins/index.json");
  const { items } = mergePlaces(read<Spot[]>("public/data/locations.json"), read<Spot[]>("public/data/places.json"));
  const known = items.filter((it) => kinds.has(it.kind));
  const usual = usualKinds(known);
  const features = known.map((it) =>
    toFeature(
      { ...it, pin: pinFor(it, new Set(pinNames), usual) },
      kinds.get(it.kind)!,
      districtAt(it.x, it.y, districts),
      siteUrl,
    ),
  );
  const collection = (fs: GeoJSON.Feature[]) => JSON.stringify({ type: "FeatureCollection", features: fs });
  writeFileSync(`${out}/geojson/all.geojson`, collection(features));
  for (const key of kinds.keys()) {
    const of = features.filter((f) => f.properties!.kind === key);
    if (of.length) writeFileSync(`${out}/geojson/${key}.geojson`, collection(of));
  }
  writeFileSync(
    `${out}/geojson/districts.geojson`,
    collection(
      districts.map((d) => ({
        type: "Feature",
        geometry: { type: "MultiPolygon", coordinates: d.rings.map((ring) => [ring.map(([x, y]) => lngLat(x, y))]) },
        properties: { name: d.name },
      })),
    ),
  );

  for (const scale of [1, 2]) {
    const { png, json } = await buildSprite(pinNames, scale);
    const suffix = scale === 2 ? "@2x" : "";
    writeFileSync(`${out}/sprite${suffix}.png`, png);
    writeFileSync(`${out}/sprite${suffix}.json`, json);
  }

  const styles = readdirSync("public/tiles").filter((s) => !s.startsWith("."));
  const tiles = Object.fromEntries(
    styles.map((style) => {
      const url = `${repoUrl}/releases/download/tiles/leonida-${style}.pmtiles`;
      writeFileSync(
        `${out}/style-${style}.json`,
        JSON.stringify(buildStyle(style, siteUrl, url, attribution), null, 2),
      );
      // Hash of the tile images the archive is built from: it changes when the archive does.
      const h = createHash("sha256");
      for (const root of ["public/tiles-low", "public/tiles"])
        for (const f of walk(`${root}/${style}`).sort()) h.update(f).update(readFileSync(`${root}/${style}/${f}`));
      return [style, { url, hash: h.digest("hex").slice(0, 16) }];
    }),
  );

  const files = Object.fromEntries(
    [
      ...walk("dist/data").map((f) => `data/${f}`),
      ...walk(out)
        .filter((f) => f !== "version.json")
        .map((f) => `mobile/${f}`),
    ]
      .sort()
      .map((f) => [f, hash(readFileSync(`dist/${f}`))]),
  );
  writeFileSync(
    `${out}/version.json`,
    JSON.stringify({ generated: new Date().toISOString(), tiles, files }, null, 2) + "\n",
  );
  console.log(`${out}: ${features.length} locations, ${styles.length} styles, ${pinNames.length} pins`);
}
