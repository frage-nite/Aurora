import { TimedWord } from "./wordSync";

export type VisualStageMode = "hero" | "card" | "overlay";

export interface GlyphRibbonWord {
  index: number;
  text: string;
  upperText: string;
  startMs: number;
  endMs: number;
  /** Center X along the horizontal ribbon in world px */
  worldX: number;
  /** Measured or estimated display width in px */
  widthPx: number;
  /** Word height in px */
  heightPx: number;
  isEmphasis: boolean;
}

export interface GlyphRibbonPlan {
  lineKey: string;
  words: GlyphRibbonWord[];
  totalWidthPx: number;
  gapPx: number;
  fontSizePx: number;
}

export interface GlyphWordSliceVisual {
  /** Overall opacity 0..1 */
  opacity: number;
  /** Base scale multiplier */
  scale: number;
  /** Horizontal elastic stretch factor */
  scaleX: number;
  /** Vertical compression factor */
  scaleY: number;
  /** Kinetic italic shear (tan angle) */
  skewX: number;
  /** 0..1 shutter convergence (0 = split open, 1 = locked aligned) */
  sliceLock: number;
  /** Horizontal slice displacement amplitude in px */
  sliceSplitPx: number;
  /** Chromatic RGB/prism separation in px (decays to 0 after hit) */
  chromaSplitPx: number;
  /** Audio-reactive subtle slice ripple amplitude in px */
  ripplePx: number;
  isActive: boolean;
  isPassed: boolean;
}

export interface GlyphRibbonCamera {
  targetX: number;
  activeIndex: number;
  lineProgress: number;
}

/**
 * Computes WCAG-safe high-contrast text ink color (#071310 obsidian or #ffffff pure white)
 * for text sitting on top of any dynamic album-derived accent surface.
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

const MINOR_RIBBON_WORDS = new Set([
  "a",
  "an",
  "the",
  "in",
  "on",
  "at",
  "to",
  "of",
  "for",
  "and",
  "or",
  "but",
  "so",
  "as",
  "by",
  "with",
  "into",
  "from",
  "till",
  "is",
  "are",
  "am",
]);

export function isRibbonEmphasisWord(text: string): boolean {
  const clean = text.toLowerCase().replace(/[^a-z0-9']/g, "");
  return clean.length >= 4 && !MINOR_RIBBON_WORDS.has(clean);
}

/**
 * Builds horizontal ribbon geometry for a lyric line.
 * Accepts an optional width-measuring callback (Canvas2D measureText) so tests run without a DOM.
 */
export function buildGlyphRibbonPlan(
  lineKey: string,
  words: TimedWord[],
  fontSizePx: number,
  measureWordWidth?: (upperText: string, isEmphasis: boolean) => number
): GlyphRibbonPlan {
  const gapPx = Math.round(fontSizePx * 0.84);
  if (words.length === 0) {
    return { lineKey, words: [], totalWidthPx: 0, gapPx, fontSizePx };
  }

  const measured = words.map((w) => {
    const upperText = w.text.toUpperCase();
    const isEmphasis = isRibbonEmphasisWord(w.text);
    const estWidth = measureWordWidth
      ? measureWordWidth(upperText, isEmphasis)
      : Math.max(fontSizePx * 0.7, upperText.length * fontSizePx * (isEmphasis ? 0.62 : 0.56));
    return {
      w,
      upperText,
      isEmphasis,
      widthPx: Math.ceil(estWidth),
      heightPx: Math.ceil(fontSizePx * 1.25),
    };
  });

  let cursorX = 0;
  const ribbonWords: GlyphRibbonWord[] = measured.map((item, idx) => {
    const worldX = cursorX + item.widthPx * 0.5;
    cursorX += item.widthPx + (idx < measured.length - 1 ? gapPx : 0);
    return {
      index: item.w.index,
      text: item.w.text,
      upperText: item.upperText,
      startMs: item.w.startMs,
      endMs: item.w.endMs,
      worldX,
      widthPx: item.widthPx,
      heightPx: item.heightPx,
      isEmphasis: item.isEmphasis,
    };
  });

  return {
    lineKey,
    words: ribbonWords,
    totalWidthPx: cursorX,
    gapPx,
    fontSizePx,
  };
}

/**
 * Computes the horizontal camera target X (centering on the active word with smooth lead-in)
 * and overall line progress 0..1.
 */
export function evaluateGlyphRibbonCamera(
  plan: GlyphRibbonPlan,
  posMs: number
): GlyphRibbonCamera {
  if (plan.words.length === 0) {
    return { targetX: 0, activeIndex: 0, lineProgress: 0 };
  }

  let activeIdx = 0;
  for (let i = 0; i < plan.words.length; i++) {
    const w = plan.words[i];
    if (posMs >= w.startMs) {
      activeIdx = i;
    } else {
      break;
    }
  }

  const cur = plan.words[activeIdx];
  const next = plan.words[activeIdx + 1];
  const lineStart = plan.words[0].startMs;
  const lineEnd = plan.words[plan.words.length - 1].endMs;
  const lineProgress = Math.max(
    0,
    Math.min(1, (posMs - lineStart) / Math.max(120, lineEnd - lineStart))
  );

  // Subtle predictive glide toward the next word in the last 25% of a sustained word
  let targetX = cur.worldX;
  if (next) {
    const span = Math.max(80, cur.endMs - cur.startMs);
    const localP = Math.max(0, Math.min(1, (posMs - cur.startMs) / span));
    if (localP > 0.72) {
      const lookAhead = ((localP - 0.72) / 0.28) * 0.14;
      targetX = cur.worldX + (next.worldX - cur.worldX) * lookAhead;
    }
  }

  return {
    targetX,
    activeIndex: activeIdx,
    lineProgress,
  };
}

/**
 * Evaluates kinetic slice shutter snap, elastic velocity shear, chromatic prism convergence,
 * and audio-reactive ripple for an individual word along the ribbon.
 */
export function evaluateGlyphWordSlice(
  word: GlyphRibbonWord,
  isActiveWord: boolean,
  posMs: number,
  beatPulse: number,
  reducedMotion: boolean
): GlyphWordSliceVisual {
  const isPassed = !isActiveWord && posMs >= word.endMs;
  const isUpcoming = !isActiveWord && posMs < word.startMs;

  if (reducedMotion) {
    return {
      opacity: isActiveWord ? 1 : isPassed ? 0.56 : 0.42,
      scale: isActiveWord ? 1.12 : 0.9,
      scaleX: 1,
      scaleY: 1,
      skewX: 0,
      sliceLock: 1,
      sliceSplitPx: 0,
      chromaSplitPx: 0,
      ripplePx: 0,
      isActive: isActiveWord,
      isPassed,
    };
  }

  if (isUpcoming) {
    // Anticipate slightly right before onset
    const timeToHit = word.startMs - posMs;
    const preGlow = timeToHit < 220 ? 1 - timeToHit / 220 : 0;
    return {
      opacity: 0.36 + preGlow * 0.18,
      scale: 0.86 + preGlow * 0.05,
      scaleX: 1,
      scaleY: 1,
      skewX: 0,
      sliceLock: 1,
      sliceSplitPx: 0,
      chromaSplitPx: 0,
      ripplePx: 0,
      isActive: false,
      isPassed: false,
    };
  }

  if (isPassed) {
    const sinceEnd = Math.max(0, posMs - word.endMs);
    const settle = Math.min(1, sinceEnd / 200);
    const easeSettle = 1 - Math.pow(1 - settle, 2);
    return {
      opacity: 0.95 - easeSettle * 0.52,
      scale: 1.14 - easeSettle * 0.28,
      scaleX: 1,
      scaleY: 1,
      skewX: 0,
      sliceLock: 1,
      sliceSplitPx: 0,
      chromaSplitPx: 0,
      ripplePx: 0,
      isActive: false,
      isPassed: true,
    };
  }

  // Active word: snappy shutter slice convergence + elastic horizontal shear + chromatic prism hit
  const elapsed = Math.max(0, posMs - word.startMs);
  const hitDuration = 220;
  const t = Math.min(1, elapsed / hitDuration);
  const easeOutExpo = t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);

  // Underdamped overshoot for elastic punch
  const overshoot =
    t < 1 ? Math.exp(-5.2 * t) * Math.sin(t * Math.PI * 2.4) * 0.11 : 0;

  const scale = (word.isEmphasis ? 1.18 : 1.12) + overshoot;
  const stretchImpulse = t < 1 ? (1 - easeOutExpo) * 0.14 : 0;
  const scaleX = 1 + stretchImpulse;
  const scaleY = 1 - stretchImpulse * 0.42;
  const skewX = t < 1 ? -(1 - easeOutExpo) * 0.19 : 0;

  const sliceSplitPx = t < 1 ? (1 - easeOutExpo) * 22 : 0;
  const chromaSplitPx = t < 1 ? (1 - easeOutExpo) * 12 : 0;

  const clampedBeat = Math.max(0, Math.min(1, beatPulse));
  const ripplePx = clampedBeat > 0.04 ? clampedBeat * 3.4 : 0;

  return {
    opacity: 1,
    scale,
    scaleX,
    scaleY,
    skewX,
    sliceLock: easeOutExpo,
    sliceSplitPx,
    chromaSplitPx,
    ripplePx,
    isActive: true,
    isPassed: false,
  };
}

/**
 * Computes continuous linear marquee ticker scroll offset (wrapping cleanly across span).
 */
export function computeGlyphTickerOffset(
  timeMs: number,
  loopSpanPx: number,
  speedPxPerSec = 42,
  reducedMotion = false
): number {
  if (reducedMotion || loopSpanPx <= 1) return 0;
  const px = ((timeMs / 1000) * speedPxPerSec) % loopSpanPx;
  return -px;
}
