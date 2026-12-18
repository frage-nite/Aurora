import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AudioFeatures,
  LyricsDocument,
  PaletteTokens,
  UserPreferences,
} from "../types/aurora";
import {
  LiveClockAnchor,
  PlaybackClockPll,
  advanceSmoothPlaybackClock,
  computeActiveFrame,
  resolveAnchoredTargetMs,
} from "../utils/wordSync";
import {
  NATIVE_DESIGN_TIMING,
  computeNativeThreadBubbles,
} from "../utils/nativeDesignLayout";

interface NativeDesignStageProps {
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

const SHARED_NATIVE_ORIGIN_PERF =
  typeof performance !== "undefined" ? performance.now() : 0;

let cachedMinuteKey = -1;
let cachedMinuteLabel = "12:00 PM";

function getCachedMinuteClock(): string {
  const minuteBucket = Math.floor(Date.now() / 60000);
  if (minuteBucket !== cachedMinuteKey) {
    cachedMinuteKey = minuteBucket;
    cachedMinuteLabel = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return cachedMinuteLabel;
}

/**
 * Dedicated deterministic VSync stage for Verci-inspired "Native Design":
 * - Upper-middle alternating charcoal incoming & electric-blue outgoing capsules
 * - Pre-sized active bubble preventing reflow while words reveal left-to-right
 * - Soft restrained ease-out bubble entrance and gentle group transitions
 */
export const NativeDesignStage: React.FC<NativeDesignStageProps> = ({
  doc,
  positionMs,
  preferences,
  mode,
  reducedMotion = false,
  autoPlayDemo = false,
  isPlaying = true,
  playbackRate = 1,
  clockAnchorRef,
}) => {
  const staticCard = mode === "card" && !autoPlayDemo;

  const pllRef = useRef<PlaybackClockPll>({
    smoothedPosMs: positionMs,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: doc.trackKey,
  });

  const propsRef = useRef({
    doc,
    positionMs,
    reducedMotion,
    autoPlayDemo,
    isPlaying,
    playbackRate,
    clockAnchorRef,
  });
  propsRef.current = {
    doc,
    positionMs,
    reducedMotion,
    autoPlayDemo,
    isPlaying,
    playbackRate,
    clockAnchorRef,
  };

  const initialPos = useMemo(() => {
    if (staticCard) return positionMs;
    if (autoPlayDemo) {
      const cycleMs = Math.max(3400, doc.lines.length * 3400);
      const elapsed =
        typeof performance !== "undefined"
          ? Math.max(0, performance.now() - SHARED_NATIVE_ORIGIN_PERF)
          : 0;
      return reducedMotion ? 1600 : elapsed % cycleMs;
    }
    return positionMs;
  }, [autoPlayDemo, doc.lines.length, positionMs, reducedMotion, staticCard]);

  const [renderPosMs, setRenderPosMs] = useState(initialPos);
  const lastCommitKeyRef = useRef("");

  useEffect(() => {
    const nowPerf = typeof performance !== "undefined" ? performance.now() : 0;
    const pos = staticCard
      ? positionMs
      : autoPlayDemo
        ? reducedMotion
          ? 1600
          : Math.max(0, nowPerf - SHARED_NATIVE_ORIGIN_PERF) %
            Math.max(3400, doc.lines.length * 3400)
        : clockAnchorRef?.current
          ? resolveAnchoredTargetMs(clockAnchorRef.current, nowPerf)
          : positionMs;
    pllRef.current.lastTrackKey = doc.trackKey;
    pllRef.current.smoothedPosMs = pos;
    pllRef.current.lastFramePerf = nowPerf;
    lastCommitKeyRef.current = "";
    setRenderPosMs(pos);
  }, [doc.trackKey, doc.kind, doc.lines.length, reducedMotion, autoPlayDemo, staticCard, positionMs]);

  useEffect(() => {
    if (reducedMotion || staticCard) {
      return;
    }

    let raf = 0;
    let disposed = false;

    const tick = (nowPerf: number) => {
      if (disposed) return;
      const p = propsRef.current;
      const cycleMs = Math.max(3400, p.doc.lines.length * 3400);

      let posMs: number;
      if (p.autoPlayDemo) {
        posMs = (nowPerf - SHARED_NATIVE_ORIGIN_PERF) % cycleMs;
      } else {
        const targetPosMs = p.clockAnchorRef?.current
          ? resolveAnchoredTargetMs(p.clockAnchorRef.current, nowPerf)
          : p.positionMs;
        posMs = advanceSmoothPlaybackClock(
          pllRef.current,
          p.doc.trackKey,
          targetPosMs,
          nowPerf,
          p.clockAnchorRef?.current ? p.clockAnchorRef.current.isPlaying : p.isPlaying,
          p.clockAnchorRef?.current ? p.clockAnchorRef.current.playbackRate : p.playbackRate,
          p.reducedMotion
        );
      }

      const frame = computeActiveFrame(p.doc, posMs);
      const hidden = frame.isIntro || frame.isInstrumentalGap ? 1 : 0;
      const lineId = frame.line?.id ?? `line-${frame.lineIndex}`;
      const commitKey = hidden
        ? "hidden"
        : `${p.doc.trackKey}::${lineId}::${frame.activeWordIndex}`;

      if (commitKey !== lastCommitKeyRef.current) {
        lastCommitKeyRef.current = commitKey;
        setRenderPosMs(posMs);
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [mode, reducedMotion, staticCard]);

  const frame = computeActiveFrame(doc, renderPosMs);
  if (frame.isIntro || frame.isInstrumentalGap) {
    return null;
  }

  const bubbles = computeNativeThreadBubbles(frame, staticCard);
  const nowClock = getCachedMinuteClock();
  const isStatic = reducedMotion || staticCard;
  const sizeScale =
    mode === "card" ? 0.5 : Math.min(1.25, (preferences.lyricSizePercent || 100) / 100);
  const bubbleFontRem = (mode === "card" ? 1.12 : 1.12) * sizeScale;

  return (
    <div
      className={`lyric-stage style-native mode-${mode} ${
        isStatic ? "is-static" : ""
      }`.trim()}
      style={
        {
          "--native-enter-ms": `${NATIVE_DESIGN_TIMING.entranceDurationMs}ms`,
          "--native-word-ms": `${NATIVE_DESIGN_TIMING.wordRevealDurationMs}ms`,
          "--native-fade-ms": `${NATIVE_DESIGN_TIMING.groupCrossfadeMs}ms`,
        } as React.CSSProperties
      }
    >
      <div className="imessage-thread">
        <div className="imessage-timestamp">Today {nowClock}</div>
        {bubbles.map((item) => (
          <div
            key={item.id}
            className={`imessage-row ${item.role} ${
              item.hasTail ? "has-tail" : ""
            } ${item.isActive ? "is-active" : "is-prev"} ${
              item.isDimmed ? "is-dimmed" : ""
            }`.trim()}
          >
            <div
              className="imessage-bubble"
              style={{ fontSize: `${bubbleFontRem.toFixed(3)}rem` }}
            >
              {item.isActive ? (
                <span className="imessage-word-flow">
                  {item.words.map((w) => {
                    const shown = w.passed || w.active || w.index === 0 || staticCard;
                    return (
                      <span
                        key={`${item.id}-w-${w.index}`}
                        className={`imessage-word ${
                          shown ? "is-revealed" : "is-pending-word"
                        } ${w.active ? "is-active-word" : ""}`.trim()}
                      >
                        {w.text}
                      </span>
                    );
                  })}
                </span>
              ) : (
                item.text
              )}
              {item.hasTail && (
                <svg
                  className={`imessage-tail ${
                    item.role === "incoming" ? "is-left" : "is-right"
                  }`}
                  viewBox="0 0 12 16"
                  aria-hidden="true"
                >
                  {item.role === "incoming" ? (
                    <path
                      d="M12 0C12 8.5 7 13.5 0 15.5C4.5 15.8 9.5 14.2 12 10.5V0Z"
                      fill="#17191E"
                    />
                  ) : (
                    <path
                      d="M0 0C0 8.5 5 13.5 12 15.5C7.5 15.8 2.5 14.2 0 10.5V0Z"
                      fill="#0788F5"
                    />
                  )}
                </svg>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
