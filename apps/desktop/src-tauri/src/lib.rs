use aurora_core::{
    build_track_key, normalize_text, ArbitratedSession, AudioFeatures, LyricsDocument,
    LyricsSyncKind, MediaSessionProvider, PaletteTokens, PlaybackStatus, SessionArbiter,
    TrackIdentity, UserPreferences,
};
use aurora_lyrics::{parse_lrc, LrclibProvider};
use aurora_visuals::{
    extract_palette_from_bytes, validate_artwork_uri, ArtworkCache, AudioFeatureSmoother,
    ValidatedArtworkUri,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, EventTarget, Manager, PhysicalPosition, PhysicalSize, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tokio::sync::Mutex;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct BorderCursorEvent {
    x: f64,
    y: f64,
    active: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorDescriptor {
    pub id: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSourceDescriptor {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompositorStatus {
    pub platform: String,
    pub session_type: String,
    pub compositor: String,
    pub supports_global_overlay: bool,
    pub advisory_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuroraAppState {
    pub arbitrated: ArbitratedSession,
    pub lyrics: Option<LyricsDocument>,
    pub palette: PaletteTokens,
    pub audio_features: AudioFeatures,
    pub preferences: UserPreferences,
    pub monitors: Vec<MonitorDescriptor>,
    pub audio_sources: Vec<AudioSourceDescriptor>,
    pub compositor: CompositorStatus,
    pub fullscreen_paused: bool,
    pub lyrics_loading: bool,
    pub runtime_notice: Option<String>,
    pub emitted_at_monotonic_ms: u64,
}

struct TimelineAnchor {
    session_id: String,
    track_key: String,
    last_gsmtc_pos_ms: u64,
    anchor_pos_ms: u64,
    anchor_mono_ms: u64,
    playback_rate: f64,
    was_playing: bool,
}

const MAX_MEMORY_CACHE_ENTRIES: usize = 96;
const NEGATIVE_LYRICS_TTL: Duration = Duration::from_secs(300);

fn insert_bounded_cache<V>(map: &mut HashMap<String, V>, key: String, value: V) {
    if map.len() >= MAX_MEMORY_CACHE_ENTRIES && !map.contains_key(&key) {
        if let Some(evict_key) = map.keys().next().cloned() {
            map.remove(&evict_key);
        }
    }
    map.insert(key, value);
}

fn is_negatively_cached(map: &mut HashMap<String, Instant>, key: &str, now: Instant) -> bool {
    if let Some(&cached_at) = map.get(key) {
        if now.saturating_duration_since(cached_at) < NEGATIVE_LYRICS_TTL {
            return true;
        }
        map.remove(key);
    }
    false
}

#[derive(Clone, Default)]
struct AudioTargetConfig {
    border_labels: Vec<String>,
    lyrics_labels: Vec<String>,
    send_to_main: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionEventPayload {
    seq: u64,
    arbitrated: ArbitratedSession,
    emitted_at_monotonic_ms: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TimelineEventPayload {
    seq: u64,
    session_id: Option<String>,
    status: PlaybackStatus,
    position_ms: u64,
    sampled_at_monotonic_ms: u64,
    playback_rate: f64,
    duration_ms: Option<u64>,
    emitted_at_monotonic_ms: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LyricsEventPayload {
    seq: u64,
    lyrics: Option<LyricsDocument>,
    lyrics_loading: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PaletteEventPayload {
    seq: u64,
    palette: PaletteTokens,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PreferencesEventPayload {
    seq: u64,
    preferences: UserPreferences,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MonitorsEventPayload {
    seq: u64,
    monitors: Vec<MonitorDescriptor>,
    fullscreen_paused: bool,
    runtime_notice: Option<String>,
}

#[derive(Default)]
struct EmittedChannelHashes {
    seq: u64,
    session: u64,
    timeline: u64,
    lyrics: u64,
    palette: u64,
    preferences: u64,
    monitors: u64,
}

#[derive(Default)]
struct IncrementalBatch {
    session: Option<SessionEventPayload>,
    timeline: Option<TimelineEventPayload>,
    lyrics: Option<LyricsEventPayload>,
    palette: Option<PaletteEventPayload>,
    preferences: Option<PreferencesEventPayload>,
    monitors: Option<MonitorsEventPayload>,
}

struct BackendRuntime {
    start_instant: Instant,
    arbitrated: ArbitratedSession,
    timeline_anchor: Option<TimelineAnchor>,
    lyrics: Option<LyricsDocument>,
    lyrics_cache: HashMap<String, LyricsDocument>,
    lyrics_negative_cache: HashMap<String, Instant>,
    lyrics_in_flight: HashSet<String>,
    active_lyrics_abort: Option<(String, tauri::async_runtime::JoinHandle<()>)>,
    lyrics_loading: bool,
    palette: PaletteTokens,
    palette_cache: HashMap<String, PaletteTokens>,
    palette_in_flight: HashSet<String>,
    active_art_key: Option<String>,
    emitted_channels: EmittedChannelHashes,
    monitor_poll_tick: u8,
    audio_features: AudioFeatures,
    audio_smoother: AudioFeatureSmoother,
    preferences: UserPreferences,
    monitors: Vec<MonitorDescriptor>,
    audio_sources: Vec<AudioSourceDescriptor>,
    compositor: CompositorStatus,
    fullscreen_paused: bool,
    runtime_notice: Option<String>,
    artwork_cache: ArtworkCache,
    prefs_path: PathBuf,
    audio_stop_flag: Option<Arc<AtomicBool>>,
    exiting: Arc<AtomicBool>,
}

impl BackendRuntime {
    fn now_monotonic_ms(&self) -> u64 {
        self.start_instant.elapsed().as_millis() as u64
    }

    fn snapshot(&self) -> AuroraAppState {
        AuroraAppState {
            arbitrated: self.arbitrated.clone(),
            lyrics: self.lyrics.clone(),
            palette: self.palette.clone(),
            audio_features: self.audio_features.clone(),
            preferences: self.preferences.clone(),
            monitors: self.monitors.clone(),
            audio_sources: self.audio_sources.clone(),
            compositor: self.compositor.clone(),
            fullscreen_paused: self.fullscreen_paused,
            lyrics_loading: self.lyrics_loading,
            runtime_notice: self.runtime_notice.clone(),
            emitted_at_monotonic_ms: self.now_monotonic_ms(),
        }
    }
}

#[derive(Clone)]
struct BorderTargetState {
    label: String,
    monitor: MonitorDescriptor,
    black_background: bool,
    border_hwnd: isize,
    lyrics_hwnd: Option<isize>,
    now_playing_hwnd: Option<isize>,
}

type SharedRuntime = Arc<Mutex<BackendRuntime>>;
type ActiveBorderTargets = Arc<std::sync::RwLock<Arc<Vec<BorderTargetState>>>>;
type ActiveAudioTargets = Arc<std::sync::RwLock<Arc<AudioTargetConfig>>>;

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn config_paths() -> (PathBuf, PathBuf) {
    let base_config = dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("aurora");
    let base_cache = dirs::cache_dir()
        .unwrap_or_else(|| base_config.clone())
        .join("aurora")
        .join("artwork");
    let _ = std::fs::create_dir_all(&base_config);
    let _ = std::fs::create_dir_all(&base_cache);
    (base_config.join("preferences.json"), base_cache)
}

fn load_preferences(path: &PathBuf) -> UserPreferences {
    if let Ok(raw) = std::fs::read_to_string(path) {
        if let Ok(prefs) = serde_json::from_str::<UserPreferences>(&raw) {
            return prefs;
        }
    }
    UserPreferences::default()
}

fn save_preferences(path: &PathBuf, prefs: &UserPreferences) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(prefs) {
        let _ = std::fs::write(path, json);
    }
}

fn decode_base64_str(input: &str) -> Option<Vec<u8>> {
    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.len() % 4 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    for chunk in clean.chunks_exact(4) {
        let a = val(chunk[0])?;
        let b = val(chunk[1])?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2])?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3])?;
                out.push((c << 6) | d);
            }
        }
    }
    Some(out)
}

fn detect_monitors(app: &AppHandle) -> Vec<MonitorDescriptor> {
    let mut list = Vec::new();
    let primary = app.primary_monitor().ok().flatten();
    if let Ok(monitors) = app.available_monitors() {
        for (idx, m) in monitors.into_iter().enumerate() {
            let pos = m.position();
            let size = m.size();
            let is_primary = primary
                .as_ref()
                .map(|p| p.position().x == pos.x && p.position().y == pos.y && p.size() == size)
                .unwrap_or(idx == 0);
            let name = m
                .name()
                .cloned()
                .filter(|n| !n.trim().is_empty())
                .unwrap_or_else(|| format!("Display {}", idx + 1));
            list.push(MonitorDescriptor {
                id: format!("mon-{idx}"),
                name: format!("Display {} ({}x{})", idx + 1, size.width, size.height)
                    .replace(
                        &format!("Display {}", idx + 1),
                        if name.starts_with("Display ") {
                            &name
                        } else {
                            &name
                        },
                    ),
                width: size.width,
                height: size.height,
                x: pos.x,
                y: pos.y,
                scale_factor: m.scale_factor(),
                is_primary,
            });
        }
    }
    if list.is_empty() {
        list.push(MonitorDescriptor {
            id: "mon-0".to_string(),
            name: "Primary Display".to_string(),
            width: 1920,
            height: 1080,
            x: 0,
            y: 0,
            scale_factor: 1.0,
            is_primary: true,
        });
    }
    list
}

fn collect_compositor_status() -> CompositorStatus {
    CompositorStatus {
        platform: "windows".to_string(),
        session_type: "desktop".to_string(),
        compositor: "dwm".to_string(),
        supports_global_overlay: true,
        advisory_note: None,
    }
}

fn collect_audio_sources() -> Vec<AudioSourceDescriptor> {
    #[cfg(target_os = "windows")]
    {
        aurora_platform_windows::list_wasapi_output_sources()
            .into_iter()
            .map(|s| AudioSourceDescriptor {
                id: s.id,
                name: s.name,
                is_default: s.is_default,
            })
            .collect()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Vec::new()
    }
}

fn poll_platform_sessions(now_monotonic_ms: u64) -> Result<Vec<aurora_core::MediaSessionSnapshot>, String> {
    #[cfg(target_os = "windows")]
    {
        let provider = aurora_platform_windows::WindowsGsmtcProvider;
        provider
            .list_sessions(now_monotonic_ms)
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = now_monotonic_ms;
        Ok(Vec::new())
    }
}

fn check_foreground_fullscreen() -> bool {
    #[cfg(target_os = "windows")]
    {
        aurora_platform_windows::is_foreground_fullscreen()
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn get_global_cursor_pos() -> Option<(i32, i32)> {
    #[cfg(target_os = "windows")]
    {
        aurora_platform_windows::get_cursor_screen_pos()
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

#[cfg(target_os = "windows")]
fn sample_screen_region_luminance(win_x: i32, win_y: i32, win_w: i32, win_h: i32) -> Option<f64> {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetDC(hwnd: isize) -> isize;
        fn ReleaseDC(hwnd: isize, hdc: isize) -> i32;
    }
    #[link(name = "gdi32")]
    unsafe extern "system" {
        fn GetPixel(hdc: isize, x: i32, y: i32) -> u32;
    }

    if win_w < 40 || win_h < 40 {
        return None;
    }

    // Sample 12 spread points framing the lyric band (avoiding dead-center text strokes)
    let coords: [(f64, f64); 12] = [
        (0.18, 0.22), (0.38, 0.20), (0.62, 0.20), (0.82, 0.22),
        (0.14, 0.50), (0.86, 0.50),
        (0.18, 0.78), (0.38, 0.80), (0.62, 0.80), (0.82, 0.78),
        (0.08, 0.36), (0.92, 0.64),
    ];

    let mut samples: Vec<f64> = Vec::with_capacity(coords.len());
    unsafe {
        let hdc = GetDC(0);
        if hdc == 0 {
            return None;
        }
        for (fx, fy) in coords {
            let sx = win_x + ((win_w as f64) * fx).round() as i32;
            let sy = win_y + ((win_h as f64) * fy).round() as i32;
            let color = GetPixel(hdc, sx, sy);
            if color != u32::MAX {
                let r = (color & 0xff) as f64 / 255.0;
                let g = ((color >> 8) & 0xff) as f64 / 255.0;
                let b = ((color >> 16) & 0xff) as f64 / 255.0;
                samples.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
            }
        }
        let _ = ReleaseDC(0, hdc);
    }

    if samples.is_empty() {
        return None;
    }
    samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mid = samples.len() / 2;
    let median = if samples.len() % 2 == 0 {
        (samples[mid - 1] + samples[mid]) * 0.5
    } else {
        samples[mid]
    };
    Some(median)
}

#[tauri::command]
fn sample_lyrics_backdrop_luminance(window: WebviewWindow) -> Option<f64> {
    #[cfg(target_os = "windows")]
    {
        let pos = window.outer_position().ok()?;
        let size = window.outer_size().ok()?;
        sample_screen_region_luminance(pos.x, pos.y, size.width as i32, size.height as i32)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
        None
    }
}

fn compute_border_cursor_event(
    cursor_x: i32,
    cursor_y: i32,
    win_x: i32,
    win_y: i32,
    win_w: u32,
    win_h: u32,
    scale_factor: f64,
) -> BorderCursorEvent {
    let scale = if scale_factor > 0.25 { scale_factor } else { 1.0 };
    let local_x = ((cursor_x - win_x) as f64 / scale * 10.0).round() / 10.0;
    let local_y = ((cursor_y - win_y) as f64 / scale * 10.0).round() / 10.0;
    let css_w = (win_w as f64) / scale;
    let css_h = (win_h as f64) / scale;
    let margin = 110.0;
    let active = local_x >= -margin
        && local_x <= css_w + margin
        && local_y >= -margin
        && local_y <= css_h + margin;
    if active {
        BorderCursorEvent {
            x: local_x,
            y: local_y,
            active: true,
        }
    } else {
        BorderCursorEvent {
            x: -999.0,
            y: -999.0,
            active: false,
        }
    }
}

fn is_cursor_in_black_dock(local_x: f64, local_y: f64, css_w: f64, css_h: f64) -> bool {
    local_y >= css_h - 78.0
        && local_y <= css_h - 6.0
        && (local_x - css_w * 0.5).abs() <= 235.0
}

fn window_raw_hwnd(win: &WebviewWindow) -> isize {
    #[cfg(target_os = "windows")]
    {
        win.hwnd().map(|h| h.0 as isize).unwrap_or(0)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = win;
        0
    }
}

fn ensure_window_above_raw(above_raw: isize, below_raw: isize) {
    #[cfg(target_os = "windows")]
    {
        aurora_platform_windows::ensure_window_above_peer(above_raw, below_raw);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (above_raw, below_raw);
    }
}

fn restack_overlay_layers_if_needed(app: &AppHandle, _black_background: bool) {
    let windows = app.webview_windows();
    let border_hwnds: Vec<isize> = windows
        .iter()
        .filter(|(l, _)| l.starts_with("border-"))
        .map(|(_, w)| window_raw_hwnd(w))
        .filter(|&h| h != 0)
        .collect();
    let lyrics_hwnds: Vec<isize> = windows
        .iter()
        .filter(|(l, _)| l.starts_with("lyrics-"))
        .map(|(_, w)| window_raw_hwnd(w))
        .filter(|&h| h != 0)
        .collect();
    // Always keep desktop lyrics strictly above the border / Bloom / pitch-black backdrop window
    for &lh in &lyrics_hwnds {
        for &bh in &border_hwnds {
            ensure_window_above_raw(lh, bh);
        }
    }
    if let Some(np) = windows.get("now-playing") {
        let nh = window_raw_hwnd(np);
        for &bh in &border_hwnds {
            ensure_window_above_raw(nh, bh);
        }
        for &lh in &lyrics_hwnds {
            ensure_window_above_raw(nh, lh);
        }
    }
    // Whenever Aurora's Studio window is open and focused (or visible in pitch-black mode),
    // keep the desktop lyrics and border/backdrop overlays behind Aurora's Studio window.
    if let Some(main_win) = windows.get("main") {
        let main_visible = main_win.is_visible().unwrap_or(false)
            && !main_win.is_minimized().unwrap_or(false);
        let main_focused = main_win.is_focused().unwrap_or(false);
        if main_visible && (_black_background || main_focused) {
            let mh = window_raw_hwnd(main_win);
            for &bh in &border_hwnds {
                ensure_window_above_raw(mh, bh);
            }
            for &lh in &lyrics_hwnds {
                ensure_window_above_raw(mh, lh);
            }
        }
    }
}

fn spawn_border_cursor_tracker(
    app: AppHandle,
    targets: ActiveBorderTargets,
    exiting: Arc<AtomicBool>,
) {
    std::thread::spawn(move || {
        let mut last_sent: HashMap<String, (i32, i32, bool)> = HashMap::new();
        let mut last_interactive: HashMap<String, bool> = HashMap::new();
        let mut z_check_ticks: u32 = 0;
        let mut prev_esc_down = false;
        let mut last_main_aot: Option<bool> = None;
        while !exiting.load(Ordering::Relaxed) {
            let active_list = targets
                .read()
                .map(|g| Arc::clone(&*g))
                .unwrap_or_else(|_| Arc::new(Vec::new()));

            last_sent.retain(|label, _| active_list.iter().any(|t| t.label == *label));
            last_interactive.retain(|label, _| active_list.iter().any(|t| t.label == *label));

            if active_list.is_empty() {
                prev_esc_down = false;
                std::thread::sleep(Duration::from_millis(140));
                continue;
            }

            let any_black = active_list.iter().any(|t| t.black_background);
            if any_black {
                let esc_down = aurora_platform_windows::is_escape_key_down();
                if esc_down && !prev_esc_down {
                    let app_esc = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let shared = app_esc.state::<SharedRuntime>();
                        let (batch, fullscreen_paused, monitors) = {
                            let mut guard = shared.lock().await;
                            if !guard.preferences.black_background {
                                return;
                            }
                            guard.preferences.black_background = false;
                            save_preferences(&guard.prefs_path, &guard.preferences);
                            let m = detect_monitors(&app_esc);
                            guard.monitors = m.clone();
                            (
                                collect_incremental_batch(&mut guard),
                                guard.fullscreen_paused,
                                m,
                            )
                        };
                        sync_windows_for_state(&app_esc, &batch.preferences.as_ref().map(|p| p.preferences.clone()).unwrap_or_default(), &monitors, fullscreen_paused);
                        restack_overlay_layers_if_needed(&app_esc, false);
                        dispatch_incremental_batch(&app_esc, batch);
                    });
                }
                prev_esc_down = esc_down;
            } else {
                prev_esc_down = false;
            }

            z_check_ticks = z_check_ticks.wrapping_add(1);
            let mut z_guard_now = z_check_ticks % 5 == 0;

            let mut any_near_edge = false;
            if let Some((cx, cy)) = get_global_cursor_pos() {
                for target in active_list.iter() {
                    let m = &target.monitor;
                    let evt = compute_border_cursor_event(
                        cx,
                        cy,
                        m.x,
                        m.y,
                        m.width.max(320),
                        m.height.max(240),
                        m.scale_factor,
                    );
                    let scale = if m.scale_factor > 0.25 { m.scale_factor } else { 1.0 };
                    let css_w = (m.width.max(320) as f64) / scale;
                    let css_h = (m.height.max(240) as f64) / scale;
                    let near_edge = evt.active
                        && (evt.x <= 240.0
                            || evt.y <= 240.0
                            || evt.x >= css_w - 240.0
                            || evt.y >= css_h - 240.0);
                    if near_edge {
                        any_near_edge = true;
                    }
                    let wants_interactive = target.black_background
                        && evt.active
                        && is_cursor_in_black_dock(evt.x, evt.y, css_w, css_h);

                    if last_interactive.get(&target.label).copied() != Some(wants_interactive) {
                        last_interactive.insert(target.label.clone(), wants_interactive);
                        if let Some(win) = app.get_webview_window(&target.label) {
                            let _ = win.set_ignore_cursor_events(!wants_interactive);
                        }
                        if !wants_interactive {
                            z_guard_now = true;
                        }
                    }

                    let should_track = target.black_background || near_edge;
                    let next_key = if evt.active && should_track {
                        (cx, cy, true)
                    } else {
                        (0, 0, false)
                    };
                    if last_sent.get(&target.label).copied() != Some(next_key) {
                        last_sent.insert(target.label.clone(), next_key);
                        let payload = if next_key.2 {
                            evt
                        } else {
                            BorderCursorEvent {
                                x: -999.0,
                                y: -999.0,
                                active: false,
                            }
                        };
                        let _ = app.emit_to(
                            EventTarget::webview_window(target.label.clone()),
                            "aurora://border-cursor",
                            payload,
                        );
                    }
                }
            }

            if z_guard_now {
                if let Some(main_win) = app.get_webview_window("main") {
                    let main_visible = main_win.is_visible().unwrap_or(false)
                        && !main_win.is_minimized().unwrap_or(false);
                    let main_focused = main_win.is_focused().unwrap_or(false);
                    let want_aot = main_visible && (any_black || main_focused);
                    if last_main_aot != Some(want_aot) {
                        last_main_aot = Some(want_aot);
                        let _ = main_win.set_always_on_top(want_aot);
                    }
                    if want_aot {
                        let mh = window_raw_hwnd(&main_win);
                        for target in active_list.iter() {
                            if target.border_hwnd != 0 {
                                ensure_window_above_raw(mh, target.border_hwnd);
                            }
                            if let Some(lh) = target.lyrics_hwnd {
                                ensure_window_above_raw(mh, lh);
                            }
                        }
                    }
                }
                for target in active_list.iter() {
                    if target.black_background && target.border_hwnd != 0 {
                        if let Some(lh) = target.lyrics_hwnd {
                            ensure_window_above_raw(lh, target.border_hwnd);
                        }
                        if let Some(nh) = target.now_playing_hwnd {
                            ensure_window_above_raw(nh, target.border_hwnd);
                        }
                    }
                }
            }

            let sleep_ms = if any_black || any_near_edge { 16 } else { 48 };
            std::thread::sleep(Duration::from_millis(sleep_ms));
        }
    });
}

fn apply_keep_screen_awake(active: bool) {
    #[cfg(target_os = "windows")]
    {
        aurora_platform_windows::set_keep_screen_awake(active);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = active;
    }
}

fn apply_start_at_login(enabled: bool) -> Result<(), String> {
    let exe = std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "aurora".to_string());
    #[cfg(target_os = "windows")]
    {
        aurora_platform_windows::set_start_at_login(enabled, &exe)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (enabled, exe);
        Ok(())
    }
}

fn resolve_target_monitors<'a>(
    monitors: &'a [MonitorDescriptor],
    selected: &[String],
) -> Vec<&'a MonitorDescriptor> {
    if selected.iter().any(|s| s == "all") {
        return monitors.iter().collect();
    }
    if selected.is_empty() {
        if let Some(primary) = monitors.iter().find(|m| m.is_primary) {
            return vec![primary];
        }
        return monitors.iter().take(1).collect();
    }
    let matched: Vec<&MonitorDescriptor> = monitors
        .iter()
        .filter(|m| selected.iter().any(|id| id == &m.id))
        .collect();
    if matched.is_empty() {
        monitors.iter().take(1).collect()
    } else {
        matched
    }
}

fn sync_windows_for_state(
    app: &AppHandle,
    prefs: &UserPreferences,
    monitors: &[MonitorDescriptor],
    fullscreen_paused: bool,
) {
    // 1. Apply capture protection on main window if present
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.set_content_protected(prefs.hide_from_capture);
    }

    // 2. Determine active Border Glow / Corner Bloom / Pitch-Black Backdrop windows
    let mut desired_labels: HashSet<String> = HashSet::new();
    let mut active_border_targets: Vec<BorderTargetState> = Vec::new();
    let wants_bloom_border = prefs.show_desktop_lyrics && prefs.lyric_style == "web";
    let wants_black_backdrop =
        prefs.black_background && (prefs.show_desktop_lyrics || prefs.border_enabled);
    if (prefs.border_enabled || wants_bloom_border || wants_black_backdrop) && !fullscreen_paused {
        let mut seen_monitors: HashSet<String> = HashSet::new();
        let mut border_list: Vec<&MonitorDescriptor> = Vec::new();
        if prefs.border_enabled {
            for m in resolve_target_monitors(monitors, &prefs.border_monitors) {
                if seen_monitors.insert(m.id.clone()) {
                    border_list.push(m);
                }
            }
        }
        if wants_bloom_border || wants_black_backdrop {
            for m in resolve_target_monitors(monitors, &prefs.enabled_monitors) {
                if seen_monitors.insert(m.id.clone()) {
                    border_list.push(m);
                }
            }
        }
        for m in border_list {
            let label = format!("border-{}", m.id);
            desired_labels.insert(label.clone());
            if let Some(win) = app.get_webview_window(&label) {
                let _ = win.set_position(PhysicalPosition::new(m.x, m.y));
                let _ = win.set_size(PhysicalSize::new(m.width.max(320), m.height.max(240)));
                let _ = win.set_ignore_cursor_events(true);
                let _ = win.set_always_on_top(true);
                let _ = win.set_content_protected(prefs.hide_from_capture);
                if !win.is_visible().unwrap_or(false) {
                    let _ = win.show();
                }
            } else if let Ok(win) = WebviewWindowBuilder::new(
                app,
                &label,
                WebviewUrl::App("index.html?view=border".into()),
            )
            .title("Aurora Border")
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .resizable(false)
            .focusable(false)
            .build()
            {
                let _ = win.set_position(PhysicalPosition::new(m.x, m.y));
                let _ = win.set_size(PhysicalSize::new(m.width.max(320), m.height.max(240)));
                let _ = win.set_ignore_cursor_events(true);
                let _ = win.set_content_protected(prefs.hide_from_capture);
            }
            active_border_targets.push(BorderTargetState {
                label,
                monitor: m.clone(),
                black_background: prefs.black_background,
                border_hwnd: 0,
                lyrics_hwnd: None,
                now_playing_hwnd: None,
            });
        }
    }

    // 3. Determine active Desktop Lyrics overlay windows (keep stacked cleanly above border/black backdrop)
    if prefs.show_desktop_lyrics && !fullscreen_paused {
        for m in resolve_target_monitors(monitors, &prefs.enabled_monitors) {
            let label = format!("lyrics-{}", m.id);
            desired_labels.insert(label.clone());
            let win_w = ((m.width as f64) * 0.72).round().max(640.0) as u32;
            let win_h = ((m.height as f64) * 0.44).round().max(300.0) as u32;
            let win_x = m.x + ((m.width.saturating_sub(win_w)) / 2) as i32;
            let win_y = m.y + ((m.height.saturating_sub(win_h)) / 2) as i32;
            if let Some(win) = app.get_webview_window(&label) {
                let _ = win.set_position(PhysicalPosition::new(win_x, win_y));
                let _ = win.set_size(PhysicalSize::new(win_w, win_h));
                let _ = win.set_ignore_cursor_events(true);
                let _ = win.set_always_on_top(true);
                let _ = win.set_content_protected(prefs.hide_from_capture);
                let _ = win.show();
            } else if let Ok(win) = WebviewWindowBuilder::new(
                app,
                &label,
                WebviewUrl::App("index.html?view=lyrics".into()),
            )
            .title("Aurora Lyrics Overlay")
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .resizable(false)
            .focusable(false)
            .build()
            {
                let _ = win.set_position(PhysicalPosition::new(win_x, win_y));
                let _ = win.set_size(PhysicalSize::new(win_w, win_h));
                let _ = win.set_ignore_cursor_events(true);
                let _ = win.set_content_protected(prefs.hide_from_capture);
            }
        }
    }

    // 4. Optional floating Now Playing card window
    if prefs.show_now_playing_window {
        desired_labels.insert("now-playing".to_string());
        if let Some(win) = app.get_webview_window("now-playing") {
            let _ = win.set_always_on_top(true);
            let _ = win.set_content_protected(prefs.hide_from_capture);
            let _ = win.show();
        } else {
            let primary = monitors
                .iter()
                .find(|m| m.is_primary)
                .or_else(|| monitors.first());
            let (nx, ny) = if let Some(m) = primary {
                let scale = m.scale_factor.max(1.0);
                let card_w = (440.0 * scale) as i32;
                let margin = (28.0 * scale) as i32;
                (m.x + (m.width as i32) - card_w - margin, m.y + margin)
            } else {
                (900, 32)
            };
            if let Ok(win) = WebviewWindowBuilder::new(
                app,
                "now-playing",
                WebviewUrl::App("index.html?view=now-playing".into()),
            )
            .title("Aurora Now Playing")
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .resizable(false)
            .focusable(false)
            .inner_size(440.0, 128.0)
            .build()
            {
                let _ = win.set_position(PhysicalPosition::new(nx, ny));
                let _ = win.set_content_protected(prefs.hide_from_capture);
            }
        }
    }

    // 5. Close any stale overlay/now-playing windows
    for (label, win) in app.webview_windows() {
        if label == "main" {
            continue;
        }
        if !desired_labels.contains(&label) {
            let _ = win.close();
        }
    }

    // 6. Keep Studio window above desktop overlays whenever focused or in pitch-black mode
    if let Some(main_win) = app.get_webview_window("main") {
        let main_visible = main_win.is_visible().unwrap_or(false)
            && !main_win.is_minimized().unwrap_or(false);
        let main_focused = main_win.is_focused().unwrap_or(false);
        let _ = main_win.set_always_on_top(main_visible && (prefs.black_background || main_focused));
    }

    // 7. Enforce real Win32 Z-order (`lyrics-*` > `border-*`) & publish HWND handles
    restack_overlay_layers_if_needed(app, prefs.black_background);
    let np_hwnd = app
        .get_webview_window("now-playing")
        .map(|w| window_raw_hwnd(&w))
        .filter(|&h| h != 0);
    for target in &mut active_border_targets {
        target.border_hwnd = app
            .get_webview_window(&target.label)
            .map(|w| window_raw_hwnd(&w))
            .unwrap_or(0);
        let lyrics_label = format!("lyrics-{}", target.monitor.id);
        target.lyrics_hwnd = app
            .get_webview_window(&lyrics_label)
            .map(|w| window_raw_hwnd(&w))
            .filter(|&h| h != 0);
        target.now_playing_hwnd = np_hwnd;
    }
    if let Some(targets_state) = app.try_state::<ActiveBorderTargets>() {
        if let Ok(mut guard) = targets_state.write() {
            *guard = Arc::new(active_border_targets);
        }
    }
    if let Some(audio_targets_state) = app.try_state::<ActiveAudioTargets>() {
        let mut cfg = AudioTargetConfig {
            border_labels: Vec::new(),
            lyrics_labels: Vec::new(),
            send_to_main: prefs.audio_analysis_enabled
                || (prefs.border_enabled && prefs.border_animation == "music_sync"),
        };
        if !fullscreen_paused {
            if prefs.border_enabled && prefs.border_animation == "music_sync" {
                for label in &desired_labels {
                    if label.starts_with("border-") {
                        cfg.border_labels.push(label.clone());
                    }
                }
            }
            if prefs.show_desktop_lyrics && prefs.audio_analysis_enabled {
                for label in &desired_labels {
                    if label.starts_with("lyrics-") {
                        cfg.lyrics_labels.push(label.clone());
                    }
                }
            }
        }
        if let Ok(mut guard) = audio_targets_state.write() {
            *guard = Arc::new(cfg);
        }
    }

    // 8. Tray visibility
    if let Some(tray) = app.tray_by_id("aurora-tray") {
        let _ = tray.set_visible(!prefs.hide_tray_icon);
    }
}

fn bring_main_studio_to_front(app: &AppHandle, _black_background: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_always_on_top(true);
        let _ = win.set_focus();
    }
    restack_overlay_layers_if_needed(app, _black_background);
}

#[cfg(not(target_os = "windows"))]
async fn ensure_audio_loop_state(
    app: &AppHandle,
    state: &SharedRuntime,
    should_run: bool,
    _source_id: Option<String>,
) {
    ensure_audio_loop_state_inner(app, state, should_run, _source_id).await;
}

#[cfg(target_os = "windows")]
async fn ensure_audio_loop_state(
    app: &AppHandle,
    state: &SharedRuntime,
    should_run: bool,
    source_id: Option<String>,
) {
    ensure_audio_loop_state_inner(app, state, should_run, source_id).await;
}

async fn ensure_audio_loop_state_inner(
    app: &AppHandle,
    state: &SharedRuntime,
    should_run: bool,
    _source_id: Option<String>,
) {
    let mut guard = state.lock().await;
    if should_run {
        if guard.audio_stop_flag.is_some() {
            return;
        }
        let stop_flag = Arc::new(AtomicBool::new(false));
        guard.audio_stop_flag = Some(stop_flag.clone());
        drop(guard);

        let state_bg = state.clone();
        let app_bg = app.clone();
        std::thread::spawn(move || {
            #[cfg(target_os = "windows")]
            {
                let mut smoother = AudioFeatureSmoother::default();
                let mut last_emit = Instant::now();
                let mut was_silent = false;
                let _ = aurora_platform_windows::run_wasapi_loopback_loop(stop_flag, |feat| {
                    let smoothed = smoother.smooth(&feat);
                    let is_silent = smoothed.rms < 1e-4
                        && smoothed.peak < 1e-4
                        && smoothed.beat_pulse < 1e-4;
                    if is_silent && was_silent {
                        return;
                    }
                    // Decouple WASAPI capture/DSP from ~30Hz frontend presentation updates
                    if last_emit.elapsed() >= Duration::from_millis(33) {
                        last_emit = Instant::now();
                        was_silent = is_silent;
                        if let Ok(mut rt) = state_bg.try_lock() {
                            rt.audio_features = smoothed.clone();
                        }
                        let audio_cfg = app_bg
                            .try_state::<ActiveAudioTargets>()
                            .and_then(|s| s.read().ok().map(|g| Arc::clone(&*g)))
                            .unwrap_or_default();
                        for label in &audio_cfg.border_labels {
                            let _ = app_bg.emit_to(
                                EventTarget::webview_window(label.clone()),
                                "aurora://audio",
                                smoothed.clone(),
                            );
                        }
                        for label in &audio_cfg.lyrics_labels {
                            let _ = app_bg.emit_to(
                                EventTarget::webview_window(label.clone()),
                                "aurora://audio",
                                smoothed.clone(),
                            );
                        }
                        if audio_cfg.send_to_main && is_main_window_visible(&app_bg) {
                            let _ = app_bg.emit_to(
                                EventTarget::webview_window("main"),
                                "aurora://audio",
                                smoothed,
                            );
                        }
                    }
                });
            }
            #[cfg(not(target_os = "windows"))]
            {
                let _ = stop_flag;
            }

            if let Ok(mut rt) = state_bg.try_lock() {
                rt.audio_stop_flag = None;
                rt.audio_smoother.reset();
                rt.audio_features = AudioFeatures::default();
                let batch = collect_incremental_batch(&mut rt);
                drop(rt);
                dispatch_incremental_batch(&app_bg, batch);
            }
        });
    } else if let Some(flag) = guard.audio_stop_flag.take() {
        flag.store(true, Ordering::Relaxed);
        guard.audio_smoother.reset();
        guard.audio_features = AudioFeatures::default();
    }
}

fn is_main_window_visible(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .map(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
        .unwrap_or(false)
}

fn next_event_seq(rt: &mut BackendRuntime) -> u64 {
    rt.emitted_channels.seq = rt.emitted_channels.seq.saturating_add(1);
    rt.emitted_channels.seq
}

fn compute_session_channel_hash(rt: &BackendRuntime) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    rt.arbitrated.selection_reason.hash(&mut h);
    rt.arbitrated.all_sessions.len().hash(&mut h);
    for s in &rt.arbitrated.all_sessions {
        s.session_id.hash(&mut h);
        s.player_family.hash(&mut h);
        (s.timeline.status as u8).hash(&mut h);
        s.capabilities.has_artwork.hash(&mut h);
        s.capabilities.can_play_pause.hash(&mut h);
        s.capabilities.can_skip.hash(&mut h);
        s.capabilities.has_timeline.hash(&mut h);
        if let Some(id) = &s.identity {
            id.title.hash(&mut h);
            id.artists.hash(&mut h);
            id.album.hash(&mut h);
            id.duration_ms.hash(&mut h);
        }
    }
    if let Some(sel) = &rt.arbitrated.selected {
        sel.session_id.hash(&mut h);
        (sel.timeline.status as u8).hash(&mut h);
        sel.timeline.seekable.hash(&mut h);
        sel.timeline.duration_ms.hash(&mut h);
        sel.artwork_uri.is_some().hash(&mut h);
        if let Some(uri) = &sel.artwork_uri {
            uri.len().hash(&mut h);
        }
    }
    h.finish()
}

fn compute_timeline_channel_hash(rt: &BackendRuntime) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    if let Some(sel) = &rt.arbitrated.selected {
        sel.session_id.hash(&mut h);
        (sel.timeline.status as u8).hash(&mut h);
        sel.timeline.playback_rate.to_bits().hash(&mut h);
        sel.timeline.duration_ms.hash(&mut h);
        if sel.timeline.status == PlaybackStatus::Playing
            || sel.timeline.status == PlaybackStatus::Buffering
        {
            sel.timeline.position_ms.hash(&mut h);
        }
    }
    h.finish()
}

fn compute_lyrics_channel_hash(rt: &BackendRuntime) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    rt.lyrics_loading.hash(&mut h);
    if let Some(doc) = &rt.lyrics {
        doc.track_key.hash(&mut h);
        doc.retrieved_at_ms.hash(&mut h);
        doc.lines.len().hash(&mut h);
        doc.plain_paragraphs.len().hash(&mut h);
        doc.provider.hash(&mut h);
    }
    h.finish()
}

fn compute_palette_channel_hash(rt: &BackendRuntime) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    rt.palette.primary.hash(&mut h);
    rt.palette.secondary.hash(&mut h);
    rt.palette.tertiary.hash(&mut h);
    rt.palette.glow.hash(&mut h);
    rt.palette.accent.hash(&mut h);
    h.finish()
}

fn compute_preferences_channel_hash(rt: &BackendRuntime) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    if let Ok(json) = serde_json::to_vec(&rt.preferences) {
        json.hash(&mut h);
    }
    h.finish()
}

fn compute_monitors_channel_hash(rt: &BackendRuntime) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    rt.fullscreen_paused.hash(&mut h);
    rt.runtime_notice.hash(&mut h);
    rt.monitors.len().hash(&mut h);
    for m in &rt.monitors {
        m.id.hash(&mut h);
        m.width.hash(&mut h);
        m.height.hash(&mut h);
        m.x.hash(&mut h);
        m.y.hash(&mut h);
        m.scale_factor.to_bits().hash(&mut h);
        m.is_primary.hash(&mut h);
    }
    h.finish()
}

fn collect_incremental_batch(rt: &mut BackendRuntime) -> IncrementalBatch {
    let mut batch = IncrementalBatch::default();
    let now_ms = rt.now_monotonic_ms();

    let s_hash = compute_session_channel_hash(rt);
    if s_hash != rt.emitted_channels.session {
        rt.emitted_channels.session = s_hash;
        batch.session = Some(SessionEventPayload {
            seq: next_event_seq(rt),
            arbitrated: rt.arbitrated.clone(),
            emitted_at_monotonic_ms: now_ms,
        });
    }

    let t_hash = compute_timeline_channel_hash(rt);
    if t_hash != rt.emitted_channels.timeline {
        rt.emitted_channels.timeline = t_hash;
        let seq = next_event_seq(rt);
        let sel = rt.arbitrated.selected.as_ref();
        batch.timeline = Some(TimelineEventPayload {
            seq,
            session_id: sel.map(|s| s.session_id.clone()),
            status: sel.map(|s| s.timeline.status).unwrap_or(PlaybackStatus::Stopped),
            position_ms: sel.map(|s| s.timeline.position_ms).unwrap_or(0),
            sampled_at_monotonic_ms: sel.map(|s| s.timeline.sampled_at_monotonic_ms).unwrap_or(now_ms),
            playback_rate: sel.map(|s| s.timeline.playback_rate).unwrap_or(1.0),
            duration_ms: sel.and_then(|s| s.timeline.duration_ms),
            emitted_at_monotonic_ms: now_ms,
        });
    }

    let l_hash = compute_lyrics_channel_hash(rt);
    if l_hash != rt.emitted_channels.lyrics {
        rt.emitted_channels.lyrics = l_hash;
        batch.lyrics = Some(LyricsEventPayload {
            seq: next_event_seq(rt),
            lyrics: rt.lyrics.clone(),
            lyrics_loading: rt.lyrics_loading,
        });
    }

    let p_hash = compute_palette_channel_hash(rt);
    if p_hash != rt.emitted_channels.palette {
        rt.emitted_channels.palette = p_hash;
        batch.palette = Some(PaletteEventPayload {
            seq: next_event_seq(rt),
            palette: rt.palette.clone(),
        });
    }

    let pref_hash = compute_preferences_channel_hash(rt);
    if pref_hash != rt.emitted_channels.preferences {
        rt.emitted_channels.preferences = pref_hash;
        batch.preferences = Some(PreferencesEventPayload {
            seq: next_event_seq(rt),
            preferences: rt.preferences.clone(),
        });
    }

    let mon_hash = compute_monitors_channel_hash(rt);
    if mon_hash != rt.emitted_channels.monitors {
        rt.emitted_channels.monitors = mon_hash;
        batch.monitors = Some(MonitorsEventPayload {
            seq: next_event_seq(rt),
            monitors: rt.monitors.clone(),
            fullscreen_paused: rt.fullscreen_paused,
            runtime_notice: rt.runtime_notice.clone(),
        });
    }

    batch
}

fn dispatch_incremental_batch(app: &AppHandle, batch: IncrementalBatch) {
    if batch.session.is_none()
        && batch.timeline.is_none()
        && batch.lyrics.is_none()
        && batch.palette.is_none()
        && batch.preferences.is_none()
        && batch.monitors.is_none()
    {
        return;
    }

    let windows = app.webview_windows();
    let main_visible = windows
        .get("main")
        .map(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
        .unwrap_or(false);

    for (label, _) in &windows {
        let is_border = label.starts_with("border-");
        let is_main = label == "main";

        if let Some(ref payload) = batch.session {
            let _ = app.emit_to(EventTarget::webview_window(label.clone()), "aurora://session", payload.clone());
        }
        if let Some(ref payload) = batch.timeline {
            // Border windows never consume playback position ticks; skip main when hidden/minimized
            if !is_border && (!is_main || main_visible) {
                let _ = app.emit_to(EventTarget::webview_window(label.clone()), "aurora://timeline", payload.clone());
            }
        }
        if let Some(ref payload) = batch.lyrics {
            // Border windows never consume LyricsDocument
            if !is_border {
                let _ = app.emit_to(EventTarget::webview_window(label.clone()), "aurora://lyrics", payload.clone());
            }
        }
        if let Some(ref payload) = batch.palette {
            let _ = app.emit_to(EventTarget::webview_window(label.clone()), "aurora://palette", payload.clone());
        }
        if let Some(ref payload) = batch.preferences {
            let _ = app.emit_to(EventTarget::webview_window(label.clone()), "aurora://preferences", payload.clone());
        }
        if let Some(ref payload) = batch.monitors {
            let _ = app.emit_to(EventTarget::webview_window(label.clone()), "aurora://monitors", payload.clone());
        }
    }
}

fn spawn_artwork_palette_task(
    app: AppHandle,
    state: SharedRuntime,
    artwork_uri: String,
    cache_key: String,
) {
    tauri::async_runtime::spawn(async move {
        let validated = match validate_artwork_uri(&artwork_uri) {
            Ok(v) => v,
            Err(_) => return,
        };

        let bytes_opt = {
            let guard = state.lock().await;
            guard.artwork_cache.get(&cache_key)
        };

        let bytes = if let Some(b) = bytes_opt {
            Some(b)
        } else {
            match validated {
                ValidatedArtworkUri::DataImageBase64 { payload_b64, .. } => {
                    decode_base64_str(&payload_b64)
                }
                ValidatedArtworkUri::FilePath(path) => std::fs::read(path).ok(),
                ValidatedArtworkUri::HttpsUrl(url) => reqwest_fetch_bytes(&url).await,
            }
        };

        let mut extracted_palette = PaletteTokens::default();
        if let Some(ref raw_bytes) = bytes {
            if let Ok(pal) = extract_palette_from_bytes(raw_bytes) {
                extracted_palette = pal;
            }
            let guard = state.lock().await;
            let _ = guard.artwork_cache.put(&cache_key, raw_bytes);
        }

        let batch = {
            let mut guard = state.lock().await;
            guard.palette_in_flight.remove(&cache_key);
            insert_bounded_cache(&mut guard.palette_cache, cache_key.clone(), extracted_palette.clone());
            if guard
                .arbitrated
                .selected
                .as_ref()
                .and_then(|s| s.artwork_uri.as_ref())
                == Some(&artwork_uri)
            {
                guard.palette = extracted_palette;
                guard.active_art_key = Some(cache_key);
            }
            collect_incremental_batch(&mut guard)
        };
        dispatch_incremental_batch(&app, batch);
    });
}

fn shared_http_client() -> Option<&'static reqwest::Client> {
    static CLIENT: std::sync::OnceLock<Option<reqwest::Client>> = std::sync::OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .timeout(Duration::from_secs(6))
                .user_agent("Aurora/1.0.0")
                .build()
                .ok()
        })
        .as_ref()
}

async fn reqwest_fetch_bytes(url: &str) -> Option<Vec<u8>> {
    let client = shared_http_client()?;
    let resp = client.get(url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    if bytes.is_empty() || bytes.len() > aurora_visuals::MAX_ARTWORK_BYTES {
        return None;
    }
    Some(bytes.to_vec())
}

fn write_runtime_trace(msg: &str) {
    if let Some(cfg) = dirs::config_dir() {
        let log_path = cfg.join("aurora").join("runtime.log");
        let _ = std::fs::create_dir_all(log_path.parent().unwrap_or(&cfg));
        if let Ok(meta) = std::fs::metadata(&log_path) {
            if meta.len() > 65_536 {
                let _ = std::fs::write(&log_path, "");
            }
        }
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(log_path)
        {
            let _ = writeln!(f, "[{}] {}", now_epoch_ms(), msg);
        }
    }
}

fn spawn_lyrics_lookup_task(app: AppHandle, state: SharedRuntime, identity: TrackIdentity) {
    let track_key = build_track_key(&identity);
    let state_handle = state.clone();
    let key_for_task = track_key.clone();
    let handle = tauri::async_runtime::spawn(async move {
        let fetched = match LrclibProvider::new() {
            Ok(provider) => provider.fetch_lyrics(&identity, now_epoch_ms()).await.ok(),
            Err(_) => None,
        };

        let batch = {
            let mut guard = state_handle.lock().await;
            guard.lyrics_in_flight.remove(&key_for_task);
            if guard
                .active_lyrics_abort
                .as_ref()
                .map(|(k, _)| k == &key_for_task)
                .unwrap_or(false)
            {
                guard.active_lyrics_abort = None;
            }
            guard.lyrics_loading = false;
            let active_key = guard
                .arbitrated
                .selected
                .as_ref()
                .and_then(|s| s.identity.as_ref())
                .map(build_track_key);

            if let Some(doc) = fetched {
                write_runtime_trace(&format!(
                    "LYRICS track='{}' artists={:?} dur={:?} -> provider={} kind={:?} lines={}",
                    identity.title,
                    identity.artists,
                    identity.duration_ms,
                    doc.provider,
                    doc.kind,
                    doc.lines.len()
                ));
                if doc.kind != LyricsSyncKind::Unavailable {
                    guard.lyrics_negative_cache.remove(&key_for_task);
                    insert_bounded_cache(&mut guard.lyrics_cache, key_for_task.clone(), doc.clone());
                    if active_key.as_deref() == Some(&key_for_task) {
                        guard.lyrics = Some(doc);
                    }
                } else {
                    insert_bounded_cache(&mut guard.lyrics_negative_cache, key_for_task.clone(), Instant::now());
                }
            } else {
                insert_bounded_cache(&mut guard.lyrics_negative_cache, key_for_task.clone(), Instant::now());
            }
            collect_incremental_batch(&mut guard)
        };
        dispatch_incremental_batch(&app, batch);
    });

    if let Ok(mut guard) = state.try_lock() {
        if let Some((prev_key, prev_handle)) = guard.active_lyrics_abort.take() {
            if prev_key != track_key {
                prev_handle.abort();
                guard.lyrics_in_flight.remove(&prev_key);
            }
        }
        guard.active_lyrics_abort = Some((track_key, handle));
    }
}

fn stable_uri_hash(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

async fn refresh_cycle(app: &AppHandle, state: &SharedRuntime) {
    let (now_ms, should_detect_monitors) = {
        let mut guard = state.lock().await;
        guard.monitor_poll_tick = guard.monitor_poll_tick.wrapping_add(1);
        let detect = guard.monitors.is_empty() || guard.monitor_poll_tick % 8 == 1;
        (guard.now_monotonic_ms(), detect)
    };

    let sessions = tokio::task::spawn_blocking(move || poll_platform_sessions(now_ms))
        .await
        .ok()
        .and_then(Result::ok)
        .unwrap_or_default();

    let is_fullscreen = tokio::task::spawn_blocking(check_foreground_fullscreen)
        .await
        .unwrap_or(false);

    let monitors = if should_detect_monitors {
        Some(detect_monitors(app))
    } else {
        None
    };

    let mut pending_lyrics: Option<TrackIdentity> = None;
    let mut pending_artwork: Option<(String, String)> = None;
    let mut overlay_sync_needed = false;

    let snapshot = {
        let mut guard = state.lock().await;
        let preferred_id = guard.preferences.preferred_session_id.clone();
        let mut new_arbitrated = SessionArbiter::select(&sessions, preferred_id.as_deref());

        // Smooth monotonic clock anchoring so browsers/Spotify never stall or snap backward between OS checkpoints
        if let Some(selected) = new_arbitrated.selected.as_mut() {
            let track_key = selected
                .identity
                .as_ref()
                .map(build_track_key)
                .unwrap_or_else(|| selected.session_id.clone());
            let gsmtc_pos = selected.timeline.position_ms;
            let rate = if selected.timeline.playback_rate > 0.0 {
                selected.timeline.playback_rate
            } else {
                1.0
            };
            let is_playing = selected.timeline.status == PlaybackStatus::Playing;
            let dur_cap = selected
                .timeline
                .duration_ms
                .or_else(|| selected.identity.as_ref().and_then(|i| i.duration_ms));

            let next_pos = if let Some(anchor) = guard.timeline_anchor.as_mut() {
                if anchor.session_id == selected.session_id && anchor.track_key == track_key {
                    if is_playing {
                        let expected = if anchor.was_playing {
                            let elapsed = now_ms.saturating_sub(anchor.anchor_mono_ms) as f64;
                            anchor
                                .anchor_pos_ms
                                .saturating_add((elapsed * anchor.playback_rate).round() as u64)
                        } else {
                            gsmtc_pos
                        };
                        let diff = gsmtc_pos.abs_diff(expected);
                        // Re-anchor only on real seek/jump (> 1.8s drift) or significant forward checkpoint (> 120ms)
                        let progressed_fresh = gsmtc_pos != anchor.last_gsmtc_pos_ms
                            && gsmtc_pos > expected.saturating_add(120);
                        if !anchor.was_playing || diff > 1800 || progressed_fresh {
                            anchor.anchor_pos_ms = gsmtc_pos;
                            anchor.anchor_mono_ms = now_ms;
                        }
                        anchor.last_gsmtc_pos_ms = gsmtc_pos;
                        anchor.playback_rate = rate;
                        anchor.was_playing = true;
                        let live = anchor.anchor_pos_ms.saturating_add(
                            ((now_ms.saturating_sub(anchor.anchor_mono_ms)) as f64 * rate)
                                .round() as u64,
                        );
                        if let Some(d) = dur_cap {
                            live.min(d)
                        } else {
                            live
                        }
                    } else {
                        anchor.last_gsmtc_pos_ms = gsmtc_pos;
                        anchor.anchor_pos_ms = gsmtc_pos;
                        anchor.anchor_mono_ms = now_ms;
                        anchor.was_playing = false;
                        gsmtc_pos
                    }
                } else {
                    *anchor = TimelineAnchor {
                        session_id: selected.session_id.clone(),
                        track_key,
                        last_gsmtc_pos_ms: gsmtc_pos,
                        anchor_pos_ms: gsmtc_pos,
                        anchor_mono_ms: now_ms,
                        playback_rate: rate,
                        was_playing: is_playing,
                    };
                    gsmtc_pos
                }
            } else {
                guard.timeline_anchor = Some(TimelineAnchor {
                    session_id: selected.session_id.clone(),
                    track_key,
                    last_gsmtc_pos_ms: gsmtc_pos,
                    anchor_pos_ms: gsmtc_pos,
                    anchor_mono_ms: now_ms,
                    playback_rate: rate,
                    was_playing: is_playing,
                });
                gsmtc_pos
            };

            selected.timeline.position_ms = next_pos;
            selected.timeline.sampled_at_monotonic_ms = now_ms;
        } else {
            guard.timeline_anchor = None;
        }

        let prev_fs = guard.fullscreen_paused;
        let next_fs = guard.preferences.pause_on_fullscreen && is_fullscreen;

        guard.arbitrated = new_arbitrated;
        if let Some(m) = monitors.as_ref() {
            if guard.monitors != *m {
                guard.monitors = m.clone();
                overlay_sync_needed = true;
            }
        }
        guard.fullscreen_paused = next_fs;
        if prev_fs != next_fs {
            overlay_sync_needed = true;
        }

        if let Some(selected) = guard.arbitrated.selected.clone() {
            if let Some(identity) = selected.identity.clone() {
                let key = build_track_key(&identity);
                let already_loaded =
                    guard.lyrics.as_ref().map(|d| d.track_key.as_str()) == Some(&key);
                if !already_loaded {
                    if let Some(cached_doc) = guard.lyrics_cache.get(&key).cloned() {
                        guard.lyrics = Some(cached_doc);
                        guard.lyrics_loading = false;
                    } else if is_negatively_cached(&mut guard.lyrics_negative_cache, &key, Instant::now()) {
                        guard.lyrics = None;
                        guard.lyrics_loading = false;
                    } else if guard.preferences.remote_lyrics_enabled
                        && !guard.lyrics_in_flight.contains(&key)
                    {
                        if let Some((prev_key, prev_handle)) = guard.active_lyrics_abort.take() {
                            if prev_key != key {
                                prev_handle.abort();
                                guard.lyrics_in_flight.remove(&prev_key);
                            } else {
                                guard.active_lyrics_abort = Some((prev_key, prev_handle));
                            }
                        }
                        guard.lyrics = None;
                        guard.lyrics_loading = true;
                        guard.lyrics_in_flight.insert(key.clone());
                        pending_lyrics = Some(identity);
                    }
                }
            } else {
                if let Some((prev_key, prev_handle)) = guard.active_lyrics_abort.take() {
                    prev_handle.abort();
                    guard.lyrics_in_flight.remove(&prev_key);
                }
                guard.lyrics = None;
                guard.lyrics_loading = false;
            }

            if let Some(uri) = selected.artwork_uri.clone() {
                let base_key = selected
                    .identity
                    .as_ref()
                    .map(build_track_key)
                    .unwrap_or_else(|| selected.session_id.clone());
                let art_key = format!("art-{}-{:x}", base_key, stable_uri_hash(&uri));
                if guard.active_art_key.as_deref() != Some(art_key.as_str()) {
                    if let Some(pal) = guard.palette_cache.get(&art_key).cloned() {
                        guard.palette = pal;
                        guard.active_art_key = Some(art_key);
                    } else if !guard.palette_in_flight.contains(&art_key) {
                        guard.palette_in_flight.insert(art_key.clone());
                        pending_artwork = Some((uri, art_key));
                    }
                }
            } else if guard.active_art_key.is_some() {
                guard.palette = PaletteTokens::default();
                guard.active_art_key = None;
            }
        } else {
            guard.lyrics = None;
            guard.lyrics_loading = false;
            if guard.active_art_key.is_some() {
                guard.palette = PaletteTokens::default();
                guard.active_art_key = None;
            }
        }

        let batch = collect_incremental_batch(&mut guard);
        let sync_args = if overlay_sync_needed {
            Some((guard.preferences.clone(), guard.monitors.clone(), guard.fullscreen_paused))
        } else {
            None
        };
        (batch, sync_args)
    };

    if let Some((prefs_sync, monitors_sync, fs_sync)) = snapshot.1 {
        sync_windows_for_state(app, &prefs_sync, &monitors_sync, fs_sync);
    }

    if let Some(id) = pending_lyrics {
        spawn_lyrics_lookup_task(app.clone(), state.clone(), id);
    }
    if let Some((uri, art_key)) = pending_artwork {
        spawn_artwork_palette_task(app.clone(), state.clone(), uri, art_key);
    }

    dispatch_incremental_batch(app, snapshot.0);
}

#[tauri::command]
fn get_border_cursor(
    window: WebviewWindow,
    targets: tauri::State<'_, ActiveBorderTargets>,
) -> BorderCursorEvent {
    let Some((cx, cy)) = get_global_cursor_pos() else {
        return BorderCursorEvent {
            x: -999.0,
            y: -999.0,
            active: false,
        };
    };
    if let Ok(guard) = targets.read() {
        if let Some(target) = guard.iter().find(|t| t.label == window.label()) {
            let m = &target.monitor;
            return compute_border_cursor_event(
                cx,
                cy,
                m.x,
                m.y,
                m.width.max(320),
                m.height.max(240),
                m.scale_factor,
            );
        }
    }
    let (Ok(pos), Ok(size), Ok(scale)) = (
        window.outer_position(),
        window.outer_size(),
        window.scale_factor(),
    ) else {
        return BorderCursorEvent {
            x: -999.0,
            y: -999.0,
            active: false,
        };
    };
    compute_border_cursor_event(cx, cy, pos.x, pos.y, size.width, size.height, scale)
}

#[tauri::command]
async fn get_app_state(state: tauri::State<'_, SharedRuntime>) -> Result<AuroraAppState, String> {
    let guard = state.lock().await;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn update_preferences(
    app: AppHandle,
    state: tauri::State<'_, SharedRuntime>,
    preferences: UserPreferences,
) -> Result<AuroraAppState, String> {
    let should_run_audio = preferences.audio_analysis_enabled
        || (preferences.border_enabled && preferences.border_animation == "music_sync");
    let source_id = preferences.audio_source_id.clone();

    let (
        snapshot,
        fullscreen_paused,
        monitors,
        topo_changed,
        start_at_login_changed,
        keep_awake_changed,
        prev_notice,
    ) = {
        let mut guard = state.lock().await;
        let prev = &guard.preferences;
        let start_at_login_changed = prev.start_at_login != preferences.start_at_login;
        let keep_awake_changed = prev.keep_screen_awake != preferences.keep_screen_awake;
        let topo_changed = guard.monitors.is_empty()
            || prev.lyric_style != preferences.lyric_style
            || prev.black_background != preferences.black_background
            || prev.border_enabled != preferences.border_enabled
            || prev.border_monitors != preferences.border_monitors
            || prev.show_desktop_lyrics != preferences.show_desktop_lyrics
            || prev.enabled_monitors != preferences.enabled_monitors
            || prev.show_now_playing_window != preferences.show_now_playing_window
            || prev.hide_from_capture != preferences.hide_from_capture
            || prev.hide_tray_icon != preferences.hide_tray_icon
            || prev.pause_on_fullscreen != preferences.pause_on_fullscreen;
        let m = if topo_changed {
            detect_monitors(&app)
        } else {
            guard.monitors.clone()
        };
        guard.preferences = preferences.clone();
        guard.monitors = m.clone();
        save_preferences(&guard.prefs_path, &guard.preferences);
        // Refresh selected timeline position to current monotonic time before emitting
        // so switching styles in the overlay never receives a stale poll timestamp.
        let now_ms = guard.now_monotonic_ms();
        let live_pos_opt = guard.timeline_anchor.as_ref().and_then(|anchor| {
            if anchor.was_playing {
                let elapsed = now_ms.saturating_sub(anchor.anchor_mono_ms) as f64;
                Some(
                    anchor
                        .anchor_pos_ms
                        .saturating_add((elapsed * anchor.playback_rate).round() as u64),
                )
            } else {
                None
            }
        });
        if let (Some(live_pos), Some(sel)) = (live_pos_opt, guard.arbitrated.selected.as_mut()) {
            let dur_cap = sel
                .timeline
                .duration_ms
                .or_else(|| sel.identity.as_ref().and_then(|i| i.duration_ms));
            sel.timeline.position_ms = if let Some(d) = dur_cap {
                live_pos.min(d)
            } else {
                live_pos
            };
            sel.timeline.sampled_at_monotonic_ms = now_ms;
        }
        (
            guard.snapshot(),
            guard.fullscreen_paused,
            m,
            topo_changed,
            start_at_login_changed,
            keep_awake_changed,
            guard.runtime_notice.clone(),
        )
    };

    if keep_awake_changed {
        apply_keep_screen_awake(preferences.keep_screen_awake);
    }
    if start_at_login_changed {
        if let Err(err) = apply_start_at_login(preferences.start_at_login) {
            let mut guard = state.lock().await;
            guard.runtime_notice = Some(err);
        } else if prev_notice.is_some() {
            let mut guard = state.lock().await;
            guard.runtime_notice = None;
        }
    }

    ensure_audio_loop_state(&app, state.inner(), should_run_audio, source_id).await;
    if topo_changed {
        sync_windows_for_state(&app, &preferences, &monitors, fullscreen_paused);
    } else {
        restack_overlay_layers_if_needed(&app, preferences.black_background);
    }
    let batch = {
        let mut guard = state.lock().await;
        collect_incremental_batch(&mut guard)
    };
    dispatch_incremental_batch(&app, batch);
    Ok(snapshot)
}

#[tauri::command]
async fn control_media_session(
    app: AppHandle,
    state: tauri::State<'_, SharedRuntime>,
    action: String,
) -> Result<(), String> {
    let session_id = {
        let guard = state.lock().await;
        guard
            .arbitrated
            .selected
            .as_ref()
            .map(|s| s.session_id.clone())
            .ok_or_else(|| "No active media session to control".to_string())?
    };

    #[cfg(target_os = "windows")]
    {
        let sid = session_id.clone();
        let act = action.clone();
        tokio::task::spawn_blocking(move || {
            aurora_platform_windows::send_transport_action(&sid, &act)
        })
        .await
        .map_err(|e| e.to_string())??;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (session_id, action);
    }

    // Give Windows GSMTC a brief moment to flip PlaybackStatus before polling
    tokio::time::sleep(Duration::from_millis(120)).await;
    refresh_cycle(&app, state.inner()).await;
    let black_bg = state.lock().await.preferences.black_background;
    restack_overlay_layers_if_needed(&app, black_bg);
    Ok(())
}

#[tauri::command]
async fn seek_media_session(
    app: AppHandle,
    state: tauri::State<'_, SharedRuntime>,
    position_ms: u64,
) -> Result<(), String> {
    let session_id = {
        let mut guard = state.lock().await;
        let now_ms = guard.now_monotonic_ms();
        let sid = guard
            .arbitrated
            .selected
            .as_ref()
            .map(|s| s.session_id.clone())
            .ok_or_else(|| "No active media session to seek".to_string())?;
        if let Some(anchor) = guard.timeline_anchor.as_mut() {
            anchor.anchor_pos_ms = position_ms;
            anchor.anchor_mono_ms = now_ms;
            anchor.last_gsmtc_pos_ms = position_ms;
        }
        if let Some(sel) = guard.arbitrated.selected.as_mut() {
            sel.timeline.position_ms = position_ms;
            sel.timeline.sampled_at_monotonic_ms = now_ms;
        }
        sid
    };

    #[cfg(target_os = "windows")]
    {
        let sid = session_id.clone();
        tokio::task::spawn_blocking(move || {
            aurora_platform_windows::seek_media_session(&sid, position_ms)
        })
        .await
        .map_err(|e| e.to_string())??;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (session_id, position_ms);
    }

    refresh_cycle(&app, state.inner()).await;
    let black_bg = state.lock().await.preferences.black_background;
    restack_overlay_layers_if_needed(&app, black_bg);
    Ok(())
}

#[tauri::command]
async fn refresh_media_sessions(
    app: AppHandle,
    state: tauri::State<'_, SharedRuntime>,
) -> Result<AuroraAppState, String> {
    refresh_cycle(&app, state.inner()).await;
    let guard = state.lock().await;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn set_manual_lrc(
    app: AppHandle,
    state: tauri::State<'_, SharedRuntime>,
    lrc_content: String,
    title: Option<String>,
    artist: Option<String>,
) -> Result<AuroraAppState, String> {
    let (snapshot, batch) = {
        let mut guard = state.lock().await;
        let track_key = guard
            .arbitrated
            .selected
            .as_ref()
            .and_then(|s| s.identity.as_ref())
            .map(build_track_key)
            .unwrap_or_else(|| {
                let t = title.unwrap_or_else(|| "local-track".to_string());
                let a = artist.unwrap_or_else(|| "local-artist".to_string());
                format!("{}::{}", normalize_text(&a), normalize_text(&t))
            });
        let doc = parse_lrc(
            &track_key,
            &lrc_content,
            "Local LRC",
            Some("Imported local .lrc file".to_string()),
            now_epoch_ms(),
        );
        guard.lyrics_negative_cache.remove(&track_key);
        insert_bounded_cache(&mut guard.lyrics_cache, track_key, doc.clone());
        guard.lyrics = Some(doc);
        guard.lyrics_loading = false;
        let batch = collect_incremental_batch(&mut guard);
        (guard.snapshot(), batch)
    };
    dispatch_incremental_batch(&app, batch);
    Ok(snapshot)
}

#[tauri::command]
async fn clear_artwork_cache(state: tauri::State<'_, SharedRuntime>) -> Result<u64, String> {
    let mut guard = state.lock().await;
    let removed = guard.artwork_cache.clear().map_err(|e| e.to_string())?;
    guard.palette_cache.clear();
    Ok(removed)
}

#[tauri::command]
async fn get_audio_sources(
    state: tauri::State<'_, SharedRuntime>,
) -> Result<Vec<AudioSourceDescriptor>, String> {
    let sources = collect_audio_sources();
    let mut guard = state.lock().await;
    guard.audio_sources = sources.clone();
    Ok(sources)
}

#[tauri::command]
async fn get_monitors(app: AppHandle) -> Result<Vec<MonitorDescriptor>, String> {
    Ok(detect_monitors(&app))
}

#[tauri::command]
async fn export_diagnostics(state: tauri::State<'_, SharedRuntime>) -> Result<String, String> {
    let guard = state.lock().await;
    let payload = serde_json::json!({
        "app": "Aurora",
        "version": env!("CARGO_PKG_VERSION"),
        "compositor": guard.compositor,
        "monitors": guard.monitors,
        "sessionCount": guard.arbitrated.all_sessions.len(),
        "selectionReason": guard.arbitrated.selection_reason,
        "audioActive": guard.audio_features.active,
        "preferences": guard.preferences,
    });
    serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())
}

#[tauri::command]
async fn retry_lyrics_lookup(
    app: AppHandle,
    state: tauri::State<'_, SharedRuntime>,
) -> Result<(), String> {
    let identity = {
        let mut guard = state.lock().await;
        let id = guard
            .arbitrated
            .selected
            .as_ref()
            .and_then(|s| s.identity.clone())
            .ok_or_else(|| "No active track to look up".to_string())?;
        let key = build_track_key(&id);
        guard.lyrics_cache.remove(&key);
        guard.lyrics_negative_cache.remove(&key);
        if let Some((prev_key, prev_handle)) = guard.active_lyrics_abort.take() {
            prev_handle.abort();
            guard.lyrics_in_flight.remove(&prev_key);
        }
        guard.lyrics_in_flight.insert(key);
        guard.lyrics = None;
        guard.lyrics_loading = true;
        let batch = collect_incremental_batch(&mut guard);
        drop(guard);
        dispatch_incremental_batch(&app, batch);
        id
    };
    spawn_lyrics_lookup_task(app, state.inner().clone(), identity);
    Ok(())
}

#[tauri::command]
async fn show_main_window(
    app: AppHandle,
    state: tauri::State<'_, SharedRuntime>,
) -> Result<(), String> {
    let black_bg = state.lock().await.preferences.black_background;
    bring_main_studio_to_front(&app, black_bg);
    Ok(())
}

#[tauri::command]
async fn quit_app(app: AppHandle, state: tauri::State<'_, SharedRuntime>) -> Result<(), String> {
    let mut guard = state.lock().await;
    guard.exiting.store(true, Ordering::Relaxed);
    if let Some(flag) = guard.audio_stop_flag.take() {
        flag.store(true, Ordering::Relaxed);
    }
    apply_keep_screen_awake(false);
    drop(guard);
    app.exit(0);
    Ok(())
}

fn setup_tray(app: &AppHandle, state: SharedRuntime) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "Open Aurora Studio", true, None::<&str>)?;
    let lyrics_item = MenuItem::with_id(
        app,
        "toggle_lyrics",
        "Toggle Desktop Lyrics",
        true,
        None::<&str>,
    )?;
    let border_item = MenuItem::with_id(
        app,
        "toggle_border",
        "Toggle Border Glow",
        true,
        None::<&str>,
    )?;
    let np_item = MenuItem::with_id(
        app,
        "toggle_now_playing",
        "Toggle Now Playing Card",
        true,
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit Aurora", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&show_item, &lyrics_item, &border_item, &np_item, &quit_item],
    )?;

    let icon_bytes = include_bytes!("../icons/32x32.png");
    let icon = tauri::image::Image::from_bytes(icon_bytes)?;

    let state_menu = state.clone();
    let state_click = state.clone();
    let tray = TrayIconBuilder::with_id("aurora-tray")
        .icon(icon)
        .tooltip("Aurora — Kinetic Lyrics & Border Glow")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app_handle, event| {
            let app = app_handle.clone();
            let rt = state_menu.clone();
            match event.id.as_ref() {
                "show" => {
                    let black_bg = rt
                        .try_lock()
                        .map(|g| g.preferences.black_background)
                        .unwrap_or(false);
                    bring_main_studio_to_front(&app, black_bg);
                }
                "toggle_lyrics" | "toggle_border" | "toggle_now_playing" => {
                    let action = event.id.as_ref().to_string();
                    tauri::async_runtime::spawn(async move {
                        let (prefs, monitors, fs_paused, batch) = {
                            let mut guard = rt.lock().await;
                            match action.as_str() {
                                "toggle_lyrics" => {
                                    guard.preferences.show_desktop_lyrics =
                                        !guard.preferences.show_desktop_lyrics;
                                }
                                "toggle_border" => {
                                    guard.preferences.border_enabled =
                                        !guard.preferences.border_enabled;
                                }
                                "toggle_now_playing" => {
                                    guard.preferences.show_now_playing_window =
                                        !guard.preferences.show_now_playing_window;
                                }
                                _ => {}
                            }
                            save_preferences(&guard.prefs_path, &guard.preferences);
                            let m = detect_monitors(&app);
                            guard.monitors = m.clone();
                            (
                                guard.preferences.clone(),
                                m,
                                guard.fullscreen_paused,
                                collect_incremental_batch(&mut guard),
                            )
                        };
                        sync_windows_for_state(&app, &prefs, &monitors, fs_paused);
                        dispatch_incremental_batch(&app, batch);
                    });
                }
                "quit" => {
                    let rt_q = state_click.clone();
                    tauri::async_runtime::spawn(async move {
                        let mut guard = rt_q.lock().await;
                        guard.exiting.store(true, Ordering::Relaxed);
                        if let Some(flag) = guard.audio_stop_flag.take() {
                            flag.store(true, Ordering::Relaxed);
                        }
                        apply_keep_screen_awake(false);
                        drop(guard);
                        app.exit(0);
                    });
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                let black_bg = app
                    .try_state::<SharedRuntime>()
                    .and_then(|rt| rt.try_lock().ok().map(|g| g.preferences.black_background))
                    .unwrap_or(false);
                bring_main_studio_to_front(app, black_bg);
            }
        })
        .build(app)?;

    let hide_tray = state.blocking_lock().preferences.hide_tray_icon;
    let _ = tray.set_visible(!hide_tray);
    Ok(())
}

#[cfg(target_os = "windows")]
fn acquire_single_instance_lock() -> Option<isize> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateMutexW(attrs: isize, initial_owner: i32, name: *const u16) -> isize;
        fn GetLastError() -> u32;
        fn CloseHandle(handle: isize) -> i32;
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn FindWindowW(class_name: *const u16, window_name: *const u16) -> isize;
        fn ShowWindow(hwnd: isize, cmd_show: i32) -> i32;
        fn SetForegroundWindow(hwnd: isize) -> i32;
    }

    const ERROR_ALREADY_EXISTS: u32 = 183;
    const SW_RESTORE: i32 = 9;

    let mutex_name: Vec<u16> = "Local\\AuroraDesktopLyrics_SingleInstance_v1\0"
        .encode_utf16()
        .collect();
    unsafe {
        let handle = CreateMutexW(0, 0, mutex_name.as_ptr());
        if handle == 0 {
            return None;
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let title: Vec<u16> = "Aurora\0".encode_utf16().collect();
            let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
            if hwnd != 0 {
                let _ = ShowWindow(hwnd, SW_RESTORE);
                let _ = SetForegroundWindow(hwnd);
            }
            let _ = CloseHandle(handle);
            return None;
        }
        Some(handle)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    let _single_instance_guard = match acquire_single_instance_lock() {
        Some(handle) => handle,
        None => return,
    };

    let (prefs_path, cache_dir) = config_paths();
    let prefs = load_preferences(&prefs_path);
    let artwork_cache = ArtworkCache::new(cache_dir.clone(), prefs.cache_limit_mb.max(16))
        .unwrap_or_else(|_| {
            ArtworkCache::new(std::env::temp_dir().join("aurora-artwork"), 32)
                .expect("fallback temp artwork cache")
        });
    let runtime = Arc::new(Mutex::new(BackendRuntime {
        start_instant: Instant::now(),
        arbitrated: ArbitratedSession {
            selected: None,
            all_sessions: Vec::new(),
            selection_reason: "Starting session listener".to_string(),
        },
        timeline_anchor: None,
        lyrics: None,
        lyrics_cache: HashMap::new(),
        lyrics_negative_cache: HashMap::new(),
        lyrics_in_flight: HashSet::new(),
        active_lyrics_abort: None,
        lyrics_loading: false,
        palette: PaletteTokens::default(),
        palette_cache: HashMap::new(),
        palette_in_flight: HashSet::new(),
        active_art_key: None,
        emitted_channels: EmittedChannelHashes::default(),
        monitor_poll_tick: 0,
        audio_features: AudioFeatures::default(),
        audio_smoother: AudioFeatureSmoother::default(),
        preferences: prefs,
        monitors: Vec::new(),
        audio_sources: collect_audio_sources(),
        compositor: collect_compositor_status(),
        fullscreen_paused: false,
        runtime_notice: None,
        artwork_cache,
        prefs_path,
        audio_stop_flag: None,
        exiting: Arc::new(AtomicBool::new(false)),
    }));

    let runtime_setup = runtime.clone();
    let runtime_close = runtime.clone();
    let active_border_targets: ActiveBorderTargets = Arc::new(std::sync::RwLock::new(Arc::new(Vec::new())));
    let active_audio_targets: ActiveAudioTargets = Arc::new(std::sync::RwLock::new(Arc::new(AudioTargetConfig::default())));
    let targets_setup = active_border_targets.clone();

    tauri::Builder::default()
        .manage(runtime)
        .manage(active_border_targets)
        .manage(active_audio_targets)
        .setup(move |app| {
            let handle = app.handle().clone();
            let _ = setup_tray(&handle, runtime_setup.clone());

            let (prefs_init, monitors_init, fs_paused) = {
                let mut guard = runtime_setup.blocking_lock();
                let m = detect_monitors(&handle);
                guard.monitors = m.clone();
                apply_keep_screen_awake(guard.preferences.keep_screen_awake);
                (guard.preferences.clone(), m, guard.fullscreen_paused)
            };

            sync_windows_for_state(&handle, &prefs_init, &monitors_init, fs_paused);

            let rt_audio = runtime_setup.clone();
            let app_audio = handle.clone();
            let should_run_audio = prefs_init.audio_analysis_enabled
                || (prefs_init.border_enabled && prefs_init.border_animation == "music_sync");
            if should_run_audio {
                let src = prefs_init.audio_source_id.clone();
                tauri::async_runtime::spawn(async move {
                    ensure_audio_loop_state(&app_audio, &rt_audio, true, src).await;
                });
            }

            // Event-driven GSMTC listener + adaptive fallback ticker (750ms playing / 2000ms idle)
            let gsmtc_notify = Arc::new(tokio::sync::Notify::new());
            let gsmtc_notify_cb = gsmtc_notify.clone();
            let exiting_gsmtc = runtime_setup.blocking_lock().exiting.clone();
            aurora_platform_windows::spawn_gsmtc_event_listener(exiting_gsmtc, move || {
                gsmtc_notify_cb.notify_one();
            });

            let rt_poll = runtime_setup.clone();
            let app_poll = handle.clone();
            let exiting_poll = runtime_setup.blocking_lock().exiting.clone();
            tauri::async_runtime::spawn(async move {
                while !exiting_poll.load(Ordering::Relaxed) {
                    refresh_cycle(&app_poll, &rt_poll).await;
                    let is_playing = rt_poll
                        .lock()
                        .await
                        .arbitrated
                        .selected
                        .as_ref()
                        .map(|s| {
                            s.timeline.status == PlaybackStatus::Playing
                                || s.timeline.status == PlaybackStatus::Buffering
                        })
                        .unwrap_or(false);
                    let fallback_ms = if is_playing { 750 } else { 2000 };
                    tokio::select! {
                        _ = gsmtc_notify.notified() => {}
                        _ = tokio::time::sleep(Duration::from_millis(fallback_ms)) => {}
                    }
                }
            });

            spawn_border_cursor_tracker(
                handle.clone(),
                targets_setup.clone(),
                runtime_setup.blocking_lock().exiting.clone(),
            );

            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let rt = runtime_close.clone();
                    let hide_only = rt
                        .try_lock()
                        .map(|g| !g.exiting.load(Ordering::Relaxed) && !g.preferences.hide_tray_icon)
                        .unwrap_or(false);
                    if hide_only {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_app_state,
            update_preferences,
            control_media_session,
            seek_media_session,
            refresh_media_sessions,
            set_manual_lrc,
            clear_artwork_cache,
            get_audio_sources,
            get_monitors,
            get_border_cursor,
            sample_lyrics_backdrop_luminance,
            show_main_window,
            export_diagnostics,
            retry_lyrics_lookup,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Aurora application");
}

#[cfg(test)]
mod tests {
    use super::{compute_border_cursor_event, is_cursor_in_black_dock};

    #[test]
    fn maps_cursor_across_primary_and_scaled_secondary_monitors() {
        let on_primary = compute_border_cursor_event(1900, 18, 0, 0, 1920, 1080, 1.0);
        assert!(on_primary.active);
        assert!((on_primary.x - 1900.0).abs() < 0.05);
        assert!((on_primary.y - 18.0).abs() < 0.05);

        let on_secondary = compute_border_cursor_event(-2400, 150, -2560, 0, 2560, 1440, 1.25);
        assert!(on_secondary.active);
        assert!((on_secondary.x - 128.0).abs() < 0.05);
        assert!((on_secondary.y - 120.0).abs() < 0.05);

        let far_away = compute_border_cursor_event(1500, 500, -2560, 0, 1920, 1080, 1.0);
        assert!(!far_away.active);
    }

    #[test]
    fn detects_black_background_bottom_dock_hitbox() {
        assert!(is_cursor_in_black_dock(768.0, 828.0, 1536.0, 864.0));
        assert!(!is_cursor_in_black_dock(768.0, 420.0, 1536.0, 864.0));
        assert!(!is_cursor_in_black_dock(140.0, 828.0, 1536.0, 864.0));
    }

    #[test]
    fn user_preferences_deserialize_defaults_black_background_false() {
        let mut val = serde_json::to_value(aurora_core::UserPreferences::default()).unwrap();
        val.as_object_mut().unwrap().remove("blackBackground");
        let parsed: aurora_core::UserPreferences = serde_json::from_value(val).unwrap();
        assert!(!parsed.black_background);
    }

    #[test]
    fn bounded_cache_respects_max_capacity() {
        let mut map = std::collections::HashMap::new();
        for i in 0..(super::MAX_MEMORY_CACHE_ENTRIES + 20) {
            super::insert_bounded_cache(&mut map, format!("k-{i}"), i);
        }
        assert_eq!(map.len(), super::MAX_MEMORY_CACHE_ENTRIES);
    }

    #[test]
    fn incremental_events_emit_only_changed_channels_with_monotonic_seq() {
        let mut rt = super::BackendRuntime {
            start_instant: std::time::Instant::now(),
            arbitrated: aurora_core::ArbitratedSession {
                selected: None,
                all_sessions: Vec::new(),
                selection_reason: "idle".to_string(),
            },
            timeline_anchor: None,
            lyrics: None,
            lyrics_cache: std::collections::HashMap::new(),
            lyrics_negative_cache: std::collections::HashMap::new(),
            lyrics_in_flight: std::collections::HashSet::new(),
            active_lyrics_abort: None,
            lyrics_loading: false,
            palette: aurora_core::PaletteTokens::default(),
            palette_cache: std::collections::HashMap::new(),
            palette_in_flight: std::collections::HashSet::new(),
            active_art_key: None,
            emitted_channels: super::EmittedChannelHashes::default(),
            monitor_poll_tick: 0,
            audio_features: aurora_core::AudioFeatures::default(),
            audio_smoother: aurora_visuals::AudioFeatureSmoother::default(),
            preferences: aurora_core::UserPreferences::default(),
            monitors: Vec::new(),
            audio_sources: Vec::new(),
            compositor: super::collect_compositor_status(),
            fullscreen_paused: false,
            runtime_notice: None,
            artwork_cache: aurora_visuals::ArtworkCache::new(
                std::env::temp_dir().join("aurora-test-art"),
                16,
            )
            .unwrap(),
            prefs_path: std::env::temp_dir().join("aurora-test-prefs.json"),
            audio_stop_flag: None,
            exiting: std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
        };

        let first = super::collect_incremental_batch(&mut rt);
        assert!(first.session.is_some());
        assert!(first.preferences.is_some());
        let first_max_seq = rt.emitted_channels.seq;
        assert!(first_max_seq >= 1);

        // Second call with no changes emits nothing
        let second = super::collect_incremental_batch(&mut rt);
        assert!(second.session.is_none());
        assert!(second.timeline.is_none());
        assert!(second.lyrics.is_none());
        assert!(second.palette.is_none());
        assert!(second.preferences.is_none());
        assert!(second.monitors.is_none());

        // Changing only palette emits only palette with higher seq
        rt.palette.glow = "#ff0055".to_string();
        let third = super::collect_incremental_batch(&mut rt);
        assert!(third.palette.is_some());
        assert!(third.palette.as_ref().unwrap().seq > first_max_seq);
        assert!(third.session.is_none());
        assert!(third.lyrics.is_none());
        assert!(third.preferences.is_none());
    }

    #[test]
    fn negative_lyrics_cache_respects_ttl_and_clears_on_manual_retry() {
        let mut neg = std::collections::HashMap::new();
        let now = std::time::Instant::now();
        super::insert_bounded_cache(&mut neg, "artist::missing".to_string(), now);
        assert!(super::is_negatively_cached(&mut neg, "artist::missing", now));
        neg.remove("artist::missing");
        assert!(!super::is_negatively_cached(&mut neg, "artist::missing", now));
    }
}
