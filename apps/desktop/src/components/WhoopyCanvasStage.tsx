import React, { useEffect, useRef } from "react";
import {
  AudioFeatures,
  LyricsDocument,
  PaletteTokens,
  UserPreferences,
} from "../types/aurora";
import {
  advanceSmoothPlaybackClock,
  computeActiveFrame,
  chunkPhraseWords,
} from "../utils/wordSync";
import {
  WhoopyWorldPlan,
  buildWhoopyWorldPlan,
  computeCharStaggerFrames,
  evaluateSplitDoor,
  evaluateWhoopyCamera,
  evaluateWhoopyWordVisual,
} from "../utils/experimentalKinetic";

interface WhoopyCanvasStageProps {
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: "hero" | "card" | "overlay";
  reducedMotion?: boolean;
  /** Runs an internal native-VSync demo loop (zero React re-renders during Hero playback). */
  autoPlayDemo?: boolean;
  /** Mirrors live playback clock smoothness inside overlay when backend updates arrive sparsely. */
  isPlaying?: boolean;
  /** Playback rate multiplier from media session timeline (defaults to 1). */
  playbackRate?: number;
}

const FONT_STACK =
  '"Montserrat", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", sans-serif';

// Shared module-level clock anchor so Hero preview and Style Card stay cleanly in phase
const SHARED_DEMO_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

const wordAdvanceCache = new Map<string, { charWidths: number[]; totalWidth: number }>();

function measureCharAdvances(
  ctx: CanvasRenderingContext2D,
  fontKey: string,
  text: string
): { charWidths: number[]; totalWidth: number } {
  const key = `${fontKey}:${text}`;
  const cached = wordAdvanceCache.get(key);
  if (cached) return cached;

  const charWidths: number[] = [];
  let accum = 0;
  for (let i = 0; i < text.length; i++) {
    const nextW = ctx.measureText(text.slice(0, i + 1)).width;
    const cw = Math.max(0.5, nextW - accum);
    charWidths.push(cw);
    accum = nextW;
  }
  const entry = { charWidths, totalWidth: Math.max(1, accum) };
  if (wordAdvanceCache.size > 600) wordAdvanceCache.clear();
  wordAdvanceCache.set(key, entry);
  return entry;
}

/**
 * Hardware-accelerated native-VSync Skia 2D Canvas renderer for Whoopy.
 * - Zero React per-frame diffs or CSS filter: blur() stalls
 * - Zero ctx.shadowBlur shader stalls (uses crisp subpixel dual drop fill)
 * - Phase-locked monotonic FrameTimePLL clock for jitter-free real song playback
 * - Safe-box dynamic viewport framing + kinetic-typography easeOutExpo mask reveals
 */
export const WhoopyCanvasStage: React.FC<WhoopyCanvasStageProps> = ({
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
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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
  };

  // Phase-locked monotonic clock preventing backwards timeline micro-jumps during live music
  const pllRef = useRef({
    smoothedPosMs: positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
    fontReadyEpoch: 0,
  });

  if (pllRef.current.lastTrackKey !== doc.trackKey) {
    pllRef.current.lastTrackKey = doc.trackKey;
    pllRef.current.smoothedPosMs = positionMs;
  }

  const planCacheRef = useRef<{
    sig: string;
    plan: WhoopyWorldPlan | null;
  }>({ sig: "", plan: null });

  const sizeRef = useRef<{ cssW: number; cssH: number }>({
    cssW: mode === "card" ? 260 : 880,
    cssH: mode === "card" ? 110 : 320,
  });

  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return;
    let alive = true;
    Promise.allSettled([
      document.fonts.load('900 64px "Montserrat"'),
      document.fonts.load('italic 900 64px "Montserrat"'),
      document.fonts.ready,
    ]).then(() => {
      if (alive) {
        wordAdvanceCache.clear();
        pllRef.current.fontReadyEpoch += 1;
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const targetEl = canvasRef.current ?? containerRef.current;
    if (!targetEl) return;

    const updateSize = () => {
      const rect = targetEl.getBoundingClientRect();
      if (rect.width > 4 && rect.height > 4) {
        sizeRef.current = { cssW: rect.width, cssH: rect.height };
      }
    };
    updateSize();

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateSize);
      ro.observe(targetEl);
      if (containerRef.current && containerRef.current !== targetEl) {
        ro.observe(containerRef.current);
      }
      return () => ro.disconnect();
    }
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  useEffect(() => {
    let raf = 0;
    let disposed = false;
    let lastCardPaintPerf = 0;

    const drawFrame = (nowPerf: number) => {
      if (disposed) return;

      const p = propsRef.current;
      const canvas = canvasRef.current;
      if (!canvas) {
        raf = requestAnimationFrame(drawFrame);
        return;
      }

      if (p.mode === "card" && !p.reducedMotion) {
        if (lastCardPaintPerf > 0 && nowPerf - lastCardPaintPerf < 80) {
          raf = requestAnimationFrame(drawFrame);
          return;
        }
        lastCardPaintPerf = nowPerf;
      }

      const { cssW, cssH } = sizeRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, p.mode === "card" ? 1.5 : 2);
      const pxW = Math.max(2, Math.round(cssW * dpr));
      const pxH = Math.max(2, Math.round(cssH * dpr));
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }

      const ctx = canvas.getContext("2d", { alpha: true });
      if (!ctx) {
        raf = requestAnimationFrame(drawFrame);
        return;
      }

      // Compute smooth strictly monotonic renderPosMs via FrameTimePLL
      const pll = pllRef.current;
      let renderPosMs = p.positionMs;
      if (p.autoPlayDemo) {
        const cycleMs = Math.max(3400, p.doc.lines.length * 3400);
        renderPosMs = p.reducedMotion
          ? 900
          : (nowPerf - SHARED_DEMO_ORIGIN_PERF) % cycleMs;
      } else {
        renderPosMs = advanceSmoothPlaybackClock(
          pll,
          p.doc.trackKey,
          p.positionMs,
          nowPerf,
          p.isPlaying,
          p.playbackRate,
          p.reducedMotion
        );
      }

      const frame = computeActiveFrame(p.doc, renderPosMs);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      if (frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0) {
        if (!p.reducedMotion) {
          raf = requestAnimationFrame(drawFrame);
        }
        return;
      }

      const lineKey = frame.line?.id ?? `line-${frame.lineIndex}`;
      const chunk = chunkPhraseWords(frame.words, frame.activeWordIndex, 12, 76);
      const planSig = `${p.doc.trackKey}:${lineKey}:${chunk.chunkIndex}:${p.mode}`;

      let plan = planCacheRef.current.plan;
      if (planCacheRef.current.sig !== planSig || !plan) {
        const lineDur = Math.max(
          400,
          (frame.words[frame.words.length - 1]?.endMs ?? 2000) -
            (frame.words[0]?.startMs ?? 0)
        );
        plan = buildWhoopyWorldPlan(
          frame.words,
          frame.lineIndex,
          frame.activeWordIndex,
          lineDur
        );
        planCacheRef.current = { sig: planSig, plan };
      }

      if (plan.words.length === 0) {
        raf = requestAnimationFrame(drawFrame);
        return;
      }

      const textColor = p.preferences.matchAlbumCover
        ? "#ffffff"
        : p.preferences.lyricTextColor || "#ffffff";
      const customHighlight =
        !p.preferences.matchAlbumCover &&
        p.preferences.lyricHighlightColor &&
        p.preferences.lyricHighlightColor.toLowerCase() !== "#ffffff"
          ? p.preferences.lyricHighlightColor
          : null;
      const redAccent = customHighlight ?? "#ff334b";

      const sizeScale =
        p.mode === "card" ? 1 : (p.preferences.lyricSizePercent || 100) / 100;

      const cam = evaluateWhoopyCamera(plan, renderPosMs, p.reducedMotion);
      const splitState = evaluateSplitDoor(plan, renderPosMs, p.reducedMotion);

      // Safe-box dynamic screen framing: guarantees every stop fits cleanly with topbar/mobile safe clearance
      const padX = p.mode === "card" ? 0.80 : p.mode === "hero" ? 0.84 : 0.84;
      const padY = p.mode === "card" ? 0.74 : p.mode === "hero" ? 0.72 : 0.78;
      const maxNaturalFit = Math.max(1.12, Math.min(1.75, cssW / 260));
      const fitScale =
        Math.min(
          maxNaturalFit,
          (cssW * padX) / Math.max(150, cam.spanW),
          (cssH * padY) / Math.max(104, cam.spanH)
        ) * sizeScale;

      const pulseBoost =
        p.audioFeatures.active && !p.reducedMotion
          ? 1 + p.audioFeatures.beatPulse * 0.065
          : 1;

      const totalCamScale = fitScale * cam.camScale * pulseBoost;
      const originX = cssW * 0.5;
      const originY = p.mode === "hero" ? cssH * 0.5 : cssH * 0.5;

      const rotRad = (cam.camRot * Math.PI) / 180;
      const cosCam = Math.cos(rotRad);
      const sinCam = Math.sin(rotRad);
      const tiltXRad =
        ((p.mode === "card" ? cam.camTiltX * 0.45 : cam.camTiltX) * Math.PI) / 180;
      const tiltYRad =
        ((p.mode === "card" ? cam.camTiltY * 0.45 : cam.camTiltY) * Math.PI) / 180;
      const cosTiltX = Math.cos(tiltXRad);
      const sinTiltX = Math.sin(tiltXRad);
      const cosTiltY = Math.cos(tiltYRad);
      const sinTiltY = Math.sin(tiltYRad);

      const stageAlpha = p.mode === "card" ? 1 : cam.stageOpacity;
      const fontEpoch = pll.fontReadyEpoch;

      const hasWhipStreak =
        p.mode !== "card" && !p.reducedMotion && cam.whipStretch > 0.015;
      const ghostLag = hasWhipStreak ? Math.min(7, cam.whipStretch * 80) : 0;

      for (const node of plan.words) {
        const vis = evaluateWhoopyWordVisual(
          node,
          renderPosMs,
          plan,
          cam.activeStopIndex,
          splitState,
          p.reducedMotion
        );
        if (!vis.visible || vis.opacity <= 0.01) continue;

        const vx = node.wx - cam.cx;
        const vy = node.wy - cam.cy;
        const rx = vx * cosCam - vy * sinCam;
        const ry = vx * sinCam + vy * cosCam;

        const zDepth = -ry * sinTiltX + rx * sinTiltY;
        const persp = 880 / Math.max(340, 880 - zDepth);
        const screenX = originX + rx * cosTiltY * persp * totalCamScale;
        const screenY = originY + ry * cosTiltX * persp * totalCamScale;

        const wordAngleRad = ((node.wRot + cam.camRot) * Math.PI) / 180;
        const baseScale = vis.scale * persp * totalCamScale;
        const stretchX = hasWhipStreak ? 1 + cam.whipStretch : 1;
        const stretchY = hasWhipStreak ? 1 - cam.whipStretch * 0.35 : 1;
        const condensedFactor = node.condensed ? 0.88 : 1;
        const skewTan =
          node.skewDeg !== 0 ? Math.tan((node.skewDeg * Math.PI) / 180) : 0;

        const fillColor = node.accent === "red" ? redAccent : textColor;
        const fontStr = `${node.italic ? "italic " : ""}900 ${node.fontPx}px ${FONT_STACK}`;
        const wordAlpha = vis.opacity * stageAlpha;
        const wordSpanMs = Math.max(160, node.endMs - node.startMs);

        const drawGlyphPass = (
          passOffsetX: number,
          passAlphaMult: number,
          drawCrispShadow: boolean
        ) => {
          ctx.save();
          ctx.translate(screenX + passOffsetX, screenY);
          ctx.rotate(wordAngleRad);
          ctx.scale(baseScale * condensedFactor * stretchX, baseScale * stretchY);
          if (skewTan !== 0) {
            ctx.transform(1, 0, skewTan, 1, 0, 0);
          }

          ctx.font = fontStr;
          ctx.textBaseline = "middle";

          const isSplitGate =
            node.index === plan!.splitWordIndex &&
            p.mode !== "card" &&
            !p.reducedMotion;

          if (isSplitGate) {
            const halfGap = (splitState.halfShiftPct / 100) * node.fontPx * 0.86;
            const clipBoxW = node.estWidthPx * 1.4;
            const clipBoxH = node.fontPx * 1.3;
            ctx.textAlign = "center";
            ctx.fillStyle = fillColor;
            ctx.globalAlpha = clampAlpha(wordAlpha * passAlphaMult);

            ctx.save();
            ctx.beginPath();
            ctx.rect(-clipBoxW, -clipBoxH - halfGap, clipBoxW * 2, clipBoxH);
            ctx.clip();
            ctx.fillText(node.text, 0, -halfGap);
            ctx.restore();

            ctx.save();
            ctx.beginPath();
            ctx.rect(-clipBoxW, halfGap, clipBoxW * 2, clipBoxH);
            ctx.clip();
            ctx.fillText(node.text, 0, halfGap);
            ctx.restore();
          } else if (
            node.motion === "type" &&
            !p.reducedMotion &&
            vis.elapsedMs < wordSpanMs * 0.96
          ) {
            // Kinetic-typography per-char staggered mask rise (`26ms/char` `easeOutExpo`)
            const charFrames = computeCharStaggerFrames(
              node.text,
              vis.elapsedMs,
              wordSpanMs,
              p.reducedMotion
            );
            const metrics = measureCharAdvances(
              ctx,
              `${fontEpoch}:${fontStr}`,
              node.text
            );
            ctx.textAlign = "left";
            // Masked baseline clip box sized dynamically to real measured width (never slices wide capitals)
            ctx.beginPath();
            ctx.rect(
              -metrics.totalWidth * 0.88,
              -node.fontPx * 0.66,
              metrics.totalWidth * 1.76,
              node.fontPx * 1.32
            );
            ctx.clip();

            let cursorX = -metrics.totalWidth * 0.5;
            const baseAlpha = wordAlpha * passAlphaMult;
            const riseAmp = node.fontPx * 0.28;

            for (let ci = 0; ci < charFrames.length; ci++) {
              const cf = charFrames[ci];
              const cw = metrics.charWidths[ci] ?? node.fontPx * 0.55;
              if (cf.opacity > 0.015) {
                const yOff = cf.riseFraction * riseAmp;
                if (drawCrispShadow && p.mode !== "card") {
                  ctx.fillStyle = "rgba(0, 0, 0, 0.36)";
                  ctx.globalAlpha = clampAlpha(baseAlpha * cf.opacity);
                  ctx.fillText(cf.char, cursorX, yOff + node.fontPx * 0.045);
                }
                ctx.fillStyle = fillColor;
                ctx.globalAlpha = clampAlpha(baseAlpha * cf.opacity);
                ctx.fillText(cf.char, cursorX, yOff);
              }
              cursorX += cw;
            }
          } else {
            ctx.textAlign = "center";
            const yShift = vis.tyPx * 0.65;
            // Masked baseline clip sized dynamically from ctx.measureText so wide letters never clip
            if (vis.revealClipFraction > 0.02 && p.mode !== "card") {
              const realW = ctx.measureText(node.text).width;
              const clipW = Math.max(node.estWidthPx, realW) * 0.96;
              const clipH = node.fontPx * 0.74;
              ctx.beginPath();
              ctx.rect(-clipW, -clipH, clipW * 2, clipH * 2);
              ctx.clip();
            }

            if (drawCrispShadow && p.mode !== "card") {
              ctx.fillStyle = "rgba(0, 0, 0, 0.36)";
              ctx.globalAlpha = clampAlpha(wordAlpha * passAlphaMult);
              ctx.fillText(node.text, 0, yShift + node.fontPx * 0.045);
            }
            ctx.fillStyle = fillColor;
            ctx.globalAlpha = clampAlpha(wordAlpha * passAlphaMult);
            ctx.fillText(node.text, 0, yShift);
          }

          ctx.restore();
        };

        if (hasWhipStreak && ghostLag > 0.6) {
          drawGlyphPass(-ghostLag, 0.22, false);
        }
        drawGlyphPass(0, 1, true);
      }

      if (!p.reducedMotion) {
        raf = requestAnimationFrame(drawFrame);
      }
    };

    raf = requestAnimationFrame(drawFrame);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [
    doc,
    mode,
    reducedMotion,
    autoPlayDemo,
    preferences.matchAlbumCover,
    preferences.lyricHighlightColor,
    preferences.lyricSizePercent,
  ]);

  return (
    <div
      ref={containerRef}
      aria-label={doc.lines[computeActiveFrame(doc, positionMs).lineIndex]?.text ?? ""}
      className={`lyric-stage style-whoopy-canvas mode-${mode}`}
    >
      <canvas ref={canvasRef} className="whoopy-stage-canvas" aria-hidden="true" />
    </div>
  );
};

function clampAlpha(v: number): number {
  return Math.max(0, Math.min(1, v));
}
