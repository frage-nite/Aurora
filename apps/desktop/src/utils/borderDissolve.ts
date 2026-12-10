export const DISSOLVE_CLEAR_RADIUS_PX = 46;
export const DISSOLVE_OUTER_RADIUS_PX = 102;
export const DISSOLVE_TRIGGER_MARGIN_PX = 116;

export interface BorderCursorState {
  x: number;
  y: number;
  active: boolean;
}

export interface BorderRectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface BorderParticleSource {
  bx: number;
  by: number;
  col: string;
  sz: number;
  rand: number;
}

export interface BorderParticle extends BorderParticleSource {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface NormalizedImageSample {
  nx: number;
  ny: number;
  col: string;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r + g + b)) return [r, g, b];
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r + g + b)) return [r, g, b];
  }
  return [244, 114, 182];
}

function mixRgbString(c1: [number, number, number], c2: [number, number, number], t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
  return `rgb(${r},${g},${b})`;
}

/**
 * Computes the CSS `mask-image` radial gradient that punches a clean transparent
 * eye around `(cx, cy)` (`~1cm` clear radius + soft outer feather).
 */
export function buildCursorDissolveMask(cx: number, cy: number, strength: number): string {
  const clamped = Math.max(0, Math.min(1, strength));
  if (clamped <= 0.01) {
    return "none";
  }
  const c = (factor: number) => (1 - clamped * factor).toFixed(3);
  return `radial-gradient(circle ${DISSOLVE_OUTER_RADIUS_PX}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px, rgba(0,0,0,${c(1)}) 0%, rgba(0,0,0,${c(1)}) 38%, rgba(0,0,0,${c(0.9)}) 52%, rgba(0,0,0,${c(0.68)}) 66%, rgba(0,0,0,${c(0.36)}) 80%, rgba(0,0,0,${c(0.12)}) 92%, #000 100%)`;
}

export function isInBlackDockZone(
  cx: number,
  cy: number,
  width: number,
  height: number
): boolean {
  return (
    cy >= height - 78 &&
    cy <= height - 6 &&
    Math.abs(cx - width * 0.5) <= 235
  );
}

/**
 * Returns true only when the pointer is close enough to an active screen glow
 * region (full border edges, corners-only arcs, or diagonal corner flower boxes)
 * that masking and particle effects should run.
 */
export function isCursorNearActiveZone(
  cx: number,
  cy: number,
  width: number,
  height: number,
  options: {
    showBorderGlow: boolean;
    cornersOnly: boolean;
    cornerSize: number;
    flowerRects: BorderRectLike[];
  }
): boolean {
  if (cx < -DISSOLVE_TRIGGER_MARGIN_PX || cy < -DISSOLVE_TRIGGER_MARGIN_PX) {
    return false;
  }
  if (cx > width + DISSOLVE_TRIGGER_MARGIN_PX || cy > height + DISSOLVE_TRIGGER_MARGIN_PX) {
    return false;
  }

  for (const rect of options.flowerRects) {
    if (
      cx >= rect.left - DISSOLVE_TRIGGER_MARGIN_PX &&
      cx <= rect.right + DISSOLVE_TRIGGER_MARGIN_PX &&
      cy >= rect.top - DISSOLVE_TRIGGER_MARGIN_PX &&
      cy <= rect.bottom + DISSOLVE_TRIGGER_MARGIN_PX
    ) {
      return true;
    }
  }

  if (!options.showBorderGlow) {
    return false;
  }

  const m = DISSOLVE_TRIGGER_MARGIN_PX;
  if (!options.cornersOnly) {
    return cx <= m || cx >= width - m || cy <= m || cy >= height - m;
  }

  const cs = options.cornerSize + m;
  const nearLeft = cx <= cs;
  const nearRight = cx >= width - cs;
  const nearTop = cy <= cs;
  const nearBottom = cy >= height - cs;
  return (nearLeft || nearRight) && (nearTop || nearBottom);
}

/**
 * Samples representative glow points along either the full perimeter or the 4 corner
 * arcs so moving the pointer near any border emits matching glow particles.
 */
export function sampleRimParticles(
  width: number,
  height: number,
  options: {
    cornersOnly: boolean;
    cornerSize: number;
    thickness: number;
    c1: string;
    c2: string;
  }
): BorderParticleSource[] {
  if (width < 40 || height < 40) {
    return [];
  }
  const rgb1 = parseHexRgb(options.c1);
  const rgb2 = parseHexRgb(options.c2);
  const insetMax = Math.max(8, Math.min(18, options.thickness * 1.15));
  const out: BorderParticleSource[] = [];
  let idx = 0;

  const pushPoint = (bx: number, by: number) => {
    const seed = ((idx * 2654435761) >>> 0) / 4294967296;
    idx += 1;
    const t = Math.max(0, Math.min(1, (bx / width + by / height) * 0.5));
    const col = seed > 0.87 ? "#ffffff" : mixRgbString(rgb1, rgb2, t);
    out.push({
      bx,
      by,
      col,
      sz: 1.5 + (seed % 1) * 1.4,
      rand: seed,
    });
  };

  const step = 13;
  if (!options.cornersOnly) {
    for (let x = 4; x <= width - 4; x += step) {
      const jitter = ((idx * 37) % 100) / 100;
      pushPoint(x, 2 + jitter * insetMax * 0.72);
      pushPoint(x, height - 2 - jitter * insetMax * 0.72);
    }
    for (let y = 14; y <= height - 14; y += step) {
      const jitter = ((idx * 53) % 100) / 100;
      pushPoint(2 + jitter * insetMax * 0.72, y);
      pushPoint(width - 2 - jitter * insetMax * 0.72, y);
    }
    return out;
  }

  const span = Math.min(options.cornerSize, Math.min(width, height) * 0.45);
  for (let d = 4; d <= span; d += step) {
    const k = ((idx * 41) % 100) / 100;
    const off = 2 + k * 8;
    pushPoint(d, off);
    pushPoint(off, d);
    pushPoint(width - d, off);
    pushPoint(width - off, d);
    pushPoint(d, height - off);
    pushPoint(off, height - d);
    pushPoint(width - d, height - off);
    pushPoint(width - off, height - d);
  }
  return out;
}

/**
 * Extracts reusable normalized color samples from the flower cutout image once
 * so resize/DPI updates only remap normalized coordinates onto DOM rects.
 */
export function extractFlowerSamplesFromImage(img: HTMLImageElement): NormalizedImageSample[] {
  const sampleW = 118;
  const aspect = img.naturalHeight > 0 && img.naturalWidth > 0
    ? img.naturalHeight / img.naturalWidth
    : 2.08;
  const sampleH = Math.max(40, Math.round(sampleW * aspect));
  const canvas = document.createElement("canvas");
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return [];
  }
  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
  const samples: NormalizedImageSample[] = [];
  const gap = 4;
  for (let y = 0; y < sampleH; y += gap) {
    for (let x = 0; x < sampleW; x += gap) {
      const i = (y * sampleW + x) * 4;
      if (data[i + 3] > 135) {
        samples.push({
          nx: x / sampleW,
          ny: y / sampleH,
          col: `rgb(${data[i]},${data[i + 1]},${data[i + 2]})`,
        });
      }
    }
  }
  return samples;
}

export function mapFlowerSamplesToCorner(
  samples: NormalizedImageSample[],
  corner: "bl" | "tr",
  rect: BorderRectLike
): BorderParticleSource[] {
  const rw = Math.max(1, rect.right - rect.left);
  const rh = Math.max(1, rect.bottom - rect.top);
  return samples.map((s, idx) => {
    const seed = (((idx + (corner === "tr" ? 997 : 13)) * 2654435761) >>> 0) / 4294967296;
    const nx = corner === "tr" ? 1 - s.nx : s.nx;
    const ny = corner === "tr" ? 1 - s.ny : s.ny;
    return {
      bx: rect.left + nx * rw,
      by: rect.top + ny * rh,
      col: s.col,
      sz: 1.9 + seed * 1.4,
      rand: seed,
    };
  });
}

/**
 * Advances all particles one frame toward either cursor repulsion or rest home,
 * painting only particles ejected cleanly outside the central clear eye.
 */
export function stepAndDrawDissolveParticles(
  ctx: CanvasRenderingContext2D | null,
  particles: BorderParticle[],
  width: number,
  height: number,
  cx: number,
  cy: number,
  active: boolean,
  reducedMotion: boolean
): boolean {
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
  }
  if (reducedMotion || particles.length === 0) {
    return false;
  }

  let anyMoving = false;
  const repelR = DISSOLVE_CLEAR_RADIUS_PX * 1.82;
  const eyeInnerR = DISSOLVE_CLEAR_RADIUS_PX * 0.82;
  const fadeInSpan = 22;
  const fadeOuterR = DISSOLVE_OUTER_RADIUS_PX * 1.85;

  for (let i = 0; i < particles.length; i += 1) {
    const p = particles[i];
    if (active) {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < repelR) {
        const force = (repelR - dist) / DISSOLVE_CLEAR_RADIUS_PX;
        let ang = dist > 0.5 ? Math.atan2(dy, dx) : p.rand * Math.PI * 2;
        ang += (p.rand - 0.5) * 0.55;
        let vxPush = Math.cos(ang) * force * 11.5;
        let vyPush = Math.sin(ang) * force * 11.5;
        // Gently deflect screen-edge bursts inward along the visible rim
        if (cx < 24 && vxPush < 0) vxPush *= -0.45;
        if (cx > width - 24 && vxPush > 0) vxPush *= -0.45;
        if (cy < 24 && vyPush < 0) vyPush *= -0.45;
        if (cy > height - 24 && vyPush > 0) vyPush *= -0.45;
        p.vx += vxPush;
        p.vy += vyPush;
      }
    }

    p.vx += (p.bx - p.x) * 0.11;
    p.vy += (p.by - p.y) * 0.11;
    p.vx *= 0.84;
    p.vy *= 0.84;
    p.x += p.vx;
    p.y += p.vy;

    const disp = Math.hypot(p.x - p.bx, p.y - p.by);
    if (disp > 0.35 || Math.abs(p.vx) > 0.08 || Math.abs(p.vy) > 0.08) {
      anyMoving = true;
    } else if (!active) {
      p.x = p.bx;
      p.y = p.by;
      p.vx = 0;
      p.vy = 0;
      continue;
    }

    if (!ctx) continue;

    const dc = active ? Math.hypot(p.x - cx, p.y - cy) : eyeInnerR + fadeInSpan;
    if (disp > 3.2 && dc > eyeInnerR && dc < fadeOuterR) {
      const innerFade = Math.max(0, Math.min(1, (dc - eyeInnerR) / fadeInSpan));
      const outerFade = Math.max(
        0,
        Math.min(1, 1 - Math.max(0, dc - repelR) / (fadeOuterR - repelR))
      );
      const alpha = innerFade * outerFade * 0.86;
      if (alpha <= 0.03) continue;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.sz * 0.78, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (ctx) {
    ctx.globalAlpha = 1;
  }
  return anyMoving;
}
