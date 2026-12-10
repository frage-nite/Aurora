import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { resolveFontFamily } from "../data/stylesCatalog";
import {
  AudioFeatures,
  LyricsDocument,
  PaletteTokens,
  UserPreferences,
} from "../types/aurora";
import {
  LiveClockAnchor,
  PlaybackClockPll,
  TimedWord,
  advanceSmoothPlaybackClock,
  computeActiveFrame,
  resolveAnchoredTargetMs,
} from "../utils/wordSync";
import {
  ConstellationPlan,
  ConstellationStageMode,
  buildAmbientDustStars,
  buildCurvedEdgeSegment,
  computeConstellationCameraTarget,
  computeConstellationEdgeMotion,
  computeConstellationPlan,
  splitQuadraticBezier,
} from "../utils/constellationLayout";

interface ConstellationStageProps {
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: ConstellationStageMode;
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

interface DiscreteConstellationState {
  lineIndex: number;
  lineKey: string;
  lineText: string;
  words: TimedWord[];
  activeWordIndex: number;
  prevLineText: string | null;
  nextLineText: string | null;
  hidden: boolean;
}

interface ExitingConstellationState {
  key: string;
  plan: ConstellationPlan;
}

const SHARED_CONST_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

const AMBIENT_DUST_STARS = buildAmbientDustStars(26);

function extractConstellationSnapshot(
  doc: LyricsDocument,
  posMs: number
): DiscreteConstellationState {
  const frame = computeActiveFrame(doc, posMs);
  const hidden = frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
  return {
    lineIndex: frame.lineIndex,
    lineKey: `${doc.trackKey}::${frame.line?.id ?? `line-${frame.lineIndex}`}`,
    lineText: frame.line?.text ?? "",
    words: frame.words,
    activeWordIndex: Math.max(0, frame.activeWordIndex),
    prevLineText: frame.prevLines[frame.prevLines.length - 1]?.text ?? null,
    nextLineText: frame.nextLines[0]?.text ?? null,
    hidden,
  };
}

function isSerifUserFont(fontId: string): boolean {
  return /georgia|fraunces|bodoni|instrument|playfair/i.test(fontId);
}

function drawFourPointStar(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  rotationRad = 0
) {
  const innerR = outerR * 0.28;
  g.save();
  g.translate(cx, cy);
  if (rotationRad !== 0) g.rotate(rotationRad);
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = (i * Math.PI) / 4 - Math.PI / 2;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.restore();
}

/**
 * Celestial VSync Constellation Renderer (`Constellation` / id: "constellation").
 * Combines a native-VSync Canvas2D astral engine (shooting comet beams, astrolabe orbital rings,
 * parallax dust stars, and pulsar flares) with crisp GPU-composited word badges moving in exact
 * telescope camera lock (`0` React ticks per animation frame).
 */
export const ConstellationStage: React.FC<ConstellationStageProps> = ({
  doc,
  positionMs,
  preferences,
  palette,
  audioFeatures,
  mode,
  reducedMotion = false,
  autoPlayDemo = false,
  isPlaying = true,
  playbackRate = 1,
  clockAnchorRef,
  audioFeaturesRef,
}) => {
  const cameraRef = useRef<HTMLDivElement | null>(null);
  const mapWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wordNodeRefs = useRef<Map<number, HTMLSpanElement>>(new Map());

  const camStateRef = useRef({ x: 0, y: 0 });
  const boxSizeRef = useRef({
    w: mode === "card" ? 260 : 620,
    h: mode === "card" ? 112 : 240,
  });

  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs: positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
  });

  const propsRef = useRef({
    doc,
    positionMs,
    preferences,
    palette,
    audioFeatures,
    mode,
    reducedMotion,
    autoPlayDemo,
    isPlaying,
    playbackRate,
    clockAnchorRef,
    audioFeaturesRef,
  });
  propsRef.current = {
    doc,
    positionMs,
    preferences,
    palette,
    audioFeatures,
    mode,
    reducedMotion,
    autoPlayDemo,
    isPlaying,
    playbackRate,
    clockAnchorRef,
    audioFeaturesRef,
  };

  const sizeScale =
    mode === "card" ? 0.44 : (preferences.lyricSizePercent || 100) / 100;
  const effScale = mode === "hero" ? Math.min(sizeScale, 1.12) : sizeScale;

  const baseFontFamily = resolveFontFamily(preferences.lyricFont);
  const displaySerifFamily = isSerifUserFont(preferences.lyricFont)
    ? baseFontFamily
    : '"Fraunces", "Instrument Serif", Georgia, serif';

  const colors = useMemo(() => {
    const accent = preferences.matchAlbumCover
      ? mode === "hero" || mode === "card"
        ? "#bae6fd"
        : palette.accent || "#bae6fd"
      : preferences.lyricHighlightColor || palette.accent || "#bae6fd";
    return {
      text: preferences.matchAlbumCover
        ? "#ffffff"
        : preferences.lyricTextColor || "#ffffff",
      accent,
    };
  }, [
    preferences.matchAlbumCover,
    preferences.lyricTextColor,
    preferences.lyricHighlightColor,
    palette.accent,
    mode,
  ]);
  const colorsRef = useRef(colors);
  colorsRef.current = colors;

  const initialPos = useMemo(() => {
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_CONST_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const currentPosRef = useRef(initialPos);

  const [snap, setSnap] = useState<DiscreteConstellationState>(() =>
    extractConstellationSnapshot(doc, initialPos)
  );
  const snapRef = useRef(snap);
  snapRef.current = snap;

  const plan = useMemo(
    () =>
      computeConstellationPlan(
        snap.words,
        snap.activeWordIndex,
        snap.lineIndex,
        snap.prevLineText,
        snap.nextLineText,
        mode
      ),
    [
      snap.words,
      snap.activeWordIndex,
      snap.lineIndex,
      snap.prevLineText,
      snap.nextLineText,
      mode,
    ]
  );
  const planRef = useRef(plan);
  planRef.current = plan;

  const chunkSignature = `${snap.lineKey}::c-${plan.chunkIndex}`;
  const prevChunkRef = useRef<{ sig: string; hidden: boolean; plan: ConstellationPlan }>({
    sig: chunkSignature,
    hidden: snap.hidden,
    plan,
  });

  const [exitingChunk, setExitingChunk] = useState<ExitingConstellationState | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (mode === "card") {
      const next = extractConstellationSnapshot(doc, positionMs);
      const cur = snapRef.current;
      if (
        next.lineKey !== cur.lineKey ||
        next.activeWordIndex !== cur.activeWordIndex ||
        next.hidden !== cur.hidden
      ) {
        setSnap(next);
      }
      currentPosRef.current = positionMs;
    }
  }, [doc, mode, positionMs]);

  useEffect(() => {
    const prev = prevChunkRef.current;
    prevChunkRef.current = { sig: chunkSignature, hidden: snap.hidden, plan };

    if (mode === "card" || reducedMotion) {
      setExitingChunk(null);
      return;
    }

    if (prev.sig !== chunkSignature && !prev.hidden && prev.plan.nodes.length > 0) {
      const prevTrack = prev.sig.split("::")[0];
      const nextTrack = chunkSignature.split("::")[0];
      if (prevTrack === nextTrack) {
        setExitingChunk({
          key: `${prev.sig}::exit::${chunkSignature}`,
          plan: prev.plan,
        });
        if (exitTimerRef.current !== null) {
          window.clearTimeout(exitTimerRef.current);
        }
        exitTimerRef.current = window.setTimeout(() => {
          setExitingChunk(null);
          exitTimerRef.current = null;
        }, 180);
      } else {
        setExitingChunk(null);
      }
    }
  }, [chunkSignature, snap.hidden, plan, mode, reducedMotion]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  // Measure crisp Canvas2D viewport bounds on resize cleanly without per-frame DOM reads
  useLayoutEffect(() => {
    const el = mapWrapRef.current;
    if (!el) return;
    const syncSize = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 10 && r.height > 10) {
        boxSizeRef.current = { w: r.width, h: r.height };
      }
    };
    syncSize();
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [mode, effScale]);

  const paintConstellationCanvas = (
    renderPosMs: number,
    ambientTimeMs: number,
    beatPulse: number
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;

    const p = propsRef.current;
    const curPlan = planRef.current;
    const { w, h } = boxSizeRef.current;
    const dpr = p.mode === "card" ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.max(2, Math.round(w * dpr));
    const pxH = Math.max(2, Math.round(h * dpr));

    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    if (snapRef.current.hidden || curPlan.nodes.length === 0) {
      return;
    }

    const accent = colorsRef.current.accent;
    const nodes = curPlan.nodes;
    const activeIdx = snapRef.current.activeWordIndex;
    const pts = nodes.map((n) => ({
      x: n.nx * w,
      y: n.ny * h,
      node: n,
    }));

    // 1. Subtle deep-space background stardust with slow twinkling
    const cam = camStateRef.current;
    for (const st of AMBIENT_DUST_STARS) {
      const sx =
        ((st.nx * w + cam.x * 0.25 * st.depth) % w + w) % w;
      const sy =
        ((st.ny * h + cam.y * 0.25 * st.depth) % h + h) % h;
      const twinkle = p.reducedMotion || p.mode === "card"
        ? 0.52
        : 0.26 + 0.34 * (0.5 + 0.5 * Math.sin(ambientTimeMs / 950 + st.phase));
      g.fillStyle = `rgba(224, 242, 254, ${twinkle.toFixed(3)})`;
      g.beginPath();
      g.arc(sx, sy, st.radius * (p.mode === "card" ? 0.65 : 1), 0, Math.PI * 2);
      g.fill();
    }

    // 2. Astrolabe rotating orbital rings around the currently singing star
    const focalPt =
      pts.find((pt) => pt.node.index === activeIdx) ??
      pts[Math.min(pts.length - 1, Math.max(0, activeIdx))] ??
      pts[0];

    if (focalPt) {
      const orbitR = (p.mode === "card" ? 26 : 56 * effScale) * (1 + beatPulse * 0.14);
      const rot1 = p.reducedMotion ? 0.3 : ambientTimeMs / 3600;
      const rot2 = p.reducedMotion ? -0.4 : -ambientTimeMs / 5200;

      g.save();
      g.translate(focalPt.x, focalPt.y);

      // Outer dashed elliptical astrolabe ring
      g.save();
      g.rotate(rot1);
      g.strokeStyle = "rgba(186, 230, 253, 0.22)";
      g.lineWidth = p.mode === "card" ? 0.8 : 1.1;
      g.setLineDash([4, 6]);
      g.beginPath();
      g.ellipse(0, 0, orbitR * 1.35, orbitR * 0.62, 0, 0, Math.PI * 2);
      g.stroke();
      g.restore();

      // Inner counter-rotating cosmic ring
      g.save();
      g.rotate(rot2);
      g.strokeStyle = "rgba(255, 255, 255, 0.16)";
      g.lineWidth = p.mode === "card" ? 0.7 : 0.95;
      g.setLineDash([2, 8]);
      g.beginPath();
      g.ellipse(0, 0, orbitR * 0.92, orbitR * 0.44, 0.5, 0, Math.PI * 2);
      g.stroke();
      g.restore();

      // Subtle pulse halo around focal star (readable even on light backgrounds via dark rim)
      const haloGrad = g.createRadialGradient(0, 0, 2, 0, 0, orbitR * 0.68);
      haloGrad.addColorStop(0, "rgba(186, 230, 253, 0.38)");
      haloGrad.addColorStop(0.55, "rgba(129, 140, 248, 0.14)");
      haloGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      g.fillStyle = haloGrad;
      g.beginPath();
      g.arc(0, 0, orbitR * 0.68, 0, Math.PI * 2);
      g.fill();

      g.restore();
    }

    // 3. Curved celestial orbital filaments & progressive shooting comet arcs
    for (const edge of curPlan.edges) {
      const a = pts[edge.from];
      const b = pts[edge.to];
      if (!a || !b) continue;

      const seg = buildCurvedEdgeSegment(a.x, a.y, b.x, b.y, h);
      const motion = computeConstellationEdgeMotion(
        a.node,
        b.node,
        renderPosMs,
        p.reducedMotion || p.mode === "card"
      );

      // Faint dark contrast underlay + hairline curved guide path
      g.save();
      g.strokeStyle = "rgba(5, 8, 22, 0.42)";
      g.lineWidth = p.mode === "card" ? 2.2 : 3.2;
      g.beginPath();
      g.moveTo(seg.ax, seg.ay);
      g.quadraticCurveTo(seg.cx, seg.cy, seg.bx, seg.by);
      g.stroke();

      g.strokeStyle = "rgba(186, 230, 253, 0.24)";
      g.lineWidth = p.mode === "card" ? 0.9 : 1.15;
      g.setLineDash([3, 5]);
      g.beginPath();
      g.moveTo(seg.ax, seg.ay);
      g.quadraticCurveTo(seg.cx, seg.cy, seg.bx, seg.by);
      g.stroke();
      g.restore();

      if (motion.litFraction > 0.01) {
        const sub = splitQuadraticBezier(seg, motion.litFraction);

        // Luminous gradient filament curved right along the starlight arc
        const beamGrad = g.createLinearGradient(seg.ax, seg.ay, sub.px, sub.py);
        beamGrad.addColorStop(0, "rgba(186, 230, 253, 0.55)");
        beamGrad.addColorStop(1, "rgba(255, 255, 255, 0.96)");

        g.save();
        g.strokeStyle = "rgba(6, 10, 28, 0.52)";
        g.lineWidth = p.mode === "card" ? 2.6 : 4;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(seg.ax, seg.ay);
        g.quadraticCurveTo(sub.c1x, sub.c1y, sub.px, sub.py);
        g.stroke();

        g.strokeStyle = beamGrad;
        g.lineWidth = p.mode === "card" ? 1.4 : 2.1;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(seg.ax, seg.ay);
        g.quadraticCurveTo(sub.c1x, sub.c1y, sub.px, sub.py);
        g.stroke();
        g.restore();

        // Bright streaking comet head travelling curved arc toward incoming star
        if (motion.cometT !== null && motion.cometT < 0.98) {
          const cometR = p.mode === "card" ? 4.5 : 8.5;
          const cg = g.createRadialGradient(sub.px, sub.py, 0.5, sub.px, sub.py, cometR);
          cg.addColorStop(0, "#ffffff");
          cg.addColorStop(0.45, accent);
          cg.addColorStop(1, "rgba(186, 230, 253, 0)");
          g.fillStyle = cg;
          g.beginPath();
          g.arc(sub.px, sub.py, cometR, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // 4. Individual 4-point star nodes + active pulsar ripple ring
    for (const pt of pts) {
      const wNode = pt.node;
      const isActive = wNode.index === activeIdx || wNode.active;
      const isPassed = wNode.passed || renderPosMs >= wNode.endMs;
      const starSpan = Math.max(90, wNode.endMs - wNode.startMs);
      const localP = isActive
        ? Math.max(0, Math.min(1, (renderPosMs - wNode.startMs) / starSpan))
        : 0;

      const baseR = p.mode === "card"
        ? isActive ? 6.5 : isPassed ? 4.4 : 3.4
        : isActive ? 11.5 : isPassed ? 7.8 : 5.6;

      // Dark outer rim for readability on bright backgrounds
      g.fillStyle = "rgba(4, 7, 20, 0.72)";
      drawFourPointStar(g, pt.x, pt.y, baseR + 2, isActive ? localP * 0.25 : 0);
      g.fill();

      if (isActive && !p.reducedMotion && p.mode !== "card") {
        // Expanding pulsar ripple on active word beat
        const ringR = 10 + localP * 18;
        const ringAlpha = Math.max(0, (1 - localP) * 0.62);
        g.save();
        g.strokeStyle = `rgba(186, 230, 253, ${ringAlpha.toFixed(3)})`;
        g.lineWidth = 1.4;
        g.beginPath();
        g.arc(pt.x, pt.y, ringR, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }

      g.fillStyle = isActive
        ? "#ffffff"
        : isPassed
          ? accent
          : "rgba(255, 255, 255, 0.56)";
      drawFourPointStar(g, pt.x, pt.y, baseR, isActive ? localP * 0.25 : 0);
      g.fill();
    }
  };

  // Paint immediately in static / card / reducedMotion states
  useLayoutEffect(() => {
    const pos = mode === "card" ? positionMs : currentPosRef.current;
    paintConstellationCanvas(pos, pos, 0);
  });

  // Native VSync compositor + Canvas2D loop (0 React re-renders per frame!)
  useEffect(() => {
    if (mode === "card") {
      return;
    }

    let raf = 0;
    let lastPerf = 0;
    let disposed = false;

    const tick = (nowPerf: number) => {
      if (disposed) return;
      const p = propsRef.current;
      const dt = lastPerf === 0 ? 16.6667 : Math.min(48, Math.max(1, nowPerf - lastPerf));
      lastPerf = nowPerf;
      const cycleMs = Math.max(3400, p.doc.lines.length * 3400);

      let renderPosMs: number;
      if (p.autoPlayDemo) {
        renderPosMs = p.reducedMotion
          ? 1600
          : (nowPerf - SHARED_CONST_ORIGIN_PERF) % cycleMs;
      } else {
        const targetPosMs = p.clockAnchorRef?.current
          ? resolveAnchoredTargetMs(p.clockAnchorRef.current, nowPerf)
          : p.positionMs;
        renderPosMs = advanceSmoothPlaybackClock(
          pllRef.current,
          p.doc.trackKey,
          targetPosMs,
          nowPerf,
          p.clockAnchorRef?.current ? p.clockAnchorRef.current.isPlaying : p.isPlaying,
          p.clockAnchorRef?.current ? p.clockAnchorRef.current.playbackRate : p.playbackRate,
          p.reducedMotion
        );
      }

      const ambientTime = p.autoPlayDemo
        ? nowPerf - SHARED_CONST_ORIGIN_PERF
        : renderPosMs;
      currentPosRef.current = renderPosMs;

      const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
      const beatPulse =
        activeAudio.active && !p.reducedMotion ? activeAudio.beatPulse : 0;

      // Damped telescope camera follow toward the currently sung star
      const activeNode =
        planRef.current.nodes.find((n) => n.index === snapRef.current.activeWordIndex) ??
        planRef.current.nodes[0];
      const camTarget = computeConstellationCameraTarget(
        activeNode,
        p.reducedMotion,
        p.mode
      );
      const cam = camStateRef.current;
      const camAlpha = 1 - Math.exp(-dt / 220);
      cam.x += (camTarget.x - cam.x) * camAlpha;
      cam.y += (camTarget.y - cam.y) * camAlpha;

      const floatY = p.reducedMotion ? 0 : Math.sin(ambientTime / 2300) * 3.8;
      const floatX = p.reducedMotion ? 0 : Math.cos(ambientTime / 3100) * 2.6;
      const pulseScale = 1 + beatPulse * 0.045;

      if (cameraRef.current) {
        cameraRef.current.style.transform = `translate3d(${(cam.x + floatX).toFixed(
          2
        )}px, ${(cam.y + floatY).toFixed(2)}px, 0) scale(${pulseScale.toFixed(4)})`;
      }

      // Update per-word GPU focus lift smoothly without React ticks
      for (const n of planRef.current.nodes) {
        const el = wordNodeRefs.current.get(n.index);
        if (!el) continue;
        const isAct = n.index === snapRef.current.activeWordIndex;
        let lift = 0;
        if (isAct && !p.reducedMotion) {
          const span = Math.max(90, n.endMs - n.startMs);
          const localP = Math.max(0, Math.min(1, (renderPosMs - n.startMs) / span));
          lift = Math.sin(localP * Math.PI);
        } else if (isAct) {
          lift = 0.6;
        }
        el.style.setProperty("--const-lift", lift.toFixed(3));
      }

      paintConstellationCanvas(renderPosMs, ambientTime, beatPulse);

      const next = extractConstellationSnapshot(p.doc, renderPosMs);
      const cur = snapRef.current;
      if (
        next.lineKey !== cur.lineKey ||
        next.activeWordIndex !== cur.activeWordIndex ||
        next.hidden !== cur.hidden
      ) {
        snapRef.current = next;
        setSnap(next);
      }

      if (!p.reducedMotion) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [mode, reducedMotion]);

  const renderConstellationNodes = (
    cPlan: ConstellationPlan,
    keyPrefix: string,
    staticNodes: boolean,
    bindRefs: boolean
  ) => (
    <div className="constellation-nodes-layer">
      {cPlan.nodes.map((n, idx) => {
        const active = bindRefs && (n.index === snap.activeWordIndex || n.active);
        const passed = n.passed && !active;
        const stateClass = active ? "is-active" : passed ? "is-passed" : "is-upcoming";
        const baseRem = n.isHeroWord ? 1.48 * effScale : 1.12 * effScale;
        const wordFontSize = mode === "card" ? Math.max(0.64, baseRem) : baseRem;

        return (
          <span
            key={`${keyPrefix}-n-${n.index}`}
            className={`constellation-anchor ${n.labelDir < 0 ? "is-above" : "is-below"}`}
            style={{
              left: `${n.nx * 100}%`,
              top: `${n.ny * 100}%`,
            }}
          >
            <span
              ref={
                bindRefs
                  ? (el) => {
                      if (el) wordNodeRefs.current.set(n.index, el);
                      else wordNodeRefs.current.delete(n.index);
                    }
                  : undefined
              }
              className={`constellation-word ${stateClass} ${
                n.isHeroWord ? "is-hero-word" : "is-orbit-word"
              } ${staticNodes ? "is-static" : ""}`}
              style={
                {
                  fontSize: `${wordFontSize}rem`,
                  fontFamily: n.isHeroWord ? displaySerifFamily : baseFontFamily,
                  color: colors.text,
                  borderColor: active ? colors.accent : undefined,
                  "--const-enter-delay": staticNodes ? "0ms" : `${idx * 34}ms`,
                } as React.CSSProperties
              }
            >
              {n.text}
            </span>
          </span>
        );
      })}
    </div>
  );

  if (snap.hidden && !exitingChunk) {
    return null;
  }

  const staticMode = reducedMotion || mode === "card";

  return (
    <div
      aria-label={snap.lineText}
      className={`lyric-stage constellation-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
      style={{ fontFamily: baseFontFamily }}
    >
      {mode !== "card" && plan.prevHintText && (
        <div
          className="constellation-whisper is-prev"
          style={{ fontSize: `${0.74 * effScale}rem` }}
        >
          {plan.prevHintText}
        </div>
      )}

      <div ref={cameraRef} className="constellation-camera-body" aria-hidden="true">
        <div ref={mapWrapRef} className="constellation-map-wrap">
          <canvas ref={canvasRef} className="constellation-canvas" />

          {exitingChunk && (
            <div key={exitingChunk.key} className="constellation-layer is-exiting">
              {renderConstellationNodes(exitingChunk.plan, exitingChunk.key, true, false)}
            </div>
          )}

          {!snap.hidden && (
            <div key={chunkSignature} className="constellation-layer is-current">
              {renderConstellationNodes(plan, chunkSignature, staticMode, true)}
            </div>
          )}
        </div>
      </div>

      {mode !== "card" && plan.nextHintText && (
        <div
          className="constellation-whisper is-next"
          style={{ fontSize: `${0.72 * effScale}rem` }}
        >
          {plan.nextHintText}
        </div>
      )}
    </div>
  );
};
