import {
  LyricsDocument,
  LyricsLine,
  MediaTimeline,
  isPlaybackPlaying,
} from "../types/aurora";

export interface TimedWord {
  index: number;
  text: string;
  startMs: number;
  endMs: number;
  elapsedMs: number;
  active: boolean;
  passed: boolean;
  progress: number;
}

export interface PhraseChunk {
  chunkIndex: number;
  words: TimedWord[];
  prevWords: TimedWord[];
  progress: number;
}

export interface ActiveLyricFrame {
  lineIndex: number;
  line: LyricsLine | null;
  prevLines: LyricsLine[];
  nextLines: LyricsLine[];
  words: TimedWord[];
  activeWordIndex: number;
  lineProgress: number;
  charRevealCount: number;
  isIntro: boolean;
  isInstrumentalGap: boolean;
}

/**
 * Converts plain-text lyrics (no LRC timestamps) into smoothly paced timed lines
 * spanning the track duration so all 10 kinetic styles still animate cleanly.
 */
export function synthesizeTimedLinesFromPlain(
  doc: LyricsDocument,
  durationMs?: number | null
): LyricsDocument {
  if (doc.lines.length > 0 || doc.plainParagraphs.length === 0) {
    return doc;
  }
  const paragraphs = doc.plainParagraphs;
  const totalMs =
    durationMs && durationMs > 10_000
      ? durationMs
      : Math.max(45_000, paragraphs.length * 3_200);
  const leadIn = Math.min(8_000, Math.round(totalMs * 0.04));
  const usable = Math.max(10_000, totalMs - leadIn - 4_000);
  const perLine = usable / Math.max(1, paragraphs.length);

  return {
    ...doc,
    lines: paragraphs.map((text, idx) => {
      const startMs = Math.round(leadIn + idx * perLine);
      const endMs = Math.round(leadIn + (idx + 1) * perLine);
      const wordsRaw = text.split(/\s+/).filter(Boolean);
      const step = (endMs - startMs) / Math.max(1, wordsRaw.length);
      return {
        id: `plain-${idx}`,
        startMs,
        endMs,
        text,
        words: wordsRaw.map((w, wi) => ({
          text: w,
          startMs: Math.round(startMs + wi * step),
          endMs: Math.round(startMs + (wi + 1) * step),
        })),
      };
    }),
  };
}

/**
 * Estimates current playback position smoothly between OS snapshots.
 */
export function estimatePositionMs(
  timeline: MediaTimeline | undefined | null,
  nowMonotonicMs: number,
  emittedAtMonotonicMs: number,
  offsetMs = 0
): number {
  if (!timeline) {
    return 0;
  }
  const base = timeline.positionMs;
  if (!isPlaybackPlaying(timeline.status)) {
    return Math.max(0, base + offsetMs);
  }
  const reference = Math.max(timeline.sampledAtMonotonicMs, emittedAtMonotonicMs);
  const delta = Math.max(0, nowMonotonicMs - reference);
  const rate = timeline.playbackRate > 0 ? timeline.playbackRate : 1;
  const est = base + delta * rate + offsetMs;
  if (timeline.durationMs && timeline.durationMs > 0) {
    return Math.max(0, Math.min(timeline.durationMs, est));
  }
  return Math.max(0, est);
}

/**
 * Computes proportional word-by-word reveal & highlight timings across any synced line.
 */
export function computeActiveFrame(
  doc: LyricsDocument,
  positionMs: number
): ActiveLyricFrame {
  const lines = doc.lines;
  if (lines.length === 0) {
    return {
      lineIndex: -1,
      line: null,
      prevLines: [],
      nextLines: [],
      words: [],
      activeWordIndex: -1,
      lineProgress: 0,
      charRevealCount: 0,
      isIntro: false,
      isInstrumentalGap: false,
    };
  }

  const firstStart = lines[0].startMs ?? 0;
  if (firstStart > 900 && positionMs < firstStart) {
    return {
      lineIndex: -1,
      line: null,
      prevLines: [],
      nextLines: lines.slice(0, 2),
      words: [],
      activeWordIndex: -1,
      lineProgress: 0,
      charRevealCount: 0,
      isIntro: true,
      isInstrumentalGap: false,
    };
  }

  let activeIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    const start = lines[i].startMs ?? i * 3200;
    if (positionMs >= start) {
      activeIdx = i;
    } else {
      break;
    }
  }

  const line = lines[activeIdx];
  const lineStart = line.startMs ?? activeIdx * 3200;
  const nextStart = lines[activeIdx + 1]?.startMs ?? null;
  const rawNaturalEnd =
    line.endMs && line.endMs > lineStart
      ? line.endMs
      : nextStart && nextStart > lineStart
        ? Math.min(nextStart, lineStart + Math.max(2200, Math.min(7500, line.text.length * 95)))
        : lineStart + Math.max(2200, Math.min(6200, line.text.length * 95));

  const span = Math.max(1, rawNaturalEnd - lineStart);
  const clampedRel = Math.max(0, Math.min(span, positionMs - lineStart));
  const lineProgress = Math.max(0, Math.min(1, clampedRel / span));

  const isInstrumentalGap =
    nextStart !== null &&
    nextStart - rawNaturalEnd > 2200 &&
    positionMs > rawNaturalEnd + 800 &&
    positionMs < nextStart;

  const rawWords =
    line.words.length > 0
      ? line.words
      : line.text
        .split(/\s+/)
        .filter(Boolean)
        .map((text) => ({ text, startMs: null, endMs: null }));

  const weights = rawWords.map((w) => Math.max(2, w.text.length + 1));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;

  let cursorMs = lineStart;
  const words: TimedWord[] = rawWords.map((w, index) => {
    const portionMs = (weights[index] / totalWeight) * span;
    const wStart = w.startMs ?? cursorMs;
    const wEnd = w.endMs ?? wStart + portionMs;
    cursorMs = wEnd;

    const wSpan = Math.max(1, wEnd - wStart);
    const active = positionMs >= wStart && positionMs < wEnd;
    const passed = positionMs >= wEnd;
    const elapsedMs = positionMs >= wStart ? positionMs - wStart : 0;
    const progress = passed
      ? 1
      : positionMs <= wStart
        ? 0
        : Math.max(0, Math.min(1, (positionMs - wStart) / wSpan));

    return {
      index,
      text: w.text,
      startMs: wStart,
      endMs: wEnd,
      elapsedMs,
      active,
      passed,
      progress,
    };
  });

  let activeWordIndex = words.findIndex((w) => w.active);
  if (activeWordIndex === -1 && words.length > 0) {
    if (positionMs >= words[words.length - 1].endMs) {
      activeWordIndex = words.length - 1;
    } else {
      activeWordIndex = 0;
    }
  }

  const totalChars = line.text.length;
  const charRevealCount = Math.max(
    1,
    Math.min(totalChars, Math.ceil(lineProgress * totalChars * 1.15))
  );

  return {
    lineIndex: activeIdx,
    line,
    prevLines: lines.slice(Math.max(0, activeIdx - 3), activeIdx),
    nextLines: lines.slice(activeIdx + 1, activeIdx + 4),
    words,
    activeWordIndex,
    lineProgress,
    charRevealCount,
    isIntro: false,
    isInstrumentalGap,
  };
}

/**
 * Underdamped kinetic spring curve [0 -> ~1.13 -> 1.0] for tactile word entry bounce.
 */
export function evalSpringBounce(
  elapsedMs: number,
  settleMs = 240,
  reducedMotion = false
): number {
  if (reducedMotion || elapsedMs >= settleMs) {
    return 1;
  }
  if (elapsedMs <= 0) {
    return 0;
  }
  const t = Math.min(1, elapsedMs / Math.max(60, settleMs));
  const decay = Math.exp(-5.4 * t);
  const wave = Math.cos(t * Math.PI * 2.15);
  return Math.max(0, 1 - decay * wave);
}

/**
 * Splits a long lyric line into clean rhythmic phrase chunks so overlays never clip horizontally.
 */
export function chunkPhraseWords(
  words: TimedWord[],
  activeWordIndex: number,
  maxWords = 4,
  maxChars = 22
): PhraseChunk {
  if (words.length === 0) {
    return { chunkIndex: 0, words: [], prevWords: [], progress: 0 };
  }
  const chunks: TimedWord[][] = [];
  let bucket: TimedWord[] = [];
  let charCount = 0;

  for (const w of words) {
    const nextChars = charCount + (bucket.length > 0 ? 1 : 0) + w.text.length;
    if (bucket.length > 0 && (bucket.length >= maxWords || nextChars > maxChars)) {
      chunks.push(bucket);
      bucket = [w];
      charCount = w.text.length;
    } else {
      bucket.push(w);
      charCount = nextChars;
    }
  }
  if (bucket.length > 0) {
    chunks.push(bucket);
  }

  const targetIndex = Math.max(0, activeWordIndex);
  let activeChunkIdx = 0;
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i].some((w) => w.index === targetIndex)) {
      activeChunkIdx = i;
      break;
    }
    if ((chunks[i][chunks[i].length - 1]?.index ?? 0) < targetIndex) {
      activeChunkIdx = i;
    }
  }

  const cur = chunks[activeChunkIdx] ?? words;
  const prev = activeChunkIdx > 0 ? chunks[activeChunkIdx - 1] : [];
  const totalWords = Math.max(1, cur.length);
  const doneSum = cur.reduce((acc, w) => acc + (w.passed ? 1 : w.active ? w.progress : 0), 0);

  return {
    chunkIndex: activeChunkIdx,
    words: cur,
    prevWords: prev,
    progress: Math.max(0, Math.min(1, doneSum / totalWords)),
  };
}

export interface PlaybackClockPll {
  smoothedPosMs: number;
  lastFramePerf: number;
  lastTrackKey: string;
}

export interface LiveClockAnchor {
  trackKey: string;
  basePosMs: number;
  receivedPerfMs: number;
  isPlaying: boolean;
  playbackRate: number;
  durationMs: number | null;
  offsetMs: number;
}

/**
 * Computes exact extrapolated live media position in milliseconds from the latest
 * anchor at display VSync cadence without waiting for discrete React re-renders.
 */
export function resolveAnchoredTargetMs(
  anchor: LiveClockAnchor,
  nowPerf: number
): number {
  const rate = anchor.playbackRate > 0 ? anchor.playbackRate : 1;
  const elapsed = anchor.isPlaying ? Math.max(0, nowPerf - anchor.receivedPerfMs) : 0;
  let est = anchor.basePosMs + elapsed * rate + anchor.offsetMs;
  if (anchor.durationMs && anchor.durationMs > 0) {
    est = Math.min(anchor.durationMs, est);
  }
  return Math.max(0, est);
}

/**
 * Advances a monotonic phase-locked playback clock smoothly at display VSync
 * from sparse OS media snapshots, avoiding backwards micro-jitter while
 * snapping cleanly on seeks or pauses.
 */
export function advanceSmoothPlaybackClock(
  pll: PlaybackClockPll,
  trackKey: string,
  targetPositionMs: number,
  nowPerf: number,
  isPlaying: boolean,
  playbackRate = 1,
  reducedMotion = false
): number {
  if (pll.lastTrackKey !== trackKey) {
    pll.lastTrackKey = trackKey;
    pll.smoothedPosMs = targetPositionMs;
    pll.lastFramePerf = nowPerf;
    return targetPositionMs;
  }

  const rawDt = nowPerf - pll.lastFramePerf;
  const dtReal = !Number.isFinite(rawDt) || rawDt <= 0 ? 16.6667 : Math.min(48, rawDt);
  pll.lastFramePerf = nowPerf;

  if (!isPlaying || reducedMotion) {
    pll.smoothedPosMs = targetPositionMs;
    return targetPositionMs;
  }

  const rate = playbackRate > 0 ? playbackRate : 1;
  pll.smoothedPosMs += dtReal * rate;
  const drift = targetPositionMs - pll.smoothedPosMs;

  if (Math.abs(drift) > 900) {
    pll.smoothedPosMs = targetPositionMs;
  } else if (drift > 8) {
    pll.smoothedPosMs += drift * 0.1;
  } else if (drift < -420) {
    // Only pull gently back if target stalls >420ms behind; normal checkpoint intervals
    // must never decelerate continuous VSync progression.
    pll.smoothedPosMs += drift * 0.04;
  }

  return pll.smoothedPosMs;
}

/**
 * Computes word-synchronized typed character count across formatted separators ('.', '(', ')', ';')
 * so typing speed tracks individual word boundaries accurately.
 */
export function computeWordPacedCharCount(
  words: TimedWord[],
  formattedText: string
): number {
  const totalChars = formattedText.length;
  if (totalChars === 0 || words.length === 0) {
    return totalChars;
  }
  const wordCount = words.length;
  let passedCount = 0;
  let activeProg = 0;
  for (const w of words) {
    if (w.passed) {
      passedCount += 1;
    } else if (w.active) {
      activeProg = w.progress;
      break;
    } else {
      break;
    }
  }
  const fraction = Math.min(1, (passedCount + activeProg) / Math.max(1, wordCount));
  return Math.max(1, Math.min(totalChars, Math.ceil(fraction * totalChars * 1.04)));
}

/**
 * Formats a phrase as code-style syntax tokens for Codestyle / Codestyle Visual / Bloom.
 */
export function formatCodePhrase(text: string, variant = 0): string {
  const parts = text
    .replace(/\/\/\s*/g, "")
    .replace(/[(),;]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";
  if (parts.length === 2) {
    return variant % 2 === 1 ? `${parts[0]}.${parts[1]};` : `${parts[0]}.${parts[1]}`;
  }
  if (variant % 2 === 1) {
    return parts.join(".");
  }
  const last = parts[parts.length - 1];
  const head = parts.slice(0, -1).join(".");
  return `${head}(${last})`;
}
