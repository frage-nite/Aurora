import { ActiveLyricFrame, TimedWord } from "./wordSync";

/**
 * Centralized timing and staging constants measured from 30fps captures
 * of Verci's "Native Design" style.
 */
export const NATIVE_DESIGN_TIMING = {
  /** Underdamped bubble entrance (blur-in + angled stretch + recoil settle). */
  entranceDurationMs: 520,
  /** Word rise + blur-pull + lingering swell duration measured at 60fps in Verci. */
  wordRevealDurationMs: 380,
  /** Vertical push-up transition for older bubbles when a new bubble lands. */
  pushUpDurationMs: 420,
  /** Soft crossfade duration when transitioning between 4-line cycles. */
  groupCrossfadeMs: 560,
  /** Cycle length: 1 incoming charcoal bubble + 3 outgoing electric-blue bubbles. */
  cycleSize: 4,
  /** Core visible bubbles before a pushed bubble fades out at the top edge. */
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
  /** True for the oldest bubble being pushed out through the top fade mask. */
  isExitingTop: boolean;
  /** 0 = bottom active bubble, 1 = immediately above, 2 = higher, 3 = exiting top. */
  slotFromBottom: number;
  words: TimedWord[];
}

/**
 * Computes the deterministic rolling bubble stack matching Verci's Native Design:
 * - Line 0 of each 4-line cycle is an incoming charcoal bubble (left, left tail).
 * - Lines 1..3 are outgoing electric-blue bubbles (right), pushing older bubbles up;
 *   only the active bottom outgoing bubble shows a right tail.
 * - At the start of a new cycle, prior cycle bubbles dim smoothly as the new incoming
 *   charcoal bubble rises in from bottom-left.
 */
export function computeNativeThreadBubbles(
  frame: ActiveLyricFrame,
  staticReveal = false
): NativeBubbleItem[] {
  const activeLine = frame.line;
  if (!activeLine) {
    return frame.nextLines
      .slice(0, NATIVE_DESIGN_TIMING.maxVisibleBubbles)
      .map((line, idx, arr) => {
        const isLast = idx === arr.length - 1;
        const role: NativeSenderRole = idx === 0 ? "incoming" : "outgoing";
        return {
          id: line.id,
          text: line.text,
          role,
          hasTail: role === "incoming" || isLast,
          isActive: false,
          isDimmed: false,
          isExitingTop: false,
          slotFromBottom: arr.length - 1 - idx,
          words: [],
        };
      });
  }

  const cycleSize = NATIVE_DESIGN_TIMING.cycleSize;
  const maxVisible = NATIVE_DESIGN_TIMING.maxVisibleBubbles;
  const posInCycle = frame.lineIndex % cycleSize;

  // Keep up to maxVisible prior lines so the oldest pushed bubble stays mounted
  // long enough to glide up and dissolve softly through the top fade mask.
  const prevCount =
    posInCycle === 0
      ? Math.min(2, frame.prevLines.length)
      : Math.min(posInCycle, maxVisible);
  const prevLines = frame.prevLines.slice(-prevCount);
  const threadLines = [...prevLines, activeLine];

  return threadLines.map((line, idx) => {
    const isActive = line.id === activeLine.id;
    const slotFromBottom = threadLines.length - 1 - idx;
    const lineCyclePos =
      (frame.lineIndex - slotFromBottom + cycleSize * 100) % cycleSize;

    const isPrevCycleDimmed =
      posInCycle === 0 && !isActive;

    const role: NativeSenderRole = isPrevCycleDimmed
      ? "outgoing"
      : lineCyclePos === 0
        ? "incoming"
        : "outgoing";

    const isExitingTop =
      !isPrevCycleDimmed && slotFromBottom >= maxVisible;

    // Verci shows left tail on incoming bubbles and right tail ONLY on the active
    // bottom outgoing bubble (or the dimmed outgoing tail right as a new cycle starts).
    const hasTail =
      role === "incoming" ||
      isActive ||
      (isPrevCycleDimmed && slotFromBottom === 1);

    return {
      id: line.id,
      text: line.text,
      role,
      hasTail,
      isActive,
      isDimmed: isPrevCycleDimmed,
      isExitingTop,
      slotFromBottom,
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
