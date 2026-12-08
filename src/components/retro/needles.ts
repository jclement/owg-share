/**
 * A pair of analogue VU meters: sine-referenced RMS with 0 VU at -12 dBFS
 * (so mastered music swings round 0 rather than sitting pinned), a voltage-linear scale from -20 to +3 VU
 * with the red zone above 0, needle ballistics close to a real VU's, and a
 * PEAK lamp lit by any sample within 1 dB of full scale.
 */

import { ballistics, blockLevel } from "../../lib/vu";
import { formatDb, rmsToVu, vuPosition } from "../../lib/vizMath";
import { LCD, font, label, readStereo, surface, type DisplayState, type DrawInput, type StepInput, type Surfaces } from "./canvas";

export const VU_REF_DBFS = -12;
const SWEEP = (48 * Math.PI) / 180;
const PEAK_LAMP = Math.pow(10, -1 / 20);
const LAMP_MS = 700;

export function stepNeedles(surfaces: Surfaces, input: StepInput, s: DisplayState): boolean {
  const { active, dt, now, reducedMotion } = input;
  const targets: [number, number] = [0, 0];
  if (active) {
    const chans = readStereo(input.graph, s);
    for (let ch = 0; ch < 2; ch++) {
      const { rms, peak } = blockLevel(chans[ch]);
      targets[ch] = vuPosition(rmsToVu(rms, VU_REF_DBFS));
      if (peak >= PEAK_LAMP) s.lamps[ch] = now;
    }
  }
  let moving = false;
  for (let ch = 0; ch < 2; ch++) {
    // A VU needle takes about 300 ms to reach a step: a 65 ms time constant.
    s.needles[ch] = ballistics(s.needles[ch], targets[ch], dt, reducedMotion ? 250 : 65, reducedMotion ? 600 : 65);
    // Keep drawing until the needle rests and the PEAK lamp has gone out.
    if (s.needles[ch] > 0.002 || now - s.lamps[ch] < LAMP_MS) moving = true;
  }
  s.live = active;
  drawNeedles(surfaces, input, s);
  return moving;
}

/** The VU reading a needle position stands for. */
function positionToVu(pos: number): number {
  return pos > 0 ? 20 * Math.log10(pos) + 3 : -Infinity;
}

export function drawNeedles(surfaces: Surfaces, input: DrawInput, s: DisplayState) {
  const sf = surface(surfaces.screen);
  if (!sf) return;
  const { g, w, h } = sf;
  const gap = 10;
  const mw = (w - gap) / 2;
  for (let ch = 0; ch < 2; ch++) drawMeter(g, ch * (mw + gap), mw, h, ch === 0 ? "L" : "R", s.needles[ch], input.now - s.lamps[ch] < LAMP_MS, s.live || s.needles[ch] > 0.002);
}

function drawMeter(g: CanvasRenderingContext2D, x: number, mw: number, h: number, name: string, pos: number, lamp: boolean, showValue: boolean) {
  g.save();
  g.beginPath();
  if (g.roundRect) g.roundRect(x + 0.5, 0.5, mw - 1, h - 1, 4);
  else g.rect(x + 0.5, 0.5, mw - 1, h - 1);
  g.strokeStyle = LCD.gridStrong;
  g.lineWidth = 1;
  g.stroke();
  g.clip();

  const R = Math.min((mw / 2 - 10) / Math.sin(SWEEP), h * 1.25);
  const cx = x + mw / 2;
  const cy = 14 + R;
  const angle = (p: number) => -SWEEP + p * 2 * SWEEP;
  const at = (a: number, r: number): [number, number] => [cx + Math.sin(a) * r, cy - Math.cos(a) * r];

  // Scale arc: green to 0 VU, a thick red band above.
  const zero = vuPosition(0);
  g.lineWidth = 1.25;
  g.strokeStyle = LCD.ink;
  g.beginPath();
  g.arc(cx, cy, R, -Math.PI / 2 + angle(0), -Math.PI / 2 + angle(zero));
  g.stroke();
  g.lineWidth = 4;
  g.strokeStyle = LCD.high;
  g.beginPath();
  g.arc(cx, cy, R - 1.5, -Math.PI / 2 + angle(zero), -Math.PI / 2 + angle(1));
  g.stroke();

  const narrow = mw < 200;
  const marks = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3];
  const named = narrow ? [-20, -10, -5, -3, 0, 3] : [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3];
  g.lineWidth = 1;
  for (const vu of marks) {
    const a = angle(vuPosition(vu));
    const major = named.includes(vu);
    const [ax, ay] = at(a, R + 1);
    const [bx, by] = at(a, R - (major ? 7 : 4));
    g.strokeStyle = vu > 0 ? LCD.high : LCD.ink;
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.stroke();
    if (major) {
      const [lx, ly] = at(a, R - 14);
      label(g, vu > 0 ? `+${vu}` : `${vu}`, lx, ly, "center", vu > 0 ? LCD.high : LCD.label, 8);
    }
  }

  // Legends.
  g.font = font(11, 600);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = LCD.label;
  g.fillText("VU", cx, h - 27);
  label(g, name, x + 6, h - 9, "left", LCD.ink, 10);
  label(g, `0 VU = ${VU_REF_DBFS} dBFS`, cx, h - 12, "center", LCD.label, narrow ? 7 : 8);
  label(g, showValue ? formatDb(positionToVu(pos)) : "--", x + mw - 6, h - 9, "right", LCD.ink, 10);

  // PEAK lamp.
  const lx = x + mw - 9;
  g.beginPath();
  g.arc(lx, 9, 3, 0, Math.PI * 2);
  g.fillStyle = lamp ? LCD.high : "rgba(255, 107, 90, 0.16)";
  g.fill();
  label(g, "PK", lx - 6, 9, "right", lamp ? LCD.high : LCD.label, 8);

  // Needle, with a soft glow, from a pivot below the window.
  const a = angle(Math.max(-0.02, Math.min(1.04, pos)));
  const [tx, ty] = at(a, R + 3);
  g.lineCap = "round";
  g.strokeStyle = LCD.white;
  g.globalAlpha = 0.2;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(tx, ty);
  g.stroke();
  g.globalAlpha = 1;
  g.lineWidth = 1.5;
  g.stroke();
  g.restore();
}
