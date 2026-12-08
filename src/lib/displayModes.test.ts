import { describe, it, expect, vi } from "vitest";
import { DISPLAY_MODES, DISPLAY_STORAGE_KEY, displayMode, loadDisplayMode, nextDisplayMode, saveDisplayMode } from "./displayModes";

describe("display modes", () => {
  it("starts with the meters and spectrum, and has unique ids", () => {
    expect(DISPLAY_MODES[0].id).toBe("meters");
    expect(new Set(DISPLAY_MODES.map((m) => m.id)).size).toBe(DISPLAY_MODES.length);
    expect(DISPLAY_MODES.length).toBeGreaterThanOrEqual(5);
  });

  it("steps through every mode and wraps round", () => {
    const seen: string[] = [];
    let id = DISPLAY_MODES[0].id as (typeof DISPLAY_MODES)[number]["id"];
    for (let i = 0; i < DISPLAY_MODES.length; i++) {
      seen.push(id);
      id = nextDisplayMode(id);
    }
    expect(seen).toEqual(DISPLAY_MODES.map((m) => m.id));
    expect(id).toBe("meters");
  });

  it("names a mode", () => {
    expect(displayMode("scope").name).toBe("Stereo scope");
  });
});

describe("remembering the mode", () => {
  const store = (value: string | null) => ({ getItem: vi.fn(() => value), setItem: vi.fn() });

  it("loads a stored mode", () => {
    const s = store("waterfall");
    expect(loadDisplayMode(s)).toBe("waterfall");
    expect(s.getItem).toHaveBeenCalledWith(DISPLAY_STORAGE_KEY);
  });

  it("falls back to the first mode for nothing, junk, no storage or a throwing one", () => {
    expect(loadDisplayMode(store(null))).toBe("meters");
    expect(loadDisplayMode(store("plasma"))).toBe("meters");
    expect(loadDisplayMode(null)).toBe("meters");
    expect(loadDisplayMode({ getItem: () => { throw new Error("SecurityError"); } })).toBe("meters");
  });

  it("saves, and shrugs off a refusal", () => {
    const s = store(null);
    saveDisplayMode(s, "rta");
    expect(s.setItem).toHaveBeenCalledWith(DISPLAY_STORAGE_KEY, "rta");
    expect(() => saveDisplayMode({ setItem: () => { throw new Error("QuotaExceededError"); } }, "vu")).not.toThrow();
    expect(() => saveDisplayMode(null, "vu")).not.toThrow();
  });
});
