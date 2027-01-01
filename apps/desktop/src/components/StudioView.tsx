import React, { useCallback, useMemo } from "react";
import { Check, ChevronLeft, ChevronRight, Music, Pin } from "lucide-react";
import { buildDemoDocument, STYLES_CATALOG } from "../data/stylesCatalog";
import {
  AudioFeatures,
  AuroraAppState,
  LyricStyleId,
  PaletteTokens,
  UserPreferences,
} from "../types/aurora";
import { LiveClockAnchor } from "../utils/wordSync";
import { getMatteNoiseDataUrl } from "../utils/matteTexture";
import { LyricStyleRenderer } from "./LyricStyleRenderer";
import { ActivePopover, TopBarPopovers } from "./TopBarPopovers";
import { StyleCardGrid } from "./StyleCardGrid";

interface HeroLiveStageProps {
  styleId: LyricStyleId;
  doc: ReturnType<typeof buildDemoDocument>;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
  reducedMotion: boolean;
  isHidden: boolean;
}

/**
 * Isolated native-vsync Hero preview stage wrapping all 10 styles identically to live playback.
 * Pauses autonomous demo RAF ticks while the Studio window is hidden.
 */
const HeroLiveStage: React.FC<HeroLiveStageProps> = React.memo(
  ({
    styleId,
    doc,
    preferences,
    palette,
    audioFeatures,
    audioFeaturesRef,
    reducedMotion,
    isHidden,
  }) => {
    const activeMotion = !reducedMotion && !isHidden;
    return (
      <div className="hero-lyric-canvas">
        <LyricStyleRenderer
          styleId={styleId}
          doc={doc}
          positionMs={0}
          preferences={preferences}
          palette={palette}
          audioFeatures={audioFeatures}
          audioFeaturesRef={audioFeaturesRef}
          mode="hero"
          reducedMotion={reducedMotion || isHidden}
          autoPlayDemo={activeMotion}
        />
      </div>
    );
  }
);

export interface StudioViewProps {
  appState: AuroraAppState;
  selectedStyle: LyricStyleId;
  setSelectedStyle: React.Dispatch<React.SetStateAction<LyricStyleId>>;
  activePopover: ActivePopover;
  setActivePopover: React.Dispatch<React.SetStateAction<ActivePopover>>;
  toastMessage: string | null;
  isHidden: boolean;
  targetAudioRef: React.RefObject<AudioFeatures | null>;
  liveClockAnchorRef: React.RefObject<LiveClockAnchor | null>;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => Promise<void>;
  onControlMedia: (action: "play_pause" | "next" | "previous") => Promise<void>;
  onSeekMedia: (positionMs: number) => Promise<void>;
  onRefreshSessions: () => Promise<void>;
  onRetryLyrics: () => Promise<void>;
  onImportLrc: (lrcContent: string) => Promise<void>;
  onClearCache: () => Promise<void>;
  onExportDiagnostics: () => Promise<void>;
  onQuit: () => void;
  onTogglePin: (styleId: string) => void;
}

export const StudioView: React.FC<StudioViewProps> = ({
  appState,
  selectedStyle,
  setSelectedStyle,
  activePopover,
  setActivePopover,
  toastMessage,
  isHidden,
  targetAudioRef,
  liveClockAnchorRef,
  onUpdatePrefs,
  onControlMedia,
  onSeekMedia,
  onRefreshSessions,
  onRetryLyrics,
  onImportLrc,
  onClearCache,
  onExportDiagnostics,
  onQuit,
  onTogglePin,
}) => {
  const prefs = appState.preferences;
  const heroStyleDef =
    STYLES_CATALOG.find((s) => s.id === selectedStyle) ?? STYLES_CATALOG[0];
  const heroIndex = STYLES_CATALOG.findIndex((s) => s.id === heroStyleDef.id);
  const heroDoc = useMemo(
    () => buildDemoDocument(heroStyleDef.id),
    [heroStyleDef.id]
  );

  const selectedSession = appState.arbitrated.selected;
  const hasLiveLyrics = Boolean(
    appState.lyrics &&
      (appState.lyrics.lines.length > 0 || appState.lyrics.plainParagraphs.length > 0)
  );

  const isHeroActive = prefs.lyricStyle === heroStyleDef.id;
  const isHeroPinned = prefs.pinnedStyles.includes(heroStyleDef.id);
  const reducedMotion = prefs.pauseAnimations || prefs.reducedMotionOverride;

  const stepHero = useCallback(
    (delta: number) => {
      const nextIdx =
        (heroIndex + delta + STYLES_CATALOG.length) % STYLES_CATALOG.length;
      setSelectedStyle(STYLES_CATALOG[nextIdx].id);
    },
    [heroIndex, setSelectedStyle]
  );

  const handleUseStyle = useCallback(
    (id: LyricStyleId) => {
      void onUpdatePrefs({ lyricStyle: id });
    },
    [onUpdatePrefs]
  );

  const heroBg =
    prefs.matchAlbumCover && appState.arbitrated.selected
      ? `radial-gradient(circle at 82% 58%, ${appState.palette.glow}88 0%, transparent 46%), radial-gradient(circle at 34% 38%, ${appState.palette.secondary}ee 0%, ${appState.palette.primary}f2 60%, ${appState.palette.tertiary} 100%)`
      : heroStyleDef.heroGradient;

  const matteNoiseUrl = useMemo(() => getMatteNoiseDataUrl(), []);

  return (
    <div
      className={`aurora-studio-shell ${prefs.highContrast ? "high-contrast" : ""}`}
      style={
        matteNoiseUrl
          ? ({ "--aurora-matte-url": `url("${matteNoiseUrl}")` } as React.CSSProperties)
          : undefined
      }
    >
      <div className="aurora-matte-finish-layer" aria-hidden="true" />
      <TopBarPopovers
        activePopover={activePopover}
        setActivePopover={setActivePopover}
        appState={appState}
        onUpdatePrefs={onUpdatePrefs}
        onControlMedia={onControlMedia}
        onSeekMedia={onSeekMedia}
        clockAnchorRef={liveClockAnchorRef}
        onRefreshSessions={onRefreshSessions}
        onRetryLyrics={onRetryLyrics}
        onImportLrc={onImportLrc}
        onClearCache={onClearCache}
        onExportDiagnostics={onExportDiagnostics}
        onQuit={onQuit}
      />

      {appState.compositor.advisoryNote && (
        <div className="advisory-banner">{appState.compositor.advisoryNote}</div>
      )}
      {appState.fullscreenPaused && (
        <div className="advisory-banner">
          Overlays paused automatically while a fullscreen app is focused
        </div>
      )}

      <main className="studio-scroll-content">
        <section
          className="hero-stage-card"
          style={{ background: heroBg }}
          aria-label="Featured Lyric Style Preview"
        >
          <div className="film-grain-overlay" aria-hidden="true" />
          <div className="hero-bottom-fade" aria-hidden="true" />

          {prefs.borderEnabled && (
            <div
              className="hero-border-preview-rim"
              style={{
                boxShadow: `inset 0 0 ${Math.round(prefs.borderThickness * 2.2)}px ${
                  prefs.borderAutoColors ? appState.palette.glow : prefs.borderColor1
                }66`,
              }}
            />
          )}

          <button
            type="button"
            className="hero-arrow-btn left"
            onClick={() => stepHero(-1)}
            aria-label="Previous lyric style"
          >
            <ChevronLeft size={28} strokeWidth={1.35} />
          </button>

          <button
            type="button"
            className="hero-arrow-btn right"
            onClick={() => stepHero(1)}
            aria-label="Next lyric style"
          >
            <ChevronRight size={28} strokeWidth={1.35} />
          </button>

          <HeroLiveStage
            styleId={heroStyleDef.id}
            doc={heroDoc}
            preferences={prefs}
            palette={appState.palette}
            audioFeatures={appState.audioFeatures}
            audioFeaturesRef={targetAudioRef}
            reducedMotion={reducedMotion}
            isHidden={isHidden}
          />

          <div className="hero-bottom-overlay">
            <div className="hero-meta-left">
              <div className="hero-badges">
                <span className="hero-cat-pill">{heroStyleDef.category}</span>
                {selectedSession?.identity ? (
                  <span className="hero-track-pill">
                    <Music size={11} />
                    {selectedSession.identity.title}
                    {appState.lyrics?.attribution
                      ? ` · ${appState.lyrics.provider}`
                      : appState.lyricsLoading
                        ? " · Searching lyrics..."
                        : !hasLiveLyrics
                          ? " · No synced match"
                          : " · Live on display"}
                  </span>
                ) : null}
                {selectedSession && !hasLiveLyrics && !appState.lyricsLoading && (
                  <button
                    type="button"
                    className="hero-retry-pill"
                    onClick={onRetryLyrics}
                  >
                    Retry LRCLIB
                  </button>
                )}
              </div>
              <h1 className="hero-style-title">{heroStyleDef.name}</h1>
              <p className="hero-style-desc">{heroStyleDef.description}</p>

              <div className="hero-actions-row">
                <button
                  type="button"
                  className={`hero-use-btn ${isHeroActive ? "is-active" : ""}`}
                  onClick={() => handleUseStyle(heroStyleDef.id)}
                >
                  {isHeroActive && <Check size={15} strokeWidth={2.6} />}
                  <span>{isHeroActive ? "Selected" : "Use Style"}</span>
                </button>

                <button
                  type="button"
                  className={`hero-pin-btn ${isHeroPinned ? "is-pinned" : ""}`}
                  onClick={() => onTogglePin(heroStyleDef.id)}
                  title={isHeroPinned ? "Unpin style" : "Pin style"}
                >
                  <Pin size={16} strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="hero-dots" role="tablist" aria-label="Style pagination">
              {STYLES_CATALOG.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={s.id === heroStyleDef.id}
                  className={`hero-dot ${s.id === heroStyleDef.id ? "is-current" : ""}`}
                  onClick={() => setSelectedStyle(s.id)}
                  title={s.name}
                />
              ))}
            </div>
          </div>
        </section>

        <StyleCardGrid
          selectedStyle={selectedStyle}
          activeStyle={prefs.lyricStyle}
          pinnedStyles={prefs.pinnedStyles}
          preferences={prefs}
          palette={appState.palette}
          audioFeatures={appState.audioFeatures}
          reducedMotion={reducedMotion || isHidden}
          onSelectPreview={setSelectedStyle}
          onUseStyle={handleUseStyle}
          onTogglePin={onTogglePin}
        />
      </main>

      {toastMessage && <div className="studio-toast">{toastMessage}</div>}
    </div>
  );
};
