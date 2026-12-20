export interface BreezeDisplacement {
  widthScale: number;
  shiftY: number;
  tipDriftPx: number;
}

export interface AmbientSakuraPetal {
  corner: "bl" | "tr";
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  rotSpeed: number;
  tumble: number;
  tumbleSpeed: number;
  age: number;
  life: number;
  color: string;
  alphaMax: number;
}

export interface BlossomSparkle {
  corner: "bl" | "tr";
  nx: number;
  ny: number;
  radius: number;
  phase: number;
  speed: number;
  color: string;
}

export interface AmbientSakuraState {
  petals: AmbientSakuraPetal[];
  sparkles: BlossomSparkle[];
}

export interface CornerBoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const PETAL_COLORS = [
  "#e9d5ff",
  "#c4b5fd",
  "#a78bfa",
  "#818cf8",
  "#f6e2b3",
] as const;

/**
 * Computes organic 2D breeze displacement at normalized row `normY` (`0` = far branch tip,
 * `1` = corner stem root) so outer petals wave fluidly while keeping wall roots locked (`0px` gap).
 */
export function computeBreezeDisplacement(
  timeSec: number,
  normY: number,
  corner: "bl" | "tr",
  beatPulse = 0
): BreezeDisplacement {
  const cornerPhase = corner === "tr" ? 2.15 : 0;
  const ny = Math.max(0, Math.min(1, normY));
  const tipWeight = Math.pow(1 - ny * 0.72, 1.15);
  const rootLock = Math.max(0, 1 - ny);

  const gust = 0.74 + 0.26 * Math.sin(timeSec * 0.44 + cornerPhase);
  const waveA = Math.sin(timeSec * 1.48 + ny * 3.7 + cornerPhase);
  const waveB = Math.sin(timeSec * 2.65 - ny * 5.1 + cornerPhase * 1.6);
  const sway = (waveA * 0.68 + waveB * 0.32) * gust;

  const beatBoost = Math.min(1, Math.max(0, beatPulse)) * 0.026;
  const widthScale = 1 + sway * 0.036 * (0.35 + 0.65 * tipWeight) + beatBoost;
  const rawShiftY = sway * 5.8 * rootLock - Math.min(1, Math.max(0, beatPulse)) * 2.5 * rootLock;
  const shiftY = Math.abs(rawShiftY) < 1e-6 ? 0 : rawShiftY;
  const tipDriftPx = sway * 8.5 * tipWeight;

  return { widthScale, shiftY, tipDriftPx };
}

/**
 * Renders a corner violet silk floral cluster onto `ctx` with corner-anchored breathing,
 * gentle tilt sway, and thin overlapping horizontal wind-ripple strips flush to the bezel.
 */
export function drawWavingCornerFlower(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  canvasW: number,
  canvasH: number,
  bleedX: number,
  bleedY: number,
  corner: "bl" | "tr",
  timeSec: number,
  beatPulse = 0
): void {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) return;

  const baseW = Math.max(10, canvasW - bleedX);
  const baseH = Math.max(10, canvasH - bleedY);
  const cornerPhase = corner === "tr" ? 2.15 : 0;
  const safeBeat = Math.min(1, Math.max(0, beatPulse));

  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.save();
  if (corner === "tr") {
    ctx.translate(canvasW, canvasH);
    ctx.rotate(Math.PI);
  }

  // Organic living corner-anchored breathing & subtle diagonal sway tucked flush into bezel corner
  const breathScale =
    1.032 + Math.sin(timeSec * 0.92 + cornerPhase) * 0.022 + safeBeat * 0.026;
  const tiltRad =
    (Math.sin(timeSec * 0.68 + cornerPhase) * 1.15 +
      Math.sin(timeSec * 1.42 + cornerPhase * 1.4) * 0.38) *
    (Math.PI / 180);
  ctx.translate(-6, canvasH + 6);
  ctx.rotate(tiltRad);
  ctx.scale(breathScale, breathScale);
  ctx.translate(6, -(canvasH + 6));

  const stripCount = Math.min(160, Math.max(56, Math.round(baseH / 3.5)));
  const srcStep = natH / stripCount;
  const dstStep = baseH / stripCount;

  for (let i = 0; i < stripCount; i += 1) {
    const ny = (i + 0.5) / stripCount;
    const { widthScale, shiftY } = computeBreezeDisplacement(timeSec, ny, corner, beatPulse);

    const sy = Math.max(0, i * srcStep - 0.5);
    const sh = Math.min(natH - sy, srcStep + 1.15);
    const dy = bleedY + i * dstStep + shiftY;
    const dh = dstStep + 1.35;
    const dw = baseW * widthScale;

    ctx.drawImage(img, 0, sy, natW, sh, -2, dy, dw + 2, dh);
  }

  ctx.restore();
}

function makePetal(
  corner: "bl" | "tr",
  blRect: CornerBoxRect | null,
  trRect: CornerBoxRect | null,
  vw: number,
  vh: number,
  seed: number,
  initialScatter = false
): AmbientSakuraPetal {
  const r1 = ((seed * 2654435761) >>> 0) / 4294967296;
  const r2 = (((seed * 7 + 19) * 2654435761) >>> 0) / 4294967296;
  const r3 = (((seed * 13 + 41) * 2654435761) >>> 0) / 4294967296;
  const life = 4.6 + r3 * 3.8;
  const age = initialScatter ? r2 * life * 0.85 : 0;

  let startX: number;
  let startY: number;
  let vx: number;
  let vy: number;

  if (corner === "tr") {
    const rect = trRect ?? { left: vw - 220, top: 0, width: 220, height: vh * 0.55 };
    startX = rect.left + rect.width * (0.28 + r1 * 0.65);
    startY = rect.top + rect.height * (0.08 + r2 * 0.62);
    vx = -(18 + r1 * 26);
    vy = 16 + r2 * 24;
  } else {
    const rect = blRect ?? { left: 0, top: vh * 0.45, width: 220, height: vh * 0.55 };
    startX = rect.left + rect.width * (0.14 + r1 * 0.68);
    startY = rect.top + rect.height * (0.12 + r2 * 0.68);
    vx = 16 + r1 * 24;
    vy = -(12 + r2 * 22);
  }

  return {
    corner,
    x: startX + vx * age,
    y: startY + vy * age,
    vx,
    vy,
    size: 4.5 + r1 * 4.2,
    rot: r2 * Math.PI * 2,
    rotSpeed: (r3 - 0.5) * 1.9,
    tumble: r1 * Math.PI * 2,
    tumbleSpeed: 1.5 + r2 * 2.1,
    age,
    life,
    color: PETAL_COLORS[Math.floor(r3 * PETAL_COLORS.length) % PETAL_COLORS.length],
    alphaMax: 0.42 + r1 * 0.34,
  };
}

export function createInitialAmbientSakura(
  blRect: CornerBoxRect | null,
  trRect: CornerBoxRect | null,
  vw: number,
  vh: number,
  petalCount = 16
): AmbientSakuraState {
  const petals: AmbientSakuraPetal[] = [];
  for (let i = 0; i < petalCount; i += 1) {
    const corner: "bl" | "tr" = i % 2 === 0 ? "tr" : "bl";
    petals.push(makePetal(corner, blRect, trRect, vw, vh, i + 1, true));
  }

  const sparkles: BlossomSparkle[] = [];
  for (let i = 0; i < 16; i += 1) {
    const corner: "bl" | "tr" = i % 2 === 0 ? "tr" : "bl";
    const r1 = (((i * 29 + 3) * 2654435761) >>> 0) / 4294967296;
    const r2 = (((i * 43 + 7) * 2654435761) >>> 0) / 4294967296;
    sparkles.push({
      corner,
      nx: 0.14 + r1 * 0.72,
      ny: 0.16 + r2 * 0.72,
      radius: 1.5 + r1 * 1.9,
      phase: r2 * Math.PI * 2,
      speed: 1.2 + r1 * 1.6,
      color: i % 3 === 0 ? "#f6e2b3" : i % 3 === 1 ? "#e9d5ff" : "#ffffff",
    });
  }

  return { petals, sparkles };
}

function drawSakuraPetalShape(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.78);
  ctx.bezierCurveTo(size * 0.72, -size * 0.68, size * 0.9, size * 0.12, 0, size * 0.88);
  ctx.bezierCurveTo(-size * 0.9, size * 0.12, -size * 0.72, -size * 0.68, 0, -size * 0.78);
  ctx.closePath();
}

/**
 * Advances and paints drifting sakura petals and gentle blossom dew sparkles near
 * the two diagonal corners while keeping the center lyric stage completely clean.
 */
export function stepAndDrawAmbientSakura(
  ctx: CanvasRenderingContext2D | null,
  state: AmbientSakuraState,
  vw: number,
  vh: number,
  blRect: CornerBoxRect | null,
  trRect: CornerBoxRect | null,
  dtSec: number,
  timeSec: number,
  beatPulse = 0
): void {
  const dt = Math.min(0.06, Math.max(0.001, dtSec));
  if (ctx) {
    ctx.clearRect(0, 0, vw, vh);
  }

  // 1. Subtle pearl & pollen dew sparkles resting gently on both corner clusters
  if (ctx) {
    for (const s of state.sparkles) {
      const rect = s.corner === "bl" ? blRect : trRect;
      if (!rect || rect.width < 10 || rect.height < 10) continue;
      const sx = rect.left + (s.corner === "tr" ? 1 - s.nx : s.nx) * rect.width;
      const sy = rect.top + (s.corner === "tr" ? 1 - s.ny : s.ny) * rect.height;
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * s.speed + s.phase);
      const alpha = (0.12 + Math.pow(pulse, 2.2) * 0.58) * (1 + beatPulse * 0.28);
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, alpha);
      ctx.fillStyle = s.color;
      ctx.shadowColor = s.color;
      ctx.shadowBlur = 7;
      ctx.beginPath();
      ctx.arc(sx, sy, s.radius * (0.78 + pulse * 0.42), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 2. Drifting sakura petals released gently from both diagonal corners
  for (let i = 0; i < state.petals.length; i += 1) {
    const p = state.petals[i];
    p.age += dt;
    if (p.age >= p.life) {
      state.petals[i] = makePetal(
        p.corner,
        blRect,
        trRect,
        vw,
        vh,
        Math.round(timeSec * 100) + i * 37 + 1,
        false
      );
      continue;
    }

    const breeze = Math.sin(timeSec * 1.15 + i * 1.7) * 10;
    const verticalFloat = Math.cos(timeSec * 0.95 + i * 2.1) * 5;
    p.x += (p.vx + breeze) * dt;
    p.y += (p.vy + verticalFloat) * dt;
    p.rot += p.rotSpeed * dt;
    p.tumble += p.tumbleSpeed * dt;

    if (!ctx) continue;

    const lifeRatio = p.age / p.life;
    const fadeIn = Math.min(1, lifeRatio / 0.16);
    const fadeOut = Math.min(1, (1 - lifeRatio) / 0.36);
    const alpha = p.alphaMax * fadeIn * fadeOut;
    if (alpha <= 0.02) continue;

    const flipY = 0.38 + 0.62 * Math.abs(Math.cos(p.tumble));
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(1, flipY);
    ctx.globalAlpha = alpha;
    const isGold = p.color === "#f6e2b3";
    ctx.fillStyle = p.color;
    ctx.shadowColor = isGold
      ? "rgba(246, 226, 179, 0.62)"
      : "rgba(167, 139, 250, 0.56)";
    ctx.shadowBlur = isGold ? 6 : 5;
    drawSakuraPetalShape(ctx, p.size);
    ctx.fill();
    ctx.restore();
  }
}
