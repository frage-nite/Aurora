import React, { useEffect, useMemo, useRef } from "react";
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
  GlyphDrumLayout,
  GlyphStageMode,
  computeGlyphDrumLayout,
  computeGlyphLensUniforms,
} from "../utils/glyphDrumLayout";

interface GlyphDrumStageProps {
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

interface DrumFrameSnapshot {
  lineIndex: number;
  lineKey: string;
  lineText: string;
  words: TimedWord[];
  activeWordIndex: number;
  activeWordElapsedMs: number;
  hidden: boolean;
}

interface GlLensResources {
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  texture: WebGLTexture;
  posBuf: WebGLBuffer;
  aPosLoc: number;
  uTexLoc: WebGLUniformLocation | null;
  uAspectLoc: WebGLUniformLocation | null;
  uBarrelXLoc: WebGLUniformLocation | null;
  uBarrelYLoc: WebGLUniformLocation | null;
  uZoomLoc: WebGLUniformLocation | null;
  uTiltLoc: WebGLUniformLocation | null;
  uPanLoc: WebGLUniformLocation | null;
  texWidth: number;
  texHeight: number;
}

const SHARED_GLYPH_ORIGIN_PERF =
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
uniform float u_aspect;
uniform float u_barrelX;
uniform float u_barrelY;
uniform float u_zoom;
uniform float u_tilt;
uniform vec2 u_pan;
varying vec2 v_uv;

void main() {
  vec2 p = (v_uv - 0.5) * vec2(u_aspect, 1.0);
  float c = cos(u_tilt);
  float s = sin(u_tilt);
  p = mat2(c, -s, s, c) * p + u_pan;

  float r2 = dot(p, p);
  vec2 scale = vec2(u_zoom + u_barrelX * r2, u_zoom + u_barrelY * r2);
  vec2 srcP = p * scale;
  vec2 srcUv = srcP / vec2(u_aspect, 1.0) + 0.5;

  if (srcUv.x <= 0.001 || srcUv.x >= 0.999 || srcUv.y <= 0.001 || srcUv.y >= 0.999) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec4 col = texture2D(u_tex, srcUv);
  float edgeFade =
    smoothstep(0.50, 0.44, abs(p.y)) *
    smoothstep(0.52 * u_aspect, 0.46 * u_aspect, abs(p.x));
  gl_FragColor = col * edgeFade;
}
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function initGlResources(canvas: HTMLCanvasElement): GlLensResources | null {
  const opts: WebGLContextAttributes = {
    alpha: true,
    premultipliedAlpha: true,
    antialias: true,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
  };
  const gl =
    (canvas.getContext("webgl2", opts) as WebGLRenderingContext | null) ||
    (canvas.getContext("webgl", opts) as WebGLRenderingContext | null);
  if (!gl) return null;

  const vert = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const posBuf = gl.createBuffer();
  const texture = gl.createTexture();
  if (!posBuf || !texture) {
    if (posBuf) gl.deleteBuffer(posBuf);
    if (texture) gl.deleteTexture(texture);
    gl.deleteProgram(program);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  return {
    gl,
    program,
    texture,
    posBuf,
    aPosLoc: gl.getAttribLocation(program, "a_pos"),
    uTexLoc: gl.getUniformLocation(program, "u_tex"),
    uAspectLoc: gl.getUniformLocation(program, "u_aspect"),
    uBarrelXLoc: gl.getUniformLocation(program, "u_barrelX"),
    uBarrelYLoc: gl.getUniformLocation(program, "u_barrelY"),
    uZoomLoc: gl.getUniformLocation(program, "u_zoom"),
    uTiltLoc: gl.getUniformLocation(program, "u_tilt"),
    uPanLoc: gl.getUniformLocation(program, "u_pan"),
    texWidth: 0,
    texHeight: 0,
  };
}

function extractFrameSnapshot(doc: LyricsDocument, posMs: number): DrumFrameSnapshot {
  const frame = computeActiveFrame(doc, posMs);
  const hidden = frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
  const activeIdx = Math.max(0, frame.activeWordIndex);
  const elapsedMs = frame.words[activeIdx]?.elapsedMs ?? 0;
  return {
    lineIndex: frame.lineIndex,
    lineKey: `${doc.trackKey}::${frame.line?.id ?? `line-${frame.lineIndex}`}`,
    lineText: frame.line?.text ?? "",
    words: frame.words,
    activeWordIndex: activeIdx,
    activeWordElapsedMs: elapsedMs,
    hidden,
  };
}

function mixHexToRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 6) {
    const n = Number.parseInt(clean, 16);
    if (!Number.isNaN(n)) {
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
  }
  return fallback;
}

/**
 * Draws one word with crisp 3D rotateX perspective trapezoidal taper using horizontal strips
 * so neighboring cutouts exhibit Verci Fisheye's clean `/___\` & `\___/` spherical geometry.
 */
function drawPerspectiveWordRow(
  targetCtx: CanvasRenderingContext2D,
  scratchCanvas: HTMLCanvasElement,
  dprScale: number,
  text: string,
  fontPx: number,
  fontWeight: number,
  fontFamily: string,
  cx: number,
  cy: number,
  scaleX: number,
  scaleY: number,
  rotateXDeg: number,
  cutoutStrength: number,
  rowAlpha: number,
  colors: {
    textRgb: [number, number, number];
    secondaryRgb: [number, number, number];
    cutoutBg: string;
    cutoutInkRgb: [number, number, number];
  },
  isTopSlot: boolean
) {
  const sCtx = scratchCanvas.getContext("2d");
  if (!sCtx) return;

  targetCtx.save();
  targetCtx.globalAlpha = rowAlpha;

  sCtx.setTransform(1, 0, 0, 1, 0, 0);
  sCtx.font = `${fontWeight} ${fontPx.toFixed(2)}px ${fontFamily}`;
  const letterCtx = sCtx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in letterCtx) {
    letterCtx.letterSpacing = "-0.032em";
  }

  const metrics = sCtx.measureText(text);
  const ascent =
    metrics.actualBoundingBoxAscent > 0
      ? metrics.actualBoundingBoxAscent
      : fontPx * 0.72;
  const descent =
    metrics.actualBoundingBoxDescent > 0
      ? metrics.actualBoundingBoxDescent
      : fontPx * 0.16;
  const glyphH = ascent + descent;

  const padX = fontPx * 0.11;
  const padTop = fontPx * 0.055;
  const padBottom = fontPx * 0.065;
  const shadowMargin = Math.ceil(fontPx * 0.28);

  const boxW = metrics.width + padX * 2;
  const boxH = glyphH + padTop + padBottom;
  const cssStampW = Math.ceil(boxW + shadowMargin * 2);
  const cssStampH = Math.ceil(boxH + shadowMargin * 2);
  const stampScale = Math.min(2.6, Math.max(1.5, dprScale));
  const pixW = Math.max(16, Math.ceil(cssStampW * stampScale));
  const pixH = Math.max(16, Math.ceil(cssStampH * stampScale));

  if (scratchCanvas.width !== pixW || scratchCanvas.height !== pixH) {
    scratchCanvas.width = pixW;
    scratchCanvas.height = pixH;
  }

  sCtx.setTransform(stampScale, 0, 0, stampScale, 0, 0);
  sCtx.clearRect(0, 0, cssStampW, cssStampH);
  sCtx.textAlign = "center";
  sCtx.textBaseline = "alphabetic";
  sCtx.font = `${fontWeight} ${fontPx.toFixed(2)}px ${fontFamily}`;
  if ("letterSpacing" in letterCtx) {
    letterCtx.letterSpacing = "-0.032em";
  }

  const centerX = cssStampW * 0.5;
  const boxTop = shadowMargin;
  const baselineY = boxTop + padTop + ascent;

  const isCutoutCrisp = cutoutStrength > 0.46;
  const boxAlpha = isCutoutCrisp ? Math.min(1, (cutoutStrength - 0.46) / 0.28) : 0;

  const baseRgb = isTopSlot ? colors.secondaryRgb : colors.textRgb;
  const inkBlend = isCutoutCrisp ? Math.min(1, (cutoutStrength - 0.46) / 0.22) : 0;
  const r = Math.round(baseRgb[0] + (colors.cutoutInkRgb[0] - baseRgb[0]) * inkBlend);
  const g = Math.round(baseRgb[1] + (colors.cutoutInkRgb[1] - baseRgb[1]) * inkBlend);
  const b = Math.round(baseRgb[2] + (colors.cutoutInkRgb[2] - baseRgb[2]) * inkBlend);

  if (inkBlend < 0.3) {
    sCtx.shadowColor = "rgba(0, 0, 0, 0.34)";
    sCtx.shadowBlur = Math.max(4, fontPx * 0.2);
    sCtx.shadowOffsetX = 0;
    sCtx.shadowOffsetY = Math.max(2, fontPx * 0.05);
  } else {
    sCtx.shadowColor = "transparent";
    sCtx.shadowBlur = 0;
  }
  sCtx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  sCtx.fillText(text, centerX, baselineY);

  const absAngle = Math.abs(rotateXDeg);
  const totalOutH = cssStampH * scaleY;
  const sinTilt = Math.sin((rotateXDeg * Math.PI) / 180);
  const focalDist = Math.max(120, cssStampH * 1.45);

  // Draw white cutout card as a razor-smooth anti-aliased vector quad (no strip staircases!)
  if (boxAlpha > 0.02) {
    const boxTopInOut = (boxTop - cssStampH * 0.5) * scaleY;
    const boxBotInOut = (boxTop + boxH - cssStampH * 0.5) * scaleY;
    const pTop =
      absAngle < 3 ? 1 : focalDist / Math.max(36, focalDist - boxTopInOut * sinTilt);
    const pBot =
      absAngle < 3 ? 1 : focalDist / Math.max(36, focalDist - boxBotInOut * sinTilt);

    const halfTopW = boxW * 0.5 * scaleX * pTop;
    const halfBotW = boxW * 0.5 * scaleX * pBot;

    targetCtx.save();
    targetCtx.globalAlpha = rowAlpha * boxAlpha;
    targetCtx.shadowColor = "rgba(0, 0, 0, 0.36)";
    targetCtx.shadowBlur = Math.max(6, fontPx * 0.18 * scaleY);
    targetCtx.shadowOffsetX = 0;
    targetCtx.shadowOffsetY = Math.max(2, fontPx * 0.05 * scaleY);
    targetCtx.fillStyle = colors.cutoutBg;
    targetCtx.beginPath();
    targetCtx.moveTo(cx - halfTopW, cy + boxTopInOut);
    targetCtx.lineTo(cx + halfTopW, cy + boxTopInOut);
    targetCtx.lineTo(cx + halfBotW, cy + boxBotInOut);
    targetCtx.lineTo(cx - halfBotW, cy + boxBotInOut);
    targetCtx.closePath();
    targetCtx.fill();
    targetCtx.restore();
  }

  // Project transparent text with dense strips for smooth optical glyph taper
  if (absAngle < 3) {
    const drawW = cssStampW * scaleX;
    const drawH = cssStampH * scaleY;
    targetCtx.drawImage(
      scratchCanvas,
      0,
      0,
      pixW,
      pixH,
      cx - drawW * 0.5,
      cy - drawH * 0.5,
      drawW,
      drawH
    );
    targetCtx.restore();
    return;
  }

  const strips = 24;
  for (let k = 0; k < strips; k++) {
    const t0 = k / strips;
    const t1 = (k + 1) / strips;
    const tMid = (t0 + t1) * 0.5 - 0.5;
    const localY = tMid * totalOutH;
    const zDepth = localY * sinTilt;
    const pScale = focalDist / Math.max(36, focalDist - zDepth);

    const syPix = Math.floor(t0 * pixH);
    const shPix = Math.max(1, Math.ceil((t1 - t0) * pixH));
    const dstW = cssStampW * scaleX * pScale;
    const dstH = totalOutH / strips + 0.5;
    const dstX = cx - dstW * 0.5;
    const dstY = cy + (t0 - 0.5) * totalOutH;

    targetCtx.drawImage(
      scratchCanvas,
      0,
      syPix,
      pixW,
      shPix,
      dstX,
      dstY,
      dstW,
      dstH
    );
  }

  targetCtx.restore();
}

function drawDrumScene(
  ctx: CanvasRenderingContext2D,
  wordScratch: HTMLCanvasElement,
  layout: GlyphDrumLayout,
  cssW: number,
  cssH: number,
  dprScale: number,
  fontFamily: string,
  colors: {
    textRgb: [number, number, number];
    secondaryRgb: [number, number, number];
    cutoutBg: string;
    cutoutInkRgb: [number, number, number];
  },
  layerAlpha: number
) {
  ctx.setTransform(dprScale, 0, 0, dprScale, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  if (layout.rows.length === 0 || layerAlpha <= 0.01) {
    return;
  }

  const cx = cssW * 0.5;
  const cy = cssH * 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.rect(
    0,
    cy + layout.clipTopPx,
    cssW,
    Math.max(10, layout.clipBottomPx - layout.clipTopPx)
  );
  ctx.clip();

  const ordered = [...layout.rows].sort(
    (a, b) => Math.abs(b.delta) - Math.abs(a.delta)
  );

  for (const row of ordered) {
    const rowAlpha = row.opacity * layerAlpha;
    if (rowAlpha <= 0.01) continue;
    drawPerspectiveWordRow(
      ctx,
      wordScratch,
      dprScale,
      row.text,
      Math.max(12, row.fontSizePx),
      row.fontWeight,
      fontFamily,
      cx,
      cy + row.yPx,
      row.scaleX,
      row.scaleY,
      row.rotateXDeg,
      row.cutoutStrength,
      rowAlpha,
      colors,
      row.delta < -0.35
    );
  }

  ctx.restore();
}

/**
 * Optical Fisheye 3-word spherical drum for Glyph (`id: "visual"`).
 * Renders a supersampled iconless 3-word drum with 3D perspective taper into Canvas2D
 * and projects it through a premultiplied WebGL optical barrel-lens shader matching Verci Fisheye.
 */
export const GlyphDrumStage: React.FC<GlyphDrumStageProps> = ({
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
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wordScratchRef = useRef<HTMLCanvasElement | null>(null);
  const glResRef = useRef<GlLensResources | null>(null);

  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs: positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
  });

  const motionStateRef = useRef<{
    lineKey: string;
    scrollPos: number;
    scrollFrom: number;
    scrollTo: number;
    scrollStartPerf: number;
    lineEnterPerf: number;
    lastUploadSig: string;
  }>({
    lineKey: "",
    scrollPos: 0,
    scrollFrom: 0,
    scrollTo: 0,
    scrollStartPerf: 0,
    lineEnterPerf: 0,
    lastUploadSig: "",
  });

  const sizeRef = useRef({ cssW: 640, cssH: 320, dprScale: 2 });

  const fontFamily = useMemo(
    () => resolveFontFamily(preferences.lyricFont),
    [preferences.lyricFont]
  );

  const colors = useMemo(() => {
    const textHex = preferences.matchAlbumCover
      ? "#f2e9ef"
      : preferences.lyricTextColor || "#f2e9ef";
    const secondaryHex = preferences.matchAlbumCover
      ? "#dfd0da"
      : preferences.lyricSecondaryColor || "#dfd0da";
    const cutoutBg = preferences.matchAlbumCover
      ? "#ffffff"
      : preferences.lyricHighlightColor || "#ffffff";

    return {
      textRgb: mixHexToRgb(textHex, [242, 233, 239]),
      secondaryRgb: mixHexToRgb(secondaryHex, [223, 208, 218]),
      cutoutBg,
      cutoutInkRgb: [9, 13, 20] as [number, number, number],
    };
  }, [
    preferences.matchAlbumCover,
    preferences.lyricTextColor,
    preferences.lyricSecondaryColor,
    preferences.lyricHighlightColor,
  ]);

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
    fontFamily,
    colors,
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
    fontFamily,
    colors,
  };

  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const container = containerRef.current;
    if (!glCanvas || !container) return;

    if (!drumCanvasRef.current) {
      drumCanvasRef.current = document.createElement("canvas");
    }
    if (!wordScratchRef.current) {
      wordScratchRef.current = document.createElement("canvas");
    }

    const setupGl = () => {
      glResRef.current = initGlResources(glCanvas);
      motionStateRef.current.lastUploadSig = "";
    };
    setupGl();

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      glResRef.current = null;
    };
    const handleContextRestored = () => {
      setupGl();
    };
    glCanvas.addEventListener("webglcontextlost", handleContextLost);
    glCanvas.addEventListener("webglcontextrestored", handleContextRestored);

    const updateSizes = () => {
      const rect = container.getBoundingClientRect();
      const cssW = Math.max(120, Math.round(rect.width || 640));
      const cssH = Math.max(90, Math.round(rect.height || 320));
      const rawDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
      const dprScale = Math.min(3, Math.max(1.5, rawDpr * 1.45));
      const pixW = Math.min(1800, Math.max(180, Math.round(cssW * dprScale)));
      const pixH = Math.min(1100, Math.max(135, Math.round(cssH * dprScale)));

      sizeRef.current = { cssW, cssH, dprScale: pixW / cssW };

      if (glCanvas.width !== pixW || glCanvas.height !== pixH) {
        glCanvas.width = pixW;
        glCanvas.height = pixH;
      }
      const drum = drumCanvasRef.current;
      if (drum && (drum.width !== pixW || drum.height !== pixH)) {
        drum.width = pixW;
        drum.height = pixH;
        motionStateRef.current.lastUploadSig = "";
      }
    };

    updateSizes();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => updateSizes())
        : null;
    ro?.observe(container);

    return () => {
      ro?.disconnect();
      glCanvas.removeEventListener("webglcontextlost", handleContextLost);
      glCanvas.removeEventListener("webglcontextrestored", handleContextRestored);
      const res = glResRef.current;
      if (res) {
        const { gl, program, texture, posBuf } = res;
        gl.deleteTexture(texture);
        gl.deleteBuffer(posBuf);
        gl.deleteProgram(program);
        glResRef.current = null;
      }
    };
  }, []);

  const renderSingleFrame = (nowPerf: number, renderPosMs: number, lensTime: number) => {
    const p = propsRef.current;
    const drumCanvas = drumCanvasRef.current;
    const wordScratch = wordScratchRef.current;
    const glCanvas = glCanvasRef.current;
    if (!drumCanvas || !wordScratch || !glCanvas) return;

    const drumCtx = drumCanvas.getContext("2d");
    if (!drumCtx) return;

    const snap = extractFrameSnapshot(p.doc, renderPosMs);
    const ms = motionStateRef.current;
    const { cssW, cssH, dprScale } = sizeRef.current;

    if (snap.lineKey !== ms.lineKey) {
      ms.lineKey = snap.lineKey;
      ms.scrollPos = snap.activeWordIndex;
      ms.scrollFrom = snap.activeWordIndex;
      ms.scrollTo = snap.activeWordIndex;
      ms.scrollStartPerf = nowPerf;
      ms.lineEnterPerf = nowPerf;
    } else if (snap.activeWordIndex !== ms.scrollTo) {
      if (p.reducedMotion || p.mode === "card") {
        ms.scrollPos = snap.activeWordIndex;
        ms.scrollFrom = snap.activeWordIndex;
        ms.scrollTo = snap.activeWordIndex;
      } else {
        ms.scrollFrom = ms.scrollPos;
        ms.scrollTo = snap.activeWordIndex;
        ms.scrollStartPerf = nowPerf;
      }
    }

    const scrollDurMs = 190;
    if (ms.scrollPos !== ms.scrollTo) {
      const elapsed = Math.max(0, nowPerf - ms.scrollStartPerf);
      const t = Math.min(1, elapsed / scrollDurMs);
      const eased = 1 - Math.pow(1 - t, 3.2);
      ms.scrollPos = ms.scrollFrom + (ms.scrollTo - ms.scrollFrom) * eased;
      if (t >= 1) {
        ms.scrollPos = ms.scrollTo;
      }
    }

    const enterElapsed =
      p.reducedMotion || p.mode === "card"
        ? 999
        : Math.max(0, nowPerf - ms.lineEnterPerf);
    const layerAlpha = Math.min(1, enterElapsed / 95);

    const sizeScale =
      p.mode === "card" ? 0.58 : (p.preferences.lyricSizePercent || 100) / 100;

    const layout = computeGlyphDrumLayout(
      snap.words,
      ms.scrollPos,
      snap.activeWordIndex,
      snap.activeWordElapsedMs,
      sizeScale,
      cssW,
      cssH,
      p.mode,
      p.reducedMotion
    );

    const leadBucket =
      snap.activeWordIndex === 0 && snap.activeWordElapsedMs < 230
        ? Math.round(snap.activeWordElapsedMs / 8)
        : 999;

    const uploadSig = [
      cssW,
      cssH,
      snap.lineKey,
      snap.hidden ? 1 : 0,
      ms.scrollPos.toFixed(3),
      leadBucket,
      layerAlpha.toFixed(2),
      p.fontFamily,
      p.colors.cutoutBg,
      p.colors.textRgb.join(","),
      sizeScale.toFixed(2),
    ].join("|");

    const needsUpload = uploadSig !== ms.lastUploadSig;
    if (needsUpload) {
      ms.lastUploadSig = uploadSig;
      if (snap.hidden) {
        drumCtx.setTransform(1, 0, 0, 1, 0, 0);
        drumCtx.clearRect(0, 0, drumCanvas.width, drumCanvas.height);
      } else {
        drawDrumScene(
          drumCtx,
          wordScratch,
          layout,
          cssW,
          cssH,
          dprScale,
          p.fontFamily,
          p.colors,
          layerAlpha
        );
      }
    }

    const res = glResRef.current;
    if (!res) {
      const c2d = glCanvas.getContext("2d");
      if (c2d) {
        c2d.setTransform(1, 0, 0, 1, 0, 0);
        c2d.clearRect(0, 0, glCanvas.width, glCanvas.height);
        c2d.drawImage(drumCanvas, 0, 0, glCanvas.width, glCanvas.height);
      }
      return;
    }

    const { gl } = res;
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    gl.useProgram(res.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, res.texture);

    if (needsUpload) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
      if (res.texWidth !== drumCanvas.width || res.texHeight !== drumCanvas.height) {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          drumCanvas
        );
        res.texWidth = drumCanvas.width;
        res.texHeight = drumCanvas.height;
      } else {
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          drumCanvas
        );
      }
    }

    const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
    const pulse =
      activeAudio.active && !p.reducedMotion
        ? 1 + activeAudio.beatPulse * 0.075
        : 1;
    const lens = computeGlyphLensUniforms(
      lensTime,
      pulse,
      p.reducedMotion,
      p.mode
    );

    gl.uniform1i(res.uTexLoc, 0);
    gl.uniform1f(res.uAspectLoc, cssW / Math.max(1, cssH));
    gl.uniform1f(res.uBarrelXLoc, lens.barrelX);
    gl.uniform1f(res.uBarrelYLoc, lens.barrelY);
    gl.uniform1f(res.uZoomLoc, lens.zoom);
    gl.uniform1f(res.uTiltLoc, lens.tiltRad);
    gl.uniform2f(res.uPanLoc, lens.panX, lens.panY);

    gl.bindBuffer(gl.ARRAY_BUFFER, res.posBuf);
    gl.enableVertexAttribArray(res.aPosLoc);
    gl.vertexAttribPointer(res.aPosLoc, 2, gl.FLOAT, false, 0, 0);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  useEffect(() => {
    if (mode === "card" || reducedMotion) {
      const nowPerf = typeof performance !== "undefined" ? performance.now() : 0;
      const lensTime = autoPlayDemo
        ? Math.max(0, nowPerf - SHARED_GLYPH_ORIGIN_PERF)
        : positionMs;
      renderSingleFrame(nowPerf, positionMs, lensTime);
    }
  });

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
        renderPosMs = (nowPerf - SHARED_GLYPH_ORIGIN_PERF) % cycleMs;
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

      const lensTime = p.autoPlayDemo
        ? nowPerf - SHARED_GLYPH_ORIGIN_PERF
        : renderPosMs;

      renderSingleFrame(nowPerf, renderPosMs, lensTime);
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [mode, reducedMotion]);

  const initialFrame = useMemo(
    () => extractFrameSnapshot(doc, positionMs),
    [doc, positionMs]
  );

  return (
    <div
      ref={containerRef}
      aria-label={initialFrame.lineText}
      className={`lyric-stage glyph-drum-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
    >
      <canvas ref={glCanvasRef} className="glyph-drum-gl-canvas" aria-hidden="true" />
    </div>
  );
};
