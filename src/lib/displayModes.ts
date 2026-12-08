/**
 * The retro deck's display modes, in the order a tap on the LCD steps
 * through them, and the remembered choice. Storage may be missing or throw
 * (private browsing, blocked cookies): the deck then just starts on the
 * first mode and forgets.
 */

export const DISPLAY_MODES = [
  { id: "meters", name: "Meters + spectrum", tag: "L·R METER" },
  { id: "scope", name: "Stereo scope", tag: "SCOPE" },
  { id: "phase", name: "Phase scope", tag: "PHASE" },
  { id: "waterfall", name: "Waterfall", tag: "WATERFALL" },
  { id: "rta", name: "Analyser", tag: "RTA" },
  { id: "vu", name: "VU meters", tag: "VU" },
] as const;

export type DisplayModeId = (typeof DISPLAY_MODES)[number]["id"];
export type DisplayMode = (typeof DISPLAY_MODES)[number];

export const DISPLAY_STORAGE_KEY = "owg.retroDeck.display";

export function displayMode(id: DisplayModeId): DisplayMode {
  return DISPLAY_MODES.find((m) => m.id === id) ?? DISPLAY_MODES[0];
}

/** The mode after `id`, wrapping round to the first. */
export function nextDisplayMode(id: DisplayModeId): DisplayModeId {
  const i = DISPLAY_MODES.findIndex((m) => m.id === id);
  return DISPLAY_MODES[(i + 1) % DISPLAY_MODES.length].id;
}

/** window.localStorage, or null where reading it is refused. */
export function browserStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The remembered mode; the first one when nothing (valid) is stored. */
export function loadDisplayMode(storage: Pick<Storage, "getItem"> | null): DisplayModeId {
  try {
    const v = storage?.getItem(DISPLAY_STORAGE_KEY);
    const found = DISPLAY_MODES.find((m) => m.id === v);
    return found ? found.id : DISPLAY_MODES[0].id;
  } catch {
    return DISPLAY_MODES[0].id;
  }
}

/** Remember the mode; a refusal (quota, privacy mode) is ignored. */
export function saveDisplayMode(storage: Pick<Storage, "setItem"> | null, id: DisplayModeId): void {
  try {
    storage?.setItem(DISPLAY_STORAGE_KEY, id);
  } catch {
    // Not remembered; the deck works the same.
  }
}
