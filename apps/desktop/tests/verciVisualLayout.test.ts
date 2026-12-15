import { describe, expect, it } from "vitest";
import { STYLES_CATALOG, buildDemoDocument } from "../src/data/stylesCatalog";
import {
  computeVerciStageTransform,
  computeVerciVisualLayout,
  resolveVerciIconSide,
} from "../src/utils/verciVisualLayout";
import { TimedWord } from "../src/utils/wordSync";

function toTimedWords(line: string, activeIdx: number): TimedWord[] {
  const tokens = line.split(/\s+/).filter(Boolean);
  return tokens.map((word, index) => ({
    index,
    text: word,
    startMs: index * 400,
    endMs: (index + 1) * 400,
    elapsedMs: index === activeIdx ? 120 : 400,
    active: index === activeIdx,
    passed: index < activeIdx,
    progress: index < activeIdx ? 1 : index === activeIdx ? 0.3 : 0,
  }));
}

describe("verciVisualLayout (Fisheye Visual replication of Verci Visual)", () => {
  it("configures fisheye_visual with Verci Visual emerald-gold palette and demo lines", () => {
    const def = STYLES_CATALOG.find((s) => s.id === "fisheye_visual");
    expect(def).toBeDefined();
    expect(def!.name).toBe("Fisheye Visual");
    expect(def!.description).toBe(
      "A centered stack, with an icon for every word that has one."
    );
    expect(def!.heroGradient).toContain("#053e38");
    expect(def!.cardGradient).toContain("#043e38");
    expect(def!.demoLines).toHaveLength(3);

    const doc = buildDemoDocument("fisheye_visual");
    expect(doc.lines[0].text).toBe("Gold on the water, fire in the sky");
  });

  it("maintains a centered 4-row stack plus 1 smoothly exiting top row", () => {
    const words = toTimedWords("Gold on the water, fire in the sky", 5);
    const layout = computeVerciVisualLayout(words, 5, 1, "hero");

    expect(layout.winStart).toBe(2);
    expect(layout.winEnd).toBe(6);
    expect(layout.renderStart).toBe(1);
    expect(layout.rows).toHaveLength(5);

    expect(layout.rows[0].isExitingRow).toBe(true);
    expect(layout.rows[0].opacity).toBe(0);
    expect(layout.rows[0].text).toBe("on");

    const liveRows = layout.rows.filter((r) => !r.isExitingRow);
    expect(liveRows.map((r) => r.text)).toEqual(["the", "water,", "fire", "in"]);
    expect(liveRows[3].isActive).toBe(true);
    expect(liveRows[3].opacity).toBe(1);

    // Vertically centered around 0
    const avgY =
      (liveRows[0].yPx + liveRows[liveRows.length - 1].yPx) / 2;
    expect(Math.abs(avgY)).toBeLessThan(8);
  });

  it("matches Verci icon availability, left/right placement, typography scale, and watermark echo", () => {
    const line1 = toTimedWords("Gold on the water, fire in the sky", 7);
    const l1 = computeVerciVisualLayout(line1, 7, 1, "hero");
    const live1 = l1.rows.filter((r) => !r.isExitingRow);

    // Window [fire, in, the, sky] -> connector words ("in", "the") are smaller than content ("fire", "sky")
    const fire = live1.find((r) => r.text === "fire")!;
    const inWord = live1.find((r) => r.text === "in")!;
    const sky = live1.find((r) => r.text === "sky")!;

    expect(fire.fontSizeRem).toBeGreaterThan(inWord.fontSizeRem);
    expect(fire.hasIcon).toBe(true);
    expect(fire.iconSide).toBe("left");
    expect(inWord.hasIcon).toBe(false);
    expect(sky.hasIcon).toBe(true);
    expect(sky.iconSide).toBe("right");
    expect(l1.activeWatermarkWord).toBe("sky");

    // Line 2 ("Call till the morning sun") & Line 3 ("Is it you I hear in the rain?")
    expect(resolveVerciIconSide("Call", 0, 5)).toBe("right");
    expect(resolveVerciIconSide("morning", 3, 5)).toBe("left");
    expect(resolveVerciIconSide("sun", 4, 5)).toBe("right");
    expect(resolveVerciIconSide("hear", 4, 8)).toBe("left");
    expect(resolveVerciIconSide("rain?", 7, 8)).toBe("left");

    expect(live1.find((r) => r.text === "fire")!.isLineFinal).toBe(false);
    expect(sky.isLineFinal).toBe(true);

    const liveTransform = computeVerciStageTransform(1200, 1.03, false, "hero");
    const reducedTransform = computeVerciStageTransform(1200, 1, true, "hero");
    expect(liveTransform).toBe("scale(1.0300)");
    expect(reducedTransform).toBe("scale(1)");
  });
});
