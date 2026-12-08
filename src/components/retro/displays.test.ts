// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AudioGraph } from "../../lib/audioGraph";
import { DISPLAY_MODES } from "../../lib/displayModes";
import { createDisplayState, drawDisplay, restMotion, stepDisplay, type Surfaces } from "./displays";

/** A 2D context that accepts everything and records what was called. */
function fakeContext() {
  const calls: Array<{ name: string; args: unknown[]; fillStyle?: unknown }> = [];
  const target: Record<string, unknown> = {
    createLinearGradient: () => ({ addColorStop() {} }),
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
  };
  const ctx = new Proxy(target, {
    get(t, prop: string) {
      if (prop in t) {
        const v = t[prop];
        if (typeof v !== "function") return v;
        return (...args: unknown[]) => {
          calls.push({ name: prop, args });
          return (v as (...a: unknown[]) => unknown)(...args);
        };
      }
      return (...args: unknown[]) => {
        calls.push({ name: prop, args, fillStyle: t.fillStyle });
      };
    },
    set(t, prop: string, value) {
      t[prop] = value;
      return true;
    },
  });
  return { ctx, calls };
}

const contexts = new WeakMap<HTMLCanvasElement, ReturnType<typeof fakeContext>>();
const ctxOf = (c: HTMLCanvasElement) => {
  if (!contexts.has(c)) contexts.set(c, fakeContext());
  return contexts.get(c)!;
};

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  Object.defineProperty(c, "clientWidth", { value: w });
  Object.defineProperty(c, "clientHeight", { value: h });
  return c;
}

const RATE = 48000;

/** Analysers fed a 1 kHz tone: right = left (mono) unless told otherwise. */
function fakeGraph(rightGain = 1) {
  const time = (gain: number) => (out: Float32Array) => {
    for (let i = 0; i < out.length; i++) out[i] = gain * 0.5 * Math.sin((2 * Math.PI * 1000 * i) / RATE);
  };
  const left = { fftSize: 1024, getFloatTimeDomainData: vi.fn(time(1)) };
  const right = { fftSize: 1024, getFloatTimeDomainData: vi.fn(time(rightGain)) };
  const spectrum = {
    frequencyBinCount: 1024,
    getByteFrequencyData: vi.fn((out: Uint8Array) => out.fill(40)),
    getFloatFrequencyData: vi.fn((out: Float32Array) => {
      out.fill(-110);
      // A peak near 1 kHz (bin 42.67), as a windowed -6 dBFS sine reads.
      out[42] = -20;
      out[43] = -19.6;
      out[44] = -24;
    }),
  };
  return { graph: { left, right, spectrum, gain: {} } as unknown as AudioGraph, left, right, spectrum };
}

let surfaces: Surfaces;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return ctxOf(this).ctx as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement["getContext"]);
  surfaces = { meter: canvas(300, 22), spectrum: canvas(300, 66), screen: canvas(340, 96) };
});
afterEach(() => vi.restoreAllMocks());

const texts = (c: HTMLCanvasElement) => ctxOf(c).calls.filter((k) => k.name === "fillText").map((k) => String(k.args[0]));
const input = (graph: AudioGraph, active: boolean, now = 1000) => ({ graph, sampleRate: RATE, active, now, dt: 16, reducedMotion: false });

describe("displays", () => {
  it("every mode draws at rest, before any audio, without a readout it cannot know", () => {
    for (const m of DISPLAY_MODES) {
      const s = createDisplayState();
      expect(() => drawDisplay(m.id, surfaces, { sampleRate: 0, now: 0, reducedMotion: false }, s)).not.toThrow();
    }
    const screen = canvas(340, 96);
    drawDisplay("scope", { ...surfaces, screen }, { sampleRate: 0, now: 0, reducedMotion: false }, createDisplayState());
    expect(texts(screen)).toContain("-- ms/div");
    expect(texts(screen).some((t) => t.includes("dBFS"))).toBe(false);
    const rta = canvas(340, 96);
    drawDisplay("rta", { ...surfaces, screen: rta }, { sampleRate: 0, now: 0, reducedMotion: false }, createDisplayState());
    expect(texts(rta)).toContain("PK --");
  });

  it("reads only what the showing mode needs, and nothing while stopped", () => {
    const f = fakeGraph();
    stepDisplay("scope", surfaces, input(f.graph, true), createDisplayState());
    expect(f.left.getFloatTimeDomainData).toHaveBeenCalled();
    expect(f.spectrum.getFloatFrequencyData).not.toHaveBeenCalled();

    const g = fakeGraph();
    stepDisplay("rta", surfaces, input(g.graph, true), createDisplayState());
    expect(g.spectrum.getFloatFrequencyData).toHaveBeenCalledTimes(1);
    expect(g.left.getFloatTimeDomainData).not.toHaveBeenCalled();

    for (const m of DISPLAY_MODES) {
      const h = fakeGraph();
      stepDisplay(m.id, surfaces, input(h.graph, false), createDisplayState());
      expect(h.left.getFloatTimeDomainData).not.toHaveBeenCalled();
      expect(h.right.getFloatTimeDomainData).not.toHaveBeenCalled();
      expect(h.spectrum.getFloatFrequencyData).not.toHaveBeenCalled();
      expect(h.spectrum.getByteFrequencyData).not.toHaveBeenCalled();
    }
  });

  it("scope: shows each channel's real peak and the timebase while playing", () => {
    const f = fakeGraph(0.5);
    stepDisplay("scope", surfaces, input(f.graph, true), createDisplayState());
    const t = texts(surfaces.screen!);
    expect(t).toContain("-6.0 dBFS PK"); // 0.5 peak
    expect(t).toContain("-12.0 dBFS PK"); // 0.25 peak
    expect(t).toContain("1.33 ms/div");
    expect(t).toContain("TRIG L ↑");
  });

  it("phase: a mono signal correlates at +1, centred", () => {
    const f = fakeGraph();
    const s = createDisplayState();
    for (let i = 0; i < 40; i++) stepDisplay("phase", surfaces, input(f.graph, true, 1000 + i * 16), s);
    expect(s.corr).toBeCloseTo(1, 2);
    expect(s.balance).toBeCloseTo(0);
    expect(texts(surfaces.screen!)).toContain("+1.00");
    expect(texts(surfaces.screen!)).toContain("C  0.0 dB");
  });

  it("waterfall: paints a new column while playing, and freezes when stopped", () => {
    const f = fakeGraph();
    const s = createDisplayState();
    stepDisplay("waterfall", surfaces, input(f.graph, true), s);
    expect(s.fall).not.toBeNull();
    const buf = ctxOf(s.fall!);
    const puts = () => buf.calls.filter((k) => k.name === "putImageData").length;
    expect(puts()).toBe(1);
    stepDisplay("waterfall", surfaces, input(f.graph, true, 1016), s);
    expect(puts()).toBe(2);
    stepDisplay("waterfall", surfaces, input(f.graph, false, 1032), s);
    expect(puts()).toBe(2);
  });

  it("analyser: reads the strongest peak in calibrated dBFS", () => {
    const f = fakeGraph();
    const s = createDisplayState();
    stepDisplay("rta", surfaces, input(f.graph, true), s);
    expect(s.rtaReadout!.hz).toBeGreaterThan(990);
    expect(s.rtaReadout!.hz).toBeLessThan(1030);
    expect(s.rtaReadout!.db).toBeCloseTo(-6, 0);
    expect(texts(surfaces.screen!).some((t) => /^PK (99\d Hz|1\.0\d kHz) {2}-[56]\.\d dB$/.test(t))).toBe(true);
    // Stopped: no readout.
    stepDisplay("rta", surfaces, input(f.graph, false), s);
    expect(s.rtaReadout).toBeNull();
    expect(texts(surfaces.screen!)).toContain("PK --");
  });

  it("analyser: a louder tone above 20 kHz is not reported as the peak", () => {
    const f = fakeGraph();
    f.spectrum.getFloatFrequencyData.mockImplementation((out: Float32Array) => {
      out.fill(-110);
      out[42] = -20;
      out[43] = -19.6;
      out[44] = -24;
      out[939] = -5; // ~22 kHz
    });
    const s = createDisplayState();
    stepDisplay("rta", surfaces, input(f.graph, true), s);
    expect(s.rtaReadout!.hz).toBeGreaterThan(990);
    expect(s.rtaReadout!.hz).toBeLessThan(1030);
  });

  it("analyser: its peak hold does not survive leaving the display", () => {
    const f = fakeGraph();
    const s = createDisplayState();
    stepDisplay("rta", surfaces, input(f.graph, true), s);
    const loud = Math.max(...s.rtaPeak!);
    restMotion(s);
    f.spectrum.getFloatFrequencyData.mockImplementation((out: Float32Array) => out.fill(-110));
    stepDisplay("rta", surfaces, input(f.graph, true, 1016), s);
    expect(Math.max(...s.rtaPeak!)).toBeLessThan(loud - 40);
  });

  it("VU: after Stop, the loop runs until the PEAK lamp is drawn out", () => {
    const f = fakeGraph();
    // Near full scale: lights the lamp.
    f.left.getFloatTimeDomainData.mockImplementation((out: Float32Array) => {
      for (let i = 0; i < out.length; i++) out[i] = 0.95 * Math.sin((2 * Math.PI * 1000 * i) / RATE);
    });
    const s = createDisplayState();
    let now = 1000;
    const ctx = ctxOf(surfaces.screen!);
    /** The fills of the frame drawn last (each frame starts with a clearRect). */
    const lastFrameFills = () => {
      const start = ctx.calls.map((k) => k.name).lastIndexOf("clearRect");
      return ctx.calls.slice(start).filter((k) => k.name === "fill").map((k) => k.fillStyle);
    };
    const LIT = "#ff6b5a";
    stepDisplay("vu", surfaces, input(f.graph, true, now), s);
    const litAt = now;
    expect(s.lamps[0]).toBe(litAt);
    expect(lastFrameFills()).toContain(LIT);
    let moving = true;
    while (moving && now < 5000) {
      now += 16;
      moving = stepDisplay("vu", surfaces, input(f.graph, false, now), s);
    }
    // The needle rests well before 700 ms; the loop still ran past the lamp.
    expect(now - litAt).toBeGreaterThanOrEqual(700);
    // And the last frame drew both lamps unlit.
    expect(lastFrameFills()).not.toContain(LIT);
    expect(lastFrameFills().length).toBe(2);
  });

  it("VU: needles rise while playing, then fall back and the loop may rest", () => {
    const f = fakeGraph();
    const s = createDisplayState();
    let now = 1000;
    for (let i = 0; i < 60; i++) stepDisplay("vu", surfaces, input(f.graph, true, (now += 16)), s);
    // A -6 dBFS sine is +6 VU against -12 dBFS: pinned past +3.
    expect(s.needles[0]).toBeGreaterThan(1);
    let moving = true;
    let steps = 0;
    while (moving && steps < 500) {
      moving = stepDisplay("vu", surfaces, input(f.graph, false, (now += 16)), s);
      steps++;
    }
    expect(moving).toBe(false);
    expect(s.needles[0]).toBeLessThan(0.003);
  });

  it("meters + spectrum: still draws on its own two canvases", () => {
    const f = fakeGraph();
    const s = createDisplayState();
    const moving = stepDisplay("meters", surfaces, input(f.graph, true), s);
    expect(moving).toBe(true);
    expect(s.levels[0]).toBeGreaterThan(0);
    expect(ctxOf(surfaces.meter!).calls.some((k) => k.name === "fillRect")).toBe(true);
    expect(ctxOf(surfaces.spectrum!).calls.some((k) => k.name === "fillRect")).toBe(true);
  });
});
