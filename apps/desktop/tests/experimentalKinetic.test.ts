import { describe, expect, it } from "vitest";
import { STYLES_CATALOG } from "../src/data/stylesCatalog";
import { TimedWord } from "../src/utils/wordSync";
import {
  buildWhoopyWorldPlan,
  computeCharStaggerFrames,
  computeSoftTypedChars,
  easeOutExpo,
  evaluateSplitDoor,
  evaluateWhoopyCamera,
  evaluateWhoopyWordVisual,
} from "../src/utils/experimentalKinetic";

function makeTimedLine(text: string, activeIdx: number, stepMs = 420): TimedWord[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  return tokens.map((word, index) => ({
    index,
    text: word,
    startMs: index * stepMs,
    endMs: (index + 1) * stepMs,
    elapsedMs: index === activeIdx ? stepMs * 0.4 : stepMs,
    active: index === activeIdx,
    passed: index < activeIdx,
    progress: index < activeIdx ? 1 : index === activeIdx ? 0.4 : 0,
  }));
}

describe("Whoopy complete 6-mode aligned 3D typography engine", () => {
  it("keeps slot 2 (id: fisheye) named Whoopy with plum-coral gradient and 6 complete demo archetypes", () => {
    const slot2 = STYLES_CATALOG[1];
    expect(slot2.id).toBe("fisheye");
    expect(slot2.name).toBe("PopLens");
    expect(slot2.heroGradient).toContain("#2b0f37");
    expect(slot2.cardGradient).toContain("#4b154e");
    expect(slot2.heroGradient).not.toContain("#000000");
    expect(slot2.demoLines).toHaveLength(6);
  });

  it("cycles cleanly through all 6 complete video choreography archetypes", () => {
    const words = makeTimedLine("Somebody told me I was out of my mind", 5, 400);
    const p0 = buildWhoopyWorldPlan(words, 0, 5, 3600);
    const p1 = buildWhoopyWorldPlan(words, 1, 5, 3600);
    const p2 = buildWhoopyWorldPlan(words, 2, 5, 3600);
    const p3 = buildWhoopyWorldPlan(words, 3, 5, 3600);
    const p4 = buildWhoopyWorldPlan(words, 4, 5, 3600);
    const p5 = buildWhoopyWorldPlan(words, 5, 5, 3600);

    expect(p0.pattern).toBe("orbital_brick");
    expect(p1.pattern).toBe("cube_l_corner");
    expect(p2.pattern).toBe("escalator_runway");
    expect(p3.pattern).toBe("split_corridor");
    expect(p4.pattern).toBe("orthographic_cube");
    expect(p5.pattern).toBe("angled_slam_wall");
  });

  it("orbits continuously 0 -> -90 -> -180 with C2 smooth start and zero inverted-box overlap", () => {
    const words = makeTimedLine("Somebody told me I was out of my mind", 8, 400);
    const plan = buildWhoopyWorldPlan(words, 0, 8, 3600);
    expect(plan.cameraStops[0].camRot).toBe(0);
    expect(plan.cameraStops[1].camRot).toBe(-90);
    expect(plan.cameraStops[2].camRot).toBe(-180);

    // At the very first frame after stop 1 begins (atMs + 16ms), C2 S-curve has gentle onset (< 1.5deg jump)
    const stop1At = plan.cameraStops[1].atMs;
    const atStart = evaluateWhoopyCamera(plan, stop1At, false);
    const frame1 = evaluateWhoopyCamera(plan, stop1At + 16, false);
    expect(Math.abs(frame1.camRot - atStart.camRot)).toBeLessThan(1.5);

    // Mid-whip accelerates smoothly with pure-GPU stretch active
    const midWhip = evaluateWhoopyCamera(plan, stop1At + 140, false);
    expect(midWhip.camRot).toBeLessThan(-20);
    expect(midWhip.camRot).toBeGreaterThan(-85);
    expect(midWhip.whipStretch).toBeGreaterThan(0);

    // Settled at Stop 2: inverted Stop 0 (-180deg) bounding box does not overlap Stop 1 (-90deg) vertical box
    const stop0Nodes = plan.words.filter((n) => n.stopIndex === 0);
    const stop1Nodes = plan.words.filter((n) => n.stopIndex === 1);
    const stop0RightScreen = Math.max(
      ...stop0Nodes.map((n) => -n.wx + n.estWidthPx / 2)
    );
    const stop0LeftScreen = Math.min(
      ...stop0Nodes.map((n) => -n.wx - n.estWidthPx / 2)
    );
    const stop1RightScreen = Math.max(
      ...stop1Nodes.map((n) => -n.wx + n.estHeightPx / 2)
    );
    // Stop 1 sits cleanly left of Stop 0 without intersecting!
    expect(stop0LeftScreen).toBeGreaterThan(stop1RightScreen);
    expect(stop0RightScreen).toBeGreaterThan(stop0LeftScreen);
  });

  it("opens split gate vertically for split_corridor and builds justified multi-row walls cleanly", () => {
    const words = makeTimedLine("Devil inside tearing through the dark night", 1, 420);
    const plan = buildWhoopyWorldPlan(words, 3, 1, 2940);
    expect(plan.pattern).toBe("split_corridor");
    expect(plan.splitWordIndex).toBe(0);
    expect(plan.throughWordIndex).toBe(1);

    const beforeThrough = evaluateSplitDoor(plan, 200, false);
    expect(beforeThrough.openProgress).toBe(0);

    const midThrough = evaluateSplitDoor(plan, 540, false);
    expect(midThrough.openProgress).toBeGreaterThan(0.2);
    expect(midThrough.halfShiftPct).toBeGreaterThan(15);

    const ramp = computeSoftTypedChars("SOMEBODY", 0.5, 2.6);
    expect(ramp).toHaveLength(8);
    expect(ramp[0].opacity).toBe(1);
    expect(ramp[7].opacity).toBeLessThan(0.25);

    const longWords = makeTimedLine(
      "Baitha ni studio main jab main kudiyon me battien meri gallion main",
      10,
      340
    );
    const wallPlan = buildWhoopyWorldPlan(longWords, 5, 10, 4080);
    expect(wallPlan.pattern).toBe("angled_slam_wall");
    expect(wallPlan.words).toHaveLength(12);
    expect(Math.max(...wallPlan.words.map((w) => w.wallRow ?? 0))).toBeGreaterThanOrEqual(2);
    const firstVis = evaluateWhoopyWordVisual(
      wallPlan.words[0],
      0,
      wallPlan,
      0,
      { openProgress: 0, halfShiftPct: 0, halvesOpacity: 1 },
      false
    );
    expect(firstVis.visible).toBe(true);
  });

  it("computes bounded camera stop spanW/spanH boxes across all 6 patterns", () => {
    const words = makeTimedLine("Somebody told me I was out of my mind", 5, 400);
    for (let li = 0; li < 6; li++) {
      const plan = buildWhoopyWorldPlan(words, li, 5, 3600);
      expect(plan.cameraStops.length).toBeGreaterThanOrEqual(1);
      for (const stop of plan.cameraStops) {
        expect(stop.spanW).toBeGreaterThanOrEqual(140);
        expect(stop.spanW).toBeLessThan(3000);
        expect(stop.spanH).toBeGreaterThanOrEqual(96);
        expect(stop.spanH).toBeLessThan(2200);
      }
    }
  });

  it("evaluates easeOutExpo, 26ms per-character stagger frames, and masked baseline reveals", () => {
    expect(easeOutExpo(0)).toBe(0);
    expect(easeOutExpo(1)).toBe(1);
    expect(easeOutExpo(0.35)).toBeGreaterThan(0.9);

    const midChars = computeCharStaggerFrames("WHOOPY", 140, 420, false);
    expect(midChars).toHaveLength(6);
    expect(midChars[0].opacity).toBeGreaterThan(midChars[5].opacity);
    expect(midChars[0].riseFraction).toBeLessThan(midChars[5].riseFraction);

    const settledChars = computeCharStaggerFrames("WHOOPY", 650, 420, false);
    expect(settledChars.every((c) => c.opacity === 1 && c.riseFraction === 0)).toBe(true);

    const words = makeTimedLine("Running out of time tonight", 2, 420);
    const plan = buildWhoopyWorldPlan(words, 0, 2, 2100);
    const bounceWord =
      plan.words.find((w) => w.motion === "bounce" || w.motion === "escalator") ??
      plan.words[1];
    const startVis = evaluateWhoopyWordVisual(
      bounceWord,
      bounceWord.startMs + 10,
      plan,
      0,
      { openProgress: 0, halfShiftPct: 0, halvesOpacity: 1 },
      false
    );
    const midVis = evaluateWhoopyWordVisual(
      bounceWord,
      bounceWord.startMs + 120,
      plan,
      0,
      { openProgress: 0, halfShiftPct: 0, halvesOpacity: 1 },
      false
    );
    const settledVis = evaluateWhoopyWordVisual(
      bounceWord,
      bounceWord.startMs + 500,
      plan,
      0,
      { openProgress: 0, halfShiftPct: 0, halvesOpacity: 1 },
      false
    );
    expect(startVis.revealClipFraction).toBeGreaterThan(midVis.revealClipFraction);
    expect(midVis.revealClipFraction).toBeGreaterThanOrEqual(settledVis.revealClipFraction);
    expect(settledVis.revealClipFraction).toBeLessThanOrEqual(0.05);
  });
});
