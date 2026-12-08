import { describe, it, expect, vi } from "vitest";
import { AudioGraphError, audioContextClass, buildAudioGraph } from "./audioGraph";

function fakeNode(extra: Record<string, unknown> = {}) {
  return { connect: vi.fn(), ...extra } as Record<string, unknown> & { connect: ReturnType<typeof vi.fn> };
}

function fakeContext() {
  const made: Record<string, unknown>[] = [];
  const track = <T extends Record<string, unknown>>(n: T) => (made.push(n), n);
  const ctx = {
    destination: { name: "destination" },
    createMediaElementSource: vi.fn(() => track(fakeNode({ kind: "source" }))),
    createGain: vi.fn(() => track(fakeNode({ kind: "gain", gain: { value: 1 } }))),
    createChannelSplitter: vi.fn((n: number) => track(fakeNode({ kind: "splitter", outputs: n }))),
    createAnalyser: vi.fn(() => track(fakeNode({ kind: "analyser" }))),
  };
  return { ctx: ctx as unknown as AudioContext, raw: ctx, made };
}

describe("audioContextClass", () => {
  it("prefers the standard constructor, then the webkit one, else null", () => {
    class A {}
    class W {}
    expect(audioContextClass({ AudioContext: A, webkitAudioContext: W })).toBe(A);
    expect(audioContextClass({ webkitAudioContext: W })).toBe(W);
    expect(audioContextClass({})).toBeNull();
    expect(audioContextClass(undefined)).toBeNull();
  });
});

describe("buildAudioGraph", () => {
  it("routes the element through the spectrum analyser and volume gain to the speakers", () => {
    const { ctx, raw } = fakeContext();
    const el = {} as HTMLMediaElement;
    const g = buildAudioGraph(ctx, el, 0.4);

    expect(raw.createMediaElementSource).toHaveBeenCalledWith(el);
    const source = raw.createMediaElementSource.mock.results[0].value;
    expect(source.connect).toHaveBeenCalledWith(g.spectrum);
    expect((g.spectrum as unknown as { connect: ReturnType<typeof vi.fn> }).connect).toHaveBeenCalledWith(g.gain);
    expect((g.gain as unknown as { connect: ReturnType<typeof vi.fn> }).connect).toHaveBeenCalledWith(ctx.destination);
    expect(g.gain.gain.value).toBe(0.4);
  });

  it("splits an up-mixed stereo signal into a left and a right analyser", () => {
    const { ctx, raw } = fakeContext();
    const g = buildAudioGraph(ctx, {} as HTMLMediaElement, 1);
    const source = raw.createMediaElementSource.mock.results[0].value;
    const stereo = raw.createGain.mock.results[0].value;
    expect(stereo).toMatchObject({ channelCount: 2, channelCountMode: "explicit", channelInterpretation: "speakers" });
    expect(source.connect).toHaveBeenCalledWith(stereo);

    const splitter = raw.createChannelSplitter.mock.results[0].value;
    expect(raw.createChannelSplitter).toHaveBeenCalledWith(2);
    expect(stereo.connect).toHaveBeenCalledWith(splitter);
    expect(splitter.connect).toHaveBeenCalledWith(g.left, 0);
    expect(splitter.connect).toHaveBeenCalledWith(g.right, 1);
  });

  it("keeps the meter analysers pulled through a silent path", () => {
    const { ctx, raw } = fakeContext();
    const g = buildAudioGraph(ctx, {} as HTMLMediaElement, 1);
    const sink = raw.createGain.mock.results[2].value;
    expect(sink.gain.value).toBe(0);
    expect((g.left as unknown as { connect: ReturnType<typeof vi.fn> }).connect).toHaveBeenCalledWith(sink);
    expect((g.right as unknown as { connect: ReturnType<typeof vi.fn> }).connect).toHaveBeenCalledWith(sink);
    expect(sink.connect).toHaveBeenCalledWith(ctx.destination);
  });

  it("binds the element last, after the rest of the graph is built and wired", () => {
    const { ctx, raw } = fakeContext();
    buildAudioGraph(ctx, {} as HTMLMediaElement, 1);
    const bindOrder = raw.createMediaElementSource.mock.invocationCallOrder[0];
    for (const fn of [raw.createGain, raw.createChannelSplitter, raw.createAnalyser]) {
      for (const order of fn.mock.invocationCallOrder) expect(order).toBeLessThan(bindOrder);
    }
  });

  it("does not bind the element when building the rest fails", () => {
    const { ctx, raw } = fakeContext();
    raw.createChannelSplitter.mockImplementation(() => {
      throw new Error("no splitter");
    });
    let err: unknown;
    try { buildAudioGraph(ctx, {} as HTMLMediaElement, 1); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(AudioGraphError);
    expect((err as AudioGraphError).bound).toBe(false);
    expect(raw.createMediaElementSource).not.toHaveBeenCalled();
  });

  it("reports an unbound failure when the browser refuses the element", () => {
    const { ctx, raw } = fakeContext();
    raw.createMediaElementSource.mockImplementation(() => {
      throw new DOMException("already connected", "InvalidStateError");
    });
    expect(() => buildAudioGraph(ctx, {} as HTMLMediaElement, 1)).toThrow(expect.objectContaining({ bound: false }));
  });

  it("reports a bound failure when wiring the bound element fails", () => {
    const { ctx, raw } = fakeContext();
    raw.createMediaElementSource.mockImplementation(() => ({ connect: vi.fn(() => { throw new Error("connect failed"); }) }) as never);
    expect(() => buildAudioGraph(ctx, {} as HTMLMediaElement, 1)).toThrow(expect.objectContaining({ bound: true }));
  });
});
