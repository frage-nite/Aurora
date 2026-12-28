import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Music,
  Pin,
} from "lucide-react";
import { buildDemoDocument, STYLES_CATALOG } from "./data/stylesCatalog";
import {
  AuroraAppState,
  AudioFeatures,
  LyricStyleId,
  PaletteTokens,
  UserPreferences,
  isPlaybackPlaying,
} from "./types/aurora";
import {
  LiveClockAnchor,
  PlaybackClockPll,
  advanceSmoothPlaybackClock,
  estimatePositionMs,
  resolveAnchoredTargetMs,
} from "./utils/wordSync";
import { LyricStyleRenderer } from "./components/LyricStyleRenderer";
import { ActivePopover, TopBarPopovers } from "./components/TopBarPopovers";
import { StyleCardGrid } from "./components/StyleCardGrid";
import { DesktopLyricsWindow } from "./components/DesktopLyricsWindow";
import { BorderGlowWindow } from "./components/BorderGlowWindow";
import { NowPlayingWindow } from "./components/NowPlayingWindow";
import { getMatteNoiseDataUrl } from "./utils/matteTexture";

const DEFAULT_PREFS: UserPreferences = {
  lyricStyle: "ship",
  pinnedStyles: [],
  lyricSizePercent: 100,
  lyricFont: "Segoe UI Variable",
  showDesktopLyrics: true,
  keepScreenAwake: false,
  hideFromCapture: false,
  enabledMonitors: [],
  matchAlbumCover: true,
  blackBackground: false,
  lyricTextColor: "#ffffff",
  lyricHighlightColor: "#ffffff",
  lyricSecondaryColor: "#9ca3af",
  borderEnabled: true,
  borderTheme: "default",
  borderAnimation: "ambient_drift",
  borderThickness: 12,
  borderIntensity: 0.72,
  borderAutoColors: true,
  borderTwoColors: true,
  borderColor1: "#e28b5a",
  borderColor2: "#6892d5",
  borderSmoothGradient: true,
  borderInvertColors: false,
  borderMonitors: [],
  showNowPlayingWindow: false,
  pauseOnFullscreen: true,
  hideTrayIcon: false,
  startAtLogin: false,
  preferredSessionId: null,
  lyricOffsetMs: 0,
  remoteLyricsEnabled: true,
  audioAnalysisEnabled: false,
  audioSourceId: null,
  highContrast: false,
  reducedMotionOverride: false,
  pauseAnimations: false,
  cacheLimitMb: 64,
};

const INITIAL_STATE: AuroraAppState = {
  arbitrated: {
    selected: null,
    allSessions: [],
    selectionReason: "Waiting for playback",
  },
  lyrics: null,
  palette: {
    primary: "#0f2034",
    secondary: "#1e3750",
    tertiary: "#091019",
    glow: "#e28b5a",
    accent: "#70a2d6",
  },
  audioFeatures: {
    active: false,
    sourceName: null,
    rms: 0,
    peak: 0,
    low: 0,
    mid: 0,
    high: 0,
    beatPulse: 0,
    sampledAtMs: 0,
  },
  preferences: DEFAULT_PREFS,
  monitors: [],
  audioSources: [],
  compositor: {
    platform: "windows",
    sessionType: "desktop",
    compositor: "dwm",
    supportsGlobalOverlay: true,
    advisoryNote: null,
  },
  fullscreenPaused: false,
  lyricsLoading: false,
  runtimeNotice: null,
  emittedAtMonotonicMs: 0,
};

function getWindowView(): "main" | "lyrics" | "border" | "now-playing" {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");
  if (view === "lyrics" || view === "border" || view === "now-playing") {
    return view;
  }
  return "main";
}

interface HeroLiveStageProps {
  styleId: LyricStyleId;
  doc: ReturnType<typeof buildDemoDocument>;
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
  reducedMotion: boolean;
}

function isAutonomousCanvasStyle(_id: string): boolean {
  // All 10 styles execute on isolated VSync monotonic clock stages with 0 App re-renders/frame
  return true;
}

/**
 * Isolated native-vsync Hero preview stage wrapping all 10 styles identically to live playback.
 */
const HeroLiveStage: React.FC<HeroLiveStageProps> = React.memo(
  ({ styleId, doc, preferences, palette, audioFeatures, audioFeaturesRef, reducedMotion }) => {
    const autonomousCanvas = isAutonomousCanvasStyle(styleId);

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
          reducedMotion={reducedMotion}
          autoPlayDemo={autonomousCanvas}
        />
      </div>
    );
  }
);

interface StyleCardGridLiveProps {
  selectedStyle: LyricStyleId;
  activeStyle: string;
  pinnedStyles: string[];
  preferences: UserPreferences;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  reducedMotion: boolean;
  onSelectPreview: (styleId: LyricStyleId) => void;
  onUseStyle: (styleId: LyricStyleId) => void;
  onTogglePin: (styleId: string) => void;
}

/**
 * Isolated container for the 5x2 grid cards. Cards stay calmly frozen at rest
 * and run native 60fps animations individually only while hovered or clicked.
 */
const StyleCardGridLive: React.FC<StyleCardGridLiveProps> = React.memo(
  ({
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
    return (
      <StyleCardGrid
        selectedStyle={selectedStyle}
        activeStyle={activeStyle}
        pinnedStyles={pinnedStyles}
        preferences={preferences}
        palette={palette}
        audioFeatures={audioFeatures}
        reducedMotion={reducedMotion}
        onSelectPreview={onSelectPreview}
        onUseStyle={onUseStyle}
        onTogglePin={onTogglePin}
      />
    );
  }
);

export const App: React.FC = () => {
  const view = getWindowView();
  const [appState, setAppState] = useState<AuroraAppState>(() => {
    if (!("__TAURI_INTERNALS__" in window)) {
      const params = new URLSearchParams(window.location.search);
      if (params.get("bloom") === "1") {
        return {
          ...INITIAL_STATE,
          preferences: {
            ...INITIAL_STATE.preferences,
            lyricStyle: "web",
            borderEnabled: true,
          },
        };
      }
    }
    return INITIAL_STATE;
  });
  const [selectedStyle, setSelectedStyle] = useState<LyricStyleId>("ship");
  const [activePopover, setActivePopover] = useState<ActivePopover>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [livePositionMs, setLivePositionMs] = useState(0);

  const stateSyncPerfRef = useRef<number>(performance.now());
  const stateSyncEmittedMsRef = useRef<number>(0);
  const targetAudioRef = useRef<AudioFeatures>(INITIAL_STATE.audioFeatures);
  const liveClockAnchorRef = useRef<LiveClockAnchor | null>(null);
  const latestPrefsRef = useRef<UserPreferences>(INITIAL_STATE.preferences);
  const prefsRevisionRef = useRef<number>(0);
  const prefsPendingRef = useRef<number>(0);
  const channelSeqRef = useRef<{
    session: number;
    timeline: number;
    lyrics: number;
    palette: number;
    preferences: number;
    monitors: number;
  }>({
    session: 0,
    timeline: 0,
    lyrics: 0,
    palette: 0,
    preferences: 0,
    monitors: 0,
  });
  const nowPlayingPllRef = useRef<PlaybackClockPll>({
    smoothedPosMs: 0,
    lastFramePerf: typeof performance !== "undefined" ? performance.now() : 0,
    lastTrackKey: "",
  });

  const syncClockAnchorFromSnap = useCallback((snap: AuroraAppState, perfNow: number) => {
    const sel = snap.arbitrated.selected;
    if (!sel) {
      liveClockAnchorRef.current = null;
      return;
    }
    const id = sel.identity;
    const trackKey = id
      ? `${id.title.toLowerCase()}::${id.artists[0]?.toLowerCase() ?? ""}`
      : sel.sessionId;
    liveClockAnchorRef.current = {
      trackKey,
      basePosMs: sel.timeline.positionMs,
      receivedPerfMs: perfNow,
      isPlaying: isPlaybackPlaying(
        sel.timeline.status,
        snap.audioFeatures.active
      ),
      playbackRate: sel.timeline.playbackRate > 0 ? sel.timeline.playbackRate : 1,
      durationMs: sel.timeline.durationMs ?? sel.identity?.durationMs ?? null,
      offsetMs: snap.preferences.lyricOffsetMs,
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.auroraView = view;
  }, [view]);

  useEffect(() => {
    const isTauri = "__TAURI_INTERNALS__" in window;
    if (!isTauri) {
      return;
    }

    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const reg = (p: Promise<() => void>) => {
      p.then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisteners.push(fn);
        }
      }).catch(() => {});
    };

    // Full state recovery on initial window mount
    invoke<AuroraAppState>("get_app_state")
      .then((snap) => {
        if (disposed) return;
        const now = performance.now();
        stateSyncPerfRef.current = now;
        stateSyncEmittedMsRef.current = snap.emittedAtMonotonicMs;
        syncClockAnchorFromSnap(snap, now);
        latestPrefsRef.current = snap.preferences;
        setAppState(snap);
        setSelectedStyle((snap.preferences.lyricStyle || "ship") as LyricStyleId);
      })
      .catch(() => {});

    reg(
      listen<{ seq: number; arbitrated: AuroraAppState["arbitrated"]; emittedAtMonotonicMs: number }>(
        "aurora://session",
        (event) => {
          const { seq, arbitrated, emittedAtMonotonicMs } = event.payload;
          if (seq <= channelSeqRef.current.session) return;
          channelSeqRef.current.session = seq;
          const now = performance.now();
          stateSyncPerfRef.current = now;
          stateSyncEmittedMsRef.current = emittedAtMonotonicMs;
          setAppState((prev) => {
            const next = { ...prev, arbitrated, emittedAtMonotonicMs };
            syncClockAnchorFromSnap(next, now);
            return next;
          });
        }
      )
    );

    if (view !== "border") {
      reg(
        listen<{
          seq: number;
          sessionId: string | null;
          status: AuroraAppState["arbitrated"]["selected"] extends infer _ ? string : string;
          positionMs: number;
          sampledAtMonotonicMs: number;
          playbackRate: number;
          durationMs: number | null;
          emittedAtMonotonicMs: number;
        }>("aurora://timeline", (event) => {
          const p = event.payload;
          if (p.seq <= channelSeqRef.current.timeline) return;
          channelSeqRef.current.timeline = p.seq;
          const now = performance.now();
          stateSyncPerfRef.current = now;
          stateSyncEmittedMsRef.current = p.emittedAtMonotonicMs;
          if (liveClockAnchorRef.current) {
            liveClockAnchorRef.current = {
              ...liveClockAnchorRef.current,
              basePosMs: p.positionMs,
              receivedPerfMs: now,
              isPlaying: isPlaybackPlaying(p.status, targetAudioRef.current.active),
              playbackRate: p.playbackRate > 0 ? p.playbackRate : 1,
              durationMs: p.durationMs ?? liveClockAnchorRef.current.durationMs,
            };
          }
          // Skip full React re-renders on pure position ticks when isolated VSync RAF drives playback
          if (view === "now-playing") {
            setLivePositionMs(p.positionMs);
          }
        })
      );

      reg(
        listen<{ seq: number; lyrics: AuroraAppState["lyrics"]; lyricsLoading: boolean }>(
          "aurora://lyrics",
          (event) => {
            const { seq, lyrics, lyricsLoading } = event.payload;
            if (seq <= channelSeqRef.current.lyrics) return;
            channelSeqRef.current.lyrics = seq;
            setAppState((prev) => ({ ...prev, lyrics, lyricsLoading }));
          }
        )
      );
    }

    reg(
      listen<{ seq: number; palette: AuroraAppState["palette"] }>(
        "aurora://palette",
        (event) => {
          const { seq, palette } = event.payload;
          if (seq <= channelSeqRef.current.palette) return;
          channelSeqRef.current.palette = seq;
          setAppState((prev) => ({ ...prev, palette }));
        }
      )
    );

    reg(
      listen<{ seq: number; preferences: AuroraAppState["preferences"] }>(
        "aurora://preferences",
        (event) => {
          const { seq, preferences } = event.payload;
          if (seq <= channelSeqRef.current.preferences) return;
          channelSeqRef.current.preferences = seq;
          if (prefsPendingRef.current > 0) return;
          latestPrefsRef.current = preferences;
          if (liveClockAnchorRef.current) {
            liveClockAnchorRef.current = {
              ...liveClockAnchorRef.current,
              offsetMs: preferences.lyricOffsetMs,
            };
          }
          setAppState((prev) => ({ ...prev, preferences }));
        }
      )
    );

    reg(
      listen<{
        seq: number;
        monitors: AuroraAppState["monitors"];
        fullscreenPaused: boolean;
        runtimeNotice: string | null;
      }>("aurora://monitors", (event) => {
        const { seq, monitors, fullscreenPaused, runtimeNotice } = event.payload;
        if (seq <= channelSeqRef.current.monitors) return;
        channelSeqRef.current.monitors = seq;
        setAppState((prev) => ({ ...prev, monitors, fullscreenPaused, runtimeNotice }));
      })
    );

    if (view !== "now-playing") {
      reg(
        listen<AudioFeatures>("aurora://audio", (event) => {
          targetAudioRef.current = event.payload;
        })
      );
    }

    return () => {
      disposed = true;
      for (const fn of unlisteners) {
        fn();
      }
    };
  }, [syncClockAnchorFromSnap, view]);

  // Monotonic VSync ticker reserved only for the floating NowPlaying card (`now-playing` view);
  // all 10 Studio Hero and Desktop Lyrics overlay styles run on isolated VSync PLL stages.
  useEffect(() => {
    if (
      view !== "now-playing" ||
      appState.preferences.pauseAnimations ||
      appState.preferences.reducedMotionOverride
    ) {
      return;
    }
    let raf = 0;
    let lastOverlaySync = 0;
    const tick = (now: number) => {
      if (lastOverlaySync === 0 || now - lastOverlaySync >= 180) {
        lastOverlaySync = now;
        const anchor = liveClockAnchorRef.current;
        const rawTarget = anchor
          ? resolveAnchoredTargetMs(anchor, now)
          : estimatePositionMs(
            null,
            stateSyncEmittedMsRef.current + (now - stateSyncPerfRef.current),
            stateSyncEmittedMsRef.current,
            0
          );
        const pos = advanceSmoothPlaybackClock(
          nowPlayingPllRef.current,
          anchor?.trackKey ?? "",
          rawTarget,
          now,
          Boolean(anchor?.isPlaying),
          anchor?.playbackRate ?? 1,
          false
        );
        setLivePositionMs(pos);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    view,
    appState.preferences.pauseAnimations,
    appState.preferences.reducedMotionOverride,
  ]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      const nextPrefs: UserPreferences = {
        ...latestPrefsRef.current,
        ...patch,
      };
      latestPrefsRef.current = nextPrefs;
      const myRevision = ++prefsRevisionRef.current;
      prefsPendingRef.current += 1;

      setAppState((prev) => ({ ...prev, preferences: nextPrefs }));
      if ("__TAURI_INTERNALS__" in window) {
        try {
          const updated = await invoke<AuroraAppState>("update_preferences", {
            preferences: nextPrefs,
          });
          if (myRevision === prefsRevisionRef.current) {
            const now = performance.now();
            stateSyncPerfRef.current = now;
            stateSyncEmittedMsRef.current = updated.emittedAtMonotonicMs;
            latestPrefsRef.current = updated.preferences;
            syncClockAnchorFromSnap(updated, now);
            setAppState(updated);
          }
        } catch (err) {
          showToast(String(err));
        } finally {
          prefsPendingRef.current = Math.max(0, prefsPendingRef.current - 1);
        }
      } else {
        prefsPendingRef.current = Math.max(0, prefsPendingRef.current - 1);
      }
    },
    [showToast, syncClockAnchorFromSnap]
  );

  useEffect(() => {
    if (!appState.preferences.blackBackground) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void updatePreferences({ blackBackground: false });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appState.preferences.blackBackground, updatePreferences]);

  const controlMedia = useCallback(
    async (action: "play_pause" | "next" | "previous") => {
      if (action === "play_pause") {
        const now = performance.now();
        setAppState((prev) => {
          const sel = prev.arbitrated.selected;
          if (!sel) return prev;
          const currentlyPlaying = isPlaybackPlaying(
            sel.timeline.status,
            prev.audioFeatures.active
          );
          const nextStatus = currentlyPlaying ? "paused" : "playing";
          if (liveClockAnchorRef.current) {
            liveClockAnchorRef.current = {
              ...liveClockAnchorRef.current,
              isPlaying: !currentlyPlaying,
              receivedPerfMs: now,
            };
          }
          return {
            ...prev,
            arbitrated: {
              ...prev.arbitrated,
              selected: {
                ...sel,
                timeline: {
                  ...sel.timeline,
                  status: nextStatus,
                },
              },
            },
          };
        });
      }
      if (!("__TAURI_INTERNALS__" in window)) return;
      try {
        await invoke("control_media_session", { action });
      } catch (err) {
        showToast(String(err));
      }
    },
    [showToast]
  );

  const seekMedia = useCallback(
    async (positionMs: number) => {
      const clamped = Math.max(0, Math.round(positionMs));
      const now = performance.now();
      if (liveClockAnchorRef.current) {
        liveClockAnchorRef.current = {
          ...liveClockAnchorRef.current,
          basePosMs: clamped,
          receivedPerfMs: now,
        };
      }
      setLivePositionMs(clamped);
      if (!("__TAURI_INTERNALS__" in window)) return;
      try {
        await invoke("seek_media_session", { positionMs: clamped });
      } catch (err) {
        showToast(String(err));
      }
    },
    [showToast]
  );

  const refreshSessions = useCallback(async () => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    try {
      const snap = await invoke<AuroraAppState>("refresh_media_sessions");
      setAppState(snap);
    } catch (err) {
      showToast(String(err));
    }
  }, [showToast]);

  const handleRetryLyrics = useCallback(async () => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    try {
      await invoke("retry_lyrics_lookup");
      showToast("Searching LRCLIB for synced lyrics...");
    } catch (err) {
      showToast(String(err));
    }
  }, [showToast]);

  const handleImportLrc = useCallback(
    async (lrcContent: string) => {
      if (!("__TAURI_INTERNALS__" in window)) return;
      try {
        const snap = await invoke<AuroraAppState>("set_manual_lrc", {
          lrcContent,
          title: appState.arbitrated.selected?.identity?.title ?? null,
          artist: appState.arbitrated.selected?.identity?.artists[0] ?? null,
        });
        setAppState(snap);
        showToast("Imported synced .lrc lyrics");
      } catch (err) {
        showToast(String(err));
      }
    },
    [appState.arbitrated.selected, showToast]
  );

  const handleClearCache = useCallback(async () => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    try {
      const removed = await invoke<number>("clear_artwork_cache");
      showToast(`Cleared ${removed} cached artwork entries`);
    } catch (err) {
      showToast(String(err));
    }
  }, [showToast]);

  const handleExportDiagnostics = useCallback(async () => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    try {
      const json = await invoke<string>("export_diagnostics");
      await navigator.clipboard?.writeText(json);
      showToast("Diagnostics JSON copied to clipboard");
    } catch (err) {
      showToast(String(err));
    }
  }, [showToast]);

  const handleQuit = useCallback(() => {
    if ("__TAURI_INTERNALS__" in window) {
      void invoke("quit_app");
    }
  }, []);

  const togglePinStyle = useCallback(
    (styleId: string) => {
      const currentPinned = latestPrefsRef.current.pinnedStyles;
      const exists = currentPinned.includes(styleId);
      const next = exists
        ? currentPinned.filter((s) => s !== styleId)
        : [...currentPinned, styleId];
      void updatePreferences({ pinnedStyles: next });
    },
    [updatePreferences]
  );

  const heroStyleDef =
    STYLES_CATALOG.find((s) => s.id === selectedStyle) ?? STYLES_CATALOG[0];
  const heroDoc = useMemo(
    () => buildDemoDocument(heroStyleDef.id),
    [heroStyleDef.id]
  );

  // Route overlay views cleanly
  if (view === "border") {
    return (
      <BorderGlowWindow
        appState={appState}
        audioFeaturesRef={targetAudioRef}
        onControlMedia={controlMedia}
        onUpdatePrefs={updatePreferences}
      />
    );
  }
  if (view === "lyrics") {
    return (
      <DesktopLyricsWindow
        appState={appState}
        positionMs={livePositionMs}
        clockAnchorRef={liveClockAnchorRef}
        audioFeaturesRef={targetAudioRef}
      />
    );
  }
  if (view === "now-playing") {
    return (
      <NowPlayingWindow
        appState={appState}
        positionMs={livePositionMs}
        onControlMedia={controlMedia}
        onSeekMedia={seekMedia}
      />
    );
  }

  // Main Studio Control Window
  const prefs = appState.preferences;
  const heroIndex = STYLES_CATALOG.findIndex((s) => s.id === heroStyleDef.id);

  const selectedSession = appState.arbitrated.selected;
  const hasLiveLyrics = Boolean(
    appState.lyrics &&
    (appState.lyrics.lines.length > 0 || appState.lyrics.plainParagraphs.length > 0)
  );

  const isHeroActive = prefs.lyricStyle === heroStyleDef.id;
  const isHeroPinned = prefs.pinnedStyles.includes(heroStyleDef.id);

  const stepHero = (delta: number) => {
    const nextIdx =
      (heroIndex + delta + STYLES_CATALOG.length) % STYLES_CATALOG.length;
    setSelectedStyle(STYLES_CATALOG[nextIdx].id);
  };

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
        onUpdatePrefs={updatePreferences}
        onControlMedia={controlMedia}
        onSeekMedia={seekMedia}
        clockAnchorRef={liveClockAnchorRef}
        onRefreshSessions={refreshSessions}
        onRetryLyrics={handleRetryLyrics}
        onImportLrc={handleImportLrc}
        onClearCache={handleClearCache}
        onExportDiagnostics={handleExportDiagnostics}
        onQuit={handleQuit}
      />

      {/* Compositor or Fullscreen Notice */}
      {appState.compositor.advisoryNote && (
        <div className="advisory-banner">{appState.compositor.advisoryNote}</div>
      )}
      {appState.fullscreenPaused && (
        <div className="advisory-banner">
          Overlays paused automatically while a fullscreen app is focused
        </div>
      )}

      <main className="studio-scroll-content">
        {/* Full-Bleed Hero Stage Carousel */}
        <section
          className="hero-stage-card"
          style={{ background: heroBg }}
          aria-label="Featured Lyric Style Preview"
        >
          <div className="film-grain-overlay" aria-hidden="true" />
          <div className="hero-bottom-fade" aria-hidden="true" />

          {/* Subtle reactive inner rim preview if Border Lighting is enabled */}
          {prefs.borderEnabled && (
            <div
              className="hero-border-preview-rim"
              style={{
                boxShadow: `inset 0 0 ${Math.round(prefs.borderThickness * 2.2)}px ${prefs.borderAutoColors ? appState.palette.glow : prefs.borderColor1
                  }66`,
              }}
            />
          )}

          {/* Carousel Prev / Next Arrows */}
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

          {/* Center Kinetic Stage (isolated 60fps RAF) */}
          <HeroLiveStage
            styleId={heroStyleDef.id}
            doc={heroDoc}
            preferences={prefs}
            palette={appState.palette}
            audioFeatures={appState.audioFeatures}
            audioFeaturesRef={targetAudioRef}
            reducedMotion={prefs.pauseAnimations || prefs.reducedMotionOverride}
          />

          {/* Left-Anchored Style Metadata + CTA Pill Row */}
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
                    onClick={handleRetryLyrics}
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
                  onClick={() =>
                    void updatePreferences({ lyricStyle: heroStyleDef.id })
                  }
                >
                  {isHeroActive && <Check size={15} strokeWidth={2.6} />}
                  <span>{isHeroActive ? "Selected" : "Use Style"}</span>
                </button>

                <button
                  type="button"
                  className={`hero-pin-btn ${isHeroPinned ? "is-pinned" : ""}`}
                  onClick={() => togglePinStyle(heroStyleDef.id)}
                  title={isHeroPinned ? "Unpin style" : "Pin style"}
                >
                  <Pin size={16} strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {/* 10 Carousel Pagination Dots */}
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

        {/* 5x2 All Styles Grid (isolated throttled ticker) */}
        <StyleCardGridLive
          selectedStyle={selectedStyle}
          activeStyle={prefs.lyricStyle}
          pinnedStyles={prefs.pinnedStyles}
          preferences={prefs}
          palette={appState.palette}
          audioFeatures={appState.audioFeatures}
          reducedMotion={prefs.pauseAnimations || prefs.reducedMotionOverride}
          onSelectPreview={setSelectedStyle}
          onUseStyle={(id) => void updatePreferences({ lyricStyle: id })}
          onTogglePin={togglePinStyle}
        />
      </main>

      {toastMessage && <div className="studio-toast">{toastMessage}</div>}
    </div>
  );
};
