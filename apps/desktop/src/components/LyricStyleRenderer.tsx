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
  evalSpringBounce,
  formatCodePhrase,
} from "../utils/wordSync";
import {
  KeywordIconBadge,
  matchKeywordIcon,
} from "../utils/keywordIcons";
import { FloralWordCanvas } from "./FloralWordCanvas";
import {
  FloralPalette,
  buildFloralCollagePlan,
} from "../utils/typeGardenEngine";
import { FisheyeDrumStage } from "./FisheyeDrumStage";
import { ShipWallStage } from "./ShipWallStage";
import { VisualCascadeStage } from "./VisualCascadeStage";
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

function alternatingTilt(index: number, strength = 2.0): number {
  const pattern = [-1, 0.85, -0.55, 1.05, -0.9, 0.65];
  return Number((pattern[index % pattern.length] * strength).toFixed(2));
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

  // 3. GLYPH (id: "visual" — Hardware-accelerated Canvas2D Kinetic Bauhaus Ribbon & Chromatic Slice)
  if (styleId === "visual") {
    return (
      <VisualCascadeStage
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

  // 7. FLORAL (id: "branches") — Dedicated VSync compositor & cached botanical stage for Hero/Overlay
  if (styleId === "branches" && mode !== "card") {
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
    renderPosMs: number,
    frame: ActiveLyricFrame,
    smoothAudio: AudioFeatures
  ): React.ReactNode => {
    const prevLine = frame.prevLines[frame.prevLines.length - 1] ?? null;
    const nextLine = frame.nextLines[0] ?? null;
    const lineKey = frame.line?.id ?? `line-${frame.lineIndex}`;
    const pulseBoost =
      smoothAudio.active && !reducedMotion ? 1 + smoothAudio.beatPulse * 0.08 : 1;

    // 4. FISHEYE VISUAL (3-slot optical spherical drum accented by live icons)
    if (styleId === "fisheye_visual") {
    const withIcons = true;
    const activeIdx = Math.max(0, frame.activeWordIndex);
    const prev1Word =
      frame.words[activeIdx - 1] ??
      (prevLine
        ? { text: prevLine.text.split(/\s+/).slice(-1)[0] ?? "", index: -1, elapsedMs: 999 }
        : null);
    const activeWord = frame.words[activeIdx] ?? frame.words[0];
    const next1Word =
      frame.words[activeIdx + 1] ??
      (nextLine ? { text: nextLine.text.split(/\s+/)[0] ?? "", index: 99, elapsedMs: 0 } : null);

    const spring = evalSpringBounce(activeWord?.elapsedMs ?? 240, 220, reducedMotion);
    const nextTilt = next1Word ? alternatingTilt(next1Word.index, 2.2) : -1.8;
    const echoProgress = activeWord ? Math.min(1, activeWord.elapsedMs / 220) : 1;

    return (
      <div
        aria-label={frame.line?.text ?? ""}
        className={`lyric-stage style-fisheye mode-${mode}`}
        style={{ fontFamily, transform: `scale(${pulseBoost})` }}
      >
        {prev1Word && prev1Word.text && (
          <div
            aria-hidden="true"
            className="fisheye-row near-top"
            style={{ color: "rgba(255,255,255,0.74)", fontSize: `${1.42 * sizeScale}rem` }}
          >
            {withIcons && <KeywordIconBadge word={prev1Word.text} size={17 * sizeScale} />}
            <span>{prev1Word.text}</span>
          </div>
        )}
        {activeWord && (
          <div className="fisheye-focal-wrap" aria-hidden="true">
            {!reducedMotion && echoProgress < 0.96 && (
              <span
                className="fisheye-echo-ghost"
                style={{
                  fontSize: `${2.85 * sizeScale}rem`,
                  opacity: Math.max(0, (1 - echoProgress) * 0.36),
                  transform: `scaleX(${1 + echoProgress * 0.42}) scaleY(${1 - echoProgress * 0.06})`,
                }}
              >
                {activeWord.text}
              </span>
            )}
            <div
              key={`${lineKey}-fe-${activeWord.index}`}
              className="fisheye-row focal"
              style={{
                transform: `scale(${0.86 + 0.14 * spring})`,
              }}
            >
              {withIcons && (
                <KeywordIconBadge word={activeWord.text} active size={24 * sizeScale} />
              )}
              <span
                className="fisheye-focal-word"
                style={{
                  fontSize: `${2.85 * sizeScale}rem`,
                  color: colors.text,
                }}
              >
                {activeWord.text}
              </span>
            </div>
          </div>
        )}
        {next1Word && next1Word.text && (
          <div
            key={`${lineKey}-fen-${next1Word.index}`}
            aria-hidden="true"
            className="fisheye-row near-bottom"
          >
            {withIcons && <KeywordIconBadge word={next1Word.text} size={16 * sizeScale} />}
            <span
              className="fisheye-cutout-box bottom-strip"
              style={
                {
                  fontSize: `${1.38 * sizeScale}rem`,
                  backgroundColor: colors.highlightBg,
                  color: colors.highlightText,
                  "--cutout-tilt": `${nextTilt}deg`,
                } as React.CSSProperties
              }
            >
              {next1Word.text}
            </span>
          </div>
        )}
      </div>
    );
  }

  const renderCodestyleStage = (withIcons: boolean, extraClass = "") => {
    const chunk = chunkPhraseWords(frame.words, frame.activeWordIndex, 4, 26);
    const variant = (frame.lineIndex + chunk.chunkIndex) % 2;
    const fullFormatted = formatCodePhrase(renderLineWordsList(chunk.words), variant);
    const revealCount =
      mode === "card"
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
                <KeywordIconBadge word={activeIconWord} active size={20 * sizeScale} />
                {chunk.chunkIndex % 2 === 1 && <span className="code-comment-slash">//</span>}
              </span>
            )}
            <span className="code-typed-span">{renderSyntaxTokens(typedText, false)}</span>
            <span className={`code-red-block ${reducedMotion ? "static" : ""}`} />
          </div>
        </div>
      </div>
    );
  };

  // 5 & 6. CODESTYLE & CODESTYLE VISUAL (Word-paced smooth typing + blurred upward drift + glowing red cursor)
  if (styleId === "codestyle" || styleId === "codestyle_visual") {
    return renderCodestyleStage(styleId === "codestyle_visual");
  }

  // 7. FLORAL (id: "branches") — GPU-composited spring collage + Type Garden floral serif hero words
  if (styleId === "branches") {
    const chunk = chunkPhraseWords(frame.words, frame.activeWordIndex, 7, 46);
    const words = chunk.words;
    const lastActiveInChunk = words.reduce(
      (acc, w, idx) => (w.active || w.passed ? idx : acc),
      0
    );
    const visibleCount =
      mode === "card" ? Math.min(words.length, 3) : Math.max(1, lastActiveInChunk + 1);
    const collage = buildFloralCollagePlan(words, visibleCount);
    if (!collage) {
      return null;
    }

    const sansFont =
      '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", sans-serif';
    const customAccent =
      !preferences.matchAlbumCover &&
      preferences.lyricHighlightColor &&
      preferences.lyricHighlightColor.toLowerCase() !== "#ffffff"
        ? preferences.lyricHighlightColor
        : null;

    const floralPal: FloralPalette = {
      text: colors.text,
      flower: customAccent ?? "#ff2618",
      line: "#ffc4ba",
      stem: "#36e38a",
      vein: "#062013",
      accent: customAccent ?? "#17e89e",
    };

    const baseHeroPx =
      mode === "card"
        ? 23
        : Math.round((mode === "overlay" ? 62 : 54) * sizeScale);
    const fitHeroPx = (text: string, mult = 1) => {
      const len = Math.max(4, text.length);
      const scale = Math.min(1, 6.2 / (len * 0.85));
      return Math.max(mode === "card" ? 17 : 32, Math.round(baseHeroPx * mult * scale));
    };

    const renderFloralHero = (
      w: TimedWord,
      mult = 1,
      extraClass = "",
      compactUpward = false
    ) => {
      const px = fitHeroPx(w.text, mult);
      const ageMs =
        mode === "card" ? 960 + w.index * 180 : Math.max(90, renderPosMs - w.startMs);
      const cutAgeMs =
        mode === "card"
          ? w.index === 0
            ? 240
            : null
          : w.passed
          ? Math.max(0, renderPosMs - w.endMs)
          : null;

      return (
        <span
          key={`${lineKey}-fl-${w.index}`}
          className={`branch-floral-slot ${w.active ? "is-active" : ""} ${extraClass}`}
        >
          <FloralWordCanvas
            word={w.text}
            seedSalt={frame.lineIndex * 97 + w.index * 31}
            fontSizePx={px}
            startMs={w.startMs}
            endMs={w.endMs}
            ageMs={ageMs}
            cutAgeMs={cutAgeMs}
            clockMs={renderPosMs}
            pal={floralPal}
            reducedMotion={reducedMotion}
            density={mode === "card" ? 0.8 : 1}
            compactUpward={compactUpward}
            isCard={mode === "card"}
          />
        </span>
      );
    };

    const renderNormalWord = (
      w: TimedWord,
      variant: "micro" | "accent" | "vertical"
    ) => {
      const px =
        variant === "accent"
          ? mode === "card"
            ? 15
            : Math.round((mode === "overlay" ? 31 : 27) * sizeScale)
          : variant === "vertical"
          ? mode === "card"
            ? 9.5
            : Math.round((mode === "overlay" ? 15 : 13.5) * sizeScale)
          : mode === "card"
          ? 10.5
          : Math.round((mode === "overlay" ? 19 : 16.5) * sizeScale);

      const glowStyle =
        variant === "accent"
          ? `0 0 18px ${customAccent ? `${customAccent}55` : "rgba(23, 232, 158, 0.34)"}`
          : undefined;

      return (
        <span
          key={`${lineKey}-nw-${w.index}`}
          className={`branch-normal-word is-${variant} ${w.active ? "is-active" : ""}`}
          style={{
            fontFamily: sansFont,
            fontSize: `${px}px`,
            color: variant === "accent" ? floralPal.accent : colors.text,
            textShadow: glowStyle,
          }}
        >
          {w.text}
        </span>
      );
    };

    return (
      <div
        key={`${lineKey}-branch-${chunk.chunkIndex}`}
        aria-label={frame.line?.text ?? ""}
        className={`lyric-stage style-branches mode-${mode} ${
          reducedMotion ? "is-reduced-motion" : ""
        }`}
        style={{
          fontFamily: sansFont,
          transform: `scale(${pulseBoost})`,
        }}
      >
        <div className={`branches-collage-stage tier-${collage.cameraTier}`} aria-hidden="true">
          <div className="branches-row-top">
            {renderFloralHero(collage.topHero, 1, "is-lead-floral")}
            {collage.topMicro.length > 0 && (
              <div
                className={`branches-micro-stack ${
                  collage.topMicro.length >= 3 ? "is-dense" : ""
                }`}
              >
                {collage.topMicro.map((w) => renderNormalWord(w, "micro"))}
              </div>
            )}
            {collage.topRightHero &&
              (mode === "card"
                ? renderNormalWord(collage.topRightHero, "accent")
                : renderFloralHero(collage.topRightHero, 0.92, "is-right-floral", true))}
          </div>

          {collage.midAccent && (
            <div className="branches-row-mid">
              {renderNormalWord(collage.midAccent, "accent")}
              {collage.midTail && renderNormalWord(collage.midTail, "micro")}
            </div>
          )}

          {collage.bottomHero && mode !== "card" && (
            <div className="branches-row-bottom">
              {renderFloralHero(collage.bottomHero, 0.92, "is-bottom-floral", true)}
              {collage.bottomVertical && (
                <span className="branches-vertical-joint">
                  {renderNormalWord(collage.bottomVertical, "vertical")}
                </span>
              )}
              {collage.bottomMicro.length > 0 && (
                <div className="branches-micro-stack">
                  {collage.bottomMicro.map((w) => renderNormalWord(w, "micro"))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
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

  // 10. NATIVE DESIGN (iMessage conversation thread — incoming bubble + word-by-word animated outgoing blue bubbles)
  const visibleThread = [...frame.prevLines.slice(-1), ...(frame.line ? [frame.line] : [])];
  if (visibleThread.length < 3 && frame.nextLines.length > 0 && !frame.line) {
    visibleThread.push(...frame.nextLines.slice(0, 3 - visibleThread.length));
  }
  const nowClock = getCachedMinuteClock();

  return (
    <div className={`lyric-stage style-native mode-${mode}`}>
      <div className="imessage-thread">
        <div className="imessage-timestamp">Today {nowClock}</div>
        {visibleThread.map((item, idx) => {
          const isIncoming = idx === 0 && visibleThread.length > 1;
          const isActive = frame.line && item.id === frame.line.id;

          return (
            <div
              key={item.id}
              className={`imessage-row ${isIncoming ? "incoming" : "outgoing"} ${
                isActive ? "is-active has-tail" : "is-prev"
              }`}
            >
              <div
                className="imessage-bubble"
                style={{
                  fontSize: `${(mode === "card" ? 0.62 : 1.05) * Math.min(1.25, sizeScale)}rem`,
                }}
              >
                {isActive ? (
                  <span className="imessage-word-flow">
                    {frame.words.map((w) => {
                      const shown =
                        w.passed ||
                        w.active ||
                        w.index === 0 ||
                        mode === "card";
                      if (!shown) return null;
                      return (
                        <span
                          key={`${item.id}-w-${w.index}`}
                          className={`imessage-word ${w.active ? "is-active-word" : ""}`}
                        >
                          {w.text}
                        </span>
                      );
                    })}
                  </span>
                ) : (
                  item.text
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
    );
  };

  if (mode === "card") {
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
