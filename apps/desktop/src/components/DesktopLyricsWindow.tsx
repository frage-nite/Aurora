import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AudioFeatures,
  AuroraAppState,
  LyricStyleId,
  isPlaybackPlaying,
} from "../types/aurora";
import {
  LiveClockAnchor,
  resolveAnchoredTargetMs,
  synthesizeTimedLinesFromPlain,
} from "../utils/wordSync";
import { LyricStyleRenderer } from "./LyricStyleRenderer";
import { RenderErrorBoundary } from "./RenderErrorBoundary";

type BloomBackdropTone = "black-mode" | "dark-wallpaper" | "light-wallpaper";

interface DesktopLyricsWindowProps {
  appState: AuroraAppState;
  positionMs: number;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
}

export const DesktopLyricsWindow: React.FC<DesktopLyricsWindowProps> = ({
  appState,
  positionMs,
  clockAnchorRef,
  audioFeaturesRef,
}) => {
  const {
    preferences: prefs,
    lyrics,
    lyricsLoading,
    palette,
    audioFeatures,
    arbitrated,
  } = appState;
  const styleId = (prefs.lyricStyle || "ship") as LyricStyleId;
  const selectedSession = arbitrated.selected;
  const shouldAdaptBloom =
    styleId === "web" && !prefs.blackBackground && Boolean(selectedSession) && prefs.showDesktopLyrics;
  const [isLightWallpaper, setIsLightWallpaper] = useState(false);

  useEffect(() => {
    if (!shouldAdaptBloom || !("__TAURI_INTERNALS__" in window)) {
      setIsLightWallpaper(false);
      return;
    }

    let cancelled = false;
    const probe = async () => {
      try {
        const lum = await invoke<number | null>("sample_lyrics_backdrop_luminance");
        if (cancelled || typeof lum !== "number" || !Number.isFinite(lum)) return;
        // Hysteresis prevents flickering on mid-tone wallpapers
        setIsLightWallpaper((prev) => (prev ? lum >= 0.44 : lum > 0.56));
      } catch {
        // Keep current tone on transient sample errors
      }
    };

    void probe();
    const timer = window.setInterval(() => {
      void probe();
    }, 900);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [shouldAdaptBloom]);

  const bloomBackdropTone: BloomBackdropTone = prefs.blackBackground
    ? "black-mode"
    : isLightWallpaper
      ? "light-wallpaper"
      : "dark-wallpaper";

  const durationMs =
    selectedSession?.timeline.durationMs ?? selectedSession?.identity?.durationMs ?? null;

  // Stabilize pacedDoc identity across telemetry ticks when only playback position advances
  const pacedDoc = useMemo(() => {
    return lyrics ? synthesizeTimedLinesFromPlain(lyrics, durationMs) : null;
  }, [
    lyrics?.trackKey,
    lyrics?.kind,
    lyrics?.lines.length,
    lyrics?.plainParagraphs.length,
    durationMs,
    lyrics,
  ]);

  // Never project fake placeholder demo lyrics over the user's desktop when idle or unmatched!
  if (!selectedSession || !prefs.showDesktopLyrics) {
    return null;
  }

  if (pacedDoc && pacedDoc.lines.length > 0) {
    const liveSyncPosMs = clockAnchorRef?.current
      ? resolveAnchoredTargetMs(clockAnchorRef.current, performance.now())
      : positionMs;
    const isPlayingLive = isPlaybackPlaying(
      selectedSession.timeline.status,
      audioFeatures.active
    );
    return (
      <main
        className="desktop-lyrics-overlay"
        data-playing={isPlayingLive}
        data-bloom-backdrop={styleId === "web" ? bloomBackdropTone : undefined}
      >
        <RenderErrorBoundary
          resetKey={`${styleId}::${pacedDoc.trackKey}`}
        >
          <LyricStyleRenderer
            styleId={styleId}
            doc={pacedDoc}
            positionMs={liveSyncPosMs}
            preferences={prefs}
            palette={palette}
            audioFeatures={audioFeatures}
            mode="overlay"
            reducedMotion={prefs.pauseAnimations || prefs.reducedMotionOverride}
            isPlaying={isPlayingLive}
            playbackRate={
              selectedSession.timeline.playbackRate > 0
                ? selectedSession.timeline.playbackRate
                : 1
            }
            clockAnchorRef={clockAnchorRef}
            audioFeaturesRef={audioFeaturesRef}
          />
        </RenderErrorBoundary>
      </main>
    );
  }

  if (lyricsLoading) {
    return (
      <main className="desktop-lyrics-overlay">
        <div className="overlay-status-pill">
          Searching synced lyrics · {selectedSession.identity?.title || selectedSession.playerFamily}
        </div>
      </main>
    );
  }

  return (
    <main className="desktop-lyrics-overlay">
      <div className="overlay-status-pill muted">
        {selectedSession.identity?.title || selectedSession.playerFamily} · No synced lyrics found
      </div>
    </main>
  );
};
