import { describe, it, expect } from "vitest";
import { blockLevel, toDb, dbToMeter, ballistics, stepPeak, spectrumBands, formatClock } from "./vu";

describe("blockLevel", () => {
  it("measures a full-scale sine at rms 1/sqrt(2), peak 1", () => {
    const n = 4800;
    const s = new Float32Array(n);
    for (let i = 0; i < n; i++) s[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
    const { rms, peak } = blockLevel(s);
    expect(rms).toBeCloseTo(Math.SQRT1_2, 2);
    expect(peak).toBeCloseTo(1, 2);
  });

  it("is zero for silence and for an empty block", () => {
    expect(blockLevel(new Float32Array(128))).toEqual({ rms: 0, peak: 0 });
    expect(blockLevel([])).toEqual({ rms: 0, peak: 0 });
  });
});

describe("toDb / dbToMeter", () => {
  it("maps amplitude to dBFS", () => {
    expect(toDb(1)).toBe(0);
    expect(toDb(0.5)).toBeCloseTo(-6.02, 2);
    expect(toDb(0)).toBe(-Infinity);
  });

  it("maps dBFS onto 0..1 over the floor, clamped", () => {
    expect(dbToMeter(0)).toBe(1);
    expect(dbToMeter(3)).toBe(1);
    expect(dbToMeter(-24)).toBeCloseTo(0.5);
    expect(dbToMeter(-48)).toBe(0);
    expect(dbToMeter(-90)).toBe(0);
    expect(dbToMeter(-Infinity)).toBe(0);
    expect(dbToMeter(NaN)).toBe(0);
    expect(dbToMeter(-30, -60)).toBeCloseTo(0.5);
  });
});

describe("ballistics", () => {
  it("rises faster than it falls", () => {
    const up = ballistics(0, 1, 16, 10, 300);
    const down = ballistics(1, 0, 16, 10, 300);
    expect(up).toBeGreaterThan(0.7);
    expect(1 - down).toBeLessThan(0.1);
  });

  it("converges on the target and never overshoots", () => {
    let v = 0;
    for (let i = 0; i < 200; i++) v = ballistics(v, 0.8, 16, 50, 300);
    expect(v).toBeCloseTo(0.8, 5);
    expect(v).toBeLessThanOrEqual(0.8);
  });

  it("jumps straight to the target with a zero time constant", () => {
    expect(ballistics(0.2, 0.9, 16, 0, 0)).toBe(0.9);
  });
});

describe("stepPeak", () => {
  it("takes a new high at once", () => {
    expect(stepPeak({ value: 0.2, at: 0 }, 0.7, 100)).toEqual({ value: 0.7, at: 100 });
  });

  it("holds, then falls toward the current level", () => {
    const held = { value: 0.9, at: 0 };
    expect(stepPeak(held, 0.1, 500, 900, 0.6)).toBe(held);
    const falling = stepPeak(held, 0.1, 1900, 900, 0.6);
    expect(falling.value).toBeCloseTo(0.3);
    const landed = stepPeak(held, 0.1, 5000, 900, 0.6);
    expect(landed).toEqual({ value: 0.1, at: 5000 });
  });
});

describe("spectrumBands", () => {
  it("returns one 0..1 value per band", () => {
    const freq = new Uint8Array(512).fill(255);
    const bands = spectrumBands(freq, 48000, 20);
    expect(bands).toHaveLength(20);
    for (const b of bands) expect(b).toBe(1);
  });

  it("puts a tone in the band that contains its frequency", () => {
    const bins = 512; // fftSize 1024 at 48 kHz: 46.875 Hz a bin
    const freq = new Uint8Array(bins);
    const bin1k = Math.round(1000 / (48000 / 2 / bins));
    freq[bin1k] = 200;
    const bands = spectrumBands(freq, 48000, 16);
    const lit = bands.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0);
    expect(lit).toHaveLength(1);
    // 1 kHz sits a little over half way up a 40 Hz..16 kHz log scale.
    const pos = Math.log(1000 / 40) / Math.log(16000 / 40);
    expect(lit[0]).toBe(Math.floor(pos * 16));
    expect(bands[lit[0]]).toBeCloseTo(200 / 255);
  });

  it("never reads past the last bin, even with more bands than bins", () => {
    const freq = new Uint8Array(8).fill(10);
    const bands = spectrumBands(freq, 8000, 32);
    expect(bands).toHaveLength(32);
    for (const b of bands) expect(Number.isFinite(b)).toBe(true);
  });

  it("is empty without data", () => {
    expect(spectrumBands(new Uint8Array(0), 48000, 10)).toEqual([]);
    expect(spectrumBands(new Uint8Array(16), 48000, 0)).toEqual([]);
  });
});

describe("formatClock", () => {
  it("formats minutes and seconds", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(83.9)).toBe("01:23");
    expect(formatClock(83.9, true)).toBe("-01:23");
  });

  it("adds hours past an hour", () => {
    expect(formatClock(3725)).toBe("1:02:05");
  });

  it("shows dashes for an unknown length", () => {
    expect(formatClock(NaN)).toBe("--:--");
    expect(formatClock(Infinity, true)).toBe("---:--");
    expect(formatClock(-1)).toBe("--:--");
  });
});
