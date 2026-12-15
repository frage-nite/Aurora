import { describe, expect, it } from "vitest";
import { STYLES_CATALOG, buildDemoDocument } from "../src/data/stylesCatalog";
import {
  computeGlyphLensState,
  evaluateDrumSpring,
  evaluateFisheyeWarp,
} from "../src/utils/glyphFisheyeMath";

describe("glyphFisheyeMath (Glyph Verci-style Optical Fisheye Lens)", () => {
  it("configures slot 3 (id: visual) as Glyph with plum-coral fisheye identity and iconless lines", () => {
    const slot3 = STYLES_CATALOG[2];
    expect(slot3.id).toBe("visual");
    expect(slot3.name).toBe("Glyph");
    expect(slot3.heroGradient).toContain("#340b38");
    expect(slot3.cardGradient).toContain("#4b1248");
    expect(slot3.description.toLowerCase()).toContain("fisheye");
    expect(slot3.demoLines).toHaveLength(3);
  });

  it("produces radial barrel magnification at center and compression toward circular lens edges", () => {
    const center = evaluateFisheyeWarp(0, 0);
    const mid = evaluateFisheyeWarp(0, 0.45);
    const edge = evaluateFisheyeWarp(0, 0.88);
    const outside = evaluateFisheyeWarp(0, 1.15);

    expect(center.radialScale).toBeCloseTo(0.56, 2);
    expect(center.apertureAlpha).toBe(1);
    expect(mid.radialScale).toBeGreaterThan(center.radialScale);
    expect(edge.radialScale).toBeGreaterThan(1.0);
    expect(edge.apertureAlpha).toBeLessThan(1);
    expect(edge.apertureAlpha).toBeGreaterThan(0);
    expect(outside.apertureAlpha).toBe(0);
  });

  it("drives continuous rolling drum progression, paper cutout strips, and reducedMotion stability", () => {
    const doc = buildDemoDocument("visual");

    // Word 0 lead cutout flash holds crisp inside first 150ms
    const w0Start = computeGlyphLensState(doc, 40, false);
    expect(w0Start.hidden).toBe(false);
    expect(w0Start.activeWordIndex).toBe(0);
    expect(w0Start.visibleWords[0].isCutout).toBe(true);
    expect(w0Start.visibleWords[0].cutoutAlpha).toBe(1);
    // Word 1 waits cleanly behind lead cutout flash before fading in
    expect(w0Start.visibleWords[1].opacityScale).toBe(0);
    expect(w0Start.visibleWords[1].isCutout).toBe(true);

    // Mid-roll transition smoothly interpolates scrollSlot rather than snapping
    const lineStepMs = 3400 / doc.lines[0].words.length;
    const midRoll = computeGlyphLensState(doc, lineStepMs * 2 + 70, false);
    expect(midRoll.activeWordIndex).toBe(2);
    expect(midRoll.scrollSlot).toBeGreaterThan(1);
    expect(midRoll.scrollSlot).toBeLessThan(2.08);
    expect(evaluateDrumSpring(0.5)).toBeGreaterThan(0.95);

    // Reduced motion locks discrete positions with no smear or flash cutout
    const reduced = computeGlyphLensState(doc, lineStepMs * 2 + 40, true);
    expect(reduced.scrollSlot).toBe(2);
    expect(reduced.lineEnterProgress).toBe(1);
  });
});
