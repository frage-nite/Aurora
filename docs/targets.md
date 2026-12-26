# Aurora Target Environments

## Windows (Primary Verified Target)
- OS: Windows 10 / Windows 11 (`x86_64`)
- Media Session Detection: Windows Global System Media Transport Controls (`GSMTC`) via `windows 0.62`
- Audio Reactivity: Opt-in in-memory WASAPI loopback stream (`aurora-platform-windows`)
- Overlay Mode: Per-monitor transparent always-on-top click-through Tauri WebView2 windows (`WS_EX_TRANSPARENT` / `set_ignore_cursor_events(true)`) + `SetWindowDisplayAffinity` (`set_content_protected`)
- Window Layering & Pitch-Black Mode: Desktop lyrics and border/backdrop overlays are automatically restacked behind the Aurora Studio window when open and focused (or visible in pitch-black mode); pressing `Esc` exits pitch-black mode.
