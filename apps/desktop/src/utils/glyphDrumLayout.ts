import { TimedWord } from "./wordSync";

export type GlyphStageMode = "hero" | "card" | "overlay";

export type GlyphSlotRole =
  | "far-top"
  | "near-top"
  | "focal"
  | "near-bottom"
  | "far-bottom";

export interface GlyphDrumRow {
  index: number;
  text: string;
  role: GlyphSlotRole;
  delta: number;
  yPx: number;
  rotateXDeg: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  cutoutStrength: number;
  fontSizePx: number;
  fontWeight: number;
}

export interface GlyphDrumLayout {
  scrollPos: number;
  activeIdx: number;
  fontSizePx: number;
  lensHalfHPx: number;
  clipTopPx: number;
  clipBottomPx: number;
  rows: GlyphDrumRow[];
}

export interface GlyphLensUniforms {
  tiltRad: number;
  panX: number;
  panY: number;
  zoom: number;
  barrelX: number;
  barrelY: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Prevents overly long words from overflowing horizontally under barrel magnification.
 */
export function glyphLengthAttenuation(text: string): number {
  const len = text.trim().length;
  if (len <= 6) return 1;
  return Math.max(0.6, 6.5 / len);
}

/**
 * Computes continuous interpolated rows for Glyph's 3-word optical Fisheye drum,
 * calibrated against Verci Fisheye proportions, sphere foreshortening, and horizon clipping.
 */
export function computeGlyphDrumLayout(
  words: TimedWord[],
  scrollPos: number,
  activeWordIndex: number,
  activeWordElapsedMs: number,
  sizeScale: number,
  stageWidthPx: number,
  stageHeightPx: number,
  mode: GlyphStageMode,
  reducedMotion: boolean
): GlyphDrumLayout {
  const safeH = Math.max(80, stageHeightPx);
  const safeW = Math.max(120, stageWidthPx);
  const effectiveSize =
    mode === "hero"
      ? clamp(sizeScale, 0.72, 1.18)
      : mode === "card"
        ? 0.96
        : clamp(sizeScale, 0.72, 1.35);

  const lensHalfHPx =
    mode === "card"
      ? Math.min(safeH * 0.54, safeW * 0.42)
      : mode === "overlay"
        ? Math.min(safeH * 0.44, safeW * 0.32, 128 * effectiveSize)
        : Math.min(safeH * 0.56, safeW * 0.45, 240 * effectiveSize);

  // Tight asymmetric aperture trims upper neighbor cap & lower cutout strip cleanly
  const clipTopPx = -Math.min(safeH * 0.46, lensHalfHPx * 0.80);
  const clipBottomPx = Math.min(safeH * 0.41, lensHalfHPx * 0.70);
  const baseFontSizePx = lensHalfHPx * 0.84;

  if (words.length === 0) {
    return {
      scrollPos,
      activeIdx: 0,
      fontSizePx: baseFontSizePx,
      lensHalfHPx,
      clipTopPx,
      clipBottomPx,
      rows: [],
    };
  }

  const activeIdx = clamp(Math.round(activeWordIndex), 0, words.length - 1);
  const clampedScroll = clamp(scrollPos, 0, Math.max(0, words.length - 1));
  const minIdx = Math.max(0, Math.floor(clampedScroll) - 1);
  const maxIdx = Math.min(words.length - 1, Math.ceil(clampedScroll) + 1);

  const leadFlashRatio =
    !reducedMotion && activeIdx === 0 && activeWordElapsedMs >= 0 && activeWordElapsedMs < 210
      ? 1 - smoothstep(145, 210, activeWordElapsedMs)
      : 0;

  const rows: GlyphDrumRow[] = [];

  for (let i = minIdx; i <= maxIdx; i++) {
    const w = words[i];
    const delta = i - clampedScroll;
    const absDelta = Math.abs(delta);
    const lenScale = glyphLengthAttenuation(w.text);
    const fontSizePx = baseFontSizePx * lenScale;

    let role: GlyphSlotRole = "focal";
    if (delta <= -1.35) role = "far-top";
    else if (delta <= -0.35) role = "near-top";
    else if (delta < 0.35) role = "focal";
    else if (delta < 1.35) role = "near-bottom";
    else role = "far-bottom";

    // Puts near-top cleanly near upper clip & near-bottom right across lower clip horizon
    const pitchPx = delta < 0 ? lensHalfHPx * 0.68 : lensHalfHPx * 0.72;
    const yPx = delta * pitchPx;

    const horizonT = smoothstep(0, 1.0, absDelta);
    const rotateXDeg =
      delta < 0 ? lerp(0, 36, horizonT) : lerp(0, -40, horizonT);

    let scaleX = lerp(1.0, 0.66, horizonT);
    let scaleY = lerp(1.0, 0.50, horizonT);

    const focusProximity = Math.max(0, 1 - absDelta * 2.2);
    if (leadFlashRatio > 0 && i === 0) {
      const popT = smoothstep(0, 1, clamp(activeWordElapsedMs / 150, 0, 1));
      const leadScale = lerp(0.92, 1.0, popT);
      scaleX *= leadScale;
      scaleY *= leadScale;
    } else if (focusProximity > 0 && absDelta > 0.02) {
      const swell = 1 + 0.045 * Math.sin(focusProximity * Math.PI);
      scaleX *= swell;
      scaleY *= swell;
    }

    let cutoutStrength = 0;
    if (delta > 0.16) {
      cutoutStrength = smoothstep(0.16, 0.38, delta);
    }
    if (i === 0 && leadFlashRatio > 0) {
      cutoutStrength = Math.max(cutoutStrength, leadFlashRatio);
    }

    let opacity = 1;
    if (delta < 0) {
      opacity = lerp(1.0, 0.8, smoothstep(0, 1, absDelta));
      if (absDelta > 1) {
        opacity *= 1 - smoothstep(1, 1.4, absDelta);
      }
    } else if (delta > 0) {
      opacity = lerp(1.0, 0.98, smoothstep(0, 1, absDelta));
      if (absDelta > 1) {
        opacity *= 1 - smoothstep(1, 1.4, absDelta);
      }
      if (i > 0 && leadFlashRatio > 0.25) {
        opacity *= 1 - smoothstep(0.25, 0.85, leadFlashRatio) * 0.75;
      }
    }

    const fontWeight = cutoutStrength > 0.45 ? 800 : delta < -0.4 ? 600 : 700;

    rows.push({
      index: i,
      text: w.text,
      role,
      delta,
      yPx,
      rotateXDeg,
      scaleX,
      scaleY,
      opacity: clamp(opacity, 0, 1),
      cutoutStrength: clamp(cutoutStrength, 0, 1),
      fontSizePx,
      fontWeight,
    });
  }

  return {
    scrollPos: clampedScroll,
    activeIdx,
    fontSizePx: baseFontSizePx,
    lensHalfHPx,
    clipTopPx,
    clipBottomPx,
    rows,
  };
}

/**
 * Wide-angle barrel coefficients tuned so center focal bulges subtly while
 * horizon cutouts keep crisp flat tops without upward corner curl.
 */
export function computeGlyphLensUniforms(
  timeMs: number,
  pulseBoost: number,
  reducedMotion: boolean,
  mode: GlyphStageMode
): GlyphLensUniforms {
  const idleFactor = reducedMotion ? 0 : mode === "card" ? 0.4 : 1;
  const tiltRad = ((-0.4 + Math.sin(timeMs / 1700) * 1.1) * idleFactor * Math.PI) / 180;
  const panX = reducedMotion || mode === "card" ? 0 : Math.sin(timeMs / 2300) * 0.006;
  const panY = reducedMotion || mode === "card" ? 0 : Math.cos(timeMs / 1950) * 0.004;

  const baseZoom = mode === "card" ? 0.84 : 0.78;
  const zoom = baseZoom / Math.max(0.92, pulseBoost);

  return {
    tiltRad,
    panX,
    panY,
    zoom,
    barrelX: 0.42,
    barrelY: 0.13,
  };
}
