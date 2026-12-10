import { describe, expect, it } from "vitest";
import { STYLES_CATALOG, buildDemoDocument } from "../src/data/stylesCatalog";
import {
  buildAmbientDustStars,
  buildConstellationWorldStream,
  computeConstellationCameraTarget,
  computeConstellationEdgeShot,
  computeConstellationNodeVisual,
  evalConstellationBounce,
  selectConstellationVisibleSlice,
} from "../src/utils/constellationLayout";

describe("constellationLayout (Verci rolling star-by-star polygon)", () => {
  it("preserves slot 9 (id: constellation) metadata and builds continuous multi-line non-crossing sky chapters", () => {
    const slot9 = STYLES_CATALOG[8];
    expect(slot9.id).toBe("constellation");
    expect(slot9.name).toBe("Constellation");
    expect(slot9.demoLines).toHaveLength(3);

    const doc = buildDemoDocument("constellation");
    const stream = buildConstellationWorldStream(doc, "hero");

    // Continuous multi-line constellation across consecutive demo lines
    expect(stream.chapters.length).toBeGreaterThanOrEqual(1);
    const ch0 = stream.chapters[0];
    expect(ch0.nodes.length).toBeGreaterThanOrEqual(6);
    expect(ch0.edges.length).toBe(ch0.nodes.length - 1);

    // Every pair of nearby vertices maintains wide collision-free clearance
    for (let i = 0; i < ch0.nodes.length; i++) {
      for (let j = i + 1; j < Math.min(ch0.nodes.length, i + 10); j++) {
        const d = Math.hypot(
          ch0.nodes[i].wx - ch0.nodes[j].wx,
          ch0.nodes[i].wy - ch0.nodes[j].wy
        );
        expect(d).toBeGreaterThanOrEqual(85);
      }
    }
  });

  it("produces crisp Verci bounce overshoot (~1.30) and fast beam + seed pinpoint arrival", () => {
    expect(evalConstellationBounce(0, false)).toBeCloseTo(0.36, 2);
    const peak = evalConstellationBounce(135, false);
    expect(peak).toBeGreaterThan(1.25);
    expect(evalConstellationBounce(390, false)).toBe(1);
    expect(evalConstellationBounce(15, true)).toBe(1);

    const doc = buildDemoDocument("constellation");
    const stream = buildConstellationWorldStream(doc, "overlay");
    const ch0 = stream.chapters[0];
    const n1 = ch0.nodes[1];

    // Hidden well before n1.startMs
    const earlyEdge = computeConstellationEdgeShot(
      n1,
      n1.startMs - 200,
      ch0.nodes[0].seqIndex,
      "overlay",
      false
    );
    expect(earlyEdge.visible).toBe(false);

    // Seed dot & incoming shooting line just prior to strike
    const preNode = computeConstellationNodeVisual(
      n1,
      n1.startMs - 40,
      ch0.nodes[0].seqIndex,
      "overlay",
      false
    );
    expect(preNode.visible).toBe(true);
    expect(preNode.isSeedOnly).toBe(true);

    const midShot = computeConstellationEdgeShot(
      n1,
      n1.startMs - 40,
      ch0.nodes[0].seqIndex,
      "overlay",
      false
    );
    expect(midShot.visible).toBe(true);
    expect(midShot.drawFrac).toBeGreaterThan(0.3);
    expect(midShot.drawFrac).toBeLessThan(1);
  });

  it("rings active star, pops word bounce, and shrinks previous words smoothly upon handover", () => {
    const doc = buildDemoDocument("constellation");
    const stream = buildConstellationWorldStream(doc, "overlay");
    const ch0 = stream.chapters[0];
    const n0 = ch0.nodes[0];
    const n1 = ch0.nodes[1];

    // Active word pops with bounce > 1.15 and illuminated circular reticle ring
    const active = computeConstellationNodeVisual(
      n0,
      n0.startMs + 115,
      n0.seqIndex,
      "overlay",
      false
    );
    expect(active.visible).toBe(true);
    expect(active.isSeedOnly).toBe(false);
    expect(active.ringAlpha).toBeGreaterThan(0.7);
    expect(active.wordScale).toBeGreaterThan(1.15);

    // Once n1 strikes, n0 shrinks cleanly toward ~0.56 past word scale and hides ring
    const settled = computeConstellationNodeVisual(
      n0,
      n1.startMs + 320,
      n1.seqIndex,
      "overlay",
      false
    );
    expect(settled.visible).toBe(true);
    expect(settled.wordScale).toBeLessThan(0.62);
    expect(settled.wordOpacity).toBeLessThan(0.5);
    expect(settled.ringAlpha).toBe(0);
  });

  it("keeps compact 3-star card triangles and advances rolling camera cleanly across lines", () => {
    const doc = buildDemoDocument("constellation");
    const cardStream = buildConstellationWorldStream(doc, "card");
    const cardSlice = selectConstellationVisibleSlice(cardStream, 2200, "card");
    expect(cardSlice).not.toBeNull();
    expect(cardSlice!.nodes.length).toBeLessThanOrEqual(3);

    const heroStream = buildConstellationWorldStream(doc, "hero");
    const sliceEarly = selectConstellationVisibleSlice(heroStream, 400, "hero");
    const sliceLater = selectConstellationVisibleSlice(heroStream, 4600, "hero");
    const camEarly = computeConstellationCameraTarget(sliceEarly, false, "hero");
    const camLater = computeConstellationCameraTarget(sliceLater, false, "hero");
    expect(camLater.x).toBeGreaterThan(camEarly.x);

    const dust = buildAmbientDustStars(16);
    expect(dust).toHaveLength(16);
  });
});
