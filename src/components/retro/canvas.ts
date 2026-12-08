/**
 * Shared pieces for the retro deck's displays: the LCD palette, sizing a
 * canvas to its box, and the state every display keeps between frames.
 */

import type { AudioGraph } from "../../lib/audioGraph";
import type { PeakHold } from "../../lib/vu";

export const LCD = {
  ink: "#7ddbb0",
  low: "#7ddbb0",
  mid: "#f2b84b",
  high: "#ff6b5a",
  white: "#e7e9ec",
  glass: "#070b0a",
  dim: "rgba(125, 219, 176, 0.09)",
  grid: "rgba(125, 219, 176, 0.12)",
  gridStrong: "rgba(125, 219, 176, 0.26)",
  label: "rgba(125, 219, 176, 0.55)",
  cap: "rgba(231, 233, 236, 0.75)",
};

export const FONT_FAMILY = '"Geist Mono Variable", ui-monospace, "SFMono-Regular", Menlo, monospace';

export function font(px: number, weight = 500): string {
  return `${weight} ${px}px ${FONT_FAMILY}`;
}

/** Size a canvas's backing store to its CSS box at the device pixel ratio. */
export function fitCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const dpr = devicePixelRatio();
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext("2d");
  g?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return g;
}

export function devicePixelRatio(): number {
  return Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, 3);
}

export interface Surface {
  g: CanvasRenderingContext2D;
  /** CSS pixels. */
  w: number;
  h: number;
}

/** A fitted canvas, cleared, in CSS pixels; null if it cannot be drawn on. */
export function surface(canvas: HTMLCanvasElement | null, clear = true): Surface | null {
  if (!canvas) return null;
  const g = fitCanvas(canvas);
  if (!g) return null;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (clear) g.clearRect(0, 0, w, h);
  return { g, w, h };
}

export function ledColour(pos: number): string {
  return pos < 0.7 ? LCD.low : pos < 0.88 ? LCD.mid : LCD.high;
}

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign = "left", colour = LCD.label, px = 9) {
  g.font = font(px);
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillStyle = colour;
  g.fillText(text, x, y);
}

/** The canvases a display may draw on: the classic one uses two. */
export interface Surfaces {
  meter: HTMLCanvasElement | null;
  spectrum: HTMLCanvasElement | null;
  screen: HTMLCanvasElement | null;
}

/** What one animation step knows about the world. */
export interface StepInput {
  graph: AudioGraph;
  sampleRate: number;
  /** The element is playing (and so the analysers carry signal). */
  active: boolean;
  now: number;
  /** Milliseconds since the last step. */
  dt: number;
  reducedMotion: boolean;
}

/** What a redraw (resize, mode change, paused) knows. */
export interface DrawInput {
  /** 0 before Web Audio has started. */
  sampleRate: number;
  now: number;
  reducedMotion: boolean;
}

/** Everything the displays keep between frames. One per deck. */
export interface DisplayState {
  /** Time of the last drawn frame, 0 when the loop is at rest. */
  last: number;

  // Meters + spectrum.
  levels: [number, number];
  peaks: [PeakHold, PeakHold];
  bands: number[];
  caps: PeakHold[];
  timeData: Float32Array<ArrayBuffer> | null;
  freqData: Uint8Array<ArrayBuffer> | null;

  // Raw analyser reads for the technical displays.
  timeL: Float32Array<ArrayBuffer> | null;
  timeR: Float32Array<ArrayBuffer> | null;
  freqDb: Float32Array<ArrayBuffer> | null;
  /** The buffers above hold signal from the last step (playing). */
  live: boolean;

  // Phase scope.
  corr: number;
  corrValid: boolean;
  balance: number | null;
  gonioPeak: number;

  // Waterfall.
  fall: HTMLCanvasElement | null;
  fallRows: Array<[number, number]>;
  fallKey: string;
  fallColumn: ImageData | null;

  // Analyser.
  rtaKey: string;
  rtaRanges: Array<[number, number]>;
  rtaCurve: Float32Array<ArrayBuffer> | null;
  rtaPeak: Float32Array<ArrayBuffer> | null;
  rtaPeakAt: Float64Array<ArrayBuffer> | null;
  rtaReadout: { hz: number; db: number } | null;

  // VU needles (0..1 of the arc) and their PEAK lamps (time last lit).
  needles: [number, number];
  lamps: [number, number];
}

export function createDisplayState(): DisplayState {
  return {
    last: 0,
    levels: [0, 0],
    peaks: [{ value: 0, at: 0 }, { value: 0, at: 0 }],
    bands: [],
    caps: [],
    timeData: null,
    freqData: null,
    timeL: null,
    timeR: null,
    freqDb: null,
    live: false,
    corr: 0,
    corrValid: false,
    balance: null,
    gonioPeak: 0,
    fall: null,
    fallRows: [],
    fallKey: "",
    fallColumn: null,
    rtaKey: "",
    rtaRanges: [],
    rtaCurve: null,
    rtaPeak: null,
    rtaPeakAt: null,
    rtaReadout: null,
    needles: [0, 0],
    lamps: [-Infinity, -Infinity],
  };
}

/**
 * Drop the moving parts (meter levels, peak caps, needles, lamps, the
 * analyser's peak hold) back to rest. A display that is not showing is not stepped, so without this it
 * would come back showing the levels it had when it was left.
 */
export function restMotion(s: DisplayState): void {
  s.levels = [0, 0];
  s.peaks = [{ value: 0, at: 0 }, { value: 0, at: 0 }];
  s.bands = s.bands.map(() => 0);
  s.caps = s.caps.map(() => ({ value: 0, at: 0 }));
  s.needles = [0, 0];
  s.lamps = [-Infinity, -Infinity];
  // The analyser rebuilds its peak-hold buffer when its key is empty.
  s.rtaKey = "";
}

/** Read both channels' time-domain samples into the state's buffers. */
export function readStereo(graph: AudioGraph, s: DisplayState): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const n = graph.left.fftSize;
  if (!s.timeL || s.timeL.length !== n) s.timeL = new Float32Array(n);
  if (!s.timeR || s.timeR.length !== n) s.timeR = new Float32Array(n);
  graph.left.getFloatTimeDomainData(s.timeL);
  graph.right.getFloatTimeDomainData(s.timeR);
  return [s.timeL, s.timeR];
}

/** Read the (L+R) spectrum in dB per bin into the state's buffer. */
export function readSpectrumDb(graph: AudioGraph, s: DisplayState): Float32Array<ArrayBuffer> {
  const n = graph.spectrum.frequencyBinCount;
  if (!s.freqDb || s.freqDb.length !== n) s.freqDb = new Float32Array(n);
  graph.spectrum.getFloatFrequencyData(s.freqDb);
  return s.freqDb;
}

/** The top of the frequency axes: 20 kHz, or Nyquist below a 40 kHz rate. */
export function topHz(sampleRate: number): number {
  return sampleRate > 0 ? Math.min(20000, sampleRate / 2) : 20000;
}
