import { describe, expect, it } from "vitest";
import { buildDemoDocument } from "../src/data/stylesCatalog";
import { computeActiveFrame } from "../src/utils/wordSync";
import { matchKeywordIcon } from "../src/utils/keywordIcons";
import {
  computeFisheyeDrumLayout,
  computeFisheyeLensTransform,
  resolveFisheyeIconSide,
} from "../src/utils/fisheyeDrumLayout";

describe("fisheyeDrumLayout (Whoopy spherical 3-word lens drum)", () => {
  it("renders persistent 5-tier drum roles (-2..+2) with cutout bottom slot and large center focal word", () => {
    const doc = buildDemoDocument("fisheye");
    const words = computeActiveFrame(doc, 0).words; // "Hold my heart like a paper plane"

    // Word 0 immediately after arrival (>190ms): focal "Hold" white, bottom cutout "my", far-bottom "heart"
    const atHold = computeFisheyeDrumLayout(words, 0, 220, 1, "hero", false);
    expect(atHold.rows.map((r) => r.role)).toEqual(["focal", "near-bottom", "far-bottom"]);
    expect(atHold.rows[0].text).toBe("Hold");
    expect(atHold.rows[0].isCutout).toBe(false);
    expect(atHold.rows[1].text).toBe("my");
    expect(atHold.rows[1].isCutout).toBe(true);
    expect(atHold.rows[2].opacity).toBe(0);

    // Lead flash during initial 0..190ms stamps word 0 with temporary paper cutout card while concealing word 1 until release
    const atHoldFlash = computeFisheyeDrumLayout(words, 0, 80, 1, "hero", false);
    expect(atHoldFlash.rows[0].isCutout).toBe(true);
    expect(atHoldFlash.rows[1].opacity).toBe(0);

    // Advancing to word 2 ("heart") smoothly promotes top->focal->bottom with full 5-slot drum
    const atHeart = computeFisheyeDrumLayout(words, 2, 240, 1, "hero", false);
    expect(atHeart.rows.map((r) => r.role)).toEqual([
      "far-top",
      "near-top",
      "focal",
      "near-bottom",
      "far-bottom",
    ]);
    expect(atHeart.rows.find((r) => r.role === "near-top")?.text).toBe("my");
    expect(atHeart.rows.find((r) => r.role === "focal")?.text).toBe("heart");
    expect(atHeart.rows.find((r) => r.role === "near-bottom")?.text).toBe("like");
  });

  it("matches video icon mappings and alternating icon sides while damping ultra-long words", () => {
    expect(matchKeywordIcon("Hold")).not.toBeNull();
    expect(matchKeywordIcon("heart")).not.toBeNull();
    expect(matchKeywordIcon("paper")).not.toBeNull();
    expect(matchKeywordIcon("plane")).not.toBeNull();
    expect(matchKeywordIcon("dry")).not.toBeNull();
    expect(matchKeywordIcon("road")).not.toBeNull();
    expect(matchKeywordIcon("runs")).not.toBeNull();

    expect(resolveFisheyeIconSide("paper", 5)).toBe("right");
    expect(resolveFisheyeIconSide("plane", 6)).toBe("left");
    expect(resolveFisheyeIconSide("moon", 5)).toBe("right");
    expect(resolveFisheyeIconSide("hear", 7)).toBe("left");

    const words = computeActiveFrame(
      {
        ...buildDemoDocument("fisheye"),
        lines: [
          {
            id: "long-1",
            startMs: 0,
            endMs: 3000,
            text: "Electroencephalographically",
            words: [{ text: "Electroencephalographically", startMs: 0, endMs: 3000 }],
          },
        ],
      },
      250
    ).words;
    const layout = computeFisheyeDrumLayout(words, 0, 250, 1, "hero", false);
    expect(layout.rows[0].fontSizeRem).toBeLessThan(3.0);
  });

  it("uses short wide-angle fisheye perspective and tight stack spacing", () => {
    const t0 = computeFisheyeLensTransform(1000, 1.05, true, "hero");
    const t1 = computeFisheyeLensTransform(9500, 1.05, true, "hero");
    expect(t0).toBe(t1);
    expect(t0).toContain("perspective(270px)");

    const liveA = computeFisheyeLensTransform(1000, 1, false, "hero");
    const liveB = computeFisheyeLensTransform(2600, 1, false, "hero");
    expect(liveA).not.toBe(liveB);
  });
});
