import React, { useEffect, useRef } from "react";
import bloomCornerBl from "../assets/bloom_corner_bl.png";
import { AudioFeatures } from "../types/aurora";
import {
  AsciiAmbientState,
  AsciiCornerRect,
  AsciiFlowerGrid,
  buildAsciiFlowerGridFromImage,
  createInitialAsciiAmbient,
  drawAnimatedAsciiCornerFlower,
  stepAndDrawAsciiAmbient,
} from "../utils/asciiFlowerEngine";

interface CornerBloomOverlayProps {
  mode: "screen-border" | "hero" | "card";
  reducedMotion?: boolean;
  beatPulse?: number;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

const FLOWER_BLEED_X = 18;
const FLOWER_BLEED_Y = 14;

const GRID_DENSITY_BY_MODE: Record<
  CornerBloomOverlayProps["mode"],
  { cols: number; rows: number }
> = {
  "screen-border": { cols: 132, rows: 42 },
  hero: { cols: 106, rows: 34 },
  card: { cols: 58, rows: 18 },
};

const gridCache = new Map<string, AsciiFlowerGrid>();

function getOrBuildGrid(
  img: HTMLImageElement,
  cols: number,
  rows: number
): AsciiFlowerGrid | null {
  const key = `${cols}x${rows}`;
  const cached = gridCache.get(key);
  if (
    cached &&
    cached.cells.length > 0 &&
    (!cached.bakedCanvas ||
      (cached.bakedCanvas.width > 0 && cached.bakedCanvas.height > 0))
  ) {
    return cached;
  }
  gridCache.delete(key);
  const built = buildAsciiFlowerGridFromImage(img, cols, rows);
  if (built && built.cells.length > 0) {
    gridCache.set(key, built);
    return built;
  }
  return null;
}

/**
 * Recreates the exact lavender rose & sage-leaf corner clusters in high-detail animated ASCII art
 * (directional contour strokes, density shading, breeze shimmer, drifting ASCII petals, and sparkles)
 * on bottom-left and top-right (rotated 180deg) bezel corners.
 */
export const CornerBloomOverlay: React.FC<CornerBloomOverlayProps> = ({
  mode,
  reducedMotion = false,
  beatPulse = 0,
  audioFeaturesRef,
}) => {
  const animateLive = !reducedMotion && (mode === "screen-border" || mode === "hero");

  const layerRef = useRef<HTMLDivElement | null>(null);
  const slotBlRef = useRef<HTMLDivElement | null>(null);
  const slotTrRef = useRef<HTMLDivElement | null>(null);
  const canvasBlRef = useRef<HTMLCanvasElement | null>(null);
  const canvasTrRef = useRef<HTMLCanvasElement | null>(null);
  const ambientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const beatPulseRef = useRef(0);
  beatPulseRef.current = reducedMotion ? 0 : Math.min(1, Math.max(0, beatPulse));
  const audioRef = useRef(audioFeaturesRef);
  audioRef.current = audioFeaturesRef;

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let flowerGrid: AsciiFlowerGrid | null = null;
    let ambientState: AsciiAmbientState | null = null;
    let layerW = 0;
    let layerH = 0;
    let blRect: AsciiCornerRect | null = null;
    let trRect: AsciiCornerRect | null = null;
    let canvasSizes = {
      blW: 0,
      blH: 0,
      trW: 0,
      trH: 0,
    };

    const density = GRID_DENSITY_BY_MODE[mode];

    const renderCorners = (timeSec: number, beat: number, staticFrame: boolean) => {
      if (!flowerGrid) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvasSizes.blW > 0) {
        const blCtx = canvasBlRef.current?.getContext("2d");
        if (blCtx) {
          blCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawAnimatedAsciiCornerFlower(
            blCtx,
            flowerGrid,
            canvasSizes.blW,
            canvasSizes.blH,
            FLOWER_BLEED_X,
            FLOWER_BLEED_Y,
            "bl",
            timeSec,
            beat,
            staticFrame
          );
        }
      }

      if (canvasSizes.trW > 0) {
        const trCtx = canvasTrRef.current?.getContext("2d");
        if (trCtx) {
          trCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawAnimatedAsciiCornerFlower(
            trCtx,
            flowerGrid,
            canvasSizes.trW,
            canvasSizes.trH,
            FLOWER_BLEED_X,
            FLOWER_BLEED_Y,
            "tr",
            timeSec,
            beat,
            staticFrame
          );
        }
      }
    };

    const syncGeometry = () => {
      const layer = layerRef.current;
      if (!layer) return;
      const lr = layer.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      layerW = Math.max(1, lr.width);
      layerH = Math.max(1, lr.height);

      const amb = ambientCanvasRef.current;
      if (amb && animateLive) {
        // DPR 1 on full-screen drifting ASCII dots cuts swapchain RAM by 4x
        const targetW = Math.max(1, Math.round(layerW));
        const targetH = Math.max(1, Math.round(layerH));
        if (amb.width !== targetW || amb.height !== targetH) {
          amb.width = targetW;
          amb.height = targetH;
        }
      }

      const measureRelative = (slot: HTMLDivElement | null): AsciiCornerRect | null => {
        if (!slot) return null;
        const r = slot.getBoundingClientRect();
        return {
          left: r.left - lr.left,
          top: r.top - lr.top,
          width: r.width,
          height: r.height,
        };
      };

      blRect = measureRelative(slotBlRef.current);
      trRect = measureRelative(slotTrRef.current);

      const sizeCanvas = (canvas: HTMLCanvasElement | null, rect: AsciiCornerRect | null) => {
        if (!canvas || !rect) return { w: 0, h: 0 };
        const cssW = Math.max(12, rect.width + FLOWER_BLEED_X);
        const cssH = Math.max(12, rect.height + FLOWER_BLEED_Y);
        const pxW = Math.round(cssW * dpr);
        const pxH = Math.round(cssH * dpr);
        if (canvas.width !== pxW || canvas.height !== pxH) {
          canvas.width = pxW;
          canvas.height = pxH;
        }
        return { w: cssW, h: cssH };
      };

      const blDim = sizeCanvas(canvasBlRef.current, blRect);
      const trDim = sizeCanvas(canvasTrRef.current, trRect);
      canvasSizes = { blW: blDim.w, blH: blDim.h, trW: trDim.w, trH: trDim.h };

      if (animateLive && !ambientState && blRect && trRect) {
        const count = mode === "screen-border" ? 22 : 12;
        ambientState = createInitialAsciiAmbient(blRect, trRect, layerW, layerH, count);
      }

      if (flowerGrid) {
        renderCorners(0, 0, !animateLive);
      }
    };

    const loadImg = () => {
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        flowerGrid = getOrBuildGrid(img, density.cols, density.rows);
        syncGeometry();
        // Always paint an immediate visible frame even in live mode (never stay blank if hidden on mount)
        renderCorners(0, 0, !animateLive);
      };
      img.onerror = () => {
        if (cancelled) return;
        flowerGrid = null;
      };
      img.src = bloomCornerBl;
      if (img.complete && img.naturalWidth > 0) {
        flowerGrid = getOrBuildGrid(img, density.cols, density.rows);
        syncGeometry();
        renderCorners(0, 0, !animateLive);
      }
    };

    syncGeometry();
    loadImg();

    const onVisibilityChange = () => {
      if (!document.hidden && !cancelled) {
        syncGeometry();
        renderCorners(0, beatPulseRef.current, !animateLive);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && layerRef.current) {
      observer = new ResizeObserver(() => syncGeometry());
      observer.observe(layerRef.current);
      if (slotBlRef.current) observer.observe(slotBlRef.current);
      if (slotTrRef.current) observer.observe(slotTrRef.current);
    }
    window.addEventListener("resize", syncGeometry);

    if (animateLive) {
      const startTime = performance.now();
      let prevTime = startTime;
      let lastDraw = 0;

      const tick = (now: number) => {
        if (cancelled) return;
        if (!document.hidden) {
          const dtSinceLast = now - lastDraw;
          // ~30fps keeps slow floral breeze & drifting petals silky while leaving GPU/main thread free for cursor dissolve
          if (lastDraw === 0 || dtSinceLast >= 32) {
            const dtSec = Math.min(0.06, Math.max(0.004, (now - prevTime) / 1000));
            prevTime = now;
            lastDraw = now;
            const timeSec = (now - startTime) / 1000;
            const liveAudio = audioRef.current?.current;
            const beat = reducedMotion
              ? 0
              : liveAudio
                ? liveAudio.active
                  ? Math.min(1, Math.max(0, liveAudio.beatPulse))
                  : 0
                : beatPulseRef.current;

            renderCorners(timeSec, beat, false);

            if (ambientState && layerW > 0) {
              const ambCtx = ambientCanvasRef.current?.getContext("2d") ?? null;
              if (ambCtx) {
                ambCtx.setTransform(1, 0, 0, 1, 0, 0);
              }
              stepAndDrawAsciiAmbient(
                ambCtx,
                ambientState,
                layerW,
                layerH,
                blRect,
                trRect,
                dtSec,
                timeSec,
                beat
              );
            }
          }
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("resize", syncGeometry);
      observer?.disconnect();
    };
  }, [animateLive, mode]);

  return (
    <div
      ref={layerRef}
      className={`bloom-corner-layer mode-${mode} ${
        animateLive ? "is-live-wallpaper is-ascii-bloom" : "is-ascii-bloom"
      } ${reducedMotion ? "reduced-motion" : ""}`}
      aria-hidden="true"
    >
      {animateLive && <canvas ref={ambientCanvasRef} className="bloom-ambient-petals" />}
      <div ref={slotBlRef} className="bloom-corner-slot slot-bl is-live-canvas">
        <canvas ref={canvasBlRef} className="bloom-corner-canvas corner-bl" />
      </div>
      <div ref={slotTrRef} className="bloom-corner-slot slot-tr is-live-canvas">
        <canvas ref={canvasTrRef} className="bloom-corner-canvas corner-tr" />
      </div>
    </div>
  );
};
