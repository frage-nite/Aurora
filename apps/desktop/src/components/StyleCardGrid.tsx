import React, { useMemo, useState } from "react";
import { Check, Pin } from "lucide-react";
import { buildDemoDocument, STYLES_CATALOG, StyleDefinition } from "../data/stylesCatalog";
import {
  AudioFeatures,
  LyricsDocument,
  LyricStyleId,
  PaletteTokens,
  UserPreferences,
} from "../types/aurora";
import { LyricStyleRenderer } from "./LyricStyleRenderer";

interface StyleCardGridProps {
  selectedStyle: LyricStyleId;
  activeStyle: string;
  pinnedStyles: string[];
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  reducedMotion: boolean;
  onSelectPreview: (styleId: LyricStyleId) => void;
  onUseStyle: (styleId: LyricStyleId) => void;
  onTogglePin: (styleId: LyricStyleId) => void;
}

const CARD_STATIC_POS_MS = 1500;

export const StyleCardGrid: React.FC<StyleCardGridProps> = React.memo(({
  selectedStyle,
  activeStyle,
  pinnedStyles,
  preferences,
  palette,
  audioFeatures,
  reducedMotion,
  onSelectPreview,
  onUseStyle,
  onTogglePin,
}) => {
  const [hoveredStyle, setHoveredStyle] = useState<LyricStyleId | null>(null);
  const [clickedStyle, setClickedStyle] = useState<LyricStyleId | null>(null);

  const demoDocsById = useMemo(() => {
    const map = new Map<LyricStyleId, LyricsDocument>();
    for (const style of STYLES_CATALOG) {
      map.set(style.id, buildDemoDocument(style.id));
    }
    return map;
  }, []);

  const cardPrefsById = useMemo(() => {
    const map = new Map<LyricStyleId, UserPreferences>();
    for (const style of STYLES_CATALOG) {
      map.set(style.id, { ...preferences, lyricStyle: style.id });
    }
    return map;
  }, [preferences]);

  return (
    <section className="all-styles-section" aria-label="All lyric styles">
      <div className="all-styles-header">
        <h2>All styles</h2>
      </div>

      <div className="styles-grid-4col">
        {STYLES_CATALOG.map((style: StyleDefinition) => {
          const isSelected = selectedStyle === style.id;
          const isActive = activeStyle === style.id;
          const isPinned = pinnedStyles.includes(style.id);
          const isCardAnimating =
            !reducedMotion &&
            (hoveredStyle === style.id || clickedStyle === style.id);

          const cardDoc = demoDocsById.get(style.id) ?? buildDemoDocument(style.id);

          return (
            <div key={style.id} className="style-card-item">
              <div
                role="button"
                tabIndex={0}
                className={`style-card ${isSelected ? "is-selected" : ""} ${
                  isActive ? "is-active-style" : ""
                }`}
                onMouseEnter={() => setHoveredStyle(style.id)}
                onMouseLeave={() =>
                  setHoveredStyle((cur) => (cur === style.id ? null : cur))
                }
                onClick={() => {
                  setClickedStyle(style.id);
                  onSelectPreview(style.id);
                  onUseStyle(style.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setClickedStyle(style.id);
                    onSelectPreview(style.id);
                    onUseStyle(style.id);
                  }
                }}
                style={{ background: style.cardGradient }}
              >
                <div className="film-grain-overlay subtle" aria-hidden="true" />

                <div className="style-card-top">
                  <button
                    type="button"
                    className={`card-pin-btn ${isPinned ? "is-pinned" : ""}`}
                    title={isPinned ? "Unpin style" : "Pin style"}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTogglePin(style.id);
                    }}
                  >
                    <Pin size={12} strokeWidth={1.9} />
                  </button>
                  {isActive ? (
                    <span className="card-selected-pill">
                      <Check size={12} strokeWidth={2.8} /> Selected
                    </span>
                  ) : (
                    <span />
                  )}
                </div>

                <div className="style-card-preview">
                  <LyricStyleRenderer
                    styleId={style.id}
                    doc={cardDoc}
                    positionMs={CARD_STATIC_POS_MS}
                    preferences={cardPrefsById.get(style.id) ?? preferences}
                    palette={palette}
                    audioFeatures={audioFeatures}
                    mode="card"
                    reducedMotion={reducedMotion}
                    autoPlayDemo={isCardAnimating}
                    isPlaying={isCardAnimating}
                  />
                </div>
              </div>

              <div className="style-card-below-meta">
                <span className="style-card-name">{style.name}</span>
                <span className="style-card-cat">{style.category}</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
});
