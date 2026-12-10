# Aurora Target Environments

## Windows (Primary Verified Target)
- OS: Windows 10 / Windows 11 (`x86_64`)
- Media Session Detection: Windows Global System Media Transport Controls (`GSMTC`) via `windows 0.62`
- Audio Reactivity: Opt-in in-memory WASAPI loopback stream (`aurora-platform-windows`)
- Overlay Mode: Per-monitor transparent always-on-top click-through Tauri WebView2 windows (`WS_EX_TRANSPARENT` / `set_ignore_cursor_events(true)`) + `SetWindowDisplayAffinity` (`set_content_protected`)

## Ryoku Arch Linux (`1.1.0 Amaterasu`, `x86_64`)
- Packaging: `packaging/arch/PKGBUILD` + `packaging/arch/aurora.desktop`
- Media Session Detection: D-Bus MPRIS (`org.mpris.MediaPlayer2.*`) via `zbus 5` (`ryotunes`, `mpv-mpris`, Chromium, Firefox, Spotify, VLC)
- Audio Reactivity: Opt-in PipeWire monitor stream (`parec` raw float32le in-memory)
- Compositor Behavior:
  - X11: Per-monitor click-through overlays via Tauri WebView (`webkit2gtk-4.1`)
  - Wayland (`Hyprland`, `niri`, `Sway`): Wayland restricts global overlay window coordinates without `wlr-layer-shell`; Aurora surfaces a clear compositor advisory banner and supports compositor window rules or floating windowed mode.
  - Note: Runtime behavior on a live Ryoku Arch host has not been executed in this Windows build environment.
