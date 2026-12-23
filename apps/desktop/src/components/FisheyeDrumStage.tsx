import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  FisheyeStageMode,
  computeFisheyeEffScale,
  computeFisheyeLensTransform,
  getFisheyeWordBaseRem,
  getFisheyeWordVisualHeight,
  resolveFisheyeIconSide,
  sampleFisheyeContinuousPose,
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

interface LineSnapshot {
  lineIndex: number;
  lineKey: string;
  lineText: string;
  words: TimedWord[];
  initialWordIndex: number;
  initialLeadFlash: number;
  hidden: boolean;
}

interface FrozenExitRow {
  index: number;
  text: string;
  baseRem: number;
  iconSide: "left" | "right";
  iconSizePx: number;
  transform: string;
  opacity: number;
  zIndex: number;
  cutoutOpacity: number;
  textColor: string;
}

interface ExitingLineState {
  key: string;
  rows: FrozenExitRow[];
}

interface RowDomRefs {
  slot: HTMLDivElement | null;
  cutout: HTMLSpanElement | null;
  plainText: HTMLSpanElement | null;
  echo: HTMLSpanElement | null;
  iconWrap: HTMLSpanElement | null;
}

const SHARED_FISHEYE_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

// Spring tuned for tactile, silky 60/120fps barrel roll (~165ms settle, zeta ~0.90)
const DRUM_SPRING_STIFFNESS = 290;
const DRUM_SPRING_DAMPING = 31;
const LEAD_FLASH_DURATION_MS = 195;
const ECHO_DURATION_MS = 230;
const FOCAL_POP_DURATION_MS = 200;
const EXIT_DURATION_MS = 210;

function extractLineSnapshot(doc: LyricsDocument, posMs: number): LineSnapshot {
  const frame = computeActiveFrame(doc, posMs);
  const hidden = frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
  const activeIdx = Math.max(0, Math.min(Math.max(0, frame.words.length - 1), frame.activeWordIndex));
  const elapsedMs = frame.words[activeIdx]?.elapsedMs ?? 0;
  const initialLeadFlash =
    activeIdx === 0 && elapsedMs >= 0 && elapsedMs < LEAD_FLASH_DURATION_MS
      ? 1 - elapsedMs / LEAD_FLASH_DURATION_MS
      : 0;
  return {
    lineIndex: frame.lineIndex,
    lineKey: `${doc.trackKey}::${frame.line?.id ?? `line-${frame.lineIndex}`}`,
    lineText: frame.line?.text ?? "",
    words: frame.words,
    initialWordIndex: activeIdx,
    initialLeadFlash,
    hidden,
  };
}

function interpolateFocalVisualH(
  words: TimedWord[],
  scrollPos: number,
  effScale: number
): number {
  if (words.length === 0) return 4.65 * effScale * 16 * 0.94;
  const clamped = Math.max(0, Math.min(words.length - 1, scrollPos));
  const lo = Math.floor(clamped);
  const hi = Math.min(words.length - 1, lo + 1);
  const frac = clamped - lo;
  const hLo = getFisheyeWordVisualHeight(words[lo].text, effScale);
  const hHi = getFisheyeWordVisualHeight(words[hi].text, effScale);
  return hLo + (hHi - hLo) * frac;
}

function computeSmoothLeadFlash(
  activeWordIndex: number,
  elapsedMs: number,
  reducedMotion: boolean
): number {
  if (reducedMotion || activeWordIndex !== 0) return 0;
  if (elapsedMs < 0 || elapsedMs >= LEAD_FLASH_DURATION_MS) return 0;
  const t = elapsedMs / LEAD_FLASH_DURATION_MS;
  // Hold crisp briefly then ease smoothly away
  const eased = t < 0.35 ? 0 : (t - 0.35) / 0.65;
  return 1 - eased * eased * (3 - 2 * eased);
}

function formatSlotTransform(
  yPx: number,
  zPx: number,
  rotateXDeg: number,
  skewXDeg: number,
  tiltDeg: number,
  scale: number
): string {
  return `translate3d(-50%, calc(-50% + ${yPx.toFixed(2)}px), ${zPx.toFixed(2)}px) rotateX(${rotateXDeg.toFixed(2)}deg) skewX(${skewXDeg.toFixed(2)}deg) rotateZ(${tiltDeg.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
}

/**
 * 60/120fps GPU-composited spherical 3-word barrel drum stage for Whoopy (`id: "fisheye"`).
 * Mounts each line's words once and drives continuous spring barrel scrolling, cutout crossfade,
 * arrival impulse, echo trail, and lens sway directly on DOM refs with zero per-frame React commits.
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
  const rowRefs = useRef<Map<number, RowDomRefs>>(new Map());
  const lastLensTransformRef = useRef<string>("");

  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs:
      !autoPlayDemo && clockAnchorRef?.current
        ? resolveAnchoredTargetMs(clockAnchorRef.current, performance.now())
        : positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
  });

  const springRef = useRef<{
    lineKey: string;
    scrollPos: number;
    scrollVel: number;
    targetWordIdx: number;
    lastTransitionPerf: number;
    lastWordIdx: number;
    leadFlashMix: number;
    lastFramePerf: number;
    hasInitialized: boolean;
  }>({
    lineKey: "",
    scrollPos: 0,
    scrollVel: 0,
    targetWordIdx: 0,
    lastTransitionPerf: 0,
    lastWordIdx: -1,
    leadFlashMix: 0,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    hasInitialized: false,
  });

  const sizeScale =
    mode === "card" ? 0.5 : (preferences.lyricSizePercent || 100) / 100;
  const effScale = computeFisheyeEffScale(sizeScale, mode);
  const fontFamily = resolveFontFamily(preferences.lyricFont);

  const colors = useMemo(
    () =>
      preferences.matchAlbumCover
        ? {
            text: "rgba(255, 255, 255, 0.94)",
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

  const propsRef = useRef({
    doc,
    positionMs,
    preferences,
    audioFeatures,
    mode,
    effScale,
    colors,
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
    effScale,
    colors,
    reducedMotion,
    autoPlayDemo,
    isPlaying,
    playbackRate,
    clockAnchorRef,
    audioFeaturesRef,
  };

  const staticCard = mode === "card" && !autoPlayDemo;

  const initialPos = useMemo(() => {
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_FISHEYE_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return clockAnchorRef?.current
      ? resolveAnchoredTargetMs(clockAnchorRef.current, performance.now())
      : positionMs;
  }, [autoPlayDemo, doc.lines.length, reducedMotion]);

  const [lineSnap, setLineSnap] = useState<LineSnapshot>(() =>
    extractLineSnapshot(doc, initialPos)
  );
  const lineSnapRef = useRef(lineSnap);
  lineSnapRef.current = lineSnap;

  const [exitingLine, setExitingLine] = useState<ExitingLineState | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  const applyAllRowsDom = useCallback(
    (
      words: TimedWord[],
      scrollPos: number,
      leadFlashMix: number,
      effSc: number,
      nowPerf: number,
      activeIdx: number,
      isReduced: boolean,
      currentMode: FisheyeStageMode,
      paletteColors: typeof colors,
      transitionPerf: number
    ) => {
      if (words.length === 0) return;
      const focalVisualH = interpolateFocalVisualH(words, scrollPos, effSc);
      const sinceTransition = Math.max(0, nowPerf - transitionPerf);

      const popProgress =
        !isReduced && sinceTransition < FOCAL_POP_DURATION_MS
          ? 1 - sinceTransition / FOCAL_POP_DURATION_MS
          : 0;
      const popBoost = popProgress * popProgress * 0.055;

      const echoProgress =
        !isReduced && currentMode !== "card" && sinceTransition < ECHO_DURATION_MS
          ? sinceTransition / ECHO_DURATION_MS
          : 1;
      const echoOpacity =
        echoProgress < 1
          ? (1 - echoProgress) * (1 - echoProgress) * 0.34
          : 0;

      for (let i = 0; i < words.length; i++) {
        const refs = rowRefs.current.get(i);
        if (!refs?.slot) continue;

        const delta = i - scrollPos;
        if (Math.abs(delta) > 2.2) {
          if (refs.slot.style.visibility !== "hidden") {
            refs.slot.style.visibility = "hidden";
            refs.slot.style.opacity = "0";
          }
          continue;
        }

        const pose = sampleFisheyeContinuousPose(
          delta,
          focalVisualH,
          effSc,
          i,
          leadFlashMix
        );

        const isNearFocal = i === activeIdx && Math.abs(delta) < 0.72;
        const scale = pose.scale + (isNearFocal ? popBoost : 0);
        const cutoutOp = Math.max(0, Math.min(1, pose.cutoutOpacity));
        const zOrder = 20 - Math.min(15, Math.round(Math.abs(delta) * 5));

        if (refs.slot.style.visibility !== "visible") {
          refs.slot.style.visibility = "visible";
        }
        refs.slot.style.opacity = pose.opacity.toFixed(3);
        refs.slot.style.zIndex = String(zOrder);
        refs.slot.style.transform = formatSlotTransform(
          pose.yPx,
          pose.zPx,
          pose.rotateXDeg,
          pose.skewXDeg,
          pose.tiltDeg,
          scale
        );

        if (refs.cutout) {
          refs.cutout.style.opacity = cutoutOp.toFixed(3);
        }
        if (refs.plainText) {
          const nextColor = delta < -0.35 ? paletteColors.secondary : paletteColors.text;
          if (refs.plainText.style.color !== nextColor) {
            refs.plainText.style.color = nextColor;
          }
        }
        if (refs.echo) {
          const showEcho = isNearFocal && echoOpacity > 0.004 && cutoutOp < 0.45;
          if (showEcho) {
            const stretch = 1 + (1 - echoProgress) * 0.14;
            const driftX = -(1 - echoProgress) * 4.5;
            refs.echo.style.opacity = echoOpacity.toFixed(3);
            refs.echo.style.transform = `translate3d(${driftX.toFixed(2)}px, 0, -6px) scaleX(${stretch.toFixed(3)}) scaleY(${(1 - (1 - echoProgress) * 0.05).toFixed(3)})`;
          } else if (refs.echo.style.opacity !== "0") {
            refs.echo.style.opacity = "0";
          }
        }
        if (refs.iconWrap) {
          const iconPop = isNearFocal
            ? 1 + popProgress * popProgress * 0.14
            : 1;
          refs.iconWrap.style.transform =
            iconPop === 1 ? "scale(1)" : `scale(${iconPop.toFixed(3)})`;
        }
      }
    },
    []
  );

  // Build a frozen snapshot of the current line's exact live poses for seamless exit transition
  const captureExitSnapshot = useCallback(
    (prev: LineSnapshot): ExitingLineState | null => {
      if (prev.hidden || prev.words.length === 0) return null;
      const sp = springRef.current;
      const focalVisualH = interpolateFocalVisualH(prev.words, sp.scrollPos, propsRef.current.effScale);
      const rows: FrozenExitRow[] = [];

      for (let i = 0; i < prev.words.length; i++) {
        const delta = i - sp.scrollPos;
        if (Math.abs(delta) > 1.75) continue;
        const w = prev.words[i];
        const pose = sampleFisheyeContinuousPose(
          delta,
          focalVisualH,
          propsRef.current.effScale,
          i,
          sp.leadFlashMix
        );
        if (pose.opacity < 0.02) continue;
        const baseRem = getFisheyeWordBaseRem(w.text, propsRef.current.effScale);
        const cutoutOp = Math.max(0, Math.min(1, pose.cutoutOpacity));
        rows.push({
          index: i,
          text: w.text,
          baseRem,
          iconSide: resolveFisheyeIconSide(w.text, i),
          iconSizePx: Number((baseRem * 16 * 0.96).toFixed(1)),
          transform: formatSlotTransform(
            pose.yPx,
            pose.zPx,
            pose.rotateXDeg,
            pose.skewXDeg,
            pose.tiltDeg,
            pose.scale
          ),
          opacity: pose.opacity,
          zIndex: 20 - Math.min(15, Math.round(Math.abs(delta) * 5)),
          cutoutOpacity: cutoutOp,
          textColor: delta < -0.35 ? propsRef.current.colors.secondary : propsRef.current.colors.text,
        });
      }

      if (rows.length === 0) return null;
      return {
        key: `${prev.lineKey}::fexit::${Math.round(performance.now())}`,
        rows,
      };
    },
    []
  );

  // Clean up exit timer on unmount
  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  // Reset rowRefs when line changes and apply immediate initial DOM transforms before paint
  useLayoutEffect(() => {
    const sp = springRef.current;
    const isNewLine = sp.lineKey !== lineSnap.lineKey;
    if (isNewLine) {
      const entryStart =
        !staticCard && !reducedMotion && sp.hasInitialized && lineSnap.initialWordIndex === 0
          ? -0.56
          : lineSnap.initialWordIndex;
      sp.lineKey = lineSnap.lineKey;
      sp.scrollPos = entryStart;
      sp.scrollVel = 0;
      sp.targetWordIdx = lineSnap.initialWordIndex;
      sp.lastWordIdx = lineSnap.initialWordIndex;
      sp.leadFlashMix = reducedMotion ? 0 : lineSnap.initialLeadFlash;
      sp.lastTransitionPerf = typeof performance !== "undefined" ? performance.now() : 0;
      sp.hasInitialized = true;
    }

    if (!lineSnap.hidden) {
      applyAllRowsDom(
        lineSnap.words,
        sp.scrollPos,
        sp.leadFlashMix,
        effScale,
        typeof performance !== "undefined" ? performance.now() : 0,
        sp.targetWordIdx,
        reducedMotion,
        mode,
        colors,
        sp.lastTransitionPerf
      );
    }
  }, [lineSnap, staticCard, reducedMotion, effScale, mode, colors, applyAllRowsDom]);

  // Sync static card pose immediately when props change (zero RAF loop when unhovered)
  useEffect(() => {
    if (!staticCard) return;
    const next = extractLineSnapshot(doc, positionMs);
    const cur = lineSnapRef.current;
    if (next.lineKey !== cur.lineKey || next.hidden !== cur.hidden) {
      lineSnapRef.current = next;
      setLineSnap(next);
    }
    const sp = springRef.current;
    sp.scrollPos = next.initialWordIndex;
    sp.scrollVel = 0;
    sp.targetWordIdx = next.initialWordIndex;
    sp.lastWordIdx = next.initialWordIndex;
    sp.leadFlashMix = reducedMotion ? 0 : next.initialLeadFlash;
    applyAllRowsDom(
      next.words,
      sp.scrollPos,
      sp.leadFlashMix,
      effScale,
      0,
      sp.targetWordIdx,
      true,
      "card",
      colors,
      -9999
    );
    if (stageRef.current) {
      const t = computeFisheyeLensTransform(positionMs, 1, reducedMotion, "card");
      lastLensTransformRef.current = t;
      stageRef.current.style.transform = t;
    }
  }, [doc, staticCard, positionMs, reducedMotion, effScale, colors, applyAllRowsDom]);

  // Main 60/120fps imperative animation loop (never runs on idle static cards)
  useEffect(() => {
    if (staticCard) return;

    if (reducedMotion) {
      if (stageRef.current) {
        const t = computeFisheyeLensTransform(positionMs, 1, true, mode);
        lastLensTransformRef.current = t;
        stageRef.current.style.transform = t;
      }
      return;
    }

    let raf = 0;
    let disposed = false;
    springRef.current.lastFramePerf = performance.now();

    const tick = (nowPerf: number) => {
      if (disposed) return;
      const p = propsRef.current;
      const sp = springRef.current;
      const cycleMs = Math.max(3400, p.doc.lines.length * 3400);

      let renderPosMs: number;
      if (p.autoPlayDemo) {
        renderPosMs = (nowPerf - SHARED_FISHEYE_ORIGIN_PERF) % cycleMs;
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
          false
        );
      }

      // 1. Update wide-angle lens sway + beat pulse on GPU compositor
      if (stageRef.current) {
        const lensTime = p.autoPlayDemo ? nowPerf - SHARED_FISHEYE_ORIGIN_PERF : renderPosMs;
        const activeAudio = p.audioFeaturesRef?.current ?? p.audioFeatures;
        const pulse = activeAudio.active ? 1 + activeAudio.beatPulse * 0.065 : 1;
        const lensTransform = computeFisheyeLensTransform(lensTime, pulse, false, p.mode);
        if (lensTransform !== lastLensTransformRef.current) {
          lastLensTransformRef.current = lensTransform;
          stageRef.current.style.transform = lensTransform;
        }
      }

      // 2. Check active lyric frame — commit React ONLY when the line itself changes
      const frame = computeActiveFrame(p.doc, renderPosMs);
      const hidden = frame.isIntro || frame.isInstrumentalGap || frame.words.length === 0;
      const nextLineKey = `${p.doc.trackKey}::${frame.line?.id ?? `line-${frame.lineIndex}`}`;
      const activeIdx = Math.max(
        0,
        Math.min(Math.max(0, frame.words.length - 1), frame.activeWordIndex)
      );
      const activeElapsedMs = frame.words[activeIdx]?.elapsedMs ?? 0;

      const curLine = lineSnapRef.current;
      if (nextLineKey !== curLine.lineKey || hidden !== curLine.hidden) {
        const sameDoc =
          !curLine.hidden &&
          curLine.lineKey.split("::")[0] === nextLineKey.split("::")[0];

        if (sameDoc) {
          const exitSnap = captureExitSnapshot(curLine);
          if (exitSnap) {
            setExitingLine(exitSnap);
            if (exitTimerRef.current !== null) {
              window.clearTimeout(exitTimerRef.current);
            }
            exitTimerRef.current = window.setTimeout(() => {
              setExitingLine(null);
              exitTimerRef.current = null;
            }, EXIT_DURATION_MS);
          }
        } else {
          setExitingLine(null);
        }

        const nextLineSnap: LineSnapshot = {
          lineIndex: frame.lineIndex,
          lineKey: nextLineKey,
          lineText: frame.line?.text ?? "",
          words: frame.words,
          initialWordIndex: activeIdx,
          initialLeadFlash: computeSmoothLeadFlash(activeIdx, activeElapsedMs, false),
          hidden,
        };
        lineSnapRef.current = nextLineSnap;
        setLineSnap(nextLineSnap);
        sp.lastFramePerf = nowPerf;
        raf = requestAnimationFrame(tick);
        return;
      }

      // 3. Advance continuous spring scrollPos (sub-stepped for 60/120/144Hz stability)
      const rawDt = (nowPerf - sp.lastFramePerf) / 1000;
      sp.lastFramePerf = nowPerf;
      const clampedDt = Math.max(0, Math.min(0.05, rawDt));

      sp.targetWordIdx = activeIdx;
      if (activeIdx !== sp.lastWordIdx) {
        // Large seek jump (> 2 words): snap smoothly nearby so we never whip through 10 words
        if (Math.abs(activeIdx - sp.scrollPos) > 2.2) {
          sp.scrollPos = activeIdx > sp.scrollPos ? activeIdx - 0.55 : activeIdx + 0.55;
          sp.scrollVel = 0;
        }
        sp.lastWordIdx = activeIdx;
        sp.lastTransitionPerf = nowPerf;
      }

      const subSteps = clampedDt > 0.018 ? 2 : 1;
      const h = clampedDt / subSteps;
      for (let s = 0; s < subSteps; s++) {
        const disp = sp.scrollPos - sp.targetWordIdx;
        const accel = -DRUM_SPRING_STIFFNESS * disp - DRUM_SPRING_DAMPING * sp.scrollVel;
        sp.scrollVel += accel * h;
        sp.scrollPos += sp.scrollVel * h;
      }
      if (Math.abs(sp.scrollPos - sp.targetWordIdx) < 0.0008 && Math.abs(sp.scrollVel) < 0.004) {
        sp.scrollPos = sp.targetWordIdx;
        sp.scrollVel = 0;
      }

      sp.leadFlashMix = computeSmoothLeadFlash(activeIdx, activeElapsedMs, false);

      // 4. Write GPU transforms directly to DOM refs
      if (!hidden) {
        applyAllRowsDom(
          curLine.words,
          sp.scrollPos,
          sp.leadFlashMix,
          p.effScale,
          nowPerf,
          activeIdx,
          false,
          p.mode,
          p.colors,
          sp.lastTransitionPerf
        );
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [staticCard, reducedMotion, mode, positionMs, applyAllRowsDom, captureExitSnapshot]);

  const setRowRef = (index: number, field: keyof RowDomRefs) => (el: HTMLElement | null) => {
    let entry = rowRefs.current.get(index);
    if (!entry) {
      entry = {
        slot: null,
        cutout: null,
        plainText: null,
        echo: null,
        iconWrap: null,
      };
      rowRefs.current.set(index, entry);
    }
    entry[field] = el as never;
  };

  if (lineSnap.hidden && !exitingLine) {
    return null;
  }

  const initialFocalH = interpolateFocalVisualH(
    lineSnap.words,
    lineSnap.initialWordIndex,
    effScale
  );

  return (
    <div
      aria-label={lineSnap.lineText}
      className={`lyric-stage fisheye-drum-stage mode-${mode} ${
        reducedMotion ? "is-reduced-motion" : ""
      }`}
      style={{ fontFamily }}
    >
      <div ref={stageRef} className="fisheye-drum-3d" aria-hidden="true">
        {exitingLine && (
          <div key={exitingLine.key} className="fisheye-drum-layer is-exiting">
            {exitingLine.rows.map((row) => {
              const iconNode = withIcons ? (
                <KeywordIconBadge
                  word={row.text}
                  active={false}
                  size={row.iconSizePx}
                  disableDropShadow
                />
              ) : null;

              return (
                <div
                  key={`${exitingLine.key}-e-${row.index}`}
                  className="fisheye-drum-slot"
                  style={{
                    opacity: row.opacity,
                    zIndex: row.zIndex,
                    transform: row.transform,
                  }}
                >
                  <span className="fisheye-drum-inline">
                    {row.iconSide === "left" && iconNode}
                    <span className="fisheye-drum-word-wrap">
                      <span
                        className="fisheye-drum-word is-plain"
                        style={{
                          fontSize: `${row.baseRem}rem`,
                          color: row.textColor,
                        }}
                      >
                        {row.text}
                      </span>
                      <span
                        className="fisheye-drum-word is-cutout-overlay"
                        style={{
                          fontSize: `${row.baseRem}rem`,
                          backgroundColor: colors.highlightBg,
                          color: colors.highlightText,
                          opacity: row.cutoutOpacity,
                        }}
                      >
                        {row.text}
                      </span>
                    </span>
                    {row.iconSide === "right" && iconNode}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {!lineSnap.hidden && (
          <div key={lineSnap.lineKey} className="fisheye-drum-layer is-current">
            {lineSnap.words.map((word, index) => {
              const baseRem = getFisheyeWordBaseRem(word.text, effScale);
              const iconSide = resolveFisheyeIconSide(word.text, index);
              const iconSizePx = Number((baseRem * 16 * 0.96).toFixed(1));
              const initDelta = index - lineSnap.initialWordIndex;
              const initPose = sampleFisheyeContinuousPose(
                initDelta,
                initialFocalH,
                effScale,
                index,
                reducedMotion ? 0 : lineSnap.initialLeadFlash
              );
              const initVisible = Math.abs(initDelta) <= 2.2;
              const initCutoutOp = Math.max(0, Math.min(1, initPose.cutoutOpacity));

              const iconNode = withIcons ? (
                <span
                  ref={setRowRef(index, "iconWrap")}
                  className="fisheye-drum-icon-wrap"
                >
                  <KeywordIconBadge
                    word={word.text}
                    active={false}
                    size={iconSizePx}
                    disableDropShadow
                  />
                </span>
              ) : null;

              return (
                <div
                  key={`${lineSnap.lineKey}-w-${index}`}
                  ref={setRowRef(index, "slot")}
                  className="fisheye-drum-slot"
                  style={{
                    visibility: initVisible ? "visible" : "hidden",
                    opacity: initVisible ? initPose.opacity : 0,
                    zIndex: 20 - Math.min(15, Math.round(Math.abs(initDelta) * 5)),
                    transform: formatSlotTransform(
                      initPose.yPx,
                      initPose.zPx,
                      initPose.rotateXDeg,
                      initPose.skewXDeg,
                      initPose.tiltDeg,
                      initPose.scale
                    ),
                  }}
                >
                  <span className="fisheye-drum-inline">
                    {iconSide === "left" && iconNode}
                    <span className="fisheye-drum-word-wrap">
                      {mode !== "card" && !reducedMotion && (
                        <span
                          ref={setRowRef(index, "echo")}
                          className="fisheye-drum-echo"
                          style={{
                            fontSize: `${baseRem}rem`,
                            opacity: 0,
                          }}
                        >
                          {word.text}
                        </span>
                      )}
                      <span
                        ref={setRowRef(index, "plainText")}
                        className="fisheye-drum-word is-plain"
                        style={{
                          fontSize: `${baseRem}rem`,
                          color: initDelta < -0.35 ? colors.secondary : colors.text,
                        }}
                      >
                        {word.text}
                      </span>
                      <span
                        ref={setRowRef(index, "cutout")}
                        className="fisheye-drum-word is-cutout-overlay"
                        style={{
                          fontSize: `${baseRem}rem`,
                          backgroundColor: colors.highlightBg,
                          color: colors.highlightText,
                          opacity: initCutoutOp,
                        }}
                      >
                        {word.text}
                      </span>
                    </span>
                    {iconSide === "right" && iconNode}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
