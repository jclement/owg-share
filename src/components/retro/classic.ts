/**
 * The deck's first display: segmented L/R level meters over a log-spaced
 * spectrum with falling caps. (Moved here unchanged from RetroPlayer.)
 */

import { ballistics, blockLevel, dbToMeter, spectrumBands, stepPeak, toDb } from "../../lib/vu";
import { LCD, fitCanvas, ledColour, type DisplayState, type StepInput, type Surfaces } from "./canvas";

function drawMeters(canvas: HTMLCanvasElement, levels: [number, number], peaks: [number, number]) {
  const g = fitCanvas(canvas);
  if (!g) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  g.clearRect(0, 0, w, h);
  const rowGap = 4;
  const rowH = (h - rowGap) / 2;
  const seg = 4;
  const gap = 2;
  const count = Math.max(8, Math.floor((w + gap) / (seg + gap)));
  for (let ch = 0; ch < 2; ch++) {
    const y = ch * (rowH + rowGap);
    const lit = Math.round(levels[ch] * count);
    const peak = Math.min(count - 1, Math.round(peaks[ch] * count) - 1);
    for (let i = 0; i < count; i++) {
      const pos = i / count;
      g.fillStyle = i < lit || (i === peak && peak > 0) ? ledColour(pos) : LCD.dim;
      g.fillRect(i * (seg + gap), y, seg, rowH);
    }
  }
}

function drawSpectrum(canvas: HTMLCanvasElement, bands: number[], caps: number[]) {
  const g = fitCanvas(canvas);
  if (!g) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  g.clearRect(0, 0, w, h);
  const n = bands.length;
  if (!n) return;
  const gap = 2;
  const barW = (w - gap * (n - 1)) / n;
  const block = 3;
  const rows = Math.max(4, Math.floor((h + 1) / (block + 1)));
  for (let b = 0; b < n; b++) {
    const x = b * (barW + gap);
    const lit = Math.round(bands[b] * rows);
    const cap = Math.min(rows - 1, Math.round(caps[b] * rows));
    for (let r = 0; r < rows; r++) {
      const y = h - (r + 1) * (block + 1) + 1;
      const on = r < lit;
      g.fillStyle = on ? ledColour(r / rows) : r === cap && cap > 0 ? LCD.cap : LCD.dim;
      g.fillRect(x, y, barW, block);
    }
  }
}

export function bandCount(canvas: HTMLCanvasElement): number {
  return Math.max(12, Math.min(32, Math.floor(canvas.clientWidth / 9)));
}

function fitBands(s: DisplayState, n: number) {
  if (s.bands.length !== n) s.bands = Array.from({ length: n }, () => 0);
  if (s.caps.length !== n) s.caps = Array.from({ length: n }, () => ({ value: 0, at: 0 }));
}

export function drawClassic(surfaces: Surfaces, s: DisplayState) {
  if (surfaces.meter) drawMeters(surfaces.meter, s.levels, [s.peaks[0].value, s.peaks[1].value]);
  if (surfaces.spectrum) {
    fitBands(s, bandCount(surfaces.spectrum));
    drawSpectrum(surfaces.spectrum, s.bands, s.caps.map((c) => c.value));
  }
}

/** One frame: read, apply ballistics, draw. True while anything is still moving. */
export function stepClassic(surfaces: Surfaces, input: StepInput, s: DisplayState): boolean {
  const { graph, active, now, dt, reducedMotion, sampleRate } = input;
  const attack = reducedMotion ? 250 : 12;
  const release = reducedMotion ? 600 : 280;

  if (!s.timeData || s.timeData.length !== graph.left.fftSize) s.timeData = new Float32Array(graph.left.fftSize);
  const channels = [graph.left, graph.right];
  let moving = false;
  for (let ch = 0; ch < 2; ch++) {
    let target = 0;
    if (active) {
      channels[ch].getFloatTimeDomainData(s.timeData);
      const { rms } = blockLevel(s.timeData);
      // +3 dB so a full-scale sine reads full scale, as on a VU.
      target = dbToMeter(toDb(rms) + 3, -48);
    }
    s.levels[ch] = ballistics(s.levels[ch], target, dt, attack, release);
    s.peaks[ch] = reducedMotion ? { value: 0, at: now } : stepPeak(s.peaks[ch], s.levels[ch], now);
    if (s.levels[ch] > 0.002 || s.peaks[ch].value > 0.002) moving = true;
  }

  const spec = surfaces.spectrum;
  if (spec) {
    const n = bandCount(spec);
    fitBands(s, n);
    let targets: number[] = Array.from({ length: n }, () => 0);
    if (active) {
      if (!s.freqData || s.freqData.length !== graph.spectrum.frequencyBinCount) s.freqData = new Uint8Array(graph.spectrum.frequencyBinCount);
      graph.spectrum.getByteFrequencyData(s.freqData);
      targets = spectrumBands(s.freqData, sampleRate, n);
    }
    for (let b = 0; b < n; b++) {
      s.bands[b] = ballistics(s.bands[b], targets[b], dt, reducedMotion ? 250 : 10, reducedMotion ? 600 : 180);
      s.caps[b] = reducedMotion ? { value: 0, at: now } : stepPeak(s.caps[b], s.bands[b], now, 400, 0.9);
      if (s.bands[b] > 0.002 || s.caps[b].value > 0.002) moving = true;
    }
  }
  drawClassic(surfaces, s);
  return moving;
}
