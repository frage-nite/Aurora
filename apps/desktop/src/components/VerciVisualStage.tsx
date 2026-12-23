import React, { useEffect, useMemo, useRef, useState } from "react";
import { resolveFontFamily } from "../data/stylesCatalog";
import {
  AudioFeatures,
  LyricsDocument,
  PaletteTokens,
  UserPreferences,
} from "../types/aurora";
import { KeywordIconBadge, WatermarkIconBackdrop } from "../utils/keywordIcons";
import {
  LiveClockAnchor,
  PlaybackClockPll,
  TimedWord,
  advanceSmoothPlaybackClock,
  computeActiveFrame,
  resolveAnchoredTargetMs,
} from "../utils/wordSync";
import {
  VerciStageMode,
  VerciVisualLayout,
  computeVerciStageTransform,
  computeVerciVisualLayout,
} from "../utils/verciVisualLayout";

interface VerciVisualStageProps {
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: VerciStageMode;
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

interface DiscreteVisualSnapshot {
  lineIndex: number;
  lineKey: string;
  lineText: string;
  words: TimedWord[];
  activeWordIndex: number;
  hidden: boolean;
}

interface ExitingVisualLine {
  key: string;
  layout: VerciVisualLayout;
}

const SHARED_VERCI_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

function extractVisualSnapshot(
  doc: LyricsDocument,
  posMs: number
): DiscreteVisualSnapshot {
  const frame = computeActiveFrame(doc, posMs);
  const hidden =
    frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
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
 * High-FPS GPU-composited renderer for Fisheye Visual (`id: "fisheye_visual"`),
 * replicating Verci's "Visual" stacked kinetic typography:
 * - Punchy elastic spring bounce per arriving word (0.58 -> 1.095 -> 0.982 -> 1.0)
 * - Dual-layer zero-repaint cutout flash on transient words (~145ms flash -> smooth dissolve),
 *   persistent crisp rotated stamp on line-final words
 * - Inline keyword glyphs bouncing cleanly outside the cutout box (alternating left/right)
 * - Soft translucent keyword watermark backdrop with zero filter raster stalls
 * - Pure GPU translate3d(xPx, yPx, 0) sliding column anchored from centered 0x0 origin
 */
export const VerciVisualStage: React.FC<VerciVisualStageProps> = ({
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
  const stageRef = useRef<HTMLDivElement | null>(null);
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
    mode === "card" ? 0.54 : (preferences.lyricSizePercent || 100) / 100;
  const fontFamily = resolveFontFamily(preferences.lyricFont);
  const colors = useMemo(
    () =>
      preferences.matchAlbumCover
        ? {
            text: "#eaf2ee",
            highlightBg: "#f5f7f6",
            highlightText: "#090c10",
          }
        : {
            text: preferences.lyricTextColor || "#eaf2ee",
            highlightBg: preferences.lyricHighlightColor || "#f5f7f6",
            highlightText: "#090c10",
          },
    [
      preferences.matchAlbumCover,
      preferences.lyricTextColor,
      preferences.lyricHighlightColor,
    ]
  );

  const initialPos = useMemo(() => {
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_VERCI_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return clockAnchorRef?.current
      ? resolveAnchoredTargetMs(clockAnchorRef.current, performance.now())
      : positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const [snap, setSnap] = useState<DiscreteVisualSnapshot>(() =>
    extractVisualSnapshot(doc, initialPos)
  );
  const snapRef = useRef(snap);
  snapRef.current = snap;

  const [exitingLine, setExitingLine] = useState<ExitingVisualLine | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  const staticCard = mode === "card" && !autoPlayDemo;

  useEffect(() => {
    if (staticCard) {
      const next = extractVisualSnapshot(doc, positionMs);
      const cur = snapRef.current;
      if (
        next.lineKey !== cur.lineKey ||
        next.activeWordIndex !== cur.activeWordIndex ||
        next.hidden !== cur.hidden
      ) {
        setSnap(next);
      }
    }
  }, [doc, staticCard, positionMs]);

  const prevSnapRef = useRef(snap);
  useEffect(() => {
    const prev = prevSnapRef.current;
    prevSnapRef.current = snap;

    if (staticCard || reducedMotion) {
      setExitingLine(null);
      return;
    }

    if (prev.lineKey !== snap.lineKey && !prev.hidden && prev.words.length > 0) {
      const sameDoc =
        prev.lineKey.split("::")[0] === snap.lineKey.split("::")[0];
      if (sameDoc) {
        const snapshotLayout = computeVerciVisualLayout(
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
        }, 150);
      } else {
        setExitingLine(null);
      }
    }
  }, [snap, mode, reducedMotion, sizeScale]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  // Native VSync PLL & beat-pulse compositor loop (0 extra React renders)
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
          : (nowPerf - SHARED_VERCI_ORIGIN_PERF) % cycleMs;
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

      if (stageRef.current) {
        const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
        const pulse =
          activeAudio.active && !p.reducedMotion
            ? 1 + activeAudio.beatPulse * 0.045
            : 1;
        stageRef.current.style.transform = computeVerciStageTransform(
          nowPerf,
          pulse,
          p.reducedMotion,
          p.mode
        );
      }

      const next = extractVisualSnapshot(p.doc, renderPosMs);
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
      computeVerciVisualLayout(
        snap.words,
        snap.activeWordIndex,
        sizeScale,
        mode
      ),
    [snap.words, snap.activeWordIndex, sizeScale, mode]
  );

  const renderRows = (
    rows: VerciVisualLayout["rows"],
    prefix: string,
    staticReveal: boolean
  ) =>
    rows.map((row) => {
      const iconEl = row.hasIcon ? (
        <span
          className={`verci-row-icon ${row.isActive ? "is-active" : ""} ${
            staticReveal ? "is-static" : ""
          }`}
        >
          <KeywordIconBadge
            word={row.text}
            active={row.isActive}
            size={row.iconSizePx}
            monochromeWhite
            disableDropShadow
          />
        </span>
      ) : null;

      const isFinalCutout = row.isLineFinal && row.isActive && !staticReveal;
      const isTransientCutout =
        !row.isLineFinal && row.isActive && !staticReveal;
      const isStaticFinalCutout =
        row.isLineFinal && row.isActive && mode !== "card" && staticReveal;

      const cutoutModeClass = isFinalCutout
        ? "is-cutout-hold"
        : isTransientCutout
          ? "is-cutout-flash"
          : isStaticFinalCutout
            ? "is-cutout-static"
            : "is-cutout-off";

      return (
        <div
          key={`${prefix}-vw-${row.index}`}
          className={`verci-word-slot ${
            row.isExitingRow ? "is-exiting-row" : "is-live-row"
          }`}
          style={{
            opacity: row.opacity,
            transform: `translate3d(${row.xPx}px, ${row.yPx}px, 0) scale(${
              row.isExitingRow ? 0.9 : 1
            })`,
          }}
        >
          <div className="verci-word-center">
            <div
              className={`verci-word-enter ${staticReveal ? "is-static" : ""}`}
            >
              <div
                className="verci-row-inner"
                style={
                  {
                    "--verci-row-tilt": `${row.rowTiltDeg}deg`,
                  } as React.CSSProperties
                }
              >
                {row.iconSide === "left" && iconEl}
                <span
                  className={`verci-word-token ${cutoutModeClass}`}
                  style={
                    {
                      fontSize: `${row.fontSizeRem}rem`,
                      fontWeight: row.fontWeight,
                      "--verci-cutout-tilt": `${row.cutoutTiltDeg}deg`,
                    } as React.CSSProperties
                  }
                >
                  <span
                    className="verci-word-base"
                    style={{ color: colors.text }}
                  >
                    {row.text}
                  </span>
                  {mode !== "card" && (
                    <span
                      className="verci-cutout-overlay"
                      style={{
                        backgroundColor: colors.highlightBg,
                        color: colors.highlightText,
                      }}
                    >
                      {row.text}
                    </span>
                  )}
                </span>
                {row.iconSide === "right" && iconEl}
              </div>
            </div>
          </div>
        </div>
      );
    });

  if (snap.hidden && !exitingLine) {
    return null;
  }

  const staticMode = reducedMotion || staticCard;
  const watermarkSize = Math.round(236 * sizeScale);

  return (
    <div
      aria-label={snap.lineText}
      className={`lyric-stage verci-visual-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
      style={{ fontFamily }}
    >
      <div ref={stageRef} className="verci-visual-canvas" aria-hidden="true">
        {mode !== "card" && layout.activeWatermarkWord && (
          <div
            key={`wm-${layout.activeWatermarkWord.toLowerCase()}`}
            className={`verci-watermark-layer ${staticMode ? "is-static" : ""}`}
          >
            <WatermarkIconBackdrop
              word={layout.activeWatermarkWord}
              size={watermarkSize}
            />
          </div>
        )}
        <div className="verci-stage-origin">
          {exitingLine && (
            <div key={exitingLine.key} className="verci-line-layer is-exiting">
              {renderRows(
                exitingLine.layout.rows.filter((r) => !r.isExitingRow),
                exitingLine.key,
                true
              )}
            </div>
          )}
          {!snap.hidden && (
            <div key={snap.lineKey} className="verci-line-layer is-current">
              {renderRows(layout.rows, snap.lineKey, staticMode)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
