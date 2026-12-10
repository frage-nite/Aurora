import React, { useEffect, useMemo, useRef, useState } from "react";
import { AudioFeatures, LyricsDocument, LyricStyleId } from "../types/aurora";
import {
  ActiveLyricFrame,
  LiveClockAnchor,
  PlaybackClockPll,
  advanceSmoothPlaybackClock,
  chunkPhraseWords,
  computeActiveFrame,
  computeWordPacedCharCount,
  formatCodePhrase,
  resolveAnchoredTargetMs,
} from "../utils/wordSync";

interface SmoothLegacyStageProps {
  styleId: LyricStyleId;
  doc: LyricsDocument;
  positionMs: number;
  audioFeatures: AudioFeatures;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
  mode: "hero" | "overlay";
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  renderFrame: (
    renderPosMs: number,
    frame: ActiveLyricFrame,
    smoothAudio: AudioFeatures
  ) => React.ReactNode;
}

const SHARED_LEGACY_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

function computeLegacyCommitKey(
  styleId: LyricStyleId,
  doc: LyricsDocument,
  posMs: number,
  frame: ActiveLyricFrame,
  beatPulse: number,
  reducedMotion: boolean
): string {
  const hidden = frame.isIntro || frame.isInstrumentalGap ? 1 : 0;
  const lineKey = `${doc.trackKey}::${frame.line?.id ?? frame.lineIndex}`;
  if (hidden) {
    return `${styleId}::hidden`;
  }

  const beatBucket = beatPulse > 0.002 ? Math.round(beatPulse * 48) : 0;

  if (styleId === "native_design") {
    return `native::${lineKey}::${frame.activeWordIndex}::${frame.prevLines[frame.prevLines.length - 1]?.id ?? ""}`;
  }

  if (styleId === "codestyle" || styleId === "codestyle_visual" || styleId === "web") {
    const chunk = chunkPhraseWords(frame.words, frame.activeWordIndex, 4, 26);
    const variant = (frame.lineIndex + chunk.chunkIndex) % 2;
    const formatted = formatCodePhrase(
      chunk.words.map((w) => w.text).join(" "),
      variant
    );
    const charCount = computeWordPacedCharCount(chunk.words, formatted);
    return `code::${lineKey}::c-${chunk.chunkIndex}::${charCount}::b-${beatBucket}`;
  }

  if (styleId === "fisheye_visual") {
    const activeIdx = Math.max(0, frame.activeWordIndex);
    const activeElapsed = frame.words[activeIdx]?.elapsedMs ?? 999;
    const animTick = !reducedMotion && (activeElapsed < 260 || beatPulse > 0.002)
      ? Math.round(posMs)
      : -1;
    return `fev::${lineKey}::w-${activeIdx}::${animTick}`;
  }

  if (styleId === "branches") {
    const isBlooming =
      !reducedMotion &&
      frame.words.some(
        (w) =>
          (w.active || w.passed) &&
          (posMs - w.startMs < 1400 || (w.passed && posMs - w.endMs < 950))
      );
    const step = reducedMotion
      ? 0
      : isBlooming
        ? Math.round(posMs)
        : Math.floor(posMs / 100);
    return `branches::${lineKey}::w-${frame.activeWordIndex}::${step}::b-${beatBucket}`;
  }

  // Constellation animates continuous progress edges & gentle sway smoothly at VSync
  return `const::${lineKey}::${reducedMotion ? 0 : Math.round(posMs)}`;
}

/**
 * Unified native-VSync clock & monotonic PLL driver for styles rendered directly in JSX/Canvas2D
 * (`fisheye_visual`, `codestyle`, `codestyle_visual`, `branches`, `web`, `constellation`, `native`).
 * Eliminates checkpoint freezes/teleports and gates React commits strictly to visible state changes.
 */
export const SmoothLegacyStage: React.FC<SmoothLegacyStageProps> = ({
  styleId,
  doc,
  positionMs,
  audioFeatures,
  audioFeaturesRef,
  mode,
  reducedMotion = false,
  autoPlayDemo = false,
  isPlaying = true,
  playbackRate = 1,
  clockAnchorRef,
  renderFrame,
}) => {
  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs: positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
  });

  const beatRef = useRef(audioFeatures.active ? audioFeatures.beatPulse : 0);

  const propsRef = useRef({
    styleId,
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
    styleId,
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

  const initialPos = useMemo(() => {
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_LEGACY_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const [renderState, setRenderState] = useState<{
    posMs: number;
    beatPulse: number;
    key: string;
  }>(() => {
    const frame = computeActiveFrame(doc, initialPos);
    const beat = audioFeatures.active ? audioFeatures.beatPulse : 0;
    return {
      posMs: initialPos,
      beatPulse: beat,
      key: computeLegacyCommitKey(styleId, doc, initialPos, frame, beat, reducedMotion),
    };
  });
  const lastKeyRef = useRef(renderState.key);
  lastKeyRef.current = renderState.key;

  // Immediate resync when switching style/track or entering reducedMotion
  useEffect(() => {
    const nowPerf = typeof performance !== "undefined" ? performance.now() : 0;
    const pos = autoPlayDemo
      ? reducedMotion
        ? 1600
        : Math.max(0, nowPerf - SHARED_LEGACY_ORIGIN_PERF) %
          Math.max(3400, doc.lines.length * 3400)
      : clockAnchorRef?.current
        ? resolveAnchoredTargetMs(clockAnchorRef.current, nowPerf)
        : positionMs;
    pllRef.current.lastTrackKey = doc.trackKey;
    pllRef.current.smoothedPosMs = pos;
    pllRef.current.lastFramePerf = nowPerf;
    const frame = computeActiveFrame(doc, pos);
    const beat = reducedMotion ? 0 : beatRef.current;
    const nextKey = computeLegacyCommitKey(styleId, doc, pos, frame, beat, reducedMotion);
    lastKeyRef.current = nextKey;
    setRenderState({ posMs: pos, beatPulse: beat, key: nextKey });
  }, [styleId, doc.trackKey, doc.kind, doc.lines.length, reducedMotion, autoPlayDemo]);

  useEffect(() => {
    if (reducedMotion) {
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
        renderPosMs = (nowPerf - SHARED_LEGACY_ORIGIN_PERF) % cycleMs;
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

      const rawAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
      const targetBeat = rawAudio.active ? rawAudio.beatPulse : 0;
      const beatAlpha = 1 - Math.exp(-dt / 70);
      const nextBeat =
        Math.abs(targetBeat - beatRef.current) < 0.002
          ? targetBeat
          : beatRef.current + (targetBeat - beatRef.current) * beatAlpha;
      beatRef.current = nextBeat;

      const frame = computeActiveFrame(p.doc, renderPosMs);
      const nextKey = computeLegacyCommitKey(
        p.styleId,
        p.doc,
        renderPosMs,
        frame,
        nextBeat,
        p.reducedMotion
      );

      if (nextKey !== lastKeyRef.current) {
        lastKeyRef.current = nextKey;
        setRenderState({
          posMs: renderPosMs,
          beatPulse: Number(nextBeat.toFixed(4)),
          key: nextKey,
        });
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [mode, reducedMotion]);

  const activeFrame = computeActiveFrame(doc, renderState.posMs);
  if (activeFrame.isIntro || activeFrame.isInstrumentalGap) {
    return null;
  }

  const baseAudio = audioFeaturesRef?.current ?? audioFeatures;
  const smoothAudio: AudioFeatures = {
    ...baseAudio,
    beatPulse: renderState.beatPulse,
  };

  return <>{renderFrame(renderState.posMs, activeFrame, smoothAudio)}</>;
};
