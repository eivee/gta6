import { describe, expect, it } from "vitest";
import { plan } from "./syncPlan";

const NOW = 1_000;

describe("plan", () => {
  it("takes the server copy on a device that never synced", () => {
    const r = { value: '["a","b"]', updated_at: 500 };
    expect(plan({ found: '["x"]' }, {}, { found: r }, NOW)).toEqual({ apply: { found: r }, push: {} });
  });

  it("uploads what a device had before syncing when the server has nothing", () => {
    expect(plan({ found: '["x"]' }, {}, {}, NOW)).toEqual({
      apply: {},
      push: { found: { value: '["x"]', updated_at: NOW } },
    });
  });

  it("uploads a local change that is newer than the server's", () => {
    const meta = { found: { t: 700, dirty: true } };
    expect(plan({ found: '["a"]' }, meta, { found: { value: "[]", updated_at: 500 } }, NOW).push).toEqual({
      found: { value: '["a"]', updated_at: 700 },
    });
  });

  it("lets a newer change from another device win over an unsent local one", () => {
    const meta = { found: { t: 600, dirty: true } };
    const r = { value: '["b"]', updated_at: 900 };
    expect(plan({ found: '["a"]' }, meta, { found: r }, NOW)).toEqual({ apply: { found: r }, push: {} });
  });

  it("does nothing when both sides already agree", () => {
    const meta = { found: { t: 500, dirty: false } };
    expect(plan({ found: "[]" }, meta, { found: { value: "[]", updated_at: 500 } }, NOW)).toEqual({
      apply: {},
      push: {},
    });
  });

  it("refills a server that lost its data", () => {
    const meta = { found: { t: 500, dirty: false } };
    expect(plan({ found: '["a"]' }, meta, {}, NOW).push).toEqual({ found: { value: '["a"]', updated_at: 500 } });
  });

  it("sends a local removal as null and applies a remote one", () => {
    expect(plan({}, { found: { t: 700, dirty: true } }, {}, NOW).push).toEqual({
      found: { value: null, updated_at: 700 },
    });
    const removed = { value: null, updated_at: 900 };
    expect(plan({ found: "[]" }, { found: { t: 500, dirty: false } }, { found: removed }, NOW).apply).toEqual({
      found: removed,
    });
  });
});
