import React from "react";
import { resolveFontFamily } from "../data/stylesCatalog";
import {
  AudioFeatures,
  LyricsDocument,
  LyricStyleId,
  PaletteTokens,
  UserPreferences,
} from "../types/aurora";
import {
  ActiveLyricFrame,
  LiveClockAnchor,
  TimedWord,
  chunkPhraseWords,
  computeActiveFrame,
  computeWordPacedCharCount,
  formatCodePhrase,
} from "../utils/wordSync";
import {
  KeywordIconBadge,
  matchKeywordIcon,
} from "../utils/keywordIcons";
import { FisheyeDrumStage } from "./FisheyeDrumStage";
import { GlyphDrumStage } from "./GlyphDrumStage";
import { ShipWallStage } from "./ShipWallStage";
import { VerciVisualStage } from "./VerciVisualStage";
import { CornerBloomOverlay } from "./CornerBloomOverlay";
import { SmoothLegacyStage } from "./SmoothLegacyStage";
import { ConstellationStage } from "./ConstellationStage";
import { FloralStage } from "./FloralStage";
import { NativeDesignStage } from "./NativeDesignStage";

interface RendererProps {
  styleId: LyricStyleId;
  doc: LyricsDocument;
  positionMs: number;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  mode: "hero" | "card" | "overlay";
  reducedMotion?: boolean;
  autoPlayDemo?: boolean;
  isPlaying?: boolean;
  playbackRate?: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

function getEffectiveColors(prefs: UserPreferences, palette: PaletteTokens) {
  if (prefs.matchAlbumCover) {
    return {
      text: "#ffffff",
      highlightBg: "#ffffff",
      highlightText: "#090d14",
      secondary: "rgba(255, 255, 255, 0.56)",
      glow: palette.glow || "#6892d5",
    };
  }
  return {
    text: prefs.lyricTextColor || "#ffffff",
    highlightBg: prefs.lyricHighlightColor || "#ffffff",
    highlightText: "#090d14",
    secondary: prefs.lyricSecondaryColor || "#9ca3af",
    glow: prefs.lyricHighlightColor || "#6892d5",
  };
}

const BLOOM_STOP_WORDS = new Set([
  "the", "a", "an", "in", "on", "of", "to", "is", "am", "are", "was", "were",
  "my", "your", "our", "his", "her", "its", "their", "with", "and", "or", "but",
  "for", "at", "by", "so", "it", "i", "we", "you", "me", "us", "be", "do", "go",
  "no", "up", "as", "if", "over", "under", "into", "from", "that", "this", "till",
  "just", "like", "can", "will", "all", "not", "out", "off", "now", "when", "then",
  "than", "beneath", "through", "across", "around", "down",
]);

function selectBloomMainWordIndices(fullFormatted: string): Set<number> {
  const idents = fullFormatted
    .split(/([.();])/)
    .filter((tok) => tok && tok !== "." && tok !== "(" && tok !== ")" && tok !== ";");

  const selected = new Set<number>();
  if (idents.length === 0) return selected;

  const targetCount = idents.length >= 4 ? 2 : 1;
  const scored = idents
    .map((tok, idx) => {
      const clean = tok.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!clean) return { idx, score: -1 };
      const isIconWord = Boolean(matchKeywordIcon(clean));
      const isStop = BLOOM_STOP_WORDS.has(clean);
      if (isIconWord) {
        return { idx, score: 100 + clean.length };
      }
      if (!isStop && clean.length >= 4) {
        return { idx, score: 20 + clean.length };
      }
      return { idx, score: isStop ? 1 : 5 + clean.length };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  for (const entry of scored) {
    if (selected.size >= targetCount) break;
    // Prefer alternating white & lavender spacing when picking a second main word
    if (selected.size === 1) {
      const existing = [...selected][0];
      if (Math.abs(entry.idx - existing) === 1 && scored.some((c) => !selected.has(c.idx) && Math.abs(c.idx - existing) > 1 && c.score >= 20)) {
        continue;
      }
    }
    selected.add(entry.idx);
  }

  return selected;
}

function renderSyntaxTokens(
  typed: string,
  accentFirst = false,
  accentIndices?: Set<number>
): React.ReactNode {
  const parts = typed.split(/([.();])/);
  let identIdx = 0;
  return parts.map((tok, i) => {
    if (!tok) return null;
    if (tok === "." || tok === "(" || tok === ")" || tok === ";") {
      return (
        <span key={i} className="code-punct-token">
          {tok}
        </span>
      );
    }
    const isHighlighted = accentIndices
      ? accentIndices.has(identIdx)
      : accentFirst && identIdx === 0;
    identIdx += 1;
    return (
      <span
        key={i}
        className={isHighlighted ? "code-kw-token" : "code-ident-token"}
      >
        {tok}
      </span>
    );
  });
}

function renderLineWordsList(words: TimedWord[]): string {
  return words.map((w) => w.text).join(" ");
}

export const LyricStyleRenderer: React.FC<RendererProps> = React.memo(({
  styleId,
  doc,
  positionMs,
  preferences,
  palette,
  audioFeatures,
  mode,
  reducedMotion = false,
  autoPlayDemo = false,
  isPlaying = true,
  playbackRate = 1,
  clockAnchorRef,
  audioFeaturesRef,
}) => {
  const colors = getEffectiveColors(preferences, palette);
  const fontFamily = resolveFontFamily(preferences.lyricFont);
  const sizeScale =
    mode === "card" ? 0.5 : (preferences.lyricSizePercent || 100) / 100;
  const staticCard = mode === "card" && !autoPlayDemo;

  if (doc.kind === "Plain" && doc.plainParagraphs.length > 0 && doc.lines.length === 0) {
    return (
      <div
        className={`lyric-stage lyric-plain mode-${mode}`}
        style={{ fontFamily, color: colors.text }}
      >
        <div className="plain-lyrics-scroll">
          {doc.plainParagraphs.slice(0, mode === "card" ? 3 : 8).map((line, i) => (
            <p key={i} style={{ fontSize: `${1.25 * sizeScale}rem` }}>
              {line}
            </p>
          ))}
        </div>
      </div>
    );
  }

  // 1. SHIP (Words land one by one on a 3D drifting wall + snug paper cutout tape)
  if (styleId === "ship") {
    return (
      <ShipWallStage
        doc={doc}
        positionMs={positionMs}
        preferences={preferences}
        palette={palette}
        audioFeatures={audioFeatures}
        mode={mode}
        reducedMotion={reducedMotion}
        autoPlayDemo={autoPlayDemo}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        clockAnchorRef={clockAnchorRef}
        audioFeaturesRef={audioFeaturesRef}
      />
    );
  }

  // 2. WHOOPY (id: "fisheye" — 3-word spherical bulging lens drum + live icons & cutout strip)
  if (styleId === "fisheye") {
    return (
      <FisheyeDrumStage
        doc={doc}
        positionMs={positionMs}
        preferences={preferences}
        palette={palette}
        audioFeatures={audioFeatures}
        mode={mode}
        withIcons
        reducedMotion={reducedMotion}
        autoPlayDemo={autoPlayDemo}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        clockAnchorRef={clockAnchorRef}
        audioFeaturesRef={audioFeaturesRef}
      />
    );
  }

  // 3. GLYPH (id: "visual" — Dedicated iconless 3-word spherical lens drum)
  if (styleId === "visual") {
    return (
      <GlyphDrumStage
        doc={doc}
        positionMs={positionMs}
        preferences={preferences}
        palette={palette}
        audioFeatures={audioFeatures}
        mode={mode}
        reducedMotion={reducedMotion}
        autoPlayDemo={autoPlayDemo}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        clockAnchorRef={clockAnchorRef}
        audioFeaturesRef={audioFeaturesRef}
      />
    );
  }

  // 4. FISHEYE VISUAL (id: "fisheye_visual" — Replicated Verci "Visual" stacked icons & dissolving paper cutout)
  if (styleId === "fisheye_visual") {
    return (
      <VerciVisualStage
        doc={doc}
        positionMs={positionMs}
        preferences={preferences}
        palette={palette}
        audioFeatures={audioFeatures}
        mode={mode}
        reducedMotion={reducedMotion}
        autoPlayDemo={autoPlayDemo}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        clockAnchorRef={clockAnchorRef}
        audioFeaturesRef={audioFeaturesRef}
      />
    );
  }

  // 9. CONSTELLATION (VSync Canvas2D astral comet paths + telescope camera + orbital nodes)
  if (styleId === "constellation") {
    return (
      <ConstellationStage
        doc={doc}
        positionMs={positionMs}
        preferences={preferences}
        palette={palette}
        audioFeatures={audioFeatures}
        mode={mode}
        reducedMotion={reducedMotion}
        autoPlayDemo={autoPlayDemo}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        clockAnchorRef={clockAnchorRef}
        audioFeaturesRef={audioFeaturesRef}
      />
    );
  }

  // 7. FLORAL (id: "branches") — Dedicated VSync compositor & cached botanical stage for Hero/Overlay/Card
  if (styleId === "branches") {
    return (
      <FloralStage
        doc={doc}
        positionMs={positionMs}
        preferences={preferences}
        palette={palette}
        audioFeatures={audioFeatures}
        mode={mode}
        reducedMotion={reducedMotion}
        autoPlayDemo={autoPlayDemo}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        clockAnchorRef={clockAnchorRef}
        audioFeaturesRef={audioFeaturesRef}
      />
    );
  }

  // 10. NATIVE DESIGN (id: "native_design") — Dedicated deterministic Verci message-thread stage
  if (styleId === "native_design") {
    return (
      <NativeDesignStage
        doc={doc}
        positionMs={positionMs}
        preferences={preferences}
        palette={palette}
        audioFeatures={audioFeatures}
        mode={mode}
        reducedMotion={reducedMotion}
        autoPlayDemo={autoPlayDemo}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        clockAnchorRef={clockAnchorRef}
        audioFeaturesRef={audioFeaturesRef}
      />
    );
  }

  const renderLegacyFrame = (
    _renderPosMs: number,
    frame: ActiveLyricFrame,
    smoothAudio: AudioFeatures
  ): React.ReactNode => {
    const prevLine = frame.prevLines[frame.prevLines.length - 1] ?? null;
    const lineKey = frame.line?.id ?? `line-${frame.lineIndex}`;
    const pulseBoost =
      smoothAudio.active && !reducedMotion ? 1 + smoothAudio.beatPulse * 0.08 : 1;

  const renderCodestyleStage = (withIcons: boolean, extraClass = "") => {
    const chunk = chunkPhraseWords(frame.words, frame.activeWordIndex, 4, 26);
    const variant = (frame.lineIndex + chunk.chunkIndex) % 2;
    const fullFormatted = formatCodePhrase(renderLineWordsList(chunk.words), variant);
    const revealCount =
      staticCard
        ? Math.max(2, Math.min(fullFormatted.length, Math.ceil(fullFormatted.length * 0.72)))
        : computeWordPacedCharCount(chunk.words, fullFormatted);
    const typedText = fullFormatted.slice(0, revealCount);
    const activeIconWord =
      chunk.words.find((w) => matchKeywordIcon(w.text))?.text ?? chunk.words[0]?.text ?? "";

    const ghostLines: Array<{ key: string; text: string }> = [];
    if (chunk.prevWords.length > 0) {
      if (prevLine) {
        ghostLines.push({
          key: `${prevLine.id}-prev`,
          text: formatCodePhrase(prevLine.text, frame.lineIndex + 1),
        });
      }
      ghostLines.push({
        key: `${lineKey}-prevchunk-${chunk.chunkIndex}`,
        text: formatCodePhrase(renderLineWordsList(chunk.prevWords), variant + 1),
      });
    } else {
      frame.prevLines.slice(-2).forEach((pl, i) => {
        ghostLines.push({
          key: pl.id,
          text: formatCodePhrase(pl.text, frame.lineIndex + i + 1),
        });
      });
    }

    const isBloomDualTone = extraClass === "is-bloom-code";
    const liveAccentSet = isBloomDualTone
      ? selectBloomMainWordIndices(fullFormatted)
      : undefined;

    return (
      <div
        aria-label={frame.line?.text ?? ""}
        className={`lyric-stage style-codestyle mode-${mode} ${extraClass}`.trim()}
        style={{
          transform: `perspective(800px) rotate(-1.5deg) scale(${pulseBoost})`,
        }}
      >
        <div className="code-floating-stack" aria-hidden="true">
          {ghostLines.slice(-2).map((gl, idx, arr) => {
            const depth = arr.length - idx;
            return (
              <div
                key={gl.key}
                className={`code-ghost-line depth-${depth}`}
                style={{ fontSize: `${(depth === 2 ? 1.06 : 1.32) * sizeScale}rem` }}
              >
                {renderSyntaxTokens(
                  gl.text,
                  withIcons,
                  isBloomDualTone ? selectBloomMainWordIndices(gl.text) : undefined
                )}
              </div>
            );
          })}
          <div
            key={`${lineKey}-code-${chunk.chunkIndex}`}
            className="code-live-line"
            style={{ fontSize: `${(mode === "card" ? 1.45 : 1.9) * sizeScale}rem` }}
          >
            {withIcons && activeIconWord && (
              <span className="code-prefix-icon">
                <KeywordIconBadge
                  word={activeIconWord}
                  active
                  size={Math.round((mode === "card" ? 1.45 : 1.9) * 16 * sizeScale)}
                />
                {chunk.chunkIndex % 2 === 1 && <span className="code-comment-slash">//</span>}
              </span>
            )}
            <span className="code-typed-span">
              {renderSyntaxTokens(typedText, false, liveAccentSet)}
            </span>
            <span className={`code-red-block ${reducedMotion || staticCard ? "static" : ""}`} />
          </div>
        </div>
      </div>
    );
  };

  // 5 & 6. CODESTYLE & CODESTYLE VISUAL (Word-paced smooth typing + blurred upward drift + glowing red cursor)
  if (styleId === "codestyle" || styleId === "codestyle_visual") {
    return renderCodestyleStage(styleId === "codestyle_visual");
  }

  // 8. BLOOM (id: "web" — 2-corner floral borders at Bottom-Left & Top-Right + codestyle_visual lyrics)
  const codeVisualStage = renderCodestyleStage(true, "is-bloom-code");
  if (mode === "overlay") {
    // Full-screen left-bottom & top-right flowers render on the Border window along the device bezel
    return codeVisualStage;
  }
  return (
    <>
      <CornerBloomOverlay
        mode={mode}
        reducedMotion={reducedMotion}
        beatPulse={smoothAudio.active ? smoothAudio.beatPulse : 0}
      />
      {codeVisualStage}
    </>
  );
  };

  if (staticCard) {
    const cardFrame = computeActiveFrame(doc, positionMs);
    if (cardFrame.isIntro || cardFrame.isInstrumentalGap) {
      return null;
    }
    return renderLegacyFrame(positionMs, cardFrame, audioFeatures);
  }

  return (
    <SmoothLegacyStage
      styleId={styleId}
      doc={doc}
      positionMs={positionMs}
      audioFeatures={audioFeatures}
      audioFeaturesRef={audioFeaturesRef}
      mode={mode}
      reducedMotion={reducedMotion}
      autoPlayDemo={autoPlayDemo}
      isPlaying={isPlaying}
      playbackRate={playbackRate}
      clockAnchorRef={clockAnchorRef}
      renderFrame={renderLegacyFrame}
    />
  );
});
