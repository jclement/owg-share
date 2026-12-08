// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RetroPlayer } from "./RetroPlayer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A Web Audio stand-in: records what the player does with the context. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  static resumeResult: "ok" | "reject" | "stays-suspended" = "ok";
  state: AudioContextState = "suspended";
  sampleRate = 48000;
  destination = {};
  listeners: Record<string, Array<() => void>> = {};
  resume = vi.fn(() => {
    if (FakeAudioContext.resumeResult === "reject") return Promise.reject(new Error("not allowed"));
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

  it("keeps the element unrouted, and playing, when the context will not start", async () => {
    FakeAudioContext.resumeResult = "reject";
    await render();
    await press("Play");
    const ctx = FakeAudioContext.instances[0];
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(ctx.createMediaElementSource).not.toHaveBeenCalled();
    expect(container.querySelector(".retro-deck")!.getAttribute("data-meters")).toBe("off");
  });

  it("does not route while the context is still suspended", async () => {
    FakeAudioContext.resumeResult = "stays-suspended";
    await render();
    await press("Play");
    expect(FakeAudioContext.instances[0].createMediaElementSource).not.toHaveBeenCalled();
    expect(playSpy).toHaveBeenCalled();
  });

  it("keeps playing unrouted when the browser refuses the graph", async () => {
    class Refusing extends FakeAudioContext {
      createMediaElementSource = vi.fn(() => {
        throw new Error("refused");
      });
    }
    await render();
    vi.stubGlobal("AudioContext", Refusing);
    await press("Play");
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".retro-deck")!.getAttribute("data-meters")).toBe("off");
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
    expect(container.querySelector(".retro-deck")).toBeNull();
    const fresh = container.querySelector("audio")!;
    expect(fresh).not.toBe(routed);
    expect(fresh.controls).toBe(true);
    expect(fresh.getAttribute("src")).toBe("/s/abc/download");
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
