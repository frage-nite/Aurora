import { LyricsDocument } from "../types/aurora";
import { TimedWord, computeActiveFrame } from "./wordSync";

export type GlyphStageMode = "hero" | "card" | "overlay";

export interface FisheyeWarpSample {
  sx: number;
  sy: number;
  radialScale: number;
  apertureAlpha: number;
}

export interface GlyphLensWord {
  index: number;
  text: string;
  slotDelta: number; // Continuous offset from current focal center (negative = above, 0 = focal, positive = below)
  opacityScale: number;
  isCutout: boolean;
  cutoutAlpha: number;
  fontWeight: number;
}

export interface GlyphLensFrameState {
  hidden: boolean;
  lineKey: string;
  lineText: string;
  scrollSlot: number;
  lineEnterProgress: number; // 0..1 across first ~140ms of line for optical smear crossfade
  prevLineWords: string[];
  prevActiveWordIndex: number;
  words: TimedWord[];
  activeWordIndex: number;
  activeElapsedMs: number;
  visibleWords: GlyphLensWord[];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Snappy damped overshoot curve matching Verci Fisheye's rolling drum impulse
 * (~3% bounce past target slot cleanly damped to rest).
 */
export function evaluateDrumSpring(tNorm: number): number {
  const t = clamp01(tNorm);
  if (t >= 1) return 1;
  return 1 - Math.exp(-8.5 * t) * Math.cos(Math.PI * 1.15 * t);
}

/**
 * Evaluates true barrel fisheye coordinate mapping from normalized screen position (nx, ny).
 * Center (r=0) magnifies (~1.85x), while outer radii pinch inward and curve radially
 * like a wide-angle optical camera lens.
 */
export function evaluateFisheyeWarp(
  nx: number,
  ny: number,
  strength = 0.72,
  centerFactor = 0.56
): FisheyeWarpSample {
  const r = Math.hypot(nx, ny);
  const radialScale =
    r < 1e-6 ? centerFactor : centerFactor + strength * Math.pow(r, 1.85);
  const sx = nx * radialScale;
  const sy = ny * radialScale;
  const apertureAlpha = 1 - smoothstep(0.74, 1.03, r);
  return { sx, sy, radialScale, apertureAlpha };
}

/**
 * Computes continuous 60fps rolling drum slot, optical cutout timings, and line smear state
 * for Glyph (`id: "visual"`), replicating Whoopy's 3-word typography without icons/emojis
 * plus Verci Fisheye's optical lens distortion.
 */
export function computeGlyphLensState(
  doc: LyricsDocument,
  posMs: number,
  reducedMotion: boolean
): GlyphLensFrameState {
  const frame = computeActiveFrame(doc, posMs);
  const hidden =
    frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
  const lineKey = `${doc.trackKey}::${frame.line?.id ?? `line-${frame.lineIndex}`}`;

  if (hidden) {
    return {
      hidden: true,
      lineKey,
      lineText: "",
      scrollSlot: 0,
      lineEnterProgress: 1,
      prevLineWords: [],
      prevActiveWordIndex: 0,
      words: [],
      activeWordIndex: 0,
      activeElapsedMs: 0,
      visibleWords: [],
    };
  }

  const activeIdx = Math.max(0, Math.min(frame.words.length - 1, frame.activeWordIndex));
  const activeWord = frame.words[activeIdx];
  const activeElapsedMs = Math.max(0, activeWord?.elapsedMs ?? 0);

  const rollDurationMs = 205;
  const rollT =
    reducedMotion || activeIdx === 0
      ? 1
      : clamp01(activeElapsedMs / rollDurationMs);
  const smoothRoll = evaluateDrumSpring(rollT);
  const scrollSlot =
    activeIdx === 0 || reducedMotion ? activeIdx : activeIdx - 1 + smoothRoll;

  const lineElapsedMs =
    frame.line !== null && frame.line.startMs !== null
      ? Math.max(0, posMs - frame.line.startMs)
      : 999;
  const lineEnterProgress = reducedMotion ? 1 : clamp01(lineElapsedMs / 105);

  const prevLine = frame.prevLines[frame.prevLines.length - 1] ?? null;
  const prevLineWords = prevLine ? prevLine.text.split(/\s+/).filter(Boolean) : [];
  const prevActiveWordIndex = Math.max(0, prevLineWords.length - 1);

  const leadFlashAlpha =
    !reducedMotion && activeIdx === 0
      ? activeElapsedMs < 155
        ? 1
        : 1 - smoothstep(155, 225, activeElapsedMs)
      : 0;

  const renderStart = Math.max(0, activeIdx - 2);
  const renderEnd = Math.min(frame.words.length, activeIdx + 3);
  const visibleWords: GlyphLensWord[] = [];

  const word1RevealAlpha =
    !reducedMotion && activeIdx === 0
      ? smoothstep(145, 225, activeElapsedMs)
      : 1;

  for (let i = renderStart; i < renderEnd; i++) {
    const slotDelta = i - scrollSlot;
    const isNextStaging = i === activeIdx + 1;
    const isLead = i === 0 && leadFlashAlpha > 0.01;
    const isCutout = isNextStaging || isLead;
    const cutoutAlpha = isNextStaging ? 1 : isLead ? leadFlashAlpha : 0;
    const opacityScale = activeIdx === 0 && i >= 1 ? word1RevealAlpha : 1;

    visibleWords.push({
      index: i,
      text: frame.words[i].text,
      slotDelta,
      opacityScale,
      isCutout,
      cutoutAlpha,
      fontWeight: Math.abs(slotDelta) < 0.65 ? 700 : 600,
    });
  }

  return {
    hidden: false,
    lineKey,
    lineText: frame.line?.text ?? "",
    scrollSlot,
    lineEnterProgress,
    prevLineWords,
    prevActiveWordIndex,
    words: frame.words,
    activeWordIndex: activeIdx,
    activeElapsedMs,
    visibleWords,
  };
}
