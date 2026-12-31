use aurora_core::{AudioFeatures, CoreError, MediaSessionProvider, MediaSessionSnapshot};

#[derive(Debug, Clone)]
pub struct AudioSourceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use aurora_core::{
        MediaTimeline, PlaybackStatus, SessionCapabilities, TrackIdentity, classify_player_family,
        normalize_text,
    };
    use std::collections::HashMap;
    use std::sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    };
    use std::time::Duration;
    use windows::Foundation::TypedEventHandler;
    use windows::Media::Control::{
        CurrentSessionChangedEventArgs,
        GlobalSystemMediaTransportControlsSession,
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
        MediaPropertiesChangedEventArgs,
        PlaybackInfoChangedEventArgs,
        SessionsChangedEventArgs,
        TimelinePropertiesChangedEventArgs,
    };
    use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};
    use windows::Win32::Foundation::{CloseHandle, ERROR_FILE_NOT_FOUND, ERROR_SUCCESS, HWND, POINT, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
    };
    use windows::Win32::Media::Audio::{
        AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
        AUDCLNT_STREAMFLAGS_LOOPBACK, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator,
        MMDeviceEnumerator, eConsole, eRender,
    };
    use windows::Win32::System::Com::{
        CLSCTX_ALL, COINIT_MULTITHREADED, CoInitializeEx, CoTaskMemFree, CoUninitialize,
    };
    use windows::Win32::System::Power::{
        ES_CONTINUOUS, ES_DISPLAY_REQUIRED, SetThreadExecutionState,
    };
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE, REG_SZ, RegCloseKey,
        RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW,
    };
    use windows::Win32::System::Threading::{
        CreateEventW, GetCurrentProcessId, INFINITE, OpenProcess, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW, WaitForSingleObject,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GWL_EXSTYLE, GWL_STYLE, GW_HWNDPREV, GetClassNameW, GetCursorPos, GetDesktopWindow,
        GetForegroundWindow, GetShellWindow, GetWindow, GetWindowLongW, GetWindowRect,
        GetWindowThreadProcessId, HWND_TOPMOST, IsWindowVisible, SWP_ASYNCWINDOWPOS,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SetWindowPos, WS_CAPTION, WS_EX_TOOLWINDOW,
    };
    use windows::core::{PCWSTR, PWSTR};

    const MAX_THUMBNAIL_BYTES: u32 = 2 * 1024 * 1024;
    const MAX_THUMB_CACHE_ENTRIES: usize = 16;

    #[derive(Clone)]
    struct CachedThumbnail {
        title: String,
        artist: String,
        album: Option<String>,
        artwork_uri: Option<String>,
        polls_since_refresh: u8,
    }

    fn thumbnail_cache() -> &'static Mutex<HashMap<String, CachedThumbnail>> {
        static CACHE: OnceLock<Mutex<HashMap<String, CachedThumbnail>>> = OnceLock::new();
        CACHE.get_or_init(|| Mutex::new(HashMap::new()))
    }

    pub(super) fn resolve_cached_thumbnail<F>(
        session_key: &str,
        title: &str,
        artist: &str,
        album: Option<&str>,
        fetch: F,
    ) -> Option<String>
    where
        F: FnOnce() -> Option<String>,
    {
        if let Ok(mut guard) = thumbnail_cache().lock() {
            if let Some(entry) = guard.get_mut(session_key) {
                let same_track = entry.title == title
                    && entry.artist == artist
                    && entry.album.as_deref() == album;
                let has_identity = !title.is_empty() || !artist.is_empty();
                if same_track && (has_identity || entry.polls_since_refresh < 20) {
                    entry.polls_since_refresh = entry.polls_since_refresh.saturating_add(1);
                    return entry.artwork_uri.clone();
                }
            }
        }

        let fresh = fetch();
        if let Ok(mut guard) = thumbnail_cache().lock() {
            if guard.len() >= MAX_THUMB_CACHE_ENTRIES && !guard.contains_key(session_key) {
                if let Some(oldest_key) = guard.keys().next().cloned() {
                    guard.remove(&oldest_key);
                }
            }
            guard.insert(
                session_key.to_string(),
                CachedThumbnail {
                    title: title.to_string(),
                    artist: artist.to_string(),
                    album: album.map(ToString::to_string),
                    artwork_uri: fresh.clone(),
                    polls_since_refresh: 0,
                },
            );
        }
        fresh
    }

    fn encode_base64(bytes: &[u8]) -> String {
        const TABLE: &[u8; 64] =
            b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
        for chunk in bytes.chunks(3) {
            let b0 = chunk[0] as u32;
            let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
            let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
            let n = (b0 << 16) | (b1 << 8) | b2;
            out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
            out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
            out.push(if chunk.len() > 1 {
                TABLE[((n >> 6) & 0x3f) as usize] as char
            } else {
                '='
            });
            out.push(if chunk.len() > 2 {
                TABLE[(n & 0x3f) as usize] as char
            } else {
                '='
            });
        }
        out
    }

    fn read_thumbnail_data_uri(thumb: &IRandomAccessStreamReference) -> Option<String> {
        let stream = thumb.OpenReadAsync().ok()?.join().ok()?;
        let content_type = stream
            .ContentType()
            .ok()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "image/png".to_string());
        let mime = match content_type.to_ascii_lowercase().as_str() {
            "image/jpeg" | "image/jpg" => "image/jpeg",
            "image/webp" => "image/webp",
            "image/gif" => "image/gif",
            _ => "image/png",
        };
        let size = stream.Size().ok()?;
        if size == 0 || size > MAX_THUMBNAIL_BYTES as u64 {
            return None;
        }
        let len = size as u32;
        let input = stream.GetInputStreamAt(0).ok()?;
        let reader = DataReader::CreateDataReader(&input).ok()?;
        let loaded = reader.LoadAsync(len).ok()?.join().ok()?;
        if loaded == 0 {
            return None;
        }
        let mut buf = vec![0u8; loaded as usize];
        reader.ReadBytes(&mut buf).ok()?;
        Some(format!("data:{mime};base64,{}", encode_base64(&buf)))
    }

    fn map_playback_status(
        status: GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    ) -> PlaybackStatus {
        match status {
            GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing => {
                PlaybackStatus::Playing
            }
            GlobalSystemMediaTransportControlsSessionPlaybackStatus::Paused => {
                PlaybackStatus::Paused
            }
            GlobalSystemMediaTransportControlsSessionPlaybackStatus::Changing => {
                PlaybackStatus::Buffering
            }
            _ => PlaybackStatus::Stopped,
        }
    }

    fn friendly_app_name(app_id: &str) -> String {
        let trimmed = app_id.trim();
        if trimmed.is_empty() {
            return "Windows Media".to_string();
        }
        let lower = trimmed.to_ascii_lowercase();
        if lower.contains("spotify") {
            return "Spotify".to_string();
        }
        if lower.contains("applemusic") || lower.contains("itunes") {
            return "Apple Music".to_string();
        }
        if lower.contains("msedge") {
            return "Microsoft Edge".to_string();
        }
        if lower.contains("chrome") {
            return "Google Chrome".to_string();
        }
        if lower.contains("firefox") {
            return "Firefox".to_string();
        }
        if lower.contains("brave") {
            return "Brave".to_string();
        }
        let base = trimmed
            .split('!')
            .next()
            .unwrap_or(trimmed)
            .rsplit('\\')
            .next()
            .unwrap_or(trimmed);
        let no_exe = base.strip_suffix(".exe").unwrap_or(base);
        let clean = no_exe.split('_').next().unwrap_or(no_exe);
        if clean.is_empty() {
            trimmed.to_string()
        } else {
            clean.to_string()
        }
    }

    fn snapshot_session(
        session: &GlobalSystemMediaTransportControlsSession,
        now_monotonic_ms: u64,
    ) -> Option<MediaSessionSnapshot> {
        let app_id = session
            .SourceAppUserModelId()
            .ok()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "windows.media".to_string());
        let app_name = friendly_app_name(&app_id);

        let playback = session.GetPlaybackInfo().ok()?;
        let status = playback
            .PlaybackStatus()
            .map(map_playback_status)
            .unwrap_or(PlaybackStatus::Stopped);

        let playback_rate = playback
            .PlaybackRate()
            .ok()
            .and_then(|r| r.Value().ok())
            .unwrap_or(1.0);

        let controls = playback.Controls().ok();
        let can_play_pause = controls
            .as_ref()
            .and_then(|c| c.IsPlayPauseToggleEnabled().ok())
            .unwrap_or(false);
        let can_skip = controls
            .as_ref()
            .and_then(|c| c.IsNextEnabled().ok())
            .unwrap_or(false);

        let timeline_props = session.GetTimelineProperties().ok();
        let (position_ms, duration_ms, seekable) = if let Some(tp) = timeline_props {
            let pos_ticks = tp.Position().map(|d| d.Duration).unwrap_or(0).max(0);
            let start_ticks = tp.StartTime().map(|d| d.Duration).unwrap_or(0).max(0);
            let end_ticks = tp.EndTime().map(|d| d.Duration).unwrap_or(0).max(0);
            let dur_ticks = end_ticks.saturating_sub(start_ticks);
            let base_pos_ms = (pos_ticks.saturating_sub(start_ticks) / 10_000) as u64;
            let dur_ms = if dur_ticks > 0 {
                Some((dur_ticks / 10_000) as u64)
            } else {
                None
            };
            // Extrapolate using WinRT LastUpdatedTime so stale GSMTC checkpoints never freeze playback lyrics!
            let updated_ticks = tp.LastUpdatedTime().map(|dt| dt.UniversalTime).unwrap_or(0);
            let adjusted_pos_ms = if status == PlaybackStatus::Playing && updated_ticks > 0 {
                let now_unix_ms = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as i64;
                let now_win_ticks = now_unix_ms.saturating_mul(10_000) + 116_444_736_000_000_000;
                let age_ms = ((now_win_ticks - updated_ticks) / 10_000).clamp(0, 300_000) as f64;
                let rate = if playback_rate > 0.0 { playback_rate } else { 1.0 };
                let live = base_pos_ms.saturating_add((age_ms * rate).round() as u64);
                if let Some(d) = dur_ms {
                    live.min(d)
                } else {
                    live
                }
            } else {
                base_pos_ms
            };
            let max_seek = tp.MaxSeekTime().map(|d| d.Duration).unwrap_or(0);
            (adjusted_pos_ms, dur_ms, max_seek > 0)
        } else {
            (0, None, false)
        };

        let media_props = session
            .TryGetMediaPropertiesAsync()
            .ok()
            .and_then(|op| op.join().ok());

        let (identity, artwork_uri) = if let Some(mp) = media_props {
            let title = mp
                .Title()
                .ok()
                .map(|s| s.to_string())
                .unwrap_or_default()
                .trim()
                .to_string();
            let artist = mp
                .Artist()
                .ok()
                .map(|s| s.to_string())
                .unwrap_or_default()
                .trim()
                .to_string();
            let album = mp
                .AlbumTitle()
                .ok()
                .map(|s| s.to_string().trim().to_string())
                .filter(|s| !s.is_empty());

            let thumb_uri = resolve_cached_thumbnail(
                &app_id,
                &title,
                &artist,
                album.as_deref(),
                || mp.Thumbnail().ok().and_then(|t| read_thumbnail_data_uri(&t)),
            );

            let id = if title.is_empty() && artist.is_empty() {
                None
            } else {
                let artists = if artist.is_empty() {
                    Vec::new()
                } else {
                    vec![artist.clone()]
                };
                Some(TrackIdentity {
                    track_id: None,
                    normalized_title: normalize_text(&title),
                    normalized_artist: normalize_text(&artist),
                    title,
                    artists,
                    album,
                    duration_ms,
                    source_app: app_name.clone(),
                    first_seen_at_ms: now_monotonic_ms,
                })
            };
            (id, thumb_uri)
        } else {
            (None, None)
        };

        let player_family = classify_player_family(&app_id, &app_name);

        let mut rev: u64 = 0xcbf29ce484222325;
        let mut fnv_mix = |bytes: &[u8]| {
            for &b in bytes {
                rev ^= b as u64;
                rev = rev.wrapping_mul(0x100000001b3);
            }
            rev ^= b'|' as u64;
            rev = rev.wrapping_mul(0x100000001b3);
        };
        fnv_mix(app_id.as_bytes());
        fnv_mix(&[status as u8]);
        fnv_mix(&position_ms.to_le_bytes());
        if let Some(id) = identity.as_ref() {
            fnv_mix(id.title.as_bytes());
        }

        Some(MediaSessionSnapshot {
            session_id: format!("gsmtc:{app_id}"),
            app_id,
            app_name,
            player_family,
            identity,
            timeline: MediaTimeline {
                status,
                position_ms,
                sampled_at_monotonic_ms: now_monotonic_ms,
                playback_rate,
                duration_ms,
                seekable,
                session_revision: rev,
            },
            capabilities: SessionCapabilities {
                has_timeline: duration_ms.is_some() || position_ms > 0,
                has_artwork: artwork_uri.is_some(),
                can_play_pause,
                can_skip,
            },
            artwork_uri,
        })
    }

    pub struct WindowsGsmtcProvider;

    impl MediaSessionProvider for WindowsGsmtcProvider {
        fn list_sessions(
            &self,
            now_monotonic_ms: u64,
        ) -> Result<Vec<MediaSessionSnapshot>, CoreError> {
            let com_ok = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
            let result = (|| {
                let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                    .map_err(|e| CoreError::BackendUnavailable(e.to_string()))?
                    .join()
                    .map_err(|e| CoreError::BackendUnavailable(e.to_string()))?;

                let sessions = manager
                    .GetSessions()
                    .map_err(|e| CoreError::BackendUnavailable(e.to_string()))?;

                let count = sessions.Size().unwrap_or(0);
                let mut list = Vec::with_capacity(count as usize);
                for idx in 0..count {
                    if let Ok(session) = sessions.GetAt(idx) {
                        if let Some(snap) = snapshot_session(&session, now_monotonic_ms) {
                            list.push(snap);
                        }
                    }
                }
                Ok(list)
            })();
            if com_ok {
                unsafe { CoUninitialize() };
            }
            result
        }
    }

    pub fn send_transport_action(session_id: &str, action: &str) -> Result<(), String> {
        let target_app_id = session_id.strip_prefix("gsmtc:").unwrap_or(session_id);
        let com_ok = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
        let res = (|| -> Result<(), String> {
            let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                .map_err(|e| e.to_string())?
                .join()
                .map_err(|e| e.to_string())?;
            let sessions = manager.GetSessions().map_err(|e| e.to_string())?;
            let count = sessions.Size().unwrap_or(0);
            for idx in 0..count {
                if let Ok(session) = sessions.GetAt(idx) {
                    let app_id = session
                        .SourceAppUserModelId()
                        .ok()
                        .map(|s| s.to_string())
                        .unwrap_or_default();
                    if app_id == target_app_id {
                        match action {
                            "play_pause" => {
                                let _ = session
                                    .TryTogglePlayPauseAsync()
                                    .map_err(|e| e.to_string())?
                                    .join();
                            }
                            "next" => {
                                let _ = session
                                    .TrySkipNextAsync()
                                    .map_err(|e| e.to_string())?
                                    .join();
                            }
                            "previous" => {
                                let _ = session
                                    .TrySkipPreviousAsync()
                                    .map_err(|e| e.to_string())?
                                    .join();
                            }
                            _ => return Err("Unsupported transport action".to_string()),
                        }
                        return Ok(());
                    }
                }
            }
            Err("Matching session not found".to_string())
        })();
        if com_ok {
            unsafe { CoUninitialize() };
        }
        res
    }

    pub fn seek_media_session(session_id: &str, position_ms: u64) -> Result<(), String> {
        let target_app_id = session_id.strip_prefix("gsmtc:").unwrap_or(session_id);
        let com_ok = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
        let res = (|| -> Result<(), String> {
            let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                .map_err(|e| e.to_string())?
                .join()
                .map_err(|e| e.to_string())?;
            let sessions = manager.GetSessions().map_err(|e| e.to_string())?;
            let count = sessions.Size().unwrap_or(0);
            let ticks = (position_ms as i64).saturating_mul(10_000);
            for idx in 0..count {
                if let Ok(session) = sessions.GetAt(idx) {
                    let app_id = session
                        .SourceAppUserModelId()
                        .ok()
                        .map(|s| s.to_string())
                        .unwrap_or_default();
                    if app_id == target_app_id {
                        let _ = session
                            .TryChangePlaybackPositionAsync(ticks)
                            .map_err(|e| e.to_string())?
                            .join();
                        return Ok(());
                    }
                }
            }
            Err("Matching session not found".to_string())
        })();
        if com_ok {
            unsafe { CoUninitialize() };
        }
        res
    }

    pub fn is_escape_key_down() -> bool {
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
        unsafe { (GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8000) != 0 }
    }

    pub fn set_keep_screen_awake(active: bool) {
        unsafe {
            if active {
                SetThreadExecutionState(ES_CONTINUOUS | ES_DISPLAY_REQUIRED);
            } else {
                SetThreadExecutionState(ES_CONTINUOUS);
            }
        }
    }

    pub(super) fn is_excluded_shell_or_popup_class(class_name: &str) -> bool {
        matches!(
            class_name,
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "NotifyIconOverflowWindow"
                | "TopLevelWindowForOverflowXamlIsland"
                | "Xaml_WindowedPopupClass"
                | "Windows.UI.Core.CoreWindow"
                | "ControlCenterWindow"
                | "TaskListThumbnailWnd"
                | "MultitaskingViewFrame"
                | "ForegroundStaging"
                | "ImmersiveLauncher"
                | "ApplicationManager_DesktopShellWindow"
                | "#32768"
        )
    }

    pub(super) fn is_excluded_shell_process_name(exe_name: &str) -> bool {
        let lower = exe_name.trim().to_ascii_lowercase();
        matches!(
            lower.as_str(),
            "explorer.exe"
                | "shellhost.exe"
                | "shellexperiencehost.exe"
                | "startmenuexperiencehost.exe"
                | "searchhost.exe"
                | "searchapp.exe"
                | "textinputhost.exe"
                | "lockapp.exe"
        )
    }

    fn process_exe_basename(pid: u32) -> Option<String> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 512];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            if !ok || len == 0 {
                return None;
            }
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            full.rsplit(['\\', '/']).next().map(|s| s.to_string())
        }
    }

    pub fn is_foreground_fullscreen() -> bool {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.0.is_null()
                || hwnd == GetShellWindow()
                || hwnd == GetDesktopWindow()
                || !IsWindowVisible(hwnd).as_bool()
            {
                return false;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 || pid == GetCurrentProcessId() {
                return false;
            }
            let mut class_buf = [0u16; 128];
            let class_len = GetClassNameW(hwnd, &mut class_buf);
            if class_len > 0 {
                let class_name = String::from_utf16_lossy(&class_buf[..class_len as usize]);
                if is_excluded_shell_or_popup_class(class_name.trim()) {
                    return false;
                }
            }
            if let Some(exe) = process_exe_basename(pid) {
                if is_excluded_shell_process_name(&exe) {
                    return false;
                }
            }
            let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            if (ex_style & WS_EX_TOOLWINDOW.0) != 0 {
                return false;
            }
            let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
            if (style & WS_CAPTION.0) == WS_CAPTION.0 {
                return false;
            }
            let mut win_rect = RECT::default();
            if GetWindowRect(hwnd, &mut win_rect).is_err() {
                return false;
            }
            let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            let mut mon_info = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(mon, &mut mon_info).as_bool() {
                return false;
            }
            let mr = mon_info.rcMonitor;
            win_rect.left <= mr.left
                && win_rect.top <= mr.top
                && win_rect.right >= mr.right
                && win_rect.bottom >= mr.bottom
        }
    }

    pub fn get_cursor_screen_pos() -> Option<(i32, i32)> {
        let mut pt = POINT::default();
        unsafe {
            if GetCursorPos(&mut pt).is_ok() {
                Some((pt.x, pt.y))
            } else {
                None
            }
        }
    }

    pub fn is_window_above_peer(above_raw: isize, below_raw: isize) -> bool {
        if above_raw == 0 || below_raw == 0 || above_raw == below_raw {
            return true;
        }
        let target_below = HWND(below_raw as *mut std::ffi::c_void);
        let mut cur = HWND(above_raw as *mut std::ffi::c_void);
        unsafe {
            for _ in 0..256 {
                match GetWindow(cur, GW_HWNDPREV) {
                    Ok(prev) if !prev.0.is_null() => {
                        if prev == target_below {
                            return false;
                        }
                        cur = prev;
                    }
                    _ => break,
                }
            }
        }
        true
    }

    pub fn ensure_window_above_peer(above_raw: isize, below_raw: isize) {
        if above_raw == 0 || below_raw == 0 || above_raw == below_raw {
            return;
        }
        if !is_window_above_peer(above_raw, below_raw) {
            unsafe {
                let _ = SetWindowPos(
                    HWND(above_raw as *mut std::ffi::c_void),
                    Some(HWND_TOPMOST),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
                );
            }
        }
    }

    fn wide_nul(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub(super) fn encode_reg_sz_bytes(value: &str) -> Vec<u8> {
        let wide = wide_nul(value);
        let mut bytes = Vec::with_capacity(wide.len() * 2);
        for unit in wide {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        bytes
    }

    pub fn set_start_at_login(enabled: bool, exe_path: &str) -> Result<(), String> {
        let subkey = wide_nul(r"Software\Microsoft\Windows\CurrentVersion\Run");
        let value_name = wide_nul("Aurora");
        unsafe {
            if enabled {
                let mut hkey = HKEY::default();
                let open_err = RegCreateKeyExW(
                    HKEY_CURRENT_USER,
                    PCWSTR(subkey.as_ptr()),
                    Some(0),
                    PCWSTR::null(),
                    REG_OPTION_NON_VOLATILE,
                    KEY_SET_VALUE,
                    None,
                    &mut hkey,
                    None,
                );
                if open_err != ERROR_SUCCESS {
                    return Err(format!("RegCreateKeyExW failed: {:?}", open_err));
                }
                let data_bytes = encode_reg_sz_bytes(&format!("\"{exe_path}\""));
                let set_err = RegSetValueExW(
                    hkey,
                    PCWSTR(value_name.as_ptr()),
                    Some(0),
                    REG_SZ,
                    Some(&data_bytes),
                );
                let _ = RegCloseKey(hkey);
                if set_err != ERROR_SUCCESS {
                    return Err(format!("RegSetValueExW failed: {:?}", set_err));
                }
            } else {
                let mut hkey = HKEY::default();
                let open_err = RegOpenKeyExW(
                    HKEY_CURRENT_USER,
                    PCWSTR(subkey.as_ptr()),
                    Some(0),
                    KEY_SET_VALUE,
                    &mut hkey,
                );
                if open_err == ERROR_SUCCESS {
                    let del_err = RegDeleteValueW(hkey, PCWSTR(value_name.as_ptr()));
                    let _ = RegCloseKey(hkey);
                    if del_err != ERROR_SUCCESS && del_err != ERROR_FILE_NOT_FOUND {
                        return Err(format!("RegDeleteValueW failed: {:?}", del_err));
                    }
                } else if open_err != ERROR_FILE_NOT_FOUND {
                    return Err(format!("RegOpenKeyExW failed: {:?}", open_err));
                }
            }
        }
        Ok(())
    }

    pub fn list_wasapi_output_sources() -> Vec<AudioSourceInfo> {
        vec![AudioSourceInfo {
            id: "default-render-loopback".to_string(),
            name: "Default Windows Output (WASAPI Loopback)".to_string(),
            is_default: true,
        }]
    }

    pub(super) struct ThreeBandCrossover {
        alpha_low: f32,
        alpha_mid: f32,
        lp_low: f32,
        lp_mid: f32,
    }

    impl ThreeBandCrossover {
        pub(super) fn new(sample_rate_hz: f32) -> Self {
            let sr = sample_rate_hz.max(8000.0);
            let dt = 1.0 / sr;
            let rc_low = 1.0 / (2.0 * std::f32::consts::PI * 240.0);
            let rc_mid = 1.0 / (2.0 * std::f32::consts::PI * 2800.0);
            Self {
                alpha_low: (dt / (rc_low + dt)).clamp(0.001, 0.999),
                alpha_mid: (dt / (rc_mid + dt)).clamp(0.001, 0.999),
                lp_low: 0.0,
                lp_mid: 0.0,
            }
        }

        #[inline]
        pub(super) fn process_mono(&mut self, mono: f32) -> (f32, f32, f32) {
            self.lp_low += self.alpha_low * (mono - self.lp_low);
            self.lp_mid += self.alpha_mid * (mono - self.lp_mid);
            let low = self.lp_low;
            let mid = self.lp_mid - self.lp_low;
            let high = mono - self.lp_mid;
            (low, mid, high)
        }
    }

    pub fn run_wasapi_loopback_loop<F>(
        stop_flag: Arc<AtomicBool>,
        mut on_features: F,
    ) -> Result<(), String>
    where
        F: FnMut(AudioFeatures),
    {
        unsafe {
            let com_ok = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
            let res = (|| -> Result<(), String> {
                let enumerator: IMMDeviceEnumerator =
                    windows::Win32::System::Com::CoCreateInstance(
                        &MMDeviceEnumerator,
                        None,
                        CLSCTX_ALL,
                    )
                    .map_err(|e| format!("CoCreateInstance MMDeviceEnumerator: {e}"))?;

                let device = enumerator
                    .GetDefaultAudioEndpoint(eRender, eConsole)
                    .map_err(|e| format!("GetDefaultAudioEndpoint: {e}"))?;

                let mut audio_client: IAudioClient = device
                    .Activate(CLSCTX_ALL, None)
                    .map_err(|e| format!("Activate IAudioClient: {e}"))?;

                let mix_format_ptr = audio_client
                    .GetMixFormat()
                    .map_err(|e| format!("GetMixFormat: {e}"))?;
                let channels = (*mix_format_ptr).nChannels.max(1) as usize;
                let bits_per_sample = (*mix_format_ptr).wBitsPerSample;
                let sample_rate = (*mix_format_ptr).nSamplesPerSec.max(8000) as f32;

                let buffer_duration = 1_000_000i64;
                let mut event_handle = CreateEventW(None, false, false, None).ok();
                let mut event_driven = false;

                if event_handle.is_some() {
                    let ev_init = audio_client.Initialize(
                        AUDCLNT_SHAREMODE_SHARED,
                        AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
                        buffer_duration,
                        0,
                        mix_format_ptr,
                        None,
                    );
                    if ev_init.is_ok() {
                        if let Some(ev) = event_handle {
                            if audio_client.SetEventHandle(ev).is_ok() {
                                event_driven = true;
                            }
                        }
                    } else {
                        if let Some(ev) = event_handle.take() {
                            let _ = CloseHandle(ev);
                        }
                        audio_client = device
                            .Activate(CLSCTX_ALL, None)
                            .map_err(|e| format!("Activate IAudioClient fallback: {e}"))?;
                    }
                }

                if !event_driven {
                    let init_res = audio_client.Initialize(
                        AUDCLNT_SHAREMODE_SHARED,
                        AUDCLNT_STREAMFLAGS_LOOPBACK,
                        buffer_duration,
                        0,
                        mix_format_ptr,
                        None,
                    );
                    CoTaskMemFree(Some(mix_format_ptr as *const _));
                    init_res.map_err(|e| format!("IAudioClient::Initialize: {e}"))?;
                } else {
                    CoTaskMemFree(Some(mix_format_ptr as *const _));
                }

                let capture_client: IAudioCaptureClient = audio_client
                    .GetService()
                    .map_err(|e| format!("GetService IAudioCaptureClient: {e}"))?;

                audio_client
                    .Start()
                    .map_err(|e| format!("IAudioClient::Start: {e}"))?;

                let mut crossover = ThreeBandCrossover::new(sample_rate);
                let mut seq: u64 = 0;
                let _ = INFINITE;
                while !stop_flag.load(Ordering::Relaxed) {
                    if let Some(ev) = event_handle {
                        let _ = WaitForSingleObject(ev, 120);
                    } else {
                        std::thread::sleep(Duration::from_millis(16));
                    }
                    if stop_flag.load(Ordering::Relaxed) {
                        break;
                    }

                    let mut sum_sq = 0.0f64;
                    let mut sum_low = 0.0f64;
                    let mut sum_mid = 0.0f64;
                    let mut sum_high = 0.0f64;
                    let mut peak = 0.0f32;
                    let mut frame_count = 0usize;

                    loop {
                        let packet_len = capture_client.GetNextPacketSize().unwrap_or(0);
                        if packet_len == 0 {
                            break;
                        }
                        let mut data_ptr: *mut u8 = std::ptr::null_mut();
                        let mut num_frames = 0u32;
                        let mut flags = 0u32;
                        if capture_client
                            .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                            .is_err()
                        {
                            break;
                        }
                        let is_silent_buf = (flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0;
                        if !is_silent_buf
                            && !data_ptr.is_null()
                            && num_frames > 0
                            && bits_per_sample == 32
                        {
                            let total_floats = num_frames as usize * channels;
                            let slice =
                                std::slice::from_raw_parts(data_ptr as *const f32, total_floats);
                            let inv_ch = 1.0 / (channels as f32);
                            for frame in slice.chunks_exact(channels) {
                                let mut mono = 0.0f32;
                                for &s in frame {
                                    let clamped = s.clamp(-1.0, 1.0);
                                    let abs = clamped.abs();
                                    if abs > peak {
                                        peak = abs;
                                    }
                                    mono += clamped;
                                }
                                mono *= inv_ch;
                                let (lo, mi, hi) = crossover.process_mono(mono);
                                sum_sq += (mono as f64) * (mono as f64);
                                sum_low += (lo as f64) * (lo as f64);
                                sum_mid += (mi as f64) * (mi as f64);
                                sum_high += (hi as f64) * (hi as f64);
                                frame_count += 1;
                            }
                        }
                        let _ = capture_client.ReleaseBuffer(num_frames);
                    }

                    let (rms, low, mid, high) = if frame_count > 0 {
                        let inv_n = 1.0 / (frame_count as f64);
                        (
                            ((sum_sq * inv_n).sqrt() as f32 * 1.35).clamp(0.0, 1.0),
                            ((sum_low * inv_n).sqrt() as f32 * 1.85).clamp(0.0, 1.0),
                            ((sum_mid * inv_n).sqrt() as f32 * 1.75).clamp(0.0, 1.0),
                            ((sum_high * inv_n).sqrt() as f32 * 2.15).clamp(0.0, 1.0),
                        )
                    } else {
                        (0.0, 0.0, 0.0, 0.0)
                    };
                    seq = seq.saturating_add(16);
                    on_features(AudioFeatures {
                        active: true,
                        source_name: None,
                        rms,
                        peak,
                        low,
                        mid,
                        high,
                        beat_pulse: 0.0,
                        sampled_at_ms: seq,
                    });
                }

                let _ = audio_client.Stop();
                if let Some(ev) = event_handle {
                    let _ = CloseHandle(ev);
                }
                Ok(())
            })();
            if com_ok {
                CoUninitialize();
            }
            res
        }
    }

    pub fn spawn_gsmtc_event_listener<F>(stop_flag: Arc<AtomicBool>, on_change: F)
    where
        F: Fn() + Send + Sync + 'static,
    {
        let cb: Arc<dyn Fn() + Send + Sync> = Arc::new(on_change);
        std::thread::spawn(move || {
            let com_ok = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
            if let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() {
                if let Ok(manager) = op.join() {
                    let attach_session_handlers =
                        |mgr: &GlobalSystemMediaTransportControlsSessionManager,
                         cb_ref: &Arc<dyn Fn() + Send + Sync>| {
                            let mut session_tokens: Vec<(
                                GlobalSystemMediaTransportControlsSession,
                                i64,
                                i64,
                                i64,
                            )> = Vec::new();
                            if let Ok(list) = mgr.GetSessions() {
                                let count = list.Size().unwrap_or(0);
                                for i in 0..count {
                                    if let Ok(sess) = list.GetAt(i) {
                                        let cb1 = cb_ref.clone();
                                        let t1 = sess
                                            .PlaybackInfoChanged(&TypedEventHandler::<
                                                GlobalSystemMediaTransportControlsSession,
                                                PlaybackInfoChangedEventArgs,
                                            >::new(move |_, _| {
                                                cb1();
                                                Ok(())
                                            }))
                                            .unwrap_or(0);
                                        let cb2 = cb_ref.clone();
                                        let t2 = sess
                                            .MediaPropertiesChanged(&TypedEventHandler::<
                                                GlobalSystemMediaTransportControlsSession,
                                                MediaPropertiesChangedEventArgs,
                                            >::new(move |_, _| {
                                                cb2();
                                                Ok(())
                                            }))
                                            .unwrap_or(0);
                                        let cb3 = cb_ref.clone();
                                        let t3 = sess
                                            .TimelinePropertiesChanged(&TypedEventHandler::<
                                                GlobalSystemMediaTransportControlsSession,
                                                TimelinePropertiesChangedEventArgs,
                                            >::new(move |_, _| {
                                                cb3();
                                                Ok(())
                                            }))
                                            .unwrap_or(0);
                                        session_tokens.push((sess, t1, t2, t3));
                                    }
                                }
                            }
                            session_tokens
                        };

                    let tokens_holder = Arc::new(Mutex::new(attach_session_handlers(&manager, &cb)));

                    let cb_sess = cb.clone();
                    let holder_sess = tokens_holder.clone();
                    let mgr_weak = manager.clone();
                    let sessions_token = manager
                        .SessionsChanged(&TypedEventHandler::<
                            GlobalSystemMediaTransportControlsSessionManager,
                            SessionsChangedEventArgs,
                        >::new(move |_, _| {
                            if let Ok(mut guard) = holder_sess.lock() {
                                for (s, t1, t2, t3) in guard.drain(..) {
                                    if t1 != 0 { let _ = s.RemovePlaybackInfoChanged(t1); }
                                    if t2 != 0 { let _ = s.RemoveMediaPropertiesChanged(t2); }
                                    if t3 != 0 { let _ = s.RemoveTimelinePropertiesChanged(t3); }
                                }
                                *guard = attach_session_handlers(&mgr_weak, &cb_sess);
                            }
                            cb_sess();
                            Ok(())
                        }))
                        .unwrap_or(0);

                    let cb_cur = cb.clone();
                    let cur_token = manager
                        .CurrentSessionChanged(&TypedEventHandler::<
                            GlobalSystemMediaTransportControlsSessionManager,
                            CurrentSessionChangedEventArgs,
                        >::new(move |_, _| {
                            cb_cur();
                            Ok(())
                        }))
                        .unwrap_or(0);

                    while !stop_flag.load(Ordering::Relaxed) {
                        std::thread::sleep(Duration::from_millis(250));
                    }

                    if sessions_token != 0 {
                        let _ = manager.RemoveSessionsChanged(sessions_token);
                    }
                    if cur_token != 0 {
                        let _ = manager.RemoveCurrentSessionChanged(cur_token);
                    }
                    if let Ok(mut guard) = tokens_holder.lock() {
                        for (s, t1, t2, t3) in guard.drain(..) {
                            if t1 != 0 { let _ = s.RemovePlaybackInfoChanged(t1); }
                            if t2 != 0 { let _ = s.RemoveMediaPropertiesChanged(t2); }
                            if t3 != 0 { let _ = s.RemoveTimelinePropertiesChanged(t3); }
                        }
                    }
                }
            }
            if com_ok {
                unsafe { CoUninitialize(); }
            }
        });
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;
    use std::sync::{Arc, atomic::AtomicBool};

    pub struct WindowsGsmtcProvider;

    impl MediaSessionProvider for WindowsGsmtcProvider {
        fn list_sessions(
            &self,
            _now_monotonic_ms: u64,
        ) -> Result<Vec<MediaSessionSnapshot>, CoreError> {
            Err(CoreError::BackendUnavailable(
                "Windows GSMTC is only available on Windows".to_string(),
            ))
        }
    }

    pub fn send_transport_action(_session_id: &str, _action: &str) -> Result<(), String> {
        Err("Windows GSMTC transport is only available on Windows".to_string())
    }

    pub fn seek_media_session(_session_id: &str, _position_ms: u64) -> Result<(), String> {
        Err("Windows GSMTC seek is only available on Windows".to_string())
    }

    pub fn is_escape_key_down() -> bool {
        false
    }

    pub fn set_keep_screen_awake(_active: bool) {}

    pub fn is_foreground_fullscreen() -> bool {
        false
    }

    pub fn get_cursor_screen_pos() -> Option<(i32, i32)> {
        None
    }

    pub fn is_window_above_peer(_above_raw: isize, _below_raw: isize) -> bool {
        true
    }

    pub fn ensure_window_above_peer(_above_raw: isize, _below_raw: isize) {}

    pub fn set_start_at_login(_enabled: bool, _exe_path: &str) -> Result<(), String> {
        Ok(())
    }

    pub fn list_wasapi_output_sources() -> Vec<AudioSourceInfo> {
        Vec::new()
    }

    pub fn run_wasapi_loopback_loop<F>(
        _stop_flag: Arc<AtomicBool>,
        _on_features: F,
    ) -> Result<(), String>
    where
        F: FnMut(AudioFeatures),
    {
        Err("WASAPI loopback is only available on Windows".to_string())
    }

    pub fn spawn_gsmtc_event_listener<F>(_stop_flag: Arc<AtomicBool>, _on_change: F)
    where
        F: Fn() + Send + Sync + 'static,
    {
    }
}

pub use imp::{
    WindowsGsmtcProvider, ensure_window_above_peer, get_cursor_screen_pos,
    is_escape_key_down, is_foreground_fullscreen, is_window_above_peer,
    list_wasapi_output_sources, run_wasapi_loopback_loop, seek_media_session,
    send_transport_action, set_keep_screen_awake, set_start_at_login,
    spawn_gsmtc_event_listener,
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_at_least_default_source_on_windows() {
        let sources = list_wasapi_output_sources();
        if cfg!(target_os = "windows") {
            assert!(!sources.is_empty());
        } else {
            assert!(sources.is_empty());
        }
    }

    #[test]
    fn gsmtc_provider_queries_without_panic() {
        let provider = WindowsGsmtcProvider;
        let res = provider.list_sessions(0);
        if cfg!(target_os = "windows") {
            assert!(res.is_ok(), "GSMTC query failed: {:?}", res.err());
        }
    }

    #[test]
    fn shell_and_taskbar_never_trigger_fullscreen_pause() {
        #[cfg(target_os = "windows")]
        {
            assert!(imp::is_excluded_shell_or_popup_class("Progman"));
            assert!(imp::is_excluded_shell_or_popup_class("WorkerW"));
            assert!(imp::is_excluded_shell_or_popup_class("Shell_TrayWnd"));
            assert!(imp::is_excluded_shell_or_popup_class("Shell_SecondaryTrayWnd"));
            assert!(imp::is_excluded_shell_or_popup_class("TopLevelWindowForOverflowXamlIsland"));
            assert!(imp::is_excluded_shell_or_popup_class("Xaml_WindowedPopupClass"));
            assert!(imp::is_excluded_shell_or_popup_class("Windows.UI.Core.CoreWindow"));
            assert!(imp::is_excluded_shell_or_popup_class("ControlCenterWindow"));
            assert!(imp::is_excluded_shell_or_popup_class("#32768"));
            assert!(!imp::is_excluded_shell_or_popup_class("Chrome_WidgetWin_1"));

            assert!(imp::is_excluded_shell_process_name("explorer.exe"));
            assert!(imp::is_excluded_shell_process_name("ShellHost.exe"));
            assert!(imp::is_excluded_shell_process_name("ShellExperienceHost.exe"));
            assert!(imp::is_excluded_shell_process_name("SearchHost.exe"));
            assert!(!imp::is_excluded_shell_process_name("chrome.exe"));

            let encoded = imp::encode_reg_sz_bytes("Aurora");
            assert_eq!(encoded.len(), 14);
            assert_eq!(&encoded[encoded.len() - 2..], &[0, 0]);
        }
        let _ = is_foreground_fullscreen();
    }

    #[test]
    fn cursor_pos_query_does_not_panic() {
        let _ = get_cursor_screen_pos();
        assert!(is_window_above_peer(0, 0));
        assert!(is_window_above_peer(42, 42));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn thumbnail_cache_reuses_unchanged_track_and_invalidates_on_change() {
        let mut fetches = 0usize;
        let first = imp::resolve_cached_thumbnail("test-session-1", "Song A", "Artist A", None, || {
            fetches += 1;
            Some("data:image/png;base64,AAA".to_string())
        });
        let second = imp::resolve_cached_thumbnail("test-session-1", "Song A", "Artist A", None, || {
            fetches += 1;
            Some("data:image/png;base64,BBB".to_string())
        });
        let third = imp::resolve_cached_thumbnail("test-session-1", "Song B", "Artist A", None, || {
            fetches += 1;
            Some("data:image/png;base64,CCC".to_string())
        });
        assert_eq!(fetches, 2);
        assert_eq!(first.as_deref(), Some("data:image/png;base64,AAA"));
        assert_eq!(second.as_deref(), Some("data:image/png;base64,AAA"));
        assert_eq!(third.as_deref(), Some("data:image/png;base64,CCC"));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn three_band_crossover_separates_low_and_high_frequencies() {
        let sr = 48_000.0f32;
        let mut bass_filter = imp::ThreeBandCrossover::new(sr);
        let (mut bass_lo, mut bass_hi) = (0.0f64, 0.0f64);
        for i in 0..4800 {
            let s = (2.0 * std::f32::consts::PI * 80.0 * (i as f32) / sr).sin();
            let (lo, _, hi) = bass_filter.process_mono(s);
            bass_lo += (lo as f64) * (lo as f64);
            bass_hi += (hi as f64) * (hi as f64);
        }
        assert!(bass_lo > bass_hi * 4.0, "Expected 80Hz energy in low band");

        let mut treble_filter = imp::ThreeBandCrossover::new(sr);
        let (mut treb_lo, mut treb_hi) = (0.0f64, 0.0f64);
        for i in 0..4800 {
            let s = (2.0 * std::f32::consts::PI * 6000.0 * (i as f32) / sr).sin();
            let (lo, _, hi) = treble_filter.process_mono(s);
            treb_lo += (lo as f64) * (lo as f64);
            treb_hi += (hi as f64) * (hi as f64);
        }
        assert!(treb_hi > treb_lo * 4.0, "Expected 6kHz energy in high band");
    }
}
