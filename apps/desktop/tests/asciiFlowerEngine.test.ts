import { describe, expect, it } from "vitest";
import {
  buildAsciiFlowerGridFromRgba,
  createInitialAsciiAmbient,
  pickDirectionalEdgeChar,
  stepAndDrawAsciiAmbient,
} from "../src/utils/asciiFlowerEngine";

describe("asciiFlowerEngine (Bloom animated ASCII corner flowers)", () => {
  it("picks directional ASCII contour glyphs perpendicular to image gradients", () => {
    expect(pickDirectionalEdgeChar(0, 1)).toBe("-");
    expect(pickDirectionalEdgeChar(1, 0)).toBe("|");
    expect(pickDirectionalEdgeChar(1, -1)).toBe("\\");
    expect(pickDirectionalEdgeChar(1, 1)).toBe("/");
  });

  it("samples transparent backgrounds away while preserving violet petals and sage leaves", () => {
    const w = 32;
    const h = 16;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        if (x < 10 && y > 4) {
          // Lavender flower petal
          rgba[i] = 175;
          rgba[i + 1] = 140;
          rgba[i + 2] = 210;
          rgba[i + 3] = 255;
        } else if (x >= 10 && x < 18 && y > 8) {
          // Sage green leaf
          rgba[i] = 120;
          rgba[i + 1] = 152;
          rgba[i + 2] = 124;
          rgba[i + 3] = 255;
        }
      }
    }

    const grid = buildAsciiFlowerGridFromRgba(rgba, w, h, 32, 16);
    expect(grid.cells.length).toBeGreaterThan(20);
    expect(grid.cells.some((c) => c.col >= 22)).toBe(false);
    expect(grid.cells.some((c) => c.isLeaf)).toBe(true);
    expect(grid.cells.some((c) => !c.isLeaf && c.b > c.r)).toBe(true);
    expect(grid.cells.some((c) => c.isEdge)).toBe(true);
  });

  it("advances drifting ASCII petal particles smoothly across the stage", () => {
    const bl = { left: 0, top: 820, width: 420, height: 260 };
    const tr = { left: 1500, top: 0, width: 420, height: 260 };
    const state = createInitialAsciiAmbient(bl, tr, 1920, 1080, 14);
    expect(state.petals.length).toBe(14);
    expect(state.sparkles.length).toBe(16);

    const x0 = state.petals[0].x;
    const y0 = state.petals[0].y;
    stepAndDrawAsciiAmbient(null, state, 1920, 1080, bl, tr, 0.08, 0.5, 0.3);
    expect(Math.hypot(state.petals[0].x - x0, state.petals[0].y - y0)).toBeGreaterThan(0.5);
  });
});
