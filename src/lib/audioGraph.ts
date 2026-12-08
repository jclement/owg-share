/**
 * The Web Audio graph behind the retro player's meters:
 *
 *   <audio> -> MediaElementSource -> stereo (up-mix) -> splitter -> analyser L
 *                                                             \-> analyser R
 *                                    \-> spectrum analyser -> volume gain -> speakers
 *
 * Once an element is handed to createMediaElementSource its sound comes only
 * out of this graph, so the caller builds it only after the context is
 * running (see RetroPlayer), and keeps the element unrouted if anything here
 * throws.
 */

export interface AudioGraph {
  left: AnalyserNode;
  right: AnalyserNode;
  spectrum: AnalyserNode;
  gain: GainNode;
}

type AudioContextCtor = new () => AudioContext;

/** The AudioContext constructor, or null where Web Audio is missing. */
export function audioContextClass(win: unknown = typeof window === "undefined" ? undefined : window): AudioContextCtor | null {
  const w = win as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor } | undefined;
  return w?.AudioContext ?? w?.webkitAudioContext ?? null;
}

/**
 * Thrown by buildAudioGraph. bound says whether the element had already been
 * handed to createMediaElementSource: if so it can no longer play on its own,
 * and the caller must switch to a fresh element.
 */
export class AudioGraphError extends Error {
  constructor(readonly bound: boolean, readonly cause: unknown) {
    super(`Audio graph setup failed${bound ? " after binding the element" : ""}`);
    this.name = "AudioGraphError";
  }
}

export function buildAudioGraph(ctx: AudioContext, el: HTMLMediaElement, volume: number): AudioGraph {
  let left: AnalyserNode, right: AnalyserNode, spectrum: AnalyserNode, gain: GainNode, stereo: GainNode;
  // Everything downstream is built and wired first; the element is bound
  // last, so a failure here leaves it playing on its own.
  try {
    // A splitter's input is always discrete, so a mono file would light only
    // the left meter. Up-mix to two "speakers" channels first: mono is L = R.
    stereo = ctx.createGain();
    stereo.channelCount = 2;
    stereo.channelCountMode = "explicit";
    stereo.channelInterpretation = "speakers";

    const splitter = ctx.createChannelSplitter(2);
    left = ctx.createAnalyser();
    right = ctx.createAnalyser();
    for (const a of [left, right]) {
      a.fftSize = 1024;
      a.smoothingTimeConstant = 0;
    }

    spectrum = ctx.createAnalyser();
    spectrum.fftSize = 2048;
    spectrum.smoothingTimeConstant = 0.6;
    spectrum.minDecibels = -90;
    spectrum.maxDecibels = -15;

    gain = ctx.createGain();
    gain.gain.value = volume;

    stereo.connect(splitter);
    splitter.connect(left, 0);
    splitter.connect(right, 1);
    spectrum.connect(gain);
    gain.connect(ctx.destination);

    // The meter analysers lead nowhere audible; a silent path to the output
    // keeps every engine pulling audio through them.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    left.connect(sink);
    right.connect(sink);
    sink.connect(ctx.destination);
  } catch (e) {
    throw new AudioGraphError(false, e);
  }

  let source: MediaElementAudioSourceNode;
  try {
    source = ctx.createMediaElementSource(el);
  } catch (e) {
    // Refused: the element was not rerouted.
    throw new AudioGraphError(false, e);
  }
  try {
    source.connect(stereo);
    source.connect(spectrum);
  } catch (e) {
    throw new AudioGraphError(true, e);
  }

  return { left, right, spectrum, gain };
}
