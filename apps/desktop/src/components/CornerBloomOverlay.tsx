import React, { useEffect, useRef } from "react";
import bloomCornerBl from "../assets/bloom_corner_bl.png";
import {
  AmbientSakuraState,
  CornerBoxRect,
  createInitialAmbientSakura,
  drawWavingCornerFlower,
  stepAndDrawAmbientSakura,
} from "../utils/sakuraLiveMotion";

interface CornerBloomOverlayProps {
  mode: "screen-border" | "hero" | "card";
  reducedMotion?: boolean;
  beatPulse?: number;
}

const FLOWER_BLEED_X = 18;
const FLOWER_BLEED_Y = 14;

/**
 * Renders the background-removed sakura floral clusters exclusively on two diagonal
 * corners (left-bottom and right-upper, rotated 180deg), animated like a live
 * wallpaper in hero/border views and static crisp cutouts in cards/reduced-motion.
 */
export const CornerBloomOverlay: React.FC<CornerBloomOverlayProps> = ({
  mode,
  reducedMotion = false,
  beatPulse = 0,
}) => {
  const animateLive = !reducedMotion && (mode === "screen-border" || mode === "hero");
  const beatScale = reducedMotion ? 1 : 1 + Math.min(1, Math.max(0, beatPulse)) * 0.032;

  const layerRef = useRef<HTMLDivElement | null>(null);
  const slotBlRef = useRef<HTMLDivElement | null>(null);
  const slotTrRef = useRef<HTMLDivElement | null>(null);
  const canvasBlRef = useRef<HTMLCanvasElement | null>(null);
  const canvasTrRef = useRef<HTMLCanvasElement | null>(null);
  const ambientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const beatPulseRef = useRef(0);
  beatPulseRef.current = reducedMotion ? 0 : Math.min(1, Math.max(0, beatPulse));

  useEffect(() => {
    if (!animateLive) {
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let flowerImg: HTMLImageElement | null = null;
    let ambientState: AmbientSakuraState | null = null;
    let layerW = 0;
    let layerH = 0;
    let blRect: CornerBoxRect | null = null;
    let trRect: CornerBoxRect | null = null;
    let canvasSizes = {
      blW: 0,
      blH: 0,
      trW: 0,
      trH: 0,
    };

    const syncGeometry = () => {
      const layer = layerRef.current;
      if (!layer) return;
      const lr = layer.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      layerW = Math.max(1, lr.width);
      layerH = Math.max(1, lr.height);

      const amb = ambientCanvasRef.current;
      if (amb) {
        const targetW = Math.max(1, Math.round(layerW * dpr));
        const targetH = Math.max(1, Math.round(layerH * dpr));
        if (amb.width !== targetW || amb.height !== targetH) {
          amb.width = targetW;
          amb.height = targetH;
        }
      }

      const measureRelative = (slot: HTMLDivElement | null): CornerBoxRect | null => {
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

      const sizeCanvas = (canvas: HTMLCanvasElement | null, rect: CornerBoxRect | null) => {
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

      if (!ambientState && blRect && trRect) {
        const count = mode === "screen-border" ? 18 : 10;
        ambientState = createInitialAmbientSakura(blRect, trRect, layerW, layerH, count);
      }
    };

    const startTime = performance.now();
    let prevTime = startTime;
    let lastDraw = 0;

    const tick = (now: number) => {
      if (cancelled) return;
      const dtSinceLast = now - lastDraw;
      if (lastDraw === 0 || dtSinceLast >= 14.5) {
        const dtSec = Math.min(0.05, Math.max(0.004, (now - prevTime) / 1000));
        prevTime = now;
        lastDraw = now;
        const timeSec = (now - startTime) / 1000;
        const beat = beatPulseRef.current;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        if (flowerImg && canvasSizes.blW > 0) {
          const blCtx = canvasBlRef.current?.getContext("2d");
          if (blCtx) {
            blCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            drawWavingCornerFlower(
              blCtx,
              flowerImg,
              canvasSizes.blW,
              canvasSizes.blH,
              FLOWER_BLEED_X,
              FLOWER_BLEED_Y,
              "bl",
              timeSec,
              beat
            );
          }
        }

        if (flowerImg && canvasSizes.trW > 0) {
          const trCtx = canvasTrRef.current?.getContext("2d");
          if (trCtx) {
            trCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            drawWavingCornerFlower(
              trCtx,
              flowerImg,
              canvasSizes.trW,
              canvasSizes.trH,
              FLOWER_BLEED_X,
              FLOWER_BLEED_Y,
              "tr",
              timeSec,
              beat
            );
          }
        }

        if (ambientState && layerW > 0) {
          const ambCtx = ambientCanvasRef.current?.getContext("2d") ?? null;
          if (ambCtx) {
            ambCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          }
          stepAndDrawAmbientSakura(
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
      rafId = requestAnimationFrame(tick);
    };

    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      flowerImg = img;
      syncGeometry();
    };
    img.src = bloomCornerBl;
    if (img.complete && img.naturalWidth > 0) {
      flowerImg = img;
    }

    syncGeometry();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && layerRef.current) {
      observer = new ResizeObserver(() => syncGeometry());
      observer.observe(layerRef.current);
      if (slotBlRef.current) observer.observe(slotBlRef.current);
      if (slotTrRef.current) observer.observe(slotTrRef.current);
    }
    window.addEventListener("resize", syncGeometry);

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncGeometry);
      observer?.disconnect();
    };
  }, [animateLive, mode]);

  if (!animateLive) {
    return (
      <div
        ref={layerRef}
        className={`bloom-corner-layer mode-${mode} ${reducedMotion ? "reduced-motion" : ""}`}
        aria-hidden="true"
        style={{ "--bloom-beat-scale": beatScale } as React.CSSProperties}
      >
        <div ref={slotBlRef} className="bloom-corner-slot slot-bl">
          <img
            src={bloomCornerBl}
            alt=""
            draggable={false}
            className="bloom-corner-img"
          />
        </div>
        <div ref={slotTrRef} className="bloom-corner-slot slot-tr">
          <img
            src={bloomCornerBl}
            alt=""
            draggable={false}
            className="bloom-corner-img is-rotated-180"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      ref={layerRef}
      className={`bloom-corner-layer mode-${mode} is-live-wallpaper`}
      aria-hidden="true"
    >
      <canvas ref={ambientCanvasRef} className="bloom-ambient-petals" />
      <div ref={slotBlRef} className="bloom-corner-slot slot-bl is-live-canvas">
        <canvas ref={canvasBlRef} className="bloom-corner-canvas corner-bl" />
      </div>
      <div ref={slotTrRef} className="bloom-corner-slot slot-tr is-live-canvas">
        <canvas ref={canvasTrRef} className="bloom-corner-canvas corner-tr" />
      </div>
    </div>
  );
};
