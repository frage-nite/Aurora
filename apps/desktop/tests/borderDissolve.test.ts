import { describe, expect, it } from "vitest";
import {
  BorderParticle,
  DISSOLVE_CLEAR_RADIUS_PX,
  buildCursorDissolveMask,
  isCursorNearActiveZone,
  isInBlackDockZone,
  sampleRimParticles,
  stepAndDrawDissolveParticles,
} from "../src/utils/borderDissolve";
import {
  SAKURA_BORDER_PRESETS,
  resolveBorderGlowColors,
} from "../src/utils/borderColors";
import {
  computeBreezeDisplacement,
  createInitialAmbientSakura,
  stepAndDrawAmbientSakura,
} from "../src/utils/sakuraLiveMotion";

describe("Screen border & diagonal flower cursor-proximity dissolve", () => {
  const flowerRects = [
    { left: 0, top: 540, right: 260, bottom: 1080 }, // BL
    { left: 1660, top: 0, right: 1920, bottom: 540 }, // TR
  ];

  it("builds a transparent radial clear eye only while strength is active", () => {
    expect(buildCursorDissolveMask(1890, 14, 0)).toBe("none");
    expect(buildCursorDissolveMask(1890, 14, 0.005)).toBe("none");

    const mask = buildCursorDissolveMask(1890, 14, 1);
    expect(mask).toContain("radial-gradient(");
    expect(mask).toContain("at 1890.0px 14.0px");
    expect(mask).toContain("rgba(0,0,0,0.000) 0%");
    expect(mask).toContain("#000 100%");
  });

  it("activates on all 4 device borders and corner blooms while staying idle at center", () => {
    const optsFull = {
      showBorderGlow: true,
      cornersOnly: false,
      cornerSize: 240,
      flowerRects,
    };

    // Center of 1920x1080 screen stays idle
    expect(isCursorNearActiveZone(960, 540, 1920, 1080, optsFull)).toBe(false);

    // All 4 borders activate
    expect(isCursorNearActiveZone(960, 8, 1920, 1080, optsFull)).toBe(true); // top
    expect(isCursorNearActiveZone(960, 1072, 1920, 1080, optsFull)).toBe(true); // bottom
    expect(isCursorNearActiveZone(8, 540, 1920, 1080, optsFull)).toBe(true); // left
    expect(isCursorNearActiveZone(1912, 540, 1920, 1080, optsFull)).toBe(true); // right

    // Corners-only ignores mid-top edge unless flower bloom is nearby
    const optsCorners = {
      showBorderGlow: true,
      cornersOnly: true,
      cornerSize: 240,
      flowerRects,
    };
    expect(isCursorNearActiveZone(960, 8, 1920, 1080, optsCorners)).toBe(false);
    expect(isCursorNearActiveZone(20, 20, 1920, 1080, optsCorners)).toBe(true); // TL arc
    expect(isCursorNearActiveZone(1895, 18, 1920, 1080, optsCorners)).toBe(true); // TR arc + flower

    // Even when border glow is disabled, hovering corner flowers triggers dissolve
    const optsFlowerOnly = {
      showBorderGlow: false,
      cornersOnly: false,
      cornerSize: 240,
      flowerRects,
    };
    expect(isCursorNearActiveZone(960, 8, 1920, 1080, optsFlowerOnly)).toBe(false);
    expect(isCursorNearActiveZone(1820, 40, 1920, 1080, optsFlowerOnly)).toBe(true);
    expect(isCursorNearActiveZone(90, 990, 1920, 1080, optsFlowerOnly)).toBe(true);
  });

  it("samples perimeter rim points around full frame and corner brackets for corners-only", () => {
    const full = sampleRimParticles(1920, 1080, {
      cornersOnly: false,
      cornerSize: 240,
      thickness: 12,
      c1: "#f472b6",
      c2: "#f59e0b",
    });
    expect(full.length).toBeGreaterThan(200);
    // Includes mid-top edge particles
    expect(full.some((p) => p.bx > 800 && p.bx < 1100 && p.by < 25)).toBe(true);

    const corners = sampleRimParticles(1920, 1080, {
      cornersOnly: true,
      cornerSize: 240,
      thickness: 12,
      c1: "#f472b6",
      c2: "#f59e0b",
    });
    expect(corners.length).toBeGreaterThan(80);
    expect(corners.some((p) => p.bx > 800 && p.bx < 1100 && p.by < 25)).toBe(false);
  });

  it("repels border/flower particles outward near cursor and settles them back home when cleared", () => {
    const particles: BorderParticle[] = [
      { bx: 1890, by: 18, x: 1890, y: 18, vx: 0, vy: 0, col: "#f472b6", sz: 2.2, rand: 0.5 },
      { bx: 1865, by: 36, x: 1865, y: 36, vx: 0, vy: 0, col: "#fde047", sz: 2.4, rand: 0.25 },
    ];

    for (let f = 0; f < 10; f++) {
      stepAndDrawDissolveParticles(null, particles, 1920, 1080, 1892, 16, true, false);
    }

    const dist0 = Math.hypot(particles[0].x - 1892, particles[0].y - 16);
    expect(dist0).toBeGreaterThan(DISSOLVE_CLEAR_RADIUS_PX * 0.5);

    // Move away and let particles settle back to bx/by
    let stillMoving = true;
    for (let f = 0; f < 90; f++) {
      stillMoving = stepAndDrawDissolveParticles(
        null,
        particles,
        1920,
        1080,
        -999,
        -999,
        false,
        false
      );
    }
    expect(stillMoving).toBe(false);
    expect(Math.hypot(particles[0].x - particles[0].bx, particles[0].y - particles[0].by)).toBeLessThan(
      0.5
    );
  });

  it("locks Bloom border lighting exclusively to Sakura colors and ignores album auto-extract", () => {
    const albumPalette = { glow: "#00e5ff", accent: "#22c55e" };

    // Non-Bloom style still respects album auto-extract & custom non-sakura colors
    const shipAuto = resolveBorderGlowColors(
      {
        lyricStyle: "ship",
        borderAutoColors: true,
        borderTwoColors: true,
        borderInvertColors: false,
        borderColor1: "#3b82f6",
        borderColor2: "#10b981",
      },
      albumPalette
    );
    expect(shipAuto.isSakuraLocked).toBe(false);
    expect(shipAuto.c1).toBe("#00e5ff");
    expect(shipAuto.c2).toBe("#22c55e");

    // Bloom rejects both album auto-colors AND arbitrary non-sakura manual colors
    const bloomLocked = resolveBorderGlowColors(
      {
        lyricStyle: "web",
        borderAutoColors: true,
        borderTwoColors: true,
        borderInvertColors: false,
        borderColor1: "#3b82f6",
        borderColor2: "#10b981",
      },
      albumPalette
    );
    expect(bloomLocked.isSakuraLocked).toBe(true);
    expect(bloomLocked.c1).toBe(SAKURA_BORDER_PRESETS[0].c1);
    expect(bloomLocked.c2).toBe(SAKURA_BORDER_PRESETS[0].c2);

    // Bloom honors curated Sakura presets & invert/single-color flags
    const bloomPreset = resolveBorderGlowColors(
      {
        lyricStyle: "web",
        borderAutoColors: true,
        borderTwoColors: true,
        borderInvertColors: true,
        borderColor1: SAKURA_BORDER_PRESETS[1].c1,
        borderColor2: SAKURA_BORDER_PRESETS[1].c2,
      },
      albumPalette
    );
    expect(bloomPreset.c1).toBe(SAKURA_BORDER_PRESETS[1].c2);
    expect(bloomPreset.c2).toBe(SAKURA_BORDER_PRESETS[1].c1);
  });

  it("animates live sakura corner breeze without detaching stem roots and advances drifting petals", () => {
    // At the corner stem root (normY = 1), vertical shift stays zero so flowers stay flush on the screen border
    const rootBl = computeBreezeDisplacement(1.5, 1, "bl", 0);
    expect(rootBl.shiftY).toBe(0);

    // Further toward outer petals, visible breeze oscillation occurs
    const tipT0 = computeBreezeDisplacement(0.2, 0.1, "bl", 0);
    const tipT1 = computeBreezeDisplacement(2.1, 0.1, "bl", 0);
    expect(Math.abs(tipT0.shiftY - tipT1.shiftY) + Math.abs(tipT0.tipDriftPx - tipT1.tipDriftPx)).toBeGreaterThan(
      1
    );

    // Ambient drifting petals advance over time cleanly
    const bl = { left: 0, top: 520, width: 250, height: 560 };
    const tr = { left: 1670, top: 0, width: 250, height: 560 };
    const state = createInitialAmbientSakura(bl, tr, 1920, 1080, 12);
    const startX = state.petals[0].x;
    const startY = state.petals[0].y;
    stepAndDrawAmbientSakura(null, state, 1920, 1080, bl, tr, 0.05, 0.5, 0.4);
    expect(Math.hypot(state.petals[0].x - startX, state.petals[0].y - startY)).toBeGreaterThan(0.5);
  });

  it("matches the pitch-black dock bottom-center hitbox accurately", () => {
    expect(isInBlackDockZone(960, 1044, 1920, 1080)).toBe(true);
    expect(isInBlackDockZone(960, 540, 1920, 1080)).toBe(false);
    expect(isInBlackDockZone(120, 1044, 1920, 1080)).toBe(false);
  });
});
