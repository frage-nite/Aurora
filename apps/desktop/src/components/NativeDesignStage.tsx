import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
let cachedMinuteTime = "00:00";

function getCached24hClock(): string {
  const minuteBucket = Math.floor(Date.now() / 60000);
  if (minuteBucket !== cachedMinuteKey) {
    cachedMinuteKey = minuteBucket;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    cachedMinuteTime = `${hh}:${mm}`;
  }
  return cachedMinuteTime;
}

/**
 * Carbon-copy VSync stage for Verci's "Native Design":
 * - Fixed-width alternating column so left charcoal & right electric-blue capsules
 *   stay anchored to their sender edges regardless of bubble count
 * - Bottom-anchored FLIP slot glides so older bubbles smoothly push upward on GPU
 * - Underdamped angled blur-in bubble entrance with recoil settle
 * - Pre-sized active bubble preventing reflow while words pop in left-to-right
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
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevTopsRef = useRef<Map<string, number>>(new Map());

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
    prevTopsRef.current.clear();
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
  const bubbles = useMemo(
    () =>
      frame.isIntro || frame.isInstrumentalGap
        ? []
        : computeNativeThreadBubbles(frame, staticCard),
    [
      frame.isIntro,
      frame.isInstrumentalGap,
      frame.lineIndex,
      frame.activeWordIndex,
      frame.line?.id,
      frame.prevLines.length,
      frame.words,
      staticCard,
    ]
  );

  // Smooth GPU FLIP push-up for existing bubbles whenever a new line arrives below
  useLayoutEffect(() => {
    if (reducedMotion || staticCard) {
      prevTopsRef.current.clear();
      return;
    }

    const nextTops = new Map<string, number>();
    const anims: Array<() => void> = [];

    for (const item of bubbles) {
      const el = rowRefs.current.get(item.id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      nextTops.set(item.id, rect.top);

      if (!item.isActive) {
        const oldTop = prevTopsRef.current.get(item.id);
        if (oldTop !== undefined) {
          const dy = oldTop - rect.top;
          if (Math.abs(dy) > 1.5 && Math.abs(dy) < 160) {
            el.style.transition = "none";
            el.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
            anims.push(() => {
              el.style.transition = `transform ${NATIVE_DESIGN_TIMING.pushUpDurationMs}ms cubic-bezier(0.22, 1.18, 0.36, 1), opacity ${NATIVE_DESIGN_TIMING.groupCrossfadeMs}ms ease-out, filter ${NATIVE_DESIGN_TIMING.groupCrossfadeMs}ms ease-out`;
              el.style.transform = "translate3d(0, 0, 0)";
            });
          }
        }
      }
    }

    prevTopsRef.current = nextTops;

    if (anims.length > 0) {
      const raf = requestAnimationFrame(() => {
        for (const run of anims) run();
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [frame.line?.id, reducedMotion, staticCard]);

  if (frame.isIntro || frame.isInstrumentalGap || bubbles.length === 0) {
    return null;
  }

  const nowTime = getCached24hClock();
  const isStatic = reducedMotion || staticCard;
  const sizeScale =
    mode === "card" ? 0.5 : Math.min(1.22, (preferences.lyricSizePercent || 100) / 100);
  const bubbleFontRem = (mode === "card" ? 1.12 : 1.18) * sizeScale;

  // Hide timestamp softly once the rolling stack fills to 3+ messages (like Verci)
  const visibleActiveCount = bubbles.filter((b) => !b.isDimmed && !b.isExitingTop).length;
  const showTimestamp = visibleActiveCount <= 2;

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
        <div
          className={`imessage-timestamp ${
            showTimestamp ? "is-visible" : "is-hidden"
          }`}
        >
          <strong>Today</strong> {nowTime}
        </div>
        <div
          className={`imessage-stack-viewport ${
            visibleActiveCount >= 3 ? "has-top-fade" : ""
          }`.trim()}
        >
          {bubbles.map((item) => {
            const isEntering = item.isActive && !isStatic;
            return (
              <div
                key={item.id}
                ref={(node) => {
                  if (node) rowRefs.current.set(item.id, node);
                  else rowRefs.current.delete(item.id);
                }}
                className={`imessage-row ${item.role} ${
                  item.isActive ? "is-active" : "is-prev"
                } ${item.isDimmed ? "is-dimmed" : ""} ${
                  item.isExitingTop ? "is-exiting-top" : ""
                }`.trim()}
              >
                <div
                  className={`imessage-bubble ${isEntering ? "is-entering" : ""} ${
                    item.hasTail ? "has-tail" : ""
                  }`.trim()}
                  style={{ fontSize: `${bubbleFontRem.toFixed(3)}rem` }}
                >
                  {item.isActive ? (
                    <span className="imessage-word-flow">
                      {item.words.map((w) => {
                        const shown =
                          w.passed || w.active || w.index === 0 || staticCard;
                        return (
                          <span
                            key={`${item.id}-w-${w.index}`}
                            className={`imessage-word imessage-word-mask ${
                              shown ? "is-revealed" : "is-pending-word"
                            } ${w.active ? "is-active-word" : ""}`.trim()}
                          >
                            {Array.from(w.text).map((ch, charIdx) => (
                              <span
                                key={`${item.id}-w-${w.index}-c-${charIdx}`}
                                className="imessage-char"
                                style={
                                  shown && !isStatic
                                    ? { animationDelay: `${charIdx * 22}ms` }
                                    : undefined
                                }
                              >
                                {ch}
                              </span>
                            ))}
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
                      viewBox="0 0 16 18"
                      aria-hidden="true"
                    >
                      {item.role === "incoming" ? (
                        <path
                          d="M15.5 0C15.5 9.2 9.4 15.2 0.8 17.4C0.1 17.6 0 16.9 0.5 16.4C4.2 12.6 5.9 7.8 6.4 0Z"
                          fill="#202227"
                        />
                      ) : (
                        <path
                          d="M0.5 0C0.5 9.2 6.6 15.2 15.2 17.4C15.9 17.6 16 16.9 15.5 16.4C11.8 12.6 10.1 7.8 9.6 0Z"
                          fill="#0685F3"
                        />
                      )}
                    </svg>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
