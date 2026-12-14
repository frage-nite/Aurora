# Aurora

Windows desktop music companion with synchronized kinetic lyrics, 10 typography & motion scenes, floating Now Playing card, and reactive 4-edge screen-border lighting.

> **Platform support:** Aurora currently supports **Windows only** (Windows 10 and Windows 11 using GSMTC media sessions, WASAPI audio loopback, and DWM click-through overlays).

## Screenshots

| Floral Motion Scene | Glyph Kinetic Typography |
| :---: | :---: |
| ![Aurora Floral Motion Scene](docs/screenshots/hero-floral.png) | ![Aurora Glyph Kinetic Typography](docs/screenshots/hero-glyph.png) |

| Screen-Border Lighting & WASAPI Sync | Aesthetics & Sync Controls |
| :---: | :---: |
| ![Aurora Screen-Border Lighting and WASAPI Sync](docs/screenshots/border-wasapi-controls.png) | ![Aurora Aesthetics and Sync Controls](docs/screenshots/aesthetics-sync-controls.png) |

## Features
- **Live System Media Detection**: Automatically detects playback across YouTube Music, Chrome, Edge, Firefox, Brave, Spotify, Apple Music, VLC, and `mpv` via Windows GSMTC.
- **10 Kinetic & Motion Lyric Styles**:
  - Kinetic type: `Drift`, `Whoopy`, `Glyph`, `Fisheye Visual`
  - Motion scenes: `Codestyle`, `Codestyle Visual`, `Floral`, `Bloom`, `Constellation`
  - Phone screens: `Native Design`
- **Desktop Overlays & Screen-Border Glow**: Per-monitor click-through transparent overlays for floating Lyrics, 4-edge Border Lighting (`Music Sync`, `Ambient Drift`, `Breathing`, `Static`), and floating `Now Playing` card.
- **Privacy First**: Zero listening history storage; opt-in WASAPI audio loopback runs strictly in RAM.

## Development & Build
```bash
pnpm install
pnpm typecheck
pnpm test
pnpm rust:test
pnpm build:desktop
```

## Documentation
- [Target Environments](docs/targets.md)
- [Privacy Architecture](docs/privacy.md)
- [Providers & Attribution](docs/provider-terms.md)
