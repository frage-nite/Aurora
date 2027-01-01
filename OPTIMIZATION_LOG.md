# Aurora — Optimization Log

## Baseline Measurements (Phase 1 — Pre-Optimization)

| Metric | Baseline Value | Verification Command |
| :--- | :--- | :--- |
| Rust workspace tests | **20 / 20 passed** (`aurora-core`: 3, `aurora-desktop`: 3, `aurora-lyrics`: 6, `aurora-platform-windows`: 4, `aurora-visuals`: 4) | `cargo test --workspace` (`stable-x86_64-pc-windows-gnu`) |
| Frontend unit tests | **12 files, 56 / 56 passed** (1.62 s) | `npm test` (`vitest run`) |
| Installed binary size (`Aurora.exe`) | **11,831,808 bytes** (11.28 MB) | `Get-Item Aurora.exe` |
| Frontend JS bundle (`dist/assets/index-*.js`) | **468,929 bytes** (145.88 kB gzip) | `npm run build` |
| Frontend CSS bundle (`dist/assets/index-*.css`) | **63,351 bytes** (12.11 kB gzip) | `npm run build` |
| Bundled PNG assets (`dist/assets/*.png`) | **2,004,132 bytes** (~1.91 MB across 11 PNGs) | `Get-ChildItem dist/assets` |
| Live process RAM / CPU | *Not running during Phase 1 static audit — to be profiled live before/after Phase 2* | `Get-Process Aurora` + WebView2 process tree |

---

## Phase 1 — Complete Architecture Audit

### 1. Current Architecture Diagram

```mermaid
flowchart TB
  subgraph OS["Windows 10 / 11 OS"]
    GSMTC["Windows GSMTC\n(GlobalSystemMediaTransportControls)"]
    WASAPI["WASAPI Loopback\n(Default Render Endpoint)"]
    DWM["Win32 / DWM\n(GetCursorPos, Foreground Fullscreen, Z-order)"]
  end

  subgraph Rust["Rust / Tauri 2 Backend (apps/desktop/src-tauri)"]
    Core["aurora-core\n(SessionArbiter, models, timeline)"]
    Win["aurora-platform-windows\n(GSMTC + Thumbnail, WASAPI, Win32)"]
    Lyrics["aurora-lyrics\n(LRCLIB / Kugou / NetEase / LRC parser)"]
    Vis["aurora-visuals\n(Palette extractor, ArtworkCache, AudioSmoother)"]
    RT["BackendRuntime (Arc<Mutex<>>)\n250ms refresh_cycle + 16ms cursor tracker + 16ms WASAPI"]
  end

  subgraph WebViews["Tauri Multi-WebView2 Windows (React 19 + TypeScript + WebGL)"]
    Main["main (Studio UI)\nHeroLiveStage + StyleCardGrid (10 cards)"]
    LyricsWin["lyrics-<mon> (Transparent Overlay)\nDesktopLyricsWindow + LyricStyleRenderer"]
    BorderWin["border-<mon> (Transparent Overlay)\nBorderGlowWindow + CornerBloom + Particle Canvas"]
    NowWin["now-playing (Floating Card)\nNowPlayingWindow + 180ms RAF clock"]
  end

  GSMTC -->|"250ms poll_platform_sessions"| Win
  WASAPI -->|"16ms loopback packets"| Win
  DWM -->|"16ms GetCursorPos / 250ms fullscreen"| Win
  Win --> RT
  Core --> RT
  Lyrics -->|"async HTTP lookup"| RT
  Vis -->|"async palette + disk cache"| RT

  RT -->|"aurora://state (full AuroraAppState JSON @ 4Hz)"| Main
  RT -->|"aurora://state @ 4Hz"| LyricsWin
  RT -->|"aurora://state @ 4Hz"| BorderWin
  RT -->|"aurora://state @ 4Hz"| NowWin
  RT -->|"aurora://audio @ 60Hz (global emit)"| WebViews
  RT -->|"aurora://border-cursor @ up to 60Hz (targeted)"| BorderWin
```

### 2. Crate & Module Responsibilities

- **`crates/aurora-core`**: Domain models (`AuroraAppState`, `MediaSessionSnapshot`, `UserPreferences`, `LyricsDocument`, `PaletteTokens`, `AudioFeatures`), `SessionArbiter`, text normalization.
- **`crates/aurora-platform-windows`**: WinRT GSMTC session enumeration & thumbnail extraction, Win32 transport/seek, WASAPI loopback capture (`run_wasapi_loopback_loop`), Win32 cursor/fullscreen/Z-order/registry helpers.
- **`crates/aurora-lyrics`**: Async `reqwest` client for LRCLIB/fallback lyrics retrieval, LRC/enhanced-LRC parser, browser title cleanup, instrumental gap capping.
- **`crates/aurora-visuals`**: `image` decoding + 32×32 palette extraction (`extract_palette_from_bytes`), `ArtworkCache` (disk cache with byte limit), `AudioFeatureSmoother`.
- **`apps/desktop/src-tauri`**: `BackendRuntime`, 250ms `refresh_cycle`, 16ms `spawn_border_cursor_tracker`, `ensure_audio_loop_state` (16ms WASAPI thread), `sync_windows_for_state` (creates/shows/hides `border-*`, `lyrics-*`, `now-playing` WebViews), Tauri commands.
- **`apps/desktop/src`**: Single React 19 SPA entry (`App.tsx`) routed by `?view=main|lyrics|border|now-playing`, rendering 10 lyric styles (WebGL `GlyphDrumStage`, Canvas2D `FisheyeLyricsCanvas` / `WhoopyCanvasStage` / `FloralWordCanvas`, DOM/CSS kinetic stages), `StyleCardGrid`, `TopBarPopovers`, `BorderGlowWindow`, `DesktopLyricsWindow`, and `NowPlayingWindow`.

---

### 3. Ranked Performance Bottlenecks

> **Note:** Findings below distinguish **Confirmed** inefficiencies (directly observed in code) from **Potential** bottlenecks (requiring runtime CPU/RAM/GPU profiling).

#### [CRITICAL — Confirmed] #1: GSMTC Reads, Decodes & Base64-Encodes Album Thumbnails Every 250ms
- **File**: `crates/aurora-platform-windows/src/lib.rs`
- **Function**: `imp::snapshot_session` (lines 259–263) & `read_thumbnail_data_uri` (lines 77–106)
- **Current implementation**: Every 250ms inside `refresh_cycle` → `poll_platform_sessions`, `snapshot_session` calls `mp.Thumbnail().ok().and_then(|t| read_thumbnail_data_uri(&t))` for every active Windows media session, opening the WinRT `IRandomAccessStreamReference`, allocating up to 2 MB `Vec<u8>`, Base64-encoding it into a `String`, and embedding it in `MediaSessionSnapshot.artwork_uri`.
- **Why it wastes resources**: Even when the same track has been playing or paused for minutes, Aurora performs WinRT async stream I/O + up to ~2.7 MB String allocation 4 times per second, then clones and serializes that Base64 string into `AuroraAppState` IPC payloads.
- **Proposed optimization**: Cache the last `(session_id, title, artist, album)` → `artwork_uri` (or thumbnail hash) in `WindowsGsmtcProvider` / `BackendRuntime`, or only read `mp.Thumbnail()` when track identity (`title`, `artist`, `album`) changes or `artwork_uri` is missing.
- **Potential side effects**: If a player updates cover art mid-track without changing title/artist/album (rare, e.g., radio stream), it wouldn't refresh until metadata changes unless a slow periodic check (e.g. every 10–15s) or explicit refresh is kept.
- **Expected measurable benefit**: Eliminates 4Hz WinRT stream I/O, ~0.4–5 MB/s Base64 heap churn, and shrinks steady-state `aurora://state` IPC JSON payloads by >80–95% when artwork is present.

#### [HIGH — Confirmed] #2: Unconditional 4Hz Full-State `AuroraAppState` Cloning & Multi-WebView Broadcast
- **File**: `apps/desktop/src-tauri/src/lib.rs` (`refresh_cycle` lines 1277–1333, `BackendRuntime::snapshot` lines 121–136) and `apps/desktop/src/App.tsx` (lines 310–355)
- **Current implementation**:
  1. `refresh_cycle` clones `guard.lyrics_cache.get(&key).cloned()` into `guard.lyrics` every 250ms even when `guard.lyrics` already holds that `track_key`.
  2. `guard.snapshot()` clones the entire `AuroraAppState` (`LyricsDocument`, `all_sessions`, `monitors`, `audio_sources`, `preferences`) and `emit_state` broadcasts `aurora://state` to **all** WebViews every 250ms—even when playback is paused/stopped/idle and nothing changed.
  3. In `App.tsx`, only `view === "lyrics"` uses `computeOverlaySemanticKey` to skip redundant `setAppState` calls; `main`, `border`, and `now-playing` call `setAppState(effectiveSnap)` 4 times/sec regardless of whether anything relevant changed.
- **Why it wastes resources**: Wastes Rust heap allocations, `serde_json` serialization across 2–4 WebView2 processes 4×/sec, and triggers React reconciliation in `main` (including `TopBarPopovers`, `StyleCardGridLive`), `border`, and `now-playing` even when paused or hidden.
- **Proposed optimization**:
  1. Skip `lyrics_cache.get(&key).cloned()` when `guard.lyrics.as_ref().map(|d| d.track_key.as_str()) == Some(&key)`.
  2. Track a semantic/state fingerprint in `refresh_cycle` and skip `emit_state` when paused/idle and state is unchanged (or emit lightweight clock-sync ticks instead of full `LyricsDocument` + `all_sessions` when only `position_ms` advanced).
  3. Apply view-specific semantic change guards in `App.tsx` for `main` and `border` (e.g., `border` only needs `preferences`, `palette`, `fullscreenPaused`, `selected?.timeline.status`, `selected?.identity`).
- **Potential side effects**: Any UI component relying on `aurora://state` arriving every 250ms while paused would stop receiving redundant ticks (which it shouldn't need); `syncClockAnchorFromSnap` must still receive real seeks/status changes immediately.
- **Expected measurable benefit**: Near-zero idle/paused CPU & IPC traffic; significantly lower main-thread JS GC and React commit frequency during playback.

#### [HIGH — Confirmed] #3: 60Hz Border Cursor Tracker Thread Running Unconditionally When Border Is Enabled
- **File**: `apps/desktop/src-tauri/src/lib.rs` (`spawn_border_cursor_tracker`, lines 524–662)
- **Current implementation**: Whenever any border/bloom/black-backdrop window is active (border glow is ON by default), a dedicated OS thread wakes up every **16ms (60Hz)**, acquires `ActiveBorderTargets` `RwLock` and clones `Vec<BorderTargetState>`, calls `GetCursorPos`, and emits `aurora://border-cursor` on every 1px cursor movement anywhere on screen.
- **Why it wastes resources**: Even when `black_background` is `false` and the cursor is in the middle of the screen far from the border/corner bloom, the thread still wakes 60 times/sec and emits IPC events on every mouse move.
- **Proposed optimization**:
  1. Avoid cloning `Vec<BorderTargetState>` on every 16ms iteration when targets haven't changed (or reuse a scratch buffer).
  2. Only emit `aurora://border-cursor` when `target.black_background` is true OR the cursor is within the active border/bloom proximity zone (plus one transition event when leaving), and back off polling from 16ms to ~50–80ms when cursor is stationary or far from active zones.
- **Potential side effects**: Slight (≤50ms) wakeup latency on the very first frame the cursor enters a border edge from the screen center if adaptive polling is used; no impact once active.
- **Expected measurable benefit**: Cuts background cursor-tracker CPU wakeups and IPC mouse-move events by ~70–90% during normal desktop use.

#### [MEDIUM — Confirmed] #4: Global 60Hz `aurora://audio` Broadcast & Unnecessary `AudioFeatures` String Allocation
- **File**: `apps/desktop/src-tauri/src/lib.rs` (`ensure_audio_loop_state_inner`, lines 967–980) and `crates/aurora-platform-windows/src/lib.rs` (`run_wasapi_loopback_loop`, lines 803–815)
- **Current implementation**:
  1. `run_wasapi_loopback_loop` allocates `Some("WASAPI Loopback".to_string())` on every 16ms packet batch.
  2. `app_bg.emit("aurora://audio", smoothed)` broadcasts to **every** WebView window at 60Hz, even windows that don't react to audio (`now-playing`, or `main` when minimized/hidden, or `lyrics` when current style isn't audio-reactive).
- **Why it wastes resources**: 60Hz heap string allocation + multi-WebView JSON serialization/deserialization across windows that ignore `targetAudioRef`.
- **Proposed optimization**: Use `Cow<'static, str>` or `Option<&'static str>` / omit static `source_name` inside the hot loop, and target `aurora://audio` emissions only to active visible windows that need audio features (or throttle when silent/`rms < 1e-4`).
- **Potential side effects**: `now-playing` or hidden `main` won't receive audio ticks when not needed.
- **Expected measurable benefit**: Eliminates 60 allocations/sec in Rust and cuts 60Hz WebView2 IPC deserialization overhead by 50–75%.

#### [MEDIUM — Confirmed] #5: Unbounded In-Memory `lyrics_cache` and `palette_cache` + Redundant 250ms `detect_monitors`
- **File**: `apps/desktop/src-tauri/src/lib.rs` (`BackendRuntime` lines 96–100, `refresh_cycle` lines 1164 & 1277–1310)
- **Current implementation**: `lyrics_cache` and `palette_cache` are plain `HashMap`s with no size cap or eviction, growing unboundedly over long sessions. `detect_monitors(app)` also runs every 250ms inside `refresh_cycle`.
- **Why it wastes resources**: Gradual memory growth over multi-hour listening sessions; unnecessary monitor enumeration 4×/sec.
- **Proposed optimization**: Bound `lyrics_cache` and `palette_cache` with simple LRU/capacity eviction (e.g., 64–128 entries) and throttle `detect_monitors` to ~2–5s (or refresh on window/display events and preference changes).
- **Potential side effects**: Tracks played >128 songs ago re-fetch/re-parse if revisited.
- **Expected measurable benefit**: Bounded backend memory footprint and fewer Win32/Tauri monitor queries.

#### [MEDIUM — Potential (Requires Profiling)] #6: Multiple WebView2 Processes & WebGL Context Overhead
- **File**: `apps/desktop/src-tauri/src/lib.rs` (`sync_windows_for_state` lines 714–815) and `apps/desktop/src/components/GlyphDrumStage.tsx` (lines 255, 695–755)
- **Current implementation**: Aurora runs up to 4+ separate WebView2 windows (`main`, `lyrics-mon-*`, `border-mon-*`, `now-playing`), each loading the full 468.93 kB JS bundle. Additionally, `GlyphDrumStage` initializes a WebGL context + FBO + 3 textures (`atlasTex`, `prevAtlasTex`, `drumTex`) wherever mounted (Hero, Card, Overlay).
- **Why it may waste resources**: Each WebView2 instance spawns renderer/GPU/utility overhead (~40–100+ MB RAM per WebView2), and keeping hidden windows alive or creating WebGL FBOs for frozen cards consumes GPU memory.
- **Proposed optimization**: Profile live RAM per WebView2 process first; evaluate code-splitting/lazy-loading (`React.lazy`) by `?view=` so `border` and `now-playing` don't parse/bundle all 10 lyric engines (`experimentalKinetic.ts`, `typeGardenEngine.ts`, `asciiFlowerEngine.ts`), and skip WebGL context creation on frozen `mode="card"` until hovered/selected.
- **Potential side effects**: Lazy-loading chunks adds a tiny one-time async import on first view mount.
- **Expected measurable benefit**: Measurable reduction in per-WebView2 JS heap, parse time, and GPU texture memory.

#### [LOW — Potential (Requires Profiling)] #7: Bundled PNG Asset Sizes (~1.91 MB)
- **File**: `apps/desktop/src/assets/` (`bloom_corner_bl.png` 791 KB, cassette PNGs ~1.2 MB)
- **Current implementation**: High-res uncompressed/lossless PNGs bundled into `dist/assets/`.
- **Proposed optimization**: Losslessly recompress or convert to WebP where appropriate after verifying visual parity.
- **Expected measurable benefit**: Smaller installer/binary size (~0.8–1.2 MB reduction) and faster asset decode.

---

### 4. Prioritized Optimization Roadmap

| Phase | Focus | Primary Targets | Verification |
| :--- | :--- | :--- | :--- |
| **Phase 2** | **GSMTC Thumbnail Caching & 4Hz IPC / State-Clone Elimination** | `aurora-platform-windows/src/lib.rs`, `src-tauri/src/lib.rs`, `App.tsx` | `cargo test --workspace`, `npm test`, IPC payload & CPU/RAM before/after measurement |
| **Phase 3** | **Border Cursor Tracker & WASAPI Audio Broadcast Optimization** | `src-tauri/src/lib.rs`, `aurora-platform-windows/src/lib.rs` | `cargo test --workspace`, live idle/active CPU & wakeup measurement |
| **Phase 4** | **Bounded Caches, Throttled Monitor/Fullscreen Polling & View Code-Splitting** | `src-tauri/src/lib.rs`, `App.tsx`, `StyleCardGrid.tsx`, `GlyphDrumStage.tsx` | `npm run build` chunk sizes, WebView2 RAM measurement, `cargo test` & `vitest` |
| **Phase 5** | **Asset Optimization & Final End-to-End Release Verification** | `apps/desktop/src/assets/`, full `tauri build` | Full test suite, binary size, live RAM/CPU comparison, `Aurora.exe` install |

### 5. Remaining Issues / Next Action
- **Phase 1 complete** — no application code modified.
- Live runtime profiling (`Aurora.exe` + WebView2 RAM/CPU) will be captured at the start of Phase 2 before applying Phase 2 changes.
- **Awaiting user authorization to begin Phase 2.**

---

## Phase 2 — Rust Backend Optimization

### Problems Identified
1. **4Hz GSMTC Thumbnail Re-Read & Base64 Allocation**: `snapshot_session` read WinRT `IRandomAccessStreamReference` and Base64-encoded album artwork up to 2 MB every 250ms even when track metadata had not changed.
2. **Unconditional 4Hz State Cloning & IPC Broadcast**: `refresh_cycle` re-cloned `lyrics_cache` and `palette_cache` every 250ms, serialized full `AuroraAppState` even when paused/idle, and called `detect_monitors` 4×/sec.
3. **60Hz Cursor Tracker `Vec` Cloning & Unnecessary IPC**: `spawn_border_cursor_tracker` cloned `Vec<BorderTargetState>` and emitted `aurora://border-cursor` at 60Hz even when `black_background` was false and the cursor was far from monitor edges.
4. **WASAPI 60Hz String Allocation & Silent-Idle Broadcasts**: `run_wasapi_loopback_loop` allocated `"WASAPI Loopback".to_string()` at 60Hz and emitted redundant all-zero audio frames during silence.
5. **Unbounded Caches, Per-Fetch `reqwest::Client` & Shutdown Loop**: `lyrics_cache` and `palette_cache` had no eviction cap; `reqwest_fetch_bytes` built a new HTTP client per request; `refresh_cycle` loop did not check `exiting`.

### Files Modified
- `crates/aurora-platform-windows/src/lib.rs`
- `crates/aurora-visuals/src/lib.rs`
- `apps/desktop/src-tauri/src/lib.rs`

### Changes Implemented
1. **GSMTC Thumbnail Cache** (`crates/aurora-platform-windows/src/lib.rs`): Added `resolve_cached_thumbnail` (bounded to 16 sessions) keyed by `(app_id, title, artist, album)` so WinRT thumbnail stream reads and Base64 encoding only run when track metadata changes (or every 20 polls when metadata is empty).
2. **Zero-Alloc WASAPI Hot Loop** (`crates/aurora-platform-windows/src/lib.rs`, `crates/aurora-visuals/src/lib.rs`): Removed per-frame `"WASAPI Loopback".to_string()` allocation in `run_wasapi_loopback_loop`, avoided redundant `source_name` cloning in `AudioFeatureSmoother::smooth`, and suppressed duplicate all-zero `aurora://audio` IPC emits during silence (`ensure_audio_loop_state_inner`).
3. **Arc-Shared Cursor Targets & Adaptive Polling** (`apps/desktop/src-tauri/src/lib.rs`): Changed `ActiveBorderTargets` to `Arc<RwLock<Arc<Vec<BorderTargetState>>>>` (`Arc::clone` instead of `Vec` clone in 60Hz loop), gated `aurora://border-cursor` emits to `black_background` or edge proximity (≤240 px), and backed off sleep to 48ms when idle away from edges.
4. **State-Hash Deduplication, Bounded Caches & Throttled Monitors** (`apps/desktop/src-tauri/src/lib.rs`):
   - Added `insert_bounded_cache` (`MAX_MEMORY_CACHE_ENTRIES = 96`) for `lyrics_cache` and `palette_cache`.
   - Added `active_art_key` & `already_loaded` guards in `refresh_cycle` to avoid 4Hz `LyricsDocument` / `PaletteTokens` clones.
   - Added `compute_runtime_state_hash` to skip `guard.snapshot()` and `emit_state` when paused/idle and unchanged.
   - Throttled `detect_monitors` in `refresh_cycle` to every 8th tick (~2s), added `shared_http_client()` (`OnceLock<reqwest::Client>`), and checked `exiting` in the `refresh_cycle` loop.

### Before-and-After Measurements
| Metric | Phase 1 Baseline | Phase 2 Result |
| :--- | :--- | :--- |
| Rust workspace tests (`cargo test --workspace`) | 20 / 20 passed | **22 / 22 passed** (+2 new unit tests) |
| Frontend tests (`vitest run`) | 56 / 56 passed | **56 / 56 passed** |
| Installed binary (`Aurora.exe`) | 11,831,808 bytes | **11,843,584 bytes** (+11.5 KB for cache/hash logic; SHA-256 `7549B80E1445B3D3547E036554AAE4FAA1D46AEBE0E0DD6A7D1A36F348B33470`) |
| Steady-state GSMTC thumbnail reads (same track) | 4 WinRT stream reads/sec + Base64 allocs | **0 reads/sec** (verified by `thumbnail_cache_reuses_unchanged_track_and_invalidates_on_change`) |
| Idle / paused `aurora://state` broadcasts | 4 full `AuroraAppState` clones & IPC emits/sec | **0 emits/sec** when state hash unchanged |

### Tests Performed
- `cargo test --workspace` (`stable-x86_64-pc-windows-gnu`): **22/22 passed** (`aurora-core` 3, `aurora-desktop` 4, `aurora-lyrics` 6, `aurora-platform-windows` 5, `aurora-visuals` 4).
- `npm test` (`vitest run`): **12 files, 56/56 passed**.
- `npm run tauri build -- --target x86_64-pc-windows-gnu`: Release build succeeded and installed to `Aurora.exe`.

### Remaining Issues (for Phase 3+)
- Live runtime CPU/RAM profiling of `Aurora.exe` + WebView2 processes during active playback.
- Frontend multi-window `App.tsx` semantic state filtering for `main`, `border`, and `now-playing` views, plus view-level code-splitting and WebGL card context optimization.

---

## Phase 3 — Event-Driven Communication Optimization

### Problems Identified
1. **Monolithic `aurora://state` Event Broadcasts**: Every state change or playback tick serialized and emitted the entire `AuroraAppState` (including `LyricsDocument`, `allSessions`, `monitors`, and `preferences`) to all open WebViews (`main`, `lyrics-*`, `border-*`, `now-playing`).
2. **Untargeted 60Hz Audio Emissions**: `aurora://audio` was emitted globally at 60Hz to all WebViews, including `now-playing` and hidden/minimized `main` windows.
3. **Fixed 250ms GSMTC Polling**: `refresh_cycle` polled Windows GSMTC every 250ms even when no media session events occurred.

### Files Modified
- `crates/aurora-platform-windows/src/lib.rs`
- `apps/desktop/src-tauri/src/lib.rs`
- `apps/desktop/src/App.tsx`

### Changes Implemented
1. **Incremental Sequence-Ordered Event Channels** (`apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src/App.tsx`):
   - Split monolithic `aurora://state` into 6 independent, hash-gated channels with monotonic `seq: u64` ordering:
     - `aurora://session` (`SessionEventPayload`)
     - `aurora://timeline` (`TimelineEventPayload` — compact ~160-byte payload)
     - `aurora://lyrics` (`LyricsEventPayload`)
     - `aurora://palette` (`PaletteEventPayload`)
     - `aurora://preferences` (`PreferencesEventPayload`)
     - `aurora://monitors` (`MonitorsEventPayload`)
   - Preserved `get_app_state` full-snapshot recovery on initial window mount and added `channelSeqRef` out-of-order rejection + clean `unlisteners` teardown in `App.tsx`.
2. **Targeted Per-Window Dispatch & Decoupled 30Hz Audio** (`apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src/App.tsx`):
   - `dispatch_incremental_batch` skips `aurora://timeline` and `aurora://lyrics` for `border-*` windows, and skips `aurora://timeline` for hidden/minimized `main`.
   - `ActiveAudioTargets` routes `aurora://audio` at 30Hz presentation cadence (decoupled from 16ms WASAPI capture/smoothing) strictly to visible windows that consume audio (`border-*` during `music_sync`, `lyrics-*` when `audio_analysis_enabled`, and visible `main` when needed; never `now-playing`).
3. **WinRT GSMTC Event-Driven Wakeups** (`crates/aurora-platform-windows/src/lib.rs`, `apps/desktop/src-tauri/src/lib.rs`):
   - Added `spawn_gsmtc_event_listener` registering `SessionsChanged`, `CurrentSessionChanged`, `PlaybackInfoChanged`, `MediaPropertiesChanged`, and `TimelinePropertiesChanged` handlers to wake `refresh_cycle` immediately via `tokio::sync::Notify`, extending the fallback poll to `750ms` (playing) / `2000ms` (paused/idle).

### Before-and-After Measurements
| Metric | Phase 2 Baseline | Phase 3 Result |
| :--- | :--- | :--- |
| Rust workspace tests (`cargo test --workspace`) | 22 / 22 passed | **23 / 23 passed** (+`incremental_events_emit_only_changed_channels_with_monotonic_seq`) |
| Frontend tests (`vitest run`) | 56 / 56 passed | **56 / 56 passed** |
| Installed binary (`Aurora.exe`) | 11,843,584 bytes | **11,899,392 bytes** (SHA-256 `F4625D8A3B002248956C6DD27B9EEC0163F9A3AB23EB72C22D0B01E90540DAF6`) |
| Frontend JS bundle (`dist/assets/index-*.js`) | 468,929 bytes | **469,480 bytes** (146.08 kB gzip) |
| Steady-state playback timeline IPC payload | Full `AuroraAppState` (hundreds of KB with lyrics/sessions) | **Compact `TimelineEventPayload`** (~160 bytes) only to `lyrics-*`, `now-playing`, and visible `main` |
| GSMTC background fallback poll rate | Fixed 250ms (4 Hz) | **Event-driven instant wakeup** + 750ms (playing) / 2000ms (idle) fallback |
| Audio IPC presentation rate | Global 60Hz broadcast to all WebViews | **Targeted 30Hz** only to active audio-consuming visible windows |

### Tests Performed
- `cargo test --workspace`: **23/23 passed** (zero compiler warnings).
- `npm test` (`vitest run`): **12 files, 56/56 passed**.
- `npm run build` (`tsc --noEmit && vite build`): Passed cleanly.
- `npm run tauri build -- --target x86_64-pc-windows-gnu`: Release build succeeded and installed to `Aurora.exe`.

### Remaining Issues (for Phase 4+)
- Live runtime profiling of `Aurora.exe` + WebView2 per-window RAM/CPU during active playback across all 4 windows.
- Frontend view-level code-splitting (`React.lazy` by `?view=`) and WebGL card context optimization (`GlyphDrumStage` on frozen cards).

---

## Phase 4 — WASAPI Audio Engine Optimization

### Problems Identified
1. **Unconditional 16ms Sleep Polling in WASAPI Loopback**: `run_wasapi_loopback_loop` polled every 16ms (`62.5 Hz`) even when Windows audio output was silent.
2. **Synthetic Frequency-Band Approximation**: `low`, `mid`, and `high` were simple scalar multiples of `rms` and `peak` rather than actual frequency-band separation, and `AUDCLNT_BUFFERFLAGS_SILENT` buffers were still iterated sample-by-sample.
3. **SharedRuntime Mutex Contention on Audio Thread**: `ensure_audio_loop_state_inner` called `state_bg.try_lock()` on every 16ms capture callback to run `AudioFeatureSmoother::smooth`.

### Files Modified
- `crates/aurora-platform-windows/src/lib.rs`
- `apps/desktop/src-tauri/src/lib.rs`

### Changes Implemented
1. **Event-Driven WASAPI Loopback + Silent Buffer Skip** (`crates/aurora-platform-windows/src/lib.rs`):
   - Initialized `IAudioClient` with `AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK` + `CreateEventW` + `SetEventHandle` + `WaitForSingleObject(ev, 120)`, with automatic fallback to `AUDCLNT_STREAMFLAGS_LOOPBACK` + `16ms` sleep if a driver rejects event-driven loopback, and clean `CloseHandle` teardown.
   - Added `AUDCLNT_BUFFERFLAGS_SILENT` check to skip iterating silent buffers.
2. **Zero-Allocation 3-Band IIR Crossover** (`crates/aurora-platform-windows/src/lib.rs`):
   - Added `ThreeBandCrossover` (240 Hz low-pass / 2.8 kHz mid-pass single-pole IIR filters calibrated to `nSamplesPerSec`) computing real `low`, `mid`, and `high` band RMS energies in a single zero-allocation mono pass.
3. **Lock-Free Audio Smoothing on Capture Thread** (`apps/desktop/src-tauri/src/lib.rs`):
   - Moved `AudioFeatureSmoother` onto the WASAPI capture thread so smoothing runs lock-free, only updating `SharedRuntime.audio_features` on the 33ms (`~30 Hz`) presentation tick when audio is non-silent (or on silence transition).

### Before-and-After Measurements
| Metric | Phase 3 Baseline | Phase 4 Result |
| :--- | :--- | :--- |
| Rust workspace tests (`cargo test --workspace`) | 23 / 23 passed | **24 / 24 passed** (+`three_band_crossover_separates_low_and_high_frequencies`) |
| Frontend tests (`vitest run`) | 56 / 56 passed | **56 / 56 passed** |
| Installed binary (`Aurora.exe`) | 11,899,392 bytes | **11,900,928 bytes** (SHA-256 `C141CF654FB8E4F4BD481B66D1DA3BE76283F8EAEA09FF99D375D1155AFBF67D`) |
| WASAPI silent-idle thread wakeups | 62.5 wakeups/sec (16ms sleep) | **~8.3 wakeups/sec** (120ms event-wait timeout) + `AUDCLNT_BUFFERFLAGS_SILENT` skip |
| Audio thread `SharedRuntime` lock rate | Every 16ms packet batch | **0 locks** for DSP/smoothing; `try_lock` only on 30Hz non-silent emit |
| Frequency-band analysis | Scalar `rms`/`peak` estimates | **Real 3-band IIR crossover** (`240 Hz` / `2.8 kHz`, zero allocations) |

### Tests Performed
- `cargo test --workspace`: **24/24 passed** (zero compiler warnings).
- `npm test` (`vitest run`): **12 files, 56/56 passed**.
- `npm run tauri build -- --target x86_64-pc-windows-gnu`: Release build succeeded and installed to `Aurora.exe`.

### Remaining Issues (for Phase 5+)
- Frontend view-level code-splitting (`React.lazy` by `?view=`) and WebGL card context optimization (`GlyphDrumStage` on frozen cards).
- Bundled PNG asset optimization (`bloom_corner_bl.png`, cassette PNGs) and live multi-WebView2 RAM/CPU profiling.

---

## Phase 5 — Music Detection & Lyrics Engine Optimization

### Problems Identified
1. **Per-Lookup `reqwest::Client` Construction**: `LrclibProvider::new()` built a brand-new `reqwest::Client` (TLS store + connection pool) on every lyrics lookup.
2. **No Cancellation of Obsolete Lyrics Lookups**: Rapid track skips left prior track HTTP requests running in the background.
3. **Unbounded Re-Querying of Missing/Unavailable Lyrics**: `Unavailable` results were neither cached nor stored on `guard.lyrics`, causing `refresh_cycle` to re-query LRCLIB/NetEase/Kugou on every fallback tick.
4. **Per-Poll `String` Allocations in GSMTC & Title Cleaning**: `snapshot_session` allocated a `format!` `revision_seed` string per session per poll, and `clean_lookup_title` lowercased every suffix string in a loop.

### Files Modified
- `crates/aurora-lyrics/src/lib.rs`
- `crates/aurora-platform-windows/src/lib.rs`
- `apps/desktop/src-tauri/src/lib.rs`

### Changes Implemented
1. **Shared `reqwest::Client` & Reduced Title-Cleaning Allocations** (`crates/aurora-lyrics/src/lib.rs`):
   - Cached a shared `reqwest::Client` via `OnceLock` in `LrclibProvider::new()` to reuse TLS sessions and HTTP/2 connection pools.
   - Pre-lowercased suffix literals in `clean_lookup_title` to eliminate ~25 redundant `to_ascii_lowercase()` allocations per call.
2. **Zero-Alloc GSMTC Revision Hashing** (`crates/aurora-platform-windows/src/lib.rs`):
   - Replaced `format!("{app_id}|{status:?}|{position_ms}|...")` in `snapshot_session` with direct byte-slice FNV-1a mixing.
3. **Obsolete Lookup Cancellation & 5-Minute Negative Cache** (`apps/desktop/src-tauri/src/lib.rs`):
   - Stored `active_lyrics_abort: Option<(String, JoinHandle<()>)>` on `BackendRuntime` and aborted stale in-flight lookups when the track changes, clears, or is manually retried.
   - Added bounded `lyrics_negative_cache` (`NEGATIVE_LYRICS_TTL = 300s`) for `Unavailable`/failed lookups, cleared automatically on `retry_lyrics_lookup` or `set_manual_lrc`.

### Before-and-After Measurements
| Metric | Phase 4 Baseline | Phase 5 Result |
| :--- | :--- | :--- |
| Rust workspace tests (`cargo test --workspace`) | 24 / 24 passed | **25 / 25 passed** (+`negative_lyrics_cache_respects_ttl_and_clears_on_manual_retry`) |
| Frontend tests (`vitest run`) | 56 / 56 passed | **56 / 56 passed** |
| Installed binary (`Aurora.exe`) | 11,900,928 bytes | **11,906,560 bytes** (SHA-256 `77E5F409F882ED2DB58294827B431B03952748FA827F2AA50740B4CEAB149222`) |
| Missing-lyrics network re-queries | Every 750ms–2000ms indefinitely | **1 lookup per 5 min** (or immediate on manual `retry_lyrics_lookup`) |
| Stale track-skip lookups | Ran to completion in background | **Aborted immediately** via `JoinHandle::abort()` |

### Tests Performed
- `cargo test --workspace`: **25/25 passed** (zero compiler warnings).
- `npm test` (`vitest run`): **12 files, 56/56 passed** (1.39s).
- `npm run tauri build -- --target x86_64-pc-windows-gnu`: Release build succeeded and installed to `Aurora.exe`.

### Remaining Issues (for Phase 6+)
- Frontend view-level code-splitting (`React.lazy` by `?view=`), WebGL card context optimization (`GlyphDrumStage`), and bundled PNG asset optimization.

---

## Phase 6 — React & Frontend Optimization

### Problems Identified
1. **Monolithic Single-Chunk JS Bundle Loaded by All 4 WebViews**: `App.tsx` statically imported `StudioView` (`TopBarPopovers`, `StyleCardGrid`), `DesktopLyricsWindow`, `BorderGlowWindow`, `NowPlayingWindow`, and `LyricStyleRenderer` into a single `469.48 kB` (`146.08 kB` gzip) `index-*.js` parsed by every WebView2 window.
2. **Hidden-Window RAF Activity**: `now-playing` and Studio `HeroLiveStage` / `StyleCardGrid` continued running animation loops when `document.hidden` was true.
3. **Unnecessary Per-Render Object & Callback Allocations**: `StyleCardGrid` recreated 10 `{ ...preferences, lyricStyle }` objects on every hover/click render, and `App.tsx` passed inline `onUseStyle` callbacks breaking `React.memo` on `StyleCardGrid`.

### Files Modified
- `apps/desktop/src/components/StudioView.tsx` (new)
- `apps/desktop/src/App.tsx`
- `apps/desktop/src/components/StyleCardGrid.tsx`
- `apps/desktop/src/components/LyricStyleRenderer.tsx`

### Changes Implemented
1. **Per-Window View Code-Splitting** (`App.tsx`, `StudioView.tsx`):
   - Extracted the Studio UI into `StudioView.tsx` and lazy-loaded `StudioView`, `DesktopLyricsWindow`, `BorderGlowWindow`, and `NowPlayingWindow` via `React.lazy` + `Suspense` so each WebView2 window downloads and parses only its required chunks.
2. **Hidden-Window RAF Pause** (`App.tsx`, `StudioView.tsx`):
   - Added `visibilitychange` tracking (`isDocumentHidden`) to pause `now-playing` clock RAF and Studio hero/card animations while `document.hidden` is true.
3. **Memoization & Stable References** (`StyleCardGrid.tsx`, `LyricStyleRenderer.tsx`, `StudioView.tsx`):
   - Memoized `cardPrefsById` in `StyleCardGrid`, stabilized `stepHero` and `handleUseStyle` with `useCallback` in `StudioView`, and wrapped `LyricStyleRenderer` in `React.memo`.

### Before-and-After Measurements
| Metric | Phase 5 Baseline | Phase 6 Result |
| :--- | :--- | :--- |
| Frontend tests (`vitest run`) | 56 / 56 passed | **56 / 56 passed** |
| Shared base bundle (`index-*.js`) | 469.48 kB (146.08 kB gzip) | **241.90 kB (76.21 kB gzip)** (**-48.5%**) |
| `NowPlayingWindow` total JS loaded | 469.48 kB | **248.40 kB** (`index` + `NowPlayingWindow` 3.16 kB + `AnimatedPlayIcon` 3.34 kB, **-47.1%**) |
| `BorderGlowWindow` total JS loaded | 469.48 kB | **291.22 kB** (`index` + `BorderGlowWindow` 19.21 kB + `CornerBloomOverlay` 11.49 kB + `borderColors` 14.79 kB + `AnimatedPlayIcon` 3.34 kB + `RenderErrorBoundary` 0.49 kB, **-38.0%**) |
| `DesktopLyricsWindow` total JS loaded | 469.48 kB | **384.99 kB** (`index` + `DesktopLyricsWindow` 2.23 kB + `LyricStyleRenderer` 140.37 kB + `RenderErrorBoundary` 0.49 kB, **-18.0%**) |
| Installed binary (`Aurora.exe`) | 11,906,560 bytes | **11,919,360 bytes** (SHA-256 `4C385A25841D520DD2E4878B1042E3723AD27A16D5FB7B68926EB8586BFD47FF`) |

### Tests Performed
- `npm test` (`vitest run`): **12 files, 56/56 passed** (1.95s).
- `tsc --noEmit && vite build`: Passed cleanly (zero TypeScript errors).
- `npm run tauri build -- --target x86_64-pc-windows-gnu`: Release build succeeded and installed to `Aurora.exe`.

### Remaining Issues (for Phase 7+)
- WebGL card context optimization (`GlyphDrumStage` on frozen cards) and bundled PNG asset optimization (`bloom_corner_bl.png`, cassette PNGs).
