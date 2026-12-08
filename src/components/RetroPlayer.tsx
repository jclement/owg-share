import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Pause, Play, Square, Volume1, Volume2, VolumeX } from "lucide-react";
import { audioContextClass, buildAudioGraph, type AudioGraph } from "../lib/audioGraph";
import { ballistics, blockLevel, dbToMeter, formatClock, spectrumBands, stepPeak, toDb, type PeakHold } from "../lib/vu";
import "./RetroPlayer.css";

/**
 * A compact hi-fi deck for shared audio: LCD clock and scrolling title, a
 * seek bar, transport keys, volume, left/right level meters and a spectrum
 * analyser fed by the real signal through Web Audio.
 *
 * Playback never depends on Web Audio. The <audio> element plays on its own
 * until the first Play press has a running AudioContext; only then is it
 * routed through the analysers. Without Web Audio the native controls are
 * shown instead. The meter loop runs only while there is something to draw
 * and the page is visible, and the context is closed on unmount.
 *
 * Every Play press is one attempt, and it ends in exactly one of these ways:
 *
 *   context runs       -> unrouted: route the (already playing) element
 *                         routed:   play the element
 *   context stuck      -> unrouted: nothing; the element keeps playing on its
 *                                   own and the next Play press tries again
 *                         routed:   hand over to native (it cannot be heard)
 *   routing fails      -> hand over to native
 *   the element stops  -> the attempt is dropped: nothing happens when the
 *   (Pause, Stop, end      context settles
 *   of track) or a
 *   newer Play, unmount
 *
 * Hand over: a fresh native <audio> takes over for good, playing, at the same
 * position and volume. A deck whose graph cannot be built is never kept: its
 * volume works only through the graph on iOS.
 */

interface RetroPlayerProps {
  src: string;
  title: string;
  contentType?: string;
}

/** How long a resume may stay pending before the context counts as stuck. */
const RESUME_TIMEOUT_MS = 1500;

const LED = { low: "#7ddbb0", mid: "#f2b84b", high: "#ff6b5a", dim: "rgba(125, 219, 176, 0.09)" };

function formatLabel(contentType?: string): string {
  const sub = (contentType || "").split(";")[0].split("/")[1]?.toLowerCase() || "";
  const known: Record<string, string> = { mpeg: "MP3", mp3: "MP3", mp4: "AAC", aac: "AAC", "x-m4a": "AAC", wav: "WAV", "x-wav": "WAV", wave: "WAV", ogg: "OGG", opus: "OPUS", flac: "FLAC", "x-flac": "FLAC", webm: "WEBM" };
  return known[sub] || sub.replace(/^x-/, "").toUpperCase().slice(0, 5) || "AUDIO";
}

function usePrefersReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** Size a canvas's backing store to its CSS box at the device pixel ratio. */
function fitCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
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

function ledColour(pos: number): string {
  return pos < 0.7 ? LED.low : pos < 0.88 ? LED.mid : LED.high;
}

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
      g.fillStyle = i < lit || (i === peak && peak > 0) ? ledColour(pos) : LED.dim;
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
      g.fillStyle = on ? ledColour(r / rows) : r === cap && cap > 0 ? "rgba(231, 233, 236, 0.75)" : LED.dim;
      g.fillRect(x, y, barW, block);
    }
  }
}

export function RetroPlayer({ src, title, contentType }: RetroPlayerProps) {
  const supported = audioContextClass() !== null;
  const reducedMotion = usePrefersReducedMotion();

  const audioRef = useRef<HTMLAudioElement>(null);
  const meterRef = useRef<HTMLCanvasElement>(null);
  const spectrumRef = useRef<HTMLCanvasElement>(null);
  const titleBoxRef = useRef<HTMLDivElement>(null);
  const titleTextRef = useRef<HTMLSpanElement>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const graphRef = useRef<AudioGraph | null>(null);
  const rafRef = useRef<number | null>(null);
  const meterState = useRef({
    levels: [0, 0] as [number, number],
    peaks: [{ value: 0, at: 0 }, { value: 0, at: 0 }] as [PeakHold, PeakHold],
    bands: [] as number[],
    caps: [] as PeakHold[],
    last: 0,
    timeData: null as Float32Array<ArrayBuffer> | null,
    freqData: null as Uint8Array<ArrayBuffer> | null,
  });

  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(NaN);
  const [volume, setVolume] = useState(0.8);
  const [showRemaining, setShowRemaining] = useState(false);
  const [metersLive, setMetersLive] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [scrollTitle, setScrollTitle] = useState(false);
  // Set once Web Audio has failed (a routed element's context will not run,
  // or the graph could not be built): a fresh native element takes over from
  // the same position, at the deck's volume.
  const [native, setNative] = useState<{ at: number; volume: number } | null>(null);
  const nativeRef = useRef(false);
  const volumeRef = useRef(volume);
  // The Play press whose outcome is still awaited. The element pausing or
  // ending, Stop and a newer Play bump it, so a context that settles later
  // changes nothing. (Unmount clears ctxRef, which already silences a
  // pending wake.)
  const pressRef = useRef(0);

  // --- Meter loop -------------------------------------------------------

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  const drawIdle = useCallback(() => {
    const m = meterState.current;
    if (meterRef.current) drawMeters(meterRef.current, m.levels, [m.peaks[0].value, m.peaks[1].value]);
    if (spectrumRef.current) {
      const n = bandCount(spectrumRef.current);
      if (m.bands.length !== n) m.bands = Array.from({ length: n }, () => 0);
      if (m.caps.length !== n) m.caps = Array.from({ length: n }, () => ({ value: 0, at: 0 }));
      drawSpectrum(spectrumRef.current, m.bands, m.caps.map((c) => c.value));
    }
  }, []);

  // The loop reschedules itself through a ref, so a new frame function
  // (reduced motion changed) takes over on the next tick.
  const frameRef = useRef<(now: number) => void>(() => {});
  const schedule = useCallback(() => {
    rafRef.current = requestAnimationFrame((t) => frameRef.current(t));
  }, []);

  const frame = useCallback(
    (now: number) => {
      rafRef.current = null;
      const graph = graphRef.current;
      const el = audioRef.current;
      const ctx = ctxRef.current;
      if (!graph || !el || !ctx || document.hidden) return;
      const m = meterState.current;
      const dt = m.last ? Math.min(100, now - m.last) : 16;
      // Calm mode: about ten frames a second and slow, damped needles.
      if (reducedMotion && m.last && now - m.last < 90) {
        schedule();
        return;
      }
      m.last = now;
      const active = !el.paused;
      const attack = reducedMotion ? 250 : 12;
      const release = reducedMotion ? 600 : 280;

      if (!m.timeData || m.timeData.length !== graph.left.fftSize) m.timeData = new Float32Array(graph.left.fftSize);
      const channels: [AnalyserNode, AnalyserNode] = [graph.left, graph.right];
      let moving = false;
      for (let ch = 0; ch < 2; ch++) {
        let target = 0;
        if (active) {
          channels[ch].getFloatTimeDomainData(m.timeData);
          const { rms } = blockLevel(m.timeData);
          // +3 dB so a full-scale sine reads full scale, as on a VU.
          target = dbToMeter(toDb(rms) + 3, -48);
        }
        m.levels[ch] = ballistics(m.levels[ch], target, dt, attack, release);
        m.peaks[ch] = reducedMotion ? { value: 0, at: now } : stepPeak(m.peaks[ch], m.levels[ch], now);
        if (m.levels[ch] > 0.002 || m.peaks[ch].value > 0.002) moving = true;
      }

      const spec = spectrumRef.current;
      if (spec) {
        const n = bandCount(spec);
        if (m.bands.length !== n) m.bands = Array.from({ length: n }, () => 0);
        if (m.caps.length !== n) m.caps = Array.from({ length: n }, () => ({ value: 0, at: 0 }));
        let targets: number[] = Array.from({ length: n }, () => 0);
        if (active) {
          if (!m.freqData || m.freqData.length !== graph.spectrum.frequencyBinCount) m.freqData = new Uint8Array(graph.spectrum.frequencyBinCount);
          graph.spectrum.getByteFrequencyData(m.freqData);
          targets = spectrumBands(m.freqData, ctx.sampleRate, n);
        }
        for (let b = 0; b < n; b++) {
          m.bands[b] = ballistics(m.bands[b], targets[b], dt, reducedMotion ? 250 : 10, reducedMotion ? 600 : 180);
          m.caps[b] = reducedMotion ? { value: 0, at: now } : stepPeak(m.caps[b], m.bands[b], now, 400, 0.9);
          if (m.bands[b] > 0.002 || m.caps[b].value > 0.002) moving = true;
        }
      }
      drawIdle();

      // Keep going while playing, and after a pause until the needles settle.
      if (active || moving) schedule();
      else m.last = 0;
    },
    [reducedMotion, drawIdle, schedule],
  );
  useEffect(() => {
    frameRef.current = frame;
  }, [frame]);

  const startLoop = useCallback(() => {
    if (rafRef.current !== null || !graphRef.current || document.hidden) return;
    meterState.current.last = 0;
    schedule();
  }, [schedule]);

  // --- Web Audio, built on the first Play press --------------------------

  /**
   * Give up on Web Audio for good: a fresh native element takes over, playing,
   * from the same position at the same volume. Only a live Play press gets
   * here.
   */
  const fallBackToNative = useCallback(() => {
    if (nativeRef.current) return;
    nativeRef.current = true;
    const el = audioRef.current;
    const at = el ? el.currentTime : 0;
    el?.pause();
    stopLoop();
    graphRef.current = null;
    const ctx = ctxRef.current;
    ctxRef.current = null;
    if (ctx && ctx.state !== "closed") ctx.close().catch(() => {});
    setNative({ at: Number.isFinite(at) ? at : 0, volume: volumeRef.current });
  }, [stopLoop]);

  /**
   * Create or wake the context. Called only from a user gesture (iOS Safari).
   * then(true) once the context is running, then(false) if it will not run
   * (resume rejected, or still not running after a moment). Called once,
   * synchronously when the context is already running.
   */
  const wakeAudio = useCallback((then: (running: boolean) => void) => {
    const Ctor = audioContextClass();
    if (!Ctor) return then(false);
    let ctx: AudioContext;
    try {
      if (!ctxRef.current) {
        const made = new Ctor();
        ctxRef.current = made;
        made.addEventListener("statechange", () => {
          const el = audioRef.current;
          // Interrupted (a call, another app): a routed element would play
          // silently, so pause it; the next Play press resumes the context.
          if (made.state !== "running" && graphRef.current && el && !el.paused) el.pause();
        });
      }
      ctx = ctxRef.current;
    } catch {
      return then(false);
    }
    if (ctx.state === "running") return then(true);
    let settled = false;
    const settle = () => {
      if (settled || ctxRef.current !== ctx) return;
      settled = true;
      then(ctx.state === "running");
    };
    try {
      ctx.resume().then(settle, settle);
    } catch {
      return settle();
    }
    // A resume can hang (iOS keeps an interrupted context pending).
    setTimeout(settle, RESUME_TIMEOUT_MS);
  }, []);

  useEffect(() => {
    return () => {
      stopLoop();
      graphRef.current = null;
      const ctx = ctxRef.current;
      ctxRef.current = null;
      if (ctx && ctx.state !== "closed") ctx.close().catch(() => {});
    };
  }, [stopLoop]);

  // --- Media element events ----------------------------------------------

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => setCurrent(el.currentTime);
    const onDuration = () => setDuration(el.duration);
    const onPlay = () => { setPlaying(true); startLoop(); };
    // Stopped, by any means: a Play press still waiting on the context is over.
    const onPause = () => { pressRef.current++; setPlaying(false); };
    const onEnded = () => { pressRef.current++; setPlaying(false); el.currentTime = 0; };
    const onError = () => setLoadError(true);
    el.addEventListener("timeupdate", onTime);
    el.addEventListener("seeked", onTime);
    el.addEventListener("durationchange", onDuration);
    el.addEventListener("loadedmetadata", onDuration);
    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPause);
    el.addEventListener("ended", onEnded);
    el.addEventListener("error", onError);
    return () => {
      el.removeEventListener("timeupdate", onTime);
      el.removeEventListener("seeked", onTime);
      el.removeEventListener("durationchange", onDuration);
      el.removeEventListener("loadedmetadata", onDuration);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("ended", onEnded);
      el.removeEventListener("error", onError);
    };
  }, [startLoop]);

  // Hidden tab: stop drawing (audio keeps playing). Visible again: carry on.
  useEffect(() => {
    const onVisibility = () => (document.hidden ? stopLoop() : startLoop());
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [startLoop, stopLoop]);

  // Redraw the resting meters when the canvases change size.
  useEffect(() => {
    drawIdle();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (rafRef.current === null) drawIdle(); });
    if (meterRef.current) ro.observe(meterRef.current);
    if (spectrumRef.current) ro.observe(spectrumRef.current);
    return () => ro.disconnect();
  }, [drawIdle, supported]);

  // Scroll the title only when it does not fit.
  useEffect(() => {
    const box = titleBoxRef.current;
    const text = titleTextRef.current;
    if (!box || !text) return;
    const check = () => setScrollTitle(text.scrollWidth > box.clientWidth + 1);
    check();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(check);
    ro.observe(box);
    return () => ro.disconnect();
  }, [title, supported]);

  // --- Controls ------------------------------------------------------------

  const play = () => {
    const el = audioRef.current;
    if (!el) return;
    setLoadError(false);
    const press = ++pressRef.current;
    const routed = graphRef.current !== null;
    // Unrouted, the element is heard on its own: start it now, inside the
    // gesture. Routed, it is heard only through a running context: wait.
    if (!routed) el.play().catch(() => setPlaying(false));
    wakeAudio((running) => {
      if (pressRef.current !== press) return; // paused, stopped, ended or superseded
      if (!running) {
        // A routed element cannot be heard without the context. An unrouted
        // one is playing on its own already: leave it be.
        if (routed) fallBackToNative();
        return;
      }
      if (routed) {
        el.play().catch(() => setPlaying(false));
        return;
      }
      try {
        graphRef.current = buildAudioGraph(ctxRef.current!, el, el.volume);
      } catch {
        return fallBackToNative();
      }
      el.volume = 1; // the graph's gain node is the volume from here (iOS ignores element volume)
      setMetersLive(true);
      startLoop();
    });
  };

  /**
   * Pause, and drop any Play press still waiting on the context (the pause
   * event does too, but pausing a paused element fires none).
   */
  const halt = () => {
    pressRef.current++;
    audioRef.current?.pause();
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) play();
    else halt();
  };

  const stop = () => {
    const el = audioRef.current;
    if (!el) return;
    halt();
    el.currentTime = 0;
    setCurrent(0);
  };

  const seek = (t: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(t)) return;
    el.currentTime = t;
    setCurrent(t);
  };

  const changeVolume = (v: number) => {
    setVolume(v);
    volumeRef.current = v;
    const graph = graphRef.current;
    if (graph) graph.gain.gain.value = v;
    else if (audioRef.current) audioRef.current.volume = v;
  };

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!supported) {
    return <audio src={src} controls preload="metadata" className="w-full" />;
  }
  if (native) {
    return (
      <div className="w-full max-w-[680px] space-y-2">
        <NativeAudio src={src} startAt={native.at} volume={native.volume} />
        <p className="text-xs text-muted">The meters could not run in this browser, so the plain player took over. If it is paused, press Play.</p>
      </div>
    );
  }

  const known = Number.isFinite(duration) && duration > 0;
  const clock = showRemaining && known ? formatClock(duration - current, true) : formatClock(current);
  const VolIcon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const status = loadError ? "ERR" : playing ? "PLAY" : current > 0 ? "PAUSE" : "STOP";

  return (
    <div className="retro-deck w-full max-w-[680px]" data-playing={playing || undefined} data-meters={metersLive ? "live" : "idle"}>
      <audio ref={audioRef} src={src} preload="metadata" />

      <div className="retro-lcd">
        <div className="retro-head">
          <button
            type="button"
            className="retro-clock"
            onClick={() => setShowRemaining((r) => !r)}
            aria-label={showRemaining ? "Showing time remaining; show time elapsed" : "Showing time elapsed; show time remaining"}
            title="Elapsed / remaining"
          >
            <span className="retro-status" aria-hidden="true">
              {status === "PLAY" ? "▶" : status === "PAUSE" ? "❚❚" : status === "ERR" ? "!" : "■"}
            </span>
            <span className="retro-time" aria-hidden="true">{clock}</span>
          </button>
          <div className="retro-label">
            <div ref={titleBoxRef} className="retro-title" data-scroll={(scrollTitle && !reducedMotion) || undefined}>
              <span ref={titleTextRef}>{title}</span>
              {scrollTitle && !reducedMotion && <span aria-hidden="true">{title}</span>}
            </div>
            <div className="retro-info" aria-hidden="true">
              <span>{formatLabel(contentType)}</span>
              <span>{ctxRef.current ? `${Math.round(ctxRef.current.sampleRate / 1000)} kHz` : "-- kHz"}</span>
              <span className={metersLive ? "retro-on" : ""}>L·R METER</span>
              <span className={playing ? "retro-on" : ""}>{status}</span>
            </div>
          </div>
        </div>

        <div className="retro-meters" aria-hidden="true">
          <div className="flex gap-2 items-stretch">
            <div className="retro-ch"><span>L</span><span>R</span></div>
            <canvas ref={meterRef} className="retro-meter-canvas" />
          </div>
          <canvas ref={spectrumRef} className="retro-spectrum-canvas" />
        </div>
      </div>

      <div className="px-1 pt-3">
        <input
          type="range"
          className="retro-range retro-seek"
          min={0}
          max={known ? duration : 0}
          step={known ? Math.min(1, duration / 100) : 1}
          value={Math.min(current, known ? duration : 0)}
          disabled={!known}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Seek"
          aria-valuetext={`${formatClock(current)} of ${known ? formatClock(duration) : "unknown"}`}
          style={{ "--fill": `${known ? (current / duration) * 100 : 0}%` } as CSSProperties}
        />
      </div>

      <div className="flex items-center gap-2 pt-2">
        <button type="button" className="retro-key retro-key-main" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
        </button>
        <button type="button" className="retro-key" onClick={stop} aria-label="Stop">
          <Square size={14} fill="currentColor" />
        </button>
        <div className="flex items-center gap-2 ml-auto min-w-0 flex-1 max-w-[220px]">
          <VolIcon size={16} className="retro-vol-icon shrink-0" aria-hidden="true" />
          <input
            type="range"
            className="retro-range retro-vol"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => changeVolume(Number(e.target.value))}
            aria-label="Volume"
            aria-valuetext={`${Math.round(volume * 100)}%`}
            style={{ "--fill": `${volume * 100}%` } as CSSProperties}
          />
        </div>
      </div>
      {loadError && <p className="retro-error" role="alert">This audio could not be played here. The Download button still works.</p>}
    </div>
  );
}

/** The plain player that takes over from a broken graph, at the same position. */
function NativeAudio({ src, startAt, volume }: { src: string; startAt: number; volume: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.volume = volume; // before any sound: a muted deck stays muted
    const start = () => {
      if (startAt > 0) el.currentTime = startAt;
      // Outside a gesture this may be refused; the controls are right there.
      el.play().catch(() => {});
    };
    if (el.readyState >= 1) start();
    else el.addEventListener("loadedmetadata", start, { once: true });
    return () => el.removeEventListener("loadedmetadata", start);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <audio ref={ref} src={src} controls preload="metadata" className="w-full" />;
}

function bandCount(canvas: HTMLCanvasElement): number {
  return Math.max(12, Math.min(32, Math.floor(canvas.clientWidth / 9)));
}
