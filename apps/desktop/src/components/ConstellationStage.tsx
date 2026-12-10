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
  computeConstellationCameraTarget,
  computeConstellationEdgeShot,
  computeConstellationNodeVisual,
  computeConstellationPlan,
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
  hidden: boolean;
}

interface ExitingConstellationState {
  key: string;
  plan: ConstellationPlan;
  exitPosMs: number;
}

const SHARED_CONST_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

const AMBIENT_DUST_STARS = buildAmbientDustStars(18);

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
    hidden,
  };
}

/** Draws a crisp concave 4-point diamond star centered at (cx, cy). */
function drawFourPointStar(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number
) {
  const innerR = outerR * 0.34;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = (i * Math.PI) / 4 - Math.PI / 2;
    const x = cx + Math.cos(ang) * r;
    const y = cy + Math.sin(ang) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
}

/**
 * Carbon-copy Constellation Stage matching `12-52-43.mp4`:
 * Persistent sprawling constellation polygons emerging star-by-star with straight hairline beams,
 * bouncy white geometric typography next to 4-point diamond stars + circular reticle rings,
 * gently receding past starlight, and damped telescope camera follow at native display VSync.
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
    h: mode === "card" ? 112 : 250,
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

  const constellationFontFamily =
    "'Plus Jakarta Sans', 'Inter', 'Segoe UI', system-ui, sans-serif";
  void resolveFontFamily;

  const colors = useMemo(() => {
    const text = preferences.matchAlbumCover
      ? "#ffffff"
      : preferences.lyricTextColor || "#ffffff";
    return { text };
  }, [preferences.matchAlbumCover, preferences.lyricTextColor]);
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
    () => computeConstellationPlan(snap.words, snap.activeWordIndex, snap.lineIndex, mode),
    [snap.words, snap.activeWordIndex, snap.lineIndex, mode]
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
          exitPosMs: currentPosRef.current,
        });
        if (exitTimerRef.current !== null) {
          window.clearTimeout(exitTimerRef.current);
        }
        exitTimerRef.current = window.setTimeout(() => {
          setExitingChunk(null);
          exitTimerRef.current = null;
        }, 210);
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

  const paintConstellationCanvas = (renderPosMs: number, ambientTimeMs: number) => {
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

    const activeIdx = snapRef.current.activeWordIndex;
    const nodes = curPlan.nodes;
    const pts = nodes.map((n) => ({
      x: n.nx * w,
      y: n.ny * h,
      node: n,
      vis: computeConstellationNodeVisual(
        n,
        renderPosMs,
        n.index === activeIdx || n.active,
        p.mode,
        p.reducedMotion
      ),
    }));

    // 1. Subtle deep-space background dust specks (restrained faint pinpoint specks like 12-52-43.mp4)
    const cam = camStateRef.current;
    for (const st of AMBIENT_DUST_STARS) {
      const sx = ((st.nx * w + cam.x * 0.2 * st.depth) % w + w) % w;
      const sy = ((st.ny * h + cam.y * 0.2 * st.depth) % h + h) % h;
      const twinkle =
        p.reducedMotion || p.mode === "card"
          ? 0.14
          : 0.06 + 0.12 * (0.5 + 0.5 * Math.sin(ambientTimeMs / 1000 + st.phase));
      g.fillStyle = `rgba(255, 255, 255, ${twinkle.toFixed(3)})`;
      g.beginPath();
      g.arc(sx, sy, st.radius * 0.85, 0, Math.PI * 2);
      g.fill();
    }

    // 2. Straight thin constellation edges connecting lit stars progressively
    for (const edge of curPlan.edges) {
      const a = pts[edge.from];
      const b = pts[edge.to];
      if (!a || !b || !a.vis.visible) continue;

      const shot = computeConstellationEdgeShot(
        b.node,
        renderPosMs,
        p.mode,
        p.reducedMotion
      );
      if (!shot.visible || shot.drawFrac <= 0.01) continue;

      const lx = a.x + (b.x - a.x) * shot.drawFrac;
      const ly = a.y + (b.y - a.y) * shot.drawFrac;

      g.save();
      // Subtle dark grounding rim keeps white hairline legible over light desktop windows
      g.strokeStyle = `rgba(4, 7, 20, ${(shot.alpha * 0.45).toFixed(3)})`;
      g.lineWidth = p.mode === "card" ? 1.8 : 2.6;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(lx, ly);
      g.stroke();

      g.strokeStyle = `rgba(255, 255, 255, ${shot.alpha.toFixed(3)})`;
      g.lineWidth = p.mode === "card" ? 0.85 : 1.15;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(lx, ly);
      g.stroke();

      if (shot.drawFrac < 0.99 && p.mode !== "card") {
        g.fillStyle = "rgba(255, 255, 255, 0.92)";
        g.beginPath();
        g.arc(lx, ly, 2.2, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }

    // 3. Concave 4-point stars + soft active radial bloom + circular reticle ring
    for (const pt of pts) {
      if (!pt.vis.visible || pt.vis.starAlpha <= 0.01) continue;
      const { x, y, vis } = pt;

      // Soft starlight bloom behind lit/active star
      if (vis.ringAlpha > 0.05) {
        const glowR = vis.ringRadius * 1.9;
        const grad = g.createRadialGradient(x, y, 1, x, y, glowR);
        grad.addColorStop(0, `rgba(255, 255, 255, ${(0.36 * vis.ringAlpha).toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(210, 225, 255, ${(0.14 * vis.ringAlpha).toFixed(3)})`);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        g.fillStyle = grad;
        g.beginPath();
        g.arc(x, y, glowR, 0, Math.PI * 2);
        g.fill();
      }

      // Dark subtle halo for bright wallpapers
      g.fillStyle = `rgba(4, 7, 20, ${(vis.starAlpha * 0.55).toFixed(3)})`;
      drawFourPointStar(g, x, y, vis.starRadius + 1.6);
      g.fill();

      // Sharp crisp 4-point white star center
      g.fillStyle = `rgba(255, 255, 255, ${vis.starAlpha.toFixed(3)})`;
      drawFourPointStar(g, x, y, vis.starRadius);
      g.fill();

      // Clean thin glowing circular reticle ring around active star
      if (vis.ringAlpha > 0.02 && vis.ringRadius > 2) {
        g.save();
        g.strokeStyle = `rgba(255, 255, 255, ${vis.ringAlpha.toFixed(3)})`;
        g.lineWidth = p.mode === "card" ? 0.9 : 1.35;
        g.beginPath();
        g.arc(x, y, vis.ringRadius, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }
    }
  };

  // Paint immediately and update static word visuals for card / reduced-motion modes
  useLayoutEffect(() => {
    const pos = mode === "card" ? positionMs : currentPosRef.current;
    paintConstellationCanvas(pos, pos);

    const activeIdx = snapRef.current.activeWordIndex;
    for (const n of plan.nodes) {
      const el = wordNodeRefs.current.get(n.index);
      if (!el) continue;
      const vis = computeConstellationNodeVisual(
        n,
        pos,
        n.index === activeIdx || n.active,
        mode,
        reducedMotion
      );
      el.style.opacity = vis.visible ? vis.wordOpacity.toFixed(3) : "0";
      el.style.transform = `translate3d(0, ${vis.wordOffsetY.toFixed(2)}px, 0) scale(${vis.wordScale.toFixed(4)})`;
    }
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

      // Damped telescope camera tracking toward the active lit star
      const activeNode =
        planRef.current.nodes.find((n) => n.index === snapRef.current.activeWordIndex) ??
        planRef.current.nodes[0];
      const camTarget = computeConstellationCameraTarget(
        activeNode,
        p.reducedMotion,
        p.mode
      );
      const cam = camStateRef.current;
      const camAlpha = 1 - Math.exp(-dt / 190);
      cam.x += (camTarget.x - cam.x) * camAlpha;
      cam.y += (camTarget.y - cam.y) * camAlpha;

      const floatY = p.reducedMotion ? 0 : Math.sin(ambientTime / 2400) * 3.2;
      const floatX = p.reducedMotion ? 0 : Math.cos(ambientTime / 3100) * 2.4;
      const pulseScale = 1 + beatPulse * 0.04;

      if (cameraRef.current) {
        cameraRef.current.style.transform = `translate3d(${(cam.x + floatX).toFixed(
          2
        )}px, ${(cam.y + floatY).toFixed(2)}px, 0) scale(${pulseScale.toFixed(4)})`;
      }

      // Direct VSync GPU transforms for bouncy word arrival & receding fade (`0` CSS transition conflict!)
      const activeIdx = snapRef.current.activeWordIndex;
      for (const n of planRef.current.nodes) {
        const el = wordNodeRefs.current.get(n.index);
        if (!el) continue;
        const vis = computeConstellationNodeVisual(
          n,
          renderPosMs,
          n.index === activeIdx || n.active,
          p.mode,
          p.reducedMotion
        );
        el.style.opacity = vis.visible ? vis.wordOpacity.toFixed(3) : "0";
        el.style.transform = `translate3d(0, ${vis.wordOffsetY.toFixed(2)}px, 0) scale(${vis.wordScale.toFixed(4)})`;
      }

      paintConstellationCanvas(renderPosMs, ambientTime);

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
    bindRefs: boolean,
    samplePosMs: number
  ) => (
    <div className="constellation-nodes-layer">
      {cPlan.nodes.map((n) => {
        const active = bindRefs && (n.index === snap.activeWordIndex || n.active);
        const wordFontSize = (mode === "card" ? 1.24 : 1.56) * effScale;
        const initVis = computeConstellationNodeVisual(
          n,
          samplePosMs,
          active,
          mode,
          reducedMotion
        );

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
              className="constellation-word"
              style={{
                fontSize: `${wordFontSize}rem`,
                fontFamily: constellationFontFamily,
                color: colors.text,
                opacity: initVis.visible ? initVis.wordOpacity : 0,
                transform: `translate3d(0, ${initVis.wordOffsetY.toFixed(2)}px, 0) scale(${initVis.wordScale.toFixed(4)})`,
              }}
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

  return (
    <div
      aria-label={snap.lineText}
      className={`lyric-stage constellation-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
      style={{ fontFamily: constellationFontFamily }}
    >
      <div ref={cameraRef} className="constellation-camera-body" aria-hidden="true">
        <div ref={mapWrapRef} className="constellation-map-wrap">
          <canvas ref={canvasRef} className="constellation-canvas" />

          {exitingChunk && (
            <div key={exitingChunk.key} className="constellation-layer is-exiting">
              {renderConstellationNodes(
                exitingChunk.plan,
                exitingChunk.key,
                false,
                exitingChunk.exitPosMs
              )}
            </div>
          )}

          {!snap.hidden && (
            <div key={chunkSignature} className="constellation-layer is-current">
              {renderConstellationNodes(
                plan,
                chunkSignature,
                true,
                mode === "card" ? positionMs : currentPosRef.current
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
