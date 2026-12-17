import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  FloralPalette,
  WordGardenPlan,
  buildWordGarden,
  hashWordSeed,
  paintWordGarden,
  paintWordGardenTextLayer,
} from "../utils/typeGardenEngine";

export const PLAYFAIR_FONT_STACK =
  '"Playfair Display", "Fraunces", "Bodoni Moda", Georgia, serif';

export type FloralCanvasPainter = (renderPosMs: number, nowPerf: number) => void;

interface FloralWordCanvasProps {
  word: string;
  seedSalt: number;
  fontSizePx: number;
  startMs: number;
  endMs: number;
  /** Fallback static age for standalone / card usage. */
  ageMs?: number;
  cutAgeMs?: number | null;
  clockMs?: number;
  pal: FloralPalette;
  reducedMotion?: boolean;
  density?: number;
  compactUpward?: boolean;
  isCard?: boolean;
  className?: string;
  /** Registration hook used by FloralStage so one RAF drives all canvases with 0 React renders. */
  painterKey?: string;
  registerPainter?: (key: string, fn: FloralCanvasPainter | null) => void;
}

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;
const unitWidthCache = new Map<string, number>();
let playfairLoaded = false;
let playfairLoadPromise: Promise<void> | null = null;

function ensurePlayfairLoaded(): Promise<void> | null {
  if (playfairLoaded || typeof document === "undefined" || !document.fonts) {
    return null;
  }
  if (!playfairLoadPromise) {
    playfairLoadPromise = document.fonts
      .load(`700 48px ${PLAYFAIR_FONT_STACK}`)
      .then(() => {
        playfairLoaded = true;
      })
      .catch(() => {
        playfairLoaded = true;
      });
  }
  return playfairLoadPromise;
}

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!sharedMeasureCtx) {
    const canvas = document.createElement("canvas");
    sharedMeasureCtx = canvas.getContext("2d");
  }
  return sharedMeasureCtx;
}

function measureUnitWidths(word: string, fontEpoch: number): number[] {
  const ctx = getMeasureCtx();
  const chars = Array.from(word);
  if (!ctx) {
    return chars.map((ch) =>
      /[iljtfrI1.,'!]/.test(ch) ? 0.34 : /[mwWM]/.test(ch) ? 0.84 : 0.58
    );
  }
  let dirtyFont = false;
  return chars.map((ch) => {
    const key = `${fontEpoch}:${ch}`;
    const cached = unitWidthCache.get(key);
    if (cached != null) return cached;
    if (!dirtyFont) {
      ctx.font = `700 100px ${PLAYFAIR_FONT_STACK}`;
      dirtyFont = true;
    }
    const w = Math.max(0.24, ctx.measureText(ch).width / 100);
    if (unitWidthCache.size > 400) unitWidthCache.clear();
    unitWidthCache.set(key, w);
    return w;
  });
}

export const FloralWordCanvas: React.FC<FloralWordCanvasProps> = ({
  word,
  seedSalt,
  fontSizePx,
  startMs,
  endMs,
  ageMs: staticAgeMs,
  cutAgeMs: staticCutAgeMs,
  clockMs: staticClockMs = 0,
  pal,
  reducedMotion = false,
  density = 1,
  compactUpward = false,
  isCard = false,
  className = "",
  painterKey,
  registerPainter,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textCacheRef = useRef<{
    canvas: HTMLCanvasElement | null;
    plan: WordGardenPlan | null;
    pxW: number;
    pxH: number;
    textCol: string;
  }>({ canvas: null, plan: null, pxW: 0, pxH: 0, textCol: "" });

  const lastPaintRef = useRef<{
    plan: WordGardenPlan | null;
    pxW: number;
    pxH: number;
    clock: number;
    settled: boolean;
    palSig: string;
  }>({
    plan: null,
    pxW: 0,
    pxH: 0,
    clock: -1e9,
    settled: false,
    palSig: "",
  });

  const [fontEpoch, setFontEpoch] = useState(() => (playfairLoaded ? 1 : 0));

  useEffect(() => {
    const p = ensurePlayfairLoaded();
    if (!p) return;
    let active = true;
    p.then(() => {
      if (active) setFontEpoch((n) => n + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  const { plan, boxWidth, boxHeight, leftBleed, topBleed, canvasW, canvasH } =
    useMemo(() => {
      const unitWidths = measureUnitWidths(word, fontEpoch);
      const seed = hashWordSeed(word, seedSalt);
      const built = buildWordGarden(word, unitWidths, seed, density, {
        compactUpward,
      });

      const S = Math.max(12, fontSizePx);
      const bw = Math.max(16, Math.ceil(built.totalWidthUnit * S));
      const bh = Math.max(16, Math.ceil(S * 0.88));
      const lb = Math.max(10, Math.ceil(-built.bounds.minX * S) + 8);
      const rb = Math.max(
        10,
        Math.ceil((built.bounds.maxX - built.totalWidthUnit) * S) + 8
      );
      const tb = Math.max(12, Math.ceil((-built.bounds.minY - 0.72) * S) + 10);
      const bb = Math.max(8, Math.ceil((built.bounds.maxY - 0.14) * S) + 8);

      return {
        plan: built,
        boxWidth: bw,
        boxHeight: bh,
        leftBleed: lb,
        topBleed: tb,
        canvasW: bw + lb + rb,
        canvasH: bh + tb + bb,
      };
    }, [word, seedSalt, fontSizePx, density, compactUpward, fontEpoch]);

  const palText = pal.text;
  const palFlower = pal.flower;
  const palLine = pal.line;
  const palStem = pal.stem;
  const palVein = pal.vein;
  const palSig = `${palText}|${palFlower}|${palLine}|${palStem}|${palVein}`;

  const paintParamsRef = useRef({
    plan,
    leftBleed,
    topBleed,
    canvasW,
    canvasH,
    fontSizePx,
    startMs,
    endMs,
    palText,
    palFlower,
    palLine,
    palStem,
    palVein,
    palSig,
    reducedMotion,
    isCard,
    seedSalt,
  });
  paintParamsRef.current = {
    plan,
    leftBleed,
    topBleed,
    canvasW,
    canvasH,
    fontSizePx,
    startMs,
    endMs,
    palText,
    palFlower,
    palLine,
    palStem,
    palVein,
    palSig,
    reducedMotion,
    isCard,
    seedSalt,
  };

  const paintAtPos = (
    curClockMs: number,
    explicitAgeMs?: number,
    explicitCutAgeMs?: number | null
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;

    const p = paintParamsRef.current;
    const ageMs =
      explicitAgeMs != null ? explicitAgeMs : Math.max(90, curClockMs - p.startMs);
    const cutAgeMs =
      explicitCutAgeMs !== undefined
        ? explicitCutAgeMs
        : curClockMs >= p.endMs
          ? Math.max(0, curClockMs - p.endMs)
          : null;

    // Pure GPU compositor breeze after botanical bloom completes (zero canvas redraws once settled)
    const isActivelyBlooming =
      !p.reducedMotion &&
      !p.isCard &&
      (ageMs < 1150 || (cutAgeMs != null && cutAgeMs >= 0 && cutAgeMs < 650));
    const isSettled = !isActivelyBlooming && !p.isCard;

    if (!p.reducedMotion && !p.isCard) {
      const swayPhase = curClockMs / 1200 + (p.seedSalt % 19) * 0.45;
      const dx = Math.sin(swayPhase) * 1.15;
      const dy = Math.cos(swayPhase * 0.85) * 0.7;
      const deg = Math.sin(swayPhase * 0.72) * 0.45;
      canvas.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(
        2
      )}px, 0) rotate(${deg.toFixed(3)}deg)`;
    } else if (canvas.style.transform) {
      canvas.style.transform = "";
    }

    const dpr = p.isCard
      ? 1
      : typeof window !== "undefined"
        ? Math.min(1.25, window.devicePixelRatio || 1)
        : 1;
    const pxW = Math.max(1, Math.round(p.canvasW * dpr));
    const pxH = Math.max(1, Math.round(p.canvasH * dpr));

    const prev = lastPaintRef.current;
    const mustRepaint =
      prev.plan !== p.plan ||
      prev.pxW !== pxW ||
      prev.pxH !== pxH ||
      prev.palSig !== p.palSig;

    if (!mustRepaint) {
      if (p.reducedMotion || p.isCard) return;
      if (isSettled && prev.settled) return;
    }

    // Bake static serif text + shadow once per (plan, dimensions, textColor)
    let tc = textCacheRef.current;
    if (
      typeof document !== "undefined" &&
      (!tc.canvas ||
        tc.plan !== p.plan ||
        tc.pxW !== pxW ||
        tc.pxH !== pxH ||
        tc.textCol !== p.palText)
    ) {
      const textCanvas = tc.canvas ?? document.createElement("canvas");
      if (textCanvas.width !== pxW || textCanvas.height !== pxH) {
        textCanvas.width = pxW;
        textCanvas.height = pxH;
      }
      const tg = textCanvas.getContext("2d");
      if (tg) {
        tg.setTransform(dpr, 0, 0, dpr, 0, 0);
        tg.clearRect(0, 0, p.canvasW, p.canvasH);
        paintWordGardenTextLayer(
          tg,
          p.plan,
          p.leftBleed,
          p.topBleed + p.fontSizePx * 0.72,
          p.fontSizePx,
          PLAYFAIR_FONT_STACK,
          p.palText
        );
      }
      tc = {
        canvas: textCanvas,
        plan: p.plan,
        pxW,
        pxH,
        textCol: p.palText,
      };
      textCacheRef.current = tc;
    }

    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, p.canvasW, p.canvasH);

    paintWordGarden(g, p.plan, {
      originX: p.leftBleed,
      baselineY: p.topBleed + p.fontSizePx * 0.72,
      fontSizePx: p.fontSizePx,
      fontCss: PLAYFAIR_FONT_STACK,
      ageMs,
      cutAgeMs,
      clockMs: curClockMs,
      reducedMotion: p.reducedMotion,
      skipSway: isSettled,
      textLayerCanvas: tc.canvas,
      textLayerCssW: p.canvasW,
      textLayerCssH: p.canvasH,
      pal: {
        text: p.palText,
        flower: p.palFlower,
        line: p.palLine,
        stem: p.palStem,
        vein: p.palVein,
        accent: p.palFlower,
      },
    });

    lastPaintRef.current = {
      plan: p.plan,
      pxW,
      pxH,
      clock: curClockMs,
      settled: isSettled,
      palSig: p.palSig,
    };
  };

  // Register imperative VSync painter with FloralStage when mounted inside live/hero/card stage
  useLayoutEffect(() => {
    if (!registerPainter || !painterKey) return;
    const fn: FloralCanvasPainter = (renderPosMs) => {
      paintAtPos(renderPosMs);
    };
    registerPainter(painterKey, fn);
    return () => registerPainter(painterKey, null);
  }, [registerPainter, painterKey, plan, palSig, isCard, reducedMotion]);

  // Repaint cleanly when standalone/static props change (skip when driven by FloralStage)
  useEffect(() => {
    if (registerPainter && painterKey) return;
    paintAtPos(staticClockMs, staticAgeMs, staticCutAgeMs);
  }, [
    registerPainter,
    painterKey,
    plan,
    leftBleed,
    topBleed,
    canvasW,
    canvasH,
    fontSizePx,
    staticAgeMs,
    staticCutAgeMs,
    staticClockMs,
    palSig,
    reducedMotion,
    isCard,
  ]);

  return (
    <span
      className={`floral-word-box ${className}`}
      style={{ width: `${boxWidth}px`, height: `${boxHeight}px` }}
    >
      <canvas
        ref={canvasRef}
        className="floral-word-canvas"
        style={{
          position: "absolute",
          left: `${-leftBleed}px`,
          top: `${-topBleed}px`,
          width: `${canvasW}px`,
          height: `${canvasH}px`,
          pointerEvents: "none",
          willChange: "transform",
        }}
      />
    </span>
  );
};
