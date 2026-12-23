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
  staticMode?: boolean;
  isPlaying?: boolean;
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
uniform float u_chroma;
uniform float u_wave;

void main() {
  // Centered coordinates scaled for spherical fisheye barrel warp
  vec2 p = v_uv * 2.0 - 1.0;
  vec2 pa = vec2(p.x * u_aspect, p.y);
  float r2 = dot(pa, pa);

  // Inverse barrel mapping: center bulges forward, top/bottom edges bow inward
  float zoom = max(0.75, u_pop);
  vec2 src = (p * (1.0 + u_barrel * r2)) / zoom;
  // Extra vertical spherical pinch near left/right edges so top & bottom rows arc naturally
  src.y *= (1.0 + 0.16 * p.x * p.x);
  // Subtle kinetic horizontal CRT shimmer wave on active word hits
  src.x += u_wave * 0.008 * sin(p.y * 9.0 + u_wave * 4.0);

  vec2 suv = src * 0.5 + 0.5;
  if (suv.x < 0.002 || suv.x > 0.998 || suv.y < 0.002 || suv.y > 0.998) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec4 col = texture2D(u_tex, suv);
  if (u_chroma > 0.0002) {
    float rCh = texture2D(u_tex, clamp(suv - vec2(u_chroma, 0.0), 0.002, 0.998)).r;
    float bCh = texture2D(u_tex, clamp(suv + vec2(u_chroma, 0.0), 0.002, 0.998)).b;
    col.r = max(col.r, rCh * 0.92);
    col.b = max(col.b, bCh * 0.95);
    col.a = max(col.a, max(rCh, bCh) * 0.42);
  }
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
 * Breaks long lyric sentences into balanced 2-to-4-word phrases so Side B's
 * fisheye typography stays large, punchy, and visually consistent across every line.
 */
export function sliceActiveFisheyeChunk(
  words: TimedWord[],
  activeWordIndex: number
): { words: TimedWord[]; activeWordIndex: number; chunkIndex: number } {
  if (words.length === 0) {
    return { words, activeWordIndex: 0, chunkIndex: 0 };
  }

  const totalChars = words.reduce((sum, w) => sum + w.text.length, 0) + Math.max(0, words.length - 1);
  if (words.length <= 5 && totalChars <= 26) {
    const clamped = Math.max(0, Math.min(words.length - 1, activeWordIndex));
    return { words, activeWordIndex: clamped, chunkIndex: 0 };
  }

  const chunks: Array<{ start: number; end: number }> = [];
  let start = 0;
  while (start < words.length) {
    let end = start;
    let chars = 0;
    while (end < words.length) {
      const nextLen = words[end].text.length + (end > start ? 1 : 0);
      const count = end - start + 1;
      if (count > 1 && (count > 4 || chars + nextLen > 24)) {
        break;
      }
      chars += nextLen;
      end += 1;
    }
    chunks.push({ start, end });
    start = end;
  }

  // Avoid an orphan 1-word trailing chunk by borrowing 1 word from the previous chunk
  if (chunks.length >= 2) {
    const last = chunks[chunks.length - 1];
    const prev = chunks[chunks.length - 2];
    if (last.end - last.start === 1 && prev.end - prev.start >= 3) {
      prev.end -= 1;
      last.start -= 1;
    }
  }

  const clampedIdx = Math.max(0, Math.min(words.length - 1, activeWordIndex));
  let chunkIndex = 0;
  for (let i = 0; i < chunks.length; i++) {
    if (clampedIdx >= chunks[i].start && clampedIdx < chunks[i].end) {
      chunkIndex = i;
      break;
    }
  }

  const activeChunk = chunks[chunkIndex];
  return {
    words: words.slice(activeChunk.start, activeChunk.end),
    activeWordIndex: clampedIdx - activeChunk.start,
    chunkIndex,
  };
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
  chromaLoc: WebGLUniformLocation | null;
  waveLoc: WebGLUniformLocation | null;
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
    chromaLoc: gl.getUniformLocation(prog, "u_chroma"),
    waveLoc: gl.getUniformLocation(prog, "u_wave"),
  };
}

interface WordSprite {
  globalIdx: number;
  rowRole: "top" | "mid" | "bot";
  cx: number;
  cy: number;
  w: number;
  h: number;
  fontPx: number;
  sprite: HTMLCanvasElement;
}

/**
 * Analytical underdamped spring displacement from 1.0 (starts at 1.0, overshoots < 0, settles at 0.0).
 * 100% framerate-independent across 60Hz, 120Hz, 144Hz, and 240Hz displays.
 */
function springDisplacement(tSec: number, zeta: number, omega: number): number {
  if (tSec <= 0) return 1;
  if (tSec > 0.75) return 0;
  const wd = omega * Math.sqrt(Math.max(0.01, 1 - zeta * zeta));
  const decay = Math.exp(-zeta * omega * tSec);
  return decay * (Math.cos(wd * tSec) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * tSec));
}

/**
 * Pre-renders each word of the current line into its own crisp offscreen sprite
 * (called ONLY once when the line or canvas dimensions change).
 */
function buildLineWordSprites(
  words: TimedWord[],
  fontFamily: string,
  widthPx: number,
  heightPx: number
): WordSprite[] {
  if (words.length === 0) return [];
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");
  if (!mctx) return [];

  const rows = splitWordsIntoFisheyeRows(words);
  const padX = widthPx * 0.11;
  const maxTextW = widthPx - padX * 2;
  const cx = widthPx * 0.5;

  const rowSpecs = rows.map((row) => {
    const rawText = row.words.map((w) => w.text).join(" ");
    const baseRatio =
      row.role === "mid" ? 0.235 : row.role === "top" ? 0.195 : 0.145;
    let fontPx = Math.round(heightPx * baseRatio);
    mctx.font = `900 ${fontPx}px ${fontFamily}`;
    const measured = mctx.measureText(rawText).width;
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
  const sprites: WordSprite[] = [];

  for (const row of rowSpecs) {
    const yMid = curY + row.lineH * 0.5;
    curY += row.lineH;

    mctx.font = `900 ${row.fontPx}px ${fontFamily}`;
    const spaceW = mctx.measureText(" ").width * 0.85;
    const wordWidths = row.words.map((w) => mctx.measureText(w.text).width);
    const totalRowW =
      wordWidths.reduce((a, b) => a + b, 0) +
      Math.max(0, row.words.length - 1) * spaceW;

    let x = cx - totalRowW * 0.5;
    const isMid = row.role === "mid";
    const baseFill = isMid ? "#b896ff" : "#ffffff";
    const glowColor = isMid
      ? "rgba(138, 92, 255, 0.94)"
      : "rgba(176, 138, 255, 0.88)";
    const blur = Math.max(8, Math.round(row.fontPx * 0.26));
    const pad = Math.ceil(blur * 1.45) + 6;

    for (let i = 0; i < row.words.length; i++) {
      const w = row.words[i];
      const textW = Math.max(4, Math.ceil(wordWidths[i]));
      const textH = Math.max(8, Math.ceil(row.fontPx * 1.2));
      const sw = textW + pad * 2;
      const sh = textH + pad * 2;

      const sp = document.createElement("canvas");
      sp.width = sw;
      sp.height = sh;
      const sctx = sp.getContext("2d");
      if (sctx) {
        sctx.font = `900 ${row.fontPx}px ${fontFamily}`;
        sctx.textBaseline = "middle";
        sctx.textAlign = "center";

        // Outer neon glow pass
        sctx.save();
        sctx.shadowColor = glowColor;
        sctx.shadowBlur = blur;
        sctx.fillStyle = baseFill;
        sctx.fillText(w.text, sw * 0.5, sh * 0.5);
        sctx.restore();

        // Crisp core pass
        sctx.fillStyle = isMid ? "#c6abff" : "#ffffff";
        sctx.fillText(w.text, sw * 0.5, sh * 0.5);
      }

      sprites.push({
        globalIdx: w.globalIdx,
        rowRole: row.role,
        cx: x + wordWidths[i] * 0.5,
        cy: yMid,
        w: sw,
        h: sh,
        fontPx: row.fontPx,
        sprite: sp,
      });

      x += wordWidths[i] + spaceW;
    }
  }

  return sprites;
}

export const FisheyeLyricsCanvas: React.FC<FisheyeLyricsCanvasProps> = ({
  words,
  activeWordIndex,
  lineIndex,
  hidden,
  mode,
  fontFamily,
  sizeScale,
  staticMode = false,
  isPlaying = true,
  reducedMotion = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const srcCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRef = useRef<GlFisheyeState | null>(null);

  const spritesRef = useRef<WordSprite[]>([]);
  const wordTriggerPerfRef = useRef<Map<number, number>>(new Map());
  const lineTriggerPerfRef = useRef<number>(0);
  const lastLineKeyRef = useRef<string>("");
  const lastWordPulsePerfRef = useRef<number>(0);
  const lastActiveIdxRef = useRef<number>(-1);

  const cssW =
    mode === "card" ? 156 : Math.round(Math.min(500, 410 * Math.max(0.78, sizeScale)));
  const cssH =
    mode === "card" ? 104 : Math.round(Math.min(330, 265 * Math.max(0.78, sizeScale)));

  const dpr = mode === "card" ? 1.5 : Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  const pxW = Math.max(120, Math.round(cssW * dpr));
  const pxH = Math.max(80, Math.round(cssH * dpr));

  const lineKey = `${lineIndex}::${words.map((w) => w.text).join("|")}::${fontFamily}::${pxW}x${pxH}`;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    if (!srcCanvasRef.current) {
      srcCanvasRef.current = document.createElement("canvas");
    }
    if (srcCanvasRef.current.width !== pxW || srcCanvasRef.current.height !== pxH) {
      srcCanvasRef.current.width = pxW;
      srcCanvasRef.current.height = pxH;
    }

    if (!glRef.current) {
      glRef.current = initGl(canvas);
    }

    const now = performance.now();

    // Rebuild word sprites only when the line text/font/size changes
    if (lastLineKeyRef.current !== lineKey) {
      lastLineKeyRef.current = lineKey;
      spritesRef.current = buildLineWordSprites(words, fontFamily, pxW, pxH);
      wordTriggerPerfRef.current.clear();
      lineTriggerPerfRef.current = now;
      lastActiveIdxRef.current = -1;
    }

    // Trigger spring reveal for every newly active word up to activeWordIndex
    if (!hidden) {
      for (let i = 0; i <= activeWordIndex; i++) {
        if (!wordTriggerPerfRef.current.has(i)) {
          // Slight stagger if multiple words appear together on initial seek
          const stagger = Math.max(0, i - Math.max(0, lastActiveIdxRef.current + 1)) * 45;
          wordTriggerPerfRef.current.set(i, now + stagger);
        }
      }
      if (activeWordIndex !== lastActiveIdxRef.current && activeWordIndex >= 0) {
        lastWordPulsePerfRef.current = now;
        lastActiveIdxRef.current = activeWordIndex;
      }
    }

    const instantStatic = staticMode || reducedMotion;

    const renderFrame = (frameNow: number): boolean => {
      const src = srcCanvasRef.current;
      if (!src) return false;
      const ctx = src.getContext("2d");
      if (!ctx) return false;

      ctx.clearRect(0, 0, pxW, pxH);

      let needsMoreFrames = false;
      let linePopZoom = 1.0;
      let chromaSplit = 0.0;
      let waveAmount = 0.0;

      if (!hidden && spritesRef.current.length > 0) {
        if (!instantStatic) {
          const lineElapsedSec = (frameNow - lineTriggerPerfRef.current) / 1000;
          const lineDisp = springDisplacement(lineElapsedSec, 0.64, 17.5);
          if (Math.abs(lineDisp) > 0.002) needsMoreFrames = true;

          const pulseElapsedSec = (frameNow - lastWordPulsePerfRef.current) / 1000;
          const wordPulse =
            pulseElapsedSec < 0.45
              ? Math.exp(-pulseElapsedSec * 11) * Math.sin(pulseElapsedSec * 26) * 0.028
              : 0;
          if (pulseElapsedSec < 0.45) needsMoreFrames = true;

          // Kinetic RGB phosphor split + subtle CRT horizontal ripple on word arrival
          if (pulseElapsedSec < 0.28) {
            const decay = Math.exp(-pulseElapsedSec * 13);
            chromaSplit = (mode === "card" ? 0.003 : 0.0065) * decay;
            waveAmount = decay * Math.sin(pulseElapsedSec * 28);
          }

          linePopZoom = 1.0 - lineDisp * 0.072 + wordPulse;
          if (isPlaying) {
            needsMoreFrames = true;
          }
        }

        for (const sp of spritesRef.current) {
          const isStaticAll = staticMode;
          const trigPerf = wordTriggerPerfRef.current.get(sp.globalIdx);

          if (!isStaticAll && trigPerf === undefined) {
            // Upcoming word: not yet appeared!
            continue;
          }

          let alpha = 1;
          let scaleX = 1;
          let scaleY = 1;
          let dx = 0;
          let dy = 0;
          let rot = 0;

          if (!instantStatic && trigPerf !== undefined) {
            const tSec = (frameNow - trigPerf) / 1000;
            if (tSec < 0) {
              needsMoreFrames = true;
              continue;
            }
            const disp = springDisplacement(tSec, 0.50, 21.5);
            if (tSec < 0.74 || Math.abs(disp) > 0.002) {
              needsMoreFrames = true;
            }
            alpha = Math.min(1, tSec / 0.085);

            // Kinetic squash-and-stretch + alternating directional sweep + micro-tilt
            const dir = sp.rowRole === "mid" ? 1 : -1;
            const tiltSign = sp.globalIdx % 2 === 0 ? -1 : 1;
            scaleX = 1.0 - 0.36 * disp;
            scaleY = 1.0 - 0.14 * disp + 0.16 * Math.sin(Math.min(1, tSec * 6.5) * Math.PI) * Math.exp(-tSec * 7);
            dx = dir * sp.fontPx * 0.22 * disp;
            dy = sp.fontPx * 0.18 * disp;
            rot = tiltSign * 0.055 * disp;

            // Gentle continuous kinetic float while music is playing
            if (isPlaying && mode !== "card") {
              const phase = frameNow * 0.0026 + sp.globalIdx * 0.92;
              dy += Math.sin(phase) * (sp.fontPx * 0.028);
              rot += Math.cos(phase * 0.78) * 0.008;
            }
          }

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(sp.cx + dx, sp.cy + dy);
          if (Math.abs(rot) > 0.0002) {
            ctx.rotate(rot);
          }
          if (Math.abs(scaleX - 1) > 0.0005 || Math.abs(scaleY - 1) > 0.0005) {
            ctx.scale(scaleX, scaleY);
          }
          ctx.drawImage(sp.sprite, -sp.w * 0.5, -sp.h * 0.5);
          ctx.restore();
        }
      }

      const state = glRef.current;
      if (!state) {
        const ctx2 = canvas.getContext("2d");
        if (ctx2) {
          ctx2.clearRect(0, 0, pxW, pxH);
          ctx2.drawImage(src, 0, 0);
        }
        return needsMoreFrames;
      }

      const { gl } = state;
      gl.viewport(0, 0, pxW, pxH);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
      gl.bindTexture(gl.TEXTURE_2D, state.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);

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
      gl.uniform1f(state.popLoc, linePopZoom);
      gl.uniform1f(state.scanLoc, mode === "card" ? 42.0 : 96.0);
      gl.uniform1f(state.chromaLoc, chromaSplit);
      gl.uniform1f(state.waveLoc, waveAmount);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      return needsMoreFrames;
    };

    if (instantStatic) {
      renderFrame(now);
      return;
    }

    let raf = 0;
    let alive = true;
    const loop = (t: number) => {
      if (!alive) return;
      const keepGoing = renderFrame(t);
      if (keepGoing) {
        raf = requestAnimationFrame(loop);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [lineKey, words, activeWordIndex, hidden, mode, fontFamily, pxW, pxH, staticMode, isPlaying, reducedMotion]);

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
