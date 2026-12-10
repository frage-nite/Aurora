use aurora_core::{AudioFeatures, CoreError, MediaSessionProvider, MediaSessionSnapshot, PlaybackStatus};
#[cfg(target_os = "linux")]
use aurora_core::{classify_player_family, normalize_text, MediaTimeline, SessionCapabilities, TrackIdentity};
use serde::{Deserialize, Serialize};
#[cfg(target_os = "linux")]
use std::collections::HashMap;
#[cfg(target_os = "linux")]
use std::sync::atomic::Ordering;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
#[cfg(target_os = "linux")]
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;
use tokio::sync::mpsc;

#[derive(Debug, Error)]
pub enum LinuxPlatformError {
    #[error("MPRIS D-Bus error: {0}")]
    Dbus(String),
    #[error("Unsupported transport action: {0}")]
    UnsupportedAction(String),
    #[error("Autostart error: {0}")]
    Autostart(String),
    #[error("PipeWire audio capture error: {0}")]
    Audio(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinuxAudioSource {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinuxCompositorInfo {
    pub session_type: String,
    pub desktop: String,
    pub compositor: String,
    pub supports_global_overlay: bool,
    pub advisory_note: Option<String>,
}

#[cfg(target_os = "linux")]
fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub fn detect_linux_compositor() -> LinuxCompositorInfo {
    let session_type = std::env::var("XDG_SESSION_TYPE").unwrap_or_else(|_| "unknown".to_string());
    let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    let has_hyprland = std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").is_some();
    let has_niri = std::env::var_os("NIRI_SOCKET").is_some();
    let has_sway = std::env::var_os("SWAYSOCK").is_some();

    let compositor = if has_hyprland {
        "hyprland".to_string()
    } else if has_niri {
        "niri".to_string()
    } else if has_sway {
        "sway".to_string()
    } else if !desktop.is_empty() {
        desktop.to_lowercase()
    } else {
        session_type.to_lowercase()
    };

    let is_wayland = session_type.eq_ignore_ascii_case("wayland")
        || std::env::var_os("WAYLAND_DISPLAY").is_some();
    let advisory_note = if is_wayland {
        Some(
            "Wayland restricts global overlay coordinates; configure compositor window rules for Aurora overlay windows on Hyprland/niri or switch to windowed mode."
                .to_string(),
        )
    } else {
        None
    };

    LinuxCompositorInfo {
        session_type,
        desktop,
        compositor,
        supports_global_overlay: !is_wayland,
        advisory_note,
    }
}

pub fn map_mpris_playback_status(status: &str) -> PlaybackStatus {
    match status.trim().to_ascii_lowercase().as_str() {
        "playing" => PlaybackStatus::Playing,
        "paused" => PlaybackStatus::Paused,
        "stopped" => PlaybackStatus::Stopped,
        _ => PlaybackStatus::Stopped,
    }
}

pub fn build_desktop_autostart_entry(exec_path: &str) -> String {
    format!(
        "[Desktop Entry]\nType=Application\nVersion=1.0\nName=Aurora\nComment=Kinetic Lyrics & Screen-Border Lighting\nExec={}\nIcon=aurora\nTerminal=false\nCategories=AudioVideo;Audio;Music;\nX-GNOME-Autostart-enabled=true\n",
        exec_path
    )
}

#[cfg(target_os = "linux")]
pub struct LinuxMprisProvider;

#[cfg(target_os = "linux")]
impl LinuxMprisProvider {
    pub fn new() -> Self {
        Self
    }
}

#[cfg(target_os = "linux")]
impl Default for LinuxMprisProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "linux")]
fn metadata_string(map: &HashMap<String, zbus::zvariant::OwnedValue>, key: &str) -> Option<String> {
    let val = map.get(key)?;
    if let Ok(s) = <&str>::try_from(val) {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    None
}

#[cfg(target_os = "linux")]
fn metadata_artists(map: &HashMap<String, zbus::zvariant::OwnedValue>) -> Vec<String> {
    if let Some(val) = map.get("xesam:artist") {
        if let Ok(arr) = <Vec<String>>::try_from(val.clone()) {
            let cleaned: Vec<String> = arr
                .into_iter()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            if !cleaned.is_empty() {
                return cleaned;
            }
        }
        if let Ok(single) = <&str>::try_from(val) {
            let trimmed = single.trim();
            if !trimmed.is_empty() {
                return vec![trimmed.to_string()];
            }
        }
    }
    Vec::new()
}

#[cfg(target_os = "linux")]
fn metadata_duration_ms(map: &HashMap<String, zbus::zvariant::OwnedValue>) -> Option<u64> {
    let val = map.get("mpris:length")?;
    if let Ok(us) = <i64>::try_from(val) {
        if us > 0 {
            return Some((us / 1000) as u64);
        }
    }
    if let Ok(us) = <u64>::try_from(val) {
        if us > 0 {
            return Some(us / 1000);
        }
    }
    None
}

#[cfg(target_os = "linux")]
impl MediaSessionProvider for LinuxMprisProvider {
    fn list_sessions(&self, _now_monotonic_ms: u64) -> Result<Vec<MediaSessionSnapshot>, CoreError> {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|e| CoreError::BackendUnavailable(e.to_string()))?;
        rt.block_on(self.list_sessions_async())
            .map_err(CoreError::BackendUnavailable)
    }
}

#[cfg(target_os = "linux")]
impl LinuxMprisProvider {
    async fn list_sessions_async(&self) -> Result<Vec<MediaSessionSnapshot>, String> {
        let connection = zbus::Connection::session()
            .await
            .map_err(|e| format!("Failed to connect to D-Bus session bus: {e}"))?;

        let dbus_proxy = zbus::fdo::DBusProxy::new(&connection)
            .await
            .map_err(|e| format!("Failed to open DBusProxy: {e}"))?;

        let names = dbus_proxy
            .list_names()
            .await
            .map_err(|e| format!("Failed to list D-Bus names: {e}"))?;

        let mpris_names: Vec<String> = names
            .into_iter()
            .map(|n| n.to_string())
            .filter(|n| n.starts_with("org.mpris.MediaPlayer2."))
            .collect();

        let mut snapshots = Vec::new();
        for bus_name in mpris_names {
            let player_proxy = match zbus::Proxy::new(
                &connection,
                bus_name.as_str(),
                "/org/mpris/MediaPlayer2",
                "org.mpris.MediaPlayer2.Player",
            )
            .await
            {
                Ok(p) => p,
                Err(_) => continue,
            };

            let root_proxy = zbus::Proxy::new(
                &connection,
                bus_name.as_str(),
                "/org/mpris/MediaPlayer2",
                "org.mpris.MediaPlayer2",
            )
            .await
            .ok();

            let app_name = match root_proxy {
                Some(ref rp) => rp
                    .get_property::<String>("Identity")
                    .await
                    .unwrap_or_else(|_| {
                        bus_name
                            .trim_start_matches("org.mpris.MediaPlayer2.")
                            .to_string()
                    }),
                None => bus_name
                    .trim_start_matches("org.mpris.MediaPlayer2.")
                    .to_string(),
            };

            let playback_str = player_proxy
                .get_property::<String>("PlaybackStatus")
                .await
                .unwrap_or_else(|_| "Stopped".to_string());
            let status = map_mpris_playback_status(&playback_str);

            let position_us = player_proxy
                .get_property::<i64>("Position")
                .await
                .unwrap_or(0)
                .max(0);
            let rate = player_proxy
                .get_property::<f64>("Rate")
                .await
                .unwrap_or(1.0);
            let can_play = player_proxy
                .get_property::<bool>("CanPlay")
                .await
                .unwrap_or(true);
            let can_pause = player_proxy
                .get_property::<bool>("CanPause")
                .await
                .unwrap_or(true);
            let can_next = player_proxy
                .get_property::<bool>("CanGoNext")
                .await
                .unwrap_or(true);
            let can_prev = player_proxy
                .get_property::<bool>("CanGoPrevious")
                .await
                .unwrap_or(true);
            let can_seek = player_proxy
                .get_property::<bool>("CanSeek")
                .await
                .unwrap_or(false);

            let meta_map = player_proxy
                .get_property::<HashMap<String, zbus::zvariant::OwnedValue>>("Metadata")
                .await
                .unwrap_or_default();

            let title = metadata_string(&meta_map, "xesam:title").unwrap_or_default();
            let artists = metadata_artists(&meta_map);
            let album = metadata_string(&meta_map, "xesam:album");
            let artwork_uri = metadata_string(&meta_map, "mpris:artUrl");
            let track_id = metadata_string(&meta_map, "mpris:trackid");
            let duration_ms = metadata_duration_ms(&meta_map);
            let has_timeline = duration_ms.is_some() || position_us > 0;
            let now = now_epoch_ms();

            let identity = if !title.is_empty() {
                let normalized_title = normalize_text(&title);
                let normalized_artist = normalize_text(&artists.join(" "));
                Some(TrackIdentity {
                    track_id,
                    title,
                    artists,
                    album,
                    duration_ms,
                    source_app: bus_name.clone(),
                    normalized_title,
                    normalized_artist,
                    first_seen_at_ms: now,
                })
            } else {
                None
            };

            let player_family = classify_player_family(&bus_name, &app_name);
            snapshots.push(MediaSessionSnapshot {
                session_id: bus_name.clone(),
                app_id: bus_name,
                app_name,
                player_family,
                identity,
                timeline: MediaTimeline {
                    status,
                    position_ms: (position_us / 1000) as u64,
                    sampled_at_monotonic_ms: now,
                    playback_rate: if rate > 0.0 { rate } else { 1.0 },
                    duration_ms,
                    seekable: can_seek,
                    session_revision: now,
                },
                artwork_uri: artwork_uri.clone(),
                capabilities: SessionCapabilities {
                    has_timeline,
                    has_artwork: artwork_uri.is_some(),
                    can_play_pause: can_play || can_pause,
                    can_skip: can_next || can_prev,
                },
            });
        }

        Ok(snapshots)
    }
}

#[cfg(not(target_os = "linux"))]
pub struct LinuxMprisProvider;

#[cfg(not(target_os = "linux"))]
impl LinuxMprisProvider {
    pub fn new() -> Self {
        Self
    }
}

#[cfg(not(target_os = "linux"))]
impl Default for LinuxMprisProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(not(target_os = "linux"))]
impl MediaSessionProvider for LinuxMprisProvider {
    fn list_sessions(&self, _now_monotonic_ms: u64) -> Result<Vec<MediaSessionSnapshot>, CoreError> {
        Ok(Vec::new())
    }
}

#[cfg(target_os = "linux")]
pub async fn send_mpris_transport_action(
    session_id: &str,
    action: &str,
) -> Result<(), LinuxPlatformError> {
    let connection = zbus::Connection::session()
        .await
        .map_err(|e| LinuxPlatformError::Dbus(e.to_string()))?;

    let proxy = zbus::Proxy::new(
        &connection,
        session_id,
        "/org/mpris/MediaPlayer2",
        "org.mpris.MediaPlayer2.Player",
    )
    .await
    .map_err(|e| LinuxPlatformError::Dbus(e.to_string()))?;

    let method = match action {
        "play_pause" => "PlayPause",
        "play" => "Play",
        "pause" => "Pause",
        "next" => "Next",
        "previous" => "Previous",
        other => return Err(LinuxPlatformError::UnsupportedAction(other.to_string())),
    };

    proxy
        .call_noreply(method, &())
        .await
        .map_err(|e| LinuxPlatformError::Dbus(e.to_string()))?;
    Ok(())
}

#[cfg(not(target_os = "linux"))]
pub async fn send_mpris_transport_action(
    _session_id: &str,
    action: &str,
) -> Result<(), LinuxPlatformError> {
    Err(LinuxPlatformError::UnsupportedAction(format!(
        "MPRIS unavailable on non-Linux host ({action})"
    )))
}

#[cfg(target_os = "linux")]
pub fn set_start_at_login(enabled: bool, exe_path: &str) -> Result<(), LinuxPlatformError> {
    let autostart_dir = dirs::config_dir()
        .ok_or_else(|| LinuxPlatformError::Autostart("No XDG config_dir".to_string()))?
        .join("autostart");
    let desktop_file = autostart_dir.join("aurora.desktop");

    if enabled {
        std::fs::create_dir_all(&autostart_dir)
            .map_err(|e| LinuxPlatformError::Autostart(e.to_string()))?;
        let content = build_desktop_autostart_entry(exe_path);
        std::fs::write(&desktop_file, content)
            .map_err(|e| LinuxPlatformError::Autostart(e.to_string()))?;
    } else if desktop_file.exists() {
        std::fs::remove_file(&desktop_file)
            .map_err(|e| LinuxPlatformError::Autostart(e.to_string()))?;
    }
    Ok(())
}

#[cfg(not(target_os = "linux"))]
pub fn set_start_at_login(_enabled: bool, _exe_path: &str) -> Result<(), LinuxPlatformError> {
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn list_pipewire_monitor_sources() -> Result<Vec<LinuxAudioSource>, LinuxPlatformError> {
    let output = std::process::Command::new("pactl")
        .args(["list", "short", "sources"])
        .output();

    if let Ok(out) = output {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            let mut sources = Vec::new();
            for line in text.lines() {
                let cols: Vec<&str> = line.split_whitespace().collect();
                if cols.len() >= 2 {
                    let name = cols[1];
                    if name.contains(".monitor") {
                        sources.push(LinuxAudioSource {
                            id: name.to_string(),
                            name: name.to_string(),
                            is_default: sources.is_empty(),
                        });
                    }
                }
            }
            if !sources.is_empty() {
                return Ok(sources);
            }
        }
    }

    Ok(vec![LinuxAudioSource {
        id: "default-monitor".to_string(),
        name: "Default PipeWire Monitor".to_string(),
        is_default: true,
    }])
}

#[cfg(not(target_os = "linux"))]
pub fn list_pipewire_monitor_sources() -> Result<Vec<LinuxAudioSource>, LinuxPlatformError> {
    Ok(vec![LinuxAudioSource {
        id: "default-monitor".to_string(),
        name: "Default PipeWire Monitor".to_string(),
        is_default: true,
    }])
}

/// Captures PulseAudio/PipeWire monitor PCM stream via `parec` (pure in-memory, zero disk writes)
/// and emits smoothed FFT-less energy bands + beat pulse into `tx`.
#[cfg(target_os = "linux")]
pub fn run_pipewire_monitor_loop(
    source_id: Option<String>,
    stop_flag: Arc<AtomicBool>,
    tx: mpsc::Sender<AudioFeatures>,
) -> Result<(), LinuxPlatformError> {
    use std::io::Read;
    use std::process::{Command, Stdio};

    let mut args = vec![
        "--format=float32le".to_string(),
        "--rate=48000".to_string(),
        "--channels=2".to_string(),
        "--latency-msec=20".to_string(),
    ];
    if let Some(src) = source_id.filter(|s| !s.is_empty() && s != "default-monitor") {
        args.push(format!("--device={src}"));
    }

    let mut child = Command::new("parec")
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| LinuxPlatformError::Audio(format!("Failed to launch parec: {e}")))?;

    let mut stdout = child
        .stdout
        .take()
        .ok_or_else(|| LinuxPlatformError::Audio("parec stdout unavailable".to_string()))?;

    let mut buf = [0u8; 4096];
    let mut prev_low = 0.0f32;
    let mut prev_mid = 0.0f32;

    while !stop_flag.load(Ordering::Relaxed) {
        let n = match stdout.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(_) => break,
        };

        let sample_count = n / 4;
        if sample_count < 4 {
            continue;
        }
        let mut sum_sq = 0.0f32;
        let mut sum_low_diff = 0.0f32;
        let mut sum_high_diff = 0.0f32;
        let mut prev_s = 0.0f32;
        let mut lp = 0.0f32;

        for chunk in buf[..sample_count * 4].chunks_exact(4) {
            let s = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
            sum_sq += s * s;
            lp = lp * 0.92 + s * 0.08;
            let hp = s - lp;
            sum_low_diff += lp * lp;
            sum_high_diff += (hp - prev_s) * (hp - prev_s);
            prev_s = hp;
        }

        let count_f = sample_count as f32;
        let rms = (sum_sq / count_f).sqrt().clamp(0.0, 1.0);
        let low = ((sum_low_diff / count_f).sqrt() * 2.8).clamp(0.0, 1.0);
        let mid = (rms * 2.0).clamp(0.0, 1.0);
        let high = ((sum_high_diff / count_f).sqrt() * 1.4).clamp(0.0, 1.0);
        let onset = ((low - prev_low).max(0.0) * 1.8 + (mid - prev_mid).max(0.0) * 0.9).clamp(0.0, 1.0);
        prev_low = prev_low * 0.75 + low * 0.25;
        prev_mid = prev_mid * 0.75 + mid * 0.25;

        let feat = AudioFeatures {
            active: true,
            source_name: None,
            rms: (rms * 2.2).clamp(0.0, 1.0),
            peak: rms.max(low).clamp(0.0, 1.0),
            low,
            mid,
            high,
            beat_pulse: onset,
            sampled_at_ms: now_epoch_ms(),
        };
        if tx.blocking_send(feat).is_err() {
            break;
        }
    }

    let _ = child.kill();
    let _ = child.wait();
    Ok(())
}

#[cfg(not(target_os = "linux"))]
pub fn run_pipewire_monitor_loop(
    _source_id: Option<String>,
    _stop_flag: Arc<AtomicBool>,
    _tx: mpsc::Sender<AudioFeatures>,
) -> Result<(), LinuxPlatformError> {
    Err(LinuxPlatformError::Audio(
        "PipeWire monitor is only supported on Linux".to_string(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_mpris_statuses_cleanly() {
        assert_eq!(map_mpris_playback_status("Playing"), PlaybackStatus::Playing);
        assert_eq!(map_mpris_playback_status("Paused"), PlaybackStatus::Paused);
        assert_eq!(map_mpris_playback_status("Stopped"), PlaybackStatus::Stopped);
        assert_eq!(map_mpris_playback_status("unknown"), PlaybackStatus::Stopped);
    }

    #[test]
    fn builds_valid_desktop_autostart_entry() {
        let content = build_desktop_autostart_entry("/usr/bin/aurora");
        assert!(content.contains("Exec=/usr/bin/aurora"));
        assert!(content.contains("X-GNOME-Autostart-enabled=true"));
    }

    #[test]
    fn lists_at_least_default_pipewire_monitor() {
        let sources = list_pipewire_monitor_sources().expect("sources");
        assert!(!sources.is_empty());
    }
}
