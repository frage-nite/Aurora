import { isConnectorWord } from "./shipWallLayout";
import { TimedWord, chunkPhraseWords } from "./wordSync";

export type ConstellationStageMode = "hero" | "card" | "overlay";

export type ConstellationCurveFamily =
  | "arch"
  | "crescent"
  | "dipper"
  | "galaxy_wing";

export interface ConstellationStarNode {
  index: number;
  text: string;
  startMs: number;
  endMs: number;
  active: boolean;
  passed: boolean;
  progress: number;
  /** Normalized horizontal anchor [0.10 .. 0.90] in left-to-right reading order. */
  nx: number;
  /** Normalized vertical anchor along natural astronomical curve (non-zigzag). */
  ny: number;
  /** Places word label cleanly clear of neighbors without distorting star curve geometry. */
  labelDir: -1 | 1;
  /** Expressive Fraunces italic display word vs clean crisp sans orbital label. */
  isHeroWord: boolean;
}

export interface ConstellationPlan {
  chunkIndex: number;
  family: ConstellationCurveFamily;
  nodes: ConstellationStarNode[];
  edges: Array<{ from: number; to: number }>;
  prevHintText: string | null;
  nextHintText: string | null;
}

export interface ConstellationEdgeMotion {
  litFraction: number;
  cometT: number | null;
}

export interface QuadraticSegment {
  ax: number;
  ay: number;
  cx: number;
  cy: number;
  bx: number;
  by: number;
}

const FAMILIES: ConstellationCurveFamily[] = [
  "arch",
  "dipper",
  "crescent",
  "galaxy_wing",
];

function hashChunkSeed(text: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Evaluates normalized vertical trajectory (`0..1`) along a natural star-chart silhouette
 * with smooth directional continuity (zero harsh alternating sawtooth zig-zag).
 */
function sampleNaturalCurveNy(
  family: ConstellationCurveFamily,
  t: number,
  mode: ConstellationStageMode
): number {
  const amp = mode === "card" ? 0.52 : 1.0;
  let rel = 0; // relative displacement [-0.20 .. +0.20] around celestial horizon 0.50

  switch (family) {
    case "arch": {
      // Single parabolic dome arc sweeping cleanly upward toward center apex
      rel = 0.14 - Math.sin(t * Math.PI) * 0.33;
      break;
    }
    case "crescent": {
      // Gentle open lunar valley bowl sweeping downward then lifting smoothly
      rel = -0.15 + Math.sin(t * Math.PI) * 0.32;
      break;
    }
    case "dipper": {
      // Shallow horizontal constellation bowl that rises smoothly up the tail handle
      if (t < 0.52) {
        rel = 0.13 + Math.sin((t / 0.52) * Math.PI) * 0.05;
      } else {
        const u = (t - 0.52) / 0.48;
        rel = 0.13 - Math.pow(u, 0.85) * 0.33;
      }
      break;
    }
    case "galaxy_wing": {
      // Smooth sweeping diagonal galaxy trajectory (bottom-left -> subtle wave -> upper-right)
      rel = 0.18 - t * 0.37 - Math.sin(t * Math.PI * 1.35) * 0.045;
      break;
    }
  }

  const ny = 0.5 + rel * amp;
  const minNy = mode === "card" ? 0.37 : 0.27;
  const maxNy = mode === "card" ? 0.66 : 0.74;
  return Math.max(minNy, Math.min(maxNy, ny));
}

/**
 * Generates an organic celestial constellation layout where stars trace sweeping orbital arcs,
 * crescent bowls, dippers, or diagonal galaxy wings—never harsh zig-zag triangles.
 */
export function computeConstellationPlan(
  words: TimedWord[],
  activeWordIndex: number,
  lineIndex: number,
  prevLineText: string | null,
  nextLineText: string | null,
  mode: ConstellationStageMode
): ConstellationPlan {
  const family = FAMILIES[Math.abs(lineIndex) % FAMILIES.length];

  if (words.length === 0) {
    return {
      chunkIndex: 0,
      family,
      nodes: [],
      edges: [],
      prevHintText: prevLineText,
      nextHintText: nextLineText,
    };
  }

  const chunk = chunkPhraseWords(
    words,
    activeWordIndex,
    mode === "card" ? 5 : 6,
    mode === "card" ? 30 : 44
  );

  const chosenFamily =
    FAMILIES[Math.abs(lineIndex + chunk.chunkIndex) % FAMILIES.length];
  const count = chunk.words.length;
  const seed = hashChunkSeed(
    chunk.words.map((w) => w.text).join(" "),
    lineIndex * 131 + chunk.chunkIndex * 37
  );

  const weights = chunk.words.map((w) => Math.max(4, Math.min(13, w.text.length + 2)));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  let cursorW = 0;

  const xMin = mode === "card" ? 0.14 : 0.11;
  const xSpan = mode === "card" ? 0.72 : 0.78;

  const nodes: ConstellationStarNode[] = chunk.words.map((w, i) => {
    const centerFrac = (cursorW + weights[i] * 0.5) / totalWeight;
    cursorW += weights[i];
    const t = count <= 1 ? 0.5 : i / (count - 1);
    const nx =
      count === 1
        ? 0.5
        : Math.max(xMin, Math.min(1 - xMin, xMin + centerFrac * xSpan));

    const microJitter =
      ((((seed >> ((i * 5) % 24)) & 7) / 7 - 0.5) * (mode === "card" ? 0.015 : 0.028));
    const ny = sampleNaturalCurveNy(chosenFamily, t, mode) + microJitter;
    const minNy = mode === "card" ? 0.37 : 0.27;
    const maxNy = mode === "card" ? 0.66 : 0.74;
    const clampedNy = Math.max(minNy, Math.min(maxNy, ny));

    const cleanLen = w.text.replace(/[^a-z0-9]/gi, "").length;
    const isHeroWord = count <= 2 || (!isConnectorWord(w.text) && cleanLen >= 4);

    // Default label side lies cleanly outside the orbital curve belly
    let labelDir: -1 | 1;
    if (chosenFamily === "arch") {
      labelDir = clampedNy <= 0.45 ? -1 : 1;
    } else if (chosenFamily === "crescent") {
      labelDir = clampedNy >= 0.52 ? 1 : -1;
    } else {
      labelDir = clampedNy <= 0.48 ? -1 : 1;
    }

    return {
      index: w.index,
      text: w.text,
      startMs: w.startMs,
      endMs: w.endMs,
      active: w.active,
      passed: w.passed,
      progress: w.progress,
      nx,
      ny: clampedNy,
      labelDir,
      isHeroWord,
    };
  });

  // Prevent adjacent labels at close y-heights from crowding horizontally
  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1];
    const cur = nodes[i];
    const closeX = cur.nx - prev.nx < 0.16;
    const closeY = Math.abs(cur.ny - prev.ny) < 0.11;
    if (closeX && closeY && cur.labelDir === prev.labelDir) {
      cur.labelDir = (prev.labelDir === -1 ? 1 : -1) as -1 | 1;
    }
  }

  const edges: Array<{ from: number; to: number }> = [];
  for (let i = 1; i < nodes.length; i++) {
    edges.push({ from: i - 1, to: i });
  }

  return {
    chunkIndex: chunk.chunkIndex,
    family: chosenFamily,
    nodes,
    edges,
    prevHintText:
      chunk.chunkIndex > 0
        ? chunk.prevWords.map((w) => w.text).join(" ")
        : prevLineText,
    nextHintText: nextLineText,
  };
}

/**
 * Computes a gentle curved Quadratic Bezier filament between two adjacent stars,
 * curving harmoniously away from the celestial center rather than straight ruler chords.
 */
export function buildCurvedEdgeSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  stageHeight: number
): QuadraticSegment {
  const midX = (ax + bx) * 0.5;
  const midY = (ay + by) * 0.5;
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy);
  const bowDir = midY <= stageHeight * 0.5 ? -1 : 1;
  const sag = Math.min(26, dist * 0.12) * bowDir;
  // Normal perpendicular to segment directed along global arch convexity
  const nx = -dy / Math.max(1, dist);
  const ny = dx / Math.max(1, dist);
  const align = ny * sag >= 0 ? 1 : -1;
  return {
    ax,
    ay,
    cx: midX + nx * sag * align * 0.35,
    cy: midY + Math.abs(ny) * sag,
    bx,
    by,
  };
}

/** Evaluates sub-arc `[0..t]` and endpoint `(px, py)` along a Quadratic Bezier via De Casteljau split. */
export function splitQuadraticBezier(
  seg: QuadraticSegment,
  t: number
): { c1x: number; c1y: number; px: number; py: number } {
  const u = Math.max(0, Math.min(1, t));
  const c1x = seg.ax + (seg.cx - seg.ax) * u;
  const c1y = seg.ay + (seg.cy - seg.ay) * u;
  const m2x = seg.cx + (seg.bx - seg.cx) * u;
  const m2y = seg.cy + (seg.by - seg.cy) * u;
  const px = c1x + (m2x - c1x) * u;
  const py = c1y + (m2y - c1y) * u;
  return { c1x, c1y, px, py };
}

/**
 * Evaluates comet filament anticipation and lit edge fraction between two sequential star nodes.
 */
export function computeConstellationEdgeMotion(
  fromNode: ConstellationStarNode,
  toNode: ConstellationStarNode,
  posMs: number,
  reducedMotion: boolean
): ConstellationEdgeMotion {
  if (posMs >= toNode.endMs) {
    return { litFraction: 1, cometT: null };
  }
  if (posMs >= toNode.startMs) {
    const activeProg = Math.min(
      1,
      (posMs - toNode.startMs) / Math.max(90, toNode.endMs - toNode.startMs)
    );
    const cometFade = !reducedMotion && activeProg < 0.35 ? 1 : null;
    return { litFraction: 1, cometT: cometFade };
  }

  const leadWindow = Math.max(140, Math.min(480, (toNode.startMs - fromNode.startMs) * 0.68));
  const travelStart = toNode.startMs - leadWindow;
  if (posMs <= travelStart || reducedMotion) {
    return { litFraction: 0, cometT: null };
  }

  const rawT = Math.max(0, Math.min(1, (posMs - travelStart) / leadWindow));
  const eased = 1 - Math.pow(1 - rawT, 2.4);
  return { litFraction: eased, cometT: eased };
}

/**
 * Computes continuous telescope camera pan offset (`px`) centering gently toward the active star.
 */
export function computeConstellationCameraTarget(
  activeNode: ConstellationStarNode | undefined,
  reducedMotion: boolean,
  mode: ConstellationStageMode
): { x: number; y: number } {
  if (reducedMotion || mode === "card" || !activeNode) {
    return { x: 0, y: 0 };
  }
  const strengthX = mode === "hero" ? 32 : 42;
  const strengthY = mode === "hero" ? 14 : 18;
  return {
    x: -(activeNode.nx - 0.5) * strengthX,
    y: -(activeNode.ny - 0.5) * strengthY,
  };
}

/** Generates deterministic ambient stardust coordinates. */
export function buildAmbientDustStars(count = 24): Array<{
  nx: number;
  ny: number;
  radius: number;
  phase: number;
  depth: number;
}> {
  const out: Array<{
    nx: number;
    ny: number;
    radius: number;
    phase: number;
    depth: number;
  }> = [];
  for (let i = 0; i < count; i++) {
    const h = hashChunkSeed(`dust-${i}`, i * 7919);
    out.push({
      nx: ((h & 1023) / 1023) * 0.94 + 0.03,
      ny: (((h >> 10) & 1023) / 1023) * 0.9 + 0.05,
      radius: 0.7 + (((h >> 20) & 15) / 15) * 1.35,
      phase: (((h >> 24) & 255) / 255) * Math.PI * 2,
      depth: 0.35 + (((h >> 16) & 15) / 15) * 0.55,
    });
  }
  return out;
}
