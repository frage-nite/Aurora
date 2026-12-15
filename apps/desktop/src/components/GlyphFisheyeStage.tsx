import React, { useCallback, useEffect, useRef, useState } from "react";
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
  resolveAnchoredTargetMs,
} from "../utils/wordSync";
import {
  GlyphLensFrameState,
  GlyphStageMode,
  computeGlyphLensState,
  evaluateFisheyeWarp,
} from "../utils/glyphFisheyeMath";

interface GlyphFisheyeStageProps {
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: GlyphStageMode;
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

const SHARED_GLYPH_FISHEYE_ORIGIN =
  typeof performance !== "undefined" ? performance.now() : 0;

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_resolution;
uniform vec2 u_lensRadiusPx;
uniform float u_strength;
uniform float u_centerFactor;
uniform float u_chroma;
varying vec2 v_uv;

vec4 sampleSrc(vec2 uv) {
  if (uv.x <= 0.001 || uv.x >= 0.999 || uv.y <= 0.001 || uv.y >= 0.999) {
    return vec4(0.0);
  }
  return texture2D(u_tex, uv);
}

void main() {
  vec2 px = (v_uv - 0.5) * u_resolution;
  vec2 p = px / u_lensRadiusPx;
  float r = length(p);

  if (r >= 1.04) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float scale = (r < 0.0001)
    ? u_centerFactor
    : u_centerFactor + u_strength * pow(r, 1.85);

  vec2 q = p * scale;
  vec2 dir = (r > 0.0001) ? (p / r) : vec2(0.0);
  float fringe = u_chroma * pow(clamp(r, 0.0, 1.0), 2.2);

  vec2 uvBase = (q * u_lensRadiusPx) / u_resolution + 0.5;
  vec2 uvR = ((q + dir * fringe) * u_lensRadiusPx) / u_resolution + 0.5;
  vec2 uvB = ((q - dir * fringe) * u_lensRadiusPx) / u_resolution + 0.5;

  vec4 cG = sampleSrc(uvBase);
  vec4 cR = sampleSrc(uvR);
  vec4 cB = sampleSrc(uvB);

  float rimFade = 1.0 - smoothstep(0.72, 1.02, r);
  float yPoleFade = 1.0 - smoothstep(0.74, 0.99, abs(v_uv.y * 2.0 - 1.0));
  float vignette = rimFade * yPoleFade;

  float outA = max(cG.a, max(cR.a, cB.a) * 0.65) * vignette;
  if (outA < 0.003) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float rimMix = 0.35 * step(0.45, r);
  vec3 col = vec3(
    mix(cG.r, cR.r, rimMix),
    cG.g,
    mix(cG.b, cB.b, rimMix)
  );
  gl_FragColor = vec4(col * vignette, outA);
}
`;

interface GlPipeline {
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  tex: WebGLTexture;
  vbo: WebGLBuffer;
  aPos: number;
  uTex: WebGLUniformLocation | null;
  uRes: WebGLUniformLocation | null;
  uLensRadiusPx: WebGLUniformLocation | null;
  uStrength: WebGLUniformLocation | null;
  uCenterFactor: WebGLUniformLocation | null;
  uChroma: WebGLUniformLocation | null;
}

function initWebGlPipeline(canvas: HTMLCanvasElement): GlPipeline | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  const compile = (type: number, src: string): WebGLShader | null => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };

  const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) return null;

  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const vbo = gl.createBuffer();
  const tex = gl.createTexture();
  if (!vbo || !tex) {
    gl.deleteProgram(program);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );

  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  return {
    gl,
    program,
    tex,
    vbo,
    aPos: gl.getAttribLocation(program, "a_pos"),
    uTex: gl.getUniformLocation(program, "u_tex"),
    uRes: gl.getUniformLocation(program, "u_resolution"),
    uLensRadiusPx: gl.getUniformLocation(program, "u_lensRadiusPx"),
    uStrength: gl.getUniformLocation(program, "u_strength"),
    uCenterFactor: gl.getUniformLocation(program, "u_centerFactor"),
    uChroma: gl.getUniformLocation(program, "u_chroma"),
  };
}

function drawFlatWordRow(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  fontPx: number,
  fontWeight: number,
  fontFamily: string,
  cutoutAlpha: number,
  tiltRad: number,
  textColor: string,
  highlightBg: string,
  highlightText: string,
  opacity: number
) {
  if (opacity <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(centerX, centerY);
  // Subtle dynamic oblique slant matching Verci Fisheye without emojis/icons
  ctx.transform(1, 0, -0.1, 1, 0, 0);
  if (tiltRad !== 0) {
    ctx.rotate(tiltRad);
  }
  ctx.font = `${fontWeight} ${fontPx}px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const metrics = ctx.measureText(text);
  const w = metrics.width;
  const h = fontPx * 0.92;

  if (cutoutAlpha > 0.01) {
    const padX = fontPx * 0.14;
    const padY = fontPx * 0.03;
    ctx.save();
    ctx.globalAlpha = opacity * cutoutAlpha;
    ctx.fillStyle = highlightBg;
    ctx.fillRect(-w / 2 - padX, -h / 2 - padY, w + padX * 2, h + padY * 2);
    ctx.fillStyle = highlightText;
    ctx.fillText(text, 0, fontPx * 0.02);
    ctx.restore();
  }

  if (cutoutAlpha < 0.99) {
    ctx.save();
    ctx.globalAlpha = opacity * (1 - cutoutAlpha);
    ctx.fillStyle = textColor;
    ctx.fillText(text, 0, fontPx * 0.02);
    ctx.restore();
  }

  ctx.restore();
}

function renderSourceFlatStrip(
  srcCanvas: HTMLCanvasElement,
  state: GlyphLensFrameState,
  cssW: number,
  cssH: number,
  dpr: number,
  fontFamily: string,
  sizeScale: number,
  mode: GlyphStageMode,
  textColor: string,
  highlightBg: string,
  highlightText: string,
  smearStretchX: number
) {
  const pxW = Math.max(64, Math.round(cssW * dpr));
  const pxH = Math.max(64, Math.round(cssH * dpr));
  if (srcCanvas.width !== pxW || srcCanvas.height !== pxH) {
    srcCanvas.width = pxW;
    srcCanvas.height = pxH;
  }

  const ctx = srcCanvas.getContext("2d");
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pxW, pxH);
  if (state.hidden) return;

  ctx.scale(dpr, dpr);
  const cx = cssW * 0.5;
  const cy = cssH * 0.5;

  const baseFontPx =
    mode === "card"
      ? Math.min(34, cssH * 0.19)
      : mode === "hero"
        ? Math.min(64, Math.max(40, cssH * 0.145)) * Math.min(sizeScale, 1.18)
        : Math.min(72, Math.max(44, cssH * 0.165)) * sizeScale;

  const rowStepPx = baseFontPx * 1.18;
  const maxWidthPx = cssW * 0.72;

  const fitFontPx = (text: string): number => {
    ctx.font = `700 ${baseFontPx}px ${fontFamily}`;
    const measured = ctx.measureText(text).width;
    if (measured <= maxWidthPx || measured <= 1) return baseFontPx;
    return Math.max(16, baseFontPx * (maxWidthPx / measured));
  };

  if (state.lineEnterProgress < 0.99 && state.prevLineWords.length > 0) {
    const t = state.lineEnterProgress;
    const prevFade = Math.max(0, 1 - t * 1.35);
    if (prevFade > 0.01) {
      const prevText =
        state.prevLineWords[state.prevActiveWordIndex] ??
        state.prevLineWords[state.prevLineWords.length - 1];
      if (prevText) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1 + t * 0.22, 1);
        ctx.translate(-cx, -cy);
        drawFlatWordRow(
          ctx,
          prevText,
          cx,
          cy,
          fitFontPx(prevText),
          700,
          fontFamily,
          0,
          0,
          textColor,
          highlightBg,
          highlightText,
          prevFade * 0.78
        );
        ctx.restore();
      }
    }
  }

  ctx.save();
  if (smearStretchX !== 1) {
    ctx.translate(cx, cy);
    ctx.scale(smearStretchX, 1);
    ctx.translate(-cx, -cy);
  }

  const tiltPattern = [-0.032, 0.028, -0.024, 0.034, -0.026, 0.022];

  for (const row of state.visibleWords) {
    const y = cy + row.slotDelta * rowStepPx;
    const dist = Math.abs(row.slotDelta);
    const alpha =
      dist <= 0.6
        ? 1
        : dist <= 1.25
          ? 0.92 - (dist - 0.6) * 0.14
          : Math.max(0, 0.82 - (dist - 1.25) * 0.95);

    const fontPx = fitFontPx(row.text);
    const tiltRad = row.isCutout ? tiltPattern[row.index % tiltPattern.length] : 0;

    drawFlatWordRow(
      ctx,
      row.text,
      cx,
      y,
      fontPx,
      row.fontWeight,
      fontFamily,
      row.cutoutAlpha,
      tiltRad,
      textColor,
      highlightBg,
      highlightText,
      alpha * row.opacityScale * state.lineEnterProgress
    );
  }
  ctx.restore();
}

function render2dFisheyeFallback(
  dstCanvas: HTMLCanvasElement,
  srcCanvas: HTMLCanvasElement,
  cssW: number,
  cssH: number,
  dpr: number
) {
  const ctx = dstCanvas.getContext("2d");
  if (!ctx) return;
  const pxW = Math.round(cssW * dpr);
  const pxH = Math.round(cssH * dpr);
  if (dstCanvas.width !== pxW || dstCanvas.height !== pxH) {
    dstCanvas.width = pxW;
    dstCanvas.height = pxH;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pxW, pxH);

  const strips = 48;
  const stripH = pxH / strips;
  const ry = pxH * 0.56;

  for (let i = 0; i < strips; i++) {
    const dstY = i * stripH;
    const centerY = dstY + stripH * 0.5;
    const ny = (centerY - pxH * 0.5) / ry;
    const warp = evaluateFisheyeWarp(0, ny, 0.92, 0.54);
    const srcCenterY = pxH * 0.5 + warp.sy * ry;
    const srcSliceW = pxW / Math.max(0.54, warp.radialScale);
    const srcX = (pxW - srcSliceW) * 0.5;
    if (warp.apertureAlpha <= 0.02 || srcCenterY < 0 || srcCenterY >= pxH) continue;
    ctx.save();
    ctx.globalAlpha = warp.apertureAlpha;
    ctx.drawImage(
      srcCanvas,
      Math.max(0, srcX),
      Math.max(0, srcCenterY - (stripH * warp.radialScale) * 0.5),
      Math.min(pxW, srcSliceW),
      Math.max(1, stripH * warp.radialScale),
      0,
      dstY,
      pxW,
      stripH + 1
    );
    ctx.restore();
  }
}

/**
 * Hardware-accelerated WebGL Optical Fisheye Stage for Glyph (`id: "visual"`).
 * Renders Whoopy-style iconless 3-word rolling cutout typography onto an offscreen canvas
 * and passes it through a true 60/120fps spherical barrel fisheye fragment shader.
 */
export const GlyphFisheyeStage: React.FC<GlyphFisheyeStageProps> = ({
  doc,
  positionMs,
  preferences,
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
  const srcCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRef = useRef<GlPipeline | null>(null);

  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs: positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
  });

  const propsRef = useRef({
    doc,
    positionMs,
    preferences,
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
    audioFeatures,
    mode,
    reducedMotion,
    autoPlayDemo,
    isPlaying,
    playbackRate,
    clockAnchorRef,
    audioFeaturesRef,
  };

  const [ariaText, setAriaText] = useState<string>("");
  const ariaRef = useRef<string>("");

  const renderAt = useCallback((posMs: number, pulseBoost: number) => {
    const canvas = canvasRef.current;
    const srcCanvas = srcCanvasRef.current;
    if (!canvas || !srcCanvas) return;

    const p = propsRef.current;
    const box = containerRef.current ?? canvas;
    const rect = box.getBoundingClientRect();
    const cssW = Math.max(120, Math.round(rect.width || 640));
    const cssH = Math.max(90, Math.round(rect.height || 340));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const fontFamily = resolveFontFamily(p.preferences.lyricFont);
    const sizeScale =
      p.mode === "card" ? 0.5 : (p.preferences.lyricSizePercent || 100) / 100;
    const textColor = p.preferences.matchAlbumCover
      ? "#ffffff"
      : p.preferences.lyricTextColor || "#ffffff";
    const highlightBg = p.preferences.matchAlbumCover
      ? "#f5f7f6"
      : p.preferences.lyricHighlightColor || "#f5f7f6";
    const highlightText = "#090c10";

    const state = computeGlyphLensState(p.doc, posMs, p.reducedMotion);
    if (state.lineText !== ariaRef.current) {
      ariaRef.current = state.lineText;
      setAriaText(state.lineText);
    }

    const lineSmearX =
      state.lineEnterProgress < 1 ? 1 + (1 - state.lineEnterProgress) * 0.14 : 1;

    renderSourceFlatStrip(
      srcCanvas,
      state,
      cssW,
      cssH,
      dpr,
      fontFamily,
      sizeScale,
      p.mode,
      textColor,
      highlightBg,
      highlightText,
      lineSmearX
    );

    const glPipe = glRef.current;
    if (!glPipe) {
      render2dFisheyeFallback(canvas, srcCanvas, cssW, cssH, dpr);
      return;
    }

    const { gl } = glPipe;
    const pxW = Math.round(cssW * dpr);
    const pxH = Math.round(cssH * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    gl.viewport(0, 0, pxW, pxH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(glPipe.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, glPipe.vbo);
    gl.enableVertexAttribArray(glPipe.aPos);
    gl.vertexAttribPointer(glPipe.aPos, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glPipe.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);

    const ryPx = pxH * (p.mode === "card" ? 0.58 : 0.62) * pulseBoost;
    const rxPx = Math.max(pxH * 0.84, pxW * 0.48) * pulseBoost;

    gl.uniform1i(glPipe.uTex, 0);
    gl.uniform2f(glPipe.uRes, pxW, pxH);
    gl.uniform2f(glPipe.uLensRadiusPx, rxPx, ryPx);
    gl.uniform1f(glPipe.uStrength, p.reducedMotion ? 0.55 : 0.72);
    gl.uniform1f(glPipe.uCenterFactor, p.reducedMotion ? 0.64 : 0.56);
    gl.uniform1f(glPipe.uChroma, p.mode === "card" || p.reducedMotion ? 0.0 : 0.01);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }, []);

  // Initialize persistent WebGL pipeline once per mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!srcCanvasRef.current) {
      srcCanvasRef.current = document.createElement("canvas");
    }
    glRef.current = initWebGlPipeline(canvas);

    return () => {
      if (glRef.current) {
        const { gl, program, tex, vbo } = glRef.current;
        gl.deleteTexture(tex);
        gl.deleteBuffer(vbo);
        gl.deleteProgram(program);
        glRef.current = null;
      }
    };
  }, []);

  // Static / Card redraws without recompiling WebGL resources
  useEffect(() => {
    if (mode === "card" || reducedMotion) {
      renderAt(autoPlayDemo ? 1400 : positionMs, 1);
    }
  }, [
    mode,
    reducedMotion,
    autoPlayDemo,
    positionMs,
    doc,
    preferences.lyricFont,
    preferences.lyricSizePercent,
    preferences.matchAlbumCover,
    preferences.lyricTextColor,
    preferences.lyricHighlightColor,
    renderAt,
  ]);

  // Continuous VSync RAF loop for hero and desktop overlay
  useEffect(() => {
    if (mode === "card" || reducedMotion) {
      return;
    }

    let raf = 0;
    let disposed = false;

    const tick = (nowPerf: number) => {
      if (disposed) return;
      const p = propsRef.current;
      const cycleMs = Math.max(3400, p.doc.lines.length * 3400);

      let renderPosMs: number;
      if (p.autoPlayDemo) {
        renderPosMs = (nowPerf - SHARED_GLYPH_FISHEYE_ORIGIN) % cycleMs;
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
          p.clockAnchorRef?.current
            ? p.clockAnchorRef.current.playbackRate
            : p.playbackRate,
          p.reducedMotion
        );
      }

      const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
      const pulse =
        activeAudio.active && !p.reducedMotion
          ? 1 + activeAudio.beatPulse * 0.045
          : 1;

      renderAt(renderPosMs, pulse);
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [mode, reducedMotion, renderAt]);

  return (
    <div
      ref={containerRef}
      aria-label={ariaText}
      className={`lyric-stage glyph-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
    >
      <canvas ref={canvasRef} className="glyph-canvas" aria-hidden="true" />
    </div>
  );
};
