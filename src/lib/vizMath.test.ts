import { describe, it, expect } from "vitest";
import {
  ANALYSER_SINE_CORRECTION_DB,
  analyserToDbfs,
  balanceDb,
  correlation,
  findTrigger,
  formatDb,
  formatHz,
  heatColour,
  logBinRanges,
  logPosition,
  maxIn,
  msPerDivision,
  msPoint,
  peakFrequency,
  rmsToVu,
  unit,
  vuPosition,
} from "./vizMath";

const RATE = 48000;
const sine = (n: number, hz: number, amp = 1, phase = 0) =>
  Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE + phase));

/** What AnalyserNode.getFloatFrequencyData computes for one bin (no smoothing). */
function analyserDb(x: Float32Array, k: number): number {
  const n = x.length;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / n) + 0.08 * Math.cos((4 * Math.PI * i) / n);
    re += x[i] * w * Math.cos((2 * Math.PI * k * i) / n);
    im -= x[i] * w * Math.sin((2 * Math.PI * k * i) / n);
  }
  return 20 * Math.log10(Math.hypot(re, im) / n);
}

describe("analyser calibration", () => {
  it("makes a sine on a bin centre read its own level in dBFS", () => {
    const n = 2048;
    const k = 43; // 43 * 23.4375 Hz ≈ 1008 Hz, exactly on the bin
    for (const level of [0, -6, -20]) {
      const x = sine(n, (k * RATE) / n, Math.pow(10, level / 20));
      expect(analyserToDbfs(analyserDb(x, k))).toBeCloseTo(level, 1);
    }
    expect(ANALYSER_SINE_CORRECTION_DB).toBeCloseTo(13.56, 2);
  });
});

describe("unit", () => {
  it("clamps into 0..1", () => {
    expect(unit(-50, -100, 0)).toBe(0.5);
    expect(unit(-200, -100, 0)).toBe(0);
    expect(unit(5, -100, 0)).toBe(1);
    expect(unit(-Infinity, -100, 0)).toBe(0);
    expect(unit(NaN, -100, 0)).toBe(0);
  });
});

describe("logBinRanges", () => {
  it("gives every slot a valid, rising bin range, never the DC bin", () => {
    const ranges = logBinRanges(300, 1024, RATE, 20, 20000);
    expect(ranges).toHaveLength(300);
    let prevLo = 0;
    for (const [lo, hi] of ranges) {
      expect(lo).toBeGreaterThanOrEqual(1);
      expect(hi).toBeGreaterThanOrEqual(lo);
      expect(hi).toBeLessThanOrEqual(1023);
      expect(lo).toBeGreaterThanOrEqual(prevLo);
      prevLo = lo;
    }
    // The top slot ends at 20 kHz: bin 20000 / 23.4375 ≈ 853.
    expect(ranges[299][1]).toBeGreaterThan(840);
    expect(ranges[299][1]).toBeLessThan(860);
  });

  it("stops at Nyquist for a low sample rate", () => {
    const ranges = logBinRanges(50, 1024, 22050, 20, 20000);
    expect(ranges[49][1]).toBe(1023);
  });

  it("is empty for nothing to map", () => {
    expect(logBinRanges(0, 1024, RATE, 20, 20000)).toEqual([]);
    expect(logBinRanges(10, 1024, 0, 20, 20000)).toEqual([]);
  });
});

describe("maxIn / logPosition", () => {
  it("finds the largest value in a range", () => {
    expect(maxIn([1, 5, 3, 9], 0, 2)).toBe(5);
    expect(maxIn([1, 5, 3, 9], 3, 3)).toBe(9);
  });

  it("places frequencies on a log axis", () => {
    expect(logPosition(20, 20, 20000)).toBe(0);
    expect(logPosition(20000, 20, 20000)).toBeCloseTo(1);
    expect(logPosition(632.5, 20, 20000)).toBeCloseTo(0.5, 2);
  });
});

describe("peakFrequency", () => {
  it("interpolates a sine's frequency between bins", () => {
    const n = 2048;
    const x = sine(n, 1000, 0.5);
    const db = Float32Array.from({ length: n / 2 }, (_, k) => analyserDb(x, k));
    const p = peakFrequency(db, RATE)!;
    expect(Math.abs(p.hz - 1000)).toBeLessThan(3);
    expect(analyserToDbfs(p.db)).toBeCloseTo(-6, 0);
  });

  it("ignores everything below minHz, and has no answer for silence", () => {
    const db = new Float32Array(1024).fill(-120);
    db[1] = -10; // 23 Hz
    db[100] = -30;
    expect(Math.round(peakFrequency(db, RATE, 40)!.hz)).toBe(Math.round(100 * 23.4375));
    expect(peakFrequency(new Float32Array(1024).fill(-Infinity), RATE)).toBeNull();
  });

  it("ignores everything above maxHz, however loud", () => {
    const db = new Float32Array(1024).fill(-120);
    db[43] = -20; // ~1 kHz
    db[939] = -3; // ~22 kHz, above the plot
    expect(Math.round(peakFrequency(db, RATE, 20, 20000)!.hz / 100)).toBe(10);
    expect(Math.round(peakFrequency(db, RATE, 20)!.hz / 1000)).toBe(22);
  });

  it("stays inside the range when the peak is its last bin", () => {
    const db = new Float32Array(1024).fill(-120);
    db[852] = -70;
    db[853] = -30; // 19,992 Hz
    db[854] = -25; // above 20 kHz
    const p = peakFrequency(db, RATE, 20, 20000)!;
    expect(p.hz).toBeLessThanOrEqual(20000);
    expect(p.db).toBe(-30);
  });
});

describe("formatHz / formatDb", () => {
  it("reads like an instrument", () => {
    expect(formatHz(440.2)).toBe("440 Hz");
    expect(formatHz(1000)).toBe("1.00 kHz");
    expect(formatHz(12500)).toBe("12.5 kHz");
    expect(formatHz(NaN)).toBe("--");
    expect(formatDb(-6.04)).toBe("-6.0");
    expect(formatDb(1.25)).toBe("+1.3");
    expect(formatDb(-0.01)).toBe("+0.0");
    expect(formatDb(-Infinity)).toBe("-inf");
    expect(formatDb(6, 0)).toBe("+6");
  });
});

describe("findTrigger", () => {
  it("finds the first rising zero crossing after the signal went negative", () => {
    // Starts at +0.5 falling: the first rising crossing is half a period in.
    const x = sine(1024, 480, 0.8, Math.PI / 4);
    const i = findTrigger(x, 512);
    expect(i).toBeGreaterThan(0);
    expect(x[i - 1]).toBeLessThan(0);
    expect(x[i]).toBeGreaterThanOrEqual(0);
    expect(i).toBeCloseTo((7 / 8) * 100, -1); // period 100 samples
  });

  it("does not trigger on noise below the hysteresis, or past searchEnd", () => {
    const quiet = Float32Array.from({ length: 512 }, (_, i) => (i % 2 ? 0.001 : -0.001));
    expect(findTrigger(quiet, 512)).toBe(-1);
    const x = sine(1024, 48, 1); // period 1000 samples: first rise at 1000
    expect(findTrigger(x, 512)).toBe(-1);
  });

  it("gives the timebase per division", () => {
    expect(msPerDivision(512, RATE, 8)).toBeCloseTo(1.333, 3);
  });
});

describe("correlation / balance / goniometer", () => {
  const a = sine(1024, 440, 0.5);
  const neg = a.map((v) => -v);
  const quad = sine(1024, 375, 0.5, Math.PI / 2);
  const zero = new Float32Array(1024);

  it("is +1 for mono, -1 for polarity-flipped, about 0 for unrelated", () => {
    expect(correlation(a, a)).toBeCloseTo(1);
    expect(correlation(a, neg)).toBeCloseTo(-1);
    expect(Math.abs(correlation(sine(1024, 375, 0.5), quad)!)).toBeLessThan(0.05);
  });

  it("has no correlation when a side is silent", () => {
    expect(correlation(a, zero)).toBeNull();
    expect(correlation(zero, zero)).toBeNull();
  });

  it("measures balance in dB, left positive, clamped", () => {
    expect(balanceDb(a, a)).toBeCloseTo(0);
    expect(balanceDb(a, a.map((v) => v / 2))).toBeCloseTo(6.02, 1);
    expect(balanceDb(a, zero)).toBe(40);
    expect(balanceDb(zero, a)).toBe(-40);
    expect(balanceDb(zero, zero)).toBeNull();
  });

  it("puts mono up, left-only upper left, right-only upper right, antiphase flat", () => {
    expect(msPoint(0.5, 0.5).x).toBeCloseTo(0);
    expect(msPoint(0.5, 0.5).y).toBeGreaterThan(0);
    const l = msPoint(1, 0);
    expect(l.x).toBeLessThan(0);
    expect(l.y).toBeCloseTo(-l.x);
    const r = msPoint(0, 1);
    expect(r.x).toBeGreaterThan(0);
    expect(r.y).toBeCloseTo(r.x);
    expect(msPoint(0.5, -0.5).y).toBeCloseTo(0);
  });
});

describe("VU", () => {
  it("reads a sine at the reference level as 0 VU", () => {
    const x = sine(4800, 1000, Math.pow(10, -12 / 20));
    let sum = 0;
    for (const v of x) sum += v * v;
    expect(rmsToVu(Math.sqrt(sum / x.length), -12)).toBeCloseTo(0, 1);
    expect(rmsToVu(0, -12)).toBe(-Infinity);
  });

  it("uses a voltage-linear scale: +3 at full swing, 0 VU near 71%", () => {
    expect(vuPosition(3)).toBeCloseTo(1);
    expect(vuPosition(0)).toBeCloseTo(0.708, 3);
    expect(vuPosition(-20)).toBeCloseTo(0.07, 2);
    expect(vuPosition(-Infinity)).toBe(0);
    expect(vuPosition(20)).toBe(1.04);
  });
});

describe("heatColour", () => {
  it("runs from the LCD glass to near white, through the LCD green", () => {
    expect(heatColour(0)).toEqual([7, 11, 10]);
    expect(heatColour(0.55)).toEqual([125, 219, 176]);
    expect(heatColour(1)).toEqual([255, 236, 228]);
    expect(heatColour(-1)).toEqual([7, 11, 10]);
    expect(heatColour(NaN)).toEqual([7, 11, 10]);
    const mid = heatColour(0.65);
    expect(mid[0]).toBeGreaterThan(125);
    expect(mid[0]).toBeLessThan(242);
  });
});
