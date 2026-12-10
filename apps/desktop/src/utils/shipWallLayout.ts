import { TimedWord } from "./wordSync";

export type ShipStageMode = "hero" | "card" | "overlay";

export interface ShipRowLayout {
  index: number;
  text: string;
  xPx: number;
  yPx: number;
  fontSizeRem: number;
  fontWeight: number;
  opacity: number;
  isCutout: boolean;
  isHero: boolean;
  isExitingRow: boolean;
  cutoutTiltDeg: number;
}

export interface ShipWindowLayout {
  winStart: number;
  winEnd: number;
  renderStart: number;
  rows: ShipRowLayout[];
}

const CONNECTOR_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "hum",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "me",
  "my",
  "no",
  "of",
  "on",
  "or",
  "so",
  "that",
  "the",
  "this",
  "to",
  "up",
  "us",
  "we",
  "with",
  "you",
  "your",
]);

// Asymmetric horizontal cadence matched to the reference Ship 3D wall video
const X_OFFSET_PATTERN = [16, -34, 2, -6, 12, -28];
const CUTOUT_TILT_PATTERN = [-1.4, 1.15, -0.95, 1.35, -1.1, 0.9];

/** Returns true for low-weight connector words that tuck slightly smaller for hierarchy. */
export function isConnectorWord(text: string): boolean {
  const clean = text.toLowerCase().replace(/[^a-z0-9']/g, "");
  return CONNECTOR_WORDS.has(clean);
}

/**
 * Determines whether a word receives the crisp paper-cutout tape box.
 * Multi-word phrases lock the tape calmly onto every 5th word (idx 4, 9, ...)
 * without flickering across intervening words; shorter lines accent the final anchor.
 */
export function isShipCutoutWord(wordIndex: number, totalWords: number): boolean {
  if (totalWords <= 1 || wordIndex < 0 || wordIndex >= totalWords) {
    return false;
  }
  if (totalWords >= 5) {
    return wordIndex % 5 === 4;
  }
  if (totalWords >= 3) {
    return wordIndex === totalWords - 1;
  }
  return totalWords === 2 && wordIndex === 1;
}

interface WordTypographySpec {
  fontSizeRem: number;
  fontWeight: number;
  rowHeightPx: number;
  isCutout: boolean;
  isHero: boolean;
  cutoutTiltDeg: number;
}

function measureWordTypography(
  word: TimedWord,
  totalWords: number,
  effectiveScale: number,
  mode: ShipStageMode
): WordTypographySpec {
  const isHero = word.index === 0;
  const isCutout = isShipCutoutWord(word.index, totalWords);
  const connector = !isHero && !isCutout && isConnectorWord(word.text);

  const baseRem = isHero
    ? 2.34
    : isCutout
      ? 2.1
      : connector
        ? 1.54
        : 1.9;
  const fontSizeRem = baseRem * effectiveScale;
  const fontWeight = isHero || isCutout ? 700 : connector ? 500 : 650;

  const lineAdvanceRatio = mode === "card" ? 1.04 : 1.1;
  const cutoutPad = isCutout ? 10 * effectiveScale : 2 * effectiveScale;
  const rowHeightPx = fontSizeRem * 16 * lineAdvanceRatio + cutoutPad;
  const cutoutTiltDeg = isCutout
    ? CUTOUT_TILT_PATTERN[word.index % CUTOUT_TILT_PATTERN.length]
    : 0;

  return {
    fontSizeRem,
    fontWeight,
    rowHeightPx,
    isCutout,
    isHero,
    cutoutTiltDeg,
  };
}

/**
 * Computes smoothly centered GPU-composited row coordinates for the 4-word sliding stack,
 * keeping one exited top word mounted for an overlapping fade-up glide rather than snapping.
 */
export function computeShipWindowLayout(
  words: TimedWord[],
  activeWordIndex: number,
  sizeScale: number,
  mode: ShipStageMode
): ShipWindowLayout {
  if (words.length === 0) {
    return { winStart: 0, winEnd: 0, renderStart: 0, rows: [] };
  }

  const effectiveScale =
    mode === "hero"
      ? Math.min(sizeScale, 1.18)
      : mode === "card"
        ? Math.min(sizeScale, 0.56)
        : sizeScale;

  const clampedActive = Math.max(0, Math.min(words.length - 1, activeWordIndex));
  const winStart = Math.max(0, clampedActive - 3);
  const winEnd = clampedActive + 1;
  const renderStart = Math.max(0, winStart - 1);

  const xScale = mode === "card" ? effectiveScale * 0.85 : effectiveScale;
  const specs = new Map<number, WordTypographySpec>();
  for (let i = renderStart; i < winEnd; i++) {
    specs.set(i, measureWordTypography(words[i], words.length, effectiveScale, mode));
  }

  let totalVisibleHeight = 0;
  for (let i = winStart; i < winEnd; i++) {
    totalVisibleHeight += specs.get(i)!.rowHeightPx;
  }

  const rows: ShipRowLayout[] = [];
  let cursorY = -totalVisibleHeight / 2;

  for (let i = winStart; i < winEnd; i++) {
    const spec = specs.get(i)!;
    const yPx = cursorY + spec.rowHeightPx / 2;
    cursorY += spec.rowHeightPx;

    const age = clampedActive - i;
    const opacity = spec.isCutout
      ? 1
      : age <= 0
        ? 1
        : age === 1
          ? 0.92
          : age === 2
            ? 0.82
            : 0.7;

    rows.push({
      index: i,
      text: words[i].text,
      xPx: Number((X_OFFSET_PATTERN[i % X_OFFSET_PATTERN.length] * xScale).toFixed(2)),
      yPx: Number(yPx.toFixed(2)),
      fontSizeRem: Number(spec.fontSizeRem.toFixed(3)),
      fontWeight: spec.fontWeight,
      opacity,
      isCutout: spec.isCutout,
      isHero: spec.isHero,
      isExitingRow: false,
      cutoutTiltDeg: spec.cutoutTiltDeg,
    });
  }

  if (renderStart < winStart) {
    const exitIdx = renderStart;
    const exitSpec = specs.get(exitIdx)!;
    const topVisibleCenter = rows[0]?.yPx ?? 0;
    const topVisibleHeight = specs.get(winStart)!.rowHeightPx;
    const exitYPx = topVisibleCenter - topVisibleHeight * 0.5 - exitSpec.rowHeightPx * 0.52 - 8 * effectiveScale;

    rows.unshift({
      index: exitIdx,
      text: words[exitIdx].text,
      xPx: Number((X_OFFSET_PATTERN[exitIdx % X_OFFSET_PATTERN.length] * xScale).toFixed(2)),
      yPx: Number(exitYPx.toFixed(2)),
      fontSizeRem: Number(exitSpec.fontSizeRem.toFixed(3)),
      fontWeight: exitSpec.fontWeight,
      opacity: 0,
      isCutout: exitSpec.isCutout,
      isHero: exitSpec.isHero,
      isExitingRow: true,
      cutoutTiltDeg: exitSpec.cutoutTiltDeg,
    });
  }

  return { winStart, winEnd, renderStart, rows };
}

/**
 * Evaluates the smooth continuous 3D drifting billboard camera transform for Ship.
 */
export function computeShipWallTransform(
  timeMs: number,
  pulseBoost: number,
  reducedMotion: boolean,
  mode: ShipStageMode
): string {
  const yaw = reducedMotion ? -9.5 : -9.5 + Math.sin(timeMs / 1950) * 6.5;
  const pitch = reducedMotion ? 2.4 : 2.4 + Math.cos(timeMs / 2450) * 3.1;
  const roll = reducedMotion ? -1.4 : -1.4 + Math.sin(timeMs / 2900) * 1.9;
  const driftX = reducedMotion || mode === "card" ? 0 : Math.sin(timeMs / 2300) * 7;
  const driftY = reducedMotion || mode === "card" ? 0 : Math.cos(timeMs / 2700) * 3.5;

  return `perspective(920px) translate3d(${driftX.toFixed(2)}px, ${driftY.toFixed(2)}px, 0) rotateY(${yaw.toFixed(2)}deg) rotateX(${pitch.toFixed(2)}deg) rotateZ(${roll.toFixed(2)}deg) scale(${pulseBoost.toFixed(4)})`;
}
