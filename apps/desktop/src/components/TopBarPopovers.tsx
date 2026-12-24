import React, { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Activity,
  Check,
  Minus,
  Music,
  RefreshCw,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { FONT_OPTIONS } from "../data/stylesCatalog";
import { AuroraAppState, UserPreferences } from "../types/aurora";
import {
  SAKURA_BORDER_PRESETS,
  resolveBorderGlowColors,
} from "../utils/borderColors";
import { LiveClockAnchor, resolveAnchoredTargetMs } from "../utils/wordSync";
import { AnimatedPlayIcon } from "./AnimatedPlayIcon";

function formatTimeMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

export type ActivePopover =
  | null
  | "size"
  | "font"
  | "screen"
  | "aesthetics"
  | "border"
  | "players";

interface TopBarPopoversProps {
  activePopover: ActivePopover;
  setActivePopover: (p: ActivePopover) => void;
  appState: AuroraAppState;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onControlMedia: (action: "play_pause" | "next" | "previous") => void;
  onSeekMedia: (positionMs: number) => void;
  clockAnchorRef?: React.RefObject<LiveClockAnchor | null>;
  onRefreshSessions: () => void;
  onRetryLyrics: () => void;
  onImportLrc: (content: string) => void;
  onClearCache: () => void;
  onExportDiagnostics: () => void;
  onQuit: () => void;
}

const VerciSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  compact?: boolean;
  ariaLabel?: string;
}> = ({ checked, onChange, compact = false, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    className={`verci-switch ${checked ? "is-on" : ""} ${compact ? "is-compact" : ""}`}
    onClick={() => onChange(!checked)}
  >
    <span className="verci-switch-thumb" />
  </button>
);

function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number, k = (n + h / 60) % 6) =>
    v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
  const toHex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(f(5))}${toHex(f(3))}${toHex(f(1))}`;
}

const HsvColorWheel: React.FC<{
  color: string;
  onChange: (hex: string) => void;
}> = ({ color, onChange }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = canvas.width;
    const r = size / 2;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - r;
        const dy = y - r;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) * 4;
        if (dist > r) {
          img.data[idx + 3] = 0;
          continue;
        }
        let hue = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (hue < 0) hue += 360;
        const sat = Math.min(1, dist / r);
        const hex = hsvToHex(hue, sat, 1);
        img.data[idx] = parseInt(hex.slice(1, 3), 16);
        img.data[idx + 1] = parseInt(hex.slice(3, 5), 16);
        img.data[idx + 2] = parseInt(hex.slice(5, 7), 16);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, []);

  const pickAt = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const r = rect.width / 2;
    const dx = clientX - (rect.left + r);
    const dy = clientY - (rect.top + r);
    let hue = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (hue < 0) hue += 360;
    const sat = Math.min(1, Math.sqrt(dx * dx + dy * dy) / r);
    onChange(hsvToHex(hue, sat, 1));
  };

  return (
    <div className="color-wheel-wrap">
      <canvas
        ref={canvasRef}
        width={136}
        height={136}
        className="color-wheel-canvas"
        onPointerDown={(e) => {
          draggingRef.current = true;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          pickAt(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) pickAt(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
      />
      <div className="wheel-selected-readout">
        <span className="swatch-dot" style={{ background: color }} />
        <code>{color.toUpperCase()}</code>
      </div>
    </div>
  );
};

export const TopBarPopovers: React.FC<TopBarPopoversProps> = ({
  activePopover,
  setActivePopover,
  appState,
  onUpdatePrefs,
  onControlMedia,
  onSeekMedia,
  clockAnchorRef,
  onRefreshSessions,
  onRetryLyrics,
  onImportLrc,
  onClearCache,
  onExportDiagnostics,
  onQuit,
}) => {
  const { preferences: prefs, monitors, arbitrated, palette, audioFeatures, audioSources } =
    appState;
  const [activeColorSlot, setActiveColorSlot] = useState<1 | 2>(1);
  const [liveTrackPosMs, setLiveTrackPosMs] = useState<number>(0);
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

  const handleMinimize = () => {
    if (isTauri) void getCurrentWindow().minimize();
  };
  const handleToggleMaximize = () => {
    if (isTauri) void getCurrentWindow().toggleMaximize();
  };
  const handleCloseWindow = () => {
    if (isTauri) void getCurrentWindow().close();
  };

  const togglePopover = (p: ActivePopover) => {
    setActivePopover(activePopover === p ? null : p);
  };

  const toggleMonitorSelection = (field: "enabledMonitors" | "borderMonitors", monId: string) => {
    const current = prefs[field];
    if (monId === "all") {
      onUpdatePrefs({ [field]: current.includes("all") ? [] : ["all"] });
      return;
    }
    const stripped = current.filter((m) => m !== "all");
    const next = stripped.includes(monId)
      ? stripped.filter((m) => m !== monId)
      : [...stripped, monId];
    onUpdatePrefs({ [field]: next });
  };

  const selectedSession = arbitrated.selected;
  const isPlayingLive =
    selectedSession?.timeline.status === "Playing" ||
    (selectedSession?.timeline.status === "Buffering" && audioFeatures.active);
  const trackDurationMs =
    selectedSession?.timeline.durationMs ?? selectedSession?.identity?.durationMs ?? 0;

  useEffect(() => {
    if (activePopover !== "players" || !selectedSession) return;
    const syncNow = () => {
      const anchor = clockAnchorRef?.current;
      const pos = anchor
        ? resolveAnchoredTargetMs(anchor, performance.now())
        : selectedSession.timeline.positionMs;
      setLiveTrackPosMs(pos);
    };
    syncNow();
    if (!isPlayingLive) return;
    const timer = window.setInterval(syncNow, 180);
    return () => window.clearInterval(timer);
  }, [
    activePopover,
    selectedSession?.sessionId,
    selectedSession?.timeline.positionMs,
    isPlayingLive,
    clockAnchorRef,
  ]);
  const sizePct = Math.round(((prefs.lyricSizePercent - 85) / (140 - 85)) * 100);
  const thickPct = Math.round(((prefs.borderThickness - 4) / (36 - 4)) * 100);
  const intensityPct = Math.round(((Math.round(prefs.borderIntensity * 100) - 15) / (100 - 15)) * 100);

  return (
    <header className="studio-topbar" data-tauri-drag-region>
      {/* Left Clean Wordmark */}
      <div className="topbar-left" data-tauri-drag-region>
        <span className="brand-wordmark" data-tauri-drag-region>Aurora</span>
      </div>

      {/* Center Clean Floating Glass Capsule */}
      <nav className="topbar-center-pills" aria-label="Studio controls">
        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "size" ? "is-open" : ""}`}
          onClick={() => togglePopover("size")}
        >
          <span>Size</span>
        </button>

        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "font" ? "is-open" : ""}`}
          onClick={() => togglePopover("font")}
        >
          <span>Font</span>
        </button>

        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "screen" ? "is-open" : ""}`}
          onClick={() => togglePopover("screen")}
        >
          <span>Screen</span>
        </button>

        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "aesthetics" ? "is-open" : ""}`}
          onClick={() => togglePopover("aesthetics")}
        >
          <span>Aesthetics</span>
        </button>

        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "border" ? "is-open" : ""} ${prefs.borderEnabled ? "is-enabled-dot" : ""
            }`}
          onClick={() => togglePopover("border")}
        >
          <span>Border</span>
          {prefs.borderEnabled && <span className="pill-active-dot" aria-hidden="true" />}
        </button>
      </nav>

      {/* Right Dual Glass Capsules + Minimal Integrated Caption Controls */}
      <div className="topbar-right-group">
        <div className="topbar-right">
          <button
            type="button"
            className={`topbar-capsule-btn source-capsule ${activePopover === "players" ? "is-open" : ""
              }`}
            onClick={() => togglePopover("players")}
            title={
              selectedSession
                ? `${selectedSession.playerFamily} (${selectedSession.timeline.status})`
                : "Media players & transport"
            }
          >
            <span className="capsule-icon-badge">
              <Music size={15} strokeWidth={1.9} />
              <span
                className={`badge-dot ${selectedSession?.timeline.status === "Playing" ? "playing" : "idle"
                  }`}
              />
            </span>
            <span className="capsule-label">
              {selectedSession ? selectedSession.playerFamily : "Players"}
            </span>
          </button>

          <div className="topbar-utility-capsule">
            <button
              type="button"
              className={`capsule-icon-btn ${prefs.audioAnalysisEnabled ? "is-active-audio" : ""}`}
              onClick={() =>
                onUpdatePrefs({ audioAnalysisEnabled: !prefs.audioAnalysisEnabled })
              }
              title={
                prefs.audioAnalysisEnabled
                  ? "Audio sync active (in-memory only)"
                  : "Enable opt-in audio sync"
              }
            >
              <Activity size={15} strokeWidth={1.9} />
            </button>

            <button
              type="button"
              className="capsule-icon-btn"
              onClick={onRefreshSessions}
              title="Refresh active media players"
            >
              <RefreshCw size={14} strokeWidth={1.9} />
            </button>
          </div>
        </div>

        <div className="topbar-win-controls" aria-label="Window controls">
          <button
            type="button"
            className="win-caption-btn"
            onClick={handleMinimize}
            title="Minimize"
            aria-label="Minimize window"
          >
            <Minus size={13} strokeWidth={1.35} />
          </button>
          <button
            type="button"
            className="win-caption-btn"
            onClick={handleToggleMaximize}
            title="Maximize"
            aria-label="Maximize or restore window"
          >
            <Square size={10} strokeWidth={1.35} />
          </button>
          <button
            type="button"
            className="win-caption-btn is-close"
            onClick={handleCloseWindow}
            title="Close"
            aria-label="Close window"
          >
            <X size={13} strokeWidth={1.35} />
          </button>
        </div>
      </div>

      {/* Popover Backdrop */}
      {activePopover && (
        <div
          className="popover-backdrop"
          onClick={() => setActivePopover(null)}
        />
      )}

      {/* Size Popover (Verci matched: A ---o--- A + % / Reset) */}
      {activePopover === "size" && (
        <div className="studio-popover popover-right" role="dialog" aria-label="Lyric Size">
          <div className="verci-size-row">
            <span className="size-glyph-sm" aria-hidden="true">A</span>
            <input
              type="range"
              className="verci-slider"
              min={85}
              max={140}
              step={1}
              value={prefs.lyricSizePercent}
              style={{ "--val": `${sizePct}%` } as React.CSSProperties}
              onChange={(e) =>
                onUpdatePrefs({ lyricSizePercent: Number(e.target.value) })
              }
              aria-label="Lyric size percentage"
            />
            <span className="size-glyph-lg" aria-hidden="true">A</span>
          </div>
          <div className="verci-size-footer">
            <span className="size-readout">{prefs.lyricSizePercent}%</span>
            <button
              type="button"
              className="verci-pill-btn"
              onClick={() => onUpdatePrefs({ lyricSizePercent: 100 })}
            >
              Reset
            </button>
          </div>
        </div>
      )}

      {/* Font Popover (Verci matched clean typeface rows) */}
      {activePopover === "font" && (
        <div className="studio-popover popover-right popover-font" role="dialog" aria-label="Lyric Font">
          <div className="font-list">
            {FONT_OPTIONS.map((f) => {
              const selected =
                prefs.lyricFont.toLowerCase() === f.id.toLowerCase();
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`font-option-row ${selected ? "is-selected" : ""}`}
                  onClick={() => onUpdatePrefs({ lyricFont: f.id })}
                >
                  <span className="font-preview-name" style={{ fontFamily: f.familyCss }}>
                    {f.label}
                  </span>
                  {selected && <Check size={15} strokeWidth={2.2} />}
                </button>
              );
            })}
          </div>
          <div className="popover-footnote">
            The phone-screen style always uses the system typeface.
          </div>
        </div>
      )}

      {/* Screen Popover (Verci matched pill switches + Show on) */}
      {activePopover === "screen" && (
        <div className="studio-popover popover-right" role="dialog" aria-label="Screen & Overlays">
          <div className="verci-toggle-row">
            <div className="verci-toggle-copy">
              <span>Show lyrics</span>
              <small>Floating desktop overlay.</small>
            </div>
            <VerciSwitch
              checked={prefs.showDesktopLyrics}
              onChange={(val) => onUpdatePrefs({ showDesktopLyrics: val })}
              ariaLabel="Show desktop lyrics overlay"
            />
          </div>

          <div className="verci-toggle-row">
            <div className="verci-toggle-copy">
              <span>Now Playing card</span>
              <small>Compact floating mini-player.</small>
            </div>
            <VerciSwitch
              checked={prefs.showNowPlayingWindow}
              onChange={(val) => onUpdatePrefs({ showNowPlayingWindow: val })}
              ariaLabel="Floating Now Playing card"
            />
          </div>

          <div className="verci-toggle-row">
            <div className="verci-toggle-copy">
              <span>Keep the screen awake</span>
              <small>While music is playing.</small>
            </div>
            <VerciSwitch
              checked={prefs.keepScreenAwake}
              onChange={(val) => onUpdatePrefs({ keepScreenAwake: val })}
              ariaLabel="Keep screen awake"
            />
          </div>

          <div className="verci-toggle-row">
            <div className="verci-toggle-copy">
              <span>Hide from screen capture</span>
            </div>
            <VerciSwitch
              checked={prefs.hideFromCapture}
              onChange={(val) => onUpdatePrefs({ hideFromCapture: val })}
              ariaLabel="Hide from screen capture"
            />
          </div>

          <div className="popover-divider" />
          <div className="verci-section-label">Show on</div>

          <div className="verci-toggle-row">
            <div className="verci-toggle-copy">
              <span>All Displays</span>
            </div>
            <VerciSwitch
              checked={prefs.enabledMonitors.includes("all")}
              onChange={() => toggleMonitorSelection("enabledMonitors", "all")}
              ariaLabel="All Displays"
            />
          </div>

          {monitors.map((m) => {
            const active =
              prefs.enabledMonitors.includes("all") ||
              prefs.enabledMonitors.includes(m.id) ||
              (prefs.enabledMonitors.length === 0 && m.isPrimary);
            return (
              <div key={m.id} className="verci-toggle-row">
                <div className="verci-toggle-copy">
                  <span>{m.name}</span>
                </div>
                <VerciSwitch
                  checked={active}
                  onChange={() => toggleMonitorSelection("enabledMonitors", m.id)}
                  ariaLabel={m.name}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Aesthetics Popover (Verci matched switches + circular swatch dots + Reset colors) */}
      {activePopover === "aesthetics" && (
        <div className="studio-popover popover-right" role="dialog" aria-label="Aesthetics & Lyrics">
          <div className="verci-toggle-row">
            <div className="verci-toggle-copy">
              <span>Match the album cover</span>
              <small>Colors follow whatever is playing.</small>
            </div>
            <VerciSwitch
              checked={prefs.matchAlbumCover}
              onChange={(val) => onUpdatePrefs({ matchAlbumCover: val })}
              ariaLabel="Match the album cover"
            />
          </div>

          <div className="popover-divider" />

          <div className={`verci-color-list ${prefs.matchAlbumCover ? "is-dimmed" : ""}`}>
            <label className="verci-color-row">
              <span>Lyric text</span>
              <span
                className="verci-color-dot"
                style={{ backgroundColor: prefs.lyricTextColor }}
              >
                <input
                  type="color"
                  value={prefs.lyricTextColor}
                  onChange={(e) =>
                    onUpdatePrefs({
                      matchAlbumCover: false,
                      lyricTextColor: e.target.value,
                    })
                  }
                />
              </span>
            </label>

            <label className="verci-color-row">
              <span>Highlight</span>
              <span
                className="verci-color-dot"
                style={{ backgroundColor: prefs.lyricHighlightColor }}
              >
                <input
                  type="color"
                  value={prefs.lyricHighlightColor}
                  onChange={(e) =>
                    onUpdatePrefs({
                      matchAlbumCover: false,
                      lyricHighlightColor: e.target.value,
                    })
                  }
                />
              </span>
            </label>

            <label className="verci-color-row">
              <span>Secondary text</span>
              <span
                className="verci-color-dot"
                style={{ backgroundColor: prefs.lyricSecondaryColor }}
              >
                <input
                  type="color"
                  value={prefs.lyricSecondaryColor}
                  onChange={(e) =>
                    onUpdatePrefs({
                      matchAlbumCover: false,
                      lyricSecondaryColor: e.target.value,
                    })
                  }
                />
              </span>
            </label>

            <div className="reset-colors-row">
              <button
                type="button"
                className="verci-pill-btn"
                onClick={() =>
                  onUpdatePrefs({
                    matchAlbumCover: false,
                    lyricTextColor: "#ffffff",
                    lyricHighlightColor: "#ffffff",
                    lyricSecondaryColor: "#9ca3af",
                  })
                }
              >
                Reset colors
              </button>
            </div>
          </div>

          <div className="popover-divider" />

          <div className="verci-toggle-row">
            <div className="verci-toggle-copy">
              <span>Pitch-black background</span>
              <small>Solid #000000 backdrop for pure black.</small>
            </div>
            <VerciSwitch
              checked={prefs.blackBackground}
              onChange={(val) => onUpdatePrefs({ blackBackground: val })}
              ariaLabel="Pitch-black background"
            />
          </div>

          <div className="popover-divider" />
          <div className="verci-section-label">Sync & Accessibility</div>

          <div className="slider-row compact">
            <span>Timing offset</span>
            <button
              type="button"
              className="mini-step-btn"
              onClick={() =>
                onUpdatePrefs({ lyricOffsetMs: prefs.lyricOffsetMs - 100 })
              }
            >
              -100ms
            </button>
            <strong className="tabular-readout">{prefs.lyricOffsetMs}ms</strong>
            <button
              type="button"
              className="mini-step-btn"
              onClick={() =>
                onUpdatePrefs({ lyricOffsetMs: prefs.lyricOffsetMs + 100 })
              }
            >
              +100ms
            </button>
          </div>

          <div className="verci-toggle-row compact">
            <span>Fetch synced lyrics (LRCLIB)</span>
            <VerciSwitch
              compact
              checked={prefs.remoteLyricsEnabled}
              onChange={(val) => onUpdatePrefs({ remoteLyricsEnabled: val })}
              ariaLabel="Fetch synced lyrics"
            />
          </div>

          <div className="verci-toggle-row compact">
            <span>High contrast text</span>
            <VerciSwitch
              compact
              checked={prefs.highContrast}
              onChange={(val) => onUpdatePrefs({ highContrast: val })}
              ariaLabel="High contrast text"
            />
          </div>

          <div className="verci-toggle-row compact">
            <span>Reduced motion</span>
            <VerciSwitch
              compact
              checked={prefs.reducedMotionOverride}
              onChange={(val) => onUpdatePrefs({ reducedMotionOverride: val })}
              ariaLabel="Reduced motion"
            />
          </div>

          <div className="popover-actions-row">
            <input
              ref={fileInputRef}
              type="file"
              accept=".lrc,.txt"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                file.text().then((txt) => onImportLrc(txt));
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="verci-pill-btn"
              onClick={onRetryLyrics}
            >
              <RefreshCw size={12} /> Retry
            </button>
            <button
              type="button"
              className="verci-pill-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={12} /> Import .lrc
            </button>
            <button type="button" className="verci-pill-btn" onClick={onClearCache}>
              <Trash2 size={12} /> Clear Cache
            </button>
            <button
              type="button"
              className="verci-pill-btn"
              onClick={onExportDiagnostics}
            >
              Diagnostics
            </button>
          </div>
        </div>
      )}

      {/* Border Popover (Unified Verci glass aesthetic) */}
      {activePopover === "border" && (
        <div
          className="studio-popover popover-right popover-border-studio"
          role="dialog"
          aria-label="Border Lighting Studio"
        >
          <div className="verci-toggle-row">
            <div className="verci-toggle-copy">
              <span>Screen-Border Lighting</span>
              <small>Ambient 4-edge frame illumination.</small>
            </div>
            <VerciSwitch
              checked={prefs.borderEnabled}
              onChange={(val) => onUpdatePrefs({ borderEnabled: val })}
              ariaLabel="Screen-Border Lighting"
            />
          </div>

          <div className="popover-divider" />
          <div className="verci-section-label">Theme</div>
          <div className="segmented-row">
            {[
              { id: "default", label: "Default" },
              { id: "corners_only", label: "Corners Only" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`seg-btn ${prefs.borderTheme === t.id ? "is-active" : ""}`}
                onClick={() => onUpdatePrefs({ borderTheme: t.id })}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="verci-section-label">Animation</div>
          <div className="segmented-row wrap">
            {[
              { id: "music_sync", label: "Music Sync" },
              { id: "ambient_drift", label: "Ambient Drift" },
              { id: "breathing", label: "Breathing" },
              { id: "static", label: "Static" },
            ].map((anim) => (
              <button
                key={anim.id}
                type="button"
                className={`seg-btn ${prefs.borderAnimation === anim.id ? "is-active" : ""
                  }`}
                onClick={() => onUpdatePrefs({ borderAnimation: anim.id })}
              >
                {anim.label}
              </button>
            ))}
          </div>

          {prefs.borderAnimation === "music_sync" && (
            <div className="audio-sync-banner">
              <div className="audio-meter-row">
                <Activity size={13} />
                <span>
                  {audioFeatures.active
                    ? "WASAPI Audio Sync Live"
                    : "Listening for audio..."}
                </span>
                <div className="meter-track">
                  <div
                    className="meter-fill"
                    style={{
                      width: `${Math.round(
                        Math.min(1, audioFeatures.rms * 1.4 + audioFeatures.beatPulse * 0.5) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
              {audioSources.length > 0 && (
                <select
                  className="source-select"
                  value={prefs.audioSourceId ?? ""}
                  onChange={(e) =>
                    onUpdatePrefs({
                      audioSourceId: e.target.value || null,
                    })
                  }
                >
                  {audioSources.map((src) => (
                    <option key={src.id} value={src.id}>
                      {src.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="slider-col">
            <div className="popover-head">
              <span>Thickness</span>
              <strong className="tabular-readout">{prefs.borderThickness}px</strong>
            </div>
            <input
              type="range"
              className="verci-slider"
              min={4}
              max={36}
              value={prefs.borderThickness}
              style={{ "--val": `${thickPct}%` } as React.CSSProperties}
              onChange={(e) =>
                onUpdatePrefs({ borderThickness: Number(e.target.value) })
              }
            />
          </div>

          <div className="slider-col">
            <div className="popover-head">
              <span>Glow Intensity</span>
              <strong className="tabular-readout">{Math.round(prefs.borderIntensity * 100)}%</strong>
            </div>
            <input
              type="range"
              className="verci-slider"
              min={15}
              max={100}
              value={Math.round(prefs.borderIntensity * 100)}
              style={{ "--val": `${intensityPct}%` } as React.CSSProperties}
              onChange={(e) =>
                onUpdatePrefs({ borderIntensity: Number(e.target.value) / 100 })
              }
            />
          </div>

          {prefs.lyricStyle === "web" ? (
            (() => {
              const { activeSakuraPreset } = resolveBorderGlowColors(prefs, palette);
              return (
                <div className="sakura-border-section">
                  <div className="verci-section-label">Lavender &amp; Sage Glow Harmonies</div>
                  <div className="sakura-preset-grid">
                    {SAKURA_BORDER_PRESETS.map((preset) => {
                      const isSelected = activeSakuraPreset?.id === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={`swatch-btn sakura-swatch-btn ${isSelected ? "is-selected" : ""
                            }`}
                          onClick={() =>
                            onUpdatePrefs({
                              borderColor1: preset.c1,
                              borderColor2: preset.c2,
                            })
                          }
                        >
                          <span className="sakura-pair-dots" aria-hidden="true">
                            <span
                              className="swatch-dot"
                              style={{ background: preset.c1 }}
                            />
                            <span
                              className="swatch-dot"
                              style={{ background: preset.c2 }}
                            />
                          </span>
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="popover-footnote">
                    Bloom disables album auto-adjust and uses lavender &amp; sage glow colors matching its flowers.
                  </div>
                </div>
              );
            })()
          ) : (
            <>
              <div className="verci-toggle-row compact">
                <span>Auto-extract colors from album</span>
                <VerciSwitch
                  compact
                  checked={prefs.borderAutoColors}
                  onChange={(val) => onUpdatePrefs({ borderAutoColors: val })}
                  ariaLabel="Auto-extract colors from album"
                />
              </div>

              {!prefs.borderAutoColors && (
                <div className="wheel-section">
                  <div className="dual-swatches">
                    <button
                      type="button"
                      className={`swatch-btn ${activeColorSlot === 1 ? "is-selected" : ""
                        }`}
                      onClick={() => setActiveColorSlot(1)}
                    >
                      <span
                        className="swatch-dot"
                        style={{ background: prefs.borderColor1 }}
                      />
                      <span>Color 1</span>
                    </button>
                    {prefs.borderTwoColors && (
                      <button
                        type="button"
                        className={`swatch-btn ${activeColorSlot === 2 ? "is-selected" : ""
                          }`}
                        onClick={() => setActiveColorSlot(2)}
                      >
                        <span
                          className="swatch-dot"
                          style={{ background: prefs.borderColor2 }}
                        />
                        <span>Color 2</span>
                      </button>
                    )}
                  </div>
                  <HsvColorWheel
                    color={
                      activeColorSlot === 1
                        ? prefs.borderColor1
                        : prefs.borderColor2
                    }
                    onChange={(hex) => {
                      if (activeColorSlot === 1) {
                        onUpdatePrefs({ borderColor1: hex });
                      } else {
                        onUpdatePrefs({ borderColor2: hex });
                      }
                    }}
                  />
                </div>
              )}
            </>
          )}

          <div className="two-col-checks">
            <div className="verci-toggle-row compact">
              <span>2 colors</span>
              <VerciSwitch
                compact
                checked={prefs.borderTwoColors}
                onChange={(val) => onUpdatePrefs({ borderTwoColors: val })}
                ariaLabel="2 colors"
              />
            </div>
            <div className="verci-toggle-row compact">
              <span>Smooth gradient</span>
              <VerciSwitch
                compact
                checked={prefs.borderSmoothGradient}
                onChange={(val) => onUpdatePrefs({ borderSmoothGradient: val })}
                ariaLabel="Smooth gradient"
              />
            </div>
            <div className="verci-toggle-row compact">
              <span>Invert colors</span>
              <VerciSwitch
                compact
                checked={prefs.borderInvertColors}
                onChange={(val) => onUpdatePrefs({ borderInvertColors: val })}
                ariaLabel="Invert colors"
              />
            </div>
            <div className="verci-toggle-row compact">
              <span>Pause fullscreen</span>
              <VerciSwitch
                compact
                checked={prefs.pauseOnFullscreen}
                onChange={(val) => onUpdatePrefs({ pauseOnFullscreen: val })}
                ariaLabel="Pause on fullscreen"
              />
            </div>
            <div className="verci-toggle-row compact">
              <span>Hide tray icon</span>
              <VerciSwitch
                compact
                checked={prefs.hideTrayIcon}
                onChange={(val) => onUpdatePrefs({ hideTrayIcon: val })}
                ariaLabel="Hide tray icon"
              />
            </div>
            <div className="verci-toggle-row compact">
              <span>Start at login</span>
              <VerciSwitch
                compact
                checked={prefs.startAtLogin}
                onChange={(val) => onUpdatePrefs({ startAtLogin: val })}
                ariaLabel="Start at login"
              />
            </div>
          </div>

          <div className="popover-divider" />
          <div className="verci-section-label">Border Displays</div>
          <div className="chip-group">
            <button
              type="button"
              className={`chip-btn ${prefs.borderMonitors.includes("all") ? "is-active" : ""
                }`}
              onClick={() => toggleMonitorSelection("borderMonitors", "all")}
            >
              All Displays
            </button>
            {monitors.map((m) => {
              const active =
                prefs.borderMonitors.includes("all") ||
                prefs.borderMonitors.includes(m.id) ||
                (prefs.borderMonitors.length === 0 && m.isPrimary);
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`chip-btn ${active ? "is-active" : ""}`}
                  onClick={() => toggleMonitorSelection("borderMonitors", m.id)}
                >
                  {m.name}
                </button>
              );
            })}
          </div>

          <div className="popover-footer-quit">
            <button type="button" className="danger-btn" onClick={onQuit}>
              Quit Aurora
            </button>
          </div>
        </div>
      )}

      {/* Players Popover */}
      {activePopover === "players" && (
        <div className="studio-popover popover-right" role="dialog" aria-label="Media Players">
          <div className="popover-head">
            <span>Active Media Sessions</span>
            <button
              type="button"
              className="verci-pill-btn"
              onClick={onRefreshSessions}
            >
              <RefreshCw size={12} /> Refresh
            </button>
          </div>

          {selectedSession && (
            <div className="transport-card">
              <div className="transport-top-row">
                {selectedSession.artworkUri && (
                  <img
                    src={selectedSession.artworkUri}
                    alt="Cover"
                    className="transport-art"
                  />
                )}
                <div className="transport-meta">
                  <strong>{selectedSession.identity?.title || "Unknown Track"}</strong>
                  <span>
                    {selectedSession.identity?.artists.join(", ") ||
                      selectedSession.playerFamily}
                  </span>
                </div>
                <div className="transport-controls">
                  <button
                    type="button"
                    onClick={() => onControlMedia("previous")}
                    title="Previous"
                  >
                    <SkipBack size={15} />
                  </button>
                  <button
                    type="button"
                    className={`play-primary ${isPlayingLive ? "is-playing" : "is-paused"}`}
                    onClick={() => onControlMedia("play_pause")}
                    title={isPlayingLive ? "Pause" : "Play"}
                  >
                    <AnimatedPlayIcon isPlaying={isPlayingLive} size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onControlMedia("next")}
                    title="Next"
                  >
                    <SkipForward size={15} />
                  </button>
                </div>
              </div>

              {trackDurationMs > 0 && (() => {
                const shownMs = Math.min(
                  trackDurationMs,
                  Math.max(0, scrubMs ?? liveTrackPosMs)
                );
                const pct = Math.min(100, Math.max(0, (shownMs / trackDurationMs) * 100));
                return (
                  <div className="transport-seek-row">
                    <span className="transport-time">{formatTimeMs(shownMs)}</span>
                    <input
                      type="range"
                      min={0}
                      max={trackDurationMs}
                      step={500}
                      value={Math.round(shownMs)}
                      className="transport-seek-slider"
                      style={{ "--seek-pct": `${pct.toFixed(2)}%` } as React.CSSProperties}
                      aria-label="Seek track position"
                      onChange={(e) => {
                        const nextMs = Number(e.target.value);
                        setScrubMs(nextMs);
                      }}
                      onPointerUp={(e) => {
                        const nextMs = Number((e.target as HTMLInputElement).value);
                        setScrubMs(null);
                        setLiveTrackPosMs(nextMs);
                        onSeekMedia(nextMs);
                      }}
                      onKeyUp={(e) => {
                        const nextMs = Number((e.target as HTMLInputElement).value);
                        setScrubMs(null);
                        setLiveTrackPosMs(nextMs);
                        onSeekMedia(nextMs);
                      }}
                    />
                    <span className="transport-time">{formatTimeMs(trackDurationMs)}</span>
                  </div>
                );
              })()}
            </div>
          )}

          <div className="session-list">
            <button
              type="button"
              className={`session-row ${!prefs.preferredSessionId ? "is-selected" : ""}`}
              onClick={() => onUpdatePrefs({ preferredSessionId: null })}
            >
              <span>Auto-select best active player</span>
              {!prefs.preferredSessionId && <Check size={14} />}
            </button>

            {arbitrated.allSessions.map((sess) => {
              const pinned = prefs.preferredSessionId === sess.sessionId;
              return (
                <button
                  key={sess.sessionId}
                  type="button"
                  className={`session-row ${pinned ? "is-selected" : ""}`}
                  onClick={() =>
                    onUpdatePrefs({ preferredSessionId: sess.sessionId })
                  }
                >
                  <div>
                    <div className="session-name">
                      {sess.playerFamily} — {sess.timeline.status}
                    </div>
                    <div className="session-track">
                      {sess.identity?.title || "No track title"}
                    </div>
                  </div>
                  {pinned && <Check size={14} />}
                </button>
              );
            })}

            {arbitrated.allSessions.length === 0 && (
              <div className="empty-sessions-note">
                Play music in YouTube Music, Chrome/Edge, Spotify, Apple Music, or VLC to sync live lyrics.
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
