/**
 * Spectrogram waterfall: time runs right to left, frequency up a log axis
 * (30 Hz to 20 kHz), and each bin's level in dBFS is a colour from the LCD
 * palette. The history lives in an offscreen canvas at device resolution, so
 * a frame only shifts it a column and paints one new one.
 */

import { analyserToDbfs, heatColour, logBinRanges, logPosition, maxIn, unit } from "../../lib/vizMath";
import { LCD, devicePixelRatio, label, readSpectrumDb, surface, topHz, type DisplayState, type DrawInput, type StepInput, type Surfaces } from "./canvas";

const MIN_HZ = 30;
const FLOOR_DB = -100;
const CEIL_DB = -12;
const AXIS_W = 26;
const LEGEND_W = 22;

function plotWidth(w: number): number {
  return Math.max(1, w - AXIS_W - (w > 260 ? LEGEND_W : 0));
}

/** The history buffer, (re)made at the plot's device size; old history is kept, scaled. */
function historyBuffer(s: DisplayState, wPx: number, hPx: number): HTMLCanvasElement | null {
  const old = s.fall;
  if (old && old.width === wPx && old.height === hPx) return old;
  if (typeof document === "undefined") return null;
  const buf = document.createElement("canvas");
  buf.width = wPx;
  buf.height = hPx;
  const g = buf.getContext("2d");
  if (!g) return null;
  g.fillStyle = LCD.glass;
  g.fillRect(0, 0, wPx, hPx);
  if (old) g.drawImage(old, 0, 0, wPx, hPx);
  s.fall = buf;
  s.fallColumn = null;
  return buf;
}

export function stepWaterfall(surfaces: Surfaces, input: StepInput, s: DisplayState): boolean {
  const canvas = surfaces.screen;
  if (input.active && canvas) {
    const dpr = devicePixelRatio();
    const wPx = Math.max(1, Math.round(plotWidth(canvas.clientWidth) * dpr));
    const hPx = Math.max(1, Math.round(canvas.clientHeight * dpr));
    const buf = historyBuffer(s, wPx, hPx);
    const bg = buf?.getContext("2d");
    if (buf && bg) {
      const db = readSpectrumDb(input.graph, s);
      const key = `${hPx}:${db.length}:${input.sampleRate}`;
      if (s.fallKey !== key) {
        s.fallRows = logBinRanges(hPx, db.length, input.sampleRate, MIN_HZ, topHz(input.sampleRate));
        s.fallKey = key;
      }
      // One CSS pixel of history per frame.
      const col = Math.max(1, Math.round(dpr));
      bg.drawImage(buf, -col, 0);
      if (!s.fallColumn || s.fallColumn.width !== col || s.fallColumn.height !== hPx) s.fallColumn = bg.createImageData(col, hPx);
      const px = s.fallColumn.data;
      for (let y = 0; y < hPx; y++) {
        const [lo, hi] = s.fallRows[hPx - 1 - y];
        const [r, g, b] = heatColour(unit(analyserToDbfs(maxIn(db, lo, hi)), FLOOR_DB, CEIL_DB));
        for (let x = 0; x < col; x++) {
          const o = (y * col + x) * 4;
          px[o] = r;
          px[o + 1] = g;
          px[o + 2] = b;
          px[o + 3] = 255;
        }
      }
      bg.putImageData(s.fallColumn, wPx - col, 0);
    }
  }
  s.live = input.active;
  drawWaterfall(surfaces, input, s);
  return false;
}

export function drawWaterfall(surfaces: Surfaces, input: DrawInput, s: DisplayState) {
  const sf = surface(surfaces.screen);
  if (!sf) return;
  const { g, w, h } = sf;
  const pw = plotWidth(w);
  const top = topHz(input.sampleRate);

  g.fillStyle = LCD.glass;
  g.fillRect(AXIS_W, 0, pw, h);
  if (s.fall) g.drawImage(s.fall, AXIS_W, 0, pw, h);

  // Frequency axis: ticks every decade step, labels at 100, 1k, 10k.
  g.fillStyle = LCD.gridStrong;
  for (const hz of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    if (hz >= top) continue;
    const y = Math.round(h - logPosition(hz, MIN_HZ, top) * h);
    const major = hz === 100 || hz === 1000 || hz === 10000;
    g.fillRect(AXIS_W - (major ? 5 : 3), y, major ? 5 : 3, 1);
    if (major) label(g, hz >= 1000 ? `${hz / 1000}k` : `${hz}`, AXIS_W - 7, y, "right");
  }
  label(g, "Hz", 1, h - 5, "left", LCD.label, 8);

  // Colour legend: dBFS of the scale's top and bottom.
  if (w - AXIS_W - pw >= LEGEND_W) {
    const x = AXIS_W + pw + 5;
    const steps = 24;
    for (let i = 0; i < steps; i++) {
      const [r, gg, b] = heatColour(1 - i / (steps - 1));
      g.fillStyle = `rgb(${r}, ${gg}, ${b})`;
      g.fillRect(x, 2 + (i * (h - 4)) / steps, 4, (h - 4) / steps + 0.5);
    }
    label(g, `${CEIL_DB}`, w, 6, "right", LCD.label, 8);
    label(g, `${FLOOR_DB}`, w, h - 6, "right", LCD.label, 8);
    label(g, "dB", w, h / 2, "right", LCD.label, 8);
  }
}
