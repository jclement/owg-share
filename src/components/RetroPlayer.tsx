import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Pause, Play, Square, Volume1, Volume2, VolumeX } from "lucide-react";
import { audioContextClass, buildAudioGraph, type AudioGraph } from "../lib/audioGraph";
import { browserStorage, displayMode, loadDisplayMode, nextDisplayMode, saveDisplayMode, type DisplayModeId } from "../lib/displayModes";
import { formatClock } from "../lib/vu";
import { createDisplayState, drawDisplay, restMotion, stepDisplay, type Surfaces } from "./retro/displays";
import "./RetroPlayer.css";

/**
 * A compact hi-fi deck for shared audio: LCD clock and scrolling title, a
 * seek bar, transport keys, volume, and a display fed by the real signal
 * through Web Audio. Tapping the display steps through its modes (level
 * meters and spectrum, scope, phase scope, waterfall, analyser, VU needles;
 * see retro/displays); the choice is remembered.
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

/** How long a new display's name shows over it. */
const FLASH_MS = 1400;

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

export function RetroPlayer({ src, title, contentType }: RetroPlayerProps) {
  const supported = audioContextClass() !== null;
  const reducedMotion = usePrefersReducedMotion();

  const audioRef = useRef<HTMLAudioElement>(null);
  const meterRef = useRef<HTMLCanvasElement>(null);
  const spectrumRef = useRef<HTMLCanvasElement>(null);
  const screenRef = useRef<HTMLCanvasElement>(null);
  const titleBoxRef = useRef<HTMLDivElement>(null);
  const titleTextRef = useRef<HTMLSpanElement>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const graphRef = useRef<AudioGraph | null>(null);
  const rafRef = useRef<number | null>(null);
  const meterState = useRef(createDisplayState());

  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(NaN);
  const [volume, setVolume] = useState(0.8);
  const [showRemaining, setShowRemaining] = useState(false);
  const [metersLive, setMetersLive] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [scrollTitle, setScrollTitle] = useState(false);
  const [mode, setMode] = useState<DisplayModeId>(() => loadDisplayMode(browserStorage()));
  const modeRef = useRef(mode);
  // The mode's name, shown over the display for a moment after a change.
  const [flash, setFlash] = useState<{ name: string; n: number } | null>(null);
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

  const surfaces = useCallback((): Surfaces => ({ meter: meterRef.current, spectrum: spectrumRef.current, screen: screenRef.current }), []);

  /** Redraw the showing display from what it holds, reading nothing. */
  const drawIdle = useCallback(() => {
    drawDisplay(modeRef.current, surfaces(), { sampleRate: ctxRef.current?.sampleRate ?? 0, now: performance.now(), reducedMotion }, meterState.current);
  }, [surfaces, reducedMotion]);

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
      // Only the showing display reads the analysers and draws.
      const moving = stepDisplay(modeRef.current, surfaces(), { graph, sampleRate: ctx.sampleRate, active, now, dt, reducedMotion }, m);

      // Keep going while playing, and after a pause until the needles settle.
      if (active || moving) schedule();
      else m.last = 0;
    },
    [reducedMotion, surfaces, schedule],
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

  // Draw the display at rest when it appears (a mode change swaps the
  // canvases) and when its canvases change size.
  useEffect(() => {
    drawIdle();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (rafRef.current === null) drawIdle(); });
    for (const c of [meterRef.current, spectrumRef.current, screenRef.current]) if (c) ro.observe(c);
    return () => ro.disconnect();
  }, [drawIdle, supported, mode]);

  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  /** Step to the next display (a tap on the LCD), remember it, and name it. */
  const cycleDisplay = () => {
    const next = nextDisplayMode(modeRef.current);
    // The new display starts from rest, never from levels it held when it
    // was last shown (playing, it rises to the signal within a few frames).
    restMotion(meterState.current);
    modeRef.current = next;
    setMode(next);
    saveDisplayMode(browserStorage(), next);
    setFlash((f) => ({ name: displayMode(next).name, n: (f?.n ?? 0) + 1 }));
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
  };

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
              <span className={metersLive ? "retro-on" : ""}>{displayMode(mode).tag}</span>
              <span className={playing ? "retro-on" : ""}>{status}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          className="retro-viz"
          data-mode={mode}
          onClick={cycleDisplay}
          aria-label={`Display: ${displayMode(mode).name}. Show the next display`}
          title="Change display"
        >
          {mode === "meters" ? (
            <span className="retro-meters">
              <span className="retro-meter-row">
                <span className="retro-ch"><span>L</span><span>R</span></span>
                <canvas ref={meterRef} className="retro-meter-canvas" />
              </span>
              <canvas ref={spectrumRef} className="retro-spectrum-canvas" />
            </span>
          ) : (
            <canvas ref={screenRef} className="retro-screen" />
          )}
          {flash && <span key={flash.n} className="retro-flash" aria-hidden="true">{flash.name}</span>}
        </button>
        <span className="sr-only" aria-live="polite">{flash ? `Display: ${flash.name}` : ""}</span>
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
