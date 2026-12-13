# Using the map in a mobile app

Everything here works with [MapLibre Native](https://maplibre.org/projects/native/) on Android and iOS,
and with the wrappers built on it (React Native, Flutter). You can show the whole map from one style URL,
keep it working offline, and update only the data that changed.

Credit "Open GTA 6 Map" with a link to <https://github.com/fbritoferreira/gta6> wherever the map shows.
The styles put this credit in the map's attribution; keep it visible. The data and images are
[CC BY 4.0](../LICENSE).

## What there is

| What                  | URL                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------- |
| Style, night base map | `https://fbritoferreira.github.io/gta6/mobile/style-night.json`                           |
| Style, day base map   | `https://fbritoferreira.github.io/gta6/mobile/style-day.json`                             |
| Base map, night       | `https://github.com/fbritoferreira/gta6/releases/download/tiles/leonida-night.pmtiles`    |
| Base map, day         | `https://github.com/fbritoferreira/gta6/releases/download/tiles/leonida-day.pmtiles`      |
| All locations         | `https://fbritoferreira.github.io/gta6/mobile/geojson/all.geojson`                        |
| One category          | `https://fbritoferreira.github.io/gta6/mobile/geojson/{kind}.geojson`                     |
| District outlines     | `https://fbritoferreira.github.io/gta6/mobile/geojson/districts.geojson`                  |
| Pin images (sprite)   | `https://fbritoferreira.github.io/gta6/mobile/sprite.png`, `.json`, `@2x.png`, `@2x.json` |
| What changed          | `https://fbritoferreira.github.io/gta6/mobile/version.json`                               |

- **Styles** are standard [MapLibre styles](https://maplibre.org/maplibre-style-spec/): the base map,
  district outlines, small dots in each category's colour when zoomed out, and pins from zoom 7. Places
  (shops, bars, bus stops) are hidden, as on the website. Edit the style's `filter`s to change that.
- **Base maps** are [PMTiles](https://docs.protomaps.com/pmtiles/) files, one per style (about 60 and
  75 MB). Each holds the WebP tiles for zooms 3 to 10. The map can read one over the network, fetching only
  the tiles it shows, or from a copy on the device. They are rebuilt and replaced whenever the tiles change.
  The URLs stay the same.
- **GeoJSON** points are in longitude and latitude, so any map library places them without conversion.
  Each feature carries `id`, `kind`, `group`, `colour`, `name`, `type`, `description`, `screenshot`
  (a full URL), `pin` (the sprite image name, or `null`), `district`, `edition` (`"ultimate"` or `null`),
  `real_life`, `x` and `y` (map units, as in `data/locations.json`), and `url` (the location on the website).
  `{kind}` is a key from [`data/categories.json`](../public/data/categories.json).
- **Sprites** hold every pin from `icons/pins/` as PNG, at 1x (28 by 32 px) and 2x.

### Needs

- MapLibre Native **Android 11.8.0** or later, **iOS 6.10.0** or later, for `pmtiles://` sources. Older
  versions open the style but show no base map.
- The tiles are WebP. iOS decodes WebP from **iOS 14**.
- The PMTiles files are GitHub release assets. They don't send CORS headers, so a web page can't read
  them; that doesn't matter to a native app. The website itself uses the tiles in
  [`public/tiles/`](../public/tiles) instead, see [Use the data](../README.md#use-the-data).

## Show the map

One line on every platform: open the style URL.

**Android (Kotlin)**

```kotlin
mapView.getMapAsync { map ->
    map.setStyle(Style.Builder().fromUri("https://fbritoferreira.github.io/gta6/mobile/style-night.json"))
}
```

**iOS (Swift)**

```swift
let url = URL(string: "https://fbritoferreira.github.io/gta6/mobile/style-night.json")
let mapView = MLNMapView(frame: view.bounds, styleURL: url)
view.addSubview(mapView)
```

**React Native** ([`@maplibre/maplibre-react-native`](https://github.com/maplibre/maplibre-react-native) v10)

```tsx
<MapView style={{ flex: 1 }} mapStyle="https://fbritoferreira.github.io/gta6/mobile/style-night.json" />
```

**Flutter** ([`maplibre_gl`](https://pub.dev/packages/maplibre_gl))

```dart
MapLibreMap(
  styleString: 'https://fbritoferreira.github.io/gta6/mobile/style-night.json',
  initialCameraPosition: const CameraPosition(target: LatLng(23.24, -23.2), zoom: 4),
)
```

The style starts centred on Leonida at zoom 4. Zooms 3 to 10 have their own tiles; past 10 the map
enlarges zoom 10. Keep `maxZoom` at about 11.

### Tapping a pin

Query the `pins` and `dots` layers at the tap point and read the feature's properties. For example, on
Android:

```kotlin
map.addOnMapClickListener { point ->
    val hit = map.queryRenderedFeatures(map.projection.toScreenLocation(point), "pins", "dots").firstOrNull()
    hit?.let { showSheet(it.getStringProperty("name"), it.getStringProperty("description"), it.getStringProperty("screenshot")) }
    hit != null
}
```

`description` may hold `; Label: value` parts (Take value, Security, Gang...); the website shows each as
a row. See [`src/facts.ts`](../src/facts.ts) for the labels.

### Filtering

Change the `filter` of the `pins` and `dots` layers, for example to show only collectible cards:

```json
["all", ["==", ["get", "kind"], "card"]]
```

Use `["!=", ["get", "edition"], "ultimate"]` to hide what only the Ultimate Edition has. To mark found
collectibles, keep the found ids in the app and use them in a filter, or set feature state by `id`.

## Work offline

Download what the style uses once, then point the style at the copies.

1. Download `leonida-night.pmtiles` (or day), `geojson/all.geojson`, `geojson/districts.geojson`,
   `sprite.png`, `sprite.json`, `sprite@2x.png` and `sprite@2x.json` into the app's files directory.
2. Download `style-night.json` and change these fields to the local files. Keep the `@2x` files next to
   the 1x ones with the same names; MapLibre adds `@2x` itself.

   ```json
   {
     "sprite": "file:///data/user/0/com.example/files/gta6/sprite",
     "sources": {
       "base": {
         "type": "raster",
         "url": "pmtiles://file:///data/user/0/com.example/files/gta6/leonida-night.pmtiles",
         "tileSize": 512
       },
       "districts": { "type": "geojson", "data": "file:///data/user/0/com.example/files/gta6/districts.geojson" },
       "locations": { "type": "geojson", "data": "file:///data/user/0/com.example/files/gta6/all.geojson" }
     }
   }
   ```

3. Load the edited style as JSON: `Style.Builder().fromJson(json)` on Android; on iOS write it to a file
   and pass its `file://` URL as `styleURL`.

`pmtiles://file://` is documented for
[Android](https://maplibre.org/maplibre-native/android/examples/data/PMTiles/) (an absolute path is
required, `pmtiles://` with a relative path fails). iOS shares the same core, so the same form should
work there, but test it on a device. MapLibre's offline packs don't cover PMTiles sources; the download
above replaces them. Bundling the file in the app is possible but makes the install 60 to 75 MB bigger.

## Keep the data current

[`version.json`](https://fbritoferreira.github.io/gta6/mobile/version.json) is small. Check it when the
app opens and download only what changed:

```json
{
  "generated": "2026-12-13T09:10:28.211Z",
  "tiles": {
    "night": { "url": "https://github.com/.../leonida-night.pmtiles", "hash": "ebb5535fe6738613" }
  },
  "files": {
    "data/locations.json": "0e9fb36ac993bc43",
    "mobile/geojson/all.geojson": "bc5105b12d9be042",
    "mobile/geojson/card.geojson": "..."
  }
}
```

Compare each hash with the one you saved. When it differs, download the file again. Paths are relative
to `https://fbritoferreira.github.io/gta6/`. The site also sends an `ETag`, so a request with
`If-None-Match` returns 304 when nothing changed. The site's cache time is 10 minutes.

The tiles hash changes when new tiles reach the website. The PMTiles files are rebuilt after that and can
take about ten minutes to follow, so wait a little before downloading them again.

Ids never change. A location that is removed (a duplicate, or not in the game) is listed with the reason in
[`data/removed.json`](https://fbritoferreira.github.io/gta6/data/removed.json). Use it to drop found
marks for ids that no longer exist.

## Open the website at a location

`https://fbritoferreira.github.io/gta6/?id=<id>` opens the map at one location; every GeoJSON feature has
it as `url`. The other parameters (`style`, `kinds`, `view`, `district`...) are in
[Embed the map](../README.md#embed-the-map).

## Coordinates

The data files use map units: a 1024-unit square, x to the east, y to the south. The GeoJSON files are
already converted. To convert yourself, as [`src/coords.ts`](../src/coords.ts) does:

```
lng = ((x + 3072) / 8192) * 360 - 180
lat = atan(sinh(pi * (1 - 2 * (y + 3072) / 8192))) * 180 / pi
```

From game coordinates `gx`, `gy`: `x = (gx + 16384) / 32`, `y = (16384 - gy) / 32`.

## Rebuilding

- `pnpm build` writes everything in `mobile/` into `dist/mobile/` ([`scripts/export-mobile.ts`](../scripts/export-mobile.ts)).
- `pnpm pmtiles` writes `offline/leonida-{night,day}.pmtiles` ([`scripts/build-pmtiles.ts`](../scripts/build-pmtiles.ts)).
  The [Tiles workflow](../.github/workflows/tiles.yml) runs it on `main` when the tiles change and
  uploads the files to the `tiles` release.
