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
  FisheyeDrumLayout,
  FisheyeStageMode,
  computeFisheyeDrumLayout,
  computeFisheyeLensTransform,
} from "../utils/fisheyeDrumLayout";
import { KeywordIconBadge } from "../utils/keywordIcons";

interface FisheyeDrumStageProps {
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: FisheyeStageMode;
  withIcons?: boolean;
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

interface DiscreteDrumState {
  lineIndex: number;
  lineKey: string;
  lineText: string;
  words: TimedWord[];
  activeWordIndex: number;
  activeWordElapsedMs: number;
  leadFlashActive: boolean;
  hidden: boolean;
}

interface ExitingDrumState {
  key: string;
  layout: FisheyeDrumLayout;
}

const SHARED_FISHEYE_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

function extractDrumSnapshot(doc: LyricsDocument, posMs: number): DiscreteDrumState {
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
    leadFlashActive: activeIdx === 0 && elapsedMs >= 0 && elapsedMs < 190,
    hidden,
  };
}

/**
 * Compositor-driven spherical 3-word barrel drum stage matching the reference Fisheye Visual video.
 * Updates continuous lens sway on stageRef.current.style.transform at VSync (0 React ticks/frame)
 * and commits React only on discrete word/line transitions or initial lead flash release.
 */
export const FisheyeDrumStage: React.FC<FisheyeDrumStageProps> = ({
  doc,
  positionMs,
  preferences,
  audioFeatures,
  mode,
  withIcons = true,
  reducedMotion = false,
  autoPlayDemo = false,
  isPlaying = true,
  playbackRate = 1,
  clockAnchorRef,
  audioFeaturesRef,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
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
    mode === "card" ? 0.5 : (preferences.lyricSizePercent || 100) / 100;
  const fontFamily = resolveFontFamily(preferences.lyricFont);
  const colors = useMemo(
    () =>
      preferences.matchAlbumCover
        ? {
            text: "rgba(255, 255, 255, 0.9)",
            secondary: "rgba(255, 255, 255, 0.78)",
            highlightBg: "#f8fafc",
            highlightText: "#090d14",
          }
        : {
            text: preferences.lyricTextColor || "#ffffff",
            secondary: preferences.lyricSecondaryColor || "rgba(255, 255, 255, 0.8)",
            highlightBg: preferences.lyricHighlightColor || "#ffffff",
            highlightText: "#090d14",
          },
    [
      preferences.matchAlbumCover,
      preferences.lyricTextColor,
      preferences.lyricSecondaryColor,
      preferences.lyricHighlightColor,
    ]
  );

  const currentLensTimeRef = useRef<number>(autoPlayDemo ? 0 : positionMs);
  const initialPos = useMemo(() => {
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_FISHEYE_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const [snap, setSnap] = useState<DiscreteDrumState>(() =>
    extractDrumSnapshot(doc, initialPos)
  );
  const snapRef = useRef(snap);
  snapRef.current = snap;

  const [exitingLine, setExitingLine] = useState<ExitingDrumState | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (mode === "card") {
      const next = extractDrumSnapshot(doc, positionMs);
      const cur = snapRef.current;
      if (
        next.lineKey !== cur.lineKey ||
        next.activeWordIndex !== cur.activeWordIndex ||
        next.leadFlashActive !== cur.leadFlashActive ||
        next.hidden !== cur.hidden
      ) {
        setSnap(next);
      }
      if (stageRef.current) {
        stageRef.current.style.transform = computeFisheyeLensTransform(
          positionMs,
          1,
          reducedMotion,
          "card"
        );
      }
    }
  }, [doc, mode, positionMs, reducedMotion]);

  const prevLineRef = useRef<DiscreteDrumState>(snap);
  useEffect(() => {
    const prev = prevLineRef.current;
    prevLineRef.current = snap;

    if (mode === "card" || reducedMotion) {
      setExitingLine(null);
      return;
    }

    if (prev.lineKey !== snap.lineKey && !prev.hidden && prev.words.length > 0) {
      const sameDoc =
        prev.lineKey.split("::")[0] === snap.lineKey.split("::")[0];
      if (sameDoc) {
        const exitLayout = computeFisheyeDrumLayout(
          prev.words,
          prev.activeWordIndex,
          999,
          sizeScale,
          mode,
          false
        );
        setExitingLine({
          key: `${prev.lineKey}::fexit::${snap.lineIndex}`,
          layout: exitLayout,
        });
        if (exitTimerRef.current !== null) {
          window.clearTimeout(exitTimerRef.current);
        }
        exitTimerRef.current = window.setTimeout(() => {
          setExitingLine(null);
          exitTimerRef.current = null;
        }, 190);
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

  useEffect(() => {
    if (reducedMotion || mode === "card") {
      if (stageRef.current) {
        const t = mode === "card" ? positionMs : currentLensTimeRef.current;
        stageRef.current.style.transform = computeFisheyeLensTransform(
          t,
          1,
          reducedMotion,
          mode
        );
      }
    }
  }, [mode, positionMs, reducedMotion]);

  useEffect(() => {
    if (mode === "card") {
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
          : (nowPerf - SHARED_FISHEYE_ORIGIN_PERF) % cycleMs;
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
        ? nowPerf - SHARED_FISHEYE_ORIGIN_PERF
        : renderPosMs;
      currentLensTimeRef.current = lensTime;

      if (stageRef.current) {
        const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
        const pulse =
          activeAudio.active && !p.reducedMotion
            ? 1 + activeAudio.beatPulse * 0.08
            : 1;
        stageRef.current.style.transform = computeFisheyeLensTransform(
          lensTime,
          pulse,
          p.reducedMotion,
          p.mode
        );
      }

      const next = extractDrumSnapshot(p.doc, renderPosMs);
      const cur = snapRef.current;
      if (
        next.lineKey !== cur.lineKey ||
        next.activeWordIndex !== cur.activeWordIndex ||
        next.leadFlashActive !== cur.leadFlashActive ||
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

  const layout = useMemo(
    () =>
      computeFisheyeDrumLayout(
        snap.words,
        snap.activeWordIndex,
        snap.activeWordElapsedMs,
        sizeScale,
        mode,
        reducedMotion
      ),
    [
      snap.words,
      snap.activeWordIndex,
      snap.activeWordElapsedMs,
      sizeScale,
      mode,
      reducedMotion,
    ]
  );

  const renderRows = (rows: FisheyeDrumLayout["rows"], prefix: string) =>
    rows.map((row) => {
      const iconNode = withIcons ? (
        <KeywordIconBadge
          word={row.text}
          active={row.role === "focal"}
          size={row.iconSizePx}
          monochromeWhite={preferences.matchAlbumCover}
          disableDropShadow
        />
      ) : null;

      const textColor = row.isCutout
        ? colors.highlightText
        : row.role === "near-top" || row.role === "far-top"
          ? colors.secondary
          : colors.text;

      return (
        <div
          key={`${prefix}-d-${row.index}`}
          className={`fisheye-drum-slot role-${row.role}`}
          style={{
            opacity: row.opacity,
            transform: `translate3d(0, ${row.yPx}px, ${row.zPx}px) rotateX(${row.rotateXDeg}deg) skewX(${row.skewXDeg}deg) rotateZ(${row.tiltDeg}deg) scale(${row.scale})`,
          }}
        >
          <div className="fisheye-drum-center">
            <span className="fisheye-drum-inline">
              {row.iconSide === "left" && iconNode}
              <span className="fisheye-drum-word-wrap">
                {row.role === "focal" && !reducedMotion && !row.isCutout && mode !== "card" && (
                  <span
                    key={`${prefix}-echo-${row.index}`}
                    className="fisheye-drum-echo"
                    style={{
                      fontSize: `${row.fontSizeRem}rem`,
                      fontWeight: row.fontWeight,
                    }}
                  >
                    {row.text}
                  </span>
                )}
                <span
                  className={`fisheye-drum-word ${row.isCutout ? "is-cutout" : "is-plain"}`}
                  style={{
                    fontSize: `${row.fontSizeRem}rem`,
                    fontWeight: row.fontWeight,
                    backgroundColor: row.isCutout ? colors.highlightBg : "transparent",
                    color: textColor,
                  }}
                >
                  {row.text}
                </span>
              </span>
              {row.iconSide === "right" && iconNode}
            </span>
          </div>
        </div>
      );
    });

  if (snap.hidden && !exitingLine) {
    return null;
  }

  return (
    <div
      aria-label={snap.lineText}
      className={`lyric-stage fisheye-drum-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
      style={{ fontFamily }}
    >
      <div ref={stageRef} className="fisheye-drum-3d" aria-hidden="true">
        <div className="fisheye-drum-origin">
          {exitingLine && (
            <div key={exitingLine.key} className="fisheye-drum-layer is-exiting">
              {renderRows(
                exitingLine.layout.rows.filter(
                  (r) => r.role === "near-top" || r.role === "focal" || r.role === "near-bottom"
                ),
                exitingLine.key
              )}
            </div>
          )}
          {!snap.hidden && (
            <div key={snap.lineKey} className="fisheye-drum-layer is-current">
              {renderRows(layout.rows, snap.lineKey)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
