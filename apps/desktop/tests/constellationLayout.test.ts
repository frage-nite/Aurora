import { describe, expect, it } from "vitest";
import { STYLES_CATALOG, buildDemoDocument } from "../src/data/stylesCatalog";
import { computeActiveFrame } from "../src/utils/wordSync";
import {
  buildAmbientDustStars,
  computeConstellationCameraTarget,
  computeConstellationEdgeShot,
  computeConstellationNodeVisual,
  computeConstellationPlan,
  evalConstellationBounce,
} from "../src/utils/constellationLayout";

describe("constellationLayout (Reference 12-52-43.mp4 star-by-star polygon)", () => {
  it("preserves slot 9 (id: constellation) metadata and builds well-spaced polygon vertices", () => {
    const slot9 = STYLES_CATALOG[8];
    expect(slot9.id).toBe("constellation");
    expect(slot9.name).toBe("Constellation");
    expect(slot9.demoLines).toHaveLength(3);

    const doc = buildDemoDocument("constellation");
    const words = computeActiveFrame(doc, 200).words;
    const plan = computeConstellationPlan(words, 2, 0, "hero");

    expect(plan.nodes.length).toBeGreaterThanOrEqual(4);
    expect(plan.edges.length).toBe(plan.nodes.length - 1);

    // Every pair of distinct star nodes keeps clean spatial separation without collisions
    for (let i = 0; i < plan.nodes.length; i++) {
      expect(plan.nodes[i].nx).toBeGreaterThanOrEqual(0.16);
      expect(plan.nodes[i].nx).toBeLessThanOrEqual(0.84);
      expect(plan.nodes[i].ny).toBeGreaterThanOrEqual(0.22);
      expect(plan.nodes[i].ny).toBeLessThanOrEqual(0.78);
      for (let j = i + 1; j < plan.nodes.length; j++) {
        const d = Math.hypot(plan.nodes[i].nx - plan.nodes[j].nx, plan.nodes[i].ny - plan.nodes[j].ny);
        expect(d).toBeGreaterThanOrEqual(0.11);
      }
    }
  });

  it("produces crisp underdamped bounce overshoot on word strike and fast beam shoot lead-in", () => {
    expect(evalConstellationBounce(0, false)).toBeCloseTo(0.42, 2);
    const peak = evalConstellationBounce(85, false);
    expect(peak).toBeGreaterThan(1.06);
    expect(evalConstellationBounce(310, false)).toBe(1);
    expect(evalConstellationBounce(10, true)).toBe(1);

    const doc = buildDemoDocument("constellation");
    const words = computeActiveFrame(doc, 0).words;
    const plan = computeConstellationPlan(words, 0, 0, "overlay");
    const n1 = plan.nodes[1];

    // Hidden well before n1.startMs
    const early = computeConstellationEdgeShot(n1, n1.startMs - 200, "overlay", false);
    expect(early.visible).toBe(false);

    // Shooting fast straight line just prior to strike
    const midShot = computeConstellationEdgeShot(n1, n1.startMs - 40, "overlay", false);
    expect(midShot.visible).toBe(true);
    expect(midShot.drawFrac).toBeGreaterThan(0.3);
    expect(midShot.drawFrac).toBeLessThan(1);
  });

  it("hides future stars until activation, rings active star, and shrinks past stars softly", () => {
    const doc = buildDemoDocument("constellation");
    const words = computeActiveFrame(doc, 0).words;
    const plan = computeConstellationPlan(words, 0, 0, "overlay");
    const n0 = plan.nodes[0];
    const n2 = plan.nodes[2];

    // Future star hidden until beam arrival
    const future = computeConstellationNodeVisual(n2, n0.startMs, false, "overlay", false);
    expect(future.visible).toBe(false);

    // Active star illuminates circular ring + full opaque bold bounce
    const active = computeConstellationNodeVisual(n0, n0.startMs + 85, true, "overlay", false);
    expect(active.visible).toBe(true);
    expect(active.ringAlpha).toBeGreaterThan(0.7);
    expect(active.wordScale).toBeGreaterThan(1.04);

    // Past star shrinks softly to receded constellation size (~0.56) and hides ring
    const past = computeConstellationNodeVisual(n0, n0.endMs + 400, false, "overlay", false);
    expect(past.visible).toBe(true);
    expect(past.wordScale).toBeLessThan(0.62);
    expect(past.wordOpacity).toBeLessThan(0.55);
    expect(past.ringAlpha).toBe(0);
  });

  it("tracks telescope camera smoothly and freezes deterministically in reducedMotion or card mode", () => {
    const doc = buildDemoDocument("constellation");
    const words = computeActiveFrame(doc, 0).words;
    const plan = computeConstellationPlan(words, 0, 0, "hero");
    const first = plan.nodes[0];

    expect(computeConstellationCameraTarget(first, true, "hero")).toEqual({ x: 0, y: 0 });
    expect(computeConstellationCameraTarget(first, false, "card")).toEqual({ x: 0, y: 0 });

    const cardPlan = computeConstellationPlan(words, 1, 0, "card");
    expect(cardPlan.nodes.length).toBeLessThanOrEqual(4);
    for (const node of cardPlan.nodes) {
      expect(node.ny).toBeGreaterThanOrEqual(0.30);
      expect(node.ny).toBeLessThanOrEqual(0.72);
    }

    const dust = buildAmbientDustStars(18);
    expect(dust).toHaveLength(18);
  });
});
