import { isConnectorWord } from "./shipWallLayout";
import { TimedWord, chunkPhraseWords } from "./wordSync";

export type VisualStageMode = "hero" | "card" | "overlay";
export type GlyphWordRole = "hero" | "counter" | "micro";

export interface GlyphCharFrame {
  char: string;
  globalCharIndex: number;
  delayMs: number;
}

export interface GlyphWordSpec {
  index: number;
  text: string;
  startMs: number;
  endMs: number;
  active: boolean;
  passed: boolean;
  progress: number;
  role: GlyphWordRole;
  isEmphasis: boolean;
  chars: GlyphCharFrame[];
}

export interface GlyphPhraseRow {
  rowIndex: number;
  offsetPercent: number;
  words: GlyphWordSpec[];
}

export interface GlyphChoreography {
  chunkIndex: number;
  rows: GlyphPhraseRow[];
  totalChars: number;
  prevHintText: string | null;
  nextHintText: string | null;
}

export interface GlyphWordDynamics {
  lift: number;
  underlineScale: number;
}

const GLYPH_MINOR_WORDS = new Set([
  "through",
  "every",
  "over",
  "under",
  "above",
  "below",
  "around",
  "about",
  "before",
  "after",
  "without",
  "within",
  "across",
  "until",
  "while",
  "when",
  "where",
  "till",
  "out",
  "off",
  "all",
  "some",
  "like",
  "just",
]);

function isMinorEditorialWord(text: string): boolean {
  if (isConnectorWord(text)) return true;
  const clean = text.toLowerCase().replace(/[^a-z0-9']/g, "");
  return GLYPH_MINOR_WORDS.has(clean);
}

/**
 * Computes WCAG-safe high-contrast text ink color (#071310 obsidian or #ffffff pure white)
 * for text sitting on top of any dynamic album-derived accent highlighter slab.
 */
export function pickContrastInk(accentColor: string): string {
  const cleaned = accentColor.trim();
  let r = 255;
  let g = 255;
  let b = 255;

  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(cleaned);
  if (hexMatch) {
    const raw = hexMatch[1];
    if (raw.length === 3) {
      r = parseInt(raw[0] + raw[0], 16);
      g = parseInt(raw[1] + raw[1], 16);
      b = parseInt(raw[2] + raw[2], 16);
    } else {
      r = parseInt(raw.slice(0, 2), 16);
      g = parseInt(raw.slice(2, 4), 16);
      b = parseInt(raw.slice(4, 6), 16);
    }
  } else {
    const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(cleaned);
    if (rgbMatch) {
      r = Math.min(255, Number(rgbMatch[1]));
      g = Math.min(255, Number(rgbMatch[2]));
      b = Math.min(255, Number(rgbMatch[3]));
    }
  }

  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum > 0.42 ? "#071310" : "#ffffff";
}

/** Returns true when a word carries poetic/nominal stress suitable for editorial display styling. */
export function isGlyphEmphasisWord(word: TimedWord, totalChunkWords: number): boolean {
  if (totalChunkWords <= 1) return true;
  return !isMinorEditorialWord(word.text);
}

/**
 * Selects up to two non-adjacent focal words per chunk to carry expressive editorial serif italics
 * so neighboring words contrast cleanly against upright sans structure.
 */
export function selectGlyphEmphasisSet(chunkWords: TimedWord[]): Set<number> {
  const selected = new Set<number>();
  if (chunkWords.length === 0) return selected;
  if (chunkWords.length === 1) {
    selected.add(chunkWords[0].index);
    return selected;
  }

  const scored = chunkWords
    .map((w, localIdx) => {
      const cleanLen = w.text.replace(/[^a-z0-9]/gi, "").length || w.text.length;
      return {
        localIdx,
        globalIdx: w.index,
        cleanLen,
        isConn: isMinorEditorialWord(w.text),
      };
    })
    .sort((a, b) => {
      if (a.isConn !== b.isConn) return a.isConn ? 1 : -1;
      if (b.cleanLen !== a.cleanLen) return b.cleanLen - a.cleanLen;
      return a.localIdx - b.localIdx;
    });

  const pickedLocal = new Set<number>();
  for (const item of scored) {
    if (item.isConn && pickedLocal.size > 0) continue;
    if (!pickedLocal.has(item.localIdx - 1) && !pickedLocal.has(item.localIdx + 1)) {
      pickedLocal.add(item.localIdx);
      selected.add(item.globalIdx);
    }
  }

  if (selected.size === 0) {
    selected.add(scored[0].globalIdx);
  }
  return selected;
}

/**
 * Assigns each word a distinct typographic contrast role ("hero" | "counter" | "micro").
 */
export function resolveGlyphWordRole(
  word: TimedWord,
  emphasisSet: Set<number>,
  totalChunkWords: number
): GlyphWordRole {
  if (emphasisSet.has(word.index)) return "hero";
  if (totalChunkWords > 1 && isMinorEditorialWord(word.text)) return "micro";
  return "counter";
}

/**
 * Computes a decreasing ease-out wave stagger delay in ms across characters + row entrance wave.
 */
export function computeGlyphWaveDelayMs(
  charIndex: number,
  totalChars: number,
  rowIndex = 0,
  maxSpreadMs = 175
): number {
  const rowLeadMs = rowIndex * 45;
  if (totalChars <= 1 || charIndex <= 0) {
    return rowLeadMs;
  }
  const t = Math.min(1, charIndex / (totalChars - 1));
  const eased = 1 - Math.pow(1 - t, 1.6);
  return rowLeadMs + Math.round(eased * Math.min(maxSpreadMs, Math.max(70, totalChars * 10)));
}

/**
 * Splits a 1-4 word rhythmic chunk into 1-2 optically balanced editorial tiers.
 */
export function splitBalancedGlyphRows(words: TimedWord[]): TimedWord[][] {
  if (words.length <= 2) {
    return words.length > 0 ? [words] : [];
  }
  if (words.length === 3) {
    const firstLen = words[0].text.length + words[1].text.length;
    const secondLen = words[1].text.length + words[2].text.length;
    const splitAt = firstLen <= secondLen + 3 ? 2 : 1;
    return [words.slice(0, splitAt), words.slice(splitAt)];
  }
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid), words.slice(mid)];
}

/**
 * Computes diagonal alternating row offsets (%) across consecutive chunks.
 */
export function computeGlyphRowOffsetPercent(
  rowIndex: number,
  totalRows: number,
  chunkIndex: number,
  mode: VisualStageMode
): number {
  if (totalRows <= 1) return 0;
  const amp = mode === "card" ? 3.2 : mode === "hero" ? 4.8 : 5.4;
  const dir = chunkIndex % 2 === 0 ? -1 : 1;
  return rowIndex === 0 ? dir * amp : -dir * (amp * 1.1);
}

/**
 * Computes lightweight GPU word emphasis & hairline progress per active word.
 */
export function computeGlyphWordDynamics(
  word: Pick<GlyphWordSpec, "startMs" | "endMs" | "active" | "passed" | "progress">,
  posMs: number,
  reducedMotion: boolean
): GlyphWordDynamics {
  if (reducedMotion) {
    return {
      lift: word.active ? 0.55 : 0,
      underlineScale: word.active ? 1 : 0,
    };
  }
  if ((posMs >= word.endMs || word.passed) && !word.active) {
    return { lift: 0, underlineScale: 0 };
  }
  if (posMs <= word.startMs && !word.active) {
    return { lift: 0, underlineScale: 0 };
  }
  const span = Math.max(85, word.endMs - word.startMs);
  const rawP = Math.max(0, Math.min(1, (posMs - word.startMs) / span));
  const p = rawP <= 0 && word.active ? Math.max(0.45, word.progress || 0.45) : rawP;
  return {
    lift: Math.sin(p * Math.PI),
    underlineScale: Math.max(0.12, p),
  };
}

/**
 * Computes asymmetric kinetic tiers, roles, and wave character delays for Glyph.
 */
export function computeGlyphChoreography(
  words: TimedWord[],
  activeWordIndex: number,
  prevLineText: string | null,
  nextLineText: string | null,
  mode: VisualStageMode,
  reducedMotion: boolean
): GlyphChoreography {
  if (words.length === 0) {
    return {
      chunkIndex: 0,
      rows: [],
      totalChars: 0,
      prevHintText: null,
      nextHintText: null,
    };
  }

  const chunk = chunkPhraseWords(
    words,
    activeWordIndex,
    mode === "card" ? 3 : 4,
    mode === "card" ? 16 : 24
  );
  const grouped = splitBalancedGlyphRows(chunk.words);
  const emphasisSet = selectGlyphEmphasisSet(chunk.words);

  const totalChars = chunk.words.reduce((acc, w) => acc + w.text.length, 0);
  let cursorChar = 0;

  const rows: GlyphPhraseRow[] = grouped.map((rowWords, rowIndex) => {
    const offsetPercent = computeGlyphRowOffsetPercent(
      rowIndex,
      grouped.length,
      chunk.chunkIndex,
      mode
    );
    const rowSpecs: GlyphWordSpec[] = rowWords.map((w) => {
      const role = resolveGlyphWordRole(w, emphasisSet, chunk.words.length);
      const chars: GlyphCharFrame[] = Array.from(w.text).map((ch) => {
        const idx = cursorChar++;
        return {
          char: ch,
          globalCharIndex: idx,
          delayMs:
            reducedMotion || mode === "card"
              ? 0
              : computeGlyphWaveDelayMs(idx, totalChars, rowIndex),
        };
      });
      return {
        index: w.index,
        text: w.text,
        startMs: w.startMs,
        endMs: w.endMs,
        active: w.active,
        passed: w.passed,
        progress: w.progress,
        role,
        isEmphasis: role === "hero",
        chars,
      };
    });
    return {
      rowIndex,
      offsetPercent,
      words: rowSpecs,
    };
  });

  return {
    chunkIndex: chunk.chunkIndex,
    rows,
    totalChars,
    prevHintText:
      chunk.chunkIndex > 0
        ? chunk.prevWords.map((w) => w.text).join(" ")
        : prevLineText,
    nextHintText: nextLineText,
  };
}

/**
 * Crisp 2D GPU-composited weightless ambient camera float (zero blurry sub-pixel 3D rotation).
 */
export function computeGlyphAmbientTransform(
  timeMs: number,
  pulseBoost: number,
  reducedMotion: boolean,
  mode: VisualStageMode
): string {
  if (reducedMotion || mode === "card") {
    return "translate3d(0px, 0px, 0) scale(1)";
  }
  const driftX = Math.sin(timeMs / 2800) * 4.2;
  const driftY = Math.cos(timeMs / 3200) * 2.8;
  return `translate3d(${driftX.toFixed(2)}px, ${driftY.toFixed(2)}px, 0) scale(${pulseBoost.toFixed(4)})`;
}
