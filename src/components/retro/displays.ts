/**
 * The deck's displays behind one interface, so RetroPlayer's loop only says
 * which one is showing. Only the active display reads the analysers or draws.
 */

import type { DisplayModeId } from "../../lib/displayModes";
import type { DisplayState, DrawInput, StepInput, Surfaces } from "./canvas";
import { drawClassic, stepClassic } from "./classic";
import { drawNeedles, stepNeedles } from "./needles";
import { drawPhase, stepPhase } from "./phase";
import { drawRta, stepRta } from "./rta";
import { drawScope, stepScope } from "./scope";
import { drawWaterfall, stepWaterfall } from "./waterfall";

export { createDisplayState, restMotion, type DisplayState, type Surfaces } from "./canvas";

interface Display {
  /** Read the analysers (while playing), advance, draw. True while still settling. */
  step(surfaces: Surfaces, input: StepInput, s: DisplayState): boolean;
  /** Redraw what is held, reading nothing (resize, mode change, at rest). */
  draw(surfaces: Surfaces, input: DrawInput, s: DisplayState): void;
}

const DISPLAYS: Record<DisplayModeId, Display> = {
  meters: { step: stepClassic, draw: (surfaces, _input, s) => drawClassic(surfaces, s) },
  scope: { step: stepScope, draw: drawScope },
  phase: { step: stepPhase, draw: (surfaces, input, s) => drawPhase(surfaces, input, s) },
  waterfall: { step: stepWaterfall, draw: drawWaterfall },
  rta: { step: stepRta, draw: drawRta },
  vu: { step: stepNeedles, draw: drawNeedles },
};

export function stepDisplay(mode: DisplayModeId, surfaces: Surfaces, input: StepInput, s: DisplayState): boolean {
  return DISPLAYS[mode].step(surfaces, input, s);
}

export function drawDisplay(mode: DisplayModeId, surfaces: Surfaces, input: DrawInput, s: DisplayState): void {
  DISPLAYS[mode].draw(surfaces, input, s);
}
