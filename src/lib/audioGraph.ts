/**
 * The Web Audio graph behind the retro player's meters:
 *
 *   <audio> -> MediaElementSource -> stereo (up-mix) -> splitter -> analyser L
 *                                                             \-> analyser R
 *                                    \-> spectrum analyser -> volume gain -> speakers
 *
 * Once an element is handed to createMediaElementSource its sound comes only
 * out of this graph, so the caller builds it only after the context is
 * running (see RetroPlayer).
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
 * Build the graph and bind the element to it. Throws if any step fails; the
 * element may then already be bound and silent, so the caller must give up on
 * it (RetroPlayer hands playback to a fresh native element).
 */
export function buildAudioGraph(ctx: AudioContext, el: HTMLMediaElement, volume: number): AudioGraph {
  // A splitter's input is always discrete, so a mono file would light only
  // the left meter. Up-mix to two "speakers" channels first: mono is L = R.
  const stereo = ctx.createGain();
  stereo.channelCount = 2;
  stereo.channelCountMode = "explicit";
  stereo.channelInterpretation = "speakers";

  const splitter = ctx.createChannelSplitter(2);
  const left = ctx.createAnalyser();
  const right = ctx.createAnalyser();
  for (const a of [left, right]) {
    a.fftSize = 1024;
    a.smoothingTimeConstant = 0;
  }

  const spectrum = ctx.createAnalyser();
  spectrum.fftSize = 2048;
  spectrum.smoothingTimeConstant = 0.6;
  spectrum.minDecibels = -90;
  spectrum.maxDecibels = -15;

  const gain = ctx.createGain();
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

  // The element is bound last, so most failures happen before it is rerouted.
  const source = ctx.createMediaElementSource(el);
  source.connect(stereo);
  source.connect(spectrum);

  return { left, right, spectrum, gain };
}
