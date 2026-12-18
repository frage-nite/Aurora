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

function renderSyntaxTokens(typed: string, accentFirst = false): React.ReactNode {
  const parts = typed.split(/([.();])/);
  let seenIdent = false;
  return parts.map((tok, i) => {
    if (!tok) return null;
    if (tok === "." || tok === "(" || tok === ")" || tok === ";") {
      return (
        <span key={i} className="code-punct-token">
          {tok}
        </span>
      );
    }
    const isFirstIdent = !seenIdent;
    seenIdent = true;
    return (
      <span
        key={i}
        className={accentFirst && isFirstIdent ? "code-kw-token" : "code-ident-token"}
      >
        {tok}
      </span>
    );
  });
}

function renderLineWordsList(words: TimedWord[]): string {
  return words.map((w) => w.text).join(" ");
}

let cachedMinuteKey = -1;
let cachedMinuteLabel = "12:00 PM";

function getCachedMinuteClock(): string {
  const minuteBucket = Math.floor(Date.now() / 60000);
  if (minuteBucket !== cachedMinuteKey) {
    cachedMinuteKey = minuteBucket;
    cachedMinuteLabel = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return cachedMinuteLabel;
}

export const LyricStyleRenderer: React.FC<RendererProps> = ({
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
                {renderSyntaxTokens(gl.text, withIcons)}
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
            <span className="code-typed-span">{renderSyntaxTokens(typedText, false)}</span>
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
  if (styleId === "web") {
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
  }

  // 10. NATIVE DESIGN (iMessage conversation thread — 3-bubble stack: incoming gray + outgoing blue bubbles with Verci spring bounce)
  const visibleThread = [...frame.prevLines.slice(-2), ...(frame.line ? [frame.line] : [])];
  if (visibleThread.length < 3 && frame.nextLines.length > 0 && !frame.line) {
    visibleThread.push(...frame.nextLines.slice(0, 3 - visibleThread.length));
  }
  const nowClock = getCachedMinuteClock();
  const isNativeStatic = reducedMotion || staticCard;

  return (
    <div
      className={`lyric-stage style-native mode-${mode} ${
        isNativeStatic ? "is-static" : ""
      }`.trim()}
    >
      <div className="imessage-thread">
        <div className="imessage-timestamp">Today {nowClock}</div>
        {visibleThread.map((item, idx) => {
          const isIncoming = idx === 0 && visibleThread.length > 1;
          const isActive = Boolean(frame.line && item.id === frame.line.id);
          const hasTail = isIncoming || isActive;

          return (
            <div
              key={item.id}
              className={`imessage-row ${isIncoming ? "incoming" : "outgoing"} ${
                hasTail ? "has-tail" : ""
              } ${isActive ? "is-active" : "is-prev"}`}
            >
              <div
                className="imessage-bubble"
                style={{
                  fontSize: `${(mode === "card" ? 0.58 : 1.05) * Math.min(1.25, sizeScale)}rem`,
                }}
              >
                {isActive ? (
                  <span className="imessage-word-flow">
                    {frame.words.map((w) => {
                      const shown =
                        w.passed ||
                        w.active ||
                        w.index === 0 ||
                        staticCard;
                      return (
                        <span
                          key={`${item.id}-w-${w.index}`}
                          className={`imessage-word ${
                            shown ? "is-revealed" : "is-pending-word"
                          } ${w.active ? "is-active-word" : ""}`}
                        >
                          {w.text}
                        </span>
                      );
                    })}
                  </span>
                ) : (
                  item.text
                )}
                {hasTail && (
                  <svg
                    className={`imessage-tail ${isIncoming ? "is-left" : "is-right"}`}
                    viewBox="0 0 12 16"
                    aria-hidden="true"
                  >
                    {isIncoming ? (
                      <path
                        d="M12 0C12 8.5 7 13.5 0 15.5C4.5 15.8 9.5 14.2 12 10.5V0Z"
                        fill="rgba(44, 44, 46, 0.94)"
                      />
                    ) : (
                      <path
                        d="M0 0C0 8.5 5 13.5 12 15.5C7.5 15.8 2.5 14.2 0 10.5V0Z"
                        fill="#007aff"
                      />
                    )}
                  </svg>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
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
};
