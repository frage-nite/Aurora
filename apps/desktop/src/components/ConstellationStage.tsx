import React, { useEffect, useMemo, useRef, useState } from "react";
import cdCaseShell from "../assets/cd_case_shell.png";
import cdFlowerDisc from "../assets/cd_flower_disc.png";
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
import { ConstellationStageMode } from "../utils/constellationLayout";

interface ConstellationStageProps {
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: ConstellationStageMode;
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

interface DiscreteCdLyricSnapshot {
  key: string;
  lineIndex: number;
  lineText: string;
  prevLineText: string;
  nextLineText: string;
  words: TimedWord[];
  activeWordIndex: number;
  lineProgress: number;
  hidden: boolean;
}

const SHARED_CD_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

function extractCdSnapshot(
  doc: LyricsDocument,
  posMs: number
): DiscreteCdLyricSnapshot {
  const frame = computeActiveFrame(doc, posMs);
  const hidden =
    frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
  const activeIdx = Math.max(0, Math.min(Math.max(0, frame.words.length - 1), frame.activeWordIndex));
  const prevLineText =
    frame.prevLines.length > 0
      ? frame.prevLines[frame.prevLines.length - 1].text
      : "";
  const nextLine =
    frame.lineIndex >= 0 && frame.lineIndex + 1 < doc.lines.length
      ? doc.lines[frame.lineIndex + 1]
      : null;

  const lineStart = frame.line?.startMs ?? 0;
  const lineEnd = Math.max(lineStart + 100, frame.line?.endMs ?? lineStart + 1000);
  const lineProgress = Math.max(0, Math.min(1, (posMs - lineStart) / (lineEnd - lineStart)));

  return {
    key: `${doc.trackKey}::${frame.line?.id ?? frame.lineIndex}::w-${activeIdx}::h-${hidden ? 1 : 0}`,
    lineIndex: frame.lineIndex,
    lineText: frame.line?.text ?? "",
    prevLineText,
    nextLineText: nextLine?.text ?? "",
    words: frame.words,
    activeWordIndex: activeIdx,
    lineProgress,
    hidden,
  };
}

/**
 * Constellation CD Player Stage (`id: "constellation"`):
 * Pairs the extracted crystal-clear acrylic jewel-case CD player with spinning sakura disc
 * on the right side alongside minimalist editorial word-synced lyrics on the left side.
 * Drives spinning disc and beat pulse on GPU transforms with zero per-frame React re-renders.
 */
export const ConstellationStage: React.FC<ConstellationStageProps> = ({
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
  const cdWrapRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const beatRef = useRef(0);

  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs: positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
  });

  const propsRef = useRef({
    doc,
    positionMs,
    audioFeatures,
    audioFeaturesRef,
    reducedMotion,
    autoPlayDemo,
    isPlaying,
    playbackRate,
    clockAnchorRef,
  });
  propsRef.current = {
    doc,
    positionMs,
    audioFeatures,
    audioFeaturesRef,
    reducedMotion,
    autoPlayDemo,
    isPlaying,
    playbackRate,
    clockAnchorRef,
  };

  const staticCard = mode === "card" && !autoPlayDemo;

  const initialPos = useMemo(() => {
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_CD_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const [snap, setSnap] = useState<DiscreteCdLyricSnapshot>(() =>
    extractCdSnapshot(doc, initialPos)
  );
  const snapKeyRef = useRef(snap.key);
  snapKeyRef.current = snap.key;

  useEffect(() => {
    if (staticCard) {
      const next = extractCdSnapshot(doc, positionMs);
      if (next.key !== snapKeyRef.current) {
        snapKeyRef.current = next.key;
        setSnap(next);
      }
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${next.lineProgress.toFixed(3)})`;
      }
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
          : (nowPerf - SHARED_CD_ORIGIN_PERF) % cycleMs;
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

      // Smooth GPU beat-reactive pulse on the acrylic CD jewel case
      const rawAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
      const targetBeat = rawAudio.active && !p.reducedMotion ? rawAudio.beatPulse : 0;
      const alpha = 1 - Math.exp(-dt / 75);
      beatRef.current =
        Math.abs(targetBeat - beatRef.current) < 0.002
          ? targetBeat
          : beatRef.current + (targetBeat - beatRef.current) * alpha;

      if (cdWrapRef.current) {
        const scale = 1 + beatRef.current * 0.032;
        cdWrapRef.current.style.transform = `scale(${scale.toFixed(4)})`;
      }

      // Smooth hairline progress bar updated imperatively on GPU transform
      const frame = computeActiveFrame(p.doc, renderPosMs);
      if (progressBarRef.current && frame.line) {
        const lStart = frame.line.startMs ?? 0;
        const lEnd = Math.max(lStart + 100, frame.line.endMs ?? lStart + 1000);
        const prog = Math.max(0, Math.min(1, (renderPosMs - lStart) / (lEnd - lStart)));
        progressBarRef.current.style.transform = `scaleX(${prog.toFixed(4)})`;
      }

      // Commit React ONLY on discrete word/line transitions
      const next = extractCdSnapshot(p.doc, renderPosMs);
      if (next.key !== snapKeyRef.current) {
        snapKeyRef.current = next.key;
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
  }, [doc, staticCard, positionMs, reducedMotion]);

  const sizeScale =
    mode === "card" ? 0.56 : (preferences.lyricSizePercent || 100) / 100;
  const shouldSpin = !reducedMotion && !staticCard && (autoPlayDemo || isPlaying);

  return (
    <div
      aria-label={snap.lineText || "Constellation CD Player"}
      className={`lyric-stage cd-player-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      } ${shouldSpin ? "is-spinning" : "is-paused"}`}
    >
      {/* Left column: Minimalist editorial word-synced lyrics */}
      <div className="cd-lyrics-col" aria-hidden="true">
        {mode !== "card" && (
          <div className="cd-eyebrow">
            <span className="cd-eyebrow-star">✦</span>
            <span>{shouldSpin ? "NOW SPINNING" : "PAUSED"}</span>
          </div>
        )}

        {mode !== "card" && snap.prevLineText && (
          <div
            className="cd-lyric-line is-prev"
            style={{ fontSize: `${Math.max(0.88, 1.02 * sizeScale)}rem` }}
          >
            {snap.prevLineText}
          </div>
        )}

        <div
          key={`cd-active-${snap.lineIndex}`}
          className="cd-lyric-line is-active"
          style={{
            fontSize:
              mode === "card"
                ? "0.86rem"
                : `${Math.min(2.35, Math.max(1.32, 1.78 * sizeScale))}rem`,
          }}
        >
          {snap.hidden || snap.words.length === 0 ? (
            <span className="cd-word is-upcoming">♪ ···</span>
          ) : (
            snap.words.map((w, idx) => {
              const cls =
                idx < snap.activeWordIndex
                  ? "cd-word is-passed"
                  : idx === snap.activeWordIndex
                    ? "cd-word is-current"
                    : "cd-word is-upcoming";
              return (
                <span key={`${snap.lineIndex}-w-${idx}`} className={cls}>
                  {w.text}
                </span>
              );
            })
          )}
        </div>

        <div className="cd-progress-track">
          <div
            ref={progressBarRef}
            className="cd-progress-fill"
            style={{ transform: `scaleX(${snap.lineProgress.toFixed(3)})` }}
          />
        </div>

        {mode !== "card" && snap.nextLineText && (
          <div
            className="cd-lyric-line is-next"
            style={{ fontSize: `${Math.max(0.85, 0.98 * sizeScale)}rem` }}
          >
            {snap.nextLineText}
          </div>
        )}
      </div>

      {/* Right column: Extracted transparent acrylic CD jewel case + spinning sakura disc */}
      <div className="cd-player-col" aria-hidden="true">
        <div ref={cdWrapRef} className="cd-jewel-wrap">
          <div className="cd-ambient-glow" />
          <div className="cd-sparkle s1">✦</div>
          <div className="cd-sparkle s2">·</div>
          <div className="cd-sparkle s3">✦</div>
          <img
            src={cdFlowerDisc}
            alt=""
            draggable={false}
            className="cd-disc-img"
          />
          <img
            src={cdCaseShell}
            alt=""
            draggable={false}
            className="cd-shell-img"
          />
          <div className="cd-glass-sheen" />
        </div>
      </div>
    </div>
  );
};
