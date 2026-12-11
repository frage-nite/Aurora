import { TimedWord } from "./wordSync";

export type Pt = [number, number];

export interface StemSeg {
  u0: number;
  u1: number;
  layer: 0 | 1;
}

export interface StemThorn {
  u: number;
  s: -1 | 1;
}

export interface StemEl {
  t: "stem";
  id: number;
  pts: Pt[];
  segs: StemSeg[];
  d0: number;
  dur: number;
  w: number;
  thorns: StemThorn[];
}

export interface LeafEl {
  t: "leaf";
  id: number;
  x: number;
  y: number;
  a: number;
  L: number;
  bend: number;
  layer: 0 | 1;
  d0: number;
}

export interface RoseEl {
  t: "rose";
  id: number;
  x: number;
  y: number;
  R: number;
  rot: number;
  ph1: number;
  ph2: number;
  turns: number;
  layer: 0 | 1;
  d0: number;
}

export type GardenEl = StemEl | LeafEl | RoseEl;

export interface GardenLetter {
  ch: string;
  id: number;
  tx: number;
  tw: number;
  els: GardenEl[];
  endEls: GardenEl[];
  tend: StemEl | null;
}

export interface WordGardenPlan {
  word: string;
  letters: GardenLetter[];
  totalWidthUnit: number;
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
}

export interface FloralPalette {
  text: string;
  flower: string;
  line: string;
  stem: string;
  vein: string;
  accent: string;
}

export interface CornerCluster {
  cornerIndex: 0 | 1 | 2 | 3;
  seed: number;
  elements: GardenEl[];
  pulseElements: GardenEl[];
}

export interface CornerGardenPlan {
  seed: number;
  clusters: CornerCluster[];
}

export interface PaintCornerGardenOptions {
  width: number;
  height: number;
  unitScale: number;
  ageMs: number;
  pulseAgeMs: number;
  clockMs: number;
  beatPulse?: number;
  reducedMotion: boolean;
  pal: FloralPalette;
  /** Optional explicit diagonal angle override (used by cached offscreen tile renderer). */
  diagAngleOverride?: number;
  /** Skip continuous per-vertex sway when outer GPU compositor rotates corner tiles at 60fps. */
  skipSway?: boolean;
}

export interface CollageWordSlot {
  word: TimedWord;
  role: "floral-hero" | "emerald-bar" | "micro-stack" | "vertical-join" | "normal-inline";
}

export interface FloralCollagePlan {
  topHero: TimedWord;
  topMicro: TimedWord[];
  topRightHero: TimedWord | null;
  midAccent: TimedWord | null;
  midTail: TimedWord | null;
  bottomHero: TimedWord | null;
  bottomVertical: TimedWord | null;
  bottomMicro: TimedWord[];
  cameraTier: 0 | 1 | 2;
  latestArrivalElapsedMs: number;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "for",
  "in",
  "on",
  "at",
  "to",
  "of",
  "by",
  "with",
  "is",
  "am",
  "are",
  "was",
  "were",
  "be",
  "been",
  "it",
  "its",
  "i",
  "you",
  "we",
  "he",
  "she",
  "they",
  "me",
  "my",
  "your",
  "our",
  "this",
  "that",
  "can",
  "could",
  "would",
  "will",
  "do",
  "did",
  "like",
  "so",
  "if",
  "when",
  "how",
  "as",
  "from",
]);

function tgHash(n: number): number {
  const x = Math.sin(n) * 43758.5453;
  return x - Math.floor(x);
}

export function tgSpr(t: number, k = 7, w = 16): number {
  if (t <= 0) return 0;
  return 1 - Math.exp(-t * k) * Math.cos(t * w);
}

export function tgEo(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.pow(1 - t, 3);
}

function tgRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tgBez(a: Pt, b: Pt, c: Pt, d: Pt, n: number): Pt[] {
  const count = Math.min(n, 22);
  const pts: Pt[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const u = 1 - t;
    pts.push([
      u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
      u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
    ]);
  }
  return pts;
}

function tgAt(P: Pt[], u: number): [Pt, number] {
  const n = P.length;
  const i = Math.min(n - 2, Math.max(1, Math.round(u * (n - 1))));
  return [P[i], Math.atan2(P[i + 1][1] - P[i - 1][1], P[i + 1][0] - P[i - 1][0])];
}

function tgJit(id: number, f: number, amp: number): [number, number, number] {
  if (!amp) return [0, 0, 0];
  return [
    (tgHash(id * 1.37 + f * 7.13) * 2 - 1) * amp,
    (tgHash(id * 2.71 + f * 3.11) * 2 - 1) * amp,
    (tgHash(id * 5.3 + f * 1.7) * 2 - 1) * 0.035,
  ];
}

function tgTraceSmoothPath(c: CanvasRenderingContext2D, p: Pt[], closed: boolean): void {
  const n = p.length;
  if (n < 2) return;
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (closed) {
    const start = mid(p[n - 1], p[0]);
    c.moveTo(start[0], start[1]);
    for (let i = 0; i < n; i++) {
      const q = mid(p[i], p[(i + 1) % n]);
      c.quadraticCurveTo(p[i][0], p[i][1], q[0], q[1]);
    }
    c.closePath();
  } else {
    c.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < n - 1; i++) {
      const q = mid(p[i], p[i + 1]);
      c.quadraticCurveTo(p[i][0], p[i][1], q[0], q[1]);
    }
    c.lineTo(p[n - 1][0], p[n - 1][1]);
  }
}

function tgVine(
  base: Pt,
  dir: number,
  len: number,
  amp: number,
  waves: number,
  ph: number,
  bend: number,
  n = 20
): Pt[] {
  const P: Pt[] = [[base[0], base[1]]];
  const step = len / n;
  let x = base[0];
  let y = base[1];
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const a = dir + bend * u + amp * Math.sin(u * Math.PI * waves + ph) * Math.min(1, u * 3);
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    P.push([x, y]);
  }
  return P;
}

function tgCurl(P: Pt[], sign: -1 | 1, rad: number): Pt[] {
  const n = P.length;
  const e = P[n - 1];
  const a = Math.atan2(e[1] - P[n - 2][1], e[0] - P[n - 2][0]);
  const c: Pt = [e[0] - Math.sin(a) * sign * rad, e[1] + Math.cos(a) * sign * rad];
  const a0 = Math.atan2(e[1] - c[1], e[0] - c[0]);
  for (let i = 1; i <= 10; i++) {
    const u = i / 10;
    const t = a0 + sign * u * Math.PI * 1.6;
    const rr = rad * (1 - 0.5 * u);
    P.push([c[0] + Math.cos(t) * rr, c[1] + Math.sin(t) * rr]);
  }
  return P;
}

function tgWeave(r: () => number, startLayer: 0 | 1): StemSeg[] {
  const cuts: number[] = [];
  const nc = 1 + Math.floor(r() * 3);
  for (let i = 0; i < nc; i++) cuts.push(0.15 + r() * 0.7);
  cuts.sort((a, b) => a - b);
  const segs: StemSeg[] = [];
  let u0 = 0;
  let layer: 0 | 1 = startLayer;
  for (const c of cuts) {
    if (c <= u0) continue;
    segs.push({ u0, u1: c, layer });
    if (r() < 0.3) {
      const g = 0.02 + r() * 0.03;
      u0 = Math.min(0.98, c + g);
    } else {
      u0 = c;
    }
    layer = layer === 0 ? 1 : 0;
  }
  segs.push({ u0, u1: 1, layer });
  return segs;
}

function tgLayerAt(segs: StemSeg[], u: number): 0 | 1 {
  for (const s of segs) {
    if (u >= s.u0 && u <= s.u1) return s.layer;
  }
  return segs[segs.length - 1].layer;
}

export function hashWordSeed(text: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h | 0) || 17;
}

interface WordBotanicalParams {
  roseP: number;
  leafy: number;
  dens: number;
  lean: number;
  big: number;
  curvy: number;
  bridgeP: number;
  w: number;
}

function makeWordParams(ws: number, dens = 1): WordBotanicalParams {
  const r = tgRng(ws * 7 + 13);
  return {
    roseP: 0.36 + r() * 0.3,
    leafy: (0.65 + r() * 0.75) * dens,
    dens,
    lean: (r() - 0.5) * 0.6,
    big: 0.9 + r() * 0.42,
    curvy: 0.8 + r() * 0.55,
    bridgeP: Math.min(0.95, (0.48 + r() * 0.34) * dens),
    w: 0.5,
  };
}

function growBranch(
  r: () => number,
  E: GardenEl[],
  nid: () => number,
  p: WordBotanicalParams,
  o: {
    base?: Pt;
    pts?: Pt[];
    dir?: number;
    len: number;
    d0: number;
    depth?: number;
    layer0?: 0 | 1;
    tip?: "rose" | "fan" | "leaf" | "curl" | null;
  }
): Pt[] {
  const tip = o.tip || (r() < p.roseP ? "rose" : r() < 0.45 ? "fan" : r() < 0.6 ? "leaf" : "curl");
  let P =
    o.pts ||
    tgVine(
      o.base ?? [0, 0],
      o.dir ?? -Math.PI / 2,
      o.len,
      (0.35 + r() * 0.42) * p.curvy,
      1 + r() * 1.5,
      r() * 6.283,
      (r() - 0.5) * 1.15,
      20
    );
  if (tip === "curl") {
    P = tgCurl(P, r() < 0.5 ? -1 : 1, 0.05 + r() * 0.05);
  }
  const segs = tgWeave(r, o.layer0 != null ? o.layer0 : r() < 0.5 ? 0 : 1);
  const dur = Math.max(260, (o.len || 0.75) * 520);
  const thorns: StemThorn[] = [];
  const nt = Math.floor(r() * 2.4);
  for (let i = 0; i < nt; i++) {
    thorns.push({ u: 0.16 + r() * 0.64, s: r() < 0.5 ? -1 : 1 });
  }
  E.push({ t: "stem", id: nid(), pts: P, segs, d0: o.d0, dur, w: o.depth ? 0.82 : 1, thorns });

  const nl = Math.floor(r() * 2.6 * p.leafy);
  let sd: -1 | 1 = r() < 0.5 ? -1 : 1;
  for (let i = 0; i < nl; i++) {
    const u = 0.25 + r() * 0.6;
    const [q, a] = tgAt(P, u);
    sd = sd === -1 ? 1 : -1;
    E.push({
      t: "leaf",
      id: nid(),
      x: q[0],
      y: q[1],
      a: a + sd * (0.55 + r() * 0.5),
      L: (0.14 + r() * 0.19) * (o.depth ? 0.8 : 1),
      bend: (r() - 0.5) * 1.2,
      layer: tgLayerAt(segs, u),
      d0: o.d0 + dur * u,
    });
  }

  const [tp, ta] = tgAt(P, 1);
  const td = o.d0 + dur * 0.78;
  const tl = tgLayerAt(segs, 1);
  if (tip === "rose") {
    const R = (0.14 + r() * 0.14) * p.big * (o.depth ? 0.75 : 1);
    // Keep stems & roses readable over the body of letters
    const over = tp[1] > -0.78 && tp[1] < 0.05 && Math.abs(tp[0]) < p.w * 0.5;
    const layer: 0 | 1 = over ? (r() < 0.25 ? 1 : 0) : r() < 0.64 ? 1 : tl;
    E.push({
      t: "rose",
      id: nid(),
      x: tp[0],
      y: tp[1],
      R,
      rot: (r() - 0.5) * 1.0,
      ph1: r() * 6.283,
      ph2: r() * 6.283,
      turns: 1.8 + r() * 1.0,
      layer,
      d0: td,
    });
    if (r() < 0.22) {
      const oo = ta + (r() < 0.5 ? 1 : -1) * 1.3;
      E.push({
        t: "rose",
        id: nid(),
        x: tp[0] + Math.cos(oo) * R * 1.38,
        y: tp[1] + Math.sin(oo) * R * 1.38,
        R: R * (0.58 + r() * 0.28),
        rot: (r() - 0.5) * 1.15,
        ph1: r() * 6.283,
        ph2: r() * 6.283,
        turns: 1.8 + r() * 0.9,
        layer,
        d0: td + 110,
      });
    }
  } else if (tip === "fan") {
    const spread = 0.6 + r() * 0.3;
    for (let j = 0; j < 2; j++) {
      E.push({
        t: "leaf",
        id: nid(),
        x: tp[0],
        y: tp[1],
        a: ta + (j - 0.5) * spread,
        L: 0.2 + r() * 0.18,
        bend: (j - 0.5) * 0.8,
        layer: tl,
        d0: td + j * 55,
      });
    }
  } else if (tip === "leaf") {
    E.push({
      t: "leaf",
      id: nid(),
      x: tp[0],
      y: tp[1],
      a: ta + (r() - 0.5) * 0.3,
      L: 0.16 + r() * 0.16,
      bend: r() - 0.5,
      layer: tl,
      d0: td,
    });
  }

  if (!o.depth && r() < 0.3) {
    const u = 0.35 + r() * 0.35;
    const [q, a] = tgAt(P, u);
    growBranch(r, E, nid, p, {
      base: q,
      dir: a + (r() < 0.5 ? -1 : 1) * (0.7 + r() * 0.4),
      len: (o.len || 0.78) * (0.35 + r() * 0.2),
      d0: o.d0 + dur * u,
      depth: 1,
      layer0: tgLayerAt(segs, u),
    });
  }
  return P;
}

/**
 * Generates deterministic Type Garden geometry (woven stems behind & in front of glyphs,
 * veined leaves, thorns, coiled curlicues, inter-letter bridges, and 6-petal roses)
 * for a single hero word.
 */
export function buildWordGarden(
  word: string,
  unitWidths: number[],
  wordSeed: number,
  density = 1,
  options: { compactUpward?: boolean } = {}
): WordGardenPlan {
  const compactUp = !!options.compactUpward;
  const chars = Array.from(word);
  const widths = chars.map((_, idx) => unitWidths[idx] ?? 0.6);
  const totalWidthUnit = widths.reduce((a, b) => a + b, 0) || 0.6;
  const p = makeWordParams(wordSeed, density);
  const letters: GardenLetter[] = [];
  let cursorX = 0;

  let minX = 0;
  let maxX = totalWidthUnit;
  let minY = -0.82;
  let maxY = 0.16;

  const touch = (gx: number, gy: number, pad = 0) => {
    if (gx - pad < minX) minX = gx - pad;
    if (gx + pad > maxX) maxX = gx + pad;
    if (gy - pad < minY) minY = gy - pad;
    if (gy + pad > maxY) maxY = gy + pad;
  };

  chars.forEach((ch, wi) => {
    const w = widths[wi];
    const tx = cursorX + w / 2;
    cursorX += w;

    const idBase = (wordSeed % 10000) * 100 + wi * 100;
    let k0 = 0;
    const nid = () => idBase + k0++;
    const r = tgRng(wordSeed ^ Math.imul(wi + 1, 2654435761));
    p.w = w;
    const inX = () => (r() - 0.5) * w * 0.68;
    const E: GardenEl[] = [];

    const nUp = 1 + (r() < (compactUp ? 0.25 : 0.48) * p.dens ? 1 : 0);
    for (let i = 0; i < nUp; i++) {
      const upDir = compactUp
        ? (wi % 2 === 0 ? -Math.PI * 0.72 : -Math.PI * 0.28) + (r() - 0.5) * 0.45
        : -Math.PI / 2 + p.lean * 0.5 + (r() - 0.5) * 0.68;
      const upLen = compactUp ? 0.28 + r() * 0.22 : 0.52 + r() * 0.42;
      growBranch(r, E, nid, p, {
        base: [inX(), -r() * 0.25],
        dir: upDir,
        len: upLen,
        d0: 25 + wi * 38 + i * 110,
        tip: wi === 0 && i === 0 ? "rose" : null,
      });
    }

    if (r() < 0.36 * p.dens) {
      growBranch(r, E, nid, p, {
        base: [inX(), -0.1 - r() * 0.32],
        dir: Math.PI / 2 + (r() - 0.5) * 0.72,
        len: 0.32 + r() * 0.28,
        d0: 130 + wi * 30,
      });
    }

    if (wi > 0 && r() < p.bridgeP) {
      const prevW = widths[wi - 1];
      const px = -(prevW + w) / 2;
      const a: Pt = [inX(), -0.08 - r() * 0.52];
      const b: Pt = [px + (r() - 0.5) * 0.24, -0.08 - r() * 0.52];
      const bulge = (r() < 0.55 ? -1 : 1) * (0.36 + r() * 0.35);
      const dx = b[0] - a[0];
      let P = tgBez(
        a,
        [a[0] + dx * 0.15, a[1] + bulge],
        [b[0] - dx * 0.15, b[1] + bulge * 0.9],
        b,
        36
      );
      if (r() < 0.45) P = P.slice(0, Math.floor(P.length * (0.7 + r() * 0.2)));
      growBranch(r, E, nid, p, {
        pts: P,
        len: Math.abs(dx) + Math.abs(bulge),
        d0: 75 + wi * 28,
        tip: r() < 0.5 ? "curl" : r() < 0.5 ? "leaf" : "rose",
      });
    }

    if (wi === 0) {
      growBranch(r, E, nid, p, {
        base: [-w * 0.28, -0.15 - r() * 0.38],
        dir: Math.PI + (r() - 0.5) * 1.1,
        len: 0.4 + r() * 0.25,
        d0: 95,
        tip: "curl",
      });
    }

    // End-cut buds/roses triggered when word finishes (like Space cut in Type Garden)
    const endEls: GardenEl[] = [];
    if (wi === chars.length - 1) {
      let ek = 60;
      const er = tgRng(wordSeed + wi * 31 + 77);
      const enid = () => idBase + ek++;
      const nEnd = 1 + Math.floor(er() * 1.6);
      for (let i = 0; i < nEnd; i++) {
        const dir = -Math.PI / 2 + 0.55 + (i - (nEnd - 1) / 2) * 0.8 + (er() - 0.5) * 0.35;
        growBranch(er, endEls, enid, p, {
          base: [(er() - 0.15) * w * 0.55, -er() * 0.45],
          dir,
          len: 0.36 + er() * 0.34,
          d0: 35 + i * 80,
          depth: 1,
          tip: i === 0 || er() < 0.55 ? "rose" : "fan",
        });
      }
    }

    const tendList: GardenEl[] = [];
    let tend: StemEl | null = null;
    if (wi === chars.length - 1) {
      const tr = tgRng(wordSeed + 977);
      growBranch(tr, tendList, () => idBase + 92, p, {
        base: [w * 0.24, -0.1 - tr() * 0.42],
        dir: (tr() - 0.5) * 1.3,
        len: 0.38 + tr() * 0.22,
        d0: 0,
        tip: "curl",
        depth: 1,
      });
      const firstStem = tendList.find((item): item is StemEl => item.t === "stem");
      if (firstStem) tend = firstStem;
    }

    for (const el of [...E, ...endEls, ...(tend ? [tend] : [])]) {
      if (el.t === "stem") {
        for (const pt of el.pts) touch(tx + pt[0], pt[1], 0.04);
      } else if (el.t === "leaf") {
        touch(tx + el.x, el.y, el.L);
      } else {
        touch(tx + el.x, el.y, el.R * 1.2);
      }
    }

    letters.push({ ch, id: idBase, tx, tw: w, els: E, endEls, tend });
  });

  return {
    word,
    letters,
    totalWidthUnit,
    bounds: { minX, maxX, minY, maxY },
  };
}

function strokeRange(
  g: CanvasRenderingContext2D,
  P: Pt[],
  a: number,
  b: number,
  col: string,
  w: number
): void {
  const n = P.length - 1;
  if (n < 1) return;
  const ia = a * n;
  const ib = b * n;
  const lerp = (t: number): Pt => {
    const i = Math.min(n - 1, Math.max(0, Math.floor(t)));
    const f = t - i;
    return [P[i][0] + (P[i + 1][0] - P[i][0]) * f, P[i][1] + (P[i + 1][1] - P[i][1]) * f];
  };
  const pts: Pt[] = [lerp(ia)];
  for (let i = Math.floor(ia) + 1; i < ib; i++) {
    if (P[i]) pts.push(P[i]);
  }
  pts.push(lerp(ib));
  if (pts.length >= 2) {
    g.beginPath();
    tgTraceSmoothPath(g, pts, false);
    g.strokeStyle = col;
    g.lineWidth = w;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.stroke();
  }
}

function drawThorn(
  g: CanvasRenderingContext2D,
  P: Pt[],
  u: number,
  s: -1 | 1,
  S: number,
  stemCol: string
): void {
  const [p, a] = tgAt(P, u);
  const d = a + s * 2.3;
  const L = S * 0.045;
  g.beginPath();
  g.moveTo(p[0], p[1]);
  g.lineTo(p[0] + Math.cos(d) * L, p[1] + Math.sin(d) * L);
  g.strokeStyle = stemCol;
  g.lineWidth = Math.max(0.9, S * 0.022);
  g.lineCap = "round";
  g.stroke();
}

function drawLeaf(
  g: CanvasRenderingContext2D,
  bx: number,
  by: number,
  a: number,
  L: number,
  bend: number,
  stemCol: string,
  veinCol: string
): void {
  if (L < 0.8) return;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const px = -sa;
  const py = ca;
  const ax = (u: number): Pt => {
    const b = Math.sin(Math.PI * u) * bend * 0.15 * L;
    return [bx + ca * u * L + px * b, by + sa * u * L + py * b];
  };
  const hw = (u: number) => L * 0.18 * Math.sin(Math.PI * Math.pow(u, 0.8));
  const N = 8;
  const s1: Pt[] = [];
  const s2: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const c = ax(u);
    const w = hw(u);
    s1.push([c[0] + px * w, c[1] + py * w]);
    s2.push([c[0] - px * w, c[1] - py * w]);
  }
  const tip = ax(1);
  const base = ax(0);
  g.beginPath();
  tgTraceSmoothPath(g, [base, ...s1.slice(1, N), tip, tip, ...s2.slice(1, N).reverse(), base], true);
  g.fillStyle = stemCol;
  g.fill();

  if (L > 6) {
    const v: Pt[] = [];
    for (let i = 0; i <= 5; i++) v.push(ax(0.08 + (0.72 * i) / 5));
    g.beginPath();
    tgTraceSmoothPath(g, v, false);
    g.strokeStyle = veinCol;
    g.lineWidth = Math.max(0.8, L * 0.03);
    g.lineCap = "round";
    g.stroke();
  }
}

function drawRose(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  rot: number,
  e: RoseEl,
  age: number,
  pal: FloralPalette
): void {
  if (R <= 0.8) return;
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const T = (x: number, y: number): Pt => [cx + (x * cr - y * sr), cy + (x * sr + y * cr)];

  // Petals, back to front: [cx, cy, rx, ry, angle, depth, edge]
  const P: Array<[number, number, number, number, number, number, number]> = [
    [0, -0.36, 0.56, 0.54, 0, 0, 0],
    [-0.5, -0.06, 0.6, 0.6, -0.35, 0, 0],
    [0.52, -0.06, 0.6, 0.6, 0.35, 0, 0],
    [-0.42, 0.3, 0.62, 0.48, 0.2, 0.12, 1],
    [0.47, 0.3, 0.62, 0.48, -0.2, 0.12, 1],
    [0.05, 0.42, 0.56, 0.38, 0, 0.14, 0],
  ];
  const ax0 = 0;
  const ay0 = 0.5;
  const lw = Math.max(0.8, R * 0.045);
  const st = 85;

  P.forEach((q, i) => {
    const s = tgSpr((age - i * st) / 1000, 8, 14);
    if (s <= 0.001) return;
    const open = (1 - Math.min(1, s)) * (q[0] < 0 ? 0.5 : -0.5);
    const ang = q[4] + open;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const pt = (th: number): Pt => {
      const rr = 1 + 0.08 * Math.sin(3 * th + e.ph1 + i) + 0.04 * Math.sin(5 * th + e.ph2);
      const lx = Math.cos(th) * q[2] * rr;
      const ly = Math.sin(th) * q[3] * rr;
      const px = q[0] + lx * ca - ly * sa;
      const py = q[1] + lx * sa + ly * ca;
      return T((ax0 + (px - ax0) * s) * R, (ay0 + (py - ay0) * s) * R);
    };
    const pts: Pt[] = [];
    const petalSteps = R < 16 ? 10 : 16;
    for (let k = 0; k < petalSteps; k++) pts.push(pt((k / petalSteps) * Math.PI * 2));
    g.beginPath();
    tgTraceSmoothPath(g, pts, true);
    g.fillStyle = pal.flower;
    g.fill();

    if (q[6] && R >= 10 && s > 0.4) {
      const arc: Pt[] = [];
      for (let k = 0; k <= 8; k++) arc.push(pt(Math.PI * (1.18 + (0.64 * k) / 8)));
      strokeRange(g, arc, 0, Math.min(1, (s - 0.4) / 0.5), pal.line, lw * 0.8);
    }
  });

  const fr = tgEo((age - P.length * st - 75) / 480);
  if (fr > 0 && R > 3) {
    const sp: Pt[] = [];
    const scl: Pt[] = [];
    const turns = R < 20 ? Math.min(e.turns, 1.3) : R < 32 ? e.turns * 0.8 : e.turns;
    const spiralSteps = R < 18 ? 18 : 30;
    for (let i = 0; i <= spiralSteps; i++) {
      const u = i / spiralSteps;
      const th = e.ph1 + u * turns * Math.PI * 2;
      const rr = R * (0.08 + 0.57 * u);
      sp.push(T(Math.cos(th) * rr * 1.05, Math.sin(th) * rr * 0.72 - 0.12 * R));
    }
    strokeRange(g, sp, 0, fr, pal.line, lw);
    if (R >= 13) {
      for (let i = 0; i <= 18; i++) {
        const u = i / 18;
        scl.push(T((-0.72 + 1.5 * u) * R, 0.36 * R + 0.16 * R * Math.abs(Math.sin(u * Math.PI * 3))));
      }
      strokeRange(g, scl, 0, fr, pal.line, lw);
    }
  }
}

export interface PaintGardenOptions {
  originX: number;
  baselineY: number;
  fontSizePx: number;
  fontCss: string;
  ageMs: number;
  cutAgeMs: number | null;
  clockMs: number;
  reducedMotion: boolean;
  pal: FloralPalette;
  /** Optional pre-baked static serif text canvas (eliminates per-frame fillText cost). */
  textLayerCanvas?: HTMLCanvasElement | null;
  textLayerCssW?: number;
  textLayerCssH?: number;
  /** When true, omits per-frame boil jitter/sway so settled canvases freeze for GPU transform sway. */
  skipSway?: boolean;
}

/**
 * Renders the Playfair serif glyphs + crisp shadow onto a static layer once per word/size/palette
 * so active bloom frames can blit text in a single GPU drawImage call.
 */
export function paintWordGardenTextLayer(
  g: CanvasRenderingContext2D,
  plan: WordGardenPlan,
  originX: number,
  baselineY: number,
  fontSizePx: number,
  fontCss: string,
  textColor: string
): void {
  const S = fontSizePx;
  if (S <= 1) return;
  g.font = `700 ${S}px ${fontCss}`;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  const shadowDy = Math.max(1, S * 0.032);
  g.fillStyle = "rgba(0, 0, 0, 0.46)";
  for (const letter of plan.letters) {
    g.fillText(letter.ch, originX + letter.tx * S, baselineY + shadowDy);
  }
  g.fillStyle = textColor;
  for (const letter of plan.letters) {
    g.fillText(letter.ch, originX + letter.tx * S, baselineY);
  }
}

function renderStemPrimitive(
  g: CanvasRenderingContext2D,
  e: StemEl,
  pts: Pt[],
  stemAge: number,
  layer: 0 | 1,
  S: number,
  stemCol: string,
  frOverride?: number
): void {
  const fr = frOverride != null ? frOverride : tgEo((stemAge - e.d0) / e.dur);
  if (fr <= 0) return;
  for (const sg of e.segs) {
    if (sg.layer !== layer) continue;
    const b = Math.min(sg.u1, fr);
    if (b <= sg.u0) continue;
    strokeRange(g, pts, sg.u0, b, stemCol, Math.max(1.2, S * 0.022 * e.w));
  }
  for (const th of e.thorns) {
    if (fr > th.u && tgLayerAt(e.segs, th.u) === layer) {
      drawThorn(g, pts, th.u, th.s, S, stemCol);
    }
  }
}

function renderBotanicalTipPrimitive(
  g: CanvasRenderingContext2D,
  e: LeafEl | RoseEl,
  px: number,
  py: number,
  jRot: number,
  rotW: number,
  elAge: number,
  S: number,
  pal: FloralPalette,
  bloomScale = 1
): void {
  if (e.t === "leaf") {
    const sc = tgSpr((elAge - e.d0) / 1000, 7, 15);
    if (sc <= 0) return;
    drawLeaf(g, px, py, e.a + jRot + rotW, e.L * S * sc * bloomScale, e.bend, pal.stem, pal.vein);
  } else {
    const ra = elAge - e.d0;
    if (ra < 0) return;
    drawRose(g, px, py, e.R * S * bloomScale, e.rot + jRot + rotW, e, ra, pal);
  }
}

export function paintWordGarden(
  g: CanvasRenderingContext2D,
  plan: WordGardenPlan,
  opts: PaintGardenOptions
): void {
  const S = opts.fontSizePx;
  if (S <= 1) return;
  const age = Math.max(0, opts.ageMs);
  const freezeSway = opts.reducedMotion || Boolean(opts.skipSway);
  const f120 = freezeSway ? 0 : Math.floor(opts.clockMs / 120);
  const boilAmp = freezeSway ? 0 : Math.max(0.7, S * 0.009);
  const swayT = freezeSway ? 0 : opts.clockMs / 1000;

  const wpt = (letter: GardenLetter, px: number, py: number): Pt => {
    const ly = opts.baselineY;
    const lx = opts.originX + letter.tx * S;
    let x = lx + px;
    let y = ly + py;
    if (!freezeSway && age > 0 && age < 2200) {
      const t = age / 1000;
      const hh = Math.max(0, (ly - y) / S);
      const dmp = Math.exp(-t * 3.1);
      const dir = letter.id % 2 ? 1 : -1;
      x += S * 0.055 * hh * dmp * Math.sin(t * 11) * dir;
      y += S * 0.028 * hh * dmp * Math.sin(t * 11 + 1.2);
    }
    if (!freezeSway) {
      const hh = Math.max(0, (ly - y) / S);
      x += Math.sin(swayT * 1.45 + lx * 0.012 + hh) * S * 0.018 * hh;
    }
    return [x, y];
  };

  const drawStem = (
    e: StemEl,
    letter: GardenLetter,
    stemAge: number,
    layer: 0 | 1,
    frOverride?: number
  ) => {
    const j = tgJit(e.id, f120, boilAmp);
    const P = e.pts.map((pt) => wpt(letter, pt[0] * S + j[0], pt[1] * S + j[1]));
    renderStemPrimitive(g, e, P, stemAge, layer, S, opts.pal.stem, frOverride);
  };

  const drawEl = (e: GardenEl, letter: GardenLetter, elAge: number, layer: 0 | 1) => {
    if (e.t === "stem") {
      drawStem(e, letter, elAge, layer);
      return;
    }
    if (e.layer !== layer) return;
    const j = tgJit(e.id, f120, boilAmp);
    const p = wpt(letter, e.x * S + j[0], e.y * S + j[1]);
    const rotW = freezeSway ? 0 : Math.sin(swayT * 1.6 + e.id * 0.7) * 0.08;
    renderBotanicalTipPrimitive(g, e, p[0], p[1], j[2], rotW, elAge, S, opts.pal);
  };

  const drawLayer = (layer: 0 | 1) => {
    for (const letter of plan.letters) {
      for (const e of letter.els) drawEl(e, letter, age, layer);
      if (opts.cutAgeMs != null && opts.cutAgeMs > 0) {
        for (const e of letter.endEls) drawEl(e, letter, opts.cutAgeMs, layer);
      }
      if (letter.tend) {
        let fr = tgEo((age - 110) / 420);
        if (opts.cutAgeMs != null && opts.cutAgeMs > 0) {
          fr *= 1 - tgEo(opts.cutAgeMs / 160) * 0.35;
        }
        drawStem(letter.tend, letter, age, layer, fr);
      }
    }
  };

  drawLayer(0);

  if (
    opts.textLayerCanvas &&
    opts.textLayerCssW &&
    opts.textLayerCssH &&
    opts.textLayerCanvas.width > 0
  ) {
    g.drawImage(opts.textLayerCanvas, 0, 0, opts.textLayerCssW, opts.textLayerCssH);
  } else {
    paintWordGardenTextLayer(
      g,
      plan,
      opts.originX,
      opts.baselineY,
      S,
      opts.fontCss,
      opts.pal.text
    );
  }

  drawLayer(1);
}

function isImportantContentWord(text: string): boolean {
  const clean = text.replace(/[^a-zA-Z0-9']/g, "").toLowerCase();
  if (!clean) return false;
  if (STOP_WORDS.has(clean)) return false;
  return clean.length >= 4;
}

/**
 * Classifies a chunk of lyric words into the editorial kinetic poster lockup
 * matching `12-30-24.mp4`:
 * - Starting word (`word 0`) and at most 1 pivotal focal word render large in floral Playfair Display.
 * - Intermediate short words tuck into compact sans stacks (`this / can`), wide emerald highlights
 *   (`challenging`), or a 90deg vertical connector (`but` + vertical `this` + `video / would`).
 */
export function buildFloralCollagePlan(
  chunkWords: TimedWord[],
  visibleCount: number
): FloralCollagePlan | null {
  if (chunkWords.length === 0) return null;
  const fullCount = chunkWords.length;
  const count = Math.max(1, Math.min(fullCount, visibleCount));
  const maxVisibleIdx = chunkWords[count - 1].index;
  const isShown = (w: TimedWord | null | undefined): w is TimedWord =>
    !!w && w.index <= maxVisibleIdx;

  const latest = chunkWords[count - 1];
  const latestArrivalElapsedMs = latest ? latest.elapsedMs : 240;
  const leadHero = chunkWords[0];

  // Plan layout slots against the ENTIRE chunk so revealed words NEVER jump slots mid-line!
  if (fullCount <= 3) {
    const hasSecondFloral = fullCount === 3 && isImportantContentWord(chunkWords[2].text);
    const fullTopMicro = hasSecondFloral ? [chunkWords[1]] : chunkWords.slice(1);
    const fullRight = hasSecondFloral ? chunkWords[2] : null;
    const visRight = isShown(fullRight) ? fullRight : null;
    return {
      topHero: leadHero,
      topMicro: fullTopMicro.filter(isShown),
      topRightHero: visRight,
      midAccent: null,
      midTail: null,
      bottomHero: null,
      bottomVertical: null,
      bottomMicro: [],
      cameraTier: visRight ? 1 : 0,
      latestArrivalElapsedMs,
    };
  }

  // Pick an important emerald mid-accent word across the full chunk (e.g. "challenging", "beneath")
  let midIdx = -1;
  let bestScore = -1;
  const hasTrailingTail = fullCount >= 6;
  const searchEnd = hasTrailingTail ? Math.min(fullCount - 1, 5) : Math.min(fullCount - 1, 4);
  for (let i = 2; i <= searchEnd; i++) {
    const w = chunkWords[i];
    const cleanLen = w.text.replace(/[^a-zA-Z0-9]/g, "").length;
    const importantBonus = isImportantContentWord(w.text) ? 10 : 0;
    const midPositionBonus = i >= 2 && i <= 4 ? 1 : 0;
    const score = importantBonus + cleanLen + midPositionBonus;
    if (score > bestScore) {
      bestScore = score;
      midIdx = i;
    }
  }
  if (midIdx < 0) midIdx = 2;

  // Top cluster = [0 .. midIdx - 1]
  let fullTopMicro: TimedWord[] = [];
  let fullRight: TimedWord | null = null;
  if (midIdx === 2) {
    fullTopMicro = [chunkWords[1]];
  } else if (midIdx >= 3) {
    const candidateRight = chunkWords[midIdx - 1];
    if (isImportantContentWord(candidateRight.text)) {
      fullRight = candidateRight;
      fullTopMicro = chunkWords.slice(1, midIdx - 1);
    } else {
      fullTopMicro = chunkWords.slice(1, midIdx);
    }
  }

  const fullMidAccent = chunkWords[midIdx] ?? null;
  const afterMid = chunkWords.slice(midIdx + 1);

  let fullMidTail: TimedWord | null = null;
  let fullBottomHero: TimedWord | null = null;
  let fullBottomVertical: TimedWord | null = null;
  let fullBottomMicro: TimedWord[] = [];

  if (afterMid.length === 1 && !isImportantContentWord(afterMid[0].text)) {
    fullMidTail = afterMid[0];
  } else if (afterMid.length >= 1) {
    fullBottomHero = afterMid[0];
    const tail = afterMid.slice(1);
    if (tail.length >= 2 && tail[0].text.length <= 5) {
      fullBottomVertical = tail[0];
      fullBottomMicro = tail.slice(1);
    } else {
      fullBottomMicro = tail;
    }
  }

  const visRight = isShown(fullRight) ? fullRight : null;
  const visMid = isShown(fullMidAccent) ? fullMidAccent : null;
  const visMidTail = isShown(fullMidTail) ? fullMidTail : null;
  const visBottomHero = isShown(fullBottomHero) ? fullBottomHero : null;
  const visBottomVertical = isShown(fullBottomVertical) ? fullBottomVertical : null;
  const visBottomMicro = fullBottomMicro.filter(isShown);

  const cameraTier: 0 | 1 | 2 = visBottomHero ? 2 : visMid || visRight ? 1 : 0;

  return {
    topHero: leadHero,
    topMicro: fullTopMicro.filter(isShown),
    topRightHero: visRight,
    midAccent: visMid,
    midTail: visMidTail,
    bottomHero: visBottomHero,
    bottomVertical: visBottomVertical,
    bottomMicro: visBottomMicro,
    cameraTier,
    latestArrivalElapsedMs,
  };
}

/**
 * Generates "flowers only" Type Garden botanical bouquets anchored cleanly at all four
 * screen diagonal corners (`0=TopLeft`, `1=TopRight`, `2=BottomRight`, `3=BottomLeft`).
 * All element coordinates live in local corner space centered around `(0, 0)` with
 * growth axis `+X` (`angle 0`) aimed inward along the screen diagonal.
 */
export function buildCornerGardenPlan(seed = 2026, density = 1): CornerGardenPlan {
  const clusters: CornerCluster[] = [];
  const d = Math.max(0.55, Math.min(1.25, density));

  for (let cornerIdx = 0; cornerIdx < 4; cornerIdx++) {
    const cSeed = (seed ^ Math.imul(cornerIdx + 1, 73856093)) >>> 0;
    const r = tgRng(cSeed);
    const isPrimaryDiag = cornerIdx === 0 || cornerIdx === 2;
    const p = makeWordParams(cSeed, d * (isPrimaryDiag ? 1.06 : 0.92));
    p.roseP = isPrimaryDiag ? 0.74 : 0.62;
    p.big = isPrimaryDiag ? 1.18 : 0.95;
    p.w = 0.85;

    let kid = cornerIdx * 2000 + 1;
    const nid = () => kid++;
    const elements: GardenEl[] = [];
    const pulseElements: GardenEl[] = [];

    // Keep roses fanned inward along diagonal so petals bloom cleanly inside viewport bounds
    const stemSpecs: Array<{
      base: Pt;
      dir: number;
      len: number;
      d0: number;
      tip: "rose" | "curl" | "fan" | "leaf";
    }> = isPrimaryDiag
      ? [
          {
            base: [0.08, 0.0],
            dir: (r() - 0.5) * 0.16,
            len: 0.96 + r() * 0.22,
            d0: cornerIdx * 70,
            tip: "rose",
          },
          {
            base: [0.10, 0.05],
            dir: 0.24 + (r() - 0.5) * 0.14,
            len: 0.76 + r() * 0.20,
            d0: 110 + cornerIdx * 70,
            tip: "rose",
          },
          {
            base: [0.10, -0.05],
            dir: -0.25 + (r() - 0.5) * 0.14,
            len: 0.72 + r() * 0.20,
            d0: 165 + cornerIdx * 70,
            tip: "rose",
          },
          {
            base: [0.06, 0.02],
            dir: (r() < 0.5 ? 1 : -1) * (0.36 + r() * 0.10),
            len: 0.58 + r() * 0.16,
            d0: 215 + cornerIdx * 70,
            tip: "curl",
          },
        ]
      : [
          {
            base: [0.08, 0.0],
            dir: (r() - 0.5) * 0.16,
            len: 0.84 + r() * 0.20,
            d0: 60 + cornerIdx * 60,
            tip: "rose",
          },
          {
            base: [0.09, 0.05],
            dir: 0.26 + (r() - 0.5) * 0.14,
            len: 0.66 + r() * 0.16,
            d0: 150 + cornerIdx * 60,
            tip: "rose",
          },
          {
            base: [0.09, -0.05],
            dir: -0.28 + (r() - 0.5) * 0.12,
            len: 0.58 + r() * 0.16,
            d0: 210 + cornerIdx * 60,
            tip: r() < 0.55 ? "fan" : "curl",
          },
        ];

    for (const sp of stemSpecs) {
      growBranch(r, elements, nid, p, {
        base: sp.base,
        dir: sp.dir,
        len: sp.len,
        d0: sp.d0,
        tip: sp.tip,
      });
    }

    // Secondary lyrical accent buds that blossom gently inward along each verse change
    let pid = cornerIdx * 2000 + 900;
    const pnId = () => pid++;
    const pr = tgRng(cSeed ^ 0x51a7b3);
    growBranch(pr, pulseElements, pnId, p, {
      base: [0.06, (pr() - 0.5) * 0.1],
      dir: (pr() - 0.5) * 0.5,
      len: (isPrimaryDiag ? 0.68 : 0.56) + pr() * 0.18,
      d0: 30,
      depth: 1,
      tip: "rose",
    });

    clusters.push({
      cornerIndex: cornerIdx as 0 | 1 | 2 | 3,
      seed: cSeed,
      elements,
      pulseElements,
    });
  }

  return { seed, clusters };
}

/**
 * Paints the 4-corner Type Garden rose & vine bouquets oriented directly along the
 * viewport diagonals at native display cadence (`60fps`).
 */
export function paintCornerGarden(
  g: CanvasRenderingContext2D,
  plan: CornerGardenPlan,
  opts: PaintCornerGardenOptions
): void {
  const S = opts.unitScale;
  if (S <= 2 || opts.width <= 4 || opts.height <= 4) return;

  const age = Math.max(0, opts.ageMs);
  const pulseAge = Math.max(0, opts.pulseAgeMs);
  const f120 = opts.reducedMotion ? 0 : Math.floor(opts.clockMs / 120);
  const boilAmp = opts.reducedMotion ? 0 : Math.max(0.42, S * 0.0055);
  const swayT = opts.reducedMotion ? 0 : opts.clockMs / 1000;
  const beat = opts.reducedMotion ? 0 : Math.max(0, Math.min(1, opts.beatPulse ?? 0));
  const bloomScale = 1 + beat * 0.075;

  // Blend true rectangle corner diagonal with 45deg so both ultra-wide desktops and tall phones look balanced
  const rectDiag = opts.diagAngleOverride ?? Math.atan2(opts.height, opts.width);
  const diagAngle =
    opts.diagAngleOverride != null
      ? opts.diagAngleOverride
      : rectDiag * 0.5 + Math.PI * 0.25 * 0.5;
  const useVertexSway = !opts.reducedMotion && !opts.skipSway;

  const cornerOrigins: Array<{ ox: number; oy: number; baseRot: number }> = [
    { ox: -2, oy: -2, baseRot: diagAngle }, // Top-Left -> SE
    { ox: opts.width + 2, oy: -2, baseRot: Math.PI - diagAngle }, // Top-Right -> SW
    { ox: opts.width + 2, oy: opts.height + 2, baseRot: -Math.PI + diagAngle }, // Bottom-Right -> NW
    { ox: -2, oy: opts.height + 2, baseRot: -diagAngle }, // Bottom-Left -> NE
  ];

  const transformCornerPt = (
    cluster: CornerCluster,
    ox: number,
    oy: number,
    cosR: number,
    sinR: number,
    lx: number,
    ly: number
  ): Pt => {
    const dist = Math.hypot(lx, ly) / S;
    let sx = lx;
    let sy = ly;
    if (useVertexSway) {
      // Gentle breeze perpendicular & radial along the corner vines + musical beat lift
      const breeze =
        Math.sin(swayT * 1.25 + cluster.cornerIndex * 1.55 + dist * 0.9) *
          (0.022 + beat * 0.02) +
        Math.cos(swayT * 0.72 + cluster.cornerIndex * 2.1) * 0.011;
      sy += S * breeze * dist;
      sx += S * Math.cos(swayT * 1.05 + cluster.cornerIndex) * 0.009 * dist;
    }
    return [ox + sx * cosR - sy * sinR, oy + sx * sinR + sy * cosR];
  };

  for (const cluster of plan.clusters) {
    const spec = cornerOrigins[cluster.cornerIndex];
    const cosR = Math.cos(spec.baseRot);
    const sinR = Math.sin(spec.baseRot);

    const drawList = (list: GardenEl[], elAge: number, layer: 0 | 1) => {
      for (const e of list) {
        if (e.t === "stem") {
          const j = tgJit(e.id, f120, boilAmp);
          const P = e.pts.map((pt) =>
            transformCornerPt(cluster, spec.ox, spec.oy, cosR, sinR, pt[0] * S + j[0], pt[1] * S + j[1])
          );
          renderStemPrimitive(g, e, P, elAge, layer, S, opts.pal.stem);
        } else if (e.layer === layer) {
          const j = tgJit(e.id, f120, boilAmp);
          const p = transformCornerPt(
            cluster,
            spec.ox,
            spec.oy,
            cosR,
            sinR,
            e.x * S + j[0],
            e.y * S + j[1]
          );
          const rotW = !useVertexSway
            ? 0
            : Math.sin(swayT * 1.45 + e.id * 0.7) * 0.075;
          // Rotate local leaf/rose orientation into diagonal screen frame
          const worldAngle = e.t === "leaf" ? e.a + spec.baseRot : e.rot + spec.baseRot;
          const oriented: LeafEl | RoseEl =
            e.t === "leaf" ? { ...e, a: worldAngle } : { ...e, rot: worldAngle };
          renderBotanicalTipPrimitive(
            g,
            oriented,
            p[0],
            p[1],
            j[2],
            rotW,
            elAge,
            S,
            opts.pal,
            bloomScale
          );
        }
      }
    };

    drawList(cluster.elements, age, 0);
    drawList(cluster.pulseElements, pulseAge, 0);
    drawList(cluster.elements, age, 1);
    drawList(cluster.pulseElements, pulseAge, 1);
  }
}
