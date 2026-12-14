import { matchKeywordIcon } from "./keywordIcons";
import { isConnectorWord } from "./shipWallLayout";
import { TimedWord } from "./wordSync";

export type VerciStageMode = "hero" | "card" | "overlay";

export interface VerciVisualRow {
  index: number;
  text: string;
  xPx: number;
  yPx: number;
  fontSizeRem: number;
  fontWeight: number;
  opacity: number;
  isActive: boolean;
  isExitingRow: boolean;
  hasIcon: boolean;
  iconSide: "left" | "right";
  iconSizePx: number;
  rowTiltDeg: number;
  cutoutTiltDeg: number;
}

export interface VerciVisualLayout {
  winStart: number;
  winEnd: number;
  renderStart: number;
  rows: VerciVisualRow[];
  activeWatermarkWord: string | null;
}

// Organic horizontal drift & subtle editorial angle observed in Verci Visual frames
const VERCI_X_PATTERN = [-18, 12, 22, -16, 10, -22, 16, -10];
const VERCI_ROW_TILT_PATTERN = [-0.75, 0.65, -0.55, 0.85, -0.7, 0.75];
const VERCI_CUTOUT_TILT_PATTERN = [-1.8, 1.55, -1.4, 1.75, -1.5, 1.35];

const RIGHT_SIDE_KEYWORDS =
  /^(call|ring|shine|glow|fly|soar|wing|drift|moon|moonlight)$/i;

/**
 * Resolves left/right placement for inline icons in Verci Visual so icons sit
 * naturally beside words without rigid column alignment.
 */
export function resolveVerciIconSide(
  wordText: string,
  wordIndex: number,
  totalWords: number
): "left" | "right" {
  const trimmed = wordText.trim();
  if (trimmed.endsWith("?")) {
    return "left";
  }
  const clean = trimmed.replace(/[^a-zA-Z]/g, "");
  if (totalWords >= 2 && wordIndex === totalWords - 1) {
    return "right";
  }
  if (RIGHT_SIDE_KEYWORDS.test(clean)) {
    return "right";
  }
  return "left";
}

interface VerciWordSpec {
  fontSizeRem: number;
  fontWeight: number;
  rowHeightPx: number;
  hasIcon: boolean;
  iconSide: "left" | "right";
  iconSizePx: number;
  isActive: boolean;
  rowTiltDeg: number;
  cutoutTiltDeg: number;
}

function measureVerciWord(
  word: TimedWord,
  activeIndex: number,
  totalWords: number,
  effectiveScale: number,
  mode: VerciStageMode
): VerciWordSpec {
  const isActive = word.index === activeIndex;
  const connector = isConnectorWord(word.text);
  const iconSpec = matchKeywordIcon(word.text);
  const hasIcon = iconSpec !== null;

  const baseRem = connector ? 2.42 : 2.94;
  const fontSizeRem = baseRem * effectiveScale;
  const fontWeight = isActive ? 600 : connector ? 500 : 600;

  const lineAdvanceRatio = mode === "card" ? 1.08 : 1.12;
  const activePad = isActive ? 5 * effectiveScale : 2 * effectiveScale;
  const rowHeightPx = fontSizeRem * 16 * lineAdvanceRatio + activePad;

  const iconScale = mode === "card" ? 0.88 : 0.9;
  const iconSizePx = Math.max(12, Math.round(fontSizeRem * 16 * iconScale));

  return {
    fontSizeRem,
    fontWeight,
    rowHeightPx,
    hasIcon,
    iconSide: resolveVerciIconSide(word.text, word.index, totalWords),
    iconSizePx,
    isActive,
    rowTiltDeg: VERCI_ROW_TILT_PATTERN[word.index % VERCI_ROW_TILT_PATTERN.length],
    cutoutTiltDeg:
      VERCI_CUTOUT_TILT_PATTERN[word.index % VERCI_CUTOUT_TILT_PATTERN.length],
  };
}

/**
 * Computes centered sliding 4-row vertical coordinates, inline icon placement,
 * subtle editorial offsets/tilts, and backdrop watermark keyword for Verci Visual.
 */
export function computeVerciVisualLayout(
  words: TimedWord[],
  activeWordIndex: number,
  sizeScale: number,
  mode: VerciStageMode
): VerciVisualLayout {
  if (words.length === 0) {
    return {
      winStart: 0,
      winEnd: 0,
      renderStart: 0,
      rows: [],
      activeWatermarkWord: null,
    };
  }

  const effectiveScale =
    mode === "hero"
      ? Math.min(sizeScale, 1.16)
      : mode === "card"
        ? Math.min(sizeScale, 0.54)
        : sizeScale;

  const clampedActive = Math.max(0, Math.min(words.length - 1, activeWordIndex));
  const winStart = Math.max(0, clampedActive - 3);
  const winEnd = clampedActive + 1;
  const renderStart = Math.max(0, winStart - 1);

  const xScale = mode === "card" ? effectiveScale * 0.68 : effectiveScale;
  const specs = new Map<number, VerciWordSpec>();
  for (let i = renderStart; i < winEnd; i++) {
    specs.set(
      i,
      measureVerciWord(words[i], clampedActive, words.length, effectiveScale, mode)
    );
  }

  let totalVisibleHeight = 0;
  for (let i = winStart; i < winEnd; i++) {
    totalVisibleHeight += specs.get(i)!.rowHeightPx;
  }

  const rows: VerciVisualRow[] = [];
  let cursorY = -totalVisibleHeight / 2;

  for (let i = winStart; i < winEnd; i++) {
    const spec = specs.get(i)!;
    const yPx = cursorY + spec.rowHeightPx / 2;
    cursorY += spec.rowHeightPx;

    const age = clampedActive - i;
    const opacity = spec.isActive
      ? 1
      : age === 1
        ? 0.92
        : age === 2
          ? 0.86
          : 0.78;

    rows.push({
      index: i,
      text: words[i].text,
      xPx: Number((VERCI_X_PATTERN[i % VERCI_X_PATTERN.length] * xScale).toFixed(2)),
      yPx: Number(yPx.toFixed(2)),
      fontSizeRem: Number(spec.fontSizeRem.toFixed(3)),
      fontWeight: spec.fontWeight,
      opacity,
      isActive: spec.isActive,
      isExitingRow: false,
      hasIcon: spec.hasIcon,
      iconSide: spec.iconSide,
      iconSizePx: spec.iconSizePx,
      rowTiltDeg: spec.rowTiltDeg,
      cutoutTiltDeg: spec.cutoutTiltDeg,
    });
  }

  if (renderStart < winStart) {
    const exitIdx = renderStart;
    const exitSpec = specs.get(exitIdx)!;
    const topVisibleCenter = rows[0]?.yPx ?? 0;
    const topVisibleHeight = specs.get(winStart)!.rowHeightPx;
    const exitYPx =
      topVisibleCenter -
      topVisibleHeight * 0.5 -
      exitSpec.rowHeightPx * 0.52 -
      8 * effectiveScale;

    rows.unshift({
      index: exitIdx,
      text: words[exitIdx].text,
      xPx: Number(
        (VERCI_X_PATTERN[exitIdx % VERCI_X_PATTERN.length] * xScale).toFixed(2)
      ),
      yPx: Number(exitYPx.toFixed(2)),
      fontSizeRem: Number(exitSpec.fontSizeRem.toFixed(3)),
      fontWeight: exitSpec.fontWeight,
      opacity: 0,
      isActive: false,
      isExitingRow: true,
      hasIcon: exitSpec.hasIcon,
      iconSide: exitSpec.iconSide,
      iconSizePx: exitSpec.iconSizePx,
      rowTiltDeg: exitSpec.rowTiltDeg,
      cutoutTiltDeg: exitSpec.cutoutTiltDeg,
    });
  }

  // Pick the most recent icon word at or above activeWordIndex for the translucent backdrop watermark
  let activeWatermarkWord: string | null = null;
  for (let i = clampedActive; i >= 0; i--) {
    if (matchKeywordIcon(words[i].text) !== null) {
      activeWatermarkWord = words[i].text;
      break;
    }
  }

  return {
    winStart,
    winEnd,
    renderStart,
    rows,
    activeWatermarkWord,
  };
}

/**
 * Evaluates gentle continuous ambient sway and breathing transform for Verci Visual
 * so the stage remains subtly alive between discrete word transitions.
 */
export function computeVerciStageTransform(
  timeMs: number,
  pulseBoost: number,
  reducedMotion: boolean,
  mode: VerciStageMode
): string {
  if (reducedMotion || mode === "card") {
    return `scale(${pulseBoost.toFixed(4)})`;
  }
  const yaw = Math.sin(timeMs / 2400) * 2.4;
  const pitch = Math.cos(timeMs / 2900) * 1.1;
  const roll = Math.sin(timeMs / 3600) * 0.65;
  const floatX = Math.sin(timeMs / 2700) * 3.2;
  const floatY = Math.cos(timeMs / 3100) * 2.1;

  return `perspective(1040px) translate3d(${floatX.toFixed(2)}px, ${floatY.toFixed(2)}px, 0) rotateY(${yaw.toFixed(2)}deg) rotateX(${pitch.toFixed(2)}deg) rotateZ(${roll.toFixed(2)}deg) scale(${pulseBoost.toFixed(4)})`;
}
