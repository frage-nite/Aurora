import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AudioFeatures,
  LyricsDocument,
  PaletteTokens,
  UserPreferences,
} from "../types/aurora";
import {
  ActiveLyricFrame,
  LiveClockAnchor,
  PlaybackClockPll,
  TimedWord,
  advanceSmoothPlaybackClock,
  chunkPhraseWords,
  computeActiveFrame,
  resolveAnchoredTargetMs,
} from "../utils/wordSync";
import { FloralPalette, buildFloralCollagePlan } from "../utils/typeGardenEngine";
import { FloralCanvasPainter, FloralWordCanvas } from "./FloralWordCanvas";

interface FloralStageProps {
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: "hero" | "card" | "overlay";
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

interface DiscreteFloralSnapshot {
  key: string;
  lineKey: string;
  lineIndex: number;
  lineText: string;
  chunkIndex: number;
  words: TimedWord[];
  visibleCount: number;
  activeWordIndex: number;
  hidden: boolean;
}

const SHARED_FLORAL_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

function extractDiscreteFloralSnapshot(
  doc: LyricsDocument,
  frame: ActiveLyricFrame
): DiscreteFloralSnapshot {
  const hidden = frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
  const lineKey = `${doc.trackKey}::${frame.line?.id ?? frame.lineIndex}`;
  if (hidden) {
    return {
      key: `${lineKey}::hidden`,
      lineKey,
      lineIndex: frame.lineIndex,
      lineText: "",
      chunkIndex: 0,
      words: [],
      visibleCount: 0,
      activeWordIndex: -1,
      hidden: true,
    };
  }

  const chunk = chunkPhraseWords(frame.words, frame.activeWordIndex, 7, 46);
  const words = chunk.words;
  const lastActiveInChunk = words.reduce(
    (acc, w, idx) => (w.active || w.passed ? idx : acc),
    0
  );
  const visibleCount = Math.max(1, lastActiveInChunk + 1);
  return {
    key: `${lineKey}::c-${chunk.chunkIndex}::v-${visibleCount}`,
    lineKey,
    lineIndex: frame.lineIndex,
    lineText: frame.line?.text ?? "",
    chunkIndex: chunk.chunkIndex,
    words,
    visibleCount,
    activeWordIndex: frame.activeWordIndex,
    hidden: false,
  };
}

/**
 * Isolated VSync Driver for Floral (`id: "branches"`):
 * Eliminates React per-frame `setState` re-renders completely — commits React DOM ONLY
 * when a discrete word reveals (2-4 times/sec), while one VSync RAF smoothly updates
 * `FloralWordCanvas` botanical growth, settled GPU sway, and audio beat pulse.
 */
export const FloralStage: React.FC<FloralStageProps> = ({
  doc,
  positionMs,
  preferences,
  palette: _palette,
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
  const paintersRef = useRef<Map<string, FloralCanvasPainter>>(new Map());
  const beatRef = useRef(audioFeatures.active ? audioFeatures.beatPulse : 0);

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

  const initialPos = React.useMemo(() => {
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_FLORAL_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const currentPosRef = useRef(initialPos);

  const [snap, setSnap] = useState<DiscreteFloralSnapshot>(() =>
    extractDiscreteFloralSnapshot(doc, computeActiveFrame(doc, initialPos))
  );
  const snapKeyRef = useRef(snap.key);
  snapKeyRef.current = snap.key;

  const registerPainter = useCallback(
    (key: string, fn: FloralCanvasPainter | null) => {
      if (fn) {
        paintersRef.current.set(key, fn);
        fn(currentPosRef.current, typeof performance !== "undefined" ? performance.now() : 0);
      } else {
        paintersRef.current.delete(key);
      }
    },
    []
  );

  const staticCard = mode === "card" && !autoPlayDemo;
  const lastPulseScaleRef = useRef(1);

  // Sync cleanly when track/lyrics document changes, reducedMotion toggles, or card mode toggles
  useEffect(() => {
    const nowPerf = typeof performance !== "undefined" ? performance.now() : 0;
    const pos = staticCard
      ? positionMs
      : autoPlayDemo
        ? reducedMotion
          ? 1600
          : Math.max(0, nowPerf - SHARED_FLORAL_ORIGIN_PERF) %
            Math.max(3400, doc.lines.length * 3400)
        : clockAnchorRef?.current
          ? resolveAnchoredTargetMs(clockAnchorRef.current, nowPerf)
          : positionMs;
    pllRef.current.lastTrackKey = doc.trackKey;
    pllRef.current.smoothedPosMs = pos;
    pllRef.current.lastFramePerf = nowPerf;
    currentPosRef.current = pos;
    const nextSnap = extractDiscreteFloralSnapshot(doc, computeActiveFrame(doc, pos));
    if (nextSnap.key !== snapKeyRef.current) {
      snapKeyRef.current = nextSnap.key;
      setSnap(nextSnap);
    }
    if (staticCard || reducedMotion) {
      paintersRef.current.forEach((fn) => fn(pos, 0));
    }
  }, [doc.trackKey, doc.kind, doc.lines.length, reducedMotion, autoPlayDemo, staticCard, positionMs]);

  // Unified native-VSync compositor loop (0 React re-renders per animation frame)
  useEffect(() => {
    if (reducedMotion || staticCard) {
      paintersRef.current.forEach((fn) => fn(currentPosRef.current, 0));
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
        renderPosMs = (nowPerf - SHARED_FLORAL_ORIGIN_PERF) % cycleMs;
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
      currentPosRef.current = renderPosMs;

      // Direct GPU beat pulse transform (0 React state commits!)
      const rawAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
      const targetBeat = rawAudio.active ? rawAudio.beatPulse : 0;
      const beatAlpha = 1 - Math.exp(-dt / 70);
      beatRef.current =
        Math.abs(targetBeat - beatRef.current) < 0.002
          ? targetBeat
          : beatRef.current + (targetBeat - beatRef.current) * beatAlpha;

      if (stageRef.current) {
        const pulseScale = 1 + beatRef.current * 0.065;
        if (Math.abs(pulseScale - lastPulseScaleRef.current) > 0.0005) {
          lastPulseScaleRef.current = pulseScale;
          stageRef.current.style.transform = `scale(${pulseScale.toFixed(4)})`;
        }
      }

      // Drive mounted floral canvases imperatively at native VSync
      paintersRef.current.forEach((fn) => fn(renderPosMs, nowPerf));

      // Trigger React commit strictly on discrete word reveal transitions (0 during growth/sway)
      const frame = computeActiveFrame(p.doc, renderPosMs);
      const nextSnap = extractDiscreteFloralSnapshot(p.doc, frame);
      if (nextSnap.key !== snapKeyRef.current) {
        snapKeyRef.current = nextSnap.key;
        setSnap(nextSnap);
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [mode, reducedMotion, staticCard]);

  if (snap.hidden) {
    return null;
  }

  const collage = buildFloralCollagePlan(snap.words, snap.visibleCount);
  if (!collage) {
    return null;
  }

  const sizeScale =
    mode === "card" ? 0.5 : (preferences.lyricSizePercent || 100) / 100;
  const sansFont =
    '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", sans-serif';

  const textColor = preferences.matchAlbumCover
    ? "#ffffff"
    : preferences.lyricTextColor || "#ffffff";
  const customAccent =
    !preferences.matchAlbumCover &&
    preferences.lyricHighlightColor &&
    preferences.lyricHighlightColor.toLowerCase() !== "#ffffff"
      ? preferences.lyricHighlightColor
      : null;

  const floralPal: FloralPalette = {
    text: textColor,
    flower: customAccent ?? "#ff2618",
    line: "#ffc4ba",
    stem: "#36e38a",
    vein: "#062013",
    accent: customAccent ?? "#17e89e",
  };

  const baseHeroPx =
    mode === "card"
      ? 23
      : Math.round((mode === "overlay" ? 62 : 54) * sizeScale);
  const fitHeroPx = (text: string, mult = 1) => {
    const len = Math.max(4, text.length);
    const scale = Math.min(1, 6.2 / (len * 0.85));
    return Math.max(mode === "card" ? 17 : 32, Math.round(baseHeroPx * mult * scale));
  };

  const renderFloralHero = (
    w: TimedWord,
    mult = 1,
    extraClass = "",
    compactUpward = false
  ) => {
    const px = fitHeroPx(w.text, mult);
    const pKey = `${snap.lineKey}::c-${snap.chunkIndex}::fl-${w.index}`;
    const isActiveWord = w.index === snap.activeWordIndex;
    return (
      <span
        key={`${snap.lineKey}-fl-${w.index}`}
        className={`branch-floral-slot ${isActiveWord ? "is-active" : ""} ${extraClass}`}
      >
        <FloralWordCanvas
          word={w.text}
          seedSalt={snap.lineIndex * 97 + w.index * 31}
          fontSizePx={px}
          startMs={w.startMs}
          endMs={w.endMs}
          clockMs={currentPosRef.current}
          pal={floralPal}
          reducedMotion={reducedMotion}
          density={mode === "card" ? 0.8 : 1}
          compactUpward={compactUpward}
          isCard={staticCard}
          painterKey={pKey}
          registerPainter={registerPainter}
        />
      </span>
    );
  };

  const renderNormalWord = (
    w: TimedWord,
    variant: "micro" | "accent" | "vertical"
  ) => {
    const px =
      mode === "card"
        ? variant === "accent"
          ? 14
          : variant === "vertical"
            ? 8
            : 10
        : variant === "accent"
          ? Math.round((mode === "overlay" ? 31 : 27) * sizeScale)
          : variant === "vertical"
            ? Math.round((mode === "overlay" ? 15 : 13.5) * sizeScale)
            : Math.round((mode === "overlay" ? 19 : 16.5) * sizeScale);

    const glowStyle =
      variant === "accent"
        ? `0 0 18px ${customAccent ? `${customAccent}55` : "rgba(23, 232, 158, 0.34)"}`
        : undefined;
    const isActiveWord = w.index === snap.activeWordIndex;

    return (
      <span
        key={`${snap.lineKey}-nw-${w.index}`}
        className={`branch-normal-word is-${variant} ${isActiveWord ? "is-active" : ""}`}
        style={{
          fontFamily: sansFont,
          fontSize: `${px}px`,
          color: variant === "accent" ? floralPal.accent : textColor,
          textShadow: glowStyle,
        }}
      >
        {w.text}
      </span>
    );
  };

  return (
    <div
      ref={stageRef}
      key={`${snap.lineKey}-branch-${snap.chunkIndex}`}
      aria-label={snap.lineText}
      className={`lyric-stage style-branches mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
      style={{
        fontFamily: sansFont,
      }}
    >
      <div
        className={`branches-collage-stage tier-${collage.cameraTier}`}
        aria-hidden="true"
      >
        <div className="branches-row-top">
          {renderFloralHero(collage.topHero, 1, "is-lead-floral")}
          {collage.topMicro.length > 0 && (
            <div
              className={`branches-micro-stack ${
                collage.topMicro.length >= 3 ? "is-dense" : ""
              }`}
            >
              {collage.topMicro.map((w) => renderNormalWord(w, "micro"))}
            </div>
          )}
          {collage.topRightHero &&
            (mode === "card"
              ? renderNormalWord(collage.topRightHero, "accent")
              : renderFloralHero(collage.topRightHero, 0.92, "is-right-floral", true))}
        </div>

        {collage.midAccent && (
          <div className="branches-row-mid">
            {renderNormalWord(collage.midAccent, "accent")}
            {collage.midTail && renderNormalWord(collage.midTail, "micro")}
          </div>
        )}

        {collage.bottomHero && mode !== "card" && (
          <div className="branches-row-bottom">
            {renderFloralHero(collage.bottomHero, 0.92, "is-bottom-floral", true)}
            {collage.bottomVertical && (
              <span className="branches-vertical-joint">
                {renderNormalWord(collage.bottomVertical, "vertical")}
              </span>
            )}
            {collage.bottomMicro.length > 0 && (
              <div className="branches-micro-stack">
                {collage.bottomMicro.map((w) => renderNormalWord(w, "micro"))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
