// Measure distance: a ruler button on the map. While it is on, clicks add points to a route and a line at
// the top of the map says how long it is. Draws its own source and layers, and knows nothing about pins.
import type { GeoJSONSource, LngLat, Map as GLMap } from "maplibre-gl";
import type * as GeoJSON from "geojson";
import { lngLatToUnits } from "./coords";
import { formatDistance, routeMetres } from "./geo";
import { lang, t } from "./i18n";

const SOURCE = "measure";
const COLOUR = "#3FE0D0";
const DARK = "#0F1D30";

export function createMeasure(map: GLMap, addControl: (button: HTMLButtonElement) => void) {
  let on = false;
  let points: LngLat[] = [];
  const host = map.getContainer();

  const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
  map.addSource(SOURCE, { type: "geojson", data: empty });
  const round = { "line-join": "round", "line-cap": "round" } as const;
  const isLine = ["==", ["geometry-type"], "LineString"] as ["==", ["geometry-type"], string];
  const isPoint = ["==", ["geometry-type"], "Point"] as ["==", ["geometry-type"], string];
  map.addLayer({
    id: "measure-casing",
    type: "line",
    source: SOURCE,
    filter: isLine,
    layout: round,
    paint: { "line-color": DARK, "line-width": 6, "line-opacity": 0.85 },
  });
  map.addLayer({
    id: "measure-line",
    type: "line",
    source: SOURCE,
    filter: isLine,
    layout: round,
    paint: { "line-color": COLOUR, "line-width": 3 },
  });
  map.addLayer({
    id: "measure-points",
    type: "circle",
    source: SOURCE,
    filter: isPoint,
    paint: { "circle-radius": 5, "circle-color": COLOUR, "circle-stroke-color": DARK, "circle-stroke-width": 2 },
  });

  const button = document.createElement("button");
  button.className = "ctl-measure";
  button.type = "button";
  button.title = t("measure");
  button.setAttribute("aria-label", t("measure"));
  button.setAttribute("aria-pressed", "false");
  button.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 16 16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2"/></svg>';
  addControl(button);

  const readout = document.createElement("div");
  readout.className = "measure-readout";
  readout.setAttribute("role", "status");
  host.append(readout);

  function draw() {
    const coordinates = points.map((p) => p.toArray());
    const features: GeoJSON.Feature[] = coordinates.map((c) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: c },
      properties: {},
    }));
    if (coordinates.length > 1)
      features.push({ type: "Feature", geometry: { type: "LineString", coordinates }, properties: {} });
    void map.getSource<GeoJSONSource>(SOURCE)!.setData({ type: "FeatureCollection", features });
    readout.textContent = !on
      ? ""
      : points.length < 2
        ? t("measureHint")
        : formatDistance(routeMetres(points.map(lngLatToUnits)), lang);
  }

  function set(next: boolean) {
    if (next === on) return;
    on = next;
    points = [];
    button.setAttribute("aria-pressed", String(on));
    host.classList.toggle("measuring", on);
    // Two quick points are two points, not a zoom.
    if (on) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
    draw();
  }

  button.onclick = () => set(!on);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") set(false);
  });

  return {
    active: () => on,
    add(point: LngLat) {
      points.push(point);
      draw();
    },
    stop: () => set(false),
  };
}
