import React, { useEffect, useMemo, useRef, useState } from "react";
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
  ShipStageMode,
  ShipWindowLayout,
  computeShipWallTransform,
  computeShipWindowLayout,
} from "../utils/shipWallLayout";

interface ShipWallStageProps {
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: ShipStageMode;
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

interface DiscreteLineSnapshot {
  lineIndex: number;
  lineKey: string;
  lineText: string;
  words: TimedWord[];
  activeWordIndex: number;
  hidden: boolean;
}

interface ExitingLineState {
  key: string;
  layout: ShipWindowLayout;
}

const SHARED_SHIP_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

function extractSnapshot(doc: LyricsDocument, posMs: number): DiscreteLineSnapshot {
  const frame = computeActiveFrame(doc, posMs);
  const hidden = frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
  return {
    lineIndex: frame.lineIndex,
    lineKey: `${doc.trackKey}::${frame.line?.id ?? `line-${frame.lineIndex}`}`,
    lineText: frame.line?.text ?? "",
    words: frame.words,
    activeWordIndex: Math.max(0, frame.activeWordIndex),
    hidden,
  };
}

/**
 * Compositor-driven 3D wall renderer for Ship.
 * Drives continuous 60/120fps billboard drift directly on wallRef.current.style.transform
 * and limits React renders strictly to discrete word/line transitions (~2-4Hz).
 */
export const ShipWallStage: React.FC<ShipWallStageProps> = ({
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
  const wallRef = useRef<HTMLDivElement | null>(null);
  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs:
      !autoPlayDemo && clockAnchorRef?.current
        ? resolveAnchoredTargetMs(clockAnchorRef.current, performance.now())
        : positionMs,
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
    mode === "card" ? 0.5 : (preferences.lyricSizePercent || 100) / 100;
  const fontFamily = resolveFontFamily(preferences.lyricFont);
  const colors = useMemo(
    () =>
      preferences.matchAlbumCover
        ? {
            text: "#ffffff",
            highlightBg: "#f8fafc",
            highlightText: "#090d14",
          }
        : {
            text: preferences.lyricTextColor || "#ffffff",
            highlightBg: preferences.lyricHighlightColor || "#ffffff",
            highlightText: "#090d14",
          },
    [
      preferences.matchAlbumCover,
      preferences.lyricTextColor,
      preferences.lyricHighlightColor,
    ]
  );

  const currentWallTimeRef = useRef<number>(
    autoPlayDemo ? 0 : positionMs
  );

  const initialPos = useMemo(() => {
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_SHIP_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return clockAnchorRef?.current
      ? resolveAnchoredTargetMs(clockAnchorRef.current, performance.now())
      : positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const [snap, setSnap] = useState<DiscreteLineSnapshot>(() =>
    extractSnapshot(doc, initialPos)
  );
  const snapRef = useRef(snap);
  snapRef.current = snap;

  const [exitingLine, setExitingLine] = useState<ExitingLineState | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  const staticCard = mode === "card" && !autoPlayDemo;

  // Synchronize immediately if doc changes or card ticks outside autonomous RAF
  useEffect(() => {
    if (staticCard) {
      const next = extractSnapshot(doc, positionMs);
      const cur = snapRef.current;
      if (
        next.lineKey !== cur.lineKey ||
        next.activeWordIndex !== cur.activeWordIndex ||
        next.hidden !== cur.hidden
      ) {
        setSnap(next);
      }
      if (wallRef.current) {
        wallRef.current.style.transform = computeShipWallTransform(
          positionMs,
          1,
          reducedMotion,
          "card"
        );
      }
    }
  }, [doc, staticCard, positionMs, reducedMotion]);

  // Trigger clean overlapping crossfade when transitioning to a new lyric line in hero/overlay
  const prevLineSnapRef = useRef<{
    lineKey: string;
    lineIndex: number;
    words: TimedWord[];
    activeWordIndex: number;
    hidden: boolean;
  }>({
    lineKey: snap.lineKey,
    lineIndex: snap.lineIndex,
    words: snap.words,
    activeWordIndex: snap.activeWordIndex,
    hidden: snap.hidden,
  });

  useEffect(() => {
    const prev = prevLineSnapRef.current;
    prevLineSnapRef.current = {
      lineKey: snap.lineKey,
      lineIndex: snap.lineIndex,
      words: snap.words,
      activeWordIndex: snap.activeWordIndex,
      hidden: snap.hidden,
    };

    const staticCard = mode === "card" && !autoPlayDemo;
    if (staticCard || reducedMotion) {
      setExitingLine(null);
      return;
    }

    if (prev.lineKey !== snap.lineKey && !prev.hidden && prev.words.length > 0) {
      const sameDoc =
        prev.lineKey.split("::")[0] === snap.lineKey.split("::")[0];
      if (sameDoc) {
        const snapshotLayout = computeShipWindowLayout(
          prev.words,
          prev.activeWordIndex,
          sizeScale,
          mode
        );
        setExitingLine({
          key: `${prev.lineKey}::exit::${snap.lineIndex}`,
          layout: snapshotLayout,
        });
        if (exitTimerRef.current !== null) {
          window.clearTimeout(exitTimerRef.current);
        }
        exitTimerRef.current = window.setTimeout(() => {
          setExitingLine(null);
          exitTimerRef.current = null;
        }, 260);
      } else {
        setExitingLine(null);
      }
    }
  }, [snap.lineKey, snap.lineIndex, snap.words, snap.activeWordIndex, snap.hidden, mode, reducedMotion, sizeScale]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  // Set static/initial 3D camera transform via ref so React re-renders never reset GPU transform
  useEffect(() => {
    if (!wallRef.current) return;
    if (reducedMotion || staticCard) {
      const t = staticCard ? positionMs : currentWallTimeRef.current;
      wallRef.current.style.transform = computeShipWallTransform(t, 1, reducedMotion, mode);
    }
  }, [mode, staticCard, positionMs, reducedMotion]);

  // Native VSync compositor transform loop (0 React re-renders per frame)
  useEffect(() => {
    if (staticCard) {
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
        renderPosMs = p.reducedMotion
          ? 1600
          : (nowPerf - SHARED_SHIP_ORIGIN_PERF) % cycleMs;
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

      const wallTime = p.autoPlayDemo ? nowPerf - SHARED_SHIP_ORIGIN_PERF : renderPosMs;
      currentWallTimeRef.current = wallTime;
      if (wallRef.current) {
        const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
        const pulse =
          activeAudio.active && !p.reducedMotion
            ? 1 + activeAudio.beatPulse * 0.075
            : 1;
        wallRef.current.style.transform = computeShipWallTransform(
          wallTime,
          pulse,
          p.reducedMotion,
          p.mode
        );
      }

      const next = extractSnapshot(p.doc, renderPosMs);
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
  }, [staticCard, reducedMotion]);

  const layout = useMemo(
    () =>
      computeShipWindowLayout(
        snap.words,
        snap.activeWordIndex,
        sizeScale,
        mode
      ),
    [snap.words, snap.activeWordIndex, sizeScale, mode]
  );

  const renderRowList = (rows: ShipWindowLayout["rows"], prefix: string, staticReveal: boolean) =>
    rows.map((row) => (
      <div
        key={`${prefix}-w-${row.index}`}
        className={`ship-word-slot ${row.isExitingRow ? "is-exiting-row" : "is-live-row"}`}
        style={{
          opacity: row.opacity,
          transform: `translate3d(calc(-50% + ${row.xPx}px), calc(-50% + ${row.yPx}px), 0) scale(${
            row.isExitingRow ? 0.91 : 1
          })`,
        }}
      >
        <div className={`ship-word-mask ${staticReveal ? "is-static" : ""}`}>
          <div className={`ship-word-enter ${staticReveal ? "is-static" : ""}`}>
            <span
              className={
                row.isCutout
                  ? `ship-word-glyph ship-cutout-word ${staticReveal ? "is-static" : ""}`
                  : "ship-word-glyph"
              }
              style={
                {
                  fontSize: `${row.fontSizeRem}rem`,
                  fontWeight: row.fontWeight,
                  backgroundColor: row.isCutout ? colors.highlightBg : "transparent",
                  color: row.isCutout ? colors.highlightText : colors.text,
                  "--cutout-tilt": `${row.cutoutTiltDeg}deg`,
                } as React.CSSProperties
              }
            >
              {row.isCutout || staticReveal ? (
                row.text
              ) : (
                <span className="ship-char-mask">
                  {Array.from(row.text).map((ch, charIdx) => (
                    <span
                      key={`${prefix}-w-${row.index}-c-${charIdx}`}
                      className="ship-char"
                      style={{ animationDelay: `${charIdx * 22}ms` }}
                    >
                      {ch}
                    </span>
                  ))}
                </span>
              )}
            </span>
          </div>
        </div>
      </div>
    ));

  if (snap.hidden && !exitingLine) {
    return null;
  }

  const staticMode = reducedMotion || staticCard;

  return (
    <div
      aria-label={snap.lineText}
      className={`lyric-stage ship-wall-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
      style={{ fontFamily }}
    >
      <div ref={wallRef} className="ship-wall-3d" aria-hidden="true">
        {exitingLine && (
          <div key={exitingLine.key} className="ship-line-layer is-exiting">
            {renderRowList(
              exitingLine.layout.rows.filter((r) => !r.isExitingRow),
              exitingLine.key,
              true
            )}
          </div>
        )}
        {!snap.hidden && (
          <div key={snap.lineKey} className="ship-line-layer is-current">
            {renderRowList(layout.rows, snap.lineKey, staticMode)}
          </div>
        )}
      </div>
    </div>
  );
};
