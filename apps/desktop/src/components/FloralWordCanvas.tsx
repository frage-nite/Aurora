import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  FloralPalette,
  WordGardenPlan,
  buildWordGarden,
  hashWordSeed,
  paintWordGarden,
} from "../utils/typeGardenEngine";

export const PLAYFAIR_FONT_STACK =
  '"Playfair Display", "Fraunces", "Bodoni Moda", Georgia, serif';

interface FloralWordCanvasProps {
  word: string;
  seedSalt: number;
  fontSizePx: number;
  ageMs: number;
  cutAgeMs: number | null;
  clockMs: number;
  pal: FloralPalette;
  reducedMotion?: boolean;
  density?: number;
  compactUpward?: boolean;
  isCard?: boolean;
  className?: string;
}

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;
const unitWidthCache = new Map<string, number>();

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
  ageMs,
  cutAgeMs,
  clockMs,
  pal,
  reducedMotion = false,
  density = 1,
  compactUpward = false,
  isCard = false,
  className = "",
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastPaintRef = useRef<{
    plan: WordGardenPlan | null;
    pxW: number;
    pxH: number;
    clock: number;
    boilIdx: number;
    palSig: string;
  }>({
    plan: null,
    pxW: 0,
    pxH: 0,
    clock: -1e9,
    boilIdx: -1,
    palSig: "",
  });

  const [fontEpoch, setFontEpoch] = useState(0);

  useEffect(() => {
    let active = true;
    if (typeof document !== "undefined" && document.fonts) {
      document.fonts
        .load(`700 48px ${PLAYFAIR_FONT_STACK}`)
        .then(() => {
          if (active) setFontEpoch((n) => n + 1);
        })
        .catch(() => {});
    }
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;

    const dpr = isCard
      ? 1
      : typeof window !== "undefined"
      ? Math.min(1.5, window.devicePixelRatio || 1)
      : 1;
    const pxW = Math.max(1, Math.round(canvasW * dpr));
    const pxH = Math.max(1, Math.round(canvasH * dpr));

    const prev = lastPaintRef.current;
    const mustRepaint =
      prev.plan !== plan ||
      prev.pxW !== pxW ||
      prev.pxH !== pxH ||
      prev.palSig !== palSig;

    const isActivelyBlooming =
      ageMs < 1350 || (cutAgeMs != null && cutAgeMs >= 0 && cutAgeMs < 900);
    const boilIdx = reducedMotion ? 0 : Math.floor(clockMs / 120);
    const minInterval = isCard ? 160 : isActivelyBlooming ? 16 : 48;
    const elapsedSincePaint = Math.abs(clockMs - prev.clock);

    if (
      !mustRepaint &&
      (reducedMotion || (elapsedSincePaint < minInterval && boilIdx === prev.boilIdx))
    ) {
      return;
    }

    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, canvasW, canvasH);

    paintWordGarden(g, plan, {
      originX: leftBleed,
      baselineY: topBleed + fontSizePx * 0.72,
      fontSizePx,
      fontCss: PLAYFAIR_FONT_STACK,
      ageMs,
      cutAgeMs,
      clockMs,
      reducedMotion,
      pal: {
        text: palText,
        flower: palFlower,
        line: palLine,
        stem: palStem,
        vein: palVein,
        accent: palFlower,
      },
    });

    lastPaintRef.current = {
      plan,
      pxW,
      pxH,
      clock: clockMs,
      boilIdx,
      palSig,
    };
  }, [
    plan,
    leftBleed,
    topBleed,
    canvasW,
    canvasH,
    fontSizePx,
    ageMs,
    cutAgeMs,
    clockMs,
    palText,
    palFlower,
    palLine,
    palStem,
    palVein,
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
        style={{
          position: "absolute",
          left: `${-leftBleed}px`,
          top: `${-topBleed}px`,
          width: `${canvasW}px`,
          height: `${canvasH}px`,
          pointerEvents: "none",
        }}
      />
    </span>
  );
};
