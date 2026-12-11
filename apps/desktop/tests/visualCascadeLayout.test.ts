import { describe, expect, it } from "vitest";
import { STYLES_CATALOG, buildDemoDocument } from "../src/data/stylesCatalog";
import { computeActiveFrame } from "../src/utils/wordSync";
import {
  buildGlyphRibbonPlan,
  computeGlyphTickerOffset,
  evaluateGlyphRibbonCamera,
  evaluateGlyphWordSlice,
  isRibbonEmphasisWord,
  pickContrastInk,
} from "../src/utils/visualCascadeLayout";

describe("visualCascadeLayout (Glyph Kinetic Bauhaus Ribbon & Chromatic Slice)", () => {
  it("preserves slot 3 (id: visual) as Glyph with electric carbon/cyan identity and WCAG contrast", () => {
    const slot3 = STYLES_CATALOG[2];
    expect(slot3.id).toBe("visual");
    expect(slot3.name).toBe("Glyph");
    expect(slot3.accentHex).toBe("#38bdf8");
    expect(slot3.heroGradient).toContain("#090d14");
    expect(slot3.description.toLowerCase()).toContain("ribbon");
    expect(slot3.demoLines).toHaveLength(3);

    expect(pickContrastInk("#38bdf8")).toBe("#071310");
    expect(pickContrastInk("#ffffff")).toBe("#071310");
    expect(pickContrastInk("#1e1b4b")).toBe("#ffffff");
    expect(pickContrastInk("#831843")).toBe("#ffffff");
  });

  it("builds horizontal ribbon coordinates monotonically with emphasis tagging", () => {
    const doc = buildDemoDocument("visual");
    const frame = computeActiveFrame(doc, 0);
    const plan = buildGlyphRibbonPlan("line-0", frame.words, 44);

    expect(plan.words.length).toBe(frame.words.length);
    expect(plan.totalWidthPx).toBeGreaterThan(200);
    expect(isRibbonEmphasisWord("water,")).toBe(true);
    expect(isRibbonEmphasisWord("on")).toBe(false);
    expect(isRibbonEmphasisWord("the")).toBe(false);

    for (let i = 1; i < plan.words.length; i++) {
      expect(plan.words[i].worldX).toBeGreaterThan(plan.words[i - 1].worldX);
    }
  });

  it("tracks active word smoothly with horizontal ribbon camera", () => {
    const doc = buildDemoDocument("visual");
    const frame = computeActiveFrame(doc, 0);
    const plan = buildGlyphRibbonPlan("line-0", frame.words, 44);

    const camStart = evaluateGlyphRibbonCamera(plan, plan.words[0].startMs + 10);
    expect(camStart.activeIndex).toBe(0);
    expect(camStart.targetX).toBeCloseTo(plan.words[0].worldX, 1);

    const w3 = plan.words[3];
    const camMid = evaluateGlyphRibbonCamera(plan, w3.startMs + 20);
    expect(camMid.activeIndex).toBe(3);
    expect(camMid.targetX).toBeGreaterThan(camStart.targetX);
    expect(camMid.lineProgress).toBeGreaterThan(0.2);
  });

  it("evaluates sliced shutter convergence, elastic shear, chromatic prism hit, and beat ripple", () => {
    const doc = buildDemoDocument("visual");
    const frame = computeActiveFrame(doc, 0);
    const plan = buildGlyphRibbonPlan("line-0", frame.words, 44);
    const w0 = plan.words[0];

    const onset = evaluateGlyphWordSlice(w0, true, w0.startMs + 15, 0.5, false);
    const settled = evaluateGlyphWordSlice(w0, true, w0.startMs + 260, 0.8, false);
    const passed = evaluateGlyphWordSlice(w0, false, w0.endMs + 220, 0, false);
    const upcoming = evaluateGlyphWordSlice(w0, false, w0.startMs - 500, 0, false);

    expect(onset.sliceSplitPx).toBeGreaterThan(8);
    expect(onset.chromaSplitPx).toBeGreaterThan(4);
    expect(Math.abs(onset.skewX)).toBeGreaterThan(0.05);
    expect(onset.scaleX).toBeGreaterThan(1.03);

    expect(settled.sliceSplitPx).toBe(0);
    expect(settled.chromaSplitPx).toBe(0);
    expect(settled.skewX).toBe(0);
    expect(settled.ripplePx).toBeGreaterThan(2);

    expect(passed.isPassed).toBe(true);
    expect(passed.opacity).toBeLessThan(0.5);
    expect(upcoming.opacity).toBeLessThan(0.5);

    const reduced = evaluateGlyphWordSlice(w0, true, w0.startMs + 15, 0.9, true);
    expect(reduced.sliceSplitPx).toBe(0);
    expect(reduced.chromaSplitPx).toBe(0);
    expect(reduced.ripplePx).toBe(0);
    expect(reduced.skewX).toBe(0);
  });

  it("computes continuous marquee ticker offset and freezes under reducedMotion", () => {
    const o1 = computeGlyphTickerOffset(0, 300, 40, false);
    const o2 = computeGlyphTickerOffset(1500, 300, 40, false);
    expect(o1).toBeCloseTo(0);
    expect(o2).toBeCloseTo(-60, 1);

    expect(computeGlyphTickerOffset(1500, 300, 40, true)).toBe(0);
  });
});
