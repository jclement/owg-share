/**
 * Meter math for the retro audio player: levels, ballistics, peak hold,
 * spectrum bands and the LCD clock. Pure functions, so the drawing loop in
 * RetroPlayer stays thin and this part is tested on its own.
 */

/** RMS and absolute peak of a block of time-domain samples (-1..1). */
export function blockLevel(samples: ArrayLike<number>): { rms: number; peak: number } {
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sum += s * s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }
  return { rms: samples.length ? Math.sqrt(sum / samples.length) : 0, peak };
}

/** Linear amplitude to dBFS; silence is -Infinity. */
export function toDb(amplitude: number): number {
  return amplitude > 0 ? 20 * Math.log10(amplitude) : -Infinity;
}

/** dBFS to a 0..1 meter position over [floorDb, 0]. */
export function dbToMeter(db: number, floorDb = -48): number {
  if (!(db > floorDb)) return 0;
  if (db >= 0) return 1;
  return (db - floorDb) / -floorDb;
}

/**
 * One step of meter ballistics: rise with the attack time constant, fall with
 * the release one. dtMs is the time since the last step.
 */
export function ballistics(prev: number, target: number, dtMs: number, attackMs: number, releaseMs: number): number {
  const tau = target > prev ? attackMs : releaseMs;
  if (tau <= 0) return target;
  const k = 1 - Math.exp(-Math.max(0, dtMs) / tau);
  return prev + (target - prev) * k;
}

export interface PeakHold {
  value: number;
  /** Time (ms) the held value was set. */
  at: number;
}

/** Hold the highest recent value for holdMs, then let it fall at fallPerSec. */
export function stepPeak(hold: PeakHold, value: number, now: number, holdMs = 900, fallPerSec = 0.6): PeakHold {
  if (value >= hold.value) return { value, at: now };
  const age = now - hold.at;
  if (age <= holdMs) return hold;
  const fallen = hold.value - ((age - holdMs) / 1000) * fallPerSec;
  return fallen > value ? { value: fallen, at: hold.at } : { value, at: now };
}

/**
 * Group FFT magnitudes (AnalyserNode.getByteFrequencyData, 0..255) into
 * bandCount log-spaced bands between minHz and maxHz, each 0..1 (the loudest
 * bin in the band). Every band covers at least one bin.
 */
export function spectrumBands(
  freq: ArrayLike<number>,
  sampleRate: number,
  bandCount: number,
  minHz = 40,
  maxHz = 16000,
): number[] {
  const bins = freq.length;
  if (!bins || bandCount <= 0) return [];
  const hzPerBin = sampleRate / 2 / bins;
  const top = Math.min(maxHz, sampleRate / 2);
  const ratio = top / minHz;
  const out: number[] = [];
  let lastHi = -1;
  for (let b = 0; b < bandCount; b++) {
    const f0 = minHz * Math.pow(ratio, b / bandCount);
    const f1 = minHz * Math.pow(ratio, (b + 1) / bandCount);
    let lo = Math.max(Math.floor(f0 / hzPerBin), lastHi + 1);
    let hi = Math.max(Math.floor(f1 / hzPerBin), lo);
    lo = Math.min(lo, bins - 1);
    hi = Math.min(hi, bins - 1);
    let max = 0;
    for (let i = lo; i <= hi; i++) if (freq[i] > max) max = freq[i];
    out.push(max / 255);
    lastHi = hi;
  }
  return out;
}

/** LCD clock: m:ss or h:mm:ss, "-" prefixed for remaining time, --:-- when unknown. */
export function formatClock(seconds: number, negative = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) return negative ? "---:--" : "--:--";
  const t = Math.floor(seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const body = h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return negative ? `-${body}` : body;
}
