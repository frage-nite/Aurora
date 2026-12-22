import { describe, expect, it } from "vitest";
import { STYLES_CATALOG, buildDemoDocument } from "../src/data/stylesCatalog";
import {
  computeGlyphDrumLayout,
  computeGlyphLensUniforms,
} from "../src/utils/glyphDrumLayout";
import { TimedWord } from "../src/utils/wordSync";

function toTimedLine(text: string, activeIdx: number): TimedWord[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) => ({
      index,
      text: word,
      startMs: index * 400,
      endMs: (index + 1) * 400,
      elapsedMs: index === activeIdx ? 220 : 400,
      active: index === activeIdx,
      passed: index < activeIdx,
      progress: index < activeIdx ? 1 : index === activeIdx ? 0.55 : 0,
    }));
}

describe("Glyph (optical fisheye 3-word lens drum matching Verci Fisheye)", () => {
  it("configures slot 3 (id: visual) as Glyph with Verci Fisheye gradient and demo lines", () => {
    const slot3 = STYLES_CATALOG[2];
    expect(slot3.id).toBe("visual");
    expect(slot3.name).toBe("Optica");
    expect(slot3.heroGradient).toContain("#340b38");
    expect(slot3.cardGradient).toContain("#4b1248");
    expect(slot3.description.toLowerCase()).toContain("lens");
    expect(slot3.demoLines).toHaveLength(3);
  });

  it("computes the 3-word optical fisheye stack, horizon clip, and barrel lens uniforms", () => {
    const doc = buildDemoDocument("visual");
    const words = toTimedLine(doc.lines[1].text, 2);
    const layout = computeGlyphDrumLayout(words, 2, 2, 260, 1, 640, 340, "hero", false);

    expect(layout.activeIdx).toBe(2);
    expect(layout.clipBottomPx).toBeGreaterThan(0);
    expect(layout.clipTopPx).toBeLessThan(0);

    const focal = layout.rows.find((r) => r.role === "focal")!;
    const nearTop = layout.rows.find((r) => r.role === "near-top")!;
    const nearBottom = layout.rows.find((r) => r.role === "near-bottom")!;

    expect(focal.text).toBe("me");
    expect(focal.scaleX).toBeCloseTo(1, 2);
    expect(focal.scaleY).toBeCloseTo(1, 2);
    expect(nearTop.scaleY).toBeLessThan(focal.scaleY);
    expect(nearTop.rotateXDeg).toBeGreaterThan(0);
    expect(nearBottom.rotateXDeg).toBeLessThan(0);
    expect(nearBottom.cutoutStrength).toBeGreaterThan(0.8);

    const u = computeGlyphLensUniforms(1200, 1, false, "hero");
    expect(u.barrelX).toBeGreaterThan(0);
    expect(u.barrelY).toBeGreaterThan(0);
  });
});
