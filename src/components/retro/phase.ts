/**
 * Phase scope: a goniometer (mid up, left-only along the upper-left
 * diagonal, right-only along the upper-right, out-of-phase flat) with a
 * slow auto-gain so quiet material still fills it, beside a correlation bar
 * (+1 mono, 0 wide, -1 out of phase), the L/R balance and the gain in use.
 */

import { ballistics } from "../../lib/vu";
import { balanceDb, correlation, formatDb, msPoint } from "../../lib/vizMath";
import { LCD, label, readStereo, surface, type DisplayState, type DrawInput, type StepInput, type Surfaces } from "./canvas";

/** Auto-gain limits: a full-scale point fits at the lowest gain. */
const MIN_GAIN = 0.7;
const MAX_GAIN = 16;

export function gonioGain(peak: number): number {
  return Math.max(MIN_GAIN, Math.min(MAX_GAIN, 0.9 / Math.max(peak, 1e-6)));
}

export function stepPhase(surfaces: Surfaces, input: StepInput, s: DisplayState): boolean {
  const { active, dt, reducedMotion } = input;
  if (active) {
    const [l, r] = readStereo(input.graph, s);
    const c = correlation(l, r);
    s.corrValid = c !== null;
    s.corr = ballistics(s.corr, c ?? 0, dt, reducedMotion ? 250 : 120, reducedMotion ? 600 : 300);
    s.balance = balanceDb(l, r);
    let peak = 0;
    for (let i = 0; i < l.length; i++) {
      const p = msPoint(l[i], r[i]);
      peak = Math.max(peak, Math.abs(p.x), Math.abs(p.y));
    }
    // Rise quickly (never overshoot the box for long), let go slowly.
    s.gonioPeak = ballistics(s.gonioPeak, peak, dt, 40, 1500);
  } else {
    s.corr = 0;
    s.corrValid = false;
    s.balance = null;
    s.gonioPeak = 0;
  }
  s.live = active;
  drawPhase(surfaces, input, s, active && !reducedMotion);
  return false;
}

export function drawPhase(surfaces: Surfaces, _input: DrawInput, s: DisplayState, trails = false) {
  // With trails, the scope area is faded rather than cleared: phosphor.
  const sf = surface(surfaces.screen, false);
  if (!sf) return;
  const { g, w, h } = sf;
  const size = Math.min(h, w * 0.45);
  const R = size / 2 - 3;
  const cx = size / 2;
  const cy = size / 2;

  if (trails) {
    g.clearRect(size, 0, w - size, h);
    // Fade what is there towards transparent: the last frames linger.
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "rgba(0, 0, 0, 0.6)";
    g.fillRect(0, 0, size, h);
    g.globalCompositeOperation = "source-over";
  } else {
    g.clearRect(0, 0, w, h);
  }

  // Graticule: the diamond of full scale, the L/R diagonals, M and S axes.
  g.lineWidth = 1;
  g.strokeStyle = LCD.grid;
  g.beginPath();
  g.moveTo(cx, cy - R);
  g.lineTo(cx + R, cy);
  g.lineTo(cx, cy + R);
  g.lineTo(cx - R, cy);
  g.closePath();
  g.moveTo(cx, cy - R);
  g.lineTo(cx, cy + R);
  g.moveTo(cx - R, cy);
  g.lineTo(cx + R, cy);
  g.stroke();
  g.strokeStyle = LCD.gridStrong;
  g.beginPath();
  const d = R * Math.SQRT1_2;
  g.moveTo(cx - d, cy - d);
  g.lineTo(cx + d, cy + d);
  g.moveTo(cx + d, cy - d);
  g.lineTo(cx - d, cy + d);
  g.stroke();
  label(g, "L", cx - d + 2, cy - d + 4, "left", LCD.label, 8);
  label(g, "R", cx + d - 2, cy - d + 4, "right", LCD.label, 8);
  label(g, "M", cx + 3, 6, "left", LCD.label, 8);
  label(g, "S", cx + R - 1, cy - 6, "right", LCD.label, 8);

  const live = s.live && s.timeL && s.timeR;
  const gain = gonioGain(s.gonioPeak);
  if (live) {
    const l = s.timeL!;
    const r = s.timeR!;
    const k = gain * R;
    g.save();
    g.beginPath();
    g.rect(0, 0, size, h);
    g.clip();
    g.beginPath();
    for (let i = 0; i < l.length; i++) {
      const p = msPoint(l[i], r[i]);
      const x = cx + p.x * k;
      const y = cy - p.y * k;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.strokeStyle = LCD.ink;
    g.globalAlpha = 0.55;
    g.lineWidth = 1;
    g.stroke();
    g.globalAlpha = 1;
    g.restore();
  }

  // Readout panel.
  const x0 = size + 14;
  const x1 = w - 4;
  const pw = x1 - x0;
  if (pw < 60) return;
  const valid = live && s.corrValid;
  label(g, "CORRELATION", x0, 8, "left");
  label(g, valid ? (s.corr >= 0 ? "+" : "") + s.corr.toFixed(2) : "--", x1, 9, "right", valid && s.corr < 0 ? LCD.high : LCD.ink, 14);

  const by = 24;
  const bh = 10;
  const zero = x0 + pw / 2;
  g.fillStyle = LCD.dim;
  g.fillRect(x0, by, pw, bh);
  if (valid) {
    const x = zero + (s.corr * pw) / 2;
    g.fillStyle = s.corr >= 0.3 ? LCD.ink : s.corr >= 0 ? LCD.mid : LCD.high;
    g.fillRect(Math.min(zero, x), by + 2, Math.abs(x - zero), bh - 4);
    g.fillStyle = LCD.white;
    g.fillRect(Math.round(x) - 1, by - 2, 2, bh + 4);
  }
  g.fillStyle = LCD.gridStrong;
  for (const t of [-1, -0.5, 0, 0.5, 1]) {
    const x = Math.round(zero + (t * pw) / 2 - (t === 1 ? 1 : 0));
    g.fillRect(x, by + bh, 1, t === 0 ? 5 : 3);
  }
  label(g, "-1", x0, by + bh + 9, "left", LCD.label, 8);
  label(g, "0", zero, by + bh + 9, "center", LCD.label, 8);
  label(g, "+1", x1, by + bh + 9, "right", LCD.label, 8);

  const rowY = Math.min(h - 18, by + bh + 26);
  const bal = live ? s.balance : null;
  const balText = bal === null ? "--" : Math.abs(bal) < 0.05 ? "C  0.0 dB" : `${bal > 0 ? "L" : "R"} ${Math.abs(bal).toFixed(1)} dB`;
  label(g, "BAL", x0, rowY, "left");
  label(g, balText, x1, rowY, "right", LCD.ink, 10);
  label(g, "GAIN", x0, rowY + 13, "left");
  label(g, live ? `${formatDb(20 * Math.log10(gain), 0)} dB` : "--", x1, rowY + 13, "right", LCD.ink, 10);
}
