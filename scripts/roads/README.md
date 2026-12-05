# Roads and railways

## Roads, from the in-game map

`roads.json` is traced from the in-game map tiles, the same tiles the base map is cut from
(`scripts/tiles/ingame.ts`). They line up with our grid exactly and carry no labels, so a colour test finds
the roads: light grey streets, cream highways.

```sh
node --max-old-space-size=12000 scripts/roads/ingame.ts <tiles>/day <out>   # about 10 s
cp <out>/roads.json public/data/ && cp <out>/roads.geojson scripts/tiles/roads_z5.geojson
node scripts/tiles/ingame.ts <tiles>/day && node scripts/build-low-tiles.ts   # day and night base map
```

It reads level 4 (16 px a map unit), takes out light areas wider than any road (runways, aprons, plazas)
and specks, thins the rest to centre lines and joins them into whole roads (`lines.ts`). A road is a
`highway` where it is mostly cream; otherwise its drawn width decides: `main`, `street`, or `minor` for
tracks and paths. Known limits: divided highways are one line per carriageway, with an odd loop where lane
markings split one; faint trails over the hillshade are missed; a pale beach next to a road can come out
as highway.

## Railways, and the earlier roads, from the printable map

The railways (and, before the in-game tiles, the roads) are traced from Rockstar's printable Leonida map (the
"Leonida Map – Printable" download on rockstargames.com/VI/media, 5775 × 7900). Nothing comes from
the pre-release community map any more, so the roads are where the released game has them. The poster
itself is not in the repo.

1. `node scripts/roads/fit.ts <poster.jpg> scripts/roads/fit.json` finds where the poster sits on the
   map: a scale and an offset on each axis, searched by overlapping the poster's water with the water
   in our day tiles (about 94% agreement). `fit.json` is committed.
2. `node --max-old-space-size=12000 scripts/roads/trace.ts <poster.jpg> scripts/roads/fit.json <out> community-roads.json`
   (about a minute):
   - classifies every poster pixel against its palette;
   - takes out lettering, route shields, county names (their whole letter boxes), runways, the legend
     and the grid;
   - traces highways from the paper-white lanes on their own (the lanes of a carriageway merge into one
     line, and highways run on under the cream labels), and the other roads from what's left;
   - thins both to centre lines, walks them into a graph, prunes spurs, and joins the pieces that
     carry straight on through a junction into whole roads;
   - bridges gaps where a label cut a road (facing loose ends, or a straight walk through the masked
     area to the road on the far side);
   - fills in from the community road network the map used before (`git show a1eda8d8:public/data/roads.json >
community-roads.json`): a stretch of an older road is kept where the poster has road colour right under it
     all along (or a county name hides the ground) and no traced road is within a map unit. Older highways are
     never used, and runways, aprons and the frame never count as road colour;
   - gives each road a kind: `highway` (paper-white lanes), `main` (a long through road, or a short one
     drawn clearly wide), `street` (in a built-up area) or `minor`.

   It writes `roads.geojson` and `rails.geojson` for the tile renderer and `roads.json` and
   `rails.json` for `public/data/`. `DEBUG_MISSED=1` writes `<out>/missed.png`, the poster's road pixels no line covers, in red,
   and logs their share. `DEBUG_CROP=left,top,width,height` also writes the masks for that
   poster crop to `<out>/debug.png` (red: traced, green: taken out, blue: road colour).

3. `node scripts/roads/overlay.ts <poster.jpg> scripts/roads/fit.json <out>/roads.geojson check.png
<left> <top> <width> <height>` draws the lines over a poster crop to check them by eye.

## Redrawing the tiles (the earlier drawn style)

The base map is now cut from the in-game tiles (`scripts/tiles/ingame.ts`, above). The drawn style it
replaced was rendered like this:

```sh
node scripts/roads/ground.ts scripts/tiles/cls_z5_pbase.npy   # the ground, from public/data
cp <out>/roads.geojson scripts/tiles/roads_z5.geojson
cp <out>/rails.geojson scripts/tiles/rails_z5.geojson
cp <out>/roads.json <out>/rails.json public/data/
cd scripts/tiles && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
BASE=cls_z5_pbase.npy SIGMA=1.0 MAXZ=5 .venv/bin/python hdr6.py <tile list> out night,daylight
```

`<tile list>` is a folder `<z>/<z>,<y>,<x>.jpg` of empty files naming the tiles to draw (one per file
in `public/tiles/day/`); `hdr6.py` only reads the names. Copy `out/night` and `out/daylight` over
`public/tiles/night` and `public/tiles/day`. `node scripts/build-low-tiles.ts` then remakes the two
coarser levels in `public/tiles-low/` (on the MapLibre map).

Known limits: a road hidden under a label that neither a straight walk nor the older network covers is lost; under a
county name the roads come from the older network and are only as right as it was; divided highways are one line
per carriageway, and some ramps are missing.
