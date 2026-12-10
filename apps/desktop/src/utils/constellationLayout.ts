import { TimedWord } from "./wordSync";

export type ConstellationStageMode = "hero" | "card" | "overlay";

export interface ConstellationStarNode {
  index: number;
  text: string;
  startMs: number;
  endMs: number;
  active: boolean;
  passed: boolean;
  progress: number;
  /** Normalized horizontal coordinate [0.16 .. 0.84]. */
  nx: number;
  /** Normalized vertical coordinate [0.22 .. 0.78]. */
  ny: number;
  /** Places label outside connecting beam angles ("top" = -1, "bottom" = +1). */
  labelDir: -1 | 1;
}

export interface ConstellationPlan {
  chunkIndex: number;
  nodes: ConstellationStarNode[];
  edges: Array<{ from: number; to: number }>;
}

export interface ConstellationNodeVisual {
  visible: boolean;
  /** Word pop & settle scale driven smoothly per frame without React re-renders. */
  wordScale: number;
  wordOpacity: number;
  wordOffsetY: number;
  /** Concave 4-point star scale & glow. */
  starRadius: number;
  starAlpha: number;
  /** Thin glowing circular halo ring around active/recently-lit star. */
  ringRadius: number;
  ringAlpha: number;
}

export interface ConstellationEdgeShot {
  visible: boolean;
  /** Beam shoot progress [0..1] from previous star center to next star center. */
  drawFrac: number;
  alpha: number;
}

function hashSeed(text: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/**
 * Splits a long lyric line (>10 words) into large persistent constellation chapters (up to 10 stars)
 * matching the sprawling multi-directional star clusters in the reference video.
 */
function sliceConstellationChapter(
  words: TimedWord[],
  activeWordIndex: number,
  maxStars: number
): { chunkIndex: number; slice: TimedWord[] } {
  if (words.length <= maxStars) {
    return { chunkIndex: 0, slice: words };
  }
  const idx = Math.max(0, Math.min(words.length - 1, activeWordIndex));
  const chunkIndex = Math.floor(idx / maxStars);
  const start = chunkIndex * maxStars;
  return { chunkIndex, slice: words.slice(start, start + maxStars) };
}

/**
 * Generates an organic multi-directional constellation polygon matching the reference video:
 * stars spread organically across 2D space with guaranteed clearance from earlier stars & segments.
 */
export function computeConstellationPlan(
  words: TimedWord[],
  activeWordIndex: number,
  lineIndex: number,
  mode: ConstellationStageMode
): ConstellationPlan {
  if (words.length === 0) {
    return { chunkIndex: 0, nodes: [], edges: [] };
  }

  let chunkIndex = 0;
  let slice: TimedWord[];
  if (mode === "card") {
    const end = Math.min(words.length, Math.max(3, activeWordIndex + 1));
    const start = Math.max(0, end - 3);
    slice = words.slice(start, end);
    chunkIndex = start;
  } else {
    const chapter = sliceConstellationChapter(words, activeWordIndex, 10);
    chunkIndex = chapter.chunkIndex;
    slice = chapter.slice;
  }

  const seed = hashSeed(
    slice.map((w) => w.text).join(" "),
    lineIndex * 149 + chunkIndex * 43
  );

  const minX = mode === "card" ? 0.24 : 0.16;
  const maxX = mode === "card" ? 0.72 : 0.84;
  const minY = mode === "card" ? 0.40 : 0.22;
  const maxY = mode === "card" ? 0.72 : 0.78;

  const placed: Array<{ nx: number; ny: number; w: TimedWord }> = [];
  const startX = minX + ((seed & 255) / 255) * (mode === "card" ? 0.16 : 0.24);
  const startY = minY + (((seed >> 8) & 255) / 255) * (maxY - minY) * 0.85;
  placed.push({ nx: startX, ny: startY, w: slice[0] });

  // Bias initial heading steeply upward or downward so constellations span sky height like 12-52-43.mp4
  const startDown = ((seed >> 16) & 1) === 0;
  let prevAngle = (startDown ? 1 : -1) * (Math.PI * 0.34 + (((seed >> 17) & 15) / 15) * 0.36);

  for (let i = 1; i < slice.length; i++) {
    const prev = placed[i - 1];
    let bestX = prev.nx + 0.16;
    let bestY = prev.ny;
    let bestScore = -1e9;
    let bestAngle = prevAngle;

    const stepCandidates = [
      mode === "card" ? 0.18 : 0.215 + (((seed >> (i * 2)) & 3) * 0.02),
      mode === "card" ? 0.15 : 0.175,
      mode === "card" ? 0.22 : 0.255,
    ];

    // Aspect-balanced Y step so polygons form deep vertical & diagonal geometry even inside wide overlays
    const aspectYScale = mode === "card" ? 1.15 : 1.32;

    for (const stepDist of stepCandidates) {
      for (let c = 0; c < 24; c++) {
        const rel = ((c % 2 === 0 ? 1 : -1) * Math.ceil(c / 2) * Math.PI) / 12;
        const candAng = prevAngle + rel + (((seed >> ((i + c) % 24)) & 3) - 1.5) * 0.05;
        const cx = prev.nx + Math.cos(candAng) * stepDist;
        const cy = prev.ny + Math.sin(candAng) * stepDist * aspectYScale;

        if (cx < minX || cx > maxX || cy < minY || cy > maxY) {
          continue;
        }

        let minNodeDist = 1e9;
        for (let j = 0; j < placed.length; j++) {
          minNodeDist = Math.min(minNodeDist, Math.hypot(cx - placed[j].nx, cy - placed[j].ny));
        }
        if (minNodeDist < 0.125) {
          continue;
        }

        let minSegDist = 1e9;
        for (let j = 1; j < placed.length - 1; j++) {
          minSegDist = Math.min(
            minSegDist,
            pointToSegmentDist(
              cx,
              cy,
              placed[j - 1].nx,
              placed[j - 1].ny,
              placed[j].nx,
              placed[j].ny
            )
          );
        }

        // Reward rich diagonal/vertical polygon bends & avoid shallow horizontal flatlines
        const verticalSpan = Math.abs(cy - prev.ny);
        const turnDelta = Math.abs(Math.sin(candAng - prevAngle));
        const flatPenalty = verticalSpan < 0.09 ? -0.35 : 0;
        const centerBias = -Math.hypot(cx - 0.5, cy - 0.5) * 0.06;
        const score =
          Math.min(minNodeDist, 0.29) * 3.1 +
          Math.min(minSegDist, 0.22) * 1.6 +
          verticalSpan * 1.25 +
          turnDelta * 0.22 +
          flatPenalty +
          centerBias;

        if (score > bestScore) {
          bestScore = score;
          bestX = cx;
          bestY = cy;
          bestAngle = candAng;
        }
      }
      if (bestScore > -1e8) {
        break;
      }
    }

    // Coarse grid fallback if every radial sample was crowded
    if (bestScore <= -1e8) {
      for (let gx = 0; gx < 9; gx++) {
        for (let gy = 0; gy < 7; gy++) {
          const cx = minX + (gx / 8) * (maxX - minX);
          const cy = minY + (gy / 6) * (maxY - minY);
          let minNodeDist = 1e9;
          for (let j = 0; j < placed.length; j++) {
            minNodeDist = Math.min(minNodeDist, Math.hypot(cx - placed[j].nx, cy - placed[j].ny));
          }
          if (minNodeDist > bestScore) {
            bestScore = minNodeDist;
            bestX = cx;
            bestY = cy;
            bestAngle = Math.atan2(cy - prev.ny, cx - prev.nx);
          }
        }
      }
    }

    bestX = Math.max(minX, Math.min(maxX, bestX));
    bestY = Math.max(minY, Math.min(maxY, bestY));
    prevAngle = bestAngle;
    placed.push({ nx: bestX, ny: bestY, w: slice[i] });
  }

  // Choose outward label placement per vertex opposite connected beam directions
  const nodes: ConstellationStarNode[] = placed.map((pt, i) => {
    let neighborDy = 0;
    if (i > 0) neighborDy += placed[i - 1].ny - pt.ny;
    if (i < placed.length - 1) neighborDy += placed[i + 1].ny - pt.ny;
    const labelDir: -1 | 1 =
      pt.ny < minY + 0.08 ? 1 : pt.ny > maxY - 0.08 ? -1 : neighborDy >= 0 ? -1 : 1;

    return {
      index: pt.w.index,
      text: pt.w.text,
      startMs: pt.w.startMs,
      endMs: pt.w.endMs,
      active: pt.w.active,
      passed: pt.w.passed,
      progress: pt.w.progress,
      nx: pt.nx,
      ny: pt.ny,
      labelDir,
    };
  });

  const edges: Array<{ from: number; to: number }> = [];
  for (let i = 1; i < nodes.length; i++) {
    edges.push({ from: i - 1, to: i });
  }

  return { chunkIndex, nodes, edges };
}

/**
 * Critically tuned underdamped bounce curve matching the crisp pop & settle in 12-52-43.mp4:
 * rises swiftly from 0.42 -> ~1.16 peak at ~85ms -> 0.96 -> 1.0 settle by 280ms.
 */
export function evalConstellationBounce(
  elapsedMs: number,
  reducedMotion = false
): number {
  if (reducedMotion) return 1;
  if (elapsedMs <= 0) return 0.42;
  if (elapsedMs >= 290) return 1;
  const t = elapsedMs / 290;
  const decay = Math.exp(-3.45 * t);
  const wave = Math.cos(t * Math.PI * 2.5);
  return Math.max(0.42, 1 - 0.58 * decay * wave);
}

/**
 * Evaluates exact visual state (`wordScale`, `wordOpacity`, `starRadius`, `ringRadius`, `ringAlpha`)
 * for every star node at arbitrary playback timestamp `posMs` cleanly inside VSync RAF.
 */
export function computeConstellationNodeVisual(
  node: ConstellationStarNode,
  posMs: number,
  isCurrentActive: boolean,
  mode: ConstellationStageMode,
  reducedMotion: boolean
): ConstellationNodeVisual {
  const starScaleBase = mode === "card" ? 0.58 : 1;

  if (mode === "card") {
    const lit = isCurrentActive || node.active || node.passed || posMs >= node.startMs;
    if (!lit) {
      return {
        visible: false,
        wordScale: 0.4,
        wordOpacity: 0,
        wordOffsetY: 0,
        starRadius: 0,
        starAlpha: 0,
        ringRadius: 0,
        ringAlpha: 0,
      };
    }
    return isCurrentActive || node.active
      ? {
          visible: true,
          wordScale: 1,
          wordOpacity: 1,
          wordOffsetY: 0,
          starRadius: 14.5 * starScaleBase,
          starAlpha: 1,
          ringRadius: 18 * starScaleBase,
          ringAlpha: 0.92,
        }
      : {
          visible: true,
          wordScale: 0.52,
          wordOpacity: 0.44,
          wordOffsetY: 0,
          starRadius: 7.2 * starScaleBase,
          starAlpha: 0.48,
          ringRadius: 0,
          ringAlpha: 0,
        };
  }

  // Upcoming stars are hidden cleanly until ~30ms before beam arrival (exact 12-52-43.mp4 feel)
  const revealStart = node.startMs - (reducedMotion ? 0 : 30);
  if (posMs < revealStart && !isCurrentActive && !node.passed) {
    return {
      visible: false,
      wordScale: 0.42,
      wordOpacity: 0,
      wordOffsetY: 0,
      starRadius: 0,
      starAlpha: 0,
      ringRadius: 0,
      ringAlpha: 0,
    };
  }

  const elapsed = Math.max(0, posMs - node.startMs);
  const bounce = evalConstellationBounce(elapsed, reducedMotion);

  if (isCurrentActive) {
    const enterAlpha = reducedMotion ? 1 : Math.min(1, (posMs - revealStart) / 85);
    return {
      visible: true,
      wordScale: bounce,
      wordOpacity: enterAlpha,
      wordOffsetY: reducedMotion ? 0 : (1 - Math.min(1, elapsed / 180)) * 5,
      starRadius: 14.2 * Math.max(0.5, bounce),
      starAlpha: enterAlpha,
      ringRadius: 18.0 * (0.72 + 0.28 * bounce),
      ringAlpha: 0.92 * enterAlpha,
    };
  }

  // Smoothly shrink & dim previously sung stars cleanly into persistent background starlight
  const sinceEnd = Math.max(0, posMs - node.endMs);
  const settleT = reducedMotion ? 1 : Math.min(1, sinceEnd / 260);
  const easedSettle = 1 - Math.pow(1 - settleT, 2.2);

  return {
    visible: true,
    wordScale: 1 - easedSettle * 0.50, // settles cleanly to 0.50 like reference past stars
    wordOpacity: 1 - easedSettle * 0.58, // settles cleanly to 0.42
    wordOffsetY: 0,
    starRadius: 14.2 - easedSettle * 6.8, // settles cleanly to ~7.4px
    starAlpha: 0.96 - easedSettle * 0.46,
    ringRadius: 18.0 + easedSettle * 3.5,
    ringAlpha: Math.max(0, 0.88 * (1 - easedSettle)),
  };
}

/**
 * Evaluates fast straight connecting beam shooting from previous star center into new star center.
 */
export function computeConstellationEdgeShot(
  toNode: ConstellationStarNode,
  posMs: number,
  mode: ConstellationStageMode,
  reducedMotion: boolean
): ConstellationEdgeShot {
  if (mode === "card") {
    const shown = toNode.active || toNode.passed || posMs >= toNode.startMs;
    return { visible: shown, drawFrac: shown ? 1 : 0, alpha: shown ? 0.58 : 0 };
  }

  const beamStart = toNode.startMs - (reducedMotion ? 0 : 75);
  if (posMs <= beamStart) {
    return { visible: false, drawFrac: 0, alpha: 0 };
  }
  const drawDur = reducedMotion ? 1 : 95;
  const raw = Math.max(0, Math.min(1, (posMs - beamStart) / drawDur));
  const drawFrac = 1 - Math.pow(1 - raw, 2.4);

  const sinceEnd = Math.max(0, posMs - toNode.endMs);
  const dimT = reducedMotion ? 1 : Math.min(1, sinceEnd / 320);
  const alpha = 0.88 - dimT * 0.48; // bright 0.88 on strike -> settles to 0.40 hairline thread

  return { visible: true, drawFrac, alpha };
}

/**
 * Smooth telescope camera centering subtly toward the newly lit star so growing polygons stay centered.
 */
export function computeConstellationCameraTarget(
  activeNode: ConstellationStarNode | undefined,
  reducedMotion: boolean,
  mode: ConstellationStageMode
): { x: number; y: number } {
  if (reducedMotion || mode === "card" || !activeNode) {
    return { x: 0, y: 0 };
  }
  const strengthX = mode === "hero" ? 56 : 72;
  const strengthY = mode === "hero" ? 32 : 42;
  return {
    x: -(activeNode.nx - 0.5) * strengthX,
    y: -(activeNode.ny - 0.5) * strengthY,
  };
}

/** Deterministic faint micro-starfield dust specks. */
export function buildAmbientDustStars(count = 20): Array<{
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
    const h = hashSeed(`dust-${i}`, i * 7919);
    out.push({
      nx: ((h & 1023) / 1023) * 0.94 + 0.03,
      ny: (((h >> 10) & 1023) / 1023) * 0.9 + 0.05,
      radius: 0.55 + (((h >> 20) & 15) / 15) * 1.0,
      phase: (((h >> 24) & 255) / 255) * Math.PI * 2,
      depth: 0.3 + (((h >> 16) & 15) / 15) * 0.45,
    });
  }
  return out;
}
