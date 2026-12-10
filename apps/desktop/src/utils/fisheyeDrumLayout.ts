import { TimedWord } from "./wordSync";

export type FisheyeStageMode = "hero" | "card" | "overlay";

export type FisheyeSlotRole =
  | "far-top"
  | "near-top"
  | "focal"
  | "near-bottom"
  | "far-bottom";

export interface FisheyeDrumRow {
  index: number;
  text: string;
  role: FisheyeSlotRole;
  yPx: number;
  zPx: number;
  rotateXDeg: number;
  skewXDeg: number;
  tiltDeg: number;
  scale: number;
  opacity: number;
  fontSizeRem: number;
  fontWeight: number;
  isCutout: boolean;
  iconSide: "left" | "right";
  iconSizePx: number;
}

export interface FisheyeDrumLayout {
  activeIdx: number;
  renderStart: number;
  renderEnd: number;
  rows: FisheyeDrumRow[];
}

const CUTOUT_TILT_PATTERN = [-2.1, 1.75, -1.45, 1.95, -1.6, 1.35];
const FOCAL_TILT_PATTERN = [-0.7, 0.55, -0.45, 0.65, -0.5, 0.45];

function lengthAttenuation(text: string): number {
  const len = text.trim().length;
  if (len <= 7) return 1;
  return Math.max(0.56, 7.2 / len);
}

/**
 * Assigns crisp alternating inline icon sides matching the reference video
 * (`Sing` left, `loud` right, `paper` right, `plane` left, `moon` right, `hear` left).
 */
export function resolveFisheyeIconSide(text: string, index: number): "left" | "right" {
  const clean = text.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (
    clean === "paper" ||
    clean === "loud" ||
    clean === "moon" ||
    clean === "dry" ||
    clean === "runs" ||
    clean === "road"
  ) {
    return "right";
  }
  if (
    clean === "sing" ||
    clean === "plane" ||
    clean === "hear" ||
    clean === "hold" ||
    clean === "heart" ||
    clean === "sun"
  ) {
    return "left";
  }
  return index % 2 === 0 ? "left" : "right";
}

/**
 * Computes tight-packed 3-word spherical lens coordinates across the 5-slot rolling window
 * (`-2` exiting top .. `+2` staging bottom) matching the proportions and barrel curve in 13-48-38.mp4.
 */
export function computeFisheyeDrumLayout(
  words: TimedWord[],
  activeWordIndex: number,
  activeWordElapsedMs: number,
  sizeScale: number,
  mode: FisheyeStageMode,
  reducedMotion: boolean
): FisheyeDrumLayout {
  if (words.length === 0) {
    return { activeIdx: 0, renderStart: 0, renderEnd: 0, rows: [] };
  }

  const effScale =
    mode === "hero"
      ? Math.min(sizeScale, 1.12)
      : mode === "card"
        ? Math.min(sizeScale, 0.41)
        : sizeScale;

  const activeIdx = Math.max(0, Math.min(words.length - 1, activeWordIndex));
  const renderStart = Math.max(0, activeIdx - 2);
  const renderEnd = Math.min(words.length, activeIdx + 3);

  const focalWord = words[activeIdx];
  const focalRem = 4.65 * effScale * lengthAttenuation(focalWord.text);
  const focalVisualH = focalRem * 16 * 0.94;

  const isLeadFlash =
    !reducedMotion &&
    activeIdx === 0 &&
    activeWordElapsedMs >= 0 &&
    activeWordElapsedMs < 185;

  const rows: FisheyeDrumRow[] = [];

  for (let i = renderStart; i < renderEnd; i++) {
    const w = words[i];
    const delta = i - activeIdx;
    const lenScale = lengthAttenuation(w.text);
    const tiltSign = CUTOUT_TILT_PATTERN[i % CUTOUT_TILT_PATTERN.length];
    const focalTilt = FOCAL_TILT_PATTERN[i % FOCAL_TILT_PATTERN.length];

    // Base typography matches center size smoothly so DOM scaling rides on the GPU transform
    const fontSizeRem = 4.65 * effScale * lenScale;
    let role: FisheyeSlotRole;
    let yPx = 0;
    let zPx = 0;
    let rotateXDeg = 0;
    let skewXDeg = 0;
    let tiltDeg = 0;
    let scale = 1;
    let opacity = 1;
    let fontWeight = 700;
    let isCutout = false;
    let iconSizePx = 38 * effScale;

    if (delta <= -2) {
      role = "far-top";
      yPx = -(focalVisualH * 0.72 + 28 * effScale);
      zPx = -76;
      rotateXDeg = 34;
      skewXDeg = -8;
      tiltDeg = 0;
      scale = 0.34;
      opacity = 0;
      fontWeight = 600;
      iconSizePx = 22 * effScale;
    } else if (delta === -1) {
      role = "near-top";
      yPx = -(focalVisualH * 0.56 + 14 * effScale);
      zPx = -26;
      rotateXDeg = 24;
      skewXDeg = -7;
      tiltDeg = 0;
      scale = 0.44;
      opacity = 0.84;
      fontWeight = 600;
      iconSizePx = 28 * effScale;
    } else if (delta === 0) {
      role = "focal";
      yPx = 0;
      zPx = 32;
      rotateXDeg = 0;
      skewXDeg = 0;
      tiltDeg = isLeadFlash ? tiltSign * 0.85 : focalTilt;
      scale = 1.0;
      opacity = 1;
      fontWeight = 700;
      isCutout = isLeadFlash;
      iconSizePx = 38 * effScale;
    } else if (delta === 1) {
      role = "near-bottom";
      yPx = isLeadFlash
        ? focalVisualH * 0.78 + 20 * effScale
        : focalVisualH * 0.52 + 16 * effScale;
      zPx = isLeadFlash ? -58 : -24;
      rotateXDeg = isLeadFlash ? -38 : -31;
      skewXDeg = 0;
      tiltDeg = tiltSign;
      scale = isLeadFlash ? 0.38 : 0.46;
      opacity = isLeadFlash ? 0 : 0.98;
      fontWeight = 800;
      isCutout = true;
      iconSizePx = 30 * effScale;
    } else {
      role = "far-bottom";
      yPx = focalVisualH * 0.8 + 24 * effScale;
      zPx = -76;
      rotateXDeg = -38;
      skewXDeg = 0;
      tiltDeg = tiltSign;
      scale = 0.32;
      opacity = 0;
      fontWeight = 800;
      isCutout = true;
      iconSizePx = 24 * effScale;
    }

    rows.push({
      index: i,
      text: w.text,
      role,
      yPx: Number(yPx.toFixed(2)),
      zPx: Number(zPx.toFixed(2)),
      rotateXDeg,
      skewXDeg,
      tiltDeg,
      scale,
      opacity,
      fontSizeRem: Number(fontSizeRem.toFixed(3)),
      fontWeight,
      isCutout,
      iconSide: resolveFisheyeIconSide(w.text, i),
      iconSizePx: Number(iconSizePx.toFixed(1)),
    });
  }

  return { activeIdx, renderStart, renderEnd, rows };
}

/**
 * Wide-angle short focal perspective (270px) producing authentic spherical fisheye foreshortening.
 */
export function computeFisheyeLensTransform(
  timeMs: number,
  pulseBoost: number,
  reducedMotion: boolean,
  mode: FisheyeStageMode
): string {
  const swayZ = reducedMotion ? -0.4 : -0.4 + Math.sin(timeMs / 1700) * 1.1;
  const swayY = reducedMotion ? -1.8 : -1.8 + Math.cos(timeMs / 2100) * 2.8;
  const driftX = reducedMotion || mode === "card" ? 0 : Math.sin(timeMs / 2300) * 3.0;

  return `perspective(270px) translate3d(${driftX.toFixed(2)}px, 0, 0) rotateY(${swayY.toFixed(2)}deg) rotateZ(${swayZ.toFixed(2)}deg) scale(${pulseBoost.toFixed(4)})`;
}
