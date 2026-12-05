/**
 * Draws traced lines over a crop of the poster, to check them by eye.
 *
 *   node scripts/roads/overlay.ts <poster.jpg> <fit.json> <lines.geojson> <out.png> <left> <top> <width> <height>
 */
import { readFileSync } from "node:fs";
import sharp from "sharp";

type Fit = { sx: number; sy: number; tx: number; ty: number };
type Lines = { features: { properties: { kind: string }; geometry: { coordinates: number[][] } }[] };

const [poster, fitPath, linesPath, out, ...box] = process.argv.slice(2);
const [left, top, width, height] = box.map(Number);
const fit = JSON.parse(readFileSync(fitPath, "utf8")) as Fit;
const lines = JSON.parse(readFileSync(linesPath, "utf8")) as Lines;
const COLOUR: Record<string, string> = {
  highway: "#ff2d55",
  main: "#ff9500",
  street: "#ffcc00",
  minor: "#34c759",
  rail: "#00e5ff",
};
const svgLines = lines.features
  .map((f) => {
    const pts = f.geometry.coordinates.map(([u, v]) => [fit.sx * u + fit.tx - left, fit.sy * v + fit.ty - top]);
    if (!pts.some(([x, y]) => x > -50 && y > -50 && x < width + 50 && y < height + 50)) return "";
    const points = pts.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ");
    return `<polyline points="${points}" stroke="${COLOUR[f.properties.kind] ?? "#0ff"}" stroke-width="2.5" fill="none" stroke-opacity="0.85"/>`;
  })
  .join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${svgLines}</svg>`;
await sharp(poster, { limitInputPixels: false })
  .toColourspace("srgb")
  .extract({ left, top, width, height })
  .composite([{ input: Buffer.from(svg) }])
  .png()
  .toFile(out);
