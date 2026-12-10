import { describe, expect, it } from "vitest";
import {
  advanceSmoothPlaybackClock,
  chunkPhraseWords,
  computeActiveFrame,
  computeWordPacedCharCount,
  estimatePositionMs,
  evalSpringBounce,
  resolveAnchoredTargetMs,
  synthesizeTimedLinesFromPlain,
} from "../src/utils/wordSync";
import { buildDemoDocument } from "../src/data/stylesCatalog";

describe("wordSync", () => {
  it("computes sequential active word highlights across a line", () => {
    const doc = buildDemoDocument("ship");
    const firstEnd = doc.lines[0].endMs ?? 3400;

    const early = computeActiveFrame(doc, 100);
    expect(early.lineIndex).toBe(0);
    expect(early.activeWordIndex).toBe(0);

    const mid = computeActiveFrame(doc, firstEnd * 0.55);
    expect(mid.lineIndex).toBe(0);
    expect(mid.activeWordIndex).toBeGreaterThan(0);

    const nextLine = computeActiveFrame(doc, firstEnd + 150);
    expect(nextLine.lineIndex).toBe(1);
  });

  it("reports isIntro before first synced line starts", () => {
    const doc = {
      trackKey: "a::b",
      language: "en",
      kind: "LineSynced" as const,
      lines: [
        {
          id: "l-0",
          startMs: 14000,
          endMs: 18000,
          text: "First sung line",
          words: [],
        },
      ],
      plainParagraphs: [],
      provider: "LRCLIB",
      attribution: null,
      retrievedAtMs: 0,
      confidence: 1,
    };
    const intro = computeActiveFrame(doc, 3000);
    expect(intro.isIntro).toBe(true);
    expect(intro.line).toBeNull();
    expect(intro.nextLines[0]?.text).toBe("First sung line");
  });

  it("synthesizes timed lines for plain lyrics across song duration", () => {
    const plain = {
      trackKey: "artist::track",
      language: "en",
      kind: "Plain" as const,
      lines: [],
      plainParagraphs: ["Line one", "Line two", "Line three"],
      provider: "LRCLIB",
      attribution: null,
      retrievedAtMs: 0,
      confidence: 0.8,
    };
    const paced = synthesizeTimedLinesFromPlain(plain, 90000);
    expect(paced.lines.length).toBe(3);
    expect((paced.lines[1].startMs ?? 0)).toBeGreaterThan(paced.lines[0].startMs ?? 0);
  });

  it("estimates smooth playing timeline while halting when paused", () => {
    const playing = estimatePositionMs(
      {
        status: "Playing",
        positionMs: 10000,
        sampledAtMonotonicMs: 500,
        playbackRate: 1,
        durationMs: 180000,
        seekable: true,
        sessionRevision: 1,
      },
      1250,
      500,
      0
    );
    expect(playing).toBe(10750);

    const paused = estimatePositionMs(
      {
        status: "Paused",
        positionMs: 10000,
        sampledAtMonotonicMs: 500,
        playbackRate: 1,
        durationMs: 180000,
        seekable: true,
        sessionRevision: 1,
      },
      1250,
      500,
      -200
    );
    expect(paused).toBe(9800);
  });

  it("evaluates underdamped spring bounce and settles cleanly", () => {
    expect(evalSpringBounce(0, 240, false)).toBe(0);
    const peak = evalSpringBounce(80, 240, false);
    expect(peak).toBeGreaterThan(0.95);
    expect(evalSpringBounce(300, 240, false)).toBe(1);
    expect(evalSpringBounce(10, 240, true)).toBe(1);
  });

  it("chunks long lines into rhythmic phrase buckets without clipping", () => {
    const doc = buildDemoDocument("ship");
    const frame = computeActiveFrame(doc, 2200);
    const chunk = chunkPhraseWords(frame.words, frame.activeWordIndex, 4, 20);
    expect(chunk.words.length).toBeGreaterThan(0);
    expect(chunk.words.length).toBeLessThanOrEqual(4);
    expect(chunk.words.some((w) => w.index === frame.activeWordIndex)).toBe(true);
  });

  it("paces typed characters smoothly across individual word timestamps", () => {
    const doc = buildDemoDocument("codestyle");
    const early = computeActiveFrame(doc, 120);
    const mid = computeActiveFrame(doc, 1600);
    const late = computeActiveFrame(doc, 3200);
    const formatted = "we.could.drive";
    const cEarly = computeWordPacedCharCount(early.words, formatted);
    const cMid = computeWordPacedCharCount(mid.words, formatted);
    const cLate = computeWordPacedCharCount(late.words, formatted);
    expect(cEarly).toBeGreaterThanOrEqual(1);
    expect(cMid).toBeGreaterThan(cEarly);
    expect(cLate).toBe(formatted.length);
  });

  it("keeps isInstrumentalGap active right up to nextStart without flashing previous line", () => {
    const doc = {
      trackKey: "gap::test",
      language: "en",
      kind: "LineSynced" as const,
      lines: [
        { id: "g-0", startMs: 1000, endMs: 3000, text: "the flesh", words: [] },
        { id: "g-1", startMs: 8000, endMs: 11000, text: "You will lose", words: [] },
      ],
      plainParagraphs: [],
      provider: "LRCLIB",
      attribution: null,
      retrievedAtMs: 0,
      confidence: 1,
    };

    const midGap = computeActiveFrame(doc, 5500);
    expect(midGap.isInstrumentalGap).toBe(true);

    // Final 450ms window before nextStart must stay in gap, never flash line g-0
    const rightBeforeNext = computeActiveFrame(doc, 7750);
    expect(rightBeforeNext.isInstrumentalGap).toBe(true);
    expect(rightBeforeNext.nextLines[0]?.text).toBe("You will lose");

    const startedNext = computeActiveFrame(doc, 8000);
    expect(startedNext.isInstrumentalGap).toBe(false);
    expect(startedNext.line?.text).toBe("You will lose");
  });

  it("advances smooth playback clock monotonically and snaps on seek or track switch", () => {
    const pll = { smoothedPosMs: 1000, lastFramePerf: 100, lastTrackKey: "song-a" };

    // Normal playing frame advances cleanly without stalling even if target checkpoint lags <300ms
    const p1 = advanceSmoothPlaybackClock(pll, "song-a", 1010, 116.67, true, 1, false);
    expect(p1).toBeGreaterThan(1015);
    const p2 = advanceSmoothPlaybackClock(pll, "song-a", 1005, 133.33, true, 1, false);
    expect(p2).toBeGreaterThan(p1);
    const p3 = advanceSmoothPlaybackClock(pll, "song-a", 1000, 300, true, 1, false);
    expect(p3).toBeGreaterThan(p2 + 30);

    // Seek (>450ms drift) snaps to target cleanly
    const sought = advanceSmoothPlaybackClock(pll, "song-a", 12000, 316, true, 1, false);
    expect(sought).toBe(12000);

    // LiveClockAnchor extrapolates continuously from basePosMs when Playing and halts when Paused
    const playingTarget = resolveAnchoredTargetMs(
      {
        trackKey: "song-a",
        basePosMs: 5000,
        receivedPerfMs: 1000,
        isPlaying: true,
        playbackRate: 1,
        durationMs: 180000,
        offsetMs: 0,
      },
      1250
    );
    expect(playingTarget).toBe(5250);

    const pausedTarget = resolveAnchoredTargetMs(
      {
        trackKey: "song-a",
        basePosMs: 5000,
        receivedPerfMs: 1000,
        isPlaying: false,
        playbackRate: 1,
        durationMs: 180000,
        offsetMs: -100,
      },
      1250
    );
    expect(pausedTarget).toBe(4900);

    // Paused freezes on target position
    const paused = advanceSmoothPlaybackClock(pll, "song-a", 12200, 166, false, 1, false);
    expect(paused).toBe(12200);
  });
});
