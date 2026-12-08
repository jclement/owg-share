/**
 * Real-time analyser: the (L+R) spectrum on a log frequency axis, 20 Hz to
 * 20 kHz, against a dBFS graticule, with a peak-hold trace and a readout of
 * the strongest peak (frequency interpolated between bins). Levels are
 * calibrated so a sine's peak reads its own level.
 */

import { analyserToDbfs, formatDb, formatHz, logBinRanges, logPosition, maxIn, peakFrequency, unit } from "../../lib/vizMath";
import { LCD, label, readSpectrumDb, surface, topHz, type DisplayState, type DrawInput, type StepInput, type Surfaces } from "./canvas";

const MIN_HZ = 20;
const FLOOR_DB = -96;
const CEIL_DB = 0;
const LEFT = 24;
const BOTTOM = 11;
const HOLD_MS = 1200;
const FALL_DB_PER_S = 18;

function plot(w: number, h: number) {
  return { x0: LEFT, x1: w - 3, y0: 6, y1: h - BOTTOM };
}

export function stepRta(surfaces: Surfaces, input: StepInput, s: DisplayState): boolean {
  const canvas = surfaces.screen;
  if (input.active && canvas) {
    const { x0, x1 } = plot(canvas.clientWidth, canvas.clientHeight);
    const cols = Math.max(1, Math.round(x1 - x0));
    const db = readSpectrumDb(input.graph, s);
    const key = `${cols}:${db.length}:${input.sampleRate}`;
    if (s.rtaKey !== key) {
      s.rtaRanges = logBinRanges(cols, db.length, input.sampleRate, MIN_HZ, topHz(input.sampleRate));
      s.rtaCurve = new Float32Array(cols);
      s.rtaPeak = new Float32Array(cols).fill(-Infinity);
      s.rtaPeakAt = new Float64Array(cols);
      s.rtaKey = key;
    }
    const curve = s.rtaCurve!;
    const peak = s.rtaPeak!;
    const at = s.rtaPeakAt!;
    for (let i = 0; i < cols; i++) {
      const [lo, hi] = s.rtaRanges[i];
      const v = analyserToDbfs(maxIn(db, lo, hi));
      curve[i] = v;
      if (input.reducedMotion) continue;
      if (v >= peak[i]) {
        peak[i] = v;
        at[i] = input.now;
      } else if (input.now - at[i] > HOLD_MS) {
        peak[i] = Math.max(v, peak[i] - (FALL_DB_PER_S * input.dt) / 1000);
      }
    }
    // Only what the plot shows: a louder tone above 20 kHz is not the peak.
    const p = peakFrequency(db, input.sampleRate, MIN_HZ, topHz(input.sampleRate));
    s.rtaReadout = p ? { hz: p.hz, db: analyserToDbfs(p.db) } : null;
  } else {
    s.rtaKey = "";
    s.rtaReadout = null;
  }
  s.live = input.active;
  drawRta(surfaces, input, s);
  return false;
}

export function drawRta(surfaces: Surfaces, input: DrawInput, s: DisplayState) {
  const sf = surface(surfaces.screen);
  if (!sf) return;
  const { g, w, h } = sf;
  const { x0, x1, y0, y1 } = plot(w, h);
  const top = topHz(input.sampleRate);
  const xOf = (hz: number) => x0 + logPosition(hz, MIN_HZ, top) * (x1 - x0);
  const yOf = (db: number) => y1 - unit(db, FLOOR_DB, CEIL_DB) * (y1 - y0);

  // Graticule.
  g.lineWidth = 1;
  g.strokeStyle = LCD.grid;
  g.beginPath();
  const wide = x1 - x0 > 360;
  const ticks = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].filter((hz) => hz <= top);
  for (const hz of ticks) {
    const x = Math.round(xOf(hz)) + 0.5;
    g.moveTo(x, y0);
    g.lineTo(x, y1);
  }
  for (let db = CEIL_DB; db >= FLOOR_DB; db -= 12) {
    const y = Math.round(yOf(db)) + 0.5;
    g.moveTo(x0, y);
    g.lineTo(x1, y);
  }
  g.stroke();
  g.strokeStyle = LCD.gridStrong;
  g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0);
  for (let db = CEIL_DB; db >= FLOOR_DB; db -= 24) label(g, `${db}`, x0 - 3, yOf(db), "right", LCD.label, 8);
  for (const hz of ticks) {
    if (!wide && hz !== 100 && hz !== 1000 && hz !== 10000) continue;
    label(g, hz >= 1000 ? `${hz / 1000}k` : `${hz}`, xOf(hz), h - 5, "center", LCD.label, 8);
  }

  const curve = s.live ? s.rtaCurve : null;
  if (curve && curve.length) {
    const cols = curve.length;
    const step = (x1 - x0) / cols;
    // Filled spectrum.
    g.beginPath();
    g.moveTo(x0, y1);
    for (let i = 0; i < cols; i++) g.lineTo(x0 + (i + 0.5) * step, yOf(curve[i]));
    g.lineTo(x1, y1);
    g.closePath();
    const fill = g.createLinearGradient(0, y0, 0, y1);
    fill.addColorStop(0, "rgba(125, 219, 176, 0.45)");
    fill.addColorStop(1, "rgba(125, 219, 176, 0.04)");
    g.fillStyle = fill;
    g.fill();
    g.beginPath();
    for (let i = 0; i < cols; i++) {
      const x = x0 + (i + 0.5) * step;
      const y = yOf(curve[i]);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.strokeStyle = LCD.ink;
    g.lineWidth = 1.25;
    g.stroke();

    // Peak hold.
    const peak = s.rtaPeak;
    if (peak && !input.reducedMotion) {
      g.beginPath();
      let pen = false;
      for (let i = 0; i < cols; i++) {
        if (!Number.isFinite(peak[i])) {
          pen = false;
          continue;
        }
        const x = x0 + (i + 0.5) * step;
        const y = yOf(peak[i]);
        if (!pen) g.moveTo(x, y);
        else g.lineTo(x, y);
        pen = true;
      }
      g.strokeStyle = LCD.mid;
      g.globalAlpha = 0.8;
      g.lineWidth = 1;
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  const r = s.live ? s.rtaReadout : null;
  const shown = r && r.db > FLOOR_DB + 6;
  label(g, "dBFS L+R", x0 + 4, y0 + 7, "left", LCD.label, 8);
  label(g, shown ? `PK ${formatHz(r.hz)}  ${formatDb(r.db)} dB` : "PK --", x1 - 4, y0 + 8, "right", shown ? LCD.ink : LCD.label, 10);
  if (shown) {
    // Mark the peak's frequency at the foot of the plot.
    const x = xOf(Math.max(MIN_HZ, Math.min(top, r.hz)));
    g.fillStyle = LCD.white;
    g.beginPath();
    g.moveTo(x, y1 - 6);
    g.lineTo(x - 3, y1);
    g.lineTo(x + 3, y1);
    g.closePath();
    g.fill();
  }
}
