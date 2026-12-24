import React, { useState } from "react";
import { SkipBack, SkipForward, Music2 } from "lucide-react";
import { AuroraAppState } from "../types/aurora";
import { computeActiveFrame } from "../utils/wordSync";
import { AnimatedPlayIcon } from "./AnimatedPlayIcon";

interface NowPlayingWindowProps {
  appState: AuroraAppState;
  positionMs: number;
  onControlMedia: (action: "play_pause" | "next" | "previous") => void;
  onSeekMedia?: (positionMs: number) => void;
}

function formatCompactTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

export const NowPlayingWindow: React.FC<NowPlayingWindowProps> = ({
  appState,
  positionMs,
  onControlMedia,
  onSeekMedia,
}) => {
  const { arbitrated, lyrics, palette, audioFeatures } = appState;
  const session = arbitrated.selected;
  const identity = session?.identity;
  const isPlaying =
    session?.timeline.status === "Playing" ||
    (session?.timeline.status === "Buffering" && audioFeatures.active);
  const [scrubMs, setScrubMs] = useState<number | null>(null);

  const activeLine =
    lyrics && lyrics.lines.length > 0
      ? computeActiveFrame(lyrics, positionMs).line?.text ?? ""
      : "";

  const durationMs = session?.timeline.durationMs ?? identity?.durationMs ?? 0;
  const shownMs =
    durationMs > 0 ? Math.min(durationMs, Math.max(0, scrubMs ?? positionMs)) : 0;
  const progressPct =
    durationMs > 0 ? Math.min(100, Math.max(0, (shownMs / durationMs) * 100)) : 0;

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
          {durationMs > 0 && (
            <span className="np-time-readout">
              {formatCompactTime(shownMs)} / {formatCompactTime(durationMs)}
            </span>
          )}
        </div>
        <div className="np-title">{identity?.title ?? "Waiting for music..."}</div>
        <div className="np-artist">
          {identity?.artists.join(", ") || "Open Spotify, YouTube Music, or Apple Music"}
        </div>
        {activeLine && <div className="np-lyric-ticker">{activeLine}</div>}
        {durationMs > 0 && onSeekMedia ? (
          <input
            type="range"
            min={0}
            max={durationMs}
            step={500}
            value={Math.round(shownMs)}
            className="np-seek-slider"
            style={
              {
                "--seek-pct": `${progressPct.toFixed(2)}%`,
                "--seek-accent": palette.accent || "#ffffff",
              } as React.CSSProperties
            }
            aria-label="Seek track position"
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setScrubMs(Number(e.target.value))}
            onPointerUp={(e) => {
              const nextMs = Number((e.target as HTMLInputElement).value);
              setScrubMs(null);
              onSeekMedia(nextMs);
            }}
            onKeyUp={(e) => {
              const nextMs = Number((e.target as HTMLInputElement).value);
              setScrubMs(null);
              onSeekMedia(nextMs);
            }}
          />
        ) : (
          <div className="np-progress-track">
            <div
              className="np-progress-fill"
              style={{ width: `${progressPct}%`, background: palette.accent || "#ffffff" }}
            />
          </div>
        )}
      </div>

      <div className="np-controls">
        <button type="button" onClick={() => onControlMedia("previous")} title="Previous">
          <SkipBack size={15} />
        </button>
        <button
          type="button"
          className={`np-play-btn ${isPlaying ? "is-playing" : "is-paused"}`}
          onClick={() => onControlMedia("play_pause")}
          title={isPlaying ? "Pause" : "Play"}
        >
          <AnimatedPlayIcon isPlaying={isPlaying} size={16} />
        </button>
        <button type="button" onClick={() => onControlMedia("next")} title="Next">
          <SkipForward size={15} />
        </button>
      </div>
    </div>
  );
};
