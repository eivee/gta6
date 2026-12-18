import { createContext, createEffect, createMemo, createSignal, createStore, untrack, useContext } from "solid-js";
import type { Data } from "./data";
import type { MapController } from "./map";
import { readUrl, writeUrl, type Filters } from "./url";
import { decodeProgress, encodeProgress, trackableIds, type Decoded } from "./progress";

export const BASE = location.origin + location.pathname;
/** The overview tab, next to one tab per category group. */
export const ALL_TAB = "all";

const storage = {
  get<T>(key: string, fallback: T): T {
    try {
      return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* private mode: keep it in memory only */
    }
  },
};

type PanelState = { open: boolean; tab: string; openGroups: string[] };
/** The last visit: filters and view as the query string a link would carry, and how the panel was left. */
type Session = { query?: string; panel?: Partial<PanelState> };
type State = {
  filters: Filters;
  /** Ids marked found. Sets are not reactive inside a store: replace them, never edit in place. */
  found: Set<string>;
  panel: PanelState;
  embedOpen: boolean;
  /** The progress link we were opened with, until it is taken or dismissed. */
  progressOffer?: Decoded;
};

const isPhone = () => innerWidth < 800;

/** Everything the UI shares: the URL-backed filters, "found" progress, panel and map handles. */
export function createAppState(data: Data) {
  const session = storage.get<Session>("session", {});
  // A link's own parameters win over the last visit. A first visit starts with every category off.
  const init = readUrl(
    location.search || (session.query ?? "?kinds="),
    new Set(Object.keys(data.counts)),
    data.defaultKinds,
  );
  // Looking at someone's link or an embed must not replace the last visit. Reloading our own URL may.
  const keepSession = !init.embed && (!location.search || location.search === `?${session.query}`);
  const itemById = new Map(data.items.map((it) => [it.id, it]));
  // Progress links: the trackable ids in the order the link's bits follow.
  const progressIds = trackableIds(data.items, (kind) => !!data.catBy[kind]?.pinnable);

  const [state, setState] = createStore<State>({
    filters: {
      ...init.filters,
      district: data.districts.find((d) => d.name === init.filters.district)?.name,
    },
    found: new Set(storage.get<string[]>("found", [])),
    panel: {
      open: !init.embed && !isPhone() && (session.panel?.open ?? true),
      tab: data.groups.find((g) => g === session.panel?.tab) ?? ALL_TAB,
      openGroups: session.panel?.openGroups ?? [],
    },
    embedOpen: false,
    progressOffer: init.progress ? decodeProgress(init.progress, progressIds) : undefined,
  });
  const [map, setMap] = createSignal<MapController>();
  const [moves, setMoves] = createSignal(0); // bumps on every pan and zoom, so view-dependent things follow
  let pendingFocus: string | undefined = init.id; // a search pick, or ?id=, made before the map is ready

  /** A plain copy: the map compares the filters it gets with the ones it had. */
  const filters = (): Filters => ({ ...state.filters });
  /** Query string for the current filters, plus the current view unless withView is false. */
  const link = (withView = true) => writeUrl(filters(), data.defaultKinds, withView ? map()?.view() : undefined);

  createEffect(
    () => {
      moves();
      if (!keepSession || !map()) return;
      return { query: link().toString(), panel: { ...state.panel, openGroups: [...state.panel.openGroups] } };
    },
    (session) => {
      if (session) storage.set("session", session);
    },
  );

  const saveFound = (found: Set<string>) => {
    setState((s) => {
      s.found = found;
    });
    storage.set("found", [...found]);
  };
  const showKinds = (keys: string[], on: boolean) =>
    setState((s) => {
      const kinds = new Set(s.filters.kinds);
      for (const key of keys) {
        if (on) kinds.add(key);
        else kinds.delete(key);
      }
      s.filters.kinds = kinds;
    });

  const dismissProgress = () =>
    setState((s) => {
      s.progressOffer = undefined;
    });

  const foundByKind = createMemo(() => {
    const tally: Record<string, number> = {};
    for (const id of state.found) {
      const k = itemById.get(id)?.kind;
      if (k) tally[k] = (tally[k] ?? 0) + 1;
    }
    return tally;
  });

  return {
    data,
    init,
    state,
    /** For plain assignments; changes that take more than that have a function below. */
    setState,
    map,
    setMap,
    moves,
    moved: () => setMoves((n) => n + 1),
    filters,
    link,
    foundByKind,
    /** Collectibles and activities in a district, and how many of them are marked found. */
    districtProgress(name: string) {
      let total = 0,
        got = 0;
      for (const it of data.items)
        if (it.district === name && data.catBy[it.kind]?.pinnable) {
          total++;
          if (state.found.has(it.id)) got++;
        }
      return { got, total };
    },
    /** A link that carries this device's found list. */
    progressLink: () =>
      `${BASE}?progress=${encodeProgress(
        untrack(() => state.found),
        progressIds,
      )}`,
    /** Applies the progress from the link we were opened with, replacing or adding to this device's. */
    takeProgress(mode: "replace" | "add") {
      const { progressOffer: offer, found } = untrack(() => ({ ...state }));
      if (offer?.ok) saveFound(new Set(mode === "replace" ? offer.found : [...found, ...offer.found]));
      dismissProgress();
    },
    dismissProgress,
    isFound: (id: string) => untrack(() => state.found).has(id),
    /** Returns the new state: Solid 2 batches writes, so reading state.found straight after would be stale. */
    toggleFound(id: string): boolean {
      const next = new Set(untrack(() => state.found));
      const on = !next.delete(id);
      if (on) next.add(id);
      saveFound(next);
      return on;
    },
    setPanelOpen: (open: boolean) =>
      setState((s) => {
        s.panel.open = open;
      }),
    showKinds,
    /** Shows only one category and fits the map to it. */
    showOnly(kind: string) {
      setState((s) => {
        s.filters.kinds = new Set([kind]);
        if (isPhone()) s.panel.open = false;
      });
      untrack(map)?.showKind(kind);
    },
    /** Shows only the locations inside one district and flies to it. */
    showDistrict(name: string) {
      setState((s) => {
        s.filters.district = name;
        if (isPhone()) s.panel.open = false;
      });
      untrack(map)?.showDistrict(name);
    },
    /** Zooms to a location. Before the map has loaded, it is remembered and shown once the map is ready. */
    focus(id: string, readyMap?: MapController) {
      const it = itemById.get(data.merged.get(id) ?? id);
      if (!it) return;
      showKinds([it.kind], true);
      setState((s) => {
        if (it.district !== s.filters.district) s.filters.district = undefined;
        if (it.edition === "ultimate") s.filters.hideUltimate = false;
        if (isPhone()) s.panel.open = false;
      });
      // readyMap: the caller just set the map; Solid 2 batches writes, so map() would still be stale.
      const ready = readyMap ?? untrack(map);
      if (ready) ready.focus(it.id);
      else pendingFocus = it.id;
    },
    /** Called once by MapView when the map is ready: shows the location picked while it loaded. */
    takePendingFocus() {
      const id = pendingFocus;
      pendingFocus = undefined;
      return id;
    },
  };
}

export type AppState = ReturnType<typeof createAppState>;
export const AppContext = createContext<AppState>();
// Solid 2 throws when this runs outside an <AppContext>, so a missing provider fails loudly.
export const useApp = () => useContext(AppContext);
