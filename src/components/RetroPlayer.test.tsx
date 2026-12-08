// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RetroPlayer } from "./RetroPlayer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A Web Audio stand-in: records what the player does with the context. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  static resumeResult: "ok" | "reject" | "stays-suspended" | "hangs" = "ok";
  state: AudioContextState = "suspended";
  sampleRate = 48000;
  destination = {};
  listeners: Record<string, Array<() => void>> = {};
  resume = vi.fn(() => {
    if (FakeAudioContext.resumeResult === "reject") return Promise.reject(new Error("not allowed"));
    if (FakeAudioContext.resumeResult === "hangs") return new Promise<void>(() => {});
    if (FakeAudioContext.resumeResult === "ok") this.setState("running");
    return Promise.resolve();
  });
  close = vi.fn(() => {
    this.state = "closed";
    return Promise.resolve();
  });
  createMediaElementSource = vi.fn(() => node());
  createGain = vi.fn(() => node({ gain: { value: 1 } }));
  createChannelSplitter = vi.fn(() => node());
  createAnalyser = vi.fn(() =>
    node({
      fftSize: 2048,
      frequencyBinCount: 1024,
      getFloatTimeDomainData: vi.fn(),
      getByteFrequencyData: vi.fn(),
      getFloatFrequencyData: vi.fn(),
    }),
  );
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  addEventListener(type: string, fn: () => void) {
    (this.listeners[type] ||= []).push(fn);
  }
  setState(s: AudioContextState) {
    this.state = s;
    for (const fn of this.listeners.statechange || []) fn();
  }
}

function node(extra: Record<string, unknown> = {}) {
  return { connect: vi.fn(), ...extra };
}

let container: HTMLDivElement;
let root: Root;
let playSpy: ReturnType<typeof vi.fn>;
let pauseSpy: ReturnType<typeof vi.fn>;
let paused = true;

beforeEach(() => {
  localStorage.clear();
  FakeAudioContext.instances = [];
  FakeAudioContext.resumeResult = "ok";
  paused = true;
  // jsdom has no media playback: stand in for play/pause and the paused flag.
  playSpy = vi.fn(function (this: HTMLMediaElement) {
    paused = false;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  pauseSpy = vi.fn(function (this: HTMLMediaElement) {
    paused = true;
    this.dispatchEvent(new Event("pause"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(playSpy as unknown as () => Promise<void>);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pauseSpy as unknown as () => void);
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => paused);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function render(withWebAudio = true) {
  if (withWebAudio) vi.stubGlobal("AudioContext", FakeAudioContext);
  else vi.stubGlobal("AudioContext", undefined);
  await act(async () => {
    root.render(<RetroPlayer src="/s/abc/download" title="Test tone" contentType="audio/mpeg" />);
  });
}

/** The plain player that took over, after its metadata has loaded. */
async function nativePlayer() {
  expect(container.querySelector(".retro-deck")).toBeNull();
  const fresh = container.querySelector("audio")!;
  expect(fresh.controls).toBe(true);
  expect(fresh.getAttribute("src")).toBe("/s/abc/download");
  await act(async () => { fresh.dispatchEvent(new Event("loadedmetadata")); });
  return fresh;
}

const playedOn = (el: HTMLMediaElement) => playSpy.mock.contexts.filter((c) => c === el).length;

/** A context that is already running when made (a browser with no autoplay gate). */
class RunningAudioContext extends FakeAudioContext {
  state: AudioContextState = "running";
}

const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

async function press(label: string) {
  await act(async () => {
    button(label).click();
  });
}

describe("RetroPlayer", () => {
  it("falls back to the native player when Web Audio is missing", async () => {
    await render(false);
    const audio = container.querySelector("audio")!;
    expect(audio.controls).toBe(true);
    expect(audio.getAttribute("src")).toBe("/s/abc/download");
    expect(container.querySelector(".retro-deck")).toBeNull();
  });

  it("does not create an AudioContext before the first Play press", async () => {
    await render();
    expect(container.querySelector(".retro-deck")).not.toBeNull();
    expect(container.querySelector("audio")!.controls).toBe(false);
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it("on Play, wakes the context in the gesture, plays, then routes through the analysers", async () => {
    await render();
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    expect(ctx).toBeDefined();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(ctx.createMediaElementSource).toHaveBeenCalledWith(container.querySelector("audio"));
    expect(container.querySelector(".retro-deck")!.getAttribute("data-meters")).toBe("live");
    expect(button("Pause")).not.toBeNull();
  });

  it("keeps the unrouted element playing, uninterrupted, when the context will not start", async () => {
    FakeAudioContext.resumeResult = "reject";
    await render();
    const deckAudio = container.querySelector("audio")!;
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    expect(playedOn(deckAudio)).toBe(1); // started inside the gesture
    expect(pauseSpy).not.toHaveBeenCalled();
    expect(ctx.createMediaElementSource).not.toHaveBeenCalled();
    expect(container.querySelector("audio")).toBe(deckAudio);
    expect(button("Pause")).not.toBeNull();
    // The next Play press tries the context again, and routes once it runs.
    await press("Pause");
    FakeAudioContext.resumeResult = "ok";
    await press("Play");
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(ctx.createMediaElementSource).toHaveBeenCalledWith(deckAudio);
  });

  it("keeps the unrouted element playing when a hung resume times out", async () => {
    vi.useFakeTimers();
    try {
      FakeAudioContext.resumeResult = "hangs";
      await render();
      const deckAudio = container.querySelector("audio")!;
      await press("Play");
      await act(async () => { vi.advanceTimersByTime(2000); });
      expect(pauseSpy).not.toHaveBeenCalled();
      expect(container.querySelector("audio")).toBe(deckAudio);
      expect(FakeAudioContext.instances[0].createMediaElementSource).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not route while the context is still suspended", async () => {
    FakeAudioContext.resumeResult = "stays-suspended";
    await render();
    await press("Play");
    expect(FakeAudioContext.instances[0].createMediaElementSource).not.toHaveBeenCalled();
    expect(container.querySelector(".retro-deck")).not.toBeNull();
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("a clip that ends while a routed resume is pending is not replayed by the timeout", async () => {
    vi.useFakeTimers();
    try {
      await render();
      await press("Play");
      const ctx = FakeAudioContext.instances[0];
      const routed = container.querySelector("audio")!;
      await act(async () => ctx.setState("suspended"));
      ctx.resume.mockImplementation(() => new Promise<void>(() => {}));
      playSpy.mockClear();
      await press("Play");
      // A short cached clip: the element plays out and ends on its own.
      await act(async () => { routed.dispatchEvent(new Event("ended")); });
      await act(async () => { vi.advanceTimersByTime(2000); });
      expect(container.querySelector(".retro-deck")).not.toBeNull();
      expect(playSpy).not.toHaveBeenCalled();
      expect(ctx.close).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a clip that ends while the first resume is pending is not routed or replaced later", async () => {
    vi.useFakeTimers();
    try {
      FakeAudioContext.resumeResult = "hangs";
      await render();
      const deckAudio = container.querySelector("audio")!;
      await press("Play");
      await act(async () => { deckAudio.dispatchEvent(new Event("ended")); });
      await act(async () => { vi.advanceTimersByTime(2000); });
      expect(container.querySelector("audio")).toBe(deckAudio);
      expect(playSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("carries a muted deck's volume into the native hand-over", async () => {
    class NoSplitter extends FakeAudioContext {
      createChannelSplitter = vi.fn(() => {
        throw new Error("no splitter");
      });
    }
    vi.stubGlobal("AudioContext", NoSplitter);
    await act(async () => {
      root.render(<RetroPlayer src="/s/abc/download" title="Test tone" contentType="audio/mpeg" />);
    });
    const volume = container.querySelector<HTMLInputElement>('input[aria-label="Volume"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(volume, "0");
      volume.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("Play");
    const fresh = container.querySelector("audio")!;
    expect(fresh.controls).toBe(true);
    expect(fresh.volume).toBe(0);
    let volumeAtPlay = -1;
    playSpy.mockImplementation(function (this: HTMLMediaElement) {
      volumeAtPlay = this.volume;
      return Promise.resolve();
    });
    await act(async () => { fresh.dispatchEvent(new Event("loadedmetadata")); });
    expect(volumeAtPlay).toBe(0);
  });

  it("hands over to a playing native element when the browser refuses the element", async () => {
    class Refusing extends FakeAudioContext {
      createMediaElementSource = vi.fn(() => {
        throw new Error("refused");
      });
    }
    await render();
    vi.stubGlobal("AudioContext", Refusing);
    await press("Play");
    const fresh = await nativePlayer();
    expect(playedOn(fresh)).toBe(1);
  });

  it("hands over to a playing native element when a downstream node cannot be made, and never retries", async () => {
    class NoSplitter extends FakeAudioContext {
      createChannelSplitter = vi.fn(() => {
        throw new Error("no splitter");
      });
    }
    vi.stubGlobal("AudioContext", NoSplitter);
    await act(async () => {
      root.render(<RetroPlayer src="/s/abc/download" title="Test tone" contentType="audio/mpeg" />);
    });
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    expect(ctx.createMediaElementSource).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("NO METER");
    const fresh = await nativePlayer();
    expect(playedOn(fresh)).toBe(1);
    // The deck, and its Play key that would retry, is gone for good.
    expect(container.querySelector('button[aria-label="Play"]')).toBeNull();
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it("hands over with play intent when a context that is already running fails to wire the bound element", async () => {
    class RunningBreaksAfterBind extends RunningAudioContext {
      createMediaElementSource = vi.fn(() => ({ connect: vi.fn(() => { throw new Error("connect failed"); }) }));
    }
    vi.stubGlobal("AudioContext", RunningBreaksAfterBind);
    await act(async () => {
      root.render(<RetroPlayer src="/s/abc/download" title="Test tone" contentType="audio/mpeg" />);
    });
    const routed = container.querySelector("audio")!;
    await press("Play");
    // Started once in the gesture, then paused for good on the hand-over:
    // the discarded element is never played after it.
    expect(playedOn(routed)).toBe(1);
    const lastPlay = Math.max(...playSpy.mock.invocationCallOrder.filter((_, i) => playSpy.mock.contexts[i] === routed));
    const pausesAfter = pauseSpy.mock.invocationCallOrder.filter((o, i) => pauseSpy.mock.contexts[i] === routed && o > lastPlay);
    expect(pausesAfter.length).toBeGreaterThan(0);
    const fresh = await nativePlayer();
    expect(playedOn(fresh)).toBe(1);
  });

  it("pauses a routed element when the context is interrupted", async () => {
    await render();
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    await act(async () => ctx.setState("suspended"));
    expect(pauseSpy).toHaveBeenCalled();
    expect(button("Play")).not.toBeNull();
    // The next Play press wakes the context again, inside the gesture.
    await press("Play");
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(ctx.createMediaElementSource).toHaveBeenCalledTimes(1);
  });

  it("Stop while a routed resume is pending: a later success does not restart the track", async () => {
    await render();
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    const routed = container.querySelector("audio")!;
    await act(async () => ctx.setState("suspended"));
    let finishResume = () => {};
    ctx.resume.mockImplementation(() => new Promise<void>((r) => { finishResume = () => { ctx.setState("running"); r(); }; }));
    playSpy.mockClear();
    await press("Play");
    await press("Stop");
    await act(async () => finishResume());
    expect(playedOn(routed)).toBe(0);
    expect(button("Play")).not.toBeNull();
    expect(container.querySelector(".retro-deck")).not.toBeNull();
    expect(routed.currentTime).toBe(0);
  });

  it("Stop while a routed resume is pending: a timeout does not hand over or autoplay", async () => {
    vi.useFakeTimers();
    try {
      await render();
      await press("Play");
      const ctx = FakeAudioContext.instances[0];
      await act(async () => ctx.setState("suspended"));
      ctx.resume.mockImplementation(() => new Promise<void>(() => {}));
      playSpy.mockClear();
      await press("Play");
      await press("Stop");
      await act(async () => { vi.advanceTimersByTime(2000); });
      expect(playSpy).not.toHaveBeenCalled();
      expect(container.querySelector(".retro-deck")).not.toBeNull();
      expect(ctx.close).not.toHaveBeenCalled();
      // The next Play press tries again.
      await press("Play");
      expect(ctx.resume).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Pause while the first resume is pending: the element is not routed or replaced later", async () => {
    vi.useFakeTimers();
    try {
      await render();
      FakeAudioContext.resumeResult = "hangs";
      await press("Play");
      expect(playSpy).toHaveBeenCalledTimes(1); // unrouted: playing at once
      await press("Pause");
      await act(async () => { vi.advanceTimersByTime(2000); });
      const ctx = FakeAudioContext.instances[0];
      expect(ctx.createMediaElementSource).not.toHaveBeenCalled();
      expect(container.querySelector(".retro-deck")).not.toBeNull();
      expect(button("Play")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Stop pauses and rewinds", async () => {
    await render();
    await press("Play");
    const audio = container.querySelector("audio")!;
    await press("Stop");
    expect(pauseSpy).toHaveBeenCalled();
    expect(audio.currentTime).toBe(0);
  });

  it("moves volume to the graph's gain once routed", async () => {
    await render();
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    const volume = container.querySelector<HTMLInputElement>('input[aria-label="Volume"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(volume, "0.25");
      volume.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const outputGain = ctx.createGain.mock.results[1].value as { gain: { value: number } };
    expect(outputGain.gain.value).toBe(0.25);
    expect(container.querySelector("audio")!.volume).toBe(1);
  });

  it("closes the context on unmount", async () => {
    await render();
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    act(() => root.unmount());
    expect(ctx.close).toHaveBeenCalled();
    root = createRoot(container); // afterEach unmounts again
  });

  it("is operable from the keyboard: every control is a button or a range input with a label", async () => {
    await render();
    for (const label of ["Play", "Stop"]) expect(button(label).tagName).toBe("BUTTON");
    expect(container.querySelector('input[type="range"][aria-label="Seek"]')).not.toBeNull();
    expect(container.querySelector('input[type="range"][aria-label="Volume"]')).not.toBeNull();
    expect(container.querySelector("button.retro-clock")!.getAttribute("aria-label")).toMatch(/elapsed/);
  });

  it("hands over to a fresh native element when the graph breaks after binding", async () => {
    class BreaksAfterBind extends FakeAudioContext {
      createMediaElementSource = vi.fn(() => ({ connect: vi.fn(() => { throw new Error("connect failed"); }) }));
    }
    vi.stubGlobal("AudioContext", BreaksAfterBind);
    await act(async () => {
      root.render(<RetroPlayer src="/s/abc/download" title="Test tone" contentType="audio/mpeg" />);
    });
    const routed = container.querySelector("audio")!;
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    expect(ctx.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(pauseSpy).toHaveBeenCalled();
    expect(ctx.close).toHaveBeenCalled();
    const fresh = await nativePlayer();
    expect(fresh).not.toBe(routed);
    expect(playedOn(fresh)).toBe(1);
  });

  it("after an interruption, a resume that fails hands over to native playback and never plays the routed element", async () => {
    await render();
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    const routed = container.querySelector("audio")!;
    await act(async () => ctx.setState("suspended"));
    expect(button("Play")).not.toBeNull();
    FakeAudioContext.resumeResult = "reject";
    playSpy.mockClear();
    await press("Play");
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    // The routed element was not started silently.
    expect(playSpy.mock.contexts).not.toContain(routed);
    expect(container.querySelector(".retro-deck")).toBeNull();
    const fresh = container.querySelector("audio")!;
    expect(fresh).not.toBe(routed);
    expect(fresh.controls).toBe(true);
  });

  it("after an interruption, a resume that hangs hands over once it times out", async () => {
    vi.useFakeTimers();
    try {
      await render();
      await press("Play");
      const ctx = FakeAudioContext.instances[0];
      await act(async () => ctx.setState("suspended"));
      ctx.resume.mockImplementation(() => new Promise<void>(() => {}));
      playSpy.mockClear();
      await press("Play");
      expect(container.querySelector(".retro-deck")).not.toBeNull();
      expect(playSpy).not.toHaveBeenCalled();
      await act(async () => { vi.advanceTimersByTime(2000); });
      expect(container.querySelector(".retro-deck")).toBeNull();
      expect(container.querySelector("audio")!.controls).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("seeks within a clip shorter than a second", async () => {
    await render();
    const audio = container.querySelector("audio")!;
    vi.spyOn(audio, "duration", "get").mockReturnValue(0.8);
    await act(async () => { audio.dispatchEvent(new Event("durationchange")); });
    const seek = container.querySelector<HTMLInputElement>('input[aria-label="Seek"]')!;
    expect(seek.disabled).toBe(false);
    expect(Number(seek.step)).toBeLessThanOrEqual(0.01);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(seek, "0.4");
      seek.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(audio.currentTime).toBeCloseTo(0.4, 2);
  });
});

describe("RetroPlayer display modes", () => {
  const display = () => container.querySelector<HTMLButtonElement>("button.retro-viz")!;
  const tap = async () => {
    await act(async () => {
      display().click();
    });
  };

  it("the display is a labelled button that steps through every mode, back to the first", async () => {
    await render();
    expect(display().tagName).toBe("BUTTON");
    expect(display().type).toBe("button");
    expect(display().getAttribute("aria-label")).toBe("Display: Meters + spectrum. Show the next display");
    expect(container.querySelector(".retro-meter-canvas")).not.toBeNull();

    const names: string[] = [];
    for (let i = 0; i < 6; i++) {
      await tap();
      names.push(display().getAttribute("data-mode")!);
    }
    expect(names).toEqual(["scope", "phase", "waterfall", "rta", "vu", "meters"]);
    expect(container.querySelector(".retro-meter-canvas")).not.toBeNull();
  });

  it("names the new mode over the display, announces it, and lets the name go", async () => {
    vi.useFakeTimers();
    try {
      await render();
      expect(container.querySelector(".retro-flash")).toBeNull();
      await tap();
      expect(display().getAttribute("aria-label")).toBe("Display: Stereo scope. Show the next display");
      expect(container.querySelector(".retro-flash")!.textContent).toBe("Stereo scope");
      expect(container.querySelector("[aria-live]")!.textContent).toBe("Display: Stereo scope");
      expect(container.querySelector("canvas.retro-screen")).not.toBeNull();
      expect(container.querySelector(".retro-meter-canvas")).toBeNull();
      expect(container.querySelector(".retro-info")!.textContent).toContain("SCOPE");
      await act(async () => { vi.advanceTimersByTime(1500); });
      expect(container.querySelector(".retro-flash")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("remembers the mode across decks", async () => {
    await render();
    await tap();
    await tap();
    expect(localStorage.getItem("owg.retroDeck.display")).toBe("phase");
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(display().getAttribute("data-mode")).toBe("phase");
  });

  it("works, and forgets, where storage is refused", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    await render();
    expect(display().getAttribute("data-mode")).toBe("meters");
    await tap();
    expect(display().getAttribute("data-mode")).toBe("scope");
  });

  it("changing the display neither plays nor starts Web Audio", async () => {
    await render();
    await tap();
    expect(playSpy).not.toHaveBeenCalled();
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it("while playing, the loop feeds only the showing display", async () => {
    await render();
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    const [left, , spectrum] = ctx.createAnalyser.mock.results.map((r) => r.value as Record<string, ReturnType<typeof vi.fn>>);
    for (let i = 0; i < 4; i++) await tap(); // -> rta
    expect(display().getAttribute("data-mode")).toBe("rta");
    const raf = vi.mocked(requestAnimationFrame);
    const frame = raf.mock.calls[raf.mock.calls.length - 1][0];
    await act(async () => { frame(1000); });
    expect(spectrum.getFloatFrequencyData).toHaveBeenCalled();
    expect(spectrum.getByteFrequencyData).not.toHaveBeenCalled();
    expect(left.getFloatTimeDomainData).not.toHaveBeenCalled();
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("a display shown again after Stop is at rest, not frozen at the levels it had when left", async () => {
    // Canvases that record the colour of every rectangle they fill.
    const fills = new WeakMap<HTMLCanvasElement, string[]>();
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(function (this: HTMLCanvasElement) {
      const log: string[] = [];
      fills.set(this, log);
      const state: Record<string, unknown> = {};
      return new Proxy(state, {
        get: (t, prop: string) =>
          prop in t ? t[prop] : prop === "fillRect" ? () => log.push(String(t.fillStyle)) : () => ({ addColorStop() {} }),
        set: (t, prop: string, v) => ((t[prop] = v), true),
      }) as unknown as CanvasRenderingContext2D;
    } as unknown as HTMLCanvasElement["getContext"]);
    const DIM = "rgba(125, 219, 176, 0.09)";
    const meterFills = () => fills.get(container.querySelector<HTMLCanvasElement>(".retro-meter-canvas")!) ?? [];

    await render();
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    const [left, right] = ctx.createAnalyser.mock.results.map((r) => r.value as Record<string, ReturnType<typeof vi.fn>>);
    for (const a of [left, right]) a.getFloatTimeDomainData.mockImplementation((out: Float32Array) => out.fill(0.5));
    const raf = vi.mocked(requestAnimationFrame);
    let now = 1000;
    const runFrames = async (max: number) => {
      for (let i = 0; i < max; i++) {
        const before = raf.mock.calls.length;
        const frame = raf.mock.calls[before - 1][0];
        await act(async () => { frame((now += 16)); });
        if (raf.mock.calls.length === before) return; // the loop came to rest
      }
    };
    await runFrames(30);
    expect(meterFills().some((c) => c !== DIM)).toBe(true); // lit while playing

    await act(async () => { display().click(); }); // -> scope
    await press("Stop");
    await runFrames(100);
    for (let i = 0; i < 5; i++) await act(async () => { display().click(); }); // back to the meters
    expect(display().getAttribute("data-mode")).toBe("meters");
    expect(meterFills().length).toBeGreaterThan(0);
    expect(meterFills().every((c) => c === DIM)).toBe(true);
  });
});
