import { ActiveLyricFrame, TimedWord } from "./wordSync";

/**
 * Centralized timing and staging constants for the Verci-inspired
 * "Native Design" lyric message thread.
 */
export const NATIVE_DESIGN_TIMING = {
  /** Bubble entrance duration (soft upward settle + scale + blur resolve). */
  entranceDurationMs: 320,
  /** Word reveal ease-out duration inside the active bubble. */
  wordRevealDurationMs: 180,
  /** Readable pause cadence between completed lines. */
  interLineDelayMs: 380,
  /** Soft crossfade duration when transitioning between 3-line groups. */
  groupCrossfadeMs: 650,
  /** Number of messages staged per conversation group (1 incoming + 2 outgoing). */
  groupSize: 3,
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
 * Computes the deterministic staged bubble list for the current lyric frame.
 * Groups lines into 3-message exchanges (incoming charcoal left, then two outgoing
 * electric-blue right) while preserving completed earlier bubbles in the group.
 */
export function computeNativeThreadBubbles(
  frame: ActiveLyricFrame,
  staticReveal = false
): NativeBubbleItem[] {
  const activeLine = frame.line;
  if (!activeLine) {
    return frame.nextLines.slice(0, NATIVE_DESIGN_TIMING.groupSize).map((line, idx) => ({
      id: line.id,
      text: line.text,
      role: idx === 0 ? "incoming" : "outgoing",
      hasTail: idx === 0 || idx === NATIVE_DESIGN_TIMING.groupSize - 1,
      isActive: false,
      isDimmed: false,
      words: [],
    }));
  }

  const groupSize = NATIVE_DESIGN_TIMING.groupSize;
  const posInGroup = frame.lineIndex % groupSize;

  // Include completed lines from the current group; if at the start of a new group,
  // keep the most recent outgoing line softly dimmed as a gentle group crossfade cue.
  const prevInGroup =
    posInGroup > 0 ? frame.prevLines.slice(-posInGroup) : frame.prevLines.slice(-1);

  const threadLines = [...prevInGroup, activeLine];

  return threadLines.map((line, idx) => {
    const isPrevGroupTail = posInGroup === 0 && prevInGroup.length > 0 && idx === 0;
    const isActive = line.id === activeLine.id;
    const logicalSlot = isPrevGroupTail
      ? groupSize - 1
      : posInGroup === 0
        ? 0
        : idx;

    const role: NativeSenderRole = logicalSlot === 0 ? "incoming" : "outgoing";
    const hasTail = role === "incoming" || isActive || isPrevGroupTail;

    return {
      id: line.id,
      text: line.text,
      role,
      hasTail,
      isActive,
      isDimmed: isPrevGroupTail,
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
