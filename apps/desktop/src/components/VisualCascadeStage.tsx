import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  GlyphChoreography,
  VisualStageMode,
  computeGlyphAmbientTransform,
  computeGlyphChoreography,
  computeGlyphWordDynamics,
  pickContrastInk,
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

interface DiscreteGlyphState {
  lineIndex: number;
  lineKey: string;
  lineText: string;
  words: TimedWord[];
  activeWordIndex: number;
  prevLineText: string | null;
  nextLineText: string | null;
  hidden: boolean;
}

interface ExitingGlyphChunk {
  key: string;
  choreo: GlyphChoreography;
}

interface PlateRect {
  x: number;
  y: number;
  w: number;
  h: number;
  ready: boolean;
}

const SHARED_GLYPH_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

function extractGlyphSnapshot(doc: LyricsDocument, posMs: number): DiscreteGlyphState {
  const frame = computeActiveFrame(doc, posMs);
  const hidden = frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
  return {
    lineIndex: frame.lineIndex,
    lineKey: `${doc.trackKey}::${frame.line?.id ?? `line-${frame.lineIndex}`}`,
    lineText: frame.line?.text ?? "",
    words: frame.words,
    activeWordIndex: Math.max(0, frame.activeWordIndex),
    prevLineText: frame.prevLines[frame.prevLines.length - 1]?.text ?? null,
    nextLineText: frame.nextLines[0]?.text ?? null,
    hidden,
  };
}

function isSerifUserFont(fontId: string): boolean {
  return /georgia|fraunces|bodoni|instrument|playfair/i.test(fontId);
}

/**
 * High-contrast Swiss Kinetic Viewfinder stage (`Glyph` / id: "visual").
 * Renders crisp editorial typography on any wallpaper or pitch-black background using a
 * damped-spring GPU sliding accent highlighter slab, Fraunces–sans scale contrast, and
 * monotonic VSync clock synchronization without React per-frame overhead.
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
  const stageRef = useRef<HTMLDivElement | null>(null);
  const slotRef = useRef<HTMLDivElement | null>(null);
  const plateRef = useRef<HTMLDivElement | null>(null);
  const wordRefs = useRef<Map<number, HTMLSpanElement>>(new Map());

  const plateCurrentRef = useRef<PlateRect>({ x: 0, y: 0, w: 0, h: 0, ready: false });
  const plateTargetRef = useRef<PlateRect>({ x: 0, y: 0, w: 0, h: 0, ready: false });
  const lastPlateChunkRef = useRef<string>("");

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

  const sizeScale =
    mode === "card" ? 0.43 : (preferences.lyricSizePercent || 100) / 100;
  const effScale = mode === "hero" ? Math.min(sizeScale, 1.12) : sizeScale;

  const baseFontFamily = resolveFontFamily(preferences.lyricFont);
  const displaySerifFamily = isSerifUserFont(preferences.lyricFont)
    ? baseFontFamily
    : '"Fraunces", "Instrument Serif", Georgia, serif';

  const colors = useMemo(() => {
    const accent = preferences.matchAlbumCover
      ? mode === "hero" || mode === "card"
        ? "#99f6e4"
        : palette.accent || "#99f6e4"
      : preferences.lyricHighlightColor || palette.accent || "#99f6e4";
    return {
      text: preferences.matchAlbumCover
        ? "#ffffff"
        : preferences.lyricTextColor || "#ffffff",
      accentBg: accent,
      accentInk: pickContrastInk(accent),
    };
  }, [
    preferences.matchAlbumCover,
    preferences.lyricTextColor,
    preferences.lyricHighlightColor,
    palette.accent,
    mode,
  ]);

  const initialPos = useMemo(() => {
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_GLYPH_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const currentTimeRef = useRef<number>(initialPos);

  const [snap, setSnap] = useState<DiscreteGlyphState>(() =>
    extractGlyphSnapshot(doc, initialPos)
  );
  const snapRef = useRef(snap);
  snapRef.current = snap;

  const choreo = useMemo(
    () =>
      computeGlyphChoreography(
        snap.words,
        snap.activeWordIndex,
        snap.prevLineText,
        snap.nextLineText,
        mode,
        reducedMotion
      ),
    [
      snap.words,
      snap.activeWordIndex,
      snap.prevLineText,
      snap.nextLineText,
      mode,
      reducedMotion,
    ]
  );
  const choreoRef = useRef(choreo);
  choreoRef.current = choreo;

  const chunkSignature = `${snap.lineKey}::c-${choreo.chunkIndex}`;
  const prevChunkRef = useRef<{ sig: string; hidden: boolean; choreo: GlyphChoreography }>({
    sig: chunkSignature,
    hidden: snap.hidden,
    choreo,
  });

  const [exitingChunk, setExitingChunk] = useState<ExitingGlyphChunk | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (mode === "card") {
      const next = extractGlyphSnapshot(doc, positionMs);
      const cur = snapRef.current;
      if (
        next.lineKey !== cur.lineKey ||
        next.activeWordIndex !== cur.activeWordIndex ||
        next.hidden !== cur.hidden
      ) {
        setSnap(next);
      }
      currentTimeRef.current = positionMs;
    }
  }, [doc, mode, positionMs]);

  useEffect(() => {
    const prev = prevChunkRef.current;
    prevChunkRef.current = { sig: chunkSignature, hidden: snap.hidden, choreo };

    if (mode === "card" || reducedMotion) {
      setExitingChunk(null);
      return;
    }

    if (prev.sig !== chunkSignature && !prev.hidden && prev.choreo.rows.length > 0) {
      const prevTrack = prev.sig.split("::")[0];
      const nextTrack = chunkSignature.split("::")[0];
      if (prevTrack === nextTrack) {
        setExitingChunk({
          key: `${prev.sig}::exit::${chunkSignature}`,
          choreo: prev.choreo,
        });
        if (exitTimerRef.current !== null) {
          window.clearTimeout(exitTimerRef.current);
        }
        exitTimerRef.current = window.setTimeout(() => {
          setExitingChunk(null);
          exitTimerRef.current = null;
        }, 160);
      } else {
        setExitingChunk(null);
      }
    }
  }, [chunkSignature, snap.hidden, choreo, mode, reducedMotion]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  // Measure active word bounding rect cleanly whenever active word or chunk changes (0 per-frame DOM reads!)
  const measureActiveWordRect = () => {
    const slotEl = slotRef.current;
    const plateEl = plateRef.current;
    if (!slotEl || !plateEl || snapRef.current.hidden) {
      plateTargetRef.current.ready = false;
      if (plateEl) plateEl.style.opacity = "0";
      return;
    }

    const activeEl = wordRefs.current.get(snapRef.current.activeWordIndex);
    if (!activeEl) {
      plateTargetRef.current.ready = false;
      plateEl.style.opacity = "0";
      return;
    }

    const slotRect = slotEl.getBoundingClientRect();
    const wordRect = activeEl.getBoundingClientRect();
    const sx = slotRect.width / Math.max(1, slotEl.offsetWidth);
    const sy = slotRect.height / Math.max(1, slotEl.offsetHeight);

    const padX = mode === "card" ? 8 : 16 * effScale;
    const padY = mode === "card" ? 3 : 5 * effScale;

    const target: PlateRect = {
      x: (wordRect.left - slotRect.left) / sx - padX,
      y: (wordRect.top - slotRect.top) / sy - padY,
      w: wordRect.width / sx + padX * 2,
      h: wordRect.height / sy + padY * 2,
      ready: true,
    };

    const isNewChunk = lastPlateChunkRef.current !== chunkSignature;
    lastPlateChunkRef.current = chunkSignature;
    plateTargetRef.current = target;

    // Snap immediately on first paint, reduced motion, card mode, or new phrase chunk
    // so the plate starts cleanly around the entering lead word without cross-screen whip
    if (mode === "card" || reducedMotion || !plateCurrentRef.current.ready || isNewChunk) {
      plateCurrentRef.current = { ...target };
      plateEl.style.transform = `translate3d(${target.x.toFixed(2)}px, ${target.y.toFixed(
        2
      )}px, 0) scale(${(target.w / 100).toFixed(4)}, ${(target.h / 100).toFixed(4)})`;
      plateEl.style.opacity = "1";
    }
  };

  useLayoutEffect(() => {
    measureActiveWordRect();

    // Update static dynamics immediately for card / reduced-motion modes
    const pos = mode === "card" ? positionMs : currentTimeRef.current;
    for (const row of choreo.rows) {
      for (const w of row.words) {
        const el = wordRefs.current.get(w.index);
        if (!el) continue;
        const dyn = computeGlyphWordDynamics(w, pos, reducedMotion);
        el.style.setProperty("--word-lift", dyn.lift.toFixed(3));
        el.style.setProperty("--underline-scale", dyn.underlineScale.toFixed(3));
      }
    }
    if ((reducedMotion || mode === "card") && stageRef.current) {
      stageRef.current.style.transform = computeGlyphAmbientTransform(pos, 1, reducedMotion, mode);
    }
  });

  // Re-measure cleanly after web fonts load or slot resizes
  useEffect(() => {
    let alive = true;
    const ro =
      typeof ResizeObserver !== "undefined" && slotRef.current
        ? new ResizeObserver(() => {
            if (alive) measureActiveWordRect();
          })
        : null;
    if (ro && slotRef.current) {
      ro.observe(slotRef.current);
    }
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (alive) measureActiveWordRect();
      });
    }
    return () => {
      alive = false;
      ro?.disconnect();
    };
  }, [mode, effScale]);

  // Unified native-vsync compositor loop (zero React re-renders per frame)
  useEffect(() => {
    if (mode === "card") {
      return;
    }

    let raf = 0;
    let lastPerf = 0;
    let disposed = false;

    const tick = (nowPerf: number) => {
      if (disposed) return;
      const p = propsRef.current;
      const dt = lastPerf === 0 ? 16.6667 : Math.min(48, Math.max(1, nowPerf - lastPerf));
      lastPerf = nowPerf;
      const cycleMs = Math.max(3400, p.doc.lines.length * 3400);

      let renderPosMs: number;
      if (p.autoPlayDemo) {
        renderPosMs = p.reducedMotion
          ? 1600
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

      const ambientTime = p.autoPlayDemo
        ? nowPerf - SHARED_GLYPH_ORIGIN_PERF
        : renderPosMs;
      currentTimeRef.current = renderPosMs;

      if (stageRef.current) {
        const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
        const pulse =
          activeAudio.active && !p.reducedMotion
            ? 1 + activeAudio.beatPulse * 0.055
            : 1;
        stageRef.current.style.transform = computeGlyphAmbientTransform(
          ambientTime,
          pulse,
          p.reducedMotion,
          p.mode
        );
      }

      // Exponential critically-damped glide of the Swiss focus plate (GPU transform only!)
      if (plateRef.current && plateTargetRef.current.ready && !p.reducedMotion) {
        const tgt = plateTargetRef.current;
        const cur = plateCurrentRef.current;
        const alpha = 1 - Math.exp(-dt / 38);
        cur.x += (tgt.x - cur.x) * alpha;
        cur.y += (tgt.y - cur.y) * alpha;
        cur.w += (tgt.w - cur.w) * alpha;
        cur.h += (tgt.h - cur.h) * alpha;
        cur.ready = true;
        plateRef.current.style.transform = `translate3d(${cur.x.toFixed(2)}px, ${cur.y.toFixed(
          2
        )}px, 0) scale(${(cur.w / 100).toFixed(4)}, ${(cur.h / 100).toFixed(4)})`;
        plateRef.current.style.opacity = "1";
      }

      // GPU underline progress sweep on active word
      for (const row of choreoRef.current.rows) {
        for (const w of row.words) {
          const el = wordRefs.current.get(w.index);
          if (!el) continue;
          const dyn = computeGlyphWordDynamics(w, renderPosMs, p.reducedMotion);
          el.style.setProperty("--word-lift", dyn.lift.toFixed(3));
          el.style.setProperty("--underline-scale", dyn.underlineScale.toFixed(3));
        }
      }

      const next = extractGlyphSnapshot(p.doc, renderPosMs);
      const cur = snapRef.current;
      if (
        next.lineKey !== cur.lineKey ||
        next.activeWordIndex !== cur.activeWordIndex ||
        next.hidden !== cur.hidden
      ) {
        snapRef.current = next;
        setSnap(next);
      }

      if (!p.reducedMotion) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [mode, reducedMotion]);

  const roleScaleFor = (role: "hero" | "counter" | "micro"): number => {
    if (role === "hero") return 2.92 * effScale;
    if (role === "micro") return mode === "card" ? 0.66 : 0.96 * effScale;
    return 1.98 * effScale;
  };

  const renderPhraseRows = (
    data: GlyphChoreography,
    keyPrefix: string,
    staticChars: boolean,
    bindRefs: boolean
  ) => {
    const samplePos = mode === "card" ? positionMs : currentTimeRef.current;

    return (
      <div
        className="glyph-rows-wrap"
        style={{ "--glyph-scale": effScale } as React.CSSProperties}
      >
        {data.rows.map((row) => (
          <div
            key={`${keyPrefix}-r-${row.rowIndex}`}
            className="glyph-phrase-row"
            style={{
              transform: `translate3d(${row.offsetPercent}%, 0, 0)`,
            }}
          >
            {row.words.map((w) => {
              const stateClass = w.active
                ? "is-active"
                : w.passed
                  ? "is-passed"
                  : "is-upcoming";
              const dyn = computeGlyphWordDynamics(w, samplePos, reducedMotion);
              const fontSizeRem = roleScaleFor(w.role);
              const wordFamily =
                w.role === "hero" ? displaySerifFamily : baseFontFamily;

              return (
                <span
                  key={`${keyPrefix}-w-${w.index}`}
                  ref={
                    bindRefs
                      ? (el) => {
                          if (el) wordRefs.current.set(w.index, el);
                          else wordRefs.current.delete(w.index);
                        }
                      : undefined
                  }
                  className={`glyph-word ${stateClass} role-${w.role}`}
                  style={
                    {
                      fontSize: `${fontSizeRem}rem`,
                      fontFamily: wordFamily,
                      color: w.active && bindRefs ? colors.accentInk : colors.text,
                      "--word-lift": dyn.lift.toFixed(3),
                      "--underline-scale": dyn.underlineScale.toFixed(3),
                    } as React.CSSProperties
                  }
                >
                  <span className="glyph-word-mask">
                    {w.chars.map((cf) => (
                      <span
                        key={cf.globalCharIndex}
                        className={`glyph-char ${staticChars ? "is-static" : ""}`}
                        style={
                          staticChars
                            ? undefined
                            : ({ animationDelay: `${cf.delayMs}ms` } as React.CSSProperties)
                        }
                      >
                        {cf.char}
                      </span>
                    ))}
                  </span>

                  <span
                    className="glyph-underline-sweep"
                    style={{ backgroundColor: colors.accentInk }}
                  />
                </span>
              );
            })}
          </div>
        ))}
      </div>
    );
  };

  if (snap.hidden && !exitingChunk) {
    return null;
  }

  const staticMode = reducedMotion || mode === "card";

  return (
    <div
      aria-label={snap.lineText}
      className={`lyric-stage glyph-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
      style={{ fontFamily: baseFontFamily }}
    >
      <div ref={stageRef} className="glyph-ambient-body" aria-hidden="true">
        {mode !== "card" && choreo.prevHintText && (
          <div
            className="glyph-context-whisper is-prev"
            style={{ fontSize: `${0.76 * effScale}rem` }}
          >
            {choreo.prevHintText}
          </div>
        )}

        <div ref={slotRef} className="glyph-center-slot">
          {/* GPU-gliding Swiss Focus Highlighter Plate */}
          <div
            ref={plateRef}
            className="glyph-focus-plate"
            style={{ backgroundColor: colors.accentBg }}
          />

          {exitingChunk && (
            <div key={exitingChunk.key} className="glyph-layer is-exiting">
              {renderPhraseRows(exitingChunk.choreo, exitingChunk.key, true, false)}
            </div>
          )}
          {!snap.hidden && (
            <div key={chunkSignature} className="glyph-layer is-current">
              {renderPhraseRows(choreo, chunkSignature, staticMode, true)}
            </div>
          )}
        </div>

        {mode !== "card" && choreo.nextHintText && (
          <div
            className="glyph-context-whisper is-next"
            style={{ fontSize: `${0.74 * effScale}rem` }}
          >
            {choreo.nextHintText}
          </div>
        )}
      </div>
    </div>
  );
};
