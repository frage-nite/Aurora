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
  GlyphStageMode,
  computeGlyphDrumLayout,
  computeGlyphLensUniforms,
  glyphLengthAttenuation,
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

interface AtlasWordEntry {
  text: string;
  fontSizePx: number;
  stampW: number;
  stampH: number;
  boxW: number;
  boxH: number;
  boxCenterOffsetY: number;
  uvPlain: [number, number, number, number];
  uvInk: [number, number, number, number];
}

interface GlFboResources {
  gl: WebGLRenderingContext;
  maxTexSize: number;
  atlasUploadedOk: boolean;
  prevAtlasUploadedOk: boolean;
  quadProg: WebGLProgram;
  lensProg: WebGLProgram;
  posBuf: WebGLBuffer;
  atlasTex: WebGLTexture;
  prevAtlasTex: WebGLTexture;
  drumTex: WebGLTexture;
  fbo: WebGLFramebuffer;
  fboW: number;
  fboH: number;
  // Pass 1 locations
  qPosLoc: number;
  qAtlasLoc: WebGLUniformLocation | null;
  qCenterYLoc: WebGLUniformLocation | null;
  qHalfSizeNdcLoc: WebGLUniformLocation | null;
  qHalfHPxLoc: WebGLUniformLocation | null;
  qSinTiltLoc: WebGLUniformLocation | null;
  qFocalDistLoc: WebGLUniformLocation | null;
  qUvRectLoc: WebGLUniformLocation | null;
  qColorLoc: WebGLUniformLocation | null;
  qModeLoc: WebGLUniformLocation | null;
  // Pass 2 locations
  lPosLoc: number;
  lTexLoc: WebGLUniformLocation | null;
  lAspectLoc: WebGLUniformLocation | null;
  lBarrelXLoc: WebGLUniformLocation | null;
  lBarrelYLoc: WebGLUniformLocation | null;
  lZoomLoc: WebGLUniformLocation | null;
  lTiltLoc: WebGLUniformLocation | null;
  lPanLoc: WebGLUniformLocation | null;
}

const SHARED_GLYPH_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

// Pass 1: 3D rotateX perspective quad for words, cutout cards, and soft shadows
const PASS1_VERT = `
attribute vec2 a_pos;
uniform float u_centerY_ndc;
uniform vec2 u_halfSize_ndc;
uniform float u_halfH_px;
uniform float u_sinTilt;
uniform float u_focalDist;
uniform vec4 u_uvRect;
varying vec2 v_uv;
varying vec2 v_local;

void main() {
  float localY_px = a_pos.y * u_halfH_px;
  float w = max(0.25, 1.0 + (localY_px * u_sinTilt) / u_focalDist);
  float x_ndc = a_pos.x * u_halfSize_ndc.x;
  float y_ndc = u_centerY_ndc + a_pos.y * u_halfSize_ndc.y;
  gl_Position = vec4(x_ndc, y_ndc * w, 0.0, w);
  v_uv = vec2(
    mix(u_uvRect.x, u_uvRect.z, a_pos.x * 0.5 + 0.5),
    mix(u_uvRect.w, u_uvRect.y, a_pos.y * 0.5 + 0.5)
  );
  v_local = a_pos;
}
`;

const PASS1_FRAG = `
precision highp float;
uniform sampler2D u_atlas;
uniform vec4 u_color;
uniform int u_mode;
varying vec2 v_uv;
varying vec2 v_local;

void main() {
  if (u_mode == 0) {
    // Solid anti-aliased cutout box
    gl_FragColor = u_color;
    return;
  }
  if (u_mode == 1) {
    // Soft GPU drop-shadow quad behind cutout box (zero CPU blur)
    vec2 d = max(abs(v_local) - vec2(0.76, 0.62), 0.0);
    float dist = length(d / vec2(0.24, 0.38));
    float a = pow(clamp(1.0 - dist, 0.0, 1.0), 1.8) * u_color.a;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  // Pre-multiplied cached glyph sprite
  vec4 tex = texture2D(u_atlas, v_uv);
  gl_FragColor = tex * u_color.a;
}
`;

// Pass 2: Optical Fisheye Barrel Lens Shader
const LENS_VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const LENS_FRAG = `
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

function linkProgram(
  gl: WebGLRenderingContext,
  vertSrc: string,
  fragSrc: string
): WebGLProgram | null {
  const v = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const f = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!v || !f) {
    if (v) gl.deleteShader(v);
    if (f) gl.deleteShader(f);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(v);
    gl.deleteShader(f);
    return null;
  }
  gl.attachShader(prog, v);
  gl.attachShader(prog, f);
  gl.linkProgram(prog);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function initGlFboResources(canvas: HTMLCanvasElement): GlFboResources | null {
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

  const quadProg = linkProgram(gl, PASS1_VERT, PASS1_FRAG);
  const lensProg = linkProgram(gl, LENS_VERT, LENS_FRAG);
  if (!quadProg || !lensProg) {
    if (quadProg) gl.deleteProgram(quadProg);
    if (lensProg) gl.deleteProgram(lensProg);
    return null;
  }

  const posBuf = gl.createBuffer();
  const atlasTex = gl.createTexture();
  const prevAtlasTex = gl.createTexture();
  const drumTex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!posBuf || !atlasTex || !prevAtlasTex || !drumTex || !fbo) {
    if (posBuf) gl.deleteBuffer(posBuf);
    if (atlasTex) gl.deleteTexture(atlasTex);
    if (prevAtlasTex) gl.deleteTexture(prevAtlasTex);
    if (drumTex) gl.deleteTexture(drumTex);
    if (fbo) gl.deleteFramebuffer(fbo);
    gl.deleteProgram(quadProg);
    gl.deleteProgram(lensProg);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );

  for (const tex of [atlasTex, prevAtlasTex, drumTex]) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  return {
    gl,
    maxTexSize: Math.min(2048, Math.max(512, Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048)),
    atlasUploadedOk: false,
    prevAtlasUploadedOk: false,
    quadProg,
    lensProg,
    posBuf,
    atlasTex,
    prevAtlasTex,
    drumTex,
    fbo,
    fboW: 0,
    fboH: 0,
    qPosLoc: gl.getAttribLocation(quadProg, "a_pos"),
    qAtlasLoc: gl.getUniformLocation(quadProg, "u_atlas"),
    qCenterYLoc: gl.getUniformLocation(quadProg, "u_centerY_ndc"),
    qHalfSizeNdcLoc: gl.getUniformLocation(quadProg, "u_halfSize_ndc"),
    qHalfHPxLoc: gl.getUniformLocation(quadProg, "u_halfH_px"),
    qSinTiltLoc: gl.getUniformLocation(quadProg, "u_sinTilt"),
    qFocalDistLoc: gl.getUniformLocation(quadProg, "u_focalDist"),
    qUvRectLoc: gl.getUniformLocation(quadProg, "u_uvRect"),
    qColorLoc: gl.getUniformLocation(quadProg, "u_color"),
    qModeLoc: gl.getUniformLocation(quadProg, "u_mode"),
    lPosLoc: gl.getAttribLocation(lensProg, "a_pos"),
    lTexLoc: gl.getUniformLocation(lensProg, "u_tex"),
    lAspectLoc: gl.getUniformLocation(lensProg, "u_aspect"),
    lBarrelXLoc: gl.getUniformLocation(lensProg, "u_barrelX"),
    lBarrelYLoc: gl.getUniformLocation(lensProg, "u_barrelY"),
    lZoomLoc: gl.getUniformLocation(lensProg, "u_zoom"),
    lTiltLoc: gl.getUniformLocation(lensProg, "u_tilt"),
    lPanLoc: gl.getUniformLocation(lensProg, "u_pan"),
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
 * Bakes all words of the current lyric line (Plain + Ink) into ONE compact Canvas2D
 * sprite atlas once per line change so 60/120fps frames do zero CPU text rasterization.
 */
function buildLineWordAtlas(
  atlasCanvas: HTMLCanvasElement,
  words: TimedWord[],
  baseFontSizePx: number,
  dprScale: number,
  fontFamily: string,
  colors: {
    textRgb: [number, number, number];
    cutoutInkRgb: [number, number, number];
  }
): AtlasWordEntry[] {
  const ctx = atlasCanvas.getContext("2d");
  if (!ctx || words.length === 0) return [];

  const letterCtx = ctx as CanvasRenderingContext2D & { letterSpacing?: string };

  interface RawMeasure {
    text: string;
    fontPx: number;
    ascent: number;
    descent: number;
    stampW: number;
    stampH: number;
    boxW: number;
    boxH: number;
    boxCenterOffsetY: number;
    shadowMargin: number;
    padTop: number;
  }

  const measured: RawMeasure[] = [];
  for (const w of words) {
    const fontPx = Math.max(12, baseFontSizePx * glyphLengthAttenuation(w.text));
    ctx.font = `700 ${fontPx.toFixed(2)}px ${fontFamily}`;
    if ("letterSpacing" in letterCtx) {
      letterCtx.letterSpacing = "-0.032em";
    }
    const m = ctx.measureText(w.text);
    const ascent = m.actualBoundingBoxAscent > 0 ? m.actualBoundingBoxAscent : fontPx * 0.72;
    const descent = m.actualBoundingBoxDescent > 0 ? m.actualBoundingBoxDescent : fontPx * 0.16;
    const glyphH = ascent + descent;
    const padX = fontPx * 0.11;
    const padTop = fontPx * 0.055;
    const padBottom = fontPx * 0.065;
    const shadowMargin = Math.ceil(fontPx * 0.24);

    const boxW = m.width + padX * 2;
    const boxH = glyphH + padTop + padBottom;
    const stampW = Math.ceil(boxW + shadowMargin * 2);
    const stampH = Math.ceil(boxH + shadowMargin * 2);
    // Box center coincides cleanly with stamp center (shadowMargin symmetric top/bottom)
    const boxCenterOffsetY = 0;

    measured.push({
      text: w.text,
      fontPx,
      ascent,
      descent,
      stampW,
      stampH,
      boxW,
      boxH,
      boxCenterOffsetY,
      shadowMargin,
      padTop,
    });
  }

  const maxAtlasW = 2048;
  const maxAtlasH = 2048;
  const padPix = 4;

  let maxMeasuredH = 1;
  for (const m of measured) {
    if (m.stampH > maxMeasuredH) maxMeasuredH = m.stampH;
  }

  let scale = Math.min(
    2.25,
    Math.max(1.25, dprScale * 1.15),
    220 / maxMeasuredH
  );

  interface Placement {
    m: RawMeasure;
    px1: number;
    py1: number;
    px2: number;
    py2: number;
    pw: number;
    ph: number;
  }

  let placements: Placement[] = [];
  let totalH = 64;

  for (let attempt = 0; attempt < 8; attempt++) {

    placements = [];
    let curX = padPix;
    let curY = padPix;
    let rowH = 0;

    for (const m of measured) {
      const pw = Math.ceil(m.stampW * scale);
      const ph = Math.ceil(m.stampH * scale);
      const pairW = pw * 2 + padPix;
      if (pairW <= maxAtlasW - padPix * 2) {
        if (curX + pairW + padPix > maxAtlasW) {
          curX = padPix;
          curY += rowH + padPix;
          rowH = 0;
        }
        placements.push({ m, px1: curX, py1: curY, px2: curX + pw + padPix, py2: curY, pw, ph }); curX += pairW + padPix;
        rowH = Math.max(rowH, ph);
      } else {
        if (curX + pw + padPix > maxAtlasW) {
          curX = padPix;
          curY += rowH + padPix;
          rowH = 0;
        }
        const px1 = curX;
        const py1 = curY;
        curY += ph + padPix;
        curX = padPix;
        rowH = 0;
        const px2 = curX;
        const py2 = curY;
        curY += ph + padPix;
        placements.push({ m, px1, py1, px2, py2, pw, ph });
      }
    }

    totalH = Math.max(64, curY + rowH + padPix);
    if (totalH <= maxAtlasH) break;
    scale *= 0.82;
  }

  const atlasW = maxAtlasW;
  const atlasH = Math.min(maxAtlasH, totalH);
  if (atlasCanvas.width !== atlasW || atlasCanvas.height !== atlasH) {
    atlasCanvas.width = atlasW;
    atlasCanvas.height = atlasH;
  } else {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, atlasW, atlasH);
  }

  const entries: AtlasWordEntry[] = [];
  for (const pl of placements) {
    const { m, px1, py1, px2, py2, pw, ph } = pl;
    const baselineY = m.shadowMargin + m.padTop + m.ascent;
    const centerX = m.stampW * 0.5;

    // Draw Plain sprite (light glyph + soft drop shadow)
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, px1, py1);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 ${m.fontPx.toFixed(2)}px ${fontFamily}`;
    if ("letterSpacing" in letterCtx) {
      letterCtx.letterSpacing = "-0.032em";
    }
    ctx.shadowColor = "rgba(0, 0, 0, 0.36)";
    ctx.shadowBlur = Math.max(4, m.fontPx * 0.2);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(2, m.fontPx * 0.05);
    ctx.fillStyle = `rgb(${colors.textRgb[0]}, ${colors.textRgb[1]}, ${colors.textRgb[2]})`;
    ctx.fillText(m.text, centerX, baselineY);
    ctx.restore();

    // Draw Ink sprite (dark crisp glyph for white cutout box, no shadow)
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, px2, py2);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = `800 ${m.fontPx.toFixed(2)}px ${fontFamily}`;
    if ("letterSpacing" in letterCtx) {
      letterCtx.letterSpacing = "-0.032em";
    }
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.fillStyle = `rgb(${colors.cutoutInkRgb[0]}, ${colors.cutoutInkRgb[1]}, ${colors.cutoutInkRgb[2]})`;
    ctx.fillText(m.text, centerX, baselineY);
    ctx.restore();

    entries.push({
      text: m.text,
      fontSizePx: m.fontPx,
      stampW: m.stampW,
      stampH: m.stampH,
      boxW: m.boxW,
      boxH: m.boxH,
      boxCenterOffsetY: m.boxCenterOffsetY,
      uvPlain: [px1 / atlasW, py1 / atlasH, (px1 + pw) / atlasW, (py1 + ph) / atlasH],
      uvInk: [px2 / atlasW, py2 / atlasH, (px2 + pw) / atlasW, (py2 + ph) / atlasH],
    });
  }

  return entries;
}

/**
 * High-performance GPU-FBO Optical Fisheye Drum for Glyph (`id: "visual"`).
 * Bakes per-line word sprites once on line entry, renders the 3-word 3D perspective
 * stack completely on GPU (Pass 1 FBO), and applies the optical barrel-lens warp (Pass 2).
 */
const GlyphDrumStageInner: React.FC<GlyphDrumStageProps> = ({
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
  const atlasCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glResRef = useRef<GlFboResources | null>(null);

  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs:
      !autoPlayDemo && clockAnchorRef?.current
        ? resolveAnchoredTargetMs(clockAnchorRef.current, performance.now())
        : positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
  });

  const atlasStateRef = useRef<{
    sig: string;
    entries: AtlasWordEntry[];
  }>({ sig: "", entries: [] });

  const motionStateRef = useRef<{
    lineKey: string;
    scrollPos: number;
    scrollVel: number;
    scrollTarget: number;
    lineEnterPerf: number;
    lastFramePerf: number;
    smoothedBeat: number;
    prevWords: TimedWord[];
    prevActiveIdx: number;
    prevElapsedMs: number;
    prevHidden: boolean;
    exiting: {
      startPerf: number;
      scrollPos: number;
      words: TimedWord[];
      activeIdx: number;
      elapsedMs: number;
      entries: AtlasWordEntry[];
    } | null;
  }>({
    lineKey: "",
    scrollPos: 0,
    scrollVel: 0,
    scrollTarget: 0,
    lineEnterPerf: 0,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    smoothedBeat: 0,
    prevWords: [],
    prevActiveIdx: 0,
    prevElapsedMs: 0,
    prevHidden: true,
    exiting: null,
  });

  const sizeRef = useRef({ cssW: 640, cssH: 320, dprScale: 1.5 });

  const fontFamily = useMemo(
    () => resolveFontFamily(preferences.lyricFont),
    [preferences.lyricFont]
  );

  const colors = useMemo(() => {
    const textHex = preferences.matchAlbumCover
      ? "#f2e9ef"
      : preferences.lyricTextColor || "#f2e9ef";
    const cutoutBg = preferences.matchAlbumCover
      ? "#ffffff"
      : preferences.lyricHighlightColor || "#ffffff";

    return {
      textRgb: mixHexToRgb(textHex, [242, 233, 239]),
      cutoutRgb: mixHexToRgb(cutoutBg, [255, 255, 255]),
      cutoutInkRgb: [9, 13, 20] as [number, number, number],
    };
  }, [
    preferences.matchAlbumCover,
    preferences.lyricTextColor,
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

    if (!atlasCanvasRef.current) {
      atlasCanvasRef.current = document.createElement("canvas");
    }

    const setupGl = () => {
      glResRef.current = initGlFboResources(glCanvas);
      atlasStateRef.current.sig = "";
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
      const dprScale = Math.min(2, Math.max(1.25, rawDpr));
      const pixW = Math.min(1440, Math.max(180, Math.round(cssW * dprScale)));
      const pixH = Math.min(900, Math.max(135, Math.round(cssH * dprScale)));

      sizeRef.current = { cssW, cssH, dprScale: pixW / cssW };

      if (glCanvas.width !== pixW || glCanvas.height !== pixH) {
        glCanvas.width = pixW;
        glCanvas.height = pixH;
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
        const { gl, quadProg, lensProg, posBuf, atlasTex, prevAtlasTex, drumTex, fbo } = res;
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(atlasTex);
        gl.deleteTexture(prevAtlasTex);
        gl.deleteTexture(drumTex);
        gl.deleteBuffer(posBuf);
        gl.deleteProgram(quadProg);
        gl.deleteProgram(lensProg);
        glResRef.current = null;
      }
    };
  }, []);

  // Use valid non-zero texture bounds (avoid 0x0 or out-of-range UVs that produce blank white boxes)
  const isValidUv = (uv: [number, number, number, number]) =>
    uv.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) &&
    uv[2] > uv[0] &&
    uv[3] > uv[1];

  const renderFallback2D = (
    ctx2d: CanvasRenderingContext2D,
    snap: DrumFrameSnapshot,
    layout: ReturnType<typeof computeGlyphDrumLayout>,
    cssW: number,
    cssH: number,
    dprScale: number,
    p: typeof propsRef.current
  ) => {
    ctx2d.setTransform(dprScale, 0, 0, dprScale, 0, 0);
    ctx2d.clearRect(0, 0, cssW, cssH);
    if (snap.hidden || layout.rows.length === 0) return;

    const ordered = [...layout.rows].sort(
      (a, b) => Math.abs(b.delta) - Math.abs(a.delta)
    );
    ctx2d.textAlign = "center";
    ctx2d.textBaseline = "middle";

    for (const row of ordered) {
      if (row.opacity <= 0.01) continue;
      ctx2d.save();
      ctx2d.translate(cssW * 0.5, cssH * 0.5 + row.yPx);
      ctx2d.scale(row.scaleX, row.scaleY);
      ctx2d.globalAlpha = row.opacity;

      const fontPx = Math.max(12, row.fontSizePx);
      ctx2d.font = `${row.fontWeight} ${fontPx.toFixed(1)}px ${p.fontFamily}`;
      const textW = ctx2d.measureText(row.text).width;
      const boxW = textW + fontPx * 0.24;
      const boxH = fontPx * 1.04;

      if (row.cutoutStrength > 0.46) {
        ctx2d.fillStyle = `rgb(${p.colors.cutoutRgb[0]}, ${p.colors.cutoutRgb[1]}, ${p.colors.cutoutRgb[2]})`;
        ctx2d.shadowColor = "rgba(0, 0, 0, 0.36)";
        ctx2d.shadowBlur = 10;
        ctx2d.fillRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH);
        ctx2d.shadowBlur = 0;
        ctx2d.fillStyle = `rgb(${p.colors.cutoutInkRgb[0]}, ${p.colors.cutoutInkRgb[1]}, ${p.colors.cutoutInkRgb[2]})`;
      } else {
        ctx2d.fillStyle = `rgb(${p.colors.textRgb[0]}, ${p.colors.textRgb[1]}, ${p.colors.textRgb[2]})`;
        ctx2d.shadowColor = "rgba(0, 0, 0, 0.45)";
        ctx2d.shadowBlur = 8;
      }
      ctx2d.fillText(row.text, 0, 0);
      ctx2d.restore();
    }
  };

  const fallbackCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const renderSingleFrame = (nowPerf: number, renderPosMs: number, lensTime: number) => {
    const p = propsRef.current;
    const glCanvas = glCanvasRef.current;
    const atlasCanvas = atlasCanvasRef.current;
    const res = glResRef.current;
    const fbCanvas = fallbackCanvasRef.current;
    const { cssW, cssH, dprScale } = sizeRef.current;

    const snap = extractFrameSnapshot(p.doc, renderPosMs);
    const ms = motionStateRef.current;

    // Automatic Canvas2D fallback when WebGL is unavailable, context is lost, or FBO fails
    if (!glCanvas || !atlasCanvas || !res || res.gl.isContextLost()) {
      if (fbCanvas) {
        const pw = Math.max(1, Math.round(cssW * dprScale));
        const ph = Math.max(1, Math.round(cssH * dprScale));
        if (fbCanvas.width !== pw || fbCanvas.height !== ph) {
          fbCanvas.width = pw;
          fbCanvas.height = ph;
        }
        fbCanvas.style.display = "block";
        if (glCanvas) glCanvas.style.display = "none";
        const sizeScale =
          p.mode === "card" ? 0.58 : (p.preferences.lyricSizePercent || 100) / 100;
        const fbLayout = computeGlyphDrumLayout(
          snap.words,
          snap.activeWordIndex,
          snap.activeWordIndex,
          snap.activeWordElapsedMs,
          sizeScale,
          cssW,
          cssH,
          p.mode,
          p.reducedMotion
        );
        const ctx2d = fbCanvas.getContext("2d");
        if (ctx2d) {
          renderFallback2D(ctx2d, snap, fbLayout, cssW, cssH, dprScale, p);
        }
      }
      return;
    }

    if (fbCanvas && fbCanvas.style.display !== "none") {
      fbCanvas.style.display = "none";
    }
    if (glCanvas.style.display === "none") {
      glCanvas.style.display = "block";
    }

    const { gl } = res;
    const pixW = glCanvas.width;
    const pixH = glCanvas.height;

    // Ensure FBO drumTexture matches canvas size cleanly and verify completeness
    if (res.fboW !== pixW || res.fboH !== pixH) {
      res.fboW = pixW;
      res.fboH = pixH;
      gl.bindTexture(gl.TEXTURE_2D, res.drumTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        pixW,
        pixH,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, res.fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        res.drumTex,
        0
      );
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        glResRef.current = null;
        return;
      }
    }

    const dt =
      ms.lastFramePerf > 0
        ? Math.min(0.033, Math.max(0.001, (nowPerf - ms.lastFramePerf) / 1000))
        : 1 / 60;
    ms.lastFramePerf = nowPerf;

    const staticCardMode = p.mode === "card" && !p.autoPlayDemo;

    if (snap.lineKey !== ms.lineKey) {
      const sameDoc =
        ms.lineKey !== "" &&
        ms.lineKey.split("::")[0] === snap.lineKey.split("::")[0];
      if (
        sameDoc &&
        !ms.prevHidden &&
        ms.prevWords.length > 0 &&
        atlasStateRef.current.entries.length > 0 &&
        !p.reducedMotion &&
        !staticCardMode
      ) {
        // Swap textures in O(1) so outgoing line glides cleanly out while new line enters
        const tmpTex = res.prevAtlasTex;
        res.prevAtlasTex = res.atlasTex;
        res.atlasTex = tmpTex;
        res.prevAtlasUploadedOk = res.atlasUploadedOk;
        res.atlasUploadedOk = false;
        ms.exiting = {
          startPerf: nowPerf,
          scrollPos: ms.scrollPos,
          words: ms.prevWords,
          activeIdx: ms.prevActiveIdx,
          elapsedMs: ms.prevElapsedMs,
          entries: atlasStateRef.current.entries,
        };
      } else {
        ms.exiting = null;
      }

      ms.lineKey = snap.lineKey;
      ms.scrollPos = snap.activeWordIndex;
      ms.scrollVel = 0;
      ms.scrollTarget = snap.activeWordIndex;
      ms.lineEnterPerf = nowPerf;
    } else if (snap.activeWordIndex !== ms.scrollTarget) {
      if (p.reducedMotion || staticCardMode) {
        ms.scrollPos = snap.activeWordIndex;
        ms.scrollVel = 0;
        ms.scrollTarget = snap.activeWordIndex;
      } else {
        // Preserve instantaneous velocity for seamless multi-word rapid scrolling
        ms.scrollTarget = snap.activeWordIndex;
      }
    }

    // Critically damped spring (~zeta 0.92) for silky velocity-preserving word transitions
    if (ms.scrollPos !== ms.scrollTarget || Math.abs(ms.scrollVel) > 0.005) {
      const stiffness = 225;
      const damping = 27.6;
      const h = dt * 0.5;
      for (let step = 0; step < 2; step++) {
        const accel =
          (ms.scrollTarget - ms.scrollPos) * stiffness - ms.scrollVel * damping;
        ms.scrollVel += accel * h;
        ms.scrollPos += ms.scrollVel * h;
      }
      if (
        Math.abs(ms.scrollTarget - ms.scrollPos) < 0.0012 &&
        Math.abs(ms.scrollVel) < 0.01
      ) {
        ms.scrollPos = ms.scrollTarget;
        ms.scrollVel = 0;
      }
    }

    ms.prevWords = snap.words;
    ms.prevActiveIdx = snap.activeWordIndex;
    ms.prevElapsedMs = snap.activeWordElapsedMs;
    ms.prevHidden = snap.hidden;

    const enterElapsed =
      p.reducedMotion || staticCardMode
        ? 999
        : Math.max(0, nowPerf - ms.lineEnterPerf);
    const enterT = Math.min(1, enterElapsed / 135);
    const layerAlpha = enterT * enterT * (3 - 2 * enterT);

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

    // Rebuild & upload line atlas ONLY when the lyric line or styling actually changes (~3.4s)
    const atlasSig = [
      snap.lineKey,
      Math.round(layout.fontSizePx),
      dprScale.toFixed(2),
      p.fontFamily,
      p.colors.textRgb.join(","),
    ].join("|");

    if (
      (atlasSig !== atlasStateRef.current.sig || !res.atlasUploadedOk) &&
      !snap.hidden
    ) {
      const entries = buildLineWordAtlas(
        atlasCanvas,
        snap.words,
        layout.fontSizePx,
        dprScale,
        p.fontFamily,
        p.colors
      );
      const validAtlas =
        entries.length > 0 &&
        atlasCanvas.width > 0 &&
        atlasCanvas.height > 0 &&
        atlasCanvas.width <= res.maxTexSize &&
        atlasCanvas.height <= res.maxTexSize;

      if (validAtlas) {
        // Clear any prior GL error before checking upload status
        while (gl.getError() !== gl.NO_ERROR) {
          // drain
        }
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, res.atlasTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          atlasCanvas
        );
        const uploadErr = gl.getError();
        if (uploadErr === gl.NO_ERROR) {
          atlasStateRef.current.sig = atlasSig;
          atlasStateRef.current.entries = entries;
          res.atlasUploadedOk = true;
        } else {
          // Upload failed — clear sig so we switch to safe Canvas2D fallback (never draw blank white boxes!)
          atlasStateRef.current.sig = "";
          res.atlasUploadedOk = false;
          glResRef.current = null;
          return;
        }
      } else {
        atlasStateRef.current.sig = "";
        res.atlasUploadedOk = false;
      }
    }

    // === PASS 1: Render 3-word perspective drum to GPU FBO ===
    gl.bindFramebuffer(gl.FRAMEBUFFER, res.fbo);
    gl.viewport(0, 0, pixW, pixH);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const drawDrumRows = (
      rows: typeof layout.rows,
      entries: AtlasWordEntry[],
      tex: WebGLTexture,
      texReady: boolean,
      alphaMul: number,
      yOffsetPx: number,
      scaleMul: number
    ) => {
      if (!texReady || rows.length === 0 || alphaMul <= 0.01) return;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(res.qAtlasLoc, 0);

      const ordered = [...rows].sort(
        (a, b) => Math.abs(b.delta) - Math.abs(a.delta)
      );

      for (const row of ordered) {
        const entry = entries[row.index];
        // NEVER draw a solid white cutout box without a valid uploaded glyph sprite!
        if (!entry || !isValidUv(entry.uvPlain) || !isValidUv(entry.uvInk)) continue;
        const rowAlpha = row.opacity * alphaMul;
        if (rowAlpha <= 0.01) continue;

        const rScaleX = row.scaleX * scaleMul;
        const rScaleY = row.scaleY * scaleMul;
        const absAngle = Math.abs(row.rotateXDeg);
        const sinTilt = absAngle < 3 ? 0 : Math.sin((row.rotateXDeg * Math.PI) / 180);
        const focalDist = Math.max(120, entry.stampH * 1.45);
        const centerY_ndc = (-(row.yPx + yOffsetPx)) / (cssH * 0.5);

        const isCutoutCrisp = row.cutoutStrength > 0.46;
        const boxAlpha = isCutoutCrisp
          ? Math.min(1, (row.cutoutStrength - 0.46) / 0.28)
          : 0;
        const inkBlend = isCutoutCrisp
          ? Math.min(1, (row.cutoutStrength - 0.46) / 0.22)
          : 0;

        if (boxAlpha > 0.02) {
          const boxHalfW_ndc = (entry.boxW * 0.5 * rScaleX) / (cssW * 0.5);
          const boxHalfH_px = entry.boxH * 0.5 * rScaleY;
          const boxHalfH_ndc = boxHalfH_px / (cssH * 0.5);
          const boxAlphaTotal = rowAlpha * boxAlpha;

          const shadowPadX = (entry.fontSizePx * 0.24 * rScaleX) / (cssW * 0.5);
          const shadowPadY_px = entry.fontSizePx * 0.22 * rScaleY;
          const shadowOffsetY_ndc =
            -(entry.fontSizePx * 0.05 * rScaleY) / (cssH * 0.5);
          gl.uniform1i(res.qModeLoc, 1);
          gl.uniform1f(res.qCenterYLoc, centerY_ndc + shadowOffsetY_ndc);
          gl.uniform2f(
            res.qHalfSizeNdcLoc,
            boxHalfW_ndc + shadowPadX,
            (boxHalfH_px + shadowPadY_px) / (cssH * 0.5)
          );
          gl.uniform1f(res.qHalfHPxLoc, boxHalfH_px + shadowPadY_px);
          gl.uniform1f(res.qSinTiltLoc, sinTilt);
          gl.uniform1f(res.qFocalDistLoc, focalDist);
          gl.uniform4f(res.qUvRectLoc, 0, 0, 1, 1);
          gl.uniform4f(res.qColorLoc, 0, 0, 0, boxAlphaTotal * 0.36);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

          const cr = (p.colors.cutoutRgb[0] / 255) * boxAlphaTotal;
          const cg = (p.colors.cutoutRgb[1] / 255) * boxAlphaTotal;
          const cb = (p.colors.cutoutRgb[2] / 255) * boxAlphaTotal;
          gl.uniform1i(res.qModeLoc, 0);
          gl.uniform1f(res.qCenterYLoc, centerY_ndc);
          gl.uniform2f(res.qHalfSizeNdcLoc, boxHalfW_ndc, boxHalfH_ndc);
          gl.uniform1f(res.qHalfHPxLoc, boxHalfH_px);
          gl.uniform1f(res.qSinTiltLoc, sinTilt);
          gl.uniform1f(res.qFocalDistLoc, focalDist);
          gl.uniform4f(res.qColorLoc, cr, cg, cb, boxAlphaTotal);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }

        const stampHalfW_ndc = (entry.stampW * 0.5 * rScaleX) / (cssW * 0.5);
        const stampHalfH_px = entry.stampH * 0.5 * rScaleY;
        const stampHalfH_ndc = stampHalfH_px / (cssH * 0.5);

        gl.uniform1i(res.qModeLoc, 2);
        gl.uniform1f(res.qCenterYLoc, centerY_ndc);
        gl.uniform2f(res.qHalfSizeNdcLoc, stampHalfW_ndc, stampHalfH_ndc);
        gl.uniform1f(res.qHalfHPxLoc, stampHalfH_px);
        gl.uniform1f(res.qSinTiltLoc, sinTilt);
        gl.uniform1f(res.qFocalDistLoc, focalDist);

        if (inkBlend < 0.99) {
          const plainA = rowAlpha * (1 - inkBlend);
          gl.uniform4f(res.qUvRectLoc, ...entry.uvPlain);
          gl.uniform4f(res.qColorLoc, 1, 1, 1, plainA);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
        if (inkBlend > 0.01) {
          const inkA = rowAlpha * inkBlend;
          gl.uniform4f(res.qUvRectLoc, ...entry.uvInk);
          gl.uniform4f(res.qColorLoc, 1, 1, 1, inkA);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }
    };

    const yTopPix = Math.max(
      0,
      Math.min(pixH, Math.round((0.5 - layout.clipTopPx / cssH) * pixH))
    );
    const yBotPix = Math.max(
      0,
      Math.min(pixH, Math.round((0.5 - layout.clipBottomPx / cssH) * pixH))
    );
    const clipH = Math.max(2, yTopPix - yBotPix);

    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, yBotPix, pixW, clipH);

    gl.useProgram(res.quadProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.posBuf);
    gl.enableVertexAttribArray(res.qPosLoc);
    gl.vertexAttribPointer(res.qPosLoc, 2, gl.FLOAT, false, 0, 0);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (ms.exiting) {
      const exitElapsed = Math.max(0, nowPerf - ms.exiting.startPerf);
      const exitDur = 145;
      if (exitElapsed >= exitDur) {
        ms.exiting = null;
      } else {
        const et = exitElapsed / exitDur;
        const exitEase = 1 - Math.pow(1 - et, 2.5);
        const exitLayout = computeGlyphDrumLayout(
          ms.exiting.words,
          ms.exiting.scrollPos,
          ms.exiting.activeIdx,
          ms.exiting.elapsedMs,
          sizeScale,
          cssW,
          cssH,
          p.mode,
          true
        );
        drawDrumRows(
          exitLayout.rows,
          ms.exiting.entries,
          res.prevAtlasTex,
          res.prevAtlasUploadedOk,
          1 - exitEase,
          -14 * exitEase,
          1 - 0.1 * exitEase
        );
      }
    }

    if (!snap.hidden) {
      drawDrumRows(
        layout.rows,
        atlasStateRef.current.entries,
        res.atlasTex,
        res.atlasUploadedOk,
        layerAlpha,
        0,
        1
      );
    }

    gl.disable(gl.SCISSOR_TEST);

    // === PASS 2: Project GPU FBO texture through Optical Fisheye Barrel Lens ===
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pixW, pixH);
    gl.useProgram(res.lensProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, res.drumTex);

    const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
    const rawBeat =
      activeAudio.active && !p.reducedMotion ? activeAudio.beatPulse : 0;
    ms.smoothedBeat += (rawBeat - ms.smoothedBeat) * (1 - Math.exp(-dt * 14));
    const pulse = 1 + ms.smoothedBeat * 0.075;
    const lens = computeGlyphLensUniforms(
      lensTime,
      pulse,
      p.reducedMotion,
      p.mode
    );

    gl.uniform1i(res.lTexLoc, 0);
    gl.uniform1f(res.lAspectLoc, cssW / Math.max(1, cssH));
    gl.uniform1f(res.lBarrelXLoc, lens.barrelX);
    gl.uniform1f(res.lBarrelYLoc, lens.barrelY);
    gl.uniform1f(res.lZoomLoc, lens.zoom);
    gl.uniform1f(res.lTiltLoc, lens.tiltRad);
    gl.uniform2f(res.lPanLoc, lens.panX, lens.panY);

    gl.bindBuffer(gl.ARRAY_BUFFER, res.posBuf);
    gl.enableVertexAttribArray(res.lPosLoc);
    gl.vertexAttribPointer(res.lPosLoc, 2, gl.FLOAT, false, 0, 0);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const staticCard = mode === "card" && !autoPlayDemo;

  useEffect(() => {
    if (staticCard || reducedMotion) {
      const nowPerf = typeof performance !== "undefined" ? performance.now() : 0;
      const lensTime = autoPlayDemo
        ? Math.max(0, nowPerf - SHARED_GLYPH_ORIGIN_PERF)
        : positionMs;
      renderSingleFrame(nowPerf, positionMs, lensTime);
    }
  });

  useEffect(() => {
    if (staticCard || reducedMotion) {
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
  }, [staticCard, reducedMotion]);

  return (
    <div
      ref={containerRef}
      aria-label={doc.lines[0]?.text ?? "Glyph"}
      className={`lyric-stage glyph-drum-stage mode-${mode} ${reducedMotion ? "is-reduced-motion" : ""
        }`}
    >
      <canvas ref={glCanvasRef} className="glyph-drum-gl-canvas" aria-hidden="true" />
      <canvas
        ref={fallbackCanvasRef}
        className="glyph-drum-gl-canvas"
        style={{ display: "none", position: "absolute", inset: 0 }}
        aria-hidden="true"
      />
    </div>
  );
};

export const GlyphDrumStage = React.memo(GlyphDrumStageInner);
