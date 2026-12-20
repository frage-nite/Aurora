import { PaletteTokens, UserPreferences } from "../types/aurora";

export interface SakuraBorderPreset {
  id: string;
  label: string;
  c1: string;
  c2: string;
}

export const SAKURA_BORDER_PRESETS: readonly SakuraBorderPreset[] = [
  {
    id: "lavender-sage",
    label: "Lavender Sage",
    c1: "#c4b5fd",
    c2: "#9fb8a0",
  },
  {
    id: "lilac-plum",
    label: "Lilac Plum",
    c1: "#a855f7",
    c2: "#e9d5ff",
  },
  {
    id: "garden-rose",
    label: "Garden Rose",
    c1: "#b794f4",
    c2: "#7e57c2",
  },
  {
    id: "mist-violet",
    label: "Mist Violet",
    c1: "#d8b4fe",
    c2: "#86a789",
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
