import React, { useEffect, useRef } from "react";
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
  advanceSmoothPlaybackClock,
  computeActiveFrame,
  resolveAnchoredTargetMs,
} from "../utils/wordSync";
import {
  GlyphRibbonPlan,
  VisualStageMode,
  buildGlyphRibbonPlan,
  computeGlyphTickerOffset,
  evaluateGlyphRibbonCamera,
  evaluateGlyphWordSlice,
} from "../utils/visualCascadeLayout";

interface VisualCascadeStageProps {
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: VisualStageMode;
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

interface WordSprite {
  canvas: HTMLCanvasElement;
  cssW: number;
  cssH: number;
}

const SHARED_GLYPH_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

const DEFAULT_GROTESK_STACK =
  '"Jost", "Montserrat", "Inter", -apple-system, BlinkMacSystemFont, sans-serif';
const MONO_STACK = '"JetBrains Mono", Consolas, monospace';

const SLICES_COUNT = 6;
const MAX_SPRITE_CACHE = 180;

/**
 * Hardware-accelerated native-VSync Skia 2D Canvas renderer for Glyph (`id: "visual"`).
 * Kinetic Bauhaus Ribbon & Chromatic Slice:
 * - Zero React per-frame state diffs, zero CSS clip-path/text-shadow repaints, zero ctx.shadowBlur
 * - Cached HiDPI offscreen word sprites with baked subpixel dark ink backing
 * - 6-strip horizontal shutter slice convergence + elastic velocity shear + chromatic prism hit
 * - Damped horizontal ribbon camera, Bauhaus focal brackets, and continuous background marquee ticker
 */
export const VisualCascadeStage: React.FC<VisualCascadeStageProps> = ({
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

  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs: positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
  });

  const sizeRef = useRef<{ cssW: number; cssH: number }>({
    cssW: mode === "card" ? 260 : 880,
    cssH: mode === "card" ? 112 : 300,
  });

  const fontEpochRef = useRef(0);
  const spriteCacheRef = useRef<Map<string, WordSprite>>(new Map());
  const planCacheRef = useRef<{ sig: string; plan: GlyphRibbonPlan | null }>({
    sig: "",
    plan: null,
  });
  const camRef = useRef({
    x: 0,
    bracketW: 120,
    lineKey: "",
    ariaLineKey: "",
    whisperCacheKey: "",
    whisperText: "",
    tickerCacheKey: "",
    tickerText: "",
    tickerLoopW: 240,
  });
  const paintOnceRef = useRef<(() => void) | null>(null);

  // Preload geometric grotesque + mono fonts cleanly
  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return;
    let alive = true;
    Promise.allSettled([
      document.fonts.load('700 48px "Jost"'),
      document.fonts.load('800 48px "Jost"'),
      document.fonts.load('500 14px "JetBrains Mono"'),
      document.fonts.ready,
    ]).then(() => {
      if (alive) {
        spriteCacheRef.current.clear();
        planCacheRef.current = { sig: "", plan: null };
        fontEpochRef.current += 1;
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  // Track canvas container dimensions via ResizeObserver (0 per-frame layout reads!)
  useEffect(() => {
    const targetEl = canvasRef.current ?? containerRef.current;
    if (!targetEl) return;

    const updateSize = () => {
      const rect = targetEl.getBoundingClientRect();
      if (rect.width > 4 && rect.height > 4) {
        sizeRef.current = { cssW: rect.width, cssH: rect.height };
        if (propsRef.current.reducedMotion) {
          paintOnceRef.current?.();
        }
      }
    };
    updateSize();

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateSize);
      ro.observe(targetEl);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  useEffect(() => {
    let raf = 0;
    let disposed = false;
    let lastPerf = 0;
    let lastCardPaintPerf = 0;

    const getOrBuildSprite = (
      text: string,
      fontSpec: string,
      fillColor: string,
      backingAlpha: number,
      dpr: number,
      fontEpoch: number
    ): WordSprite => {
      const key = `${fontEpoch}|${dpr}|${fontSpec}|${fillColor}|${backingAlpha}|${text}`;
      const cache = spriteCacheRef.current;
      const existing = cache.get(key);
      if (existing) return existing;

      const off = document.createElement("canvas");
      const octx = off.getContext("2d");
      if (!octx) {
        return { canvas: off, cssW: 10, cssH: 10 };
      }

      octx.font = fontSpec;
      const metrics = octx.measureText(text);
      const padX = 10;
      const padY = 10;
      const fontPx = parseFloat(fontSpec) || 36;
      const cssW = Math.ceil(Math.max(8, metrics.width) + padX * 2);
      const cssH = Math.ceil(fontPx * 1.35 + padY * 2);

      off.width = Math.max(2, Math.round(cssW * dpr));
      off.height = Math.max(2, Math.round(cssH * dpr));
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.font = fontSpec;
      octx.textAlign = "center";
      octx.textBaseline = "middle";

      const cx = cssW * 0.5;
      const cy = cssH * 0.5;

      // Crisp zero-blur dark ink backing so text stays legible on ANY desktop wallpaper
      if (backingAlpha > 0) {
        octx.fillStyle = `rgba(3, 6, 12, ${backingAlpha.toFixed(2)})`;
        octx.fillText(text, cx, cy + 1.6);
        octx.fillText(text, cx + 0.8, cy + 0.8);
      }

      octx.fillStyle = fillColor;
      octx.fillText(text, cx, cy);

      if (cache.size >= MAX_SPRITE_CACHE) {
        cache.clear();
      }
      const sprite = { canvas: off, cssW, cssH };
      cache.set(key, sprite);
      return sprite;
    };

    const drawFrame = (nowPerf: number) => {
      if (disposed) return;

      const p = propsRef.current;
      const canvas = canvasRef.current;
      if (!canvas) {
        raf = requestAnimationFrame(drawFrame);
        return;
      }

      // Throttle 5x2 card grid repaints to keep dashboard scrolling silky
      if (p.mode === "card" && !p.reducedMotion) {
        if (lastCardPaintPerf > 0 && nowPerf - lastCardPaintPerf < 70) {
          raf = requestAnimationFrame(drawFrame);
          return;
        }
        lastCardPaintPerf = nowPerf;
      }

      const dt = lastPerf === 0 ? 16.6667 : Math.min(48, Math.max(1, nowPerf - lastPerf));
      lastPerf = nowPerf;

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
        if (!p.reducedMotion) raf = requestAnimationFrame(drawFrame);
        return;
      }

      // 1. Synchronized monotonic playback clock
      let renderPosMs = p.positionMs;
      if (p.autoPlayDemo) {
        const cycleMs = Math.max(3400, p.doc.lines.length * 3400);
        renderPosMs = p.reducedMotion
          ? 1450
          : (nowPerf - SHARED_GLYPH_ORIGIN_PERF) % cycleMs;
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

      const frame = computeActiveFrame(p.doc, renderPosMs);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      if (frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0) {
        if (camRef.current.ariaLineKey !== "" && containerRef.current) {
          containerRef.current.setAttribute("aria-label", "");
          camRef.current.ariaLineKey = "";
        }
        if (!p.reducedMotion) {
          raf = requestAnimationFrame(drawFrame);
        }
        return;
      }

      const lineKey = `${p.doc.trackKey}::${frame.line?.id ?? `line-${frame.lineIndex}`}`;
      if (camRef.current.ariaLineKey !== lineKey && containerRef.current) {
        containerRef.current.setAttribute("aria-label", frame.line?.text ?? "");
        camRef.current.ariaLineKey = lineKey;
      }

      // 2. Resolve theme colors & typography scale
      const textColor = p.preferences.matchAlbumCover
        ? "#ffffff"
        : p.preferences.lyricTextColor || "#ffffff";
      const accentColor = p.preferences.matchAlbumCover
        ? p.mode === "hero" || p.mode === "card"
          ? "#38bdf8"
          : p.palette.accent || "#38bdf8"
        : p.preferences.lyricHighlightColor || p.palette.accent || "#38bdf8";
      const chromaSecondary = "#fb7185";

      const userFont =
        p.preferences.lyricFont && p.preferences.lyricFont !== "Segoe UI Variable"
          ? resolveFontFamily(p.preferences.lyricFont)
          : DEFAULT_GROTESK_STACK;

      const sizeScale =
        p.mode === "card"
          ? 1
          : Math.min(1.22, (p.preferences.lyricSizePercent || 100) / 100);
      const baseFontPx =
        p.mode === "card"
          ? Math.max(17, Math.min(25, Math.round(cssH * 0.22)))
          : Math.round(
              Math.max(30, Math.min(54, cssW * 0.056)) * sizeScale
            );

      const fontEpoch = fontEpochRef.current;
      const planSig = `${lineKey}|${baseFontPx}|${userFont}|${fontEpoch}|${p.mode}`;

      let plan = planCacheRef.current.plan;
      if (planCacheRef.current.sig !== planSig || !plan) {
        plan = buildGlyphRibbonPlan(
          lineKey,
          frame.words,
          baseFontPx,
          (upperText, isEmph) => {
            ctx.font = `${isEmph ? 800 : 700} ${baseFontPx}px ${userFont}`;
            return ctx.measureText(upperText).width;
          }
        );
        planCacheRef.current = { sig: planSig, plan };
      }

      if (plan.words.length === 0) {
        if (!p.reducedMotion) {
          raf = requestAnimationFrame(drawFrame);
        }
        return;
      }

      // 3. Evaluate horizontal ribbon camera + active word
      const camTarget = evaluateGlyphRibbonCamera(plan, renderPosMs);
      const cam = camRef.current;

      if (cam.lineKey !== lineKey) {
        cam.lineKey = lineKey;
        // Start slightly behind word 0 so the first word sweeps briskly into the crosshairs
        cam.x = p.reducedMotion || p.mode === "card"
          ? camTarget.targetX
          : camTarget.targetX - 36;
        cam.bracketW = (plan.words[camTarget.activeIndex]?.widthPx ?? 90) + 26;
      } else if (p.reducedMotion || p.mode === "card") {
        cam.x = camTarget.targetX;
      } else {
        const camAlpha = 1 - Math.exp(-dt / 54);
        cam.x += (camTarget.targetX - cam.x) * camAlpha;
      }

      const activeWord = plan.words[camTarget.activeIndex];
      const targetBracketW =
        (activeWord?.widthPx ?? 80) * 1.08 + (p.mode === "card" ? 10 : 18);
      if (p.reducedMotion || p.mode === "card") {
        cam.bracketW = targetBracketW;
      } else {
        const brAlpha = 1 - Math.exp(-dt / 42);
        cam.bracketW += (targetBracketW - cam.bracketW) * brAlpha;
      }

      const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
      const beatPulse =
        activeAudio.active && !p.reducedMotion ? activeAudio.beatPulse : 0;

      const centerX = cssW * 0.5;
      const centerY = p.mode === "card" ? cssH * 0.54 : cssH * 0.5;

      // 4. Architectural Horizon Rail, Playhead Tick & Context Whispers (Hero / Overlay only)
      if (p.mode !== "card") {
        const railY = Math.round(centerY - baseFontPx * 1.05);
        const railHalfW = Math.min(cssW * 0.4, 340);

        // Faint horizon rule
        ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
        ctx.fillRect(centerX - railHalfW, railY, railHalfW * 2, 1);

        // Progress segment on horizon rule
        ctx.fillStyle = accentColor;
        ctx.globalAlpha = 0.72;
        ctx.fillRect(
          centerX - railHalfW,
          railY,
          Math.max(6, railHalfW * 2 * camTarget.lineProgress),
          1.5
        );
        ctx.globalAlpha = 1;

        // Vertical center playhead tick
        ctx.fillStyle = accentColor;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(Math.round(centerX) - 0.5, railY - 5, 1.5, 10);
        ctx.globalAlpha = 1;

        // Tabular monospace index badge (left edge of rail)
        const counterText = `${String(camTarget.activeIndex + 1).padStart(2, "0")}/${String(
          plan.words.length
        ).padStart(2, "0")}`;
        ctx.font = `600 ${Math.max(10, Math.round(baseFontPx * 0.24))}px ${MONO_STACK}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = "rgba(255, 255, 255, 0.58)";
        ctx.fillText(counterText, centerX - railHalfW, railY - 6);

        // Previous line whisper (right-aligned above rail, cached per line)
        const prevLine = frame.prevLines[frame.prevLines.length - 1];
        if (prevLine?.text) {
          const whisperFontPx = Math.max(10, Math.round(baseFontPx * 0.25));
          ctx.font = `600 ${whisperFontPx}px ${userFont}`;
          ctx.textAlign = "right";
          ctx.fillStyle = "rgba(255, 255, 255, 0.44)";
          const wCacheKey = `${lineKey}|${whisperFontPx}|${Math.round(railHalfW)}|${userFont}`;
          if (cam.whisperCacheKey !== wCacheKey) {
            const maxWhisperW = railHalfW * 1.45;
            let whisper = prevLine.text.toUpperCase();
            if (ctx.measureText(whisper).width > maxWhisperW) {
              while (
                whisper.length > 4 &&
                ctx.measureText(`${whisper}…`).width > maxWhisperW
              ) {
                whisper = whisper.slice(0, -1);
              }
              whisper = `${whisper}…`;
            }
            cam.whisperCacheKey = wCacheKey;
            cam.whisperText = whisper;
          }
          ctx.fillText(cam.whisperText, centerX + railHalfW, railY - 6);
        }
      }

      // 5. Render Horizontal Kinetic Ribbon Words (using cached HiDPI offscreen sprites!)
      for (let i = 0; i < plan.words.length; i++) {
        const w = plan.words[i];
        const screenX = centerX + (w.worldX - cam.x);

        // Cull off-screen words cleanly
        if (screenX + w.widthPx < -40 || screenX - w.widthPx > cssW + 40) {
          continue;
        }

        const isActiveWord = i === camTarget.activeIndex;
        const vis = evaluateGlyphWordSlice(
          w,
          isActiveWord,
          renderPosMs,
          beatPulse,
          p.reducedMotion
        );

        if (vis.opacity <= 0.02) continue;

        // Soft edge fade near left/right viewport margins
        const edgeDist = Math.abs(screenX - centerX);
        const edgeFadeStart = cssW * 0.34;
        const edgeFadeSpan = Math.max(40, cssW * 0.14);
        const edgeFactor =
          edgeDist > edgeFadeStart
            ? Math.max(0.08, 1 - (edgeDist - edgeFadeStart) / edgeFadeSpan)
            : 1;

        const finalAlpha = vis.opacity * edgeFactor;
        const fontSpec = `${w.isEmphasis ? 800 : 700} ${baseFontPx}px ${userFont}`;
        const sprite = getOrBuildSprite(
          w.upperText,
          fontSpec,
          textColor,
          0.78,
          dpr,
          fontEpoch
        );

        ctx.save();
        ctx.translate(screenX, centerY);
        const sx = vis.scale * vis.scaleX;
        const sy = vis.scale * vis.scaleY;
        // Apply elastic stretch + kinetic velocity shear
        ctx.transform(sx, 0, vis.skewX * sy, sy, 0, 0);

        const halfW = sprite.cssW * 0.5;
        const halfH = sprite.cssH * 0.5;

        // Chromatic Prism Echoes on active word onset (~180ms)
        if (isActiveWord && vis.chromaSplitPx > 0.4 && p.mode !== "card") {
          const chromaAlpha = Math.min(0.5, (vis.chromaSplitPx / 12) * 0.48) * finalAlpha;
          const sprCyan = getOrBuildSprite(
            w.upperText,
            fontSpec,
            accentColor,
            0,
            dpr,
            fontEpoch
          );
          const sprCoral = getOrBuildSprite(
            w.upperText,
            fontSpec,
            chromaSecondary,
            0,
            dpr,
            fontEpoch
          );
          ctx.globalAlpha = chromaAlpha;
          ctx.drawImage(
            sprCyan.canvas,
            -halfW - vis.chromaSplitPx,
            -halfH,
            sprCyan.cssW,
            sprCyan.cssH
          );
          ctx.drawImage(
            sprCoral.canvas,
            -halfW + vis.chromaSplitPx,
            -halfH,
            sprCoral.cssW,
            sprCoral.cssH
          );
        }

        ctx.globalAlpha = finalAlpha;

        // 6-Strip Horizontal Kinetic Shutter / Audio Ripple
        const useSlices =
          isActiveWord &&
          !p.reducedMotion &&
          (vis.sliceSplitPx > 0.35 || vis.ripplePx > 0.15);

        if (useSlices) {
          const srcH = sprite.canvas.height / SLICES_COUNT;
          const dstH = sprite.cssH / SLICES_COUNT;
          for (let s = 0; s < SLICES_COUNT; s++) {
            const dir = s % 2 === 0 ? -1 : 1;
            const shutterOffset = dir * vis.sliceSplitPx;
            const rippleOffset =
              vis.ripplePx > 0.15
                ? Math.sin(nowPerf / 68 + s * 1.15) * vis.ripplePx
                : 0;
            ctx.drawImage(
              sprite.canvas,
              0,
              s * srcH,
              sprite.canvas.width,
              srcH,
              -halfW + shutterOffset + rippleOffset,
              -halfH + s * dstH,
              sprite.cssW,
              dstH + 0.35
            );
          }
        } else {
          ctx.drawImage(sprite.canvas, -halfW, -halfH, sprite.cssW, sprite.cssH);
        }

        ctx.restore();
      }

      // 6. Bauhaus Focal Crosshair Brackets hugging the centered active word
      const brHalfW = cam.bracketW * 0.5;
      const brHalfH = baseFontPx * (p.mode === "card" ? 0.62 : 0.68);
      const tickLen = p.mode === "card" ? 6 : 11;
      const strokeW = p.mode === "card" ? 1.6 : 2;

      ctx.strokeStyle = accentColor;
      ctx.lineWidth = strokeW;
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      // Left bracket [
      ctx.moveTo(centerX - brHalfW + tickLen, centerY - brHalfH);
      ctx.lineTo(centerX - brHalfW, centerY - brHalfH);
      ctx.lineTo(centerX - brHalfW, centerY + brHalfH);
      ctx.lineTo(centerX - brHalfW + tickLen, centerY + brHalfH);
      // Right bracket ]
      ctx.moveTo(centerX + brHalfW - tickLen, centerY - brHalfH);
      ctx.lineTo(centerX + brHalfW, centerY - brHalfH);
      ctx.lineTo(centerX + brHalfW, centerY + brHalfH);
      ctx.lineTo(centerX + brHalfW - tickLen, centerY + brHalfH);
      ctx.stroke();

      // Subtle center baseline accent bar under the active word
      const barW = Math.max(18, cam.bracketW * 0.36);
      ctx.fillStyle = accentColor;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(
        centerX - barW * 0.5,
        centerY + brHalfH - strokeW * 0.5,
        barW,
        strokeW
      );
      ctx.globalAlpha = 1;

      // 7. Continuous Background Kinetic Marquee Ticker (Hero / Overlay only)
      if (p.mode !== "card") {
        const nextLine = frame.nextLines[0];
        const tickerSource = (nextLine?.text || frame.line?.text || "").toUpperCase();
        if (tickerSource) {
          const tickerY = Math.round(centerY + baseFontPx * 1.18);
          const tickerFontPx = Math.max(10, Math.round(baseFontPx * 0.24));
          ctx.font = `600 ${tickerFontPx}px ${MONO_STACK}`;
          const tCacheKey = `${lineKey}|${tickerFontPx}|${tickerSource}`;
          if (cam.tickerCacheKey !== tCacheKey) {
            const formatted = `${tickerSource}   ·   `;
            cam.tickerCacheKey = tCacheKey;
            cam.tickerText = formatted;
            cam.tickerLoopW = Math.max(120, ctx.measureText(formatted).width);
          }
          const tickerText = cam.tickerText;
          const loopW = cam.tickerLoopW;
          const tickerTime = p.autoPlayDemo
            ? nowPerf - SHARED_GLYPH_ORIGIN_PERF
            : renderPosMs;
          const offset = computeGlyphTickerOffset(
            tickerTime,
            loopW,
            38,
            p.reducedMotion
          );

          ctx.save();
          ctx.beginPath();
          const clipHalfW = Math.min(cssW * 0.4, 340);
          ctx.rect(centerX - clipHalfW, tickerY - tickerFontPx, clipHalfW * 2, tickerFontPx * 2);
          ctx.clip();

          ctx.fillStyle = "rgba(255, 255, 255, 0.34)";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          const startX = centerX - clipHalfW + offset;
          const repeats = Math.ceil((clipHalfW * 2) / loopW) + 2;
          for (let r = 0; r < repeats; r++) {
            ctx.fillText(tickerText, startX + r * loopW, tickerY);
          }
          ctx.restore();
        }
      }

      if (!p.reducedMotion) {
        raf = requestAnimationFrame(drawFrame);
      }
    };

    paintOnceRef.current = () => drawFrame(performance.now());
    raf = requestAnimationFrame(drawFrame);
    return () => {
      disposed = true;
      paintOnceRef.current = null;
      cancelAnimationFrame(raf);
    };
  }, [mode, reducedMotion]);

  // Redraw single static frame on prop changes when reducedMotion is active
  useEffect(() => {
    if (reducedMotion) {
      paintOnceRef.current?.();
    }
  }, [
    reducedMotion,
    positionMs,
    doc,
    preferences.lyricFont,
    preferences.lyricTextColor,
    preferences.lyricHighlightColor,
    preferences.matchAlbumCover,
    preferences.lyricSizePercent,
  ]);

  return (
    <div
      ref={containerRef}
      aria-label=""
      className={`lyric-stage glyph-stage mode-${mode}`}
    >
      <canvas ref={canvasRef} className="glyph-canvas" aria-hidden="true" />
    </div>
  );
};
