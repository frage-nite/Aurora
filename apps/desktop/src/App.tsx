import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AuroraAppState,
  AudioFeatures,
  LyricStyleId,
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
import type { ActivePopover } from "./components/TopBarPopovers";

const StudioView = React.lazy(() =>
  import("./components/StudioView").then((m) => ({ default: m.StudioView }))
);
const DesktopLyricsWindow = React.lazy(() =>
  import("./components/DesktopLyricsWindow").then((m) => ({
    default: m.DesktopLyricsWindow,
  }))
);
const BorderGlowWindow = React.lazy(() =>
  import("./components/BorderGlowWindow").then((m) => ({
    default: m.BorderGlowWindow,
  }))
);
const NowPlayingWindow = React.lazy(() =>
  import("./components/NowPlayingWindow").then((m) => ({
    default: m.NowPlayingWindow,
  }))
);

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
  const [isDocumentHidden, setIsDocumentHidden] = useState<boolean>(
    typeof document !== "undefined" ? document.hidden : false
  );

  useEffect(() => {
    const onVis = () => setIsDocumentHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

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
  // pauses automatically when the document is hidden.
  useEffect(() => {
    if (
      view !== "now-playing" ||
      isDocumentHidden ||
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
    isDocumentHidden,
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

  // Route overlay views cleanly with per-window code-splitting
  if (view === "border") {
    return (
      <Suspense fallback={null}>
        <BorderGlowWindow
          appState={appState}
          audioFeaturesRef={targetAudioRef}
          onControlMedia={controlMedia}
          onUpdatePrefs={updatePreferences}
        />
      </Suspense>
    );
  }
  if (view === "lyrics") {
    return (
      <Suspense fallback={null}>
        <DesktopLyricsWindow
          appState={appState}
          positionMs={livePositionMs}
          clockAnchorRef={liveClockAnchorRef}
          audioFeaturesRef={targetAudioRef}
        />
      </Suspense>
    );
  }
  if (view === "now-playing") {
    return (
      <Suspense fallback={null}>
        <NowPlayingWindow
          appState={appState}
          positionMs={livePositionMs}
          onControlMedia={controlMedia}
          onSeekMedia={seekMedia}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={null}>
      <StudioView
        appState={appState}
        selectedStyle={selectedStyle}
        setSelectedStyle={setSelectedStyle}
        activePopover={activePopover}
        setActivePopover={setActivePopover}
        toastMessage={toastMessage}
        isHidden={isDocumentHidden}
        targetAudioRef={targetAudioRef}
        liveClockAnchorRef={liveClockAnchorRef}
        onUpdatePrefs={updatePreferences}
        onControlMedia={controlMedia}
        onSeekMedia={seekMedia}
        onRefreshSessions={refreshSessions}
        onRetryLyrics={handleRetryLyrics}
        onImportLrc={handleImportLrc}
        onClearCache={handleClearCache}
        onExportDiagnostics={handleExportDiagnostics}
        onQuit={handleQuit}
        onTogglePin={togglePinStyle}
      />
    </Suspense>
  );
};
