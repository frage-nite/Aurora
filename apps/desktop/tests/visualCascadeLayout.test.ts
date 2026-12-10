import { describe, expect, it } from "vitest";
import { STYLES_CATALOG, buildDemoDocument } from "../src/data/stylesCatalog";
import { computeActiveFrame } from "../src/utils/wordSync";
import {
  computeGlyphAmbientTransform,
  computeGlyphChoreography,
  computeGlyphRowOffsetPercent,
  computeGlyphWaveDelayMs,
  computeGlyphWordDynamics,
  isGlyphEmphasisWord,
  pickContrastInk,
  resolveGlyphWordRole,
  selectGlyphEmphasisSet,
  splitBalancedGlyphRows,
} from "../src/utils/visualCascadeLayout";

describe("visualCascadeLayout (Glyph high-contrast sliding viewfinder)", () => {
  it("preserves slot 3 (id: visual) as Glyph with clean description and WCAG ink contrast", () => {
    const slot3 = STYLES_CATALOG[2];
    expect(slot3.id).toBe("visual");
    expect(slot3.name).toBe("Glyph");
    expect(slot3.heroGradient).toContain("#09352c");
    expect(slot3.description.toLowerCase()).not.toContain("icon");
    expect(slot3.description.toLowerCase()).not.toContain("watermark");
    expect(slot3.demoLines).toHaveLength(3);

    // Light luminous accents must flip ink to dark obsidian; dark album accents stay pure white
    expect(pickContrastInk("#99f6e4")).toBe("#071310");
    expect(pickContrastInk("#ffffff")).toBe("#071310");
    expect(pickContrastInk("#fde68a")).toBe("#071310");
    expect(pickContrastInk("#1e1b4b")).toBe("#ffffff");
    expect(pickContrastInk("#831843")).toBe("#ffffff");
  });

  it("computes ease-out character wave delays with tier lead staggering", () => {
    const r0c0 = computeGlyphWaveDelayMs(0, 12, 0);
    const r0c1 = computeGlyphWaveDelayMs(1, 12, 0);
    const r0c10 = computeGlyphWaveDelayMs(10, 12, 0);
    const r0c11 = computeGlyphWaveDelayMs(11, 12, 0);
    const r1c0 = computeGlyphWaveDelayMs(0, 12, 1);

    expect(r0c0).toBe(0);
    expect(r0c1).toBeGreaterThan(r0c0);
    expect(r0c1 - r0c0).toBeGreaterThanOrEqual(r0c11 - r0c10);
    expect(r1c0).toBeGreaterThan(r0c0);
  });

  it("assigns distinct hero / counter / micro roles and alternates serif vs sans cleanly", () => {
    const doc = buildDemoDocument("visual");
    const words = computeActiveFrame(doc, 0).words; // "Gold on the water, fire in the sky"
    const chunk0 = words.slice(0, 4);
    const em0 = selectGlyphEmphasisSet(chunk0);

    expect(isGlyphEmphasisWord(chunk0[0], 4)).toBe(true);
    expect(isGlyphEmphasisWord(chunk0[1], 4)).toBe(false);
    expect(resolveGlyphWordRole(chunk0[0], em0, 4)).toBe("hero");
    expect(resolveGlyphWordRole(chunk0[1], em0, 4)).toBe("micro");
    expect(resolveGlyphWordRole(chunk0[2], em0, 4)).toBe("micro");
    expect(resolveGlyphWordRole(chunk0[3], em0, 4)).toBe("hero");

    const rows4 = splitBalancedGlyphRows(chunk0);
    expect(rows4).toHaveLength(2);
    expect(rows4[0].map((w) => w.text)).toEqual(["Gold", "on"]);
    expect(rows4[1].map((w) => w.text)).toEqual(["the", "water,"]);

    const line1 = buildDemoDocument("visual").lines[1];
    const w1 = computeActiveFrame({ ...doc, lines: [line1] }, line1.startMs ?? 3400).words;
    const em1 = selectGlyphEmphasisSet(w1.slice(0, 3)); // Echoes drift through
    expect(resolveGlyphWordRole(w1[0], em1, 3)).toBe("hero");
    expect(resolveGlyphWordRole(w1[1], em1, 3)).toBe("counter");
    expect(resolveGlyphWordRole(w1[2], em1, 3)).toBe("micro");
  });

  it("computes asymmetric diagonal row offsets and smooth GPU progress dynamics", () => {
    const doc = buildDemoDocument("visual");
    const words = computeActiveFrame(doc, 0).words;

    const choreo = computeGlyphChoreography(
      words,
      3,
      "Prev hint",
      "Next hint",
      "hero",
      false
    );
    expect(choreo.rows[0].offsetPercent).toBeLessThan(0);
    expect(choreo.rows[1].offsetPercent).toBeGreaterThan(0);
    expect(computeGlyphRowOffsetPercent(0, 2, 1, "hero")).toBeGreaterThan(0);
    expect(computeGlyphRowOffsetPercent(0, 1, 0, "overlay")).toBe(0);

    const sampleWord = choreo.rows[0].words[0];
    const before = computeGlyphWordDynamics(
      { ...sampleWord, active: false, passed: false, progress: 0 },
      sampleWord.startMs - 50,
      false
    );
    const mid = computeGlyphWordDynamics(
      { ...sampleWord, active: true, passed: false, progress: 0.5 },
      (sampleWord.startMs + sampleWord.endMs) / 2,
      false
    );
    const after = computeGlyphWordDynamics(
      { ...sampleWord, active: false, passed: true, progress: 1 },
      sampleWord.endMs + 50,
      false
    );

    expect(before.underlineScale).toBe(0);
    expect(mid.lift).toBeGreaterThan(0.8);
    expect(mid.underlineScale).toBeGreaterThan(0.45);
    expect(after.lift).toBe(0);

    const rmActive = computeGlyphWordDynamics({ ...sampleWord, active: true }, 0, true);
    expect(rmActive.underlineScale).toBe(1);
  });

  it("freezes GPU ambient transform under reducedMotion or card mode", () => {
    expect(computeGlyphAmbientTransform(1000, 1.04, true, "hero")).toBe(
      computeGlyphAmbientTransform(9000, 1.04, true, "hero")
    );
    expect(computeGlyphAmbientTransform(1000, 1.04, false, "card")).toBe(
      computeGlyphAmbientTransform(9000, 1.04, false, "card")
    );
    expect(computeGlyphAmbientTransform(1000, 1, false, "hero")).not.toBe(
      computeGlyphAmbientTransform(2800, 1, false, "hero")
    );
  });
});
