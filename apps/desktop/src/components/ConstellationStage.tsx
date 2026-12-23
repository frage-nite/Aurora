import React, { useEffect, useMemo, useRef, useState } from "react";
import cassetteAmberLamp from "../assets/cassette_amber_lamp.png";
import cassetteLabel from "../assets/cassette_label.png";
import cassettePlumShadow from "../assets/cassette_plum_shadow.png";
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
import { resolveFontFamily } from "../data/stylesCatalog";
import {
  FisheyeLyricsCanvas,
  sliceActiveFisheyeChunk,
} from "./FisheyeLyricsCanvas";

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

// Angular velocities in degrees per second (counter-clockwise at 1.0x playbackRate)
const COIL_DEG_PER_SEC = -26;
const LEFT_REEL_DEG_PER_SEC = -86;
const RIGHT_REEL_DEG_PER_SEC = -62;
const ROLLER_DEG_PER_SEC = -116;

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

  const chunk = sliceActiveFisheyeChunk(frame.words, activeIdx);

  return {
    key: `${doc.trackKey}::${frame.line?.id ?? frame.lineIndex}::c-${chunk.chunkIndex}::w-${chunk.activeWordIndex}::h-${hidden ? 1 : 0}`,
    lineIndex: frame.lineIndex * 100 + chunk.chunkIndex,
    lineText: frame.line?.text ?? "",
    prevLineText,
    nextLineText: nextLine?.text ?? "",
    words: chunk.words,
    activeWordIndex: chunk.activeWordIndex,
    lineProgress,
    hidden,
  };
}

/**
 * Constellation Cassette Player Stage (`id: "constellation"`):
 * Pairs the layered transparent Sony FX 60 cassette player (spinning spoked reels,
 * guide rollers, magnetic tape coil, routed ribbon, frosted acrylic shell, and crisp
 * printed label) on the right side with minimalist editorial word-synced lyrics on
 * the left side.
 *
 * Drives all reel, roller, coil, and beat-pulse motion directly on GPU transforms
 * inside a continuous VSync requestAnimationFrame loop locked to live playback state
 * (`clockAnchorRef` / `isPlaying` / `playbackRate`), holding exact angle when paused
 * and resuming seamlessly when playback resumes — with zero per-frame React re-renders.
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
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cassetteWrapRef = useRef<HTMLDivElement | null>(null);
  const coilRef = useRef<HTMLImageElement | null>(null);
  const leftReelRef = useRef<HTMLImageElement | null>(null);
  const rightReelRef = useRef<HTMLImageElement | null>(null);
  const leftRollerRef = useRef<HTMLImageElement | null>(null);
  const rightRollerRef = useRef<HTMLImageElement | null>(null);
  const amberGlowRef = useRef<HTMLImageElement | null>(null);
  const plumGlowRef = useRef<HTMLImageElement | null>(null);

  const beatRef = useRef(0);
  const bassGlowRef = useRef(0);
  const midGlowRef = useRef(0);
  const flowTimeRef = useRef(0);
  // Persistent rotation angles so pausing holds exact position with zero snap-back
  const anglesRef = useRef({
    coil: 0,
    leftReel: 0,
    rightReel: 0,
    roller: 0,
  });
  const lastRenderPosRef = useRef<number>(positionMs);
  const lastAdvancePerfRef = useRef<number>(0);
  const lastLivePlayingRef = useRef<boolean | null>(null);

  const resolvedStartPos =
    !autoPlayDemo && clockAnchorRef?.current
      ? resolveAnchoredTargetMs(clockAnchorRef.current, performance.now())
      : positionMs;

  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs: resolvedStartPos,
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
    return clockAnchorRef?.current
      ? resolveAnchoredTargetMs(clockAnchorRef.current, performance.now())
      : positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const [snap, setSnap] = useState<DiscreteCassetteLyricSnapshot>(() =>
    extractCassetteSnapshot(doc, initialPos)
  );
  const snapKeyRef = useRef(snap.key);
  snapKeyRef.current = snap.key;

  useEffect(() => {
    if (staticCard) {
      const next = extractCassetteSnapshot(doc, propsRef.current.positionMs);
      if (next.key !== snapKeyRef.current) {
        snapKeyRef.current = next.key;
        setSnap(next);
      }
      return;
    }

    let raf = 0;
    let lastPerf = 0;
    let disposed = false;

    const applyAngles = () => {
      const a = anglesRef.current;
      if (coilRef.current) {
        coilRef.current.style.transform = `rotate3d(0, 0, 1, ${a.coil.toFixed(2)}deg)`;
      }
      if (leftReelRef.current) {
        leftReelRef.current.style.transform = `rotate3d(0, 0, 1, ${a.leftReel.toFixed(2)}deg)`;
      }
      if (rightReelRef.current) {
        rightReelRef.current.style.transform = `rotate3d(0, 0, 1, ${a.rightReel.toFixed(2)}deg)`;
      }
      if (leftRollerRef.current) {
        leftRollerRef.current.style.transform = `rotate3d(0, 0, 1, ${a.roller.toFixed(2)}deg)`;
      }
      if (rightRollerRef.current) {
        rightRollerRef.current.style.transform = `rotate3d(0, 0, 1, ${a.roller.toFixed(2)}deg)`;
      }
    };

    const tick = (nowPerf: number) => {
      if (disposed) return;
      const p = propsRef.current;
      const dt =
        lastPerf === 0 ? 16.6667 : Math.min(48, Math.max(0, nowPerf - lastPerf));
      lastPerf = nowPerf;
      const cycleMs = Math.max(3400, p.doc.lines.length * 3400);

      let renderPosMs: number;
      let effectivePlaying = false;
      let effectiveRate = 1;

      if (p.autoPlayDemo) {
        renderPosMs = p.reducedMotion
          ? 1600
          : (nowPerf - SHARED_CASSETTE_ORIGIN_PERF) % cycleMs;
        effectivePlaying = !p.reducedMotion;
        effectiveRate = 1;
      } else {
        const anchor = p.clockAnchorRef?.current;
        const anchorPlaying = anchor ? anchor.isPlaying : p.isPlaying;
        effectiveRate = anchor
          ? anchor.playbackRate > 0
            ? anchor.playbackRate
            : 1
          : p.playbackRate > 0
            ? p.playbackRate
            : 1;

        const targetPosMs = anchor
          ? resolveAnchoredTargetMs(anchor, nowPerf)
          : p.positionMs;
        renderPosMs = advanceSmoothPlaybackClock(
          pllRef.current,
          p.doc.trackKey,
          targetPosMs,
          nowPerf,
          anchorPlaying,
          effectiveRate,
          p.reducedMotion
        );

        // Treat cassette as playing whenever live status is Playing OR the clock actually advanced
        if (Math.abs(renderPosMs - lastRenderPosRef.current) > 0.25) {
          lastAdvancePerfRef.current = nowPerf;
        }
        lastRenderPosRef.current = renderPosMs;
        const recentlyAdvanced =
          lastAdvancePerfRef.current > 0 &&
          nowPerf - lastAdvancePerfRef.current < 260;

        effectivePlaying = !p.reducedMotion && (anchorPlaying || recentlyAdvanced);
      }

      // Smooth GPU beat-reactive pulse on the cassette body + music-synced glow (like Border Glow)
      const rawAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
      const musicLive = rawAudio.active && effectivePlaying;
      const targetBeat = musicLive ? rawAudio.beatPulse : 0;
      const targetBass = musicLive ? rawAudio.low : 0;
      const targetMid = musicLive ? rawAudio.mid : 0;

      const alpha = 1 - Math.exp(-dt / 80);
      const glowAlpha = 1 - Math.exp(-dt / 90);
      beatRef.current =
        Math.abs(targetBeat - beatRef.current) < 0.002
          ? targetBeat
          : beatRef.current + (targetBeat - beatRef.current) * alpha;
      bassGlowRef.current =
        Math.abs(targetBass - bassGlowRef.current) < 0.002
          ? targetBass
          : bassGlowRef.current + (targetBass - bassGlowRef.current) * glowAlpha;
      midGlowRef.current =
        Math.abs(targetMid - midGlowRef.current) < 0.002
          ? targetMid
          : midGlowRef.current + (targetMid - midGlowRef.current) * glowAlpha;

      if (cassetteWrapRef.current) {
        const scale = 1 + beatRef.current * 0.026;
        cassetteWrapRef.current.style.transform = `scale(${scale.toFixed(4)})`;
      }

      // Advance non-repeating fluid glow drift + reactive music swell
      if (effectivePlaying && dt > 0) {
        const sec = (dt / 1000) * effectiveRate;
        const a = anglesRef.current;
        a.coil = (a.coil + COIL_DEG_PER_SEC * sec) % 360;
        a.leftReel = (a.leftReel + LEFT_REEL_DEG_PER_SEC * sec) % 360;
        a.rightReel = (a.rightReel + RIGHT_REEL_DEG_PER_SEC * sec) % 360;
        a.roller = (a.roller + ROLLER_DEG_PER_SEC * sec) % 360;
        applyAngles();

        flowTimeRef.current += dt / 1000;
        const ft = flowTimeRef.current;
        const beat = beatRef.current;
        const bass = bassGlowRef.current;
        const mid = midGlowRef.current;

        if (amberGlowRef.current) {
          const ax = 2.4 * Math.sin(ft * 0.23) + 1.3 * Math.cos(ft * 0.59 + 1.1);
          const ay = 1.9 * Math.cos(ft * 0.31 + 0.4) + 1.0 * Math.sin(ft * 0.71);
          const ar = 2.5 * Math.sin(ft * 0.19 + 2.0);
          const reactiveScale = musicLive ? bass * 0.14 + beat * 0.09 : 0;
          const reactiveOpacity = musicLive ? bass * 0.22 + beat * 0.14 : 0;
          const as = (musicLive ? 0.94 : 1.0) + 0.024 * Math.sin(ft * 0.29 + 0.7) + reactiveScale;
          const ao = Math.min(1, (musicLive ? 0.62 : 0.76) + 0.08 * Math.sin(ft * 0.37 + 0.3) + reactiveOpacity);
          amberGlowRef.current.style.transform = `translate3d(${ax.toFixed(2)}%, ${ay.toFixed(2)}%, 0) rotate(${ar.toFixed(2)}deg) scale(${as.toFixed(4)})`;
          amberGlowRef.current.style.opacity = ao.toFixed(3);
        }
        if (plumGlowRef.current) {
          const px = 2.2 * Math.cos(ft * 0.19 + 1.7) + 1.2 * Math.sin(ft * 0.47);
          const py = 2.0 * Math.sin(ft * 0.27 + 0.9) + 0.9 * Math.cos(ft * 0.61);
          const pr = 2.2 * Math.cos(ft * 0.17 + 0.5);
          const reactiveScale = musicLive ? mid * 0.12 + beat * 0.05 : 0;
          const reactiveOpacity = musicLive ? mid * 0.24 + beat * 0.08 : 0;
          const ps = (musicLive ? 0.95 : 1.0) + 0.022 * Math.cos(ft * 0.21 + 1.2) + reactiveScale;
          const po = Math.min(1, (musicLive ? 0.56 : 0.7) + 0.08 * Math.cos(ft * 0.31 + 1.4) + reactiveOpacity);
          plumGlowRef.current.style.transform = `translate3d(${px.toFixed(2)}%, ${py.toFixed(2)}%, 0) rotate(${pr.toFixed(2)}deg) scale(${ps.toFixed(4)})`;
          plumGlowRef.current.style.opacity = po.toFixed(3);
        }
      } else if (lastLivePlayingRef.current === null) {
        applyAngles();
      }

      // Sync stage classes only on play/pause transitions
      if (lastLivePlayingRef.current !== effectivePlaying) {
        lastLivePlayingRef.current = effectivePlaying;
        if (stageRef.current) {
          stageRef.current.classList.toggle("is-spinning", effectivePlaying);
          stageRef.current.classList.toggle("is-paused", !effectivePlaying);
        }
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
  }, [doc, staticCard, reducedMotion]);

  const sizeScale =
    mode === "card" ? 0.56 : (preferences.lyricSizePercent || 100) / 100;
  const fontFamily = resolveFontFamily(preferences.lyricFont);
  const initialSpin =
    !reducedMotion &&
    !staticCard &&
    (autoPlayDemo || (clockAnchorRef?.current?.isPlaying ?? isPlaying));

  return (
    <div
      ref={stageRef}
      aria-label={snap.lineText || "Constellation Cassette Player"}
      className={`lyric-stage cassette-player-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      } ${initialSpin ? "is-spinning" : "is-paused"}`}
    >
      {/* Left column: Spherical fisheye purple-and-white CRT typography */}
      <div className="cassette-lyrics-col" aria-hidden="true">
        <FisheyeLyricsCanvas
          words={snap.words}
          activeWordIndex={snap.activeWordIndex}
          lineIndex={snap.lineIndex}
          hidden={snap.hidden}
          mode={mode}
          fontFamily={fontFamily}
          sizeScale={sizeScale}
          staticMode={staticCard}
          isPlaying={autoPlayDemo || (clockAnchorRef?.current?.isPlaying ?? isPlaying)}
          reducedMotion={reducedMotion}
        />
      </div>

      {/* Right column: Layered animated transparent Sony FX 60 cassette player */}
      <div className="cassette-player-col" aria-hidden="true">
        <div ref={cassetteWrapRef} className="cassette-body-wrap">
          <img
            ref={plumGlowRef}
            src={cassettePlumShadow}
            alt=""
            draggable={false}
            className="cassette-glow-layer cassette-plum-shadow"
          />
          <img
            ref={amberGlowRef}
            src={cassetteAmberLamp}
            alt=""
            draggable={false}
            className="cassette-glow-layer cassette-amber-lamp"
          />

          {/* Rotating dark magnetic tape coil */}
          <img
            ref={coilRef}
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
            ref={leftReelRef}
            src={cassetteReelLeft}
            alt=""
            draggable={false}
            className="cassette-layer cassette-reel cassette-reel-left"
          />
          <img
            ref={rightReelRef}
            src={cassetteReelRight}
            alt=""
            draggable={false}
            className="cassette-layer cassette-reel cassette-reel-right"
          />

          {/* Rotating corner guide rollers */}
          <img
            ref={leftRollerRef}
            src={cassetteRollerLeft}
            alt=""
            draggable={false}
            className="cassette-layer cassette-roller cassette-roller-left"
          />
          <img
            ref={rightRollerRef}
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
        </div>
      </div>
    </div>
  );
};
