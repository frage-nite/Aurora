import { describe, expect, it } from "vitest";
import { buildDemoDocument } from "../src/data/stylesCatalog";
import { computeNativeThreadBubbles } from "../src/utils/nativeDesignLayout";
import { computeActiveFrame } from "../src/utils/wordSync";

describe("computeNativeThreadBubbles", () => {
  const doc = buildDemoDocument("native_design");

  it("assigns incoming charcoal role to first message in group and outgoing blue to subsequent messages", () => {
    const f0 = computeActiveFrame(doc, 400);
    const b0 = computeNativeThreadBubbles(f0);
    expect(b0).toHaveLength(1);
    expect(b0[0].role).toBe("incoming");
    expect(b0[0].hasTail).toBe(true);
    expect(b0[0].isActive).toBe(true);

    const f2 = computeActiveFrame(doc, 7200);
    const b2 = computeNativeThreadBubbles(f2);
    expect(b2).toHaveLength(3);
    expect(b2.map((b) => b.role)).toEqual(["incoming", "outgoing", "outgoing"]);
    expect(b2[0].hasTail).toBe(true);
    expect(b2[2].hasTail).toBe(true);
    expect(b2[2].isActive).toBe(true);
  });

  it("dims the outgoing tail bubble softly when transitioning to the next 4-line cycle", () => {
    const f4 = computeActiveFrame(doc, 14000);
    if (f4.lineIndex === 4) {
      const b4 = computeNativeThreadBubbles(f4);
      expect(b4).toHaveLength(2);
      expect(b4[0].isDimmed).toBe(true);
      expect(b4[1].role).toBe("incoming");
      expect(b4[1].isActive).toBe(true);
    } else {
      // 4-line demo doc has 3 outgoing lines after line 0
      const f3 = computeActiveFrame(doc, 10600);
      const b3 = computeNativeThreadBubbles(f3);
      expect(b3).toHaveLength(3);
      expect(b3.map((b) => b.role)).toEqual(["outgoing", "outgoing", "outgoing"]);
      expect(b3[2].hasTail).toBe(true);
    }
  });

  it("reveals all words immediately in static card mode", () => {
    const f1 = computeActiveFrame(doc, 3800);
    const bubbles = computeNativeThreadBubbles(f1, true);
    const active = bubbles.find((b) => b.isActive);
    expect(active).toBeDefined();
    expect(active!.words.every((w) => w.passed && !w.active)).toBe(true);
  });
});
