import { describe, expect, it } from "vitest";
import { STYLES_CATALOG } from "../src/data/stylesCatalog";
import { TimedWord } from "../src/utils/wordSync";
import {
  buildFloralCollagePlan,
  buildWordGarden,
  hashWordSeed,
} from "../src/utils/typeGardenEngine";

function makeWords(sentence: string): TimedWord[] {
  const parts = sentence.split(/\s+/);
  return parts.map((text, index) => ({
    index,
    text,
    startMs: index * 450,
    endMs: (index + 1) * 450,
    elapsedMs: 180,
    active: index === parts.length - 1,
    passed: index < parts.length - 1,
    progress: index < parts.length - 1 ? 1 : 0.4,
  }));
}

describe("Type Garden floral engine & kinetic collage planner", () => {
  it("builds deterministic woven layer 0/1 stems and roses for a hero word", () => {
    const seed = hashWordSeed("bloom", 7);
    const planA = buildWordGarden("bloom", [0.6, 0.3, 0.55, 0.55, 0.8], seed, 1);
    const planB = buildWordGarden("bloom", [0.6, 0.3, 0.55, 0.55, 0.8], seed, 1);

    expect(planA.letters).toHaveLength(5);
    expect(planA.bounds.minY).toBeLessThan(-0.7);

    const allEls = planA.letters.flatMap((l) => l.els);
    const stems = allEls.filter((e) => e.t === "stem");
    const roses = allEls.filter((e) => e.t === "rose");
    expect(stems.length).toBeGreaterThanOrEqual(4);
    expect(roses.length).toBeGreaterThanOrEqual(1);

    // Every stem should contain valid [0, 1] normalized weave segments
    for (const s of stems) {
      if (s.t === "stem") {
        expect(s.segs.length).toBeGreaterThanOrEqual(1);
        expect(s.segs[0].u0).toBe(0);
      }
    }

    // Last letter holds end-cut burst elements triggered after space/word end
    expect(planA.letters[4].endEls.length).toBeGreaterThanOrEqual(1);
    expect(planA.letters[0].els.length).toBe(planB.letters[0].els.length);
  });

  it("promotes starting and important words to floral hero roles while tucking connectors", () => {
    const words = makeWords("Animate text like this can look");
    const plan = buildFloralCollagePlan(words, 6);
    expect(plan).not.toBeNull();
    expect(plan?.topHero.text).toBe("Animate");
    expect(plan?.midAccent?.text).toBe("look");
    expect(plan?.cameraTier).toBeGreaterThanOrEqual(1);
  });

  it("assigns vertical 90-degree connector + stacked micro words on multi-tier phrases", () => {
    const words = makeWords("Roots wake beneath but this video would");
    const plan = buildFloralCollagePlan(words, 7);
    expect(plan?.topHero.text).toBe("Roots");
    expect(plan?.midAccent?.text).toBe("beneath");
    expect(plan?.bottomHero?.text).toBe("but");
    expect(plan?.bottomVertical?.text).toBe("this");
    expect(plan?.bottomMicro.map((w) => w.text)).toEqual(["video", "would"]);
    expect(plan?.cameraTier).toBe(2);
  });

  it("keeps word slots monotonically stable across progressive reveal without mid-line teleporting", () => {
    const words = makeWords("Roots wake beneath silver wind");
    const step2 = buildFloralCollagePlan(words, 2);
    const step3 = buildFloralCollagePlan(words, 3);
    const step4 = buildFloralCollagePlan(words, 4);
    const step5 = buildFloralCollagePlan(words, 5);

    expect(step2?.topMicro.map((w) => w.text)).toEqual(["wake"]);
    expect(step3?.topRightHero).toBeNull();
    expect(step3?.midAccent?.text).toBe("beneath");
    expect(step4?.midAccent?.text).toBe("beneath");
    expect(step5?.midAccent?.text).toBe("beneath");
    expect(step5?.bottomHero?.text).toBe("silver");
    expect(step5?.bottomMicro.map((w) => w.text)).toEqual(["wind"]);
  });

  it("exposes Floral as the display name in the catalog while preserving internal id", () => {
    const entry = STYLES_CATALOG.find((s) => s.id === "branches");
    expect(entry?.name).toBe("Floral");
  });

  it("replaces Web preset with Bloom 2-corner border floral + codestyle visual lyrics", () => {
    const entry = STYLES_CATALOG.find((s) => s.id === "web");
    expect(entry?.name).toBe("Bloom");
    expect(entry?.description.toLowerCase()).toContain("bottom-left");
    expect(entry?.description.toLowerCase()).toContain("top-right");
    expect(entry?.description.toLowerCase()).toContain("codestyle visual");
    expect(entry?.demoLines.length).toBeGreaterThanOrEqual(3);
  });
});
