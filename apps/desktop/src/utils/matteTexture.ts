let cachedMatteUrl: string | null = null;

/**
 * Generates a tileable 256x256 1:1 monochrome micro-grain PNG matching Verci's
 * bead-blasted matte surface finish without SVG fractal blur.
 */
export function getMatteNoiseDataUrl(): string {
  if (cachedMatteUrl !== null) {
    return cachedMatteUrl;
  }
  if (typeof document === "undefined") {
    return "";
  }

  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    cachedMatteUrl = "";
    return "";
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Deterministic mulberry32 PRNG for clean, repeatable tileable micro-stipple
  let state = 0x5f3759df;
  const rand = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = 0; i < size * size; i++) {
    // Triangular distribution (sum of 2 uniforms) gives natural analog film grain
    const g = (rand() + rand()) * 0.5; // 0..1 centered at 0.5
    const luma = Math.max(0, Math.min(255, Math.round(g * 255)));
    const idx = i * 4;
    data[idx] = luma;
    data[idx + 1] = luma;
    data[idx + 2] = luma;
    data[idx + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  cachedMatteUrl = canvas.toDataURL("image/png");
  return cachedMatteUrl;
}
