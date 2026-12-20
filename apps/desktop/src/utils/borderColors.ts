import { PaletteTokens, UserPreferences } from "../types/aurora";

export interface SakuraBorderPreset {
  id: string;
  label: string;
  c1: string;
  c2: string;
}

export const SAKURA_BORDER_PRESETS: readonly SakuraBorderPreset[] = [
  {
    id: "amethyst-silk",
    label: "Amethyst Silk",
    c1: "#a78bfa",
    c2: "#f3d9a4",
  },
  {
    id: "iris-periwinkle",
    label: "Iris Periwinkle",
    c1: "#818cf8",
    c2: "#c4b5fd",
  },
  {
    id: "royal-orchid",
    label: "Royal Orchid",
    c1: "#c084fc",
    c2: "#7c3aed",
  },
  {
    id: "champagne-dusk",
    label: "Champagne Dusk",
    c1: "#f3d9a4",
    c2: "#9333ea",
  },
] as const;

export function findMatchingSakuraPreset(c1: string, c2: string): SakuraBorderPreset | null {
  const n1 = c1.trim().toLowerCase();
  const n2 = c2.trim().toLowerCase();
  return (
    SAKURA_BORDER_PRESETS.find(
      (p) => p.c1.toLowerCase() === n1 && p.c2.toLowerCase() === n2
    ) ?? null
  );
}

/**
 * Resolves the border glow primary/secondary colors.
 * For Bloom (`lyricStyle === "web"`), album auto-colors are strictly disabled and
 * border glow colors are locked exclusively to curated Sakura-complementing hues.
 */
export function resolveBorderGlowColors(
  prefs: Pick<
    UserPreferences,
    | "lyricStyle"
    | "borderAutoColors"
    | "borderTwoColors"
    | "borderInvertColors"
    | "borderColor1"
    | "borderColor2"
  >,
  palette: Pick<PaletteTokens, "glow" | "accent">
): { c1: string; c2: string; isSakuraLocked: boolean; activeSakuraPreset: SakuraBorderPreset | null } {
  const isSakuraLocked = prefs.lyricStyle === "web";

  let c1: string;
  let c2: string;
  let activeSakuraPreset: SakuraBorderPreset | null = null;

  if (isSakuraLocked) {
    activeSakuraPreset =
      findMatchingSakuraPreset(prefs.borderColor1, prefs.borderColor2) ??
      SAKURA_BORDER_PRESETS[0];
    c1 = activeSakuraPreset.c1;
    c2 = prefs.borderTwoColors ? activeSakuraPreset.c2 : activeSakuraPreset.c1;
  } else {
    c1 = prefs.borderAutoColors ? palette.glow || "#f43f5e" : prefs.borderColor1;
    c2 = prefs.borderAutoColors
      ? palette.accent || "#f59e0b"
      : prefs.borderTwoColors
      ? prefs.borderColor2
      : prefs.borderColor1;
  }

  if (prefs.borderInvertColors) {
    [c1, c2] = [c2, c1];
  }

  return { c1, c2, isSakuraLocked, activeSakuraPreset };
}
