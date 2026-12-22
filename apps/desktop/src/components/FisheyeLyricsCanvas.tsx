import React, { useEffect, useRef } from "react";
import { TimedWord } from "../utils/wordSync";

interface FisheyeLyricsCanvasProps {
  words: TimedWord[];
  activeWordIndex: number;
  lineIndex: number;
  hidden: boolean;
  mode: "hero" | "overlay" | "card";
  fontFamily: string;
  sizeScale: number;
  beatPulse?: number;
  reducedMotion?: boolean;
}

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_aspect;
uniform float u_barrel;
uniform float u_pop;
uniform float u_scanLines;

void main() {
  // Centered coordinates scaled for spherical fisheye barrel warp
  vec2 p = v_uv * 2.0 - 1.0;
  vec2 pa = vec2(p.x * u_aspect, p.y);
  float r2 = dot(pa, pa);

  // Inverse barrel mapping: center bulges forward, top/bottom edges bow inward
  float zoom = 1.0 + (1.0 - u_pop) * 0.08;
  vec2 src = (p * (1.0 + u_barrel * r2)) / zoom;
  // Extra vertical spherical pinch near left/right edges so top & bottom rows arc naturally
  src.y *= (1.0 + 0.16 * p.x * p.x);

  vec2 suv = src * 0.5 + 0.5;
  if (suv.x < 0.002 || suv.x > 0.998 || suv.y < 0.002 || suv.y > 0.998) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec4 col = texture2D(u_tex, suv);
  if (col.a < 0.004) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // Subtle CRT scanline texture across lit text (matched to reference)
  float scan = 0.91 + 0.09 * sin(suv.y * u_scanLines * 6.2831853);
  col.rgb *= scan;

  gl_FragColor = col;
}
`;

interface RowBucket {
  words: Array<{ text: string; globalIdx: number }>;
  role: "top" | "mid" | "bot";
}

/**
 * Splits a lyric line into 2 or 3 chunky stacked rows like the fisheye reference
 * ("if this" / "world" / "were mine").
 */
export function splitWordsIntoFisheyeRows(words: TimedWord[]): RowBucket[] {
  const n = words.length;
  if (n === 0) return [];
  if (n === 1) {
    return [{ words: [{ text: words[0].text, globalIdx: 0 }], role: "mid" }];
  }
  if (n === 2) {
    return [
      { words: [{ text: words[0].text, globalIdx: 0 }], role: "top" },
      { words: [{ text: words[1].text, globalIdx: 1 }], role: "mid" },
    ];
  }
  if (n === 3) {
    return [
      { words: [{ text: words[0].text, globalIdx: 0 }], role: "top" },
      { words: [{ text: words[1].text, globalIdx: 1 }], role: "mid" },
      { words: [{ text: words[2].text, globalIdx: 2 }], role: "bot" },
    ];
  }

  // 4+ words: top ~35%, middle punchy ~1-2 words, bottom rest
  const topCount = Math.max(1, Math.min(2, Math.round(n * 0.34)));
  const midCount = n >= 6 ? 2 : 1;
  const botStart = Math.min(n - 1, topCount + midCount);

  return [
    {
      words: words.slice(0, topCount).map((w, i) => ({ text: w.text, globalIdx: i })),
      role: "top",
    },
    {
      words: words
        .slice(topCount, botStart)
        .map((w, i) => ({ text: w.text, globalIdx: topCount + i })),
      role: "mid",
    },
    {
      words: words
        .slice(botStart)
        .map((w, i) => ({ text: w.text, globalIdx: botStart + i })),
      role: "bot",
    },
  ];
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  src: string
): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

interface GlFisheyeState {
  gl: WebGLRenderingContext;
  prog: WebGLProgram;
  buf: WebGLBuffer;
  tex: WebGLTexture;
  posLoc: number;
  texLoc: WebGLUniformLocation | null;
  aspectLoc: WebGLUniformLocation | null;
  barrelLoc: WebGLUniformLocation | null;
  popLoc: WebGLUniformLocation | null;
  scanLoc: WebGLUniformLocation | null;
}

function initGl(canvas: HTMLCanvasElement): GlFisheyeState | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  });
  if (!gl) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }

  const buf = gl.createBuffer();
  const tex = gl.createTexture();
  if (!buf || !tex) {
    gl.deleteProgram(prog);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );

  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  return {
    gl,
    prog,
    buf,
    tex,
    posLoc: gl.getAttribLocation(prog, "a_pos"),
    texLoc: gl.getUniformLocation(prog, "u_tex"),
    aspectLoc: gl.getUniformLocation(prog, "u_aspect"),
    barrelLoc: gl.getUniformLocation(prog, "u_barrel"),
    popLoc: gl.getUniformLocation(prog, "u_pop"),
    scanLoc: gl.getUniformLocation(prog, "u_scanLines"),
  };
}

/**
 * Draws the 3-row stacked purple-and-white geometric typography onto an offscreen
 * Canvas2D texture (called ONLY on discrete word/line transitions).
 */
function paintFisheyeSourceTexture(
  srcCanvas: HTMLCanvasElement,
  words: TimedWord[],
  activeWordIndex: number,
  hidden: boolean,
  fontFamily: string,
  widthPx: number,
  heightPx: number
) {
  if (srcCanvas.width !== widthPx || srcCanvas.height !== heightPx) {
    srcCanvas.width = widthPx;
    srcCanvas.height = heightPx;
  }
  const ctx = srcCanvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, widthPx, heightPx);
  if (hidden || words.length === 0) return;

  const rows = splitWordsIntoFisheyeRows(words);
  const padX = widthPx * 0.1;
  const maxTextW = widthPx - padX * 2;
  const cx = widthPx * 0.5;

  // Base sizes per row role: middle row largest & boldest, bottom compact
  const rowSpecs = rows.map((row) => {
    const rawText = row.words.map((w) => w.text).join(" ");
    const baseRatio =
      row.role === "mid" ? 0.235 : row.role === "top" ? 0.195 : 0.145;
    let fontPx = Math.round(heightPx * baseRatio);
    ctx.font = `900 ${fontPx}px ${fontFamily}`;
    const measured = ctx.measureText(rawText).width;
    if (measured > maxTextW && measured > 0) {
      fontPx = Math.max(14, Math.floor(fontPx * (maxTextW / measured)));
    }
    return {
      ...row,
      fontPx,
      lineH: fontPx * 0.94,
    };
  });

  const totalH = rowSpecs.reduce((acc, r) => acc + r.lineH, 0);
  let curY = (heightPx - totalH) * 0.5;

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  for (const row of rowSpecs) {
    const yMid = curY + row.lineH * 0.5;
    curY += row.lineH;

    ctx.font = `900 ${row.fontPx}px ${fontFamily}`;
    const spaceW = ctx.measureText(" ").width * 0.85;
    const wordWidths = row.words.map((w) => ctx.measureText(w.text).width);
    const totalRowW =
      wordWidths.reduce((a, b) => a + b, 0) +
      Math.max(0, row.words.length - 1) * spaceW;

    let x = cx - totalRowW * 0.5;
    const isMid = row.role === "mid";
    const baseFill = isMid ? "#b896ff" : "#ffffff";
    const glowColor = isMid
      ? "rgba(138, 92, 255, 0.92)"
      : "rgba(176, 138, 255, 0.86)";

    for (let i = 0; i < row.words.length; i++) {
      const w = row.words[i];
      const isLit = w.globalIdx <= activeWordIndex;
      const isCurrent = w.globalIdx === activeWordIndex;

      ctx.save();
      ctx.globalAlpha = isLit ? 1 : 0.24;
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = isCurrent
        ? Math.max(10, row.fontPx * 0.34)
        : isLit
          ? Math.max(7, row.fontPx * 0.22)
          : Math.max(3, row.fontPx * 0.1);
      ctx.fillStyle = baseFill;
      ctx.fillText(w.text, x, yMid);

      // Subtle second crisp pass on active/lit words for bright neon core
      if (isLit) {
        ctx.shadowBlur = 0;
        ctx.fillStyle = isCurrent && isMid ? "#cbb2ff" : baseFill;
        ctx.fillText(w.text, x, yMid);
      }
      ctx.restore();

      x += wordWidths[i] + spaceW;
    }
  }
}

export const FisheyeLyricsCanvas: React.FC<FisheyeLyricsCanvasProps> = ({
  words,
  activeWordIndex,
  lineIndex,
  hidden,
  mode,
  fontFamily,
  sizeScale,
  reducedMotion = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const srcCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRef = useRef<GlFisheyeState | null>(null);
  const popStartRef = useRef<number>(0);

  // Dimensions tuned cleanly for hero, overlay, and card
  const cssW =
    mode === "card" ? 156 : Math.round(Math.min(500, 410 * Math.max(0.78, sizeScale)));
  const cssH =
    mode === "card" ? 104 : Math.round(Math.min(330, 265 * Math.max(0.78, sizeScale)));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = mode === "card" ? 1.5 : Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.max(120, Math.round(cssW * dpr));
    const pxH = Math.max(80, Math.round(cssH * dpr));
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    if (!srcCanvasRef.current) {
      srcCanvasRef.current = document.createElement("canvas");
    }
    paintFisheyeSourceTexture(
      srcCanvasRef.current,
      words,
      activeWordIndex,
      hidden,
      fontFamily,
      pxW,
      pxH
    );

    if (!glRef.current) {
      glRef.current = initGl(canvas);
    }

    const state = glRef.current;
    if (!state) {
      // Clean Canvas2D fallback if WebGL context is unavailable
      const ctx2 = canvas.getContext("2d");
      if (ctx2 && srcCanvasRef.current) {
        ctx2.clearRect(0, 0, pxW, pxH);
        ctx2.drawImage(srcCanvasRef.current, 0, 0);
      }
      return;
    }

    const { gl } = state;
    gl.viewport(0, 0, pxW, pxH);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.bindTexture(gl.TEXTURE_2D, state.tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      srcCanvasRef.current
    );

    const drawFrame = (popVal: number) => {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(state.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, state.buf);
      gl.enableVertexAttribArray(state.posLoc);
      gl.vertexAttribPointer(state.posLoc, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, state.tex);
      gl.uniform1i(state.texLoc, 0);
      gl.uniform1f(state.aspectLoc, pxW / Math.max(1, pxH));
      gl.uniform1f(state.barrelLoc, 0.34);
      gl.uniform1f(state.popLoc, popVal);
      gl.uniform1f(state.scanLoc, mode === "card" ? 42.0 : 96.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    if (reducedMotion || mode === "card") {
      drawFrame(1.0);
      return;
    }

    popStartRef.current = performance.now();
    let raf = 0;
    let alive = true;
    const animatePop = (now: number) => {
      if (!alive) return;
      const t = Math.min(1, (now - popStartRef.current) / 210);
      // Crisp ease-out settle (0.93 -> 1.0)
      const eased = 1 - Math.pow(1 - t, 3);
      drawFrame(0.93 + 0.07 * eased);
      if (t < 1) {
        raf = requestAnimationFrame(animatePop);
      }
    };
    raf = requestAnimationFrame(animatePop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [words, activeWordIndex, lineIndex, hidden, mode, fontFamily, cssW, cssH, reducedMotion]);

  // Clean up WebGL resources on unmount
  useEffect(() => {
    return () => {
      const state = glRef.current;
      if (state) {
        state.gl.deleteTexture(state.tex);
        state.gl.deleteBuffer(state.buf);
        state.gl.deleteProgram(state.prog);
        glRef.current = null;
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="cassette-fisheye-canvas"
      style={{ width: `${cssW}px`, height: `${cssH}px` }}
      aria-hidden="true"
    />
  );
};
