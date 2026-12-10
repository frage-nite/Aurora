import { describe, expect, it } from "vitest";
import { STYLES_CATALOG, buildDemoDocument } from "../src/data/stylesCatalog";
import { computeActiveFrame } from "../src/utils/wordSync";
import {
  buildAmbientDustStars,
  buildCurvedEdgeSegment,
  computeConstellationCameraTarget,
  computeConstellationEdgeMotion,
  computeConstellationPlan,
  splitQuadraticBezier,
} from "../src/utils/constellationLayout";

describe("constellationLayout (Natural Astronomical Curves)", () => {
  it("preserves slot 9 (id: constellation) metadata and avoids sawtooth zig-zag slopes", () => {
    const slot9 = STYLES_CATALOG[8];
    expect(slot9.id).toBe("constellation");
    expect(slot9.name).toBe("Constellation");
    expect(slot9.demoLines).toHaveLength(3);

    const doc = buildDemoDocument("constellation");
    const words = computeActiveFrame(doc, 200).words;
    const plan = computeConstellationPlan(words, 2, 0, "Prev sky", "Next blue", "hero");

    expect(plan.nodes.length).toBeGreaterThanOrEqual(4);
    expect(plan.edges.length).toBe(plan.nodes.length - 1);
    expect(plan.prevHintText).toBe("Prev sky");
    expect(plan.nextHintText).toBe("Next blue");

    // Monotonic left-to-right reading flow with smooth non-zigzag slope changes
    let directionFlipCount = 0;
    let prevSign = 0;
    for (let i = 1; i < plan.nodes.length; i++) {
      const prev = plan.nodes[i - 1];
      const cur = plan.nodes[i];
      expect(cur.nx).toBeGreaterThan(prev.nx);
      const dy = cur.ny - prev.ny;
      const sign = Math.abs(dy) < 0.04 ? 0 : dy > 0 ? 1 : -1;
      if (sign !== 0 && prevSign !== 0 && sign !== prevSign) {
        directionFlipCount += 1;
      }
      if (sign !== 0) prevSign = sign;
    }
    // Natural arch / dipper / crescent / galaxy curve flips vertical slope at most once (apex/valley)
    expect(directionFlipCount).toBeLessThanOrEqual(1);
  });

  it("evaluates exact curved Quadratic Bezier arcs and De Casteljau comet splits", () => {
    const seg = buildCurvedEdgeSegment(100, 120, 260, 80, 260);
    expect(seg.cx).not.toBe(100);
    expect(splitQuadraticBezier(seg, 0)).toMatchObject({ px: 100, py: 120 });
    expect(splitQuadraticBezier(seg, 1)).toMatchObject({ px: 260, py: 80 });
    const mid = splitQuadraticBezier(seg, 0.5);
    expect(mid.px).toBeGreaterThan(100);
    expect(mid.px).toBeLessThan(260);
  });

  it("shoots comet anticipation beam slightly before next star word onset", () => {
    const doc = buildDemoDocument("constellation");
    const words = computeActiveFrame(doc, 0).words;
    const plan = computeConstellationPlan(words, 0, 0, null, null, "overlay");
    const n0 = plan.nodes[0];
    const n1 = plan.nodes[1];

    const early = computeConstellationEdgeMotion(n0, n1, n0.startMs + 5, false);
    expect(early.litFraction).toBe(0);
    expect(early.cometT).toBeNull();

    const anticipation = computeConstellationEdgeMotion(n0, n1, n1.startMs - 50, false);
    expect(anticipation.litFraction).toBeGreaterThan(0.2);
    expect(anticipation.litFraction).toBeLessThan(1);
    expect(anticipation.cometT).not.toBeNull();

    const settled = computeConstellationEdgeMotion(n0, n1, n1.endMs + 20, false);
    expect(settled.litFraction).toBe(1);
    expect(settled.cometT).toBeNull();
  });

  it("pans camera gently toward active star and keeps card layout safely padded", () => {
    const doc = buildDemoDocument("constellation");
    const words = computeActiveFrame(doc, 0).words;
    const plan = computeConstellationPlan(words, 0, 0, null, null, "hero");
    const first = plan.nodes[0];
    const last = plan.nodes[plan.nodes.length - 1];

    const camFirst = computeConstellationCameraTarget(first, false, "hero");
    const camLast = computeConstellationCameraTarget(last, false, "hero");
    expect(camFirst.x).toBeGreaterThan(0);
    expect(camLast.x).toBeLessThan(0);

    const cardPlan = computeConstellationPlan(words, 2, 0, null, null, "card");
    for (const node of cardPlan.nodes) {
      expect(node.ny).toBeGreaterThanOrEqual(0.37);
      expect(node.ny).toBeLessThanOrEqual(0.66);
    }

    expect(computeConstellationCameraTarget(first, true, "hero")).toEqual({ x: 0, y: 0 });
    expect(computeConstellationCameraTarget(first, false, "card")).toEqual({ x: 0, y: 0 });

    const dust = buildAmbientDustStars(20);
    expect(dust).toHaveLength(20);
    expect(dust.every((d) => d.nx >= 0 && d.nx <= 1 && d.ny >= 0 && d.ny <= 1)).toBe(true);
  });
});
