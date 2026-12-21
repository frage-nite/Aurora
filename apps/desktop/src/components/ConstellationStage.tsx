import React, { useEffect, useMemo, useRef, useState } from "react";
import cassetteLabel from "../assets/cassette_label.png";
import cassetteReelLeft from "../assets/cassette_reel_left.png";
import cassetteReelRight from "../assets/cassette_reel_right.png";
import cassetteRollerLeft from "../assets/cassette_roller_left.png";
import cassetteRollerRight from "../assets/cassette_roller_right.png";
import cassetteShell from "../assets/cassette_shell.png";
import cassetteTapeCoil from "../assets/cassette_tape_coil.png";
import cassetteTapeRibbon from "../assets/cassette_tape_ribbon.png";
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

interface DiscreteCassetteLyricSnapshot {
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

const SHARED_CASSETTE_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

function extractCassetteSnapshot(
  doc: LyricsDocument,
  posMs: number
): DiscreteCassetteLyricSnapshot {
  const frame = computeActiveFrame(doc, posMs);
  const hidden =
    frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
  const activeIdx = Math.max(
    0,
    Math.min(Math.max(0, frame.words.length - 1), frame.activeWordIndex)
  );
  const prevLineText =
    frame.prevLines.length > 0
      ? frame.prevLines[frame.prevLines.length - 1].text
      : "";
  const nextLine =
    frame.lineIndex >= 0 && frame.lineIndex + 1 < doc.lines.length
      ? doc.lines[frame.lineIndex + 1]
      : null;

  const lineStart = frame.line?.startMs ?? 0;
  const lineEnd = Math.max(
    lineStart + 100,
    frame.line?.endMs ?? lineStart + 1000
  );
  const lineProgress = Math.max(
    0,
    Math.min(1, (posMs - lineStart) / (lineEnd - lineStart))
  );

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
 * Constellation Cassette Player Stage (`id: "constellation"`):
 * Pairs the layered transparent Sony FX 60 cassette player (spinning spoked reels,
 * guide rollers, magnetic tape coil, routed ribbon, frosted acrylic shell, and crisp
 * printed label) on the right side with minimalist editorial word-synced lyrics on
 * the left side. All continuous motion runs on GPU transforms with zero per-frame
 * React re-renders.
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
  const cassetteWrapRef = useRef<HTMLDivElement | null>(null);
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
          ? Math.max(0, performance.now() - SHARED_CASSETTE_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const [snap, setSnap] = useState<DiscreteCassetteLyricSnapshot>(() =>
    extractCassetteSnapshot(doc, initialPos)
  );
  const snapKeyRef = useRef(snap.key);
  snapKeyRef.current = snap.key;

  useEffect(() => {
    if (staticCard) {
      const next = extractCassetteSnapshot(doc, positionMs);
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
      const dt =
        lastPerf === 0 ? 16.6667 : Math.min(48, Math.max(1, nowPerf - lastPerf));
      lastPerf = nowPerf;
      const cycleMs = Math.max(3400, p.doc.lines.length * 3400);

      let renderPosMs: number;
      if (p.autoPlayDemo) {
        renderPosMs = p.reducedMotion
          ? 1600
          : (nowPerf - SHARED_CASSETTE_ORIGIN_PERF) % cycleMs;
      } else {
        const targetPosMs = p.clockAnchorRef?.current
          ? resolveAnchoredTargetMs(p.clockAnchorRef.current, nowPerf)
          : p.positionMs;
        renderPosMs = advanceSmoothPlaybackClock(
          pllRef.current,
          p.doc.trackKey,
          targetPosMs,
          nowPerf,
          p.clockAnchorRef?.current
            ? p.clockAnchorRef.current.isPlaying
            : p.isPlaying,
          p.clockAnchorRef?.current
            ? p.clockAnchorRef.current.playbackRate
            : p.playbackRate,
          p.reducedMotion
        );
      }

      // Smooth GPU beat-reactive pulse on the cassette body
      const rawAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
      const targetBeat =
        rawAudio.active && !p.reducedMotion ? rawAudio.beatPulse : 0;
      const alpha = 1 - Math.exp(-dt / 80);
      beatRef.current =
        Math.abs(targetBeat - beatRef.current) < 0.002
          ? targetBeat
          : beatRef.current + (targetBeat - beatRef.current) * alpha;

      if (cassetteWrapRef.current) {
        const scale = 1 + beatRef.current * 0.026;
        cassetteWrapRef.current.style.transform = `scale(${scale.toFixed(4)})`;
      }

      // Smooth hairline progress bar updated imperatively on GPU transform
      const frame = computeActiveFrame(p.doc, renderPosMs);
      if (progressBarRef.current && frame.line) {
        const lStart = frame.line.startMs ?? 0;
        const lEnd = Math.max(lStart + 100, frame.line.endMs ?? lStart + 1000);
        const prog = Math.max(
          0,
          Math.min(1, (renderPosMs - lStart) / (lEnd - lStart))
        );
        progressBarRef.current.style.transform = `scaleX(${prog.toFixed(4)})`;
      }

      // Commit React ONLY on discrete word/line transitions
      const next = extractCassetteSnapshot(p.doc, renderPosMs);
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
      aria-label={snap.lineText || "Constellation Cassette Player"}
      className={`lyric-stage cassette-player-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      } ${shouldSpin ? "is-spinning" : "is-paused"}`}
    >
      {/* Left column: Minimalist editorial word-synced lyrics */}
      <div className="cassette-lyrics-col" aria-hidden="true">
        {mode !== "card" && (
          <div className="cassette-eyebrow">
            <span className="cassette-eyebrow-dot" />
            <span>{shouldSpin ? "SIDE B · PLAYING" : "SIDE B · PAUSED"}</span>
          </div>
        )}

        {mode !== "card" && snap.prevLineText && (
          <div
            className="cassette-lyric-line is-prev"
            style={{ fontSize: `${Math.max(0.86, 1.0 * sizeScale)}rem` }}
          >
            {snap.prevLineText}
          </div>
        )}

        <div
          key={`cassette-active-${snap.lineIndex}`}
          className="cassette-lyric-line is-active"
          style={{
            fontSize:
              mode === "card"
                ? "0.84rem"
                : `${Math.min(2.3, Math.max(1.28, 1.72 * sizeScale))}rem`,
          }}
        >
          {snap.hidden || snap.words.length === 0 ? (
            <span className="cassette-word is-upcoming">♪ ···</span>
          ) : (
            snap.words.map((w, idx) => {
              const cls =
                idx < snap.activeWordIndex
                  ? "cassette-word is-passed"
                  : idx === snap.activeWordIndex
                    ? "cassette-word is-current"
                    : "cassette-word is-upcoming";
              return (
                <span key={`${snap.lineIndex}-w-${idx}`} className={cls}>
                  {w.text}
                </span>
              );
            })
          )}
        </div>

        <div className="cassette-progress-track">
          <div
            ref={progressBarRef}
            className="cassette-progress-fill"
            style={{ transform: `scaleX(${snap.lineProgress.toFixed(3)})` }}
          />
        </div>

        {mode !== "card" && snap.nextLineText && (
          <div
            className="cassette-lyric-line is-next"
            style={{ fontSize: `${Math.max(0.84, 0.96 * sizeScale)}rem` }}
          >
            {snap.nextLineText}
          </div>
        )}
      </div>

      {/* Right column: Layered animated transparent Sony FX 60 cassette player */}
      <div className="cassette-player-col" aria-hidden="true">
        <div ref={cassetteWrapRef} className="cassette-body-wrap">
          <div className="cassette-ambient-glow" />

          {/* Rotating dark magnetic tape coil */}
          <img
            src={cassetteTapeCoil}
            alt=""
            draggable={false}
            className="cassette-layer cassette-tape-coil"
          />

          {/* Routed magnetic tape ribbon & center pressure pad */}
          <img
            src={cassetteTapeRibbon}
            alt=""
            draggable={false}
            className="cassette-layer cassette-tape-ribbon"
          />

          {/* Rotating spoked white reels (different angular velocities for realism) */}
          <img
            src={cassetteReelLeft}
            alt=""
            draggable={false}
            className="cassette-layer cassette-reel cassette-reel-left"
          />
          <img
            src={cassetteReelRight}
            alt=""
            draggable={false}
            className="cassette-layer cassette-reel cassette-reel-right"
          />

          {/* Rotating corner guide rollers */}
          <img
            src={cassetteRollerLeft}
            alt=""
            draggable={false}
            className="cassette-layer cassette-roller cassette-roller-left"
          />
          <img
            src={cassetteRollerRight}
            alt=""
            draggable={false}
            className="cassette-layer cassette-roller cassette-roller-right"
          />

          {/* Crystal-clear acrylic cassette shell */}
          <img
            src={cassetteShell}
            alt=""
            draggable={false}
            className="cassette-layer cassette-shell"
          />

          {/* Crisp printed FX 60 / SONY / B label */}
          <img
            src={cassetteLabel}
            alt=""
            draggable={false}
            className="cassette-layer cassette-label"
          />

          {/* Subtle diagonal acrylic sheen sweep */}
          <div className="cassette-glass-sheen" />
        </div>
      </div>
    </div>
  );
};
