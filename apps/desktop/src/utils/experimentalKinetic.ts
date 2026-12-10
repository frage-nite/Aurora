import { TimedWord, chunkPhraseWords } from "./wordSync";

export type WhoopyPattern =
  | "orbital_brick"
  | "cube_l_corner"
  | "escalator_runway"
  | "split_corridor"
  | "orthographic_cube"
  | "angled_slam_wall";

export interface WhoopyWordNode {
  index: number;
  text: string;
  startMs: number;
  endMs: number;
  /** World-space anchor center X (px in canonical world coords). */
  wx: number;
  /** World-space anchor center Y (px in canonical world coords). */
  wy: number;
  /** World-space orientation in degrees (0, 90, -90, 180, etc.). */
  wRot: number;
  /** Canonical pixel font size before viewport safe-box fitting. */
  fontPx: number;
  /** Narrow horizontal proportions & optional italic slant. */
  condensed: boolean;
  italic: boolean;
  /** Optional subtle slant skew in degrees. */
  skewDeg: number;
  /** High-contrast color role over Aurora gradients / dark overlays. */
  accent: "white" | "red";
  /** Entrance choreography mode for this word. */
  motion: "type" | "bounce" | "zoom" | "escalator" | "split_gate";
  /** Group stop index synchronized with camera stops. */
  stopIndex: number;
  /** Estimated visual width in world px. */
  estWidthPx: number;
  /** Estimated visual height in world px. */
  estHeightPx: number;
  /** Row index inside multi-line wall modes. */
  wallRow?: number;
}

export interface WhoopyCameraStop {
  stopIndex: number;
  atMs: number;
  whipMs: number;
  cx: number;
  cy: number;
  camRot: number;
  camScale: number;
  camTiltX: number;
  camTiltY: number;
  /** Required world bounding width around (cx, cy) so all words stay inside screen safe margins. */
  spanW: number;
  /** Required world bounding height around (cx, cy) so all words stay inside screen safe margins. */
  spanH: number;
}

export interface WhoopyWorldPlan {
  pattern: WhoopyPattern;
  chunkIndex: number;
  chunkStartMs: number;
  chunkEndMs: number;
  words: WhoopyWordNode[];
  cameraStops: WhoopyCameraStop[];
  splitWordIndex: number;
  throughWordIndex: number;
}

export interface WhoopyCameraPose {
  cx: number;
  cy: number;
  camRot: number;
  camScale: number;
  camTiltX: number;
  camTiltY: number;
  /** Smoothly interpolated viewport bounding width required around (cx, cy). */
  spanW: number;
  /** Smoothly interpolated viewport bounding height required around (cx, cy). */
  spanH: number;
  stageOpacity: number;
  whipStretch: number;
  whipDx: number;
  whipDy: number;
  whipDrot: number;
  activeStopIndex: number;
}

export interface WhoopySplitDoorState {
  openProgress: number;
  halfShiftPct: number;
  halvesOpacity: number;
}

export interface WhoopyCharFrame {
  char: string;
  opacity: number;
  /** Normalized upward mask-rise offset [1 = below baseline, 0 = settled]. */
  riseFraction: number;
}

export interface WhoopyWordVisualState {
  visible: boolean;
  scale: number;
  txPx: number;
  tyPx: number;
  /** Normalized upward baseline mask reveal [1 = clipped below baseline, 0 = fully revealed]. */
  revealClipFraction: number;
  opacity: number;
  typeProgress: number;
  elapsedMs: number;
}

const CONNECTOR_WORDS = new Set([
  "A",
  "AN",
  "THE",
  "OF",
  "IN",
  "ON",
  "AT",
  "TO",
  "MY",
  "ME",
  "BY",
  "OR",
  "SO",
  "NO",
  "IF",
  "IS",
  "WAS",
  "ARE",
  "I",
  "YOU",
  "WE",
  "HE",
  "SHE",
  "IT",
  "THEY",
  "AND",
  "BUT",
  "FOR",
  "WITH",
  "FROM",
  "JUST",
  "INTO",
  "THAT",
  "THIS",
]);

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function quinticSmoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * u * (u * (u * 6 - 15) + 10);
}

/**
 * Principle-correct easeOutExpo from `kinetic-typography`: `1 - 2^(-10 * u)`.
 * Stretches smooth subpixel tail deceleration across many 60fps frames.
 */
export function easeOutExpo(u: number): number {
  const t = clamp(u, 0, 1);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.pow(2, -10 * t);
}

/**
 * Cinematic C2-in / easeOutExpo-out whip transition:
 * smooth 0-slope ease-in acceleration into peak whip followed by long fluid easeOutExpo tail.
 */
function easeWhipCinematic(u: number): number {
  const t = clamp(u, 0, 1);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Blend cubic ease-in for first 18% into long silky easeOutExpo tail
  const inRamp = quinticSmoothstep(clamp(t / 0.24, 0, 1));
  const outTail = easeOutExpo(t);
  return lerp(inRamp * 0.14, outTail, quinticSmoothstep(clamp(t / 0.35, 0, 1)));
}

/**
 * Silky kinetic spring per `kinetic-typography` timings (~440ms settle, ~26 frames at 60fps).
 */
export function evalWhoopySpring(
  elapsedMs: number,
  settleMs = 440,
  reducedMotion = false
): number {
  if (elapsedMs < 0) return 0;
  if (reducedMotion || settleMs <= 0) return 1;
  const u = clamp(elapsedMs / settleMs, 0, 1);
  if (u >= 1) return 1;
  const expo = easeOutExpo(u);
  const overshoot =
    u > 0.16
      ? Math.sin(((u - 0.16) / 0.84) * Math.PI * 1.45) *
        Math.pow(1 - u, 2.2) *
        0.075
      : 0;
  return clamp(expo + overshoot, 0, 1.06);
}

/**
 * Character-staggered masked baseline reveal (`26ms/char` offset, `340ms` `easeOutExpo` rise + fade)
 * directly following `kinetic-typography` character stagger recipes.
 */
export function computeCharStaggerFrames(
  text: string,
  elapsedMs: number,
  wordSpanMs: number,
  reducedMotion = false
): WhoopyCharFrame[] {
  const len = text.length;
  if (len === 0) return [];
  if (reducedMotion || elapsedMs < 0) {
    return Array.from(text, (char) => ({
      char,
      opacity: reducedMotion ? 1 : 0,
      riseFraction: reducedMotion ? 0 : 1,
    }));
  }
  // Keep total stagger envelope tight enough so long words still finish crisply in musical cadence
  const staggerMs = clamp((wordSpanMs * 0.52) / Math.max(1, len), 16, 30);
  const perCharDurMs = clamp(wordSpanMs * 0.65, 220, 360);
  const out: WhoopyCharFrame[] = [];
  for (let i = 0; i < len; i++) {
    const cElapsed = elapsedMs - i * staggerMs;
    if (cElapsed <= 0) {
      // Lead character shows soft immediate onset at frame 0 so line switches never flash blank
      out.push({ char: text[i], opacity: i === 0 ? 0.24 : 0, riseFraction: i === 0 ? 0.85 : 1 });
    } else {
      const u = clamp(cElapsed / perCharDurMs, 0, 1);
      const eased = easeOutExpo(u);
      const baseOpacity = quinticSmoothstep(clamp(u / 0.45, 0, 1));
      const opacity = i === 0 ? Math.max(0.24, baseOpacity) : baseOpacity;
      out.push({
        char: text[i],
        opacity,
        riseFraction: Math.max(0, 1 - eased),
      });
    }
  }
  return out;
}

/**
 * Legacy helper retained for API compatibility & progress tests.
 */
export function computeSoftTypedChars(
  text: string,
  progress: number,
  tailChars = 2.6
): Array<{ char: string; opacity: number }> {
  const len = text.length;
  if (len === 0) return [];
  const p = clamp(progress, 0, 1);
  if (p >= 0.996) {
    return Array.from(text, (char) => ({ char, opacity: 1 }));
  }
  const cursor = p * (len + tailChars);
  const out: Array<{ char: string; opacity: number }> = [];
  for (let i = 0; i < len; i++) {
    const raw = clamp((cursor - i) / Math.max(0.85, tailChars), 0, 1);
    out.push({ char: text[i], opacity: quinticSmoothstep(raw) });
  }
  return out;
}

// Per-glyph width calibration matching uppercase Montserrat 900 proportions
function charAdvanceFactor(ch: string): number {
  if (ch === "M" || ch === "W") return 0.98;
  if (
    ch === "O" ||
    ch === "Q" ||
    ch === "G" ||
    ch === "D" ||
    ch === "N" ||
    ch === "U" ||
    ch === "H"
  ) {
    return 0.85;
  }
  if (ch === "F" || ch === "L" || ch === "T" || ch === "J") return 0.68;
  if (ch === "I" || ch === "1" || ch === "!" || ch === "'" || ch === "’" || ch === "." || ch === ",") {
    return 0.36;
  }
  if (ch === " ") return 0.34;
  return 0.76;
}

function estimateWordWidth(
  text: string,
  fontPx: number,
  condensed: boolean
): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    units += charAdvanceFactor(text[i]);
  }
  const factor = condensed ? 0.88 : 1.0;
  return Math.max(fontPx * 0.78, units * fontPx * factor);
}

function estimateWordHeight(fontPx: number): number {
  return fontPx * 0.9;
}

function cleanUpperWord(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : raw.toUpperCase();
}

function isConnector(upper: string): boolean {
  const alpha = upper.replace(/[^A-Z0-9]/g, "");
  return CONNECTOR_WORDS.has(alpha);
}

function fitFontPx(
  text: string,
  basePx: number,
  maxWidthPx: number,
  condensed: boolean
): number {
  const unitW = Math.max(0.4, estimateWordWidth(text, 100, condensed) / 100);
  const rawW = basePx * unitW;
  if (rawW <= maxWidthPx) return basePx;
  return Math.max(
    24,
    Math.floor((maxWidthPx / unitW) * 10) / 10
  );
}

function computeCinematicWhipDuration(
  nextAtMs: number | undefined,
  currentAtMs: number,
  preferredMs = 420
): number {
  if (nextAtMs === undefined) return preferredMs;
  const gap = Math.max(200, nextAtMs - currentAtMs);
  return clamp(gap * 0.82, 320, 480);
}

function selectPattern(lineIndex: number, count: number): WhoopyPattern {
  const cycle: WhoopyPattern[] = [
    "orbital_brick",
    "cube_l_corner",
    "escalator_runway",
    "split_corridor",
    "orthographic_cube",
    "angled_slam_wall",
  ];
  const base = cycle[Math.abs(lineIndex) % cycle.length];
  if (count <= 2) {
    if (base === "angled_slam_wall" || base === "escalator_runway") {
      return "orbital_brick";
    }
    if (base === "split_corridor") return "cube_l_corner";
  }
  return base;
}

/**
 * Computes the exact screen-projected bounding box `[minX, maxX, minY, maxY]` of visible nodes
 * from camera `(cx, cy, camRot, camTiltX, camTiltY)`, including perspective & entrance pop headroom.
 */
function measureStopViewportSpan(
  nodes: WhoopyWordNode[],
  maxStopIdx: number,
  cx: number,
  cy: number,
  camRot: number,
  camTiltX = 0,
  camTiltY = 0
): { minX: number; maxX: number; minY: number; maxY: number; spanW: number; spanH: number } {
  const relevant = nodes.filter((n) => n.stopIndex <= maxStopIdx);
  if (relevant.length === 0) {
    return { minX: -120, maxX: 120, minY: -80, maxY: 80, spanW: 240, spanH: 160 };
  }
  const rad = (camRot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const tiltXRad = (camTiltX * Math.PI) / 180;
  const tiltYRad = (camTiltY * Math.PI) / 180;
  const cosTX = Math.cos(tiltXRad);
  const sinTX = Math.sin(tiltXRad);
  const cosTY = Math.cos(tiltYRad);
  const sinTY = Math.sin(tiltYRad);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const n of relevant) {
    const vx = n.wx - cx;
    const vy = n.wy - cy;
    const rx = vx * cos - vy * sin;
    const ry = vx * sin + vy * cos;
    const zDepth = -ry * sinTX + rx * sinTY;
    const persp = 880 / Math.max(340, 880 - zDepth);
    const px = rx * cosTY * persp;
    const py = ry * cosTX * persp;

    const scrRad = ((n.wRot + camRot) * Math.PI) / 180;
    const cosA = Math.abs(Math.cos(scrRad));
    const sinA = Math.abs(Math.sin(scrRad));
    const skewPadX = Math.abs(Math.tan((n.skewDeg * Math.PI) / 180)) * n.estHeightPx * 0.45;
    const halfW = (n.estWidthPx * cosA + n.estHeightPx * sinA) * 0.56 * persp * 1.09 + skewPadX;
    const halfH = (n.estWidthPx * sinA + n.estHeightPx * cosA) * 0.62 * persp * 1.09;

    minX = Math.min(minX, px - halfW);
    maxX = Math.max(maxX, px + halfW);
    minY = Math.min(minY, py - halfH);
    maxY = Math.max(maxY, py + halfH);
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    spanW: Math.max(150, maxX - minX + 46),
    spanH: Math.max(104, maxY - minY + 38),
  };
}

/**
 * Re-centers every cameraStop `(cx, cy)` onto the exact midpoint of its visible group's
 * perspective-projected bounding box and computes exact `(spanW, spanH)` for screen-safe fitting!
 */
function finalizeStopFraming(
  nodes: WhoopyWordNode[],
  stops: WhoopyCameraStop[],
  _options: { centerAllStops?: boolean } = {}
): void {
  for (const stop of stops) {
    const scope = stop.stopIndex;
    const m = measureStopViewportSpan(
      nodes,
      scope,
      stop.cx,
      stop.cy,
      stop.camRot,
      stop.camTiltX,
      stop.camTiltY
    );
    // Shift cx, cy in world coordinates so flat screen midpoint becomes (0, 0)
    const mFlat = measureStopViewportSpan(nodes, scope, stop.cx, stop.cy, stop.camRot, 0, 0);
    const midScrX = (mFlat.minX + mFlat.maxX) / 2;
    const midScrY = (mFlat.minY + mFlat.maxY) / 2;
    const invRad = (-stop.camRot * Math.PI) / 180;
    const cosI = Math.cos(invRad);
    const sinI = Math.sin(invRad);
    stop.cx += midScrX * cosI - midScrY * sinI;
    stop.cy += midScrX * sinI + midScrY * cosI;
    const m2 = measureStopViewportSpan(
      nodes,
      scope,
      stop.cx,
      stop.cy,
      stop.camRot,
      stop.camTiltX,
      stop.camTiltY
    );
    // Guarantee safe margin even around slight perspective asymmetric offsets
    const asymX = Math.max(Math.abs(m2.minX), Math.abs(m2.maxX)) * 2 + 46;
    const asymY = Math.max(Math.abs(m2.minY), Math.abs(m2.maxY)) * 2 + 38;
    stop.spanW = Math.max(m.spanW, m2.spanW, asymX);
    stop.spanH = Math.max(m.spanH, m2.spanH, asymY);
  }
}

interface BoxDimensions {
  boxW: number;
  boxH: number;
}

function buildCompactStop0Brick(
  words: TimedWord[],
  endIdx: number,
  nodes: WhoopyWordNode[],
  targetWidthPx: number,
  firstMotion: "type" | "zoom"
): BoxDimensions {
  if (endIdx === 1) {
    const t0 = cleanUpperWord(words[0].text);
    const f0 = fitFontPx(t0, 68, Math.max(targetWidthPx + 30, 230), false);
    const w0 = estimateWordWidth(t0, f0, false);
    const h0 = estimateWordHeight(f0);
    nodes.push({
      index: 0,
      text: t0,
      startMs: words[0].startMs,
      endMs: words[0].endMs,
      wx: 0,
      wy: 0,
      wRot: 0,
      fontPx: f0,
      condensed: false,
      italic: false,
      skewDeg: 0,
      accent: "white",
      motion: firstMotion,
      stopIndex: 0,
      estWidthPx: w0,
      estHeightPx: h0,
    });
    return { boxW: w0, boxH: h0 };
  }

  if (endIdx === 2) {
    const t0 = cleanUpperWord(words[0].text);
    const t1 = cleanUpperWord(words[1].text);
    const f0 = fitFontPx(t0, 38, targetWidthPx, false);
    const f1 = fitFontPx(t1, 56, targetWidthPx, true);
    const w0 = estimateWordWidth(t0, f0, false);
    const h0 = estimateWordHeight(f0);
    const w1 = estimateWordWidth(t1, f1, true);
    const h1 = estimateWordHeight(f1);
    const boxW = Math.max(w0, w1);
    const gapY = 10;
    const totalH = h0 + gapY + h1;
    const y0 = -totalH / 2 + h0 / 2;
    const y1 = totalH / 2 - h1 / 2;
    const x0 = boxW / 2 - w0 / 2;
    const x1 = boxW / 2 - w1 / 2;

    nodes.push({
      index: 0,
      text: t0,
      startMs: words[0].startMs,
      endMs: words[0].endMs,
      wx: x0,
      wy: y0,
      wRot: 0,
      fontPx: f0,
      condensed: false,
      italic: false,
      skewDeg: 0,
      accent: isConnector(t0) ? "red" : "white",
      motion: firstMotion,
      stopIndex: 0,
      estWidthPx: w0,
      estHeightPx: h0,
    });
    nodes.push({
      index: 1,
      text: t1,
      startMs: words[1].startMs,
      endMs: words[1].endMs,
      wx: x1,
      wy: y1,
      wRot: 0,
      fontPx: f1,
      condensed: true,
      italic: false,
      skewDeg: 0,
      accent: isConnector(t1) ? "red" : "white",
      motion: "type",
      stopIndex: 0,
      estWidthPx: w1,
      estHeightPx: h1,
    });
    return { boxW, boxH: totalH };
  }

  const t0 = cleanUpperWord(words[0].text);
  const t1 = cleanUpperWord(words[1].text);
  const t2 = cleanUpperWord(words[2].text);
  const f0 = fitFontPx(t0, 38, targetWidthPx, false);
  const w0 = estimateWordWidth(t0, f0, false);
  const h0 = estimateWordHeight(f0);

  const fPairRaw = Math.min(
    fitFontPx(t1, 52, targetWidthPx * 0.5, true),
    fitFontPx(t2, 52, targetWidthPx * 0.5, true)
  );
  let w1 = estimateWordWidth(t1, fPairRaw, true);
  let w2 = estimateWordWidth(t2, fPairRaw, true);
  const gapX = 16;
  const rawPairW = w1 + gapX + w2;
  const shrink = rawPairW > targetWidthPx ? targetWidthPx / rawPairW : 1;
  const fPair = Math.max(26, Math.floor(fPairRaw * shrink));
  w1 = estimateWordWidth(t1, fPair, true);
  w2 = estimateWordWidth(t2, fPair, true);
  const hPair = estimateWordHeight(fPair);
  const pairW = w1 + gapX + w2;
  const boxW = Math.max(w0, pairW);
  const gapY = 10;
  const totalH = h0 + gapY + hPair;
  const y0 = -totalH / 2 + h0 / 2;
  const yBot = totalH / 2 - hPair / 2;
  const x0 = boxW / 2 - w0 / 2;
  const pairLeft = boxW / 2 - pairW;

  nodes.push({
    index: 0,
    text: t0,
    startMs: words[0].startMs,
    endMs: words[0].endMs,
    wx: x0,
    wy: y0,
    wRot: 0,
    fontPx: f0,
    condensed: false,
    italic: false,
    skewDeg: 0,
    accent: "white",
    motion: firstMotion,
    stopIndex: 0,
    estWidthPx: w0,
    estHeightPx: h0,
  });
  nodes.push({
    index: 1,
    text: t1,
    startMs: words[1].startMs,
    endMs: words[1].endMs,
    wx: pairLeft + w1 / 2,
    wy: yBot,
    wRot: 0,
    fontPx: fPair,
    condensed: true,
    italic: isConnector(t1),
    skewDeg: isConnector(t1) ? -5 : 0,
    accent: isConnector(t1) ? "red" : "white",
    motion: "type",
    stopIndex: 0,
    estWidthPx: w1,
    estHeightPx: hPair,
  });
  nodes.push({
    index: 2,
    text: t2,
    startMs: words[2].startMs,
    endMs: words[2].endMs,
    wx: pairLeft + w1 + gapX + w2 / 2,
    wy: yBot,
    wRot: 0,
    fontPx: fPair,
    condensed: true,
    italic: false,
    skewDeg: 0,
    accent: isConnector(t2) ? "red" : "white",
    motion: "type",
    stopIndex: 0,
    estWidthPx: w2,
    estHeightPx: hPair,
  });
  return { boxW, boxH: totalH };
}

function buildJustifiedWallBlock(
  words: TimedWord[],
  startIdx: number,
  endIdx: number,
  nodes: WhoopyWordNode[],
  opts: {
    originWx: number;
    originWy: number;
    wRot: number;
    targetWidthPx: number;
    baseFontPx: number;
    stopIndex: number;
    motion: "type" | "bounce" | "escalator";
    condensedRows: boolean;
    highlightConnectors: boolean;
    rowGapPx?: number;
  }
): {
  width: number;
  height: number;
  rowCenters: Array<{ row: number; wx: number; wy: number; lastWordStartMs: number }>;
} {
  const rowGap = opts.rowGapPx ?? 14;
  const baseWordGap = 24;
  const rows: Array<{
    items: Array<{
      index: number;
      word: TimedWord;
      text: string;
      f: number;
      w: number;
      h: number;
      small: boolean;
    }>;
    rawW: number;
    maxH: number;
  }> = [];

  let currentRow: (typeof rows)[number]["items"] = [];
  let currentRawW = 0;

  for (let i = startIdx; i < endIdx; i++) {
    const t = cleanUpperWord(words[i].text);
    const small = opts.highlightConnectors && isConnector(t);
    const wantPx = small ? opts.baseFontPx * 0.74 : opts.baseFontPx;
    const f = fitFontPx(t, wantPx, opts.targetWidthPx, opts.condensedRows);
    const w = estimateWordWidth(t, f, opts.condensedRows);
    const h = estimateWordHeight(f);

    if (
      currentRow.length > 0 &&
      (currentRawW + baseWordGap + w > opts.targetWidthPx || currentRow.length >= 3)
    ) {
      rows.push({
        items: currentRow,
        rawW: currentRawW,
        maxH: Math.max(...currentRow.map((it) => it.h)),
      });
      currentRow = [];
      currentRawW = 0;
    }

    currentRow.push({ index: i, word: words[i], text: t, f, w, h, small });
    currentRawW += (currentRow.length > 1 ? baseWordGap : 0) + w;
  }
  if (currentRow.length > 0) {
    rows.push({
      items: currentRow,
      rawW: currentRawW,
      maxH: Math.max(...currentRow.map((it) => it.h)),
    });
  }

  let totalH = 0;
  let actualMaxRowW = opts.targetWidthPx;
  const normalizedRows = rows.map((row) => {
    const scaleBoost =
      row.items.length === 1 && row.rawW < opts.targetWidthPx * 0.85
        ? Math.min(1.32, opts.targetWidthPx / Math.max(48, row.rawW))
        : row.rawW > 60
          ? clamp(opts.targetWidthPx / row.rawW, 0.78, 1.18)
          : 1;
    const gap = Math.max(20, baseWordGap * scaleBoost);
    let totalRowW = 0;
    const scaled = row.items.map((it, idx) => {
      const f = clamp(Math.round(it.f * scaleBoost), 24, 92);
      const w = estimateWordWidth(it.text, f, opts.condensedRows);
      const h = estimateWordHeight(f);
      totalRowW += (idx > 0 ? gap : 0) + w;
      return { ...it, f, w, h };
    });
    actualMaxRowW = Math.max(actualMaxRowW, totalRowW);
    const maxH = Math.max(...scaled.map((s) => s.h));
    totalH += maxH + rowGap;
    return { items: scaled, totalRowW, maxH, gap };
  });
  if (normalizedRows.length > 0) totalH -= rowGap;

  const rad = (opts.wRot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rowCenters: Array<{
    row: number;
    wx: number;
    wy: number;
    lastWordStartMs: number;
  }> = [];

  let cursorY = -totalH / 2;
  normalizedRows.forEach((row, rIdx) => {
    const localY = cursorY + row.maxH / 2;
    cursorY += row.maxH + rowGap;
    let cursorX = -row.totalRowW / 2;

    const rWx = opts.originWx + (0 * cos - localY * sin);
    const rWy = opts.originWy + (0 * sin + localY * cos);
    rowCenters.push({
      row: rIdx,
      wx: rWx,
      wy: rWy,
      lastWordStartMs: row.items[row.items.length - 1].word.startMs,
    });

    row.items.forEach((it, idx) => {
      const localX = cursorX + it.w / 2;
      cursorX += it.w + (idx < row.items.length - 1 ? row.gap : 0);
      const wx = opts.originWx + (localX * cos - localY * sin);
      const wy = opts.originWy + (localX * sin + localY * cos);
      nodes.push({
        index: it.index,
        text: it.text,
        startMs: it.word.startMs,
        endMs: it.word.endMs,
        wx,
        wy,
        wRot: opts.wRot,
        fontPx: it.f,
        condensed: opts.condensedRows,
        italic:
          it.small ||
          (rIdx % 2 === 1 && !it.small && opts.wRot === 0 && opts.motion === "bounce"),
        skewDeg: it.small ? -5 : 0,
        accent: it.small ? "red" : "white",
        motion: opts.motion,
        stopIndex: opts.stopIndex,
        estWidthPx: it.w,
        estHeightPx: it.h,
        wallRow: rIdx,
      });
    });
  });

  return { width: actualMaxRowW, height: totalH, rowCenters };
}

/**
 * Builds the complete 6-mode Swiss-grid aligned choreography with auto-measured
 * safe-screen framing bounds and `kinetic-typography` easeOutExpo smoothness curves.
 */
export function buildWhoopyWorldPlan(
  lineWords: TimedWord[],
  lineIndex: number,
  activeWordIndex: number,
  lineDurationMs: number
): WhoopyWorldPlan {
  if (lineWords.length === 0) {
    return {
      pattern: "orbital_brick",
      chunkIndex: 0,
      chunkStartMs: 0,
      chunkEndMs: Math.max(300, lineDurationMs),
      words: [],
      cameraStops: [
        {
          stopIndex: 0,
          atMs: 0,
          whipMs: 360,
          cx: 0,
          cy: 0,
          camRot: 0,
          camScale: 1,
          camTiltX: 0,
          camTiltY: 0,
          spanW: 240,
          spanH: 140,
        },
      ],
      splitWordIndex: -1,
      throughWordIndex: -1,
    };
  }

  const chunk = chunkPhraseWords(lineWords, activeWordIndex, 12, 76);
  const words = chunk.words;
  const count = words.length;
  const chunkStartMs = words[0].startMs;
  const chunkEndMs = Math.max(words[count - 1].endMs, chunkStartMs + 350);
  const pattern = selectPattern(lineIndex + chunk.chunkIndex, count);

  const nodes: WhoopyWordNode[] = [];
  const stops: WhoopyCameraStop[] = [];
  let splitWordIndex = -1;
  let throughWordIndex = -1;

  if (pattern === "orbital_brick") {
    const g0End = count <= 2 ? count : count >= 7 ? 3 : 2;
    const g1End =
      count <= 2
        ? count
        : count <= 4
          ? Math.min(count, g0End + 1)
          : count >= 7
            ? Math.min(count - 2, g0End + 2)
            : Math.min(count - 1, g0End + 1);

    const stop0Box = buildCompactStop0Brick(words, g0End, nodes, 145, "type");
    const wNext0 = g0End < count ? words[g0End].startMs : undefined;
    stops.push({
      stopIndex: 0,
      atMs: words[0].startMs,
      whipMs: computeCinematicWhipDuration(wNext0, words[0].startMs, 380),
      cx: 0,
      cy: 0,
      camRot: 0,
      camScale: 1,
      camTiltX: 3,
      camTiltY: -3,
      spanW: stop0Box.boxW + 30,
      spanH: stop0Box.boxH + 24,
    });

    let g1x = 0;
    let g1y = 0;
    let stop1BoxW = 0;
    let stop1BoxH = 0;
    if (g1End > g0End) {
      const g1Count = g1End - g0End;
      const stop1Entries: Array<{
        i: number;
        text: string;
        f: number;
        w: number;
        h: number;
        dyWorld: number;
        red: boolean;
      }> = [];

      let w1Raw = 0;
      let h1Raw = 0;
      if (g1Count === 2) {
        const tA = cleanUpperWord(words[g0End].text);
        const tB = cleanUpperWord(words[g0End + 1].text);
        const fA = fitFontPx(tA, 50, 120, false);
        const fB = fitFontPx(tB, 50, 150, false);
        const wA = estimateWordWidth(tA, fA, false);
        const wB = estimateWordWidth(tB, fB, false);
        const gapX = 16;
        w1Raw = wA + gapX + wB;
        h1Raw = estimateWordHeight(Math.max(fA, fB));
        stop1Entries.push({
          i: g0End,
          text: tA,
          f: fA,
          w: wA,
          h: estimateWordHeight(fA),
          dyWorld: -w1Raw / 2 + wA / 2,
          red: false,
        });
        stop1Entries.push({
          i: g0End + 1,
          text: tB,
          f: fB,
          w: wB,
          h: estimateWordHeight(fB),
          dyWorld: w1Raw / 2 - wB / 2,
          red: false,
        });
      } else {
        const text = cleanUpperWord(words[g0End].text);
        const f = fitFontPx(text, 54, 210, false);
        w1Raw = estimateWordWidth(text, f, false);
        h1Raw = estimateWordHeight(f);
        stop1Entries.push({
          i: g0End,
          text,
          f,
          w: w1Raw,
          h: h1Raw,
          dyWorld: 0,
          red: isConnector(text),
        });
      }

      stop1BoxW = w1Raw;
      stop1BoxH = h1Raw;
      g1x = Math.round(stop1BoxH / 2 + stop0Box.boxW / 2 + 24);
      g1y = Math.max(
        Math.round((stop0Box.boxH + stop1BoxH) / 2 + 28),
        Math.round(stop1BoxW / 2 - stop0Box.boxH / 2 + 16)
      );

      for (const e of stop1Entries) {
        nodes.push({
          index: e.i,
          text: e.text,
          startMs: words[e.i].startMs,
          endMs: words[e.i].endMs,
          wx: g1x,
          wy: g1y + e.dyWorld,
          wRot: 90,
          fontPx: e.f,
          condensed: false,
          italic: false,
          skewDeg: 0,
          accent: e.red ? "red" : "white",
          motion: "type",
          stopIndex: 1,
          estWidthPx: e.w,
          estHeightPx: e.h,
        });
      }

      const nextAt = g1End < count ? words[g1End].startMs : undefined;
      stops.push({
        stopIndex: 1,
        atMs: words[g0End].startMs,
        whipMs: computeCinematicWhipDuration(nextAt, words[g0End].startMs, 410),
        cx: 0,
        cy: 0,
        camRot: -90,
        camScale: 1,
        camTiltX: -4,
        camTiltY: 5,
        spanW: 280,
        spanH: 180,
      });
    }

    if (count > g1End) {
      const stop1LeftRel = -g1x - stop1BoxH / 2;
      const stop1RightRel = -g1x + stop1BoxH / 2;
      const stop1TopRel = -g1y - stop1BoxW / 2;
      const stop0BottomRel = stop0Box.boxH / 2;
      const stop0RightRel = stop0Box.boxW / 2;
      const stop0TopRel = -stop0Box.boxH / 2;

      const g2Count = count - g1End;
      const hasVertFlank = g2Count >= 4;
      const uprightStart = hasVertFlank ? g1End + 1 : g1End;

      if (hasVertFlank) {
        const tFlank = cleanUpperWord(words[g1End].text);
        const availFlankH = Math.max(66, stop0TopRel - stop1TopRel - 46);
        const fFlank = fitFontPx(tFlank, 48, availFlankH, true);
        const wFlank = estimateWordWidth(tFlank, fFlank, true);
        const hFlank = estimateWordHeight(fFlank);
        const flankScrX = Math.max(stop1RightRel + hFlank / 2 + 16, -hFlank / 2 - 4);
        const flankScrY = stop1TopRel + wFlank / 2;
        nodes.push({
          index: g1End,
          text: tFlank,
          startMs: words[g1End].startMs,
          endMs: words[g1End].endMs,
          wx: -flankScrX,
          wy: -flankScrY,
          wRot: 90,
          fontPx: fFlank,
          condensed: true,
          italic: false,
          skewDeg: 0,
          accent: "white",
          motion: "bounce",
          stopIndex: 2,
          estWidthPx: wFlank,
          estHeightPx: hFlank,
        });
      }

      const upCount = count - uprightStart;
      const rightColLeftScrX = stop0RightRel + 20;
      const blockBottomScrY = Math.max(stop0BottomRel, -g1y + stop1BoxW / 2);
      const blockTopScrY = g1End > g0End ? stop1TopRel : stop0TopRel - 80;

      if (upCount === 3 && isConnector(cleanUpperWord(words[uprightStart].text))) {
        const tRed = cleanUpperWord(words[uprightStart].text);
        const tTop = cleanUpperWord(words[uprightStart + 1].text);
        const tBot = cleanUpperWord(words[uprightStart + 2].text);
        const fRed = fitFontPx(tRed, 36, Math.max(60, stop0Box.boxW * 0.84), false);
        const wRed = estimateWordWidth(tRed, fRed, false);
        const hRed = estimateWordHeight(fRed);
        const redScrX = stop0RightRel - wRed / 2 - 2;
        const redScrY = stop0TopRel - 10 - hRed / 2;

        const totalRightH = Math.max(108, blockBottomScrY - blockTopScrY);
        const fTop = fitFontPx(tTop, Math.min(72, totalRightH * 0.44), 215, false);
        const fBot = fitFontPx(tBot, Math.min(80, totalRightH * 0.48), 285, true);
        const wTop = estimateWordWidth(tTop, fTop, false);
        const hTop = estimateWordHeight(fTop);
        const wBot = estimateWordWidth(tBot, fBot, true);
        const hBot = estimateWordHeight(fBot);
        const topScrY = blockTopScrY + hTop / 2;
        const botScrY = blockBottomScrY - hBot / 2;

        nodes.push({
          index: uprightStart,
          text: tRed,
          startMs: words[uprightStart].startMs,
          endMs: words[uprightStart].endMs,
          wx: -redScrX,
          wy: -redScrY,
          wRot: 180,
          fontPx: fRed,
          condensed: false,
          italic: true,
          skewDeg: -5,
          accent: "red",
          motion: "bounce",
          stopIndex: 2,
          estWidthPx: wRed,
          estHeightPx: hRed,
        });
        nodes.push({
          index: uprightStart + 1,
          text: tTop,
          startMs: words[uprightStart + 1].startMs,
          endMs: words[uprightStart + 1].endMs,
          wx: -(rightColLeftScrX + wTop / 2),
          wy: -topScrY,
          wRot: 180,
          fontPx: fTop,
          condensed: false,
          italic: false,
          skewDeg: 0,
          accent: "white",
          motion: "bounce",
          stopIndex: 2,
          estWidthPx: wTop,
          estHeightPx: hTop,
        });
        nodes.push({
          index: uprightStart + 2,
          text: tBot,
          startMs: words[uprightStart + 2].startMs,
          endMs: words[uprightStart + 2].endMs,
          wx: -(rightColLeftScrX + wBot / 2),
          wy: -botScrY,
          wRot: 180,
          fontPx: fBot,
          condensed: true,
          italic: false,
          skewDeg: -3,
          accent: "white",
          motion: "bounce",
          stopIndex: 2,
          estWidthPx: wBot,
          estHeightPx: hBot,
        });

        stops.push({
          stopIndex: 2,
          atMs: words[g1End].startMs,
          whipMs: 420,
          cx: -(stop1LeftRel + rightColLeftScrX + Math.max(wTop, wBot)) / 2,
          cy: -(blockTopScrY + blockBottomScrY) / 2,
          camRot: -180,
          camScale: 1,
          camTiltX: 4,
          camTiltY: -4,
          spanW: 360,
          spanH: 220,
        });
      } else {
        const spanH = Math.max(104, blockBottomScrY - blockTopScrY);
        const step = spanH / Math.max(1, upCount);
        for (let i = uprightStart; i < count; i++) {
          const localIdx = i - uprightStart;
          const text = cleanUpperWord(words[i].text);
          const isLast = i === count - 1;
          const small = isConnector(text) && upCount > 1;
          const fontPx = fitFontPx(
            text,
            isLast ? 76 : small ? 40 : 58,
            260,
            isLast || !small
          );
          const w = estimateWordWidth(text, fontPx, isLast || !small);
          const h = estimateWordHeight(fontPx);
          const scrY = blockTopScrY + (localIdx + 0.5) * step;
          const scrX = rightColLeftScrX + w / 2;
          nodes.push({
            index: i,
            text,
            startMs: words[i].startMs,
            endMs: words[i].endMs,
            wx: -scrX,
            wy: -scrY,
            wRot: 180,
            fontPx,
            condensed: isLast,
            italic: isLast || small,
            skewDeg: isLast ? -4 : 0,
            accent: small ? "red" : "white",
            motion: isLast ? "bounce" : "type",
            stopIndex: 2,
            estWidthPx: w,
            estHeightPx: h,
          });
        }
        stops.push({
          stopIndex: 2,
          atMs: words[g1End].startMs,
          whipMs: 420,
          cx: 0,
          cy: 0,
          camRot: -180,
          camScale: 1,
          camTiltX: 4,
          camTiltY: -4,
          spanW: 360,
          spanH: 220,
        });
      }
    }
    finalizeStopFraming(nodes, stops);
  } else if (pattern === "cube_l_corner") {
    const g0End = count <= 2 ? 1 : count >= 7 ? 3 : Math.ceil(count * 0.45);
    const g1End =
      count <= 3 ? count : count >= 7 ? Math.min(count - 2, g0End + 2) : count;

    const stop0Box = buildCompactStop0Brick(words, g0End, nodes, 140, "zoom");
    const wNext0 = g0End < count ? words[g0End].startMs : undefined;
    stops.push({
      stopIndex: 0,
      atMs: words[0].startMs,
      whipMs: computeCinematicWhipDuration(wNext0, words[0].startMs, 380),
      cx: 0,
      cy: 0,
      camRot: 0,
      camScale: 1,
      camTiltX: 4,
      camTiltY: 4,
      spanW: stop0Box.boxW + 30,
      spanH: stop0Box.boxH + 24,
    });

    let g1x = 0;
    let g1y = 92;
    let stop1BoxW = 0;
    let stop1BoxH = 0;
    if (g1End > g0End) {
      const g1Count = g1End - g0End;
      const stop1Entries: Array<{
        i: number;
        text: string;
        f: number;
        w: number;
        h: number;
        dxWorld: number;
        red: boolean;
        isPunch: boolean;
      }> = [];

      let stackHeight = 0;
      let maxRowW = 0;
      for (let i = g0End; i < g1End; i++) {
        const text = cleanUpperWord(words[i].text);
        const isPunch = g1End === count && i === count - 1;
        const small = isConnector(text) && g1Count > 1 && !isPunch;
        const f = fitFontPx(text, isPunch ? 66 : small ? 40 : 50, 200, !isPunch);
        const w = estimateWordWidth(text, f, !isPunch);
        const h = estimateWordHeight(f);
        maxRowW = Math.max(maxRowW, w);
        stackHeight += h + (i > g0End ? 10 : 0);
        stop1Entries.push({
          i,
          text,
          f,
          w,
          h,
          dxWorld: 0,
          red: small,
          isPunch,
        });
      }

      let cursorUp = stackHeight / 2;
      for (const e of stop1Entries) {
        e.dxWorld = cursorUp - e.h / 2;
        cursorUp -= e.h + 10;
      }

      stop1BoxW = maxRowW;
      stop1BoxH = stackHeight;
      g1x = Math.round(stop0Box.boxW / 2 - stop1BoxH / 2);
      g1y = Math.max(
        Math.round((stop0Box.boxH + stop1BoxH) / 2 + 28),
        Math.round((stop1BoxW + stop0Box.boxH) / 2 + 18)
      );

      for (const e of stop1Entries) {
        nodes.push({
          index: e.i,
          text: e.text,
          startMs: words[e.i].startMs,
          endMs: words[e.i].endMs,
          wx: g1x + e.dxWorld,
          wy: g1y,
          wRot: 90,
          fontPx: e.f,
          condensed: !e.isPunch,
          italic: e.red,
          skewDeg: e.isPunch ? -3 : 0,
          accent: e.red ? "red" : "white",
          motion: e.isPunch ? "bounce" : "type",
          stopIndex: 1,
          estWidthPx: e.w,
          estHeightPx: e.h,
        });
      }

      const nextAt = g1End < count ? words[g1End].startMs : undefined;
      stops.push({
        stopIndex: 1,
        atMs: words[g0End].startMs,
        whipMs: computeCinematicWhipDuration(nextAt, words[g0End].startMs, 410),
        cx: 0,
        cy: 0,
        camRot: -90,
        camScale: 1,
        camTiltX: -4,
        camTiltY: -4,
        spanW: 280,
        spanH: 180,
      });
    }

    if (count > g1End) {
      const leftEdgeRel = Math.min(-stop0Box.boxW / 2, -g1x - stop1BoxH / 2);
      const topLeftColBottomRel = -g1y + stop1BoxW / 2;
      const topEdgeRel = -g1y - stop1BoxW / 2;
      const pocketBottomRel = Math.max(
        stop0Box.boxH / 2,
        topLeftColBottomRel + stop0Box.boxH + 14
      );
      const rightStartRel = Math.max(stop0Box.boxW / 2, -g1x + stop1BoxH / 2) + 22;

      const g2Count = count - g1End;
      if (g2Count >= 3) {
        const upperWords = words.slice(g1End, count - 1);
        const closerWord = words[count - 1];
        const rightSpanH = Math.max(80, pocketBottomRel - topEdgeRel);
        let rightBoxW = 0;

        if (upperWords.length === 3) {
          const tA = cleanUpperWord(upperWords[0].text);
          const tB = cleanUpperWord(upperWords[1].text);
          const tC = cleanUpperWord(upperWords[2].text);
          const fB = fitFontPx(tB, 30, 95, false);
          const fC = fitFontPx(tC, 30, 95, false);
          const wB = estimateWordWidth(tB, fB, false);
          const wC = estimateWordWidth(tC, fC, false);
          const fA = fitFontPx(tA, 50, 170, true);
          const wA = estimateWordWidth(tA, fA, true);
          const hA = estimateWordHeight(fA);
          const colGap = 16;
          rightBoxW = Math.max(wA + colGap + Math.max(wB, wC), 175);
          const aScrX = rightStartRel + wA / 2;
          const bcScrX = rightStartRel + wA + colGap + Math.max(wB, wC) / 2;
          const upperMidY = (topEdgeRel + pocketBottomRel) / 2;
          const hB = estimateWordHeight(fB);
          const hC = estimateWordHeight(fC);

          nodes.push({
            index: g1End,
            text: tA,
            startMs: upperWords[0].startMs,
            endMs: upperWords[0].endMs,
            wx: -aScrX,
            wy: -(upperMidY + 3),
            wRot: 180,
            fontPx: fA,
            condensed: true,
            italic: false,
            skewDeg: 0,
            accent: "white",
            motion: "bounce",
            stopIndex: 2,
            estWidthPx: wA,
            estHeightPx: hA,
          });
          nodes.push({
            index: g1End + 1,
            text: tB,
            startMs: upperWords[1].startMs,
            endMs: upperWords[1].endMs,
            wx: -bcScrX,
            wy: -(upperMidY - hB / 2 - 4),
            wRot: 180,
            fontPx: fB,
            condensed: false,
            italic: false,
            skewDeg: 0,
            accent: "red",
            motion: "type",
            stopIndex: 2,
            estWidthPx: wB,
            estHeightPx: hB,
          });
          nodes.push({
            index: g1End + 2,
            text: tC,
            startMs: upperWords[2].startMs,
            endMs: upperWords[2].endMs,
            wx: -bcScrX,
            wy: -(upperMidY + hC / 2 + 4),
            wRot: 180,
            fontPx: fC,
            condensed: false,
            italic: false,
            skewDeg: 0,
            accent: "white",
            motion: "type",
            stopIndex: 2,
            estWidthPx: wC,
            estHeightPx: hC,
          });
        } else {
          const stepY = rightSpanH / upperWords.length;
          upperWords.forEach((wu, idx) => {
            const tU = cleanUpperWord(wu.text);
            const small = isConnector(tU);
            const fU = fitFontPx(tU, small ? 36 : 50, 180, !small);
            const wU = estimateWordWidth(tU, fU, !small);
            const hU = estimateWordHeight(fU);
            rightBoxW = Math.max(rightBoxW, wU);
            nodes.push({
              index: g1End + idx,
              text: tU,
              startMs: wu.startMs,
              endMs: wu.endMs,
              wx: -(rightStartRel + wU / 2),
              wy: -(topEdgeRel + (idx + 0.5) * stepY),
              wRot: 180,
              fontPx: fU,
              condensed: !small,
              italic: small,
              skewDeg: 0,
              accent: small ? "red" : "white",
              motion: "type",
              stopIndex: 2,
              estWidthPx: wU,
              estHeightPx: hU,
            });
          });
        }

        const fullRectW = Math.max(220, rightStartRel + rightBoxW - leftEdgeRel);
        const tCloser = cleanUpperWord(closerWord.text);
        const fCloser = fitFontPx(tCloser, 82, fullRectW, false);
        const wCloser = estimateWordWidth(tCloser, fCloser, false);
        const hCloser = estimateWordHeight(fCloser);
        const closerScrX = leftEdgeRel + fullRectW / 2;
        const closerScrY = pocketBottomRel + 16 + hCloser / 2;

        nodes.push({
          index: count - 1,
          text: tCloser,
          startMs: closerWord.startMs,
          endMs: closerWord.endMs,
          wx: -closerScrX,
          wy: -closerScrY,
          wRot: 180,
          fontPx: fCloser,
          condensed: false,
          italic: false,
          skewDeg: -3,
          accent: "white",
          motion: "bounce",
          stopIndex: 2,
          estWidthPx: wCloser,
          estHeightPx: hCloser,
        });

        stops.push({
          stopIndex: 2,
          atMs: words[g1End].startMs,
          whipMs: 420,
          cx: 0,
          cy: 0,
          camRot: -180,
          camScale: 1,
          camTiltX: 4,
          camTiltY: -4,
          spanW: 360,
          spanH: 240,
        });
      } else {
        const step = 58;
        for (let i = g1End; i < count; i++) {
          const localIdx = i - g1End;
          const t = cleanUpperWord(words[i].text);
          const isLast = i === count - 1;
          const f = fitFontPx(t, isLast ? 72 : 52, 220, !isLast);
          const w = estimateWordWidth(t, f, !isLast);
          const h = estimateWordHeight(f);
          const midY = (topEdgeRel + pocketBottomRel) / 2;
          const scrY = midY + (localIdx - (g2Count - 1) / 2) * step;
          nodes.push({
            index: i,
            text: t,
            startMs: words[i].startMs,
            endMs: words[i].endMs,
            wx: -(rightStartRel + w / 2),
            wy: -scrY,
            wRot: 180,
            fontPx: f,
            condensed: !isLast,
            italic: false,
            skewDeg: isLast ? -3 : 0,
            accent: "white",
            motion: isLast ? "bounce" : "type",
            stopIndex: 2,
            estWidthPx: w,
            estHeightPx: h,
          });
        }
        stops.push({
          stopIndex: 2,
          atMs: words[g1End].startMs,
          whipMs: 420,
          cx: 0,
          cy: 0,
          camRot: -180,
          camScale: 1,
          camTiltX: 4,
          camTiltY: -4,
          spanW: 360,
          spanH: 220,
        });
      }
    }
    finalizeStopFraming(nodes, stops);
  } else if (pattern === "escalator_runway") {
    const wall = buildJustifiedWallBlock(words, 0, count, nodes, {
      originWx: 0,
      originWy: 0,
      wRot: 0,
      targetWidthPx: 270,
      baseFontPx: 54,
      stopIndex: 0,
      motion: "escalator",
      condensedRows: true,
      highlightConnectors: true,
      rowGapPx: 14,
    });

    const nodesByRow = new Map<number, WhoopyWordNode[]>();
    for (const n of nodes) {
      const r = n.wallRow ?? 0;
      const arr = nodesByRow.get(r) ?? [];
      arr.push(n);
      nodesByRow.set(r, arr);
    }
    wall.rowCenters.forEach((rc, rIdx) => {
      const rowNodes = nodesByRow.get(rc.row) ?? [];
      const rowFirstMs = rowNodes[0]?.startMs ?? rc.lastWordStartMs;
      rowNodes.forEach((n) => {
        n.stopIndex = rIdx;
      });
      const nextRowFirstMs =
        rIdx + 1 < wall.rowCenters.length
          ? (nodesByRow.get(wall.rowCenters[rIdx + 1].row)?.[0]?.startMs ??
            wall.rowCenters[rIdx + 1].lastWordStartMs)
          : undefined;
      stops.push({
        stopIndex: rIdx,
        atMs: rowFirstMs,
        whipMs: computeCinematicWhipDuration(nextRowFirstMs, rowFirstMs, 380),
        cx: rc.wx,
        cy: rc.wy,
        camRot: -4,
        camScale: 1,
        camTiltX: 13,
        camTiltY: -6,
        spanW: wall.width + 60,
        spanH: 180,
      });
    });
    finalizeStopFraming(nodes, stops);
  } else if (pattern === "split_corridor") {
    splitWordIndex = 0;
    throughWordIndex = count >= 2 ? 1 : -1;

    const t0 = cleanUpperWord(words[0].text);
    const f0 = fitFontPx(t0, 94, 520, false);
    const w0 = estimateWordWidth(t0, f0, false);
    const h0 = estimateWordHeight(f0);
    nodes.push({
      index: 0,
      text: t0,
      startMs: words[0].startMs,
      endMs: words[0].endMs,
      wx: 0,
      wy: 0,
      wRot: 0,
      fontPx: f0,
      condensed: false,
      italic: false,
      skewDeg: 0,
      accent: "red",
      motion: "split_gate",
      stopIndex: 0,
      estWidthPx: w0,
      estHeightPx: h0,
    });
    const w1At = count >= 2 ? words[1].startMs : undefined;
    stops.push({
      stopIndex: 0,
      atMs: words[0].startMs,
      whipMs: computeCinematicWhipDuration(w1At, words[0].startMs, 360),
      cx: 0,
      cy: 0,
      camRot: 0,
      camScale: 1,
      camTiltX: 0,
      camTiltY: 0,
      spanW: w0 + 60,
      spanH: h0 * 1.9,
    });

    if (count >= 2) {
      const t1 = cleanUpperWord(words[1].text);
      const f1 = fitFontPx(t1, 82, 520, true);
      const w1 = estimateWordWidth(t1, f1, true);
      const h1 = estimateWordHeight(f1);
      nodes.push({
        index: 1,
        text: t1,
        startMs: words[1].startMs,
        endMs: words[1].endMs,
        wx: 0,
        wy: 0,
        wRot: 0,
        fontPx: f1,
        condensed: true,
        italic: true,
        skewDeg: -4,
        accent: "white",
        motion: "zoom",
        stopIndex: 1,
        estWidthPx: w1,
        estHeightPx: h1,
      });
      const w2At = count >= 3 ? words[2].startMs : undefined;
      stops.push({
        stopIndex: 1,
        atMs: words[1].startMs,
        whipMs: computeCinematicWhipDuration(w2At, words[1].startMs, 380),
        cx: 0,
        cy: 0,
        camRot: -3,
        camScale: 1,
        camTiltX: 8,
        camTiltY: -6,
        spanW: Math.max(w0, w1) + 60,
        spanH: h0 * 2.2,
      });
    }

    if (count >= 3) {
      const wall = buildJustifiedWallBlock(words, 2, count, nodes, {
        originWx: 14,
        originWy: 168,
        wRot: -3,
        targetWidthPx: 270,
        baseFontPx: 54,
        stopIndex: 2,
        motion: "escalator",
        condensedRows: true,
        highlightConnectors: true,
        rowGapPx: 14,
      });
      const baseStopIdx = 2;
      const nodesByRow = new Map<number, WhoopyWordNode[]>();
      for (const n of nodes) {
        if (n.index >= 2) {
          const r = n.wallRow ?? 0;
          const arr = nodesByRow.get(r) ?? [];
          arr.push(n);
          nodesByRow.set(r, arr);
        }
      }
      wall.rowCenters.forEach((rc, rIdx) => {
        const rowNodes = nodesByRow.get(rc.row) ?? [];
        const firstMs = rowNodes[0]?.startMs ?? rc.lastWordStartMs;
        rowNodes.forEach((n) => {
          n.stopIndex = baseStopIdx + rIdx;
        });
        const nextMs =
          rIdx + 1 < wall.rowCenters.length
            ? (nodesByRow.get(wall.rowCenters[rIdx + 1].row)?.[0]?.startMs ??
              wall.rowCenters[rIdx + 1].lastWordStartMs)
            : undefined;
        stops.push({
          stopIndex: baseStopIdx + rIdx,
          atMs: firstMs,
          whipMs: computeCinematicWhipDuration(nextMs, firstMs, 380),
          cx: rc.wx,
          cy: rc.wy,
          camRot: 3,
          camScale: 1,
          camTiltX: 11,
          camTiltY: -5,
          spanW: wall.width + 80,
          spanH: wall.height + 70,
        });
      });
      // For split_corridor, frame stop 0 & 1 safely and stops 2..end tightly on words[2..]
      finalizeStopFraming(nodes, stops.slice(0, 2));
      for (let si = 2; si < stops.length; si++) {
        const escNodes = nodes.filter((n) => n.index >= 2 && n.stopIndex <= si);
        const mFlat = measureStopViewportSpan(
          escNodes,
          si,
          stops[si].cx,
          stops[si].cy,
          stops[si].camRot,
          0,
          0
        );
        stops[si].cx += (mFlat.minX + mFlat.maxX) / 2;
        stops[si].cy += (mFlat.minY + mFlat.maxY) / 2;
        const m2 = measureStopViewportSpan(
          escNodes,
          si,
          stops[si].cx,
          stops[si].cy,
          stops[si].camRot,
          stops[si].camTiltX,
          stops[si].camTiltY
        );
        stops[si].spanW = Math.max(m2.spanW, Math.max(Math.abs(m2.minX), Math.abs(m2.maxX)) * 2 + 46);
        stops[si].spanH = Math.max(m2.spanH, Math.max(Math.abs(m2.minY), Math.abs(m2.maxY)) * 2 + 38);
      }
    }
  } else if (pattern === "orthographic_cube") {
    const split = Math.max(1, Math.ceil(count * 0.48));
    const face0 = buildJustifiedWallBlock(words, 0, split, nodes, {
      originWx: 0,
      originWy: 0,
      wRot: 0,
      targetWidthPx: 245,
      baseFontPx: 50,
      stopIndex: 0,
      motion: "bounce",
      condensedRows: true,
      highlightConnectors: true,
      rowGapPx: 14,
    });
    const splitAt = split < count ? words[split].startMs : undefined;
    stops.push({
      stopIndex: 0,
      atMs: words[0].startMs,
      whipMs: computeCinematicWhipDuration(splitAt, words[0].startMs, 420),
      cx: 0,
      cy: 0,
      camRot: 4,
      camScale: 1,
      camTiltX: -5,
      camTiltY: 7,
      spanW: face0.width + 44,
      spanH: face0.height + 36,
    });

    if (count > split) {
      const dummyNodes: WhoopyWordNode[] = [];
      const face1Probe = buildJustifiedWallBlock(words, split, count, dummyNodes, {
        originWx: 0,
        originWy: 0,
        wRot: 90,
        targetWidthPx: 260,
        baseFontPx: 52,
        stopIndex: 1,
        motion: "type",
        condensedRows: true,
        highlightConnectors: true,
        rowGapPx: 14,
      });
      // Generous 52px vertical seam gutter between `-90deg` left cube face & `0deg` right cube face!
      const c2y = Math.round((face0.height + face1Probe.height) / 2 + 52);
      buildJustifiedWallBlock(words, split, count, nodes, {
        originWx: 0,
        originWy: c2y,
        wRot: 90,
        targetWidthPx: 260,
        baseFontPx: 52,
        stopIndex: 1,
        motion: "type",
        condensedRows: true,
        highlightConnectors: true,
        rowGapPx: 14,
      });
      stops.push({
        stopIndex: 1,
        atMs: words[split].startMs,
        whipMs: 430,
        cx: 0,
        cy: 0,
        camRot: -90,
        camScale: 1,
        camTiltX: 5,
        camTiltY: -7,
        spanW: 360,
        spanH: 260,
      });
    }
    finalizeStopFraming(nodes, stops);
  } else {
    // angled_slam_wall: compact flush-justified diagonal poster wall
    const wall = buildJustifiedWallBlock(words, 0, count, nodes, {
      originWx: 0,
      originWy: 0,
      wRot: 0,
      targetWidthPx: 360,
      baseFontPx: 44,
      stopIndex: 0,
      motion: "bounce",
      condensedRows: true,
      highlightConnectors: false,
      rowGapPx: 14,
    });

    const nodesByRow = new Map<number, WhoopyWordNode[]>();
    for (const n of nodes) {
      const r = n.wallRow ?? 0;
      const arr = nodesByRow.get(r) ?? [];
      arr.push(n);
      nodesByRow.set(r, arr);
    }

    const totalRows = Math.max(1, wall.rowCenters.length);
    wall.rowCenters.forEach((rc, rIdx) => {
      const rowNodes = nodesByRow.get(rc.row) ?? [];
      const rowStartMs = rowNodes[0]?.startMs ?? rc.lastWordStartMs;
      rowNodes.forEach((n) => {
        n.stopIndex = rIdx;
      });
      const nextMs =
        rIdx + 1 < totalRows
          ? (nodesByRow.get(wall.rowCenters[rIdx + 1].row)?.[0]?.startMs ??
            wall.rowCenters[rIdx + 1].lastWordStartMs)
          : undefined;
      const settleRatio = totalRows === 1 ? 1 : rIdx / (totalRows - 1);
      stops.push({
        stopIndex: rIdx,
        atMs: rowStartMs,
        whipMs: computeCinematicWhipDuration(nextMs, rowStartMs, 380),
        cx: 0,
        cy: 0,
        camRot: lerp(-8, -5, settleRatio),
        camScale: 1,
        camTiltX: lerp(13, 9, settleRatio),
        camTiltY: lerp(8, 5, settleRatio),
        spanW: wall.width + 60,
        spanH: wall.height + 50,
      });
    });
    finalizeStopFraming(nodes, stops);
  }

  return {
    pattern,
    chunkIndex: chunk.chunkIndex,
    chunkStartMs,
    chunkEndMs,
    words: nodes,
    cameraStops: stops,
    splitWordIndex,
    throughWordIndex,
  };
}

interface RawPose {
  cx: number;
  cy: number;
  camRot: number;
  camScale: number;
  camTiltX: number;
  camTiltY: number;
  spanW: number;
  spanH: number;
  activeStopIndex: number;
}

function sampleRawPose(stops: WhoopyCameraStop[], tMs: number): RawPose {
  if (stops.length === 0) {
    return {
      cx: 0,
      cy: 0,
      camRot: 0,
      camScale: 1,
      camTiltX: 0,
      camTiltY: 0,
      spanW: 280,
      spanH: 180,
      activeStopIndex: 0,
    };
  }

  let cur: WhoopyCameraStop = stops[0];
  let prev: WhoopyCameraStop = stops[0];
  for (let i = 1; i < stops.length; i++) {
    if (tMs >= stops[i].atMs) {
      prev = cur;
      cur = stops[i];
    } else {
      break;
    }
  }

  if (cur.stopIndex === prev.stopIndex) {
    // 360ms easeOutExpo arrival settle on Stop 0
    const enterElapsed = tMs - cur.atMs;
    if (enterElapsed >= 0 && enterElapsed < 360) {
      const e = easeOutExpo(enterElapsed / 360);
      return {
        cx: cur.cx,
        cy: cur.cy,
        camRot: lerp(cur.camRot - 4.5, cur.camRot, e),
        camScale: lerp(cur.camScale * 1.09, cur.camScale, e),
        camTiltX: lerp(cur.camTiltX + 4, cur.camTiltX, e),
        camTiltY: cur.camTiltY,
        spanW: cur.spanW,
        spanH: cur.spanH,
        activeStopIndex: cur.stopIndex,
      };
    }
    return {
      cx: cur.cx,
      cy: cur.cy,
      camRot: cur.camRot,
      camScale: cur.camScale,
      camTiltX: cur.camTiltX,
      camTiltY: cur.camTiltY,
      spanW: cur.spanW,
      spanH: cur.spanH,
      activeStopIndex: cur.stopIndex,
    };
  }

  if (tMs >= cur.atMs + cur.whipMs) {
    return {
      cx: cur.cx,
      cy: cur.cy,
      camRot: cur.camRot,
      camScale: cur.camScale,
      camTiltX: cur.camTiltX,
      camTiltY: cur.camTiltY,
      spanW: cur.spanW,
      spanH: cur.spanH,
      activeStopIndex: cur.stopIndex,
    };
  }

  const rawU = clamp((tMs - cur.atMs) / Math.max(80, cur.whipMs), 0, 1);
  const w = easeWhipCinematic(rawU);
  const whipZoomDip = Math.sin(rawU * Math.PI) * -0.055;
  return {
    cx: lerp(prev.cx, cur.cx, w),
    cy: lerp(prev.cy, cur.cy, w),
    camRot: lerp(prev.camRot, cur.camRot, w),
    camScale: Math.max(0.82, lerp(prev.camScale, cur.camScale, w) + whipZoomDip),
    camTiltX: lerp(prev.camTiltX, cur.camTiltX, w),
    camTiltY: lerp(prev.camTiltY, cur.camTiltY, w),
    spanW: lerp(prev.spanW, cur.spanW, w),
    spanH: lerp(prev.spanH, cur.spanH, w),
    activeStopIndex: cur.stopIndex,
  };
}

/**
 * Evaluates C2-in / easeOutExpo-out camera pose + safe bounding span + continuous organic flow.
 */
export function evaluateWhoopyCamera(
  plan: WhoopyWorldPlan,
  positionMs: number,
  reducedMotion = false
): WhoopyCameraPose {
  if (reducedMotion || plan.cameraStops.length === 0) {
    const first = plan.cameraStops[0];
    return {
      cx: first?.cx ?? 0,
      cy: first?.cy ?? 0,
      camRot: first?.camRot ?? 0,
      camScale: first?.camScale ?? 1,
      camTiltX: 0,
      camTiltY: 0,
      spanW: first?.spanW ?? 280,
      spanH: first?.spanH ?? 180,
      stageOpacity: 1,
      whipStretch: 0,
      whipDx: 0,
      whipDy: 0,
      whipDrot: 0,
      activeStopIndex: first?.stopIndex ?? 0,
    };
  }

  const now = sampleRawPose(plan.cameraStops, positionMs);
  const prev = sampleRawPose(plan.cameraStops, positionMs - 16);

  const dx = now.cx - prev.cx;
  const dy = now.cy - prev.cy;
  const dXY = Math.hypot(dx, dy);
  const dRot = Math.abs(now.camRot - prev.camRot);
  const dScale = Math.abs(now.camScale - prev.camScale) * 240;
  const speed = dXY * 0.45 + dRot * 2.2 + dScale;
  const whipStretch = speed <= 5 ? 0 : clamp((speed - 5) / 100, 0, 0.085);

  const lineElapsed = Math.max(0, positionMs - plan.chunkStartMs);
  const lineRemaining = Math.max(0, plan.chunkEndMs - positionMs);
  const lineSpan = Math.max(800, plan.chunkEndMs - plan.chunkStartMs);
  const lineU = clamp(lineElapsed / lineSpan, 0, 1);
  // Subtle organic push-in without tilting alignment off-grid
  const breatheScale = Math.sin(lineElapsed / 680) * 0.015 + lineU * 0.025;
  const breatheRot = Math.sin(lineElapsed / 840) * 0.65;

  const enterOpacity = lerp(0.24, 1, easeOutExpo(clamp(lineElapsed / 140, 0, 1)));
  const exitOpacity =
    lineSpan > 480 && lineRemaining < 120
      ? quinticSmoothstep(clamp(lineRemaining / 120, 0, 1))
      : 1;
  const stageOpacity = Math.min(enterOpacity, exitOpacity);

  return {
    cx: now.cx,
    cy: now.cy,
    camRot: now.camRot + breatheRot,
    camScale: Math.max(0.8, now.camScale + breatheScale),
    camTiltX: now.camTiltX,
    camTiltY: now.camTiltY,
    spanW: now.spanW,
    spanH: now.spanH,
    stageOpacity,
    whipStretch,
    whipDx: dx,
    whipDy: dy,
    whipDrot: now.camRot - prev.camRot,
    activeStopIndex: now.activeStopIndex,
  };
}

export function evaluateSplitDoor(
  plan: WhoopyWorldPlan,
  positionMs: number,
  reducedMotion = false
): WhoopySplitDoorState {
  if (
    plan.splitWordIndex < 0 ||
    plan.throughWordIndex < 0 ||
    plan.throughWordIndex >= plan.words.length
  ) {
    return { openProgress: 0, halfShiftPct: 0, halvesOpacity: 1 };
  }
  const throughWord = plan.words[plan.throughWordIndex];
  const elapsed = positionMs - throughWord.startMs;
  if (elapsed <= 0) {
    return { openProgress: 0, halfShiftPct: 0, halvesOpacity: 1 };
  }
  if (reducedMotion) {
    return { openProgress: 1, halfShiftPct: 82, halvesOpacity: 0 };
  }
  const openDuration = clamp((throughWord.endMs - throughWord.startMs) * 0.85, 220, 360);
  const raw = clamp(elapsed / openDuration, 0, 1);
  const eased = easeOutExpo(raw);
  const halfShiftPct = eased * 82;
  const halvesOpacity = raw < 0.25 ? 1 : clamp(1 - (raw - 0.25) / 0.7, 0, 1);
  return {
    openProgress: eased,
    halfShiftPct,
    halvesOpacity,
  };
}

/**
 * Evaluates 440ms+ `kinetic-typography` easeOutExpo masked reveals & baseline transitions.
 */
export function evaluateWhoopyWordVisual(
  node: WhoopyWordNode,
  positionMs: number,
  plan: WhoopyWorldPlan,
  activeStopIndex: number,
  splitState: WhoopySplitDoorState,
  reducedMotion = false
): WhoopyWordVisualState {
  const elapsed = positionMs - node.startMs;
  if (elapsed < 0) {
    return {
      visible: false,
      scale: 0,
      txPx: 0,
      tyPx: 0,
      revealClipFraction: 1,
      opacity: 0,
      typeProgress: 0,
      elapsedMs: -1,
    };
  }

  const stopDiff = Math.max(0, activeStopIndex - node.stopIndex);
  let orbitOpacity = 1;
  if (node.index === plan.splitWordIndex) {
    orbitOpacity = splitState.halvesOpacity;
    if (orbitOpacity <= 0.01) {
      return {
        visible: false,
        scale: 1,
        txPx: 0,
        tyPx: 0,
        revealClipFraction: 0,
        opacity: 0,
        typeProgress: 1,
        elapsedMs: elapsed,
      };
    }
  } else if (node.index === plan.throughWordIndex && stopDiff >= 1) {
    orbitOpacity = stopDiff === 1 ? 0.44 : 0.2;
  } else if (plan.pattern === "escalator_runway" || plan.pattern === "angled_slam_wall") {
    orbitOpacity = stopDiff >= 4 ? 0.7 : 1;
  } else if (node.motion === "escalator") {
    orbitOpacity = stopDiff === 0 ? 1 : stopDiff === 1 ? 0.6 : 0.28;
  } else if (stopDiff === 1) {
    orbitOpacity = 0.88;
  } else if (stopDiff >= 2) {
    orbitOpacity = 0.72;
  }

  if (reducedMotion) {
    return {
      visible: true,
      scale: 1,
      txPx: 0,
      tyPx: 0,
      revealClipFraction: 0,
      opacity: orbitOpacity,
      typeProgress: 1,
      elapsedMs: elapsed,
    };
  }

  const wordSpan = Math.max(160, node.endMs - node.startMs);

  if (node.motion === "type") {
    const typeDur = clamp(wordSpan * 0.92, 220, 480);
    const typeProgress = clamp(elapsed / typeDur, 0, 1);
    const push = 0.94 + 0.06 * evalWhoopySpring(elapsed, 420, false);
    return {
      visible: true,
      scale: push,
      txPx: 0,
      tyPx: 0,
      revealClipFraction: 0,
      opacity: orbitOpacity,
      typeProgress,
      elapsedMs: elapsed,
    };
  }

  if (node.index === plan.throughWordIndex) {
    const s = evalWhoopySpring(elapsed, 460, false);
    const scale = lerp(0.24, 1.0, s);
    const opacity = quinticSmoothstep(clamp(elapsed / 140, 0, 1)) * orbitOpacity;
    return {
      visible: true,
      scale,
      txPx: 0,
      tyPx: 0,
      revealClipFraction: 0,
      opacity,
      typeProgress: 1,
      elapsedMs: elapsed,
    };
  }

  if (node.motion === "zoom" || node.motion === "split_gate") {
    const s = evalWhoopySpring(elapsed, 440, false);
    const scale = lerp(1.32, 1.0, s);
    const opacity = quinticSmoothstep(clamp(elapsed / 140, 0, 1)) * orbitOpacity;
    return {
      visible: true,
      scale,
      txPx: 0,
      tyPx: 0,
      revealClipFraction: 0,
      opacity,
      typeProgress: 1,
      elapsedMs: elapsed,
    };
  }

  if (node.motion === "escalator") {
    const s = easeOutExpo(clamp(elapsed / 420, 0, 1));
    return {
      visible: true,
      scale: lerp(0.88, 1.0, s),
      txPx: 0,
      tyPx: lerp(node.fontPx * 0.65, 0, s),
      revealClipFraction: Math.max(0, 1 - easeOutExpo(clamp(elapsed / 380, 0, 1))),
      opacity: quinticSmoothstep(clamp(elapsed / 140, 0, 1)) * orbitOpacity,
      typeProgress: 1,
      elapsedMs: elapsed,
    };
  }

  // Masked baseline rise + subtle elastic settle (per kinetic-typography recipe!)
  const rise = easeOutExpo(clamp(elapsed / 420, 0, 1));
  const springS = evalWhoopySpring(elapsed, 440, false);
  return {
    visible: true,
    scale: lerp(0.82, 1.0, springS),
    txPx: 0,
    tyPx: lerp(node.fontPx * 0.72, 0, rise),
    revealClipFraction: Math.max(0, 1 - rise),
    opacity: quinticSmoothstep(clamp(elapsed / 120, 0, 1)) * orbitOpacity,
    typeProgress: 1,
    elapsedMs: elapsed,
  };
}
