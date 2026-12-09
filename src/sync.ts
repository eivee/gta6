// Fork addition: mirrors this site's localStorage to the server's /api/kv (server/), so "found"
// progress follows you between devices. localStorage stays the working copy, so the map behaves as
// before and keeps working offline; changes go up when the server can be reached.
//
// Imported first in main.tsx. Its top-level await finishes the pull before the app reads localStorage.
// Where there is no server (pnpm dev, GitHub Pages) /api/kv is a 404 and this does nothing.

import { plan, type Entry, type Meta } from "./syncPlan";

const API = new URL("api/kv", document.baseURI).href;
const META = "sync:meta";
const synced = (key: string) => !key.startsWith("sync:");

// The real methods, kept before patching: the patched ones below call them and then record the change.
// They are only ever invoked with .call(storage, ...), so the unbound reference is intended.
/* eslint-disable @typescript-eslint/unbound-method */
const setItem = Storage.prototype.setItem;
const removeItem = Storage.prototype.removeItem;
/* eslint-enable @typescript-eslint/unbound-method */
const rawSet = (key: string, value: string) => setItem.call(localStorage, key, value);
const rawRemove = (key: string) => removeItem.call(localStorage, key);

function readMeta(): Meta {
  try {
    return (JSON.parse(localStorage.getItem(META) ?? "{}") as Meta) ?? {};
  } catch {
    return {};
  }
}

function writeMeta(meta: Meta) {
  try {
    rawSet(META, JSON.stringify(meta));
  } catch {
    /* private mode or full storage: sync state lives only for this page */
  }
}

function localEntries() {
  const out: Record<string, string | null> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key !== null && synced(key)) out[key] = localStorage.getItem(key);
  }
  return out;
}

function applyRemote(key: string, e: Entry, meta: Meta) {
  if (e.value === null) rawRemove(key);
  else rawSet(key, e.value);
  meta[key] = { t: e.updated_at, dirty: false };
}

let enabled = false;
let pushing: Promise<void> | undefined;
let timer: number | undefined;

async function pushDirty(keepalive = false) {
  for (const [key, m] of Object.entries(readMeta())) {
    if (!m.dirty) continue;
    try {
      const res = await fetch(`${API}/${encodeURIComponent(key)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: localStorage.getItem(key), updated_at: m.t }),
        keepalive,
      });
      if (!res.ok) continue;
      const stored = (await res.json()) as Entry;
      const meta = readMeta();
      if (meta[key]?.t !== m.t) continue; // changed again meanwhile: that change goes up next
      // Another device wrote something newer; take it so the next push doesn't fight it.
      if (stored.updated_at > m.t) applyRemote(key, stored, meta);
      else meta[key] = { t: m.t, dirty: false };
      writeMeta(meta);
    } catch {
      /* offline: stays dirty and is retried */
    }
  }
}

function flush(keepalive = false) {
  if (!enabled) return;
  window.clearTimeout(timer);
  pushing = (pushing ?? Promise.resolve()).then(() => pushDirty(keepalive));
}

function track(key: string) {
  const meta = readMeta();
  meta[key] = { t: Math.max(Date.now(), (meta[key]?.t ?? 0) + 1), dirty: true };
  writeMeta(meta);
  if (!enabled) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => flush(), 300);
}

Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
  setItem.call(this, key, value);
  if (this === localStorage && synced(key)) track(key);
};
Storage.prototype.removeItem = function (this: Storage, key: string) {
  removeItem.call(this, key);
  if (this === localStorage && synced(key)) track(key);
};

/** "absent" when no server answers this API (static hosting): sync then stays off. */
async function pull(): Promise<"ok" | "offline" | "absent"> {
  let res: Response;
  try {
    res = await fetch(API, { cache: "no-store", signal: AbortSignal.timeout(3000) });
  } catch {
    return "offline";
  }
  if (!res.ok || !res.headers.get("Content-Type")?.includes("application/json")) return "absent";
  const { entries } = (await res.json()) as { entries: Record<string, Entry> };
  const meta = readMeta();
  const { apply, push } = plan(localEntries(), meta, entries, Date.now());
  for (const [key, e] of Object.entries(apply)) applyRemote(key, e, meta);
  for (const [key, e] of Object.entries(push)) meta[key] = { t: e.updated_at, dirty: true };
  writeMeta(meta);
  return "ok";
}

if ((await pull().catch(() => "offline" as const)) !== "absent") {
  enabled = true;
  flush();
  addEventListener("online", () => flush());
  addEventListener("pagehide", () => flush(true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush(true);
  });
}
