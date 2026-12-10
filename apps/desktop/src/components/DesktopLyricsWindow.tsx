import React, { useMemo } from "react";
import { AudioFeatures, AuroraAppState, LyricStyleId } from "../types/aurora";
import { LiveClockAnchor, synthesizeTimedLinesFromPlain } from "../utils/wordSync";
import { LyricStyleRenderer } from "./LyricStyleRenderer";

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
    return (
      <main
        className="desktop-lyrics-overlay"
        data-playing={selectedSession.timeline.status === "Playing"}
      >
        <LyricStyleRenderer
          styleId={styleId}
          doc={pacedDoc}
          positionMs={positionMs}
          preferences={prefs}
          palette={palette}
          audioFeatures={audioFeatures}
          mode="overlay"
          reducedMotion={prefs.pauseAnimations || prefs.reducedMotionOverride}
          isPlaying={selectedSession.timeline.status === "Playing"}
          playbackRate={
            selectedSession.timeline.playbackRate > 0
              ? selectedSession.timeline.playbackRate
              : 1
          }
          clockAnchorRef={clockAnchorRef}
          audioFeaturesRef={audioFeaturesRef}
        />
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
