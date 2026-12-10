use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackStatus {
    Playing,
    Paused,
    Buffering,
    #[default]
    Stopped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LyricsSyncKind {
    WordSynced,
    LineSynced,
    Plain,
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackIdentity {
    pub track_id: Option<String>,
    pub title: String,
    pub artists: Vec<String>,
    pub album: Option<String>,
    pub duration_ms: Option<u64>,
    pub source_app: String,
    pub normalized_title: String,
    pub normalized_artist: String,
    pub first_seen_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaTimeline {
    pub status: PlaybackStatus,
    pub position_ms: u64,
    pub sampled_at_monotonic_ms: u64,
    pub playback_rate: f64,
    pub duration_ms: Option<u64>,
    pub seekable: bool,
    pub session_revision: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionCapabilities {
    pub has_timeline: bool,
    pub has_artwork: bool,
    pub can_play_pause: bool,
    pub can_skip: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSessionSnapshot {
    pub session_id: String,
    pub app_id: String,
    pub app_name: String,
    pub player_family: String,
    pub identity: Option<TrackIdentity>,
    pub timeline: MediaTimeline,
    pub artwork_uri: Option<String>,
    pub capabilities: SessionCapabilities,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsWord {
    pub text: String,
    pub start_ms: Option<u64>,
    pub end_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsLine {
    pub id: String,
    pub start_ms: Option<u64>,
    pub end_ms: Option<u64>,
    pub text: String,
    pub words: Vec<LyricsWord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsDocument {
    pub track_key: String,
    pub language: Option<String>,
    pub kind: LyricsSyncKind,
    pub lines: Vec<LyricsLine>,
    pub plain_paragraphs: Vec<String>,
    pub provider: String,
    pub attribution: Option<String>,
    pub retrieved_at_ms: u64,
    pub confidence: f32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteTokens {
    pub primary: String,
    pub secondary: String,
    pub tertiary: String,
    pub glow: String,
    pub accent: String,
}

impl Default for PaletteTokens {
    fn default() -> Self {
        Self {
            primary: "#0f2034".to_string(),
            secondary: "#1e3750".to_string(),
            tertiary: "#091019".to_string(),
            glow: "#e28b5a".to_string(),
            accent: "#70a2d6".to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioFeatures {
    pub active: bool,
    pub source_name: Option<String>,
    pub rms: f32,
    pub peak: f32,
    pub low: f32,
    pub mid: f32,
    pub high: f32,
    pub beat_pulse: f32,
    pub sampled_at_ms: u64,
}

impl Default for AudioFeatures {
    fn default() -> Self {
        Self {
            active: false,
            source_name: None,
            rms: 0.0,
            peak: 0.0,
            low: 0.0,
            mid: 0.0,
            high: 0.0,
            beat_pulse: 0.0,
            sampled_at_ms: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserPreferences {
    // Lyrics Studio & Typography
    pub lyric_style: String,
    pub pinned_styles: Vec<String>,
    pub lyric_size_percent: u32,
    pub lyric_font: String,
    pub show_desktop_lyrics: bool,
    pub keep_screen_awake: bool,
    pub hide_from_capture: bool,
    pub enabled_monitors: Vec<String>,
    pub match_album_cover: bool,
    #[serde(default)]
    pub black_background: bool,
    pub lyric_text_color: String,
    pub lyric_highlight_color: String,
    pub lyric_secondary_color: String,

    // Screen-Border Lighting (Lumn controls)
    pub border_enabled: bool,
    pub border_theme: String,
    pub border_animation: String,
    pub border_thickness: u32,
    pub border_intensity: f32,
    pub border_auto_colors: bool,
    pub border_two_colors: bool,
    pub border_color_1: String,
    pub border_color_2: String,
    pub border_smooth_gradient: bool,
    pub border_invert_colors: bool,
    pub border_monitors: Vec<String>,
    pub show_now_playing_window: bool,
    pub pause_on_fullscreen: bool,
    pub hide_tray_icon: bool,
    pub start_at_login: bool,

    // Session, Lyrics Provider & Accessibility
    pub preferred_session_id: Option<String>,
    pub lyric_offset_ms: i64,
    pub remote_lyrics_enabled: bool,
    pub audio_analysis_enabled: bool,
    pub audio_source_id: Option<String>,
    pub high_contrast: bool,
    pub reduced_motion_override: bool,
    pub pause_animations: bool,
    pub cache_limit_mb: u64,
}

impl Default for UserPreferences {
    fn default() -> Self {
        Self {
            lyric_style: "ship".to_string(),
            pinned_styles: Vec::new(),
            lyric_size_percent: 100,
            lyric_font: "Segoe UI Variable".to_string(),
            show_desktop_lyrics: true,
            keep_screen_awake: false,
            hide_from_capture: false,
            enabled_monitors: Vec::new(),
            match_album_cover: true,
            black_background: false,
            lyric_text_color: "#ffffff".to_string(),
            lyric_highlight_color: "#ffffff".to_string(),
            lyric_secondary_color: "#9ca3af".to_string(),

            border_enabled: true,
            border_theme: "default".to_string(),
            border_animation: "ambient_drift".to_string(),
            border_thickness: 12,
            border_intensity: 0.72,
            border_auto_colors: true,
            border_two_colors: true,
            border_color_1: "#e28b5a".to_string(),
            border_color_2: "#6892d5".to_string(),
            border_smooth_gradient: true,
            border_invert_colors: false,
            border_monitors: Vec::new(),
            show_now_playing_window: false,
            pause_on_fullscreen: true,
            hide_tray_icon: false,
            start_at_login: false,

            preferred_session_id: None,
            lyric_offset_ms: 0,
            remote_lyrics_enabled: true,
            audio_analysis_enabled: false,
            audio_source_id: None,
            high_contrast: false,
            reduced_motion_override: false,
            pause_animations: false,
            cache_limit_mb: 64,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArbitratedSession {
    pub selected: Option<MediaSessionSnapshot>,
    pub all_sessions: Vec<MediaSessionSnapshot>,
    pub selection_reason: String,
}

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("media session backend unavailable: {0}")]
    BackendUnavailable(String),
    #[error("permission denied: {0}")]
    PermissionDenied(String),
}

pub trait MediaSessionProvider: Send + Sync {
    fn list_sessions(&self, now_monotonic_ms: u64) -> Result<Vec<MediaSessionSnapshot>, CoreError>;
}

/// Normalizes track strings for conservative matching and track identity keys.
pub fn normalize_text(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_space = true;
    for ch in input.chars() {
        if ch.is_alphanumeric() {
            for lower in ch.to_lowercase() {
                out.push(lower);
            }
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

pub fn classify_player_family(app_id: &str, app_name: &str) -> String {
    let combined = format!("{} {}", app_id.to_ascii_lowercase(), app_name.to_ascii_lowercase());
    if combined.contains("spotify") {
        "Spotify".to_string()
    } else if combined.contains("applemusic") || combined.contains("apple music") || combined.contains("itunes") {
        "Apple Music".to_string()
    } else if combined.contains("youtube") || combined.contains("ytmusic") {
        "YouTube Music".to_string()
    } else if combined.contains("chrome") || combined.contains("msedge") || combined.contains("edge")
        || combined.contains("firefox") || combined.contains("brave") || combined.contains("opera")
        || combined.contains("vivaldi") || combined.contains("chromium") || combined.contains("arc")
    {
        "Browser".to_string()
    } else if combined.contains("ryotunes") {
        "ryotunes".to_string()
    } else if combined.contains("vlc") {
        "VLC".to_string()
    } else if combined.contains("mpv") {
        "mpv".to_string()
    } else if app_name.trim().is_empty() {
        "Media Player".to_string()
    } else {
        app_name.trim().to_string()
    }
}

pub fn build_track_key(identity: &TrackIdentity) -> String {
    format!(
        "{}|{}|{}",
        identity.normalized_title,
        identity.normalized_artist,
        identity.duration_ms.unwrap_or(0) / 1000
    )
}

#[derive(Debug, Default)]
pub struct SessionArbiter;

impl SessionArbiter {
    pub fn select(
        sessions: &[MediaSessionSnapshot],
        preferred_session_id: Option<&str>,
    ) -> ArbitratedSession {
        if sessions.is_empty() {
            return ArbitratedSession {
                selected: None,
                all_sessions: Vec::new(),
                selection_reason: "No active media sessions detected".to_string(),
            };
        }

        if let Some(pinned_id) = preferred_session_id {
            if let Some(found) = sessions.iter().find(|s| s.session_id == pinned_id) {
                return ArbitratedSession {
                    selected: Some(found.clone()),
                    all_sessions: sessions.to_vec(),
                    selection_reason: format!("Pinned player: {}", found.app_name),
                };
            }
        }

        let mut ranked: Vec<&MediaSessionSnapshot> = sessions.iter().collect();
        fn rank_key(s: &MediaSessionSnapshot) -> (u8, u8, u64, &str) {
            let status_rank = match s.timeline.status {
                PlaybackStatus::Playing => 3,
                PlaybackStatus::Buffering => 2,
                PlaybackStatus::Paused => 1,
                PlaybackStatus::Stopped => 0,
            };
            let has_title = u8::from(
                s.identity
                    .as_ref()
                    .is_some_and(|id| !id.title.trim().is_empty()),
            );
            (
                status_rank,
                has_title,
                s.timeline.sampled_at_monotonic_ms,
                s.session_id.as_str(),
            )
        }
        ranked.sort_by(|a, b| rank_key(b).cmp(&rank_key(a)));

        let chosen = ranked[0].clone();
        let reason = match chosen.timeline.status {
            PlaybackStatus::Playing => format!("Active playing session: {}", chosen.app_name),
            PlaybackStatus::Buffering => format!("Buffering session: {}", chosen.app_name),
            PlaybackStatus::Paused => format!("Most recent paused session: {}", chosen.app_name),
            PlaybackStatus::Stopped => format!("Stopped session: {}", chosen.app_name),
        };

        ArbitratedSession {
            selected: Some(chosen),
            all_sessions: sessions.to_vec(),
            selection_reason: reason,
        }
    }
}

#[derive(Debug, Default, Clone)]
pub struct TimelineEstimator {
    last_track_key: Option<String>,
    last_session_id: Option<String>,
    last_revision: u64,
    base_position_ms: u64,
    base_sampled_at_ms: u64,
    status: PlaybackStatus,
    playback_rate: f64,
    duration_ms: Option<u64>,
}

impl TimelineEstimator {
    pub fn update_from_session(
        &mut self,
        session: &MediaSessionSnapshot,
        now_monotonic_ms: u64,
    ) {
        let track_key = session.identity.as_ref().map(build_track_key);
        let track_changed = track_key != self.last_track_key;
        let session_changed = Some(&session.session_id) != self.last_session_id.as_ref();
        let revision_changed = session.timeline.session_revision != self.last_revision;
        let status_changed = session.timeline.status != self.status;

        if track_changed || session_changed || revision_changed || status_changed {
            self.last_track_key = track_key;
            self.last_session_id = Some(session.session_id.clone());
            self.last_revision = session.timeline.session_revision;
            self.base_position_ms = session.timeline.position_ms;
            self.base_sampled_at_ms = if session.timeline.sampled_at_monotonic_ms > 0 {
                session.timeline.sampled_at_monotonic_ms
            } else {
                now_monotonic_ms
            };
            self.status = session.timeline.status;
            self.playback_rate = if session.timeline.playback_rate > 0.0 {
                session.timeline.playback_rate
            } else {
                1.0
            };
            self.duration_ms = session.timeline.duration_ms;
        }
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }

    pub fn estimate_ms(&self, now_monotonic_ms: u64, lyric_offset_ms: i64) -> u64 {
        let raw = if self.status == PlaybackStatus::Playing {
            let elapsed = now_monotonic_ms.saturating_sub(self.base_sampled_at_ms);
            let scaled = (elapsed as f64 * self.playback_rate).round() as u64;
            self.base_position_ms.saturating_add(scaled)
        } else {
            self.base_position_ms
        };

        let shifted = if lyric_offset_ms >= 0 {
            raw.saturating_add(lyric_offset_ms as u64)
        } else {
            raw.saturating_sub(lyric_offset_ms.unsigned_abs())
        };

        match self.duration_ms {
            Some(dur) if dur > 0 => shifted.min(dur),
            _ => shifted,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_session(
        id: &str,
        app: &str,
        status: PlaybackStatus,
        title: &str,
        sampled_at: u64,
        position_ms: u64,
    ) -> MediaSessionSnapshot {
        MediaSessionSnapshot {
            session_id: id.to_string(),
            app_id: id.to_string(),
            app_name: app.to_string(),
            player_family: classify_player_family(id, app),
            identity: if title.is_empty() {
                None
            } else {
                Some(TrackIdentity {
                    track_id: None,
                    title: title.to_string(),
                    artists: vec!["Artist".to_string()],
                    album: None,
                    duration_ms: Some(180_000),
                    source_app: app.to_string(),
                    normalized_title: normalize_text(title),
                    normalized_artist: "artist".to_string(),
                    first_seen_at_ms: sampled_at,
                })
            },
            timeline: MediaTimeline {
                status,
                position_ms,
                sampled_at_monotonic_ms: sampled_at,
                playback_rate: 1.0,
                duration_ms: Some(180_000),
                seekable: true,
                session_revision: 1,
            },
            artwork_uri: None,
            capabilities: SessionCapabilities {
                has_timeline: true,
                has_artwork: false,
                can_play_pause: true,
                can_skip: true,
            },
        }
    }

    #[test]
    fn classifies_browsers_spotify_apple_music_and_ryotunes() {
        assert_eq!(classify_player_family("Spotify.exe", "Spotify"), "Spotify");
        assert_eq!(classify_player_family("AppleInc.AppleMusicWin", "Apple Music"), "Apple Music");
        assert_eq!(classify_player_family("chrome.exe", "Google Chrome"), "Browser");
        assert_eq!(classify_player_family("msedge.exe", "Microsoft Edge"), "Browser");
        assert_eq!(classify_player_family("org.mpris.MediaPlayer2.ryotunes", "ryotunes"), "ryotunes");
    }

    #[test]
    fn arbiter_prefers_pinned_then_playing_then_paused() {
        let s1 = make_session("vlc", "VLC", PlaybackStatus::Paused, "Track A", 500, 1000);
        let s2 = make_session("spotify", "Spotify", PlaybackStatus::Playing, "Track B", 400, 2000);
        let sessions = vec![s1, s2];

        let auto = SessionArbiter::select(&sessions, None);
        assert_eq!(auto.selected.as_ref().unwrap().session_id, "spotify");

        let pinned = SessionArbiter::select(&sessions, Some("vlc"));
        assert_eq!(pinned.selected.as_ref().unwrap().session_id, "vlc");
        assert!(pinned.selection_reason.contains("Pinned"));
    }

    #[test]
    fn timeline_estimator_advances_and_freezes_properly() {
        let mut est = TimelineEstimator::default();
        let playing = make_session("s", "Spotify", PlaybackStatus::Playing, "Song", 1000, 10_000);
        est.update_from_session(&playing, 1000);
        assert_eq!(est.estimate_ms(3500, 0), 12_500);
        assert_eq!(est.estimate_ms(3500, -500), 12_000);

        let mut paused = playing;
        paused.timeline.status = PlaybackStatus::Paused;
        paused.timeline.position_ms = 12_500;
        paused.timeline.sampled_at_monotonic_ms = 3500;
        paused.timeline.session_revision = 2;
        est.update_from_session(&paused, 3500);
        assert_eq!(est.estimate_ms(9999, 0), 12_500);
    }
}
