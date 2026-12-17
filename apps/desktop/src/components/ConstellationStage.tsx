import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AudioFeatures,
  LyricsDocument,
  PaletteTokens,
  UserPreferences,
} from "../types/aurora";
import {
  LiveClockAnchor,
  PlaybackClockPll,
  advanceSmoothPlaybackClock,
  resolveAnchoredTargetMs,
} from "../utils/wordSync";
import {
  ConstellationStageMode,
  ConstellationVisibleSlice,
  buildAmbientDustStars,
  buildConstellationWorldStream,
  computeConstellationCameraTarget,
  computeConstellationEdgeShot,
  computeConstellationNodeVisual,
  selectConstellationVisibleSlice,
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

const SHARED_CONST_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

const AMBIENT_DUST_STARS = buildAmbientDustStars(16);

const CONSTELLATION_FONT_FAMILY =
  "'Plus Jakarta Sans', 'Inter', 'Segoe UI', system-ui, sans-serif";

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
 * Verci-matched Rolling Constellation Stage:
 * Continuous multi-line sky polygons unfolding horizontally across infinite world coordinates,
 * crisp 60fps underdamped spring bounce on every word strike (`0.38 -> 1.22 -> 1.00`),
 * pinpoint seed arrival + hairline connecting beams, and silky camera glide without React DOM jitter.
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
  const mapWrapRef = useRef<HTMLDivElement | null>(null);
  const worldDomRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wordNodeRefs = useRef<Map<string, HTMLSpanElement>>(new Map());

  const camStateRef = useRef({ x: 0, y: 0, init: false });
  const boxSizeRef = useRef({
    w: mode === "card" ? 260 : 760,
    h: mode === "card" ? 112 : 300,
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

  const colors = useMemo(() => {
    const text = preferences.matchAlbumCover
      ? "#ffffff"
      : preferences.lyricTextColor || "#ffffff";
    return { text };
  }, [preferences.matchAlbumCover, preferences.lyricTextColor]);

  const worldStream = useMemo(
    () => buildConstellationWorldStream(doc, mode),
    [doc, mode]
  );
  const streamRef = useRef(worldStream);
  streamRef.current = worldStream;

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

  const [visibleSlice, setVisibleSlice] = useState<ConstellationVisibleSlice | null>(() =>
    selectConstellationVisibleSlice(worldStream, initialPos, mode)
  );
  const sliceRef = useRef<ConstellationVisibleSlice | null>(visibleSlice);
  sliceRef.current = visibleSlice;

  // Reset camera smoothly when track or card switches cleanly
  useEffect(() => {
    camStateRef.current.init = false;
    const next = selectConstellationVisibleSlice(worldStream, currentPosRef.current, mode);
    sliceRef.current = next;
    setVisibleSlice(next);
  }, [worldStream, mode]);

  useEffect(() => {
    if (mode === "card") {
      const next = selectConstellationVisibleSlice(worldStream, positionMs, mode);
      const curKey = sliceRef.current?.sliceKey ?? "";
      const nextKey = next?.sliceKey ?? "";
      const curAct = sliceRef.current?.activeSeqIndex ?? -1;
      const nextAct = next?.activeSeqIndex ?? -1;
      if (curKey !== nextKey || curAct !== nextAct) {
        sliceRef.current = next;
        setVisibleSlice(next);
      }
      currentPosRef.current = positionMs;
    }
  }, [worldStream, mode, positionMs]);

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

  /** Renders Canvas2D lines, stars, seeds, rings & camera transforms synchronously at 60-144Hz. */
  const renderFrameVisuals = (
    renderPosMs: number,
    ambientTimeMs: number,
    slice: ConstellationVisibleSlice | null,
    camX: number,
    camY: number,
    pulseScale: number
  ) => {
    // 1. Sync DOM world container camera offset (`translate3d` locks DOM labels to canvas pixels!)
    if (worldDomRef.current) {
      worldDomRef.current.style.transform = `translate3d(${(-camX).toFixed(
        2
      )}px, ${(-camY).toFixed(2)}px, 0) scale(${pulseScale.toFixed(4)})`;
    }

    // 2. Directly mutate word node bounce scale / opacity in DOM (NEVER overridden by React!)
    if (slice) {
      for (const n of slice.nodes) {
        const el = wordNodeRefs.current.get(n.id);
        if (!el) continue;
        const vis = computeConstellationNodeVisual(
          n,
          renderPosMs,
          slice.activeSeqIndex,
          propsRef.current.mode,
          propsRef.current.reducedMotion
        );
        el.style.opacity = vis.visible ? vis.wordOpacity.toFixed(3) : "0";
        el.style.transform = `translate3d(0, ${vis.wordOffsetY.toFixed(
          2
        )}px, 0) scale(${vis.wordScale.toFixed(4)})`;
      }
    }

    // 3. Paint Canvas2D beams, 4-point diamond stars, reticle rings & faint ambient sky dust
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;

    const p = propsRef.current;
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

    if (!slice || slice.nodes.length === 0) {
      return;
    }

    // Parallax deep-space specks
    for (const st of AMBIENT_DUST_STARS) {
      const sx = ((st.nx * w - camX * 0.12 * st.depth) % w + w) % w;
      const sy = ((st.ny * h - camY * 0.12 * st.depth) % h + h) % h;
      const twinkle =
        p.reducedMotion || p.mode === "card"
          ? 0.13
          : 0.05 + 0.11 * (0.5 + 0.5 * Math.sin(ambientTimeMs / 1000 + st.phase));
      g.fillStyle = `rgba(255, 255, 255, ${twinkle.toFixed(3)})`;
      g.beginPath();
      g.arc(sx, sy, st.radius * 0.85, 0, Math.PI * 2);
      g.fill();
    }

    // Translate into world-camera coordinates matching `.constellation-world` (`50%, 50%`)
    g.save();
    g.translate(w / 2, h / 2);
    g.scale(pulseScale, pulseScale);
    g.translate(-camX, -camY);

    const visBySeq = new Map<number, ReturnType<typeof computeConstellationNodeVisual>>();
    for (const n of slice.nodes) {
      visBySeq.set(
        n.seqIndex,
        computeConstellationNodeVisual(
          n,
          renderPosMs,
          slice.activeSeqIndex,
          p.mode,
          p.reducedMotion
        )
      );
    }

    // 3a. Progressive straight beams shooting between connected stars
    for (const edge of slice.edges) {
      const aVis = visBySeq.get(edge.from.seqIndex);
      if (!aVis || !aVis.visible || aVis.isSeedOnly) continue;

      const shot = computeConstellationEdgeShot(
        edge.to,
        renderPosMs,
        slice.activeSeqIndex,
        p.mode,
        p.reducedMotion
      );
      if (!shot.visible || shot.drawFrac <= 0.01) continue;

      const lx = edge.from.wx + (edge.to.wx - edge.from.wx) * shot.drawFrac;
      const ly = edge.from.wy + (edge.to.wy - edge.from.wy) * shot.drawFrac;

      g.strokeStyle = `rgba(4, 7, 20, ${(shot.alpha * 0.46).toFixed(3)})`;
      g.lineWidth = p.mode === "card" ? 1.8 : 2.5;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(edge.from.wx, edge.from.wy);
      g.lineTo(lx, ly);
      g.stroke();

      g.strokeStyle = `rgba(255, 255, 255, ${shot.alpha.toFixed(3)})`;
      g.lineWidth = p.mode === "card" ? 0.85 : 1.15;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(edge.from.wx, edge.from.wy);
      g.lineTo(lx, ly);
      g.stroke();

      if (shot.drawFrac < 0.99 && p.mode !== "card") {
        g.fillStyle = "rgba(255, 255, 255, 0.94)";
        g.beginPath();
        g.arc(lx, ly, 2.0, 0, Math.PI * 2);
        g.fill();
      }
    }

    // 3b. Seed pinpoints, concave 4-point diamond stars, active aura & glowing ring
    for (const n of slice.nodes) {
      const vis = visBySeq.get(n.seqIndex);
      if (!vis || !vis.visible || vis.starAlpha <= 0.01) continue;

      if (vis.isSeedOnly) {
        g.fillStyle = `rgba(255, 255, 255, ${vis.starAlpha.toFixed(3)})`;
        g.beginPath();
        g.arc(n.wx, n.wy, vis.starRadius, 0, Math.PI * 2);
        g.fill();
        continue;
      }

      if (vis.ringAlpha > 0.04) {
        const glowR = vis.ringRadius * 2.0;
        const grad = g.createRadialGradient(n.wx, n.wy, 1, n.wx, n.wy, glowR);
        grad.addColorStop(0, `rgba(255, 255, 255, ${(0.38 * vis.ringAlpha).toFixed(3)})`);
        grad.addColorStop(0.52, `rgba(205, 224, 255, ${(0.15 * vis.ringAlpha).toFixed(3)})`);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        g.fillStyle = grad;
        g.beginPath();
        g.arc(n.wx, n.wy, glowR, 0, Math.PI * 2);
        g.fill();
      }

      // Subtle dark grounding rim over bright desktops
      g.fillStyle = `rgba(4, 7, 20, ${(vis.starAlpha * 0.56).toFixed(3)})`;
      drawFourPointStar(g, n.wx, n.wy, vis.starRadius + 1.5);
      g.fill();

      g.fillStyle = `rgba(255, 255, 255, ${vis.starAlpha.toFixed(3)})`;
      drawFourPointStar(g, n.wx, n.wy, vis.starRadius);
      g.fill();

      if (vis.ringAlpha > 0.02 && vis.ringRadius > 2) {
        g.strokeStyle = `rgba(255, 255, 255, ${vis.ringAlpha.toFixed(3)})`;
        g.lineWidth = p.mode === "card" ? 0.9 : 1.35;
        g.beginPath();
        g.arc(n.wx, n.wy, vis.ringRadius, 0, Math.PI * 2);
        g.stroke();
      }
    }

    g.restore();
  };

  const staticCard = mode === "card" && !autoPlayDemo;

  // Immediate layout paint for card / mount / React slice updates
  useLayoutEffect(() => {
    const pos = staticCard ? positionMs : currentPosRef.current;
    const s = sliceRef.current;
    const camTarget = computeConstellationCameraTarget(s, reducedMotion, mode);
    const cam = camStateRef.current;
    if (!cam.init || staticCard || reducedMotion) {
      cam.x = camTarget.x;
      cam.y = camTarget.y;
      cam.init = true;
    }
    renderFrameVisuals(pos, pos, s, cam.x, cam.y, 1);
  });

  // High-frequency VSync compositor & Canvas2D loop (ZERO React re-render per word bounce!)
  useEffect(() => {
    if (staticCard) {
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
      const prevRenderPos = currentPosRef.current;
      currentPosRef.current = renderPosMs;

      // Reset camera seamlessly on large jumps / seeks / demo loop wrap
      if (Math.abs(renderPosMs - prevRenderPos) > 1500) {
        camStateRef.current.init = false;
      }

      const nextSlice = selectConstellationVisibleSlice(
        streamRef.current,
        renderPosMs,
        p.mode
      );

      const curSlice = sliceRef.current;
      const sliceKeyChanged = (nextSlice?.sliceKey ?? "") !== (curSlice?.sliceKey ?? "");

      // Update ref synchronously so Canvas & DOM transforms run cleanly even BEFORE React commits
      sliceRef.current = nextSlice;
      if (sliceKeyChanged) {
        setVisibleSlice(nextSlice);
      }

      const camTarget = computeConstellationCameraTarget(
        nextSlice,
        p.reducedMotion,
        p.mode
      );
      const cam = camStateRef.current;
      if (!cam.init || p.reducedMotion) {
        cam.x = camTarget.x;
        cam.y = camTarget.y;
        cam.init = true;
      } else {
        const camAlpha = 1 - Math.exp(-dt / 230);
        cam.x += (camTarget.x - cam.x) * camAlpha;
        cam.y += (camTarget.y - cam.y) * camAlpha;
      }

      const floatY = p.reducedMotion ? 0 : Math.sin(ambientTime / 2500) * 3.0;
      const floatX = p.reducedMotion ? 0 : Math.cos(ambientTime / 3200) * 2.2;
      const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
      const beatPulse =
        activeAudio.active && !p.reducedMotion ? activeAudio.beatPulse : 0;
      const pulseScale = 1 + beatPulse * 0.032;

      renderFrameVisuals(
        renderPosMs,
        ambientTime,
        nextSlice,
        cam.x - floatX,
        cam.y - floatY,
        pulseScale
      );

      if (!p.reducedMotion) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [staticCard, reducedMotion]);

  if (!visibleSlice || visibleSlice.nodes.length === 0) {
    return null;
  }

  const wordFontSize = (mode === "card" ? 1.24 : 1.56) * effScale;

  return (
    <div
      aria-label={visibleSlice.nodes.map((n) => n.text).join(" ")}
      className={`lyric-stage constellation-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
      style={{ fontFamily: CONSTELLATION_FONT_FAMILY }}
    >
      <div ref={mapWrapRef} className="constellation-map-wrap">
        <canvas ref={canvasRef} className="constellation-canvas" />

        <div className="constellation-viewport">
          <div ref={worldDomRef} className="constellation-world">
            {visibleSlice.nodes.map((n) => (
              <span
                key={n.id}
                className={`constellation-anchor ${n.labelDir < 0 ? "is-above" : "is-below"}`}
                style={{
                  left: `${n.wx.toFixed(1)}px`,
                  top: `${n.wy.toFixed(1)}px`,
                }}
              >
                <span
                  ref={(el) => {
                    if (el) wordNodeRefs.current.set(n.id, el);
                    else wordNodeRefs.current.delete(n.id);
                  }}
                  className="constellation-word"
                  style={{
                    fontSize: `${wordFontSize}rem`,
                    fontFamily: CONSTELLATION_FONT_FAMILY,
                    color: colors.text,
                  }}
                >
                  {n.text}
                </span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
