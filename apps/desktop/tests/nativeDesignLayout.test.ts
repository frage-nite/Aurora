import { describe, expect, it } from "vitest";
import { buildDemoDocument } from "../src/data/stylesCatalog";
import { computeNativeThreadBubbles } from "../src/utils/nativeDesignLayout";
import { computeActiveFrame } from "../src/utils/wordSync";

describe("computeNativeThreadBubbles (Verci carbon-copy staging)", () => {
  const doc = buildDemoDocument("native_design");

  it("anchors line 0 as incoming charcoal left and lines 1..3 as outgoing blue right", () => {
    const f0 = computeActiveFrame(doc, 400);
    const b0 = computeNativeThreadBubbles(f0);
    expect(b0).toHaveLength(1);
    expect(b0[0].role).toBe("incoming");
    expect(b0[0].hasTail).toBe(true);
    expect(b0[0].isActive).toBe(true);
    expect(b0[0].isExitingTop).toBe(false);

    const f2 = computeActiveFrame(doc, 7200);
    const b2 = computeNativeThreadBubbles(f2);
    expect(b2).toHaveLength(3);
    expect(b2.map((b) => b.role)).toEqual(["incoming", "outgoing", "outgoing"]);
    // Only incoming and active bottom outgoing carry tails
    expect(b2.map((b) => b.hasTail)).toEqual([true, false, true]);
    expect(b2[2].isActive).toBe(true);
  });

  it("marks the pushed 4th bubble as exiting top while keeping 3 outgoing blue bubbles stacked", () => {
    const f3 = computeActiveFrame(doc, 10600);
    const b3 = computeNativeThreadBubbles(f3);
    expect(b3).toHaveLength(4);
    expect(b3[0].isExitingTop).toBe(true);
    expect(b3[0].role).toBe("incoming");
    expect(b3.slice(1).map((b) => b.role)).toEqual(["outgoing", "outgoing", "outgoing"]);
    expect(b3.slice(1).map((b) => b.hasTail)).toEqual([false, false, true]);
  });

  it("reveals all words immediately in static card mode", () => {
    const f1 = computeActiveFrame(doc, 3800);
    const bubbles = computeNativeThreadBubbles(f1, true);
    const active = bubbles.find((b) => b.isActive);
    expect(active).toBeDefined();
    expect(active!.words.every((w) => w.passed && !w.active)).toBe(true);
  });
});
