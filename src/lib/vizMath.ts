/**
 * Signal math behind the retro deck's technical displays (oscilloscope,
 * goniometer, waterfall, log analyser, needle VU). Pure functions over the
 * analyser buffers, so the drawing code stays thin and this is tested alone.
 */

import { toDb } from "./vu";

/**
 * AnalyserNode.getFloatFrequencyData scales the FFT by 1/N and applies a
 * Blackman window (coherent gain 0.42), so a full-scale sine peaks at
 * 20·log10(0.5 · 0.42) ≈ -13.56 dB. Adding this back makes a sine's peak read
 * its own level in dBFS.
 */
export const ANALYSER_SINE_CORRECTION_DB = -20 * Math.log10(0.5 * 0.42);

/** An analyser's float dB value to dBFS of a sine at that bin. */
export function analyserToDbfs(db: number): number {
  return db + ANALYSER_SINE_CORRECTION_DB;
}

/** Clamp a value into 0..1 over [lo, hi]. */
export function unit(value: number, lo: number, hi: number): number {
  if (!(value > lo)) return 0;
  if (value >= hi) return 1;
  return (value - lo) / (hi - lo);
}

/**
 * Split [minHz, maxHz] into `count` log-spaced slots (slot 0 the lowest) and
 * give each the FFT bins it covers, [lo, hi] inclusive. Unlike spectrumBands
 * this is for drawing one slot per pixel: at the low end neighbouring slots
 * may share a bin. The DC bin is never used.
 */
export function logBinRanges(count: number, bins: number, sampleRate: number, minHz: number, maxHz: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  if (count <= 0 || bins < 2 || !(sampleRate > 0)) return out;
  const hzPerBin = sampleRate / 2 / bins;
  const top = Math.min(maxHz, sampleRate / 2);
  const ratio = top / minHz;
  for (let i = 0; i < count; i++) {
    const f0 = minHz * Math.pow(ratio, i / count);
    const f1 = minHz * Math.pow(ratio, (i + 1) / count);
    const lo = Math.min(bins - 1, Math.max(1, Math.round(f0 / hzPerBin)));
    const hi = Math.min(bins - 1, Math.max(lo, Math.round(f1 / hzPerBin) - 1));
    out.push([lo, hi]);
  }
  return out;
}

/** The largest value in data[lo..hi]. */
export function maxIn(data: ArrayLike<number>, lo: number, hi: number): number {
  let max = -Infinity;
  for (let i = lo; i <= hi; i++) if (data[i] > max) max = data[i];
  return max;
}

/** Position (0..1) of a frequency on a log axis from minHz to maxHz. */
export function logPosition(hz: number, minHz: number, maxHz: number): number {
  return Math.log(hz / minHz) / Math.log(maxHz / minHz);
}

/**
 * The strongest peak of a float spectrum (dB per bin) between minHz and
 * maxHz, refined by parabolic interpolation over its neighbours. null when
 * there is no finite bin in that range.
 */
export function peakFrequency(db: ArrayLike<number>, sampleRate: number, minHz = 20, maxHz = Infinity): { hz: number; db: number } | null {
  const bins = db.length;
  if (bins < 3 || !(sampleRate > 0)) return null;
  const hzPerBin = sampleRate / 2 / bins;
  const first = Math.max(1, Math.ceil(minHz / hzPerBin));
  const last = Math.min(bins - 2, Math.floor(maxHz / hzPerBin));
  let k = -1;
  let best = -Infinity;
  for (let i = first; i <= last; i++) {
    if (db[i] > best) {
      best = db[i];
      k = i;
    }
  }
  if (k < 0 || !Number.isFinite(best)) return null;
  const a = db[k - 1];
  const c = db[k + 1];
  let p = 0;
  // A neighbour outside the range may not pull the answer out of it.
  const inside = (k - 1) * hzPerBin >= minHz && (k + 1) * hzPerBin <= maxHz;
  if (inside && Number.isFinite(a) && Number.isFinite(c)) {
    const den = a - 2 * best + c;
    if (den < 0) p = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den));
  }
  return { hz: (k + p) * hzPerBin, db: p === 0 ? best : best - 0.25 * (a - c) * p };
}

/** "440 Hz", "1.00 kHz", "12.5 kHz". */
export function formatHz(hz: number): string {
  if (!Number.isFinite(hz) || hz < 0) return "--";
  if (hz < 999.5) return `${Math.round(hz)} Hz`;
  if (hz < 9995) return `${(hz / 1000).toFixed(2)} kHz`;
  return `${(hz / 1000).toFixed(1)} kHz`;
}

/** A signed dB readout: "+1.2", "-6.0", "-inf" for silence. */
export function formatDb(db: number, digits = 1): string {
  if (db === -Infinity || Number.isNaN(db)) return "-inf";
  if (db === Infinity) return "+inf";
  const s = Math.abs(db).toFixed(digits);
  // A value that rounds to zero is "+0.0", never "-0.0".
  return Number(s) === 0 || db > 0 ? `+${s}` : `-${s}`;
}

/**
 * Where a scope trace should start so a periodic signal stands still: the
 * first rising zero crossing in samples[1..searchEnd) that comes after the
 * signal was below -hysteresis (so noise around zero does not trigger it).
 * -1 when there is none.
 */
export function findTrigger(samples: ArrayLike<number>, searchEnd: number, hysteresis = 0.01): number {
  const end = Math.min(searchEnd, samples.length);
  let armed = false;
  for (let i = 1; i < end; i++) {
    if (samples[i - 1] < -hysteresis) armed = true;
    if (armed && samples[i - 1] < 0 && samples[i] >= 0) return i;
  }
  return -1;
}

/** Milliseconds per graticule division for a trace of `samples` over `divisions`. */
export function msPerDivision(samples: number, sampleRate: number, divisions: number): number {
  return (samples / sampleRate / divisions) * 1000;
}

/**
 * Phase correlation of two channels, -1 (out of phase) .. +1 (mono). null
 * when either channel is silent, where it means nothing.
 */
export function correlation(left: ArrayLike<number>, right: ArrayLike<number>): number | null {
  const n = Math.min(left.length, right.length);
  let lr = 0;
  let ll = 0;
  let rr = 0;
  for (let i = 0; i < n; i++) {
    const l = left[i];
    const r = right[i];
    lr += l * r;
    ll += l * l;
    rr += r * r;
  }
  const den = Math.sqrt(ll * rr);
  if (!(den > 1e-12)) return null;
  return Math.max(-1, Math.min(1, lr / den));
}

/**
 * Left/right balance in dB (positive: left louder), clamped to ±limit. null
 * when both channels are silent.
 */
export function balanceDb(left: ArrayLike<number>, right: ArrayLike<number>, limit = 40): number | null {
  let ll = 0;
  let rr = 0;
  for (let i = 0; i < left.length; i++) ll += left[i] * left[i];
  for (let i = 0; i < right.length; i++) rr += right[i] * right[i];
  if (!(ll > 1e-12) && !(rr > 1e-12)) return null;
  if (!(rr > 1e-12)) return limit;
  if (!(ll > 1e-12)) return -limit;
  return Math.max(-limit, Math.min(limit, 10 * Math.log10(ll / rr)));
}

/**
 * A goniometer point: mid (L+R) up, side to the left for left-only and to
 * the right for right-only. Unit-scaled: |x|, |y| ≤ √2 for samples in -1..1.
 */
export function msPoint(l: number, r: number): { x: number; y: number } {
  return { x: (r - l) * Math.SQRT1_2, y: (l + r) * Math.SQRT1_2 };
}

/**
 * A VU reading from a block's RMS: sine-referenced (+3 dB, so a sine's RMS
 * reads its peak level) and aligned so refDbfs reads 0 VU.
 */
export function rmsToVu(rms: number, refDbfs = -18): number {
  return toDb(rms) + 3 - refDbfs;
}

/**
 * Needle position (0..1 of the arc) for a VU reading. A VU scale is linear in
 * voltage with +3 VU at full deflection, so 0 VU sits at about 71%. Pins a
 * little past either end.
 */
export function vuPosition(vu: number): number {
  if (!(vu > -60)) return 0;
  return Math.min(1.04, Math.pow(10, (vu - 3) / 20));
}

/**
 * The waterfall's colour for an intensity 0..1, in the LCD palette: glass,
 * dark green, LCD green, amber, red, then near white at the top.
 */
const HEAT: Array<[number, [number, number, number]]> = [
  [0, [7, 11, 10]],
  [0.3, [16, 58, 44]],
  [0.55, [125, 219, 176]],
  [0.75, [242, 184, 75]],
  [0.9, [255, 107, 90]],
  [1, [255, 236, 228]],
];

export function heatColour(t: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  for (let i = 1; i < HEAT.length; i++) {
    const [p1, c1] = HEAT[i];
    if (v <= p1) {
      const [p0, c0] = HEAT[i - 1];
      const k = (v - p0) / (p1 - p0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * k),
        Math.round(c0[1] + (c1[1] - c0[1]) * k),
        Math.round(c0[2] + (c1[2] - c0[2]) * k),
      ];
    }
  }
  return HEAT[HEAT.length - 1][1];
}
