/**
 * Exports the map data as GloopMaps pages for gta.wiki, in the same shape as the wiki's own maps
 * (for example Map:GTA Vice City: Hidden Packages): one map per collectible or activity, a single
 * colour-coded category and "Location: [[District]]" popups, drawn on the wiki's own Leonida tiles.
 *
 * Runs as the last step of `pnpm build` and writes into dist/wiki/, so every deploy publishes:
 *   wiki/index.json                       what to create on the wiki, and where to get it
 *   wiki/maps/<kind>.json                 the JSON for each Map:GTA VI: ... page
 *   wiki/articles/<n>.wiki                the generated block of each article in ARTICLES
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { districtAt, toGame, type Outline } from "../src/geo.ts";

/**
 * The tiled day map the wiki's GTA VI maps use, copied from its Map:LeonidaDay page; positions are game
 * coordinates. Update the version when Map:LeonidaDay changes it.
 */
export const LEONIDA_TILES = {
  mapTiles: "leonida-day",
  mapTilesVersion: "1795106372277",
  mapBounds: [
    [-12000, -10000],
    [5000, 12000],
  ],
};

/**
 * Wiki page names (plural) and marker category names (singular), following the existing maps.
 * Cards have none: editors keep Map:GTA VI: Collectible Cards themselves, checked against Collectible Card Sets/locations.
 */
export const WIKI_NAMES: Record<string, [plural: string, singular: string]> = {
  waink: ["WAiNK Scans", "WAiNK Scan"],
  magazine: ["Magazines, Books and Comics", "Magazine, Book or Comic"],
  playlist: ["Unique Playlists", "Unique Playlist"],
  flamingo: ["Cocaine Flamingos", "Cocaine Flamingo"],
  scoop: ["SCOOP Containers", "SCOOP Container"],
  package: ["Hidden Packages", "Hidden Package"],
  meteorite: ["Meteorites", "Meteorite"],
  treasure: ["Treasures", "Treasure"],
  bottle: ["Messages in a Bottle", "Message in a Bottle"],
  bookswap: ["Book Swaps", "Book Swap"],
  mural: ["1010 Murals", "1010 Mural"],
  vehicle: ["Standout Vehicles", "Standout Vehicle"],
  hoop: ["Basketball Hoops", "Basketball Hoop"],
  stunt: ["Stunt Jumps", "Stunt Jump"],
  race: ["Races", "Race"],
  drone: ["Drone Time Trials", "Drone Time Trial"],
  range: ["Shooting Ranges", "Shooting Range"],
  arcade: ["Video Games, Pool and Mini Golf", "Video Game, Pool or Mini Golf"],
  bridge: ["Under the Bridge Flights", "Under the Bridge Flight"],
  knife: ["Knife Flights", "Knife Flight"],
  basejump: ["BASE Jumps", "BASE Jump"],
  fishing: ["Fishing Spots", "Fishing Spot"],
  hunting: ["Hunting Locations", "Hunting Location"],
  event: ["Random Events", "Random Event"],
  gang: ["Gang Operations", "Gang Operation"],
  bank: ["Banks and Vaults", "Bank or Vault"],
  smash: ["Smash 'n' Grabs", "Smash 'n' Grab"],
  store: ["Store Robberies", "Store Robbery"],
  fence: ["Fences and Pay 'n' Spray", "Fence or Pay 'n' Spray"],
  safe: ["Safes", "Safe"],
  towatm: ["Towable ATMs", "Towable ATM"],
  payday: ["Payday Loans", "Payday Loan"],
  underwater: ["Underwater Discoveries", "Underwater Discovery"],
  weapon: ["Weapon Pickups", "Weapon Pickup"],
  loot: ["Yellow Loot Boxes", "Yellow Loot Box"],
  doubloon: ["Doubloons", "Doubloon"],
  watch: ["Luxury Watches", "Luxury Watch"],
  clothing: ["Clothing Pickups", "Clothing Pickup"],
  easteregg: ["Secrets and Easter Eggs", "Secret or Easter Egg"],
  kittylab: ["Kitty Litter Labs", "Kitty Litter Lab"],
};

type Kind = { key: string; colour: string; pinnable: boolean };
/** One category on a map page: a kind, optionally narrowed to the types that match. */
type Layer = { kind: string; name: string; colour: string; type?: RegExp };

/**
 * Kinds whose map page splits by type, or leaves some types out, so it matches the wiki article it is
 * embedded in: the Magazines, Books & Comics article counts only the titles, not the style and tattoo
 * magazines, which have their own articles.
 */
export const WIKI_LAYERS: Record<string, [name: string, type: RegExp][]> = {
  magazine: [["Magazine, Book or Comic", /^(magazine|comics?)$/i]],
  fence: [
    ["Fence", /^fence$/i],
    ["Pay 'n' Spray", /^pay .n. spray$/i],
  ],
  arcade: [
    ["Video Game", /^arcade$/i],
    ["Pool", /^pool$/i],
    ["Mini Golf", /^mini golf$/i],
  ],
};
type Location = {
  id: string;
  kind: string;
  x: number;
  y: number;
  name: string;
  type?: string;
  description?: string;
};

/** Keeps contributor text from being read as wiki markup. */
const plain = (s: string) => s.replace(/[[\]{}<>|]/g, "");

/** One GloopMaps page on the Leonida tiles, one category per entry in `layers`. */
function mapPage(layers: Layer[], locations: Location[], districts: Outline[], progress: boolean) {
  let id = 0;
  return {
    ...LEONIDA_TILES,
    pageCategories: [],
    defaultSort: "",
    description: "",
    useMarkerClustering: true,
    // GloopMaps adds its layer control (show or hide each category) only when asked.
    showLegend: layers.length > 1,
    categories: layers.map((l, i) => ({
      id: String(i + 1),
      listId: i + 1,
      name: l.name,
      color: l.colour,
      symbol: "",
      symbolColor: "",
    })),
    markers: layers.flatMap((l, i) =>
      locations
        .filter((it) => it.kind === l.kind && (!l.type || l.type.test(it.type ?? "")))
        .map((it) => {
          const district = districtAt(it.x, it.y, districts);
          const where = `Location: ${district ? `[[${district}]]` : "[[State of Leonida|Leonida]]"}`;
          return {
            categoryId: String(i + 1),
            id: String(++id),
            position: [toGame(it.x, it.y).gx, toGame(it.x, it.y).gy],
            popup: {
              title: plain(it.name),
              description: it.description ? `${where}<br/>${plain(it.description)}` : where,
              link: { url: "", label: "" },
            },
          };
        }),
    ),
    markerProgress: progress,
  };
}

export function buildWikiMaps(kinds: Kind[], locations: Location[], districts: Outline[]) {
  return kinds
    .filter((k) => WIKI_NAMES[k.key])
    .map((k) => ({
      kind: k.key,
      title: `Map:GTA VI: ${WIKI_NAMES[k.key][0]}`,
      json: mapPage(
        WIKI_LAYERS[k.key]?.map(([name, type]) => ({ kind: k.key, name, colour: k.colour, type })) ?? [
          { kind: k.key, name: WIKI_NAMES[k.key][1], colour: k.colour },
        ],
        locations,
        districts,
        k.pinnable,
      ),
    }));
}

/**
 * The items on "100% Completion in GTA VI" that we have locations for, named as that article names
 * them. One map with a layer per item: maps inside tabs draw blank (they size themselves while hidden),
 * so the article shows this single map instead of a tab per category.
 */
export const COMPLETION_LAYERS: [kind: string, name: string, type?: RegExp][] = [
  ["gang", "Gang Operations"],
  ["bank", "Bank Jobs"],
  ["smash", "Smash 'N' Grabs"],
  ["store", "Stick Ups"],
  ["fence", "Fences", WIKI_LAYERS.fence[0][1]],
  ["waink", "WAiNK Scans"],
  ["card", "Collectible Cards"],
  ["magazine", "Magazines, Books & Comics", WIKI_LAYERS.magazine[0][1]],
  ["bookswap", "Book Swaps"],
  ["flamingo", "Cocaine Flamingos"],
  ["playlist", "Unique Playlists"],
  ["race", "Unique Races"],
  ["range", "Shooting Ranges"],
  ["arcade", "Video Games, Pool & Mini Golf"],
  ["hoop", "Basketball Hoops"],
  ["drone", "Drone Time Trials"],
  ["stunt", "Stunt Jumps"],
  ["bridge", "Under the Bridge"],
  ["knife", "Knife Flights"],
  ["basejump", "BASE Jumps"],
  ["weapon", "Weapons"],
];

export function buildCompletionMap(kinds: Kind[], locations: Location[], districts: Outline[]) {
  const colour = new Map(kinds.map((k) => [k.key, k.colour]));
  const layers = COMPLETION_LAYERS.filter(([kind]) => colour.has(kind)).map(([kind, name, type]) => ({
    kind,
    name,
    colour: colour.get(kind)!,
    type,
  }));
  return {
    kind: "completion",
    title: "Map:GTA VI: 100% Completion",
    json: mapPage(layers, locations, districts, true),
  };
}

/**
 * gta.wiki articles that hold a generated block: the interactive map and a table of every location.
 * The block sits between SECTION_START and SECTION_END; scripts/sync-wiki.ts replaces only that block,
 * so the article's own text, written by editors, is never touched.
 */
/**
 * mapOnly: the map only, no table, for lists too long for a table of small maps.
 * description: keeps only the locations whose description matches, where the type is too broad.
 */
export const ARTICLES: { title: string; kind: string; type?: RegExp; description?: RegExp; mapOnly?: boolean }[] = [
  { title: "Payday Loans", kind: "payday" },
  { title: "Bank Jobs", kind: "bank", type: /^bank$/i },
  { title: "Gang Operations", kind: "gang", type: /^gang operation$/i }, // and compounds
  { title: "Stick Ups", kind: "store" },
  { title: "Underwater Discoveries", kind: "underwater" },
  { title: "Unique Races", kind: "race" },
  { title: "Meditation Spots", kind: "meditation" },
  { title: "SCOOP Containers", kind: "scoop" },
  { title: "Luxury Watches", kind: "watch" },
  { title: "1010 Murals", kind: "mural" },
  { title: "Ahol Street Art", kind: "streetart" },
  { title: "Jason's Magazine Styles", kind: "magazine", type: /^jason's magazine style$/i },
  { title: "Lucia's Magazine Styles", kind: "magazine", type: /^lucia's magazine style$/i },
  { title: "Magazine Tattoos", kind: "magazine", type: /^magazine tattoo$/i },
  { title: "Fences", kind: "fence", type: /^fence$/i }, // the fence kind also holds Pay 'n' Sprays
  { title: "Safehouses in GTA VI", kind: "safehouse" },
  { title: "Fishing", kind: "fishing" },
  { title: "Barbers in GTA VI", kind: "shop", type: /^hair salon$/i },
  { title: "Secrets and Easter Eggs in GTA VI", kind: "easteregg", mapOnly: true },
  { title: "Shooting Ranges in GTA VI", kind: "range" },
  { title: "Standard Issue Weapons", kind: "weapon", type: /^weapon pickup$/i, mapOnly: true },
  { title: "Yellow Loot Boxes", kind: "loot", mapOnly: true },
  { title: "Meteorites", kind: "meteorite", mapOnly: true },
  { title: "Safes in GTA VI", kind: "safe", mapOnly: true },
  { title: "Towable ATMs", kind: "towatm", mapOnly: true },
  { title: "Doubloons", kind: "doubloon" },
  { title: "Treasures in GTA VI", kind: "treasure" },
  { title: "Messages in a Bottle", kind: "bottle" },
  { title: "Take Out Kitty Litter", kind: "kittylab" },
  // Ordinary spawns share the type; only the catalogued vehicles name their in-game set. Editors keep the tables.
  { title: "Standout Vehicles", kind: "vehicle", description: /^Set:/, mapOnly: true },
];

// The block carries no credit or link: gta.wiki treats those as self-promotion.
export const SECTION_START =
  "<!-- Locations: from here to the end marker is updated automatically. Edit the text outside it. -->";
export const SECTION_END = "<!-- Locations: end -->";
/** The markers the first pages were made with; replaceSection still finds them. */
const OLD_MARKERS: [string, string][] = [
  [
    "<!-- Open GTA 6 Map: from here to the end marker is updated from https://github.com/fbritoferreira/gta6 (CC BY 4.0). Edit the text outside it. -->",
    "<!-- Open GTA 6 Map: end -->",
  ],
];

/** Splits "Text.; Security: High; Take value: $1" into wiki lines. */
const details = (d = "") =>
  d
    .split(";")
    .map((p) => plain(p.trim()))
    .filter(Boolean)
    .map((p) => p.replace(/^([A-Z][\w ]{1,20}):\s*/, "'''$1:''' "))
    .join("<br/>");

/** The generated block for one article, markers included. */
export function buildSection(a: (typeof ARTICLES)[number], locations: Location[], districts: Outline[]) {
  const rows = locations.filter(
    (l) =>
      l.kind === a.kind &&
      (!a.type || a.type.test(l.type ?? "")) &&
      (!a.description || a.description.test(l.description ?? "")),
  );
  // The wiki draws GTA VI maps on its own Leonida tiles through {{LeonidaDayMap}}, one pin per unnamed
  // parameter. Its parser splits a pin on "x:", "y:", "title:" and the like, and the template call on "|" and
  // "=", so those characters are dropped from the pin text.
  const pinText = (s: string) => plain(s).replace(/[:=]/g, "");
  const pins = rows.map((l) => {
    const { gx, gy } = toGame(l.x, l.y);
    const where = districtAt(l.x, l.y, districts) ?? "Leonida";
    return `|x:${gx}, y:${gy}, title:${pinText(l.name)}, description:${pinText(where)}`;
  });
  const out = [
    SECTION_START,
    "==Interactive Map==",
    "{{LeonidaDayMap",
    "|width=100%",
    "|height=600",
    ...pins,
    "}}",
    "",
  ];
  if (a.mapOnly) return [...out, SECTION_END].join("\n");
  out.push(
    "==Locations==",
    '{| class="wikitable sortable"',
    "! Name",
    "! Area",
    "! Details",
    '! style="width:300px;" | Location',
  );
  for (const l of rows) {
    const district = districtAt(l.x, l.y, districts);
    const { gx, gy } = toGame(l.x, l.y);
    out.push(
      "|-",
      `|${plain(l.name)}`,
      `|${district ? `[[${district}]]` : "[[State of Leonida|Leonida]]"}`,
      `|${details(l.description)}`,
      `|{{LeonidaDayMap|x:${gx}, y:${gy}|width=300|height=200|zoom=3}}`,
    );
  }
  out.push("|}", SECTION_END);
  return out.join("\n");
}

/**
 * The page with its block replaced by `section`. A page without both markers (new, or restructured by
 * an editor) gets nothing back, so the sync leaves it alone.
 */
export function replaceSection(page: string, section: string): string | undefined {
  const at = findSection(page);
  return at && page.slice(0, at[0]) + section + page.slice(at[1]);
}

/** Where the generated block sits on the page, markers included; undefined without both markers. */
export function findSection(page: string): [from: number, to: number] | undefined {
  for (const [start, end] of [[SECTION_START, SECTION_END], ...OLD_MARKERS]) {
    const i = page.indexOf(start);
    const j = page.indexOf(end);
    if (i >= 0 && j > i) return [i, j + end.length];
  }
  return undefined;
}

if (import.meta.main) {
  const read = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
  const kinds = read<{ kinds: Kind[] }>("public/data/categories.json").kinds;
  const locations = read<Location[]>("public/data/locations.json");
  const districts = read<Outline[]>("public/data/districts.json");
  const maps = [...buildWikiMaps(kinds, locations, districts), buildCompletionMap(kinds, locations, districts)];
  mkdirSync("dist/wiki/maps", { recursive: true });
  mkdirSync("dist/wiki/articles", { recursive: true });
  const articles = ARTICLES.map((a, i) => ({
    title: a.title,
    path: `articles/${i + 1}.wiki`,
    text: buildSection(a, locations, districts),
  }));
  for (const a of articles) writeFileSync(`dist/wiki/${a.path}`, a.text + "\n");
  for (const m of maps) writeFileSync(`dist/wiki/maps/${m.kind}.json`, JSON.stringify(m.json, null, "\t") + "\n");
  const index = {
    note: "GloopMaps pages and article blocks for gta.wiki; scripts/sync-wiki.ts publishes them.",
    maps: maps.map((m) => ({ title: m.title, path: `maps/${m.kind}.json`, markers: m.json.markers.length })),
    articles: articles.map((a) => ({ title: a.title, path: a.path })),
  };
  writeFileSync("dist/wiki/index.json", JSON.stringify(index, null, 2) + "\n");
  console.log(`wiki export: ${maps.length} maps, ${index.maps.reduce((n, m) => n + m.markers, 0)} markers`);
}
