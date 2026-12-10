import { LyricsDocument } from "../types/aurora";
import { TimedWord } from "./wordSync";

export type ConstellationStageMode = "hero" | "card" | "overlay";

export interface ConstellationStarNode {
  /** Global sequential index inside the current continuous chapter. */
  seqIndex: number;
  lineIndex: number;
  wordIndex: number;
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  nextStartMs: number;
  /** World-space horizontal coordinate in CSS pixels (origin = chapter center). */
  wx: number;
  /** World-space vertical coordinate in CSS pixels (origin = vertical middle). */
  wy: number;
  /** Outward label direction opposite edge traffic (-1 = above star, 1 = below star). */
  labelDir: -1 | 1;
}

export interface ConstellationChapter {
  chapterIndex: number;
  startMs: number;
  endMs: number;
  nodes: ConstellationStarNode[];
  edges: Array<{ fromSeq: number; toSeq: number }>;
}

export interface ConstellationWorldStream {
  trackKey: string;
  chapters: ConstellationChapter[];
}

export interface ConstellationVisibleSlice {
  chapterIndex: number;
  activeSeqIndex: number;
  nodes: ConstellationStarNode[];
  edges: Array<{ from: ConstellationStarNode; to: ConstellationStarNode }>;
  sliceKey: string;
}

export interface ConstellationNodeVisual {
  visible: boolean;
  /** Seed pinpoint state right before word strikes while incoming beam arrives. */
  isSeedOnly: boolean;
  wordScale: number;
  wordOpacity: number;
  wordOffsetY: number;
  starRadius: number;
  starAlpha: number;
  ringRadius: number;
  ringAlpha: number;
}

export interface ConstellationEdgeShot {
  visible: boolean;
  drawFrac: number;
  alpha: number;
}

export interface AmbientDustStar {
  nx: number;
  ny: number;
  radius: number;
  phase: number;
  depth: number;
}

function hashSeed(input: string, extra = 0): number {
  let h = (2166136261 ^ extra) >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = px - x1;
  const wy = py - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

/**
 * Resolves exact per-word timing across every line in a `LyricsDocument` consistently
 * with `wordSync.ts` proportional weighting so stars strike identically across Studio & Overlay.
 */
function resolveLineTimedWords(
  doc: LyricsDocument,
  lineIdx: number
): { lineStart: number; lineEnd: number; nextLineStart: number | null; words: TimedWord[] } {
  const line = doc.lines[lineIdx];
  const lineStart = line.startMs ?? lineIdx * 3200;
  const nextLineStart = doc.lines[lineIdx + 1]?.startMs ?? null;
  const rawNaturalEnd =
    line.endMs && line.endMs > lineStart
      ? line.endMs
      : nextLineStart && nextLineStart > lineStart
        ? Math.min(nextLineStart, lineStart + Math.max(2200, Math.min(7500, line.text.length * 95)))
        : lineStart + Math.max(2200, Math.min(6200, line.text.length * 95));

  const span = Math.max(1, rawNaturalEnd - lineStart);
  const rawWords =
    line.words.length > 0
      ? line.words
      : line.text
          .split(/\s+/)
          .filter(Boolean)
          .map((text) => ({ text, startMs: null, endMs: null }));

  const weights = rawWords.map((w) => Math.max(2, w.text.length + 1));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;

  let cursorMs = lineStart;
  const words: TimedWord[] = rawWords.map((w, index) => {
    const portionMs = (weights[index] / totalWeight) * span;
    const wStart = w.startMs ?? cursorMs;
    const wEnd = w.endMs ?? wStart + portionMs;
    cursorMs = wEnd;
    return {
      index,
      text: w.text,
      startMs: wStart,
      endMs: wEnd,
      elapsedMs: 0,
      active: false,
      passed: false,
      progress: 0,
    };
  });

  return { lineStart, lineEnd: rawNaturalEnd, nextLineStart, words };
}

/**
 * Builds Verci-style continuous rolling multi-line star chapters across the entire song:
 * vertices expand smoothly rightward across open 2D world coordinates without crossing edges,
 * only starting a new constellation chapter across true instrumental silences (> 2.4s).
 */
export function buildConstellationWorldStream(
  doc: LyricsDocument,
  mode: ConstellationStageMode
): ConstellationWorldStream {
  const lines = doc.lines;
  if (lines.length === 0) {
    return { trackKey: doc.trackKey, chapters: [] };
  }

  const isCard = mode === "card";
  const scaleX = isCard ? 0.56 : 1;
  const scaleY = isCard ? 0.52 : 1;
  const minClearance = (isCard ? 46 : 92);
  const yMax = 96 * scaleY;

  const chapters: ConstellationChapter[] = [];
  let rawGroup: Array<{
    lineIndex: number;
    wordIndex: number;
    text: string;
    startMs: number;
    endMs: number;
  }> = [];

  const flushChapter = (chapterIndex: number) => {
    if (rawGroup.length === 0) return;

    const placed: Array<{ wx: number; wy: number; text: string }> = [];
    let wx = 0;
    let wy = ((hashSeed(rawGroup[0].text, chapterIndex * 71) & 255) / 255 - 0.5) * 90 * scaleY;
    placed.push({ wx, wy, text: rawGroup[0].text });

    // Natural polygonal heading + streak counter so constellations form true dippers/polygons, never /\/\/\ zig-zags
    let heading = wy > 0 ? -Math.PI * 0.22 : Math.PI * 0.22;
    let prevDx = 80 * scaleX;
    let prevDy = 40 * scaleY;
    let maxPlacedX = wx;

    for (let i = 1; i < rawGroup.length; i++) {
      const prev = placed[i - 1];
      const wordText = rawGroup[i].text;
      const seed = hashSeed(wordText, chapterIndex * 193 + i * 37);

      const wordPad = (prev.text.length + wordText.length) * 3.6 * scaleX;
      const baseClearance = minClearance + wordPad * 0.45;

      let bestX = prev.wx + Math.max(96 * scaleX, baseClearance);
      let bestY = Math.max(-yMax, Math.min(yMax, prev.wy + (((seed & 3) - 1.5) * 44) * scaleY));
      let bestScore = -1e9;
      let bestAng = heading;

      const stepProfiles = [
        (78 + ((seed >> 2) & 3) * 20) * scaleX + wordPad * 0.35,
        (114 + ((seed >> 4) & 3) * 14) * scaleX + wordPad * 0.45,
        (146 * scaleX) + wordPad * 0.5,
      ];

      for (const dist of stepProfiles) {
        // Wide sky search [-115 deg .. +115 deg] around current polygonal heading (allows dips, scoops & flat spans)
        for (let c = 0; c < 25; c++) {
          const frac = (c / 24) * 2 - 1;
          const relAng = frac * Math.PI * 0.64;
          const jitter = (((seed >> (c % 20)) & 3) - 1.5) * 0.05;
          const ang = heading + relAng + jitter;
          const cx = prev.wx + Math.cos(ang) * dist;
          const cy = prev.wy + Math.sin(ang) * dist;

          if (Math.abs(cy) > yMax) continue;
          // Prevent looping backward deep over past constellation lines
          if (cx < maxPlacedX - 75 * scaleX) continue;

          // Enforce wide separation (both raw >= minClearance and padded clearance for long words)
          let minNodeD = 1e9;
          const checkStart = Math.max(0, placed.length - 10);
          for (let j = checkStart; j < placed.length; j++) {
            const rawD = Math.hypot(cx - placed[j].wx, cy - placed[j].wy);
            if (rawD < minClearance) {
              minNodeD = -1;
              break;
            }
            const pairPad = (placed[j].text.length + wordText.length) * 2.1 * scaleX;
            minNodeD = Math.min(minNodeD, rawD - pairPad);
          }
          if (minNodeD < minClearance * 0.65) continue;

          // Zero crossed/spiderweb edges
          let minSegD = 1e9;
          let crosses = false;
          for (let j = Math.max(1, placed.length - 10); j < placed.length - 1; j++) {
            minSegD = Math.min(
              minSegD,
              pointToSegmentDist(
                cx,
                cy,
                placed[j - 1].wx,
                placed[j - 1].wy,
                placed[j].wx,
                placed[j].wy
              )
            );
            if (
              segmentsIntersect(
                prev.wx,
                prev.wy,
                cx,
                cy,
                placed[j - 1].wx,
                placed[j - 1].wy,
                placed[j].wx,
                placed[j].wy
              )
            ) {
              crosses = true;
              break;
            }
          }
          if (crosses) continue;

          // Penalize rigid alternating zig-zags; reward organic sweeping arcs, L-turns & varied segments
          const dx = cx - prev.wx;
          const dy = cy - prev.wy;
          const turnDot =
            (dx * prevDx + dy * prevDy) /
            (Math.max(1, Math.hypot(dx, dy) * Math.hypot(prevDx, prevDy)));
          const smoothBendBonus = turnDot > -0.15 && turnDot < 0.85 ? 26 : 0;
          const zigZagPenalty =
            dy * prevDy < -1200 * scaleY * scaleY && dx > 30 ? -36 : 0;
          const rightwardDrift = Math.cos(ang) * 28;
          const centerEase = -Math.abs(cy) * 0.14;
          // Deterministic per-step twist so every 3rd vertex explores a slightly fresh quadrant
          const angleNudge =
            Math.cos(ang - (((seed & 255) / 255 - 0.5) * Math.PI * 0.85)) * 18;

          const score =
            Math.min(minNodeD, 130) * 1.15 +
            Math.min(minSegD, 85) * 0.8 +
            smoothBendBonus +
            zigZagPenalty +
            rightwardDrift +
            centerEase +
            angleNudge;

          if (score > bestScore) {
            bestScore = score;
            bestX = cx;
            bestY = cy;
            bestAng = ang;
          }
        }
        if (bestScore > -1e8) break;
      }

      prevDx = bestX - prev.wx;
      prevDy = bestY - prev.wy;
      maxPlacedX = Math.max(maxPlacedX, bestX);
      // Softly steer heading back toward horizontal forward flow near corridor walls
      const edgePull = bestY > yMax * 0.55 ? -0.45 : bestY < -yMax * 0.55 ? 0.45 : 0;
      heading = bestAng * 0.45 + edgePull * 0.55;
      placed.push({ wx: bestX, wy: bestY, text: wordText });
    }

    const nodes: ConstellationStarNode[] = rawGroup.map((item, i) => {
      const pt = placed[i];
      const nextItem = rawGroup[i + 1];
      let neighborDy = 0;
      if (i > 0) neighborDy += placed[i - 1].wy - pt.wy;
      if (i < placed.length - 1) neighborDy += placed[i + 1].wy - pt.wy;

      const labelDir: -1 | 1 =
        pt.wy < -yMax + 26 * scaleY
          ? 1
          : pt.wy > yMax - 26 * scaleY
            ? -1
            : neighborDy >= 0
              ? -1
              : 1;

      return {
        seqIndex: i,
        lineIndex: item.lineIndex,
        wordIndex: item.wordIndex,
        id: `c${chapterIndex}-s${i}`,
        text: item.text,
        startMs: item.startMs,
        endMs: item.endMs,
        nextStartMs: nextItem ? nextItem.startMs : item.endMs + 420,
        wx: pt.wx,
        wy: pt.wy,
        labelDir,
      };
    });

    const edges: Array<{ fromSeq: number; toSeq: number }> = [];
    for (let i = 1; i < nodes.length; i++) {
      edges.push({ fromSeq: i - 1, toSeq: i });
    }

    chapters.push({
      chapterIndex,
      startMs: nodes[0].startMs,
      endMs: nodes[nodes.length - 1].endMs,
      nodes,
      edges,
    });
    rawGroup = [];
  };

  for (let li = 0; li < lines.length; li++) {
    const resolved = resolveLineTimedWords(doc, li);
    for (const w of resolved.words) {
      rawGroup.push({
        lineIndex: li,
        wordIndex: w.index,
        text: w.text,
        startMs: w.startMs,
        endMs: w.endMs,
      });
    }

    // Start a fresh constellation chapter only across true instrumental pauses (> 3.2s)
    const gapToNext =
      resolved.nextLineStart !== null ? resolved.nextLineStart - resolved.lineEnd : 0;
    if (resolved.nextLineStart === null || gapToNext > 3200) {
      flushChapter(chapters.length);
    }
  }
  flushChapter(chapters.length);

  return { trackKey: doc.trackKey, chapters };
}

/**
 * Selects the currently active chapter and its rolling visible window of stars
 * (up to `13` connected trail stars in hero/overlay, or compact `3` in card thumbnails).
 */
export function selectConstellationVisibleSlice(
  stream: ConstellationWorldStream,
  posMs: number,
  mode: ConstellationStageMode
): ConstellationVisibleSlice | null {
  if (stream.chapters.length === 0) return null;

  const first = stream.chapters[0];
  if (first.startMs > 900 && posMs < first.startMs - 140) {
    return null;
  }

  let chapter = stream.chapters[0];
  for (let i = 0; i < stream.chapters.length; i++) {
    const ch = stream.chapters[i];
    if (posMs >= ch.startMs - 140) {
      chapter = ch;
    } else {
      break;
    }
  }

  // Hide only during true long instrumental silences (> 3.2s) between chapters
  const chIdx = chapter.chapterIndex;
  const nextCh = stream.chapters[chIdx + 1];
  if (nextCh && posMs > chapter.endMs + 950 && posMs < nextCh.startMs - 140) {
    return null;
  }

  const nodes = chapter.nodes;
  if (nodes.length === 0) return null;

  // Locate active sequential star (or upcoming beam-target star up to 110ms ahead)
  let activeSeq = 0;
  for (let i = 0; i < nodes.length; i++) {
    if (posMs >= nodes[i].startMs - 110) {
      activeSeq = i;
    } else {
      break;
    }
  }

  const maxTrail = mode === "card" ? 3 : 13;
  // Pre-mount 1 upcoming node ahead if present so beam target is ready seamlessly
  const endIdx = Math.min(nodes.length, activeSeq + (mode === "card" ? 1 : 2));
  const startIdx = Math.max(0, endIdx - maxTrail);
  const visibleNodes = nodes.slice(startIdx, endIdx);

  const visibleEdges: Array<{ from: ConstellationStarNode; to: ConstellationStarNode }> = [];
  for (let i = 1; i < visibleNodes.length; i++) {
    visibleEdges.push({ from: visibleNodes[i - 1], to: visibleNodes[i] });
  }

  return {
    chapterIndex: chapter.chapterIndex,
    activeSeqIndex: activeSeq,
    nodes: visibleNodes,
    edges: visibleEdges,
    sliceKey: `${stream.trackKey}::ch${chapter.chapterIndex}::${startIdx}-${endIdx}`,
  };
}

/**
 * Unmistakably crisp Verci-style underdamped spring bounce on word strike:
 * launches swiftly from 0.38 -> 1.224 overshoot (~115ms) -> 0.96 rebound -> 1.00 settle (340ms).
 */
export function evalConstellationBounce(
  elapsedMs: number,
  reducedMotion = false
): number {
  if (reducedMotion) return 1;
  if (elapsedMs <= 0) return 0.36;
  if (elapsedMs >= 380) return 1;
  const t = elapsedMs / 380;
  const decay = Math.exp(-1.75 * t);
  const wave = Math.cos(t * Math.PI * 2.5);
  return Math.max(0.36, 1 - 0.64 * decay * wave);
}

/**
 * Evaluates full VSync visual state (`wordScale`, `wordOpacity`, `wordOffsetY`, `starRadius`,
 * `ringRadius`, `ringAlpha`) for any star in the rolling visible constellation.
 */
export function computeConstellationNodeVisual(
  node: ConstellationStarNode,
  posMs: number,
  activeSeqIndex: number,
  mode: ConstellationStageMode,
  reducedMotion: boolean
): ConstellationNodeVisual {
  const isCard = mode === "card";
  const starScaleBase = isCard ? 0.52 : 1;

  // Gentle fade-out on oldest trailing stars beyond 9 vertices back
  const trailAge = Math.max(0, activeSeqIndex - node.seqIndex);
  const trailFade = isCard
    ? 1
    : trailAge <= 9
      ? 1
      : Math.max(0, 1 - (trailAge - 9) * 0.28);

  if (isCard) {
    const lit = posMs >= node.startMs || node.seqIndex <= activeSeqIndex;
    if (!lit) {
      return {
        visible: false,
        isSeedOnly: false,
        wordScale: 0.4,
        wordOpacity: 0,
        wordOffsetY: 0,
        starRadius: 0,
        starAlpha: 0,
        ringRadius: 0,
        ringAlpha: 0,
      };
    }
    const isActive = node.seqIndex === activeSeqIndex;
    return isActive
      ? {
          visible: true,
          isSeedOnly: false,
          wordScale: 1,
          wordOpacity: 1,
          wordOffsetY: 0,
          starRadius: 12 * starScaleBase,
          starAlpha: 1,
          ringRadius: 15.5 * starScaleBase,
          ringAlpha: 0.94,
        }
      : {
          visible: true,
          isSeedOnly: false,
          wordScale: 0.56,
          wordOpacity: 0.48,
          wordOffsetY: 0,
          starRadius: 6.5 * starScaleBase,
          starAlpha: 0.52,
          ringRadius: 0,
          ringAlpha: 0,
        };
  }

  // Stage 1: Seed pinpoint appears right before incoming beam connects (-90ms..-12ms)
  const seedStart = node.startMs - (reducedMotion ? 0 : 90);
  if (posMs < seedStart) {
    return {
      visible: false,
      isSeedOnly: false,
      wordScale: 0.38,
      wordOpacity: 0,
      wordOffsetY: 0,
      starRadius: 0,
      starAlpha: 0,
      ringRadius: 0,
      ringAlpha: 0,
    };
  }

  const strikeStart = node.startMs - (reducedMotion ? 0 : 12);
  if (posMs < strikeStart && !reducedMotion) {
    const seedFrac = Math.max(0, Math.min(1, (posMs - seedStart) / 78));
    return {
      visible: true,
      isSeedOnly: true,
      wordScale: 0.38,
      wordOpacity: 0,
      wordOffsetY: 8,
      starRadius: 1.8 + seedFrac * 1.4,
      starAlpha: 0.35 + seedFrac * 0.6,
      ringRadius: 0,
      ringAlpha: 0,
    };
  }

  const elapsed = Math.max(0, posMs - node.startMs);
  const bounce = evalConstellationBounce(elapsed, reducedMotion);

  // Active word (from its strike until the very next word in the stream strikes)
  const isLive = posMs < node.nextStartMs || node.seqIndex === activeSeqIndex;
  if (isLive && posMs <= node.endMs + 480) {
    const alphaIn = reducedMotion ? 1 : Math.min(1, Math.max(0.15, (posMs - strikeStart) / 48));
    const offsetPop = reducedMotion
      ? 0
      : (1 - bounce) * 9; // launches slightly downward->upward on spring pop!
    const ringPop = reducedMotion ? 17 : 17.2 * (0.62 + 0.38 * bounce);

    return {
      visible: true,
      isSeedOnly: false,
      wordScale: bounce,
      wordOpacity: alphaIn,
      wordOffsetY: offsetPop,
      starRadius: 13 * Math.max(0.45, bounce),
      starAlpha: alphaIn,
      ringRadius: ringPop,
      ringAlpha: 0.94 * alphaIn,
    };
  }

  // Handover settled: shrink smoothly when the next star ignites (`nextStartMs`)
  const settleOrigin = Math.min(node.nextStartMs, node.endMs + 480);
  const sinceSettle = Math.max(0, posMs - settleOrigin);
  const settleT = reducedMotion ? 1 : Math.min(1, sinceSettle / 220);
  const easedSettle = 1 - Math.pow(1 - settleT, 2.3);

  return {
    visible: trailFade > 0.01,
    isSeedOnly: false,
    wordScale: 1 - easedSettle * 0.44, // 1.00 -> 0.56 crisp past word
    wordOpacity: (1 - easedSettle * 0.56) * trailFade, // 1.00 -> 0.44 * trailFade
    wordOffsetY: 0,
    starRadius: (13 - easedSettle * 6.2) * (0.7 + 0.3 * trailFade), // 13 -> 6.8
    starAlpha: (0.96 - easedSettle * 0.46) * trailFade,
    ringRadius: 17.2 + easedSettle * 4.5,
    ringAlpha: Math.max(0, 0.9 * (1 - easedSettle * 1.15)) * trailFade,
  };
}

/**
 * Evaluates fast straight beam shooting from previous star into destination seed pinpoint.
 */
export function computeConstellationEdgeShot(
  toNode: ConstellationStarNode,
  posMs: number,
  activeSeqIndex: number,
  mode: ConstellationStageMode,
  reducedMotion: boolean
): ConstellationEdgeShot {
  if (mode === "card") {
    const shown = toNode.seqIndex <= activeSeqIndex || posMs >= toNode.startMs;
    return { visible: shown, drawFrac: shown ? 1 : 0, alpha: shown ? 0.58 : 0 };
  }

  const beamStart = toNode.startMs - (reducedMotion ? 0 : 90);
  if (posMs <= beamStart) {
    return { visible: false, drawFrac: 0, alpha: 0 };
  }
  const drawDur = reducedMotion ? 1 : 90;
  const raw = Math.max(0, Math.min(1, (posMs - beamStart) / drawDur));
  const drawFrac = 1 - Math.pow(1 - raw, 2.4);

  const age = Math.max(0, activeSeqIndex - toNode.seqIndex);
  const trailFade = age <= 9 ? 1 : Math.max(0, 1 - (age - 9) * 0.28);
  const sinceSettle = Math.max(0, posMs - toNode.nextStartMs);
  const dimT = reducedMotion ? 1 : Math.min(1, sinceSettle / 260);
  const alpha = (0.88 - dimT * 0.44) * trailFade;

  return { visible: trailFade > 0.01, drawFrac, alpha };
}

/**
 * Computes world-space camera center so the growing sky constellation glides smoothly left
 * as new vertices unfold rightward (identical to Verci `12-52-43.mp4` continuous camera glide).
 */
export function computeConstellationCameraTarget(
  slice: ConstellationVisibleSlice | null,
  reducedMotion: boolean,
  mode: ConstellationStageMode
): { x: number; y: number } {
  if (!slice || slice.nodes.length === 0) {
    return { x: 0, y: 0 };
  }

  if (mode === "card") {
    // Center card thumbnail cleanly around its 3-star triangle below "Selected" pill
    let sx = 0;
    let sy = 0;
    for (const n of slice.nodes) {
      sx += n.wx;
      sy += n.wy;
    }
    return {
      x: sx / slice.nodes.length,
      y: sy / slice.nodes.length - 10,
    };
  }

  const active =
    slice.nodes.find((n) => n.seqIndex === slice.activeSeqIndex) ??
    slice.nodes[slice.nodes.length - 1];

  const recentStart = Math.max(0, slice.nodes.length - 4);
  let rx = 0;
  let ry = 0;
  let count = 0;
  for (let i = recentStart; i < slice.nodes.length; i++) {
    if (slice.nodes[i].seqIndex <= slice.activeSeqIndex) {
      rx += slice.nodes[i].wx;
      ry += slice.nodes[i].wy;
      count++;
    }
  }
  const avgX = count > 0 ? rx / count : active.wx;
  const avgY = count > 0 ? ry / count : active.wy;

  if (reducedMotion) {
    return { x: active.wx, y: active.wy };
  }

  return {
    x: active.wx * 0.72 + avgX * 0.28 - 32,
    y: active.wy * 0.65 + avgY * 0.35,
  };
}

/** Subtle restrained deep-space specks for depth. */
export function buildAmbientDustStars(count = 16): AmbientDustStar[] {
  const stars: AmbientDustStar[] = [];
  for (let i = 0; i < count; i++) {
    const s = hashSeed(`ambient-star-${i}`, i * 199);
    stars.push({
      nx: ((s & 1023) / 1023) * 0.94 + 0.03,
      ny: (((s >> 10) & 1023) / 1023) * 0.9 + 0.05,
      radius: 0.75 + (((s >> 20) & 3) * 0.25),
      phase: (((s >> 22) & 255) / 255) * Math.PI * 2,
      depth: 0.35 + (((s >> 25) & 7) / 7) * 0.45,
    });
  }
  return stars;
}
