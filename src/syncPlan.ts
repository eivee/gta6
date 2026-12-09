// Fork addition: decides what src/sync.ts does with each localStorage key. Pure, so it can be tested.

/** What a key looks like on the server: the browser's string (null once removed) and when it was written. */
export type Entry = { value: string | null; updated_at: number };

/** Per key, when it last changed on this device (ms) and whether the server still lacks that change. */
export type Meta = Record<string, { t: number; dirty: boolean }>;

/**
 * Compares this device's keys with the server's. The newest write wins: a newer server copy replaces
 * the local one, and a local change the server hasn't got goes up. A key with no Meta was written before
 * this device ever synced, so a server copy wins over it and it is only uploaded when the server has none.
 */
export function plan(
  local: Record<string, string | null>,
  meta: Meta,
  remote: Record<string, Entry>,
  now: number,
): { apply: Record<string, Entry>; push: Record<string, Entry> } {
  const apply: Record<string, Entry> = {};
  const push: Record<string, Entry> = {};
  for (const key of new Set([...Object.keys(local), ...Object.keys(meta), ...Object.keys(remote)])) {
    const m = meta[key];
    const r = remote[key];
    const value = local[key] ?? null;
    if (!m) {
      if (r) apply[key] = r;
      else if (value !== null) push[key] = { value, updated_at: now };
    } else if (r && r.updated_at > m.t) {
      apply[key] = r;
    } else if (m.dirty || !r || r.updated_at < m.t) {
      push[key] = { value, updated_at: m.t };
    }
  }
  return { apply, push };
}
