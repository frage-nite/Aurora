import { LyricsDocument, LyricStyleId } from "../types/aurora";

export interface StyleDefinition {
  id: LyricStyleId;
  category: "Kinetic type" | "Motion scenes" | "Phone screens";
  name: string;
  description: string;
  heroGradient: string;
  cardGradient: string;
  accentHex: string;
  demoLines: string[];
}

export const STYLES_CATALOG: StyleDefinition[] = [
  {
    id: "ship",
    category: "Kinetic type",
    name: "Drift",
    description: "Words land one by one on a wall that drifts in 3D.",
    heroGradient:
      "radial-gradient(circle at 82% 58%, rgba(206, 118, 54, 0.58) 0%, transparent 46%), radial-gradient(circle at 38% 36%, rgba(26, 94, 134, 0.85) 0%, #091c2b 62%, #050a11 100%)",
    cardGradient:
      "radial-gradient(circle at 90% 82%, rgba(224, 128, 60, 0.72) 0%, transparent 52%), linear-gradient(135deg, #0d2b40 0%, #1b4b69 52%, #183244 100%)",
    accentHex: "#ffffff",
    demoLines: [
      "Every clock in the city slows down",
      "Streetlights hum when you walk in",
      "Dance with me till the morning sun",
    ],
  },
  {
    id: "fisheye",
    category: "Kinetic type",
    name: "Whoopy",
    description:
      "A tight stack of three words, bulging through a lens with live icons.",
    heroGradient:
      "radial-gradient(circle at 84% 52%, rgba(224, 114, 98, 0.52) 0%, transparent 48%), radial-gradient(circle at 34% 38%, rgba(114, 34, 116, 0.88) 0%, #2b0f37 64%, #0d0614 100%)",
    cardGradient:
      "radial-gradient(circle at 86% 68%, rgba(235, 126, 100, 0.65) 0%, transparent 52%), linear-gradient(135deg, #4b154e 0%, #7d2c68 58%, #3c183c 100%)",
    accentHex: "#ffffff",
    demoLines: [
      "Hold my heart like a paper plane",
      "Sing it loud so the moon can hear",
      "Every road runs dry under the sun",
      "Somebody told me I was out of my mind",
      "Said they could tell just look in my eyes",
      "Late nights chasing every spark in the dark",
    ],
  },
  {
    id: "visual",
    category: "Kinetic type",
    name: "Glyph",
    description:
      "A tight stack of three words, bulging smoothly through a lens without icons.",
    heroGradient:
      "radial-gradient(circle at 86% 52%, rgba(232, 122, 102, 0.54) 0%, transparent 46%), radial-gradient(circle at 36% 42%, rgba(132, 26, 92, 0.88) 0%, #340b38 64%, #0d0410 100%)",
    cardGradient:
      "radial-gradient(circle at 88% 66%, rgba(236, 126, 104, 0.72) 0%, transparent 50%), linear-gradient(135deg, #4b1248 0%, #86295d 56%, #4d193b 100%)",
    accentHex: "#ffffff",
    demoLines: [
      "I keep your name like a lucky coin",
      "Dance with me till the morning sun",
      "Every road runs dry under the sun",
    ],
  },
  {
    id: "fisheye_visual",
    category: "Kinetic type",
    name: "Fisheye Visual",
    description: "A centered stack, with an icon for every word that has one.",
    heroGradient:
      "radial-gradient(circle at 86% 50%, rgba(224, 198, 92, 0.56) 0%, transparent 45%), radial-gradient(circle at 30% 42%, rgba(16, 118, 94, 0.92) 0%, #053e38 62%, #021210 100%)",
    cardGradient:
      "radial-gradient(circle at 88% 66%, rgba(226, 202, 96, 0.72) 0%, transparent 48%), linear-gradient(135deg, #043e38 0%, #0f6b56 54%, #154f40 100%)",
    accentHex: "#d8df84",
    demoLines: [
      "Gold on the water, fire in the sky",
      "Call till the morning sun",
      "Is it you I hear in the rain?",
    ],
  },
  {
    id: "codestyle",
    category: "Motion scenes",
    name: "Codestyle",
    description: "The lyric typed out as code, under a blinking red cursor.",
    heroGradient:
      "radial-gradient(circle at 86% 62%, rgba(188, 72, 46, 0.58) 0%, transparent 46%), radial-gradient(circle at 32% 40%, rgba(30, 52, 82, 0.9) 0%, #101928 62%, #06090e 100%)",
    cardGradient:
      "radial-gradient(circle at 88% 78%, rgba(196, 74, 44, 0.72) 0%, transparent 48%), linear-gradient(135deg, #121c2c 0%, #1f2e45 56%, #24191e 100%)",
    accentHex: "#ef4444",
    demoLines: [
      "we.could.drive",
      "till.the(road)",
      "runs.dry.tonight",
    ],
  },
  {
    id: "codestyle_visual",
    category: "Motion scenes",
    name: "Codestyle Visual",
    description: "Typed code fragments paired with luminous inline symbols.",
    heroGradient:
      "radial-gradient(circle at 84% 58%, rgba(74, 126, 212, 0.52) 0%, transparent 46%), radial-gradient(circle at 36% 42%, rgba(124, 52, 122, 0.88) 0%, #2a1632 62%, #0e0814 100%)",
    cardGradient:
      "radial-gradient(circle at 88% 68%, rgba(76, 134, 214, 0.65) 0%, transparent 48%), linear-gradient(135deg, #4b204d 0%, #6f3375 56%, #2b294f 100%)",
    accentHex: "#fb7185",
    demoLines: [
      "till(the) // morning",
      "moon.glow(fire, waves)",
      "return heart.sync(stars)",
    ],
  },
  {
    id: "branches",
    category: "Motion scenes",
    name: "Floral",
    description:
      "Starting & key words bloom with woven stems and roses around clean stacked lyrics.",
    heroGradient:
      "radial-gradient(circle at 86% 58%, rgba(132, 208, 156, 0.48) 0%, transparent 45%), radial-gradient(circle at 35% 42%, rgba(22, 88, 56, 0.9) 0%, #0b3322 62%, #05140e 100%)",
    cardGradient:
      "radial-gradient(circle at 90% 62%, rgba(138, 212, 162, 0.56) 0%, transparent 50%), linear-gradient(135deg, #0e4229 0%, #1c603f 56%, #0d3221 100%)",
    accentHex: "#6ee7b7",
    demoLines: [
      "It is you I see",
      "Roots wake beneath silver wind",
      "Golden morning blooms in time",
    ],
  },
  {
    id: "web",
    category: "Motion scenes",
    name: "Bloom",
    description:
      "Watercolor lavender roses and sage foliage frame the bottom-left and top-right screen borders around codestyle visual lyrics.",
    heroGradient:
      "radial-gradient(circle at 88% 12%, rgba(168, 85, 247, 0.28) 0%, rgba(159, 184, 160, 0.14) 28%, transparent 50%), radial-gradient(circle at 12% 88%, rgba(196, 181, 253, 0.26) 0%, rgba(134, 167, 137, 0.14) 26%, transparent 48%), radial-gradient(circle at 50% 46%, #1f172b 0%, #110d1b 64%, #07060c 100%)",
    cardGradient:
      "radial-gradient(circle at 88% 16%, rgba(196, 181, 253, 0.36) 0%, transparent 50%), radial-gradient(circle at 14% 84%, rgba(159, 184, 160, 0.26) 0%, rgba(168, 85, 247, 0.26) 28%, transparent 52%), linear-gradient(135deg, #1b1426 0%, #2a1d3a 56%, #161d1c 100%)",
    accentHex: "#c4b5fd",
    demoLines: [
      "moonlight glow in summer rain",
      "hold your heart beneath the stars",
      "morning fire over ocean night",
    ],
  },
  {
    id: "constellation",
    category: "Motion scenes",
    name: "Constellation",
    description:
      "Spherical purple-and-white CRT fisheye lyrics on the left paired with a transparent animated Sony FX 60 cassette player on the right.",
    heroGradient:
      "radial-gradient(circle at 28% 46%, rgba(138, 92, 246, 0.24) 0%, rgba(44, 34, 96, 0.56) 36%, transparent 62%), radial-gradient(circle at 74% 50%, rgba(158, 197, 255, 0.20) 0%, rgba(60, 80, 140, 0.26) 32%, transparent 58%), radial-gradient(circle at 50% 50%, #101228 0%, #090b18 66%, #04050c 100%)",
    cardGradient:
      "radial-gradient(circle at 28% 50%, rgba(138, 92, 246, 0.30) 0%, transparent 52%), radial-gradient(circle at 78% 52%, rgba(158, 197, 255, 0.26) 0%, transparent 54%), linear-gradient(135deg, #0d0f24 0%, #1a1b3d 58%, #0c0e1c 100%)",
    accentHex: "#b896ff",
    demoLines: [
      "if this world were mine",
      "We could drive till the road runs dry",
      "Hold the sky till the morning shines",
    ],
  },
  {
    id: "native_design",
    category: "Phone screens",
    name: "Native Design",
    description: "The song as a message thread, a bubble for every line.",
    heroGradient:
      "radial-gradient(circle at 80% 58%, rgba(44, 114, 188, 0.54) 0%, transparent 48%), radial-gradient(circle at 35% 38%, rgba(28, 60, 104, 0.9) 0%, #0d1d34 64%, #050a12 100%)",
    cardGradient:
      "radial-gradient(circle at 82% 72%, rgba(46, 122, 202, 0.68) 0%, transparent 52%), linear-gradient(135deg, #132540 0%, #244a7a 56%, #142a46 100%)",
    accentHex: "#007aff",
    demoLines: [
      "Streetlights hum when you walk in",
      "Every clock in the city slows down",
      "I keep your name like a lucky coin",
      "Dance with me till the morning",
    ],
  },
];

export interface FontOption {
  id: string;
  label: string;
  sample: string;
  familyCss: string;
}

export const FONT_OPTIONS: FontOption[] = [
  {
    id: "Segoe UI Variable",
    label: "Segoe UI Variable",
    sample: "System Clean Sans",
    familyCss:
      '-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", "Inter", sans-serif',
  },
  {
    id: "Nunito",
    label: "Nunito",
    sample: "Rounded Geometric",
    familyCss: '"Nunito", "Segoe UI Variable", sans-serif',
  },
  {
    id: "Georgia",
    label: "Georgia",
    sample: "Classic Serif",
    familyCss: 'Georgia, "Instrument Serif", serif',
  },
  {
    id: "Arial",
    label: "Arial",
    sample: "Clean Neo-Grotesque",
    familyCss: 'Arial, Helvetica, sans-serif',
  },
  {
    id: "Mulish",
    label: "Mulish",
    sample: "Minimalist Sans",
    familyCss: '"Mulish", "Inter", sans-serif',
  },
  {
    id: "Jost",
    label: "Jost",
    sample: "Futura-inspired",
    familyCss: '"Jost", "Inter", sans-serif',
  },
  {
    id: "Bodoni Moda",
    label: "Bodoni Moda",
    sample: "High-Fashion Serif",
    familyCss: '"Bodoni Moda", Georgia, serif',
  },
  {
    id: "Fraunces",
    label: "Fraunces",
    sample: "Soft Display Serif",
    familyCss: '"Fraunces", Georgia, serif',
  },
];

export function resolveFontFamily(fontId: string): string {
  const found = FONT_OPTIONS.find((f) => f.id.toLowerCase() === fontId.toLowerCase());
  return found ? found.familyCss : FONT_OPTIONS[0].familyCss;
}

export function buildDemoDocument(styleId: LyricStyleId): LyricsDocument {
  const style = STYLES_CATALOG.find((s) => s.id === styleId) ?? STYLES_CATALOG[0];
  const lineDurMs = 3400;
  return {
    trackKey: `demo::${style.id}`,
    language: "en",
    kind: "WordSynced",
    provider: "Aurora Preview",
    attribution: null,
    retrievedAtMs: 0,
    confidence: 1,
    plainParagraphs: [],
    lines: style.demoLines.map((text, lineIdx) => {
      const startMs = lineIdx * lineDurMs;
      const endMs = startMs + lineDurMs;
      const tokens = text.split(/\s+/).filter(Boolean);
      const step = lineDurMs / Math.max(tokens.length, 1);
      return {
        id: `demo-${style.id}-${lineIdx}`,
        startMs,
        endMs,
        text,
        words: tokens.map((word, wIdx) => ({
          text: word,
          startMs: Math.round(startMs + wIdx * step),
          endMs: Math.round(startMs + (wIdx + 1) * step),
        })),
      };
    }),
  };
}
