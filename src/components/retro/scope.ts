/**
 * Stereo oscilloscope: the left channel in the top lane, the right in the
 * bottom one, triggered on the left channel's rising zero crossing so a
 * steady tone stands still. Readouts: each channel's sample peak in dBFS, the
 * timebase, and whether the trace is triggered or free-running.
 */

import { blockLevel, toDb } from "../../lib/vu";
import { findTrigger, formatDb, msPerDivision } from "../../lib/vizMath";
import { LCD, label, readStereo, surface, type DisplayState, type DrawInput, type StepInput, type Surfaces } from "./canvas";

const DIVISIONS = 8;

export function stepScope(surfaces: Surfaces, input: StepInput, s: DisplayState): boolean {
  if (input.active) readStereo(input.graph, s);
  s.live = input.active;
  drawScope(surfaces, input, s);
  return false;
}

export function drawScope(surfaces: Surfaces, input: DrawInput, s: DisplayState) {
  const sf = surface(surfaces.screen);
  if (!sf) return;
  const { g, w, h } = sf;
  const laneH = (h - 1) / 2;

  // Graticule: eight time divisions; per lane a centre line and ±50%.
  g.lineWidth = 1;
  g.strokeStyle = LCD.grid;
  g.beginPath();
  for (let d = 1; d < DIVISIONS; d++) {
    const x = Math.round((d / DIVISIONS) * w) + 0.5;
    g.moveTo(x, 0);
    g.lineTo(x, h);
  }
  for (let lane = 0; lane < 2; lane++) {
    const mid = lane * (laneH + 1) + laneH / 2;
    for (const f of [-0.5, 0.5]) {
      const y = Math.round(mid + f * (laneH / 2 - 2)) + 0.5;
      g.moveTo(0, y);
      g.lineTo(w, y);
    }
  }
  g.stroke();
  g.strokeStyle = LCD.gridStrong;
  g.beginPath();
  for (let lane = 0; lane < 2; lane++) {
    const mid = Math.round(lane * (laneH + 1) + laneH / 2) + 0.5;
    g.moveTo(0, mid);
    g.lineTo(w, mid);
  }
  const split = Math.round(laneH) + 0.5;
  g.moveTo(0, split);
  g.lineTo(w, split);
  g.stroke();

  const live = s.live && s.timeL && s.timeR && input.sampleRate > 0;
  const n = s.timeL?.length ?? 0;
  const span = Math.max(2, Math.floor(n / 2));
  const trigger = live ? findTrigger(s.timeL!, n - span) : -1;
  const start = Math.max(0, trigger);

  const channels = [
    { name: "L", data: s.timeL, colour: LCD.ink },
    { name: "R", data: s.timeR, colour: LCD.mid },
  ];
  channels.forEach((ch, lane) => {
    const top = lane * (laneH + 1);
    const mid = top + laneH / 2;
    const amp = laneH / 2 - 2;
    if (live && ch.data) {
      const data = ch.data;
      g.beginPath();
      for (let i = 0; i < span; i++) {
        const v = Math.max(-1, Math.min(1, data[start + i] ?? 0));
        const x = (i / (span - 1)) * w;
        const y = mid - v * amp;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.lineJoin = "round";
      g.strokeStyle = ch.colour;
      g.globalAlpha = 0.18;
      g.lineWidth = 3.5;
      g.stroke();
      g.globalAlpha = 1;
      g.lineWidth = 1.25;
      g.stroke();
    }
    const peak = live && ch.data ? toDb(blockLevel(ch.data).peak) : NaN;
    label(g, ch.name, 3, top + 7, "left", ch.colour);
    label(g, live ? `${formatDb(peak)} dBFS PK` : "--", 14, top + 7, "left");
  });

  label(g, live ? `${msPerDivision(span, input.sampleRate, DIVISIONS).toFixed(2)} ms/div` : "-- ms/div", w - 3, h - 6, "right");
  label(g, live ? (trigger >= 0 ? "TRIG L ↑" : "FREE RUN") : "", w - 3, 7, "right", trigger >= 0 ? LCD.label : LCD.mid);
}
