import { describe, expect, it } from "vitest";
import { STYLES_CATALOG, buildDemoDocument } from "../src/data/stylesCatalog";
import {
  computeFisheyeDrumLayout,
  computeFisheyeLensTransform,
} from "../src/utils/fisheyeDrumLayout";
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

describe("Glyph (Whoopy 3-word barrel drum typography without icons)", () => {
  it("configures slot 3 (id: visual) as Glyph with Whoopy lens aesthetic and 3 demo lines", () => {
    const slot3 = STYLES_CATALOG[2];
    expect(slot3.id).toBe("visual");
    expect(slot3.name).toBe("Glyph");
    expect(slot3.heroGradient).toContain("#340b38");
    expect(slot3.cardGradient).toContain("#4b1248");
    expect(slot3.description.toLowerCase()).toContain("lens");
    expect(slot3.demoLines).toHaveLength(3);
  });

  it("computes the Whoopy 3-word spherical drum layout and wide-angle lens perspective", () => {
    const doc = buildDemoDocument("visual");
    const words = toTimedLine(doc.lines[1].text, 2);
    const layout = computeFisheyeDrumLayout(words, 2, 220, 1, "hero", false);

    expect(layout.activeIdx).toBe(2);
    const focal = layout.rows.find((r) => r.role === "focal")!;
    const nearTop = layout.rows.find((r) => r.role === "near-top")!;
    const nearBottom = layout.rows.find((r) => r.role === "near-bottom")!;

    expect(focal.text).toBe("me");
    expect(focal.scale).toBe(1);
    expect(nearTop.scale).toBeLessThan(focal.scale);
    expect(nearBottom.isCutout).toBe(true);

    const t = computeFisheyeLensTransform(1200, 1, false, "hero");
    expect(t).toContain("perspective(270px)");
  });
});
