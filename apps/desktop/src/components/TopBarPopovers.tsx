import React, { useEffect, useRef } from "react";
import {
  Activity,
  Check,
  Monitor,
  Moon,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Shield,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import { FONT_OPTIONS } from "../data/stylesCatalog";
import { AuroraAppState, UserPreferences } from "../types/aurora";
import {
  SAKURA_BORDER_PRESETS,
  resolveBorderGlowColors,
} from "../utils/borderColors";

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
  onRefreshSessions: () => void;
  onRetryLyrics: () => void;
  onImportLrc: (content: string) => void;
  onClearCache: () => void;
  onExportDiagnostics: () => void;
  onQuit: () => void;
}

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
  onRefreshSessions,
  onRetryLyrics,
  onImportLrc,
  onClearCache,
  onExportDiagnostics,
  onQuit,
}) => {
  const { preferences: prefs, monitors, arbitrated, palette, audioFeatures, audioSources } =
    appState;
  const activeColorSlotRef = useRef<1 | 2>(1);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  return (
    <header className="studio-topbar">
      {/* Left Brand Pill */}
      <div className="topbar-left">
        <div className="brand-pill">
          <span className="brand-aurora-dot" />
          <span className="brand-title">Aurora</span>
        </div>
      </div>

      {/* Center 5-Pill Floating Control Bar */}
      <nav className="topbar-center-pills" aria-label="Studio controls">
        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "size" ? "is-open" : ""}`}
          onClick={() => togglePopover("size")}
        >
          <Sliders size={14} />
          <span>Size</span>
        </button>

        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "font" ? "is-open" : ""}`}
          onClick={() => togglePopover("font")}
        >
          <Type size={14} />
          <span>Font</span>
        </button>

        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "screen" ? "is-open" : ""}`}
          onClick={() => togglePopover("screen")}
        >
          <Monitor size={14} />
          <span>Screen</span>
        </button>

        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "aesthetics" ? "is-open" : ""}`}
          onClick={() => togglePopover("aesthetics")}
        >
          <Palette size={14} />
          <span>Aesthetics</span>
        </button>

        <button
          type="button"
          className={`glass-pill-btn ${activePopover === "border" ? "is-open" : ""} ${
            prefs.borderEnabled ? "is-enabled-glow" : ""
          }`}
          onClick={() => togglePopover("border")}
        >
          <Sparkles size={14} />
          <span>Border</span>
        </button>
      </nav>

      {/* Right Status & Players Cluster */}
      <div className="topbar-right">
        <button
          type="button"
          className={`glass-pill-btn source-status-pill ${
            activePopover === "players" ? "is-open" : ""
          }`}
          onClick={() => togglePopover("players")}
          title="Media players & transport"
        >
          <span
            className={`status-indicator-dot ${
              selectedSession?.timeline.status === "Playing" ? "playing" : "idle"
            }`}
          />
          <span>
            {selectedSession ? selectedSession.playerFamily : "No player active"}
          </span>
        </button>

        <button
          type="button"
          className={`glass-icon-btn ${prefs.audioAnalysisEnabled ? "is-active-audio" : ""}`}
          onClick={() =>
            onUpdatePrefs({ audioAnalysisEnabled: !prefs.audioAnalysisEnabled })
          }
          title={
            prefs.audioAnalysisEnabled
              ? "Audio sync active (in-memory only)"
              : "Enable opt-in audio sync"
          }
        >
          <Activity size={15} />
        </button>
      </div>

      {/* Popover Backdrop */}
      {activePopover && (
        <div
          className="popover-backdrop"
          onClick={() => setActivePopover(null)}
        />
      )}

      {/* Popover Panels */}
      {activePopover === "size" && (
        <div className="studio-popover popover-center" role="dialog" aria-label="Lyric Size">
          <div className="popover-head">
            <span>Lyric Scale</span>
            <strong>{prefs.lyricSizePercent}%</strong>
          </div>
          <div className="slider-row">
            <button
              type="button"
              className="mini-step-btn"
              onClick={() =>
                onUpdatePrefs({
                  lyricSizePercent: Math.max(85, prefs.lyricSizePercent - 5),
                })
              }
            >
              -
            </button>
            <input
              type="range"
              min={85}
              max={140}
              step={1}
              value={prefs.lyricSizePercent}
              onChange={(e) =>
                onUpdatePrefs({ lyricSizePercent: Number(e.target.value) })
              }
            />
            <button
              type="button"
              className="mini-step-btn"
              onClick={() =>
                onUpdatePrefs({
                  lyricSizePercent: Math.min(140, prefs.lyricSizePercent + 5),
                })
              }
            >
              +
            </button>
          </div>
        </div>
      )}

      {activePopover === "font" && (
        <div className="studio-popover popover-center popover-wide" role="dialog" aria-label="Lyric Font">
          <div className="popover-head">
            <span>Typography</span>
            <small>Synced across studio & desktop overlay</small>
          </div>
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
                  <div>
                    <div className="font-preview-name" style={{ fontFamily: f.familyCss }}>
                      {f.label}
                    </div>
                  </div>
                  {selected && <Check size={15} />}
                </button>
              );
            })}
          </div>
          <div className="popover-footnote">
            The phone-screen style always uses the system typeface.
          </div>
        </div>
      )}

      {activePopover === "screen" && (
        <div className="studio-popover popover-center popover-wide" role="dialog" aria-label="Screen & Overlays">
          <div className="popover-head">
            <span>Desktop Overlays</span>
          </div>

          <label className="toggle-row">
            <span>Show desktop lyrics overlay</span>
            <input
              type="checkbox"
              checked={prefs.showDesktopLyrics}
              onChange={(e) =>
                onUpdatePrefs({ showDesktopLyrics: e.target.checked })
              }
            />
          </label>

          <label className="toggle-row">
            <span>Floating Now Playing card</span>
            <input
              type="checkbox"
              checked={prefs.showNowPlayingWindow}
              onChange={(e) =>
                onUpdatePrefs({ showNowPlayingWindow: e.target.checked })
              }
            />
          </label>

          <label className="toggle-row">
            <span className="inline-flex-label">
              <Sun size={14} /> Keep screen awake
            </span>
            <input
              type="checkbox"
              checked={prefs.keepScreenAwake}
              onChange={(e) =>
                onUpdatePrefs({ keepScreenAwake: e.target.checked })
              }
            />
          </label>

          <label className="toggle-row">
            <span className="inline-flex-label">
              <Shield size={14} /> Hide from screen capture
            </span>
            <input
              type="checkbox"
              checked={prefs.hideFromCapture}
              onChange={(e) =>
                onUpdatePrefs({ hideFromCapture: e.target.checked })
              }
            />
          </label>

          <div className="popover-divider" />
          <div className="popover-subhead">Lyric Displays</div>
          <div className="chip-group">
            <button
              type="button"
              className={`chip-btn ${
                prefs.enabledMonitors.includes("all") ? "is-active" : ""
              }`}
              onClick={() => toggleMonitorSelection("enabledMonitors", "all")}
            >
              All Displays
            </button>
            {monitors.map((m) => {
              const active =
                prefs.enabledMonitors.includes("all") ||
                prefs.enabledMonitors.includes(m.id) ||
                (prefs.enabledMonitors.length === 0 && m.isPrimary);
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`chip-btn ${active ? "is-active" : ""}`}
                  onClick={() => toggleMonitorSelection("enabledMonitors", m.id)}
                >
                  {m.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activePopover === "aesthetics" && (
        <div className="studio-popover popover-center popover-wide" role="dialog" aria-label="Aesthetics & Lyrics">
          <div className="popover-head">
            <span>Aesthetics & Colors</span>
          </div>

          <label className="toggle-row">
            <span className="inline-flex-label">
              <Moon size={13} /> Pitch-black background
            </span>
            <input
              type="checkbox"
              checked={prefs.blackBackground}
              onChange={(e) =>
                onUpdatePrefs({ blackBackground: e.target.checked })
              }
            />
          </label>
          <div className="popover-footnote">
            Covers desktop apps with a solid #000000 backdrop for pure black music & lyrics.
          </div>

          <div className="popover-divider" />

          <label className="toggle-row">
            <span>Match album cover palette</span>
            <input
              type="checkbox"
              checked={prefs.matchAlbumCover}
              onChange={(e) =>
                onUpdatePrefs({ matchAlbumCover: e.target.checked })
              }
            />
          </label>

          <div className="palette-strip">
            {[palette.primary, palette.secondary, palette.glow, palette.accent].map(
              (hex, i) => (
                <span
                  key={i}
                  className="palette-chip"
                  style={{ background: hex }}
                  title={hex}
                />
              )
            )}
          </div>

          {!prefs.matchAlbumCover && (
            <>
              <div className="color-pickers-row">
                <label>
                  <span>Lyric text</span>
                  <input
                    type="color"
                    value={prefs.lyricTextColor}
                    onChange={(e) =>
                      onUpdatePrefs({ lyricTextColor: e.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Highlight</span>
                  <input
                    type="color"
                    value={prefs.lyricHighlightColor}
                    onChange={(e) =>
                      onUpdatePrefs({ lyricHighlightColor: e.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Secondary text</span>
                  <input
                    type="color"
                    value={prefs.lyricSecondaryColor}
                    onChange={(e) =>
                      onUpdatePrefs({ lyricSecondaryColor: e.target.value })
                    }
                  />
                </label>
              </div>
              <div className="reset-colors-row">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() =>
                    onUpdatePrefs({
                      lyricTextColor: "#ffffff",
                      lyricHighlightColor: "#ffffff",
                      lyricSecondaryColor: "#9ca3af",
                    })
                  }
                >
                  Reset colors
                </button>
              </div>
            </>
          )}
          <div className="popover-footnote">
            The phone-screen style always uses its own colors.
          </div>

          <div className="popover-divider" />
          <div className="popover-subhead">Sync & Accessibility</div>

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
            <strong>{prefs.lyricOffsetMs}ms</strong>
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

          <label className="toggle-row">
            <span>Fetch synced lyrics (LRCLIB)</span>
            <input
              type="checkbox"
              checked={prefs.remoteLyricsEnabled}
              onChange={(e) =>
                onUpdatePrefs({ remoteLyricsEnabled: e.target.checked })
              }
            />
          </label>

          <label className="toggle-row">
            <span>High contrast text</span>
            <input
              type="checkbox"
              checked={prefs.highContrast}
              onChange={(e) =>
                onUpdatePrefs({ highContrast: e.target.checked })
              }
            />
          </label>

          <label className="toggle-row">
            <span>Reduced motion</span>
            <input
              type="checkbox"
              checked={prefs.reducedMotionOverride}
              onChange={(e) =>
                onUpdatePrefs({ reducedMotionOverride: e.target.checked })
              }
            />
          </label>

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
              className="secondary-btn"
              onClick={onRetryLyrics}
            >
              <RefreshCw size={12} /> Retry Lyrics
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={13} /> Import .lrc
            </button>
            <button type="button" className="secondary-btn" onClick={onClearCache}>
              <Trash2 size={13} /> Clear Cache
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={onExportDiagnostics}
            >
              Diagnostics
            </button>
          </div>
        </div>
      )}

      {activePopover === "border" && (
        <div
          className="studio-popover popover-center popover-border-studio"
          role="dialog"
          aria-label="Border Lighting Studio"
        >
          <div className="popover-head">
            <span>Screen-Border Lighting</span>
            <label className="switch-inline">
              <input
                type="checkbox"
                checked={prefs.borderEnabled}
                onChange={(e) =>
                  onUpdatePrefs({ borderEnabled: e.target.checked })
                }
              />
              <span>{prefs.borderEnabled ? "On" : "Off"}</span>
            </label>
          </div>

          <div className="popover-subhead">Theme</div>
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

          <div className="popover-subhead">Animation</div>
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
                className={`seg-btn ${
                  prefs.borderAnimation === anim.id ? "is-active" : ""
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
                    ? "WASAPI/PipeWire Sync Live"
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
              <strong>{prefs.borderThickness}px</strong>
            </div>
            <input
              type="range"
              min={4}
              max={36}
              value={prefs.borderThickness}
              onChange={(e) =>
                onUpdatePrefs({ borderThickness: Number(e.target.value) })
              }
            />
          </div>

          <div className="slider-col">
            <div className="popover-head">
              <span>Glow Intensity</span>
              <strong>{Math.round(prefs.borderIntensity * 100)}%</strong>
            </div>
            <input
              type="range"
              min={15}
              max={100}
              value={Math.round(prefs.borderIntensity * 100)}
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
                  <div className="popover-subhead">Sakura Glow Harmonies</div>
                  <div className="sakura-preset-grid">
                    {SAKURA_BORDER_PRESETS.map((preset) => {
                      const isSelected = activeSakuraPreset?.id === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={`swatch-btn sakura-swatch-btn ${
                            isSelected ? "is-selected" : ""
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
                    Bloom disables album auto-adjust and uses only Sakura-complementing glow colors.
                  </div>
                </div>
              );
            })()
          ) : (
            <>
              <label className="toggle-row">
                <span>Auto-extract colors from album</span>
                <input
                  type="checkbox"
                  checked={prefs.borderAutoColors}
                  onChange={(e) =>
                    onUpdatePrefs({ borderAutoColors: e.target.checked })
                  }
                />
              </label>

              {!prefs.borderAutoColors && (
                <div className="wheel-section">
                  <div className="dual-swatches">
                    <button
                      type="button"
                      className={`swatch-btn ${
                        activeColorSlotRef.current === 1 ? "is-selected" : ""
                      }`}
                      onClick={() => {
                        activeColorSlotRef.current = 1;
                      }}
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
                        className={`swatch-btn ${
                          activeColorSlotRef.current === 2 ? "is-selected" : ""
                        }`}
                        onClick={() => {
                          activeColorSlotRef.current = 2;
                        }}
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
                      activeColorSlotRef.current === 1
                        ? prefs.borderColor1
                        : prefs.borderColor2
                    }
                    onChange={(hex) => {
                      if (activeColorSlotRef.current === 1) {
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
            <label className="toggle-row compact">
              <span>2 colors</span>
              <input
                type="checkbox"
                checked={prefs.borderTwoColors}
                onChange={(e) =>
                  onUpdatePrefs({ borderTwoColors: e.target.checked })
                }
              />
            </label>
            <label className="toggle-row compact">
              <span>Smooth gradient</span>
              <input
                type="checkbox"
                checked={prefs.borderSmoothGradient}
                onChange={(e) =>
                  onUpdatePrefs({ borderSmoothGradient: e.target.checked })
                }
              />
            </label>
            <label className="toggle-row compact">
              <span>Invert colors</span>
              <input
                type="checkbox"
                checked={prefs.borderInvertColors}
                onChange={(e) =>
                  onUpdatePrefs({ borderInvertColors: e.target.checked })
                }
              />
            </label>
            <label className="toggle-row compact">
              <span>Pause on fullscreen</span>
              <input
                type="checkbox"
                checked={prefs.pauseOnFullscreen}
                onChange={(e) =>
                  onUpdatePrefs({ pauseOnFullscreen: e.target.checked })
                }
              />
            </label>
            <label className="toggle-row compact">
              <span>Hide tray icon</span>
              <input
                type="checkbox"
                checked={prefs.hideTrayIcon}
                onChange={(e) =>
                  onUpdatePrefs({ hideTrayIcon: e.target.checked })
                }
              />
            </label>
            <label className="toggle-row compact">
              <span>Start at login</span>
              <input
                type="checkbox"
                checked={prefs.startAtLogin}
                onChange={(e) =>
                  onUpdatePrefs({ startAtLogin: e.target.checked })
                }
              />
            </label>
          </div>

          <div className="popover-divider" />
          <div className="popover-subhead">Border Displays</div>
          <div className="chip-group">
            <button
              type="button"
              className={`chip-btn ${
                prefs.borderMonitors.includes("all") ? "is-active" : ""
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

      {activePopover === "players" && (
        <div className="studio-popover popover-right popover-wide" role="dialog" aria-label="Media Players">
          <div className="popover-head">
            <span>Active Media Sessions</span>
            <button
              type="button"
              className="secondary-btn"
              onClick={onRefreshSessions}
            >
              <RefreshCw size={12} /> Refresh
            </button>
          </div>

          {selectedSession && (
            <div className="transport-card">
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
                  className="play-primary"
                  onClick={() => onControlMedia("play_pause")}
                  title="Play / Pause"
                >
                  {selectedSession.timeline.status === "Playing" ? (
                    <Pause size={15} />
                  ) : (
                    <Play size={15} />
                  )}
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
                Play music in YouTube Music, Chrome/Edge, Spotify, Apple Music, VLC, or ryotunes to sync live lyrics.
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
