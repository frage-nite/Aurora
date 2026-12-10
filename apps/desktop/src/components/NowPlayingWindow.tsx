import React from "react";
import { Pause, Play, SkipBack, SkipForward, Music2 } from "lucide-react";
import { AuroraAppState } from "../types/aurora";
import { computeActiveFrame } from "../utils/wordSync";

interface NowPlayingWindowProps {
  appState: AuroraAppState;
  positionMs: number;
  onControlMedia: (action: "play_pause" | "next" | "previous") => void;
}

export const NowPlayingWindow: React.FC<NowPlayingWindowProps> = ({
  appState,
  positionMs,
  onControlMedia,
}) => {
  const { arbitrated, lyrics, palette } = appState;
  const session = arbitrated.selected;
  const identity = session?.identity;
  const activeLine =
    lyrics && lyrics.lines.length > 0
      ? computeActiveFrame(lyrics, positionMs).line?.text ?? ""
      : "";

  const durationMs = session?.timeline.durationMs ?? identity?.durationMs ?? 0;
  const progressPct =
    durationMs > 0 ? Math.min(100, Math.max(0, (positionMs / durationMs) * 100)) : 0;

  return (
    <div
      className="now-playing-card-shell"
      data-tauri-drag-region
      style={{
        background: `linear-gradient(135deg, ${palette.primary}ee 0%, ${palette.tertiary}f4 100%)`,
        borderColor: `${palette.glow}44`,
      }}
    >
      <div className="np-art-wrap" data-tauri-drag-region>
        {session?.artworkUri ? (
          <img src={session.artworkUri} alt="Album cover" className="np-art-img" />
        ) : (
          <div className="np-art-fallback">
            <Music2 size={22} />
          </div>
        )}
      </div>

      <div className="np-info" data-tauri-drag-region>
        <div className="np-source-row">
          <span className="np-source-badge">{session?.playerFamily ?? "Aurora"}</span>
          {lyrics?.attribution && <span className="np-lrc-tag">Synced</span>}
        </div>
        <div className="np-title">{identity?.title ?? "Waiting for music..."}</div>
        <div className="np-artist">
          {identity?.artists.join(", ") || "Open Spotify, YouTube Music, or Apple Music"}
        </div>
        {activeLine && <div className="np-lyric-ticker">{activeLine}</div>}
        <div className="np-progress-track">
          <div
            className="np-progress-fill"
            style={{ width: `${progressPct}%`, background: palette.accent || "#ffffff" }}
          />
        </div>
      </div>

      <div className="np-controls">
        <button type="button" onClick={() => onControlMedia("previous")} title="Previous">
          <SkipBack size={15} />
        </button>
        <button
          type="button"
          className="np-play-btn"
          onClick={() => onControlMedia("play_pause")}
          title="Play / Pause"
        >
          {session?.timeline.status === "Playing" ? (
            <Pause size={16} />
          ) : (
            <Play size={16} />
          )}
        </button>
        <button type="button" onClick={() => onControlMedia("next")} title="Next">
          <SkipForward size={15} />
        </button>
      </div>
    </div>
  );
};
