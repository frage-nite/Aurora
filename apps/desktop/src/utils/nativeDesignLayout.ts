import { ActiveLyricFrame, TimedWord } from "./wordSync";

/**
 * Centralized timing and staging constants for the Verci "Native Design"
 * lyric message thread recreation.
 */
export const NATIVE_DESIGN_TIMING = {
  /** Bubble entrance duration (blur-in + angled stretch + settle). */
  entranceDurationMs: 360,
  /** Word pop-in duration inside the active bubble. */
  wordRevealDurationMs: 240,
  /** Readable pause cadence between completed lines. */
  interLineDelayMs: 380,
  /** Soft crossfade duration when transitioning between 4-line cycles. */
  groupCrossfadeMs: 650,
  /** Cycle length: 1 incoming charcoal bubble + 3 outgoing electric-blue bubbles. */
  cycleSize: 4,
  /** Maximum bubbles visible in the rolling stack at once. */
  maxVisibleBubbles: 3,
} as const;

export type NativeSenderRole = "incoming" | "outgoing";

export interface NativeBubbleItem {
  id: string;
  text: string;
  role: NativeSenderRole;
  hasTail: boolean;
  isActive: boolean;
  isDimmed: boolean;
  words: TimedWord[];
}

/**
 * Computes the deterministic rolling 3-bubble stack matching Verci's Native Design:
 * - Line 0 of each 4-line cycle is an incoming charcoal bubble (left, left tail).
 * - Lines 1..3 are outgoing electric-blue bubbles (right), pushing older bubbles up;
 *   only the active bottom outgoing bubble displays the right tail.
 */
export function computeNativeThreadBubbles(
  frame: ActiveLyricFrame,
  staticReveal = false
): NativeBubbleItem[] {
  const activeLine = frame.line;
  if (!activeLine) {
    return frame.nextLines
      .slice(0, NATIVE_DESIGN_TIMING.maxVisibleBubbles)
      .map((line, idx) => ({
        id: line.id,
        text: line.text,
        role: idx === 0 ? "incoming" : "outgoing",
        hasTail: idx === 0 || idx === NATIVE_DESIGN_TIMING.maxVisibleBubbles - 1,
        isActive: false,
        isDimmed: false,
        words: [],
      }));
  }

  const cycleSize = NATIVE_DESIGN_TIMING.cycleSize;
  const maxVisible = NATIVE_DESIGN_TIMING.maxVisibleBubbles;
  const posInCycle = frame.lineIndex % cycleSize;

  // Keep up to (maxVisible - 1) prior lines from the current cycle, or 1 dimmed
  // outgoing line at the start of a new cycle for a smooth group transition.
  const prevCount = posInCycle === 0 ? 1 : Math.min(posInCycle, maxVisible - 1);
  const prevLines = frame.prevLines.slice(-prevCount);
  const threadLines = [...prevLines, activeLine];

  return threadLines.map((line, idx) => {
    const isActive = line.id === activeLine.id;
    const isPrevCycleDimmed = posInCycle === 0 && prevLines.length > 0 && idx === 0;
    const offsetFromActive = threadLines.length - 1 - idx;
    const lineCyclePos = (frame.lineIndex - offsetFromActive + cycleSize * 100) % cycleSize;

    const role: NativeSenderRole = isPrevCycleDimmed
      ? "outgoing"
      : lineCyclePos === 0
        ? "incoming"
        : "outgoing";

    const hasTail = role === "incoming" || isActive;

    return {
      id: line.id,
      text: line.text,
      role,
      hasTail,
      isActive,
      isDimmed: isPrevCycleDimmed,
      words: isActive
        ? frame.words.map((w) => ({
            ...w,
            passed: staticReveal ? true : w.passed,
            active: staticReveal ? false : w.active,
          }))
        : [],
    };
  });
}
