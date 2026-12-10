# Aurora

Cross-platform desktop music companion with synchronized kinetic lyrics, 10 typography & motion scenes, floating Now Playing card, and reactive 4-edge screen-border lighting.

## Features
- **Live System Media Detection**: Automatically detects playback across YouTube Music, Chrome, Edge, Firefox, Brave, Spotify, Apple Music, VLC, `ryotunes`, and `mpv` via Windows GSMTC and Linux D-Bus MPRIS.
- **10 Kinetic & Motion Lyric Styles**:
  - Kinetic type: `Ship`, `Fisheye`, `Visual`, `Fisheye Visual`
  - Motion scenes: `Codestyle`, `Codestyle Visual`, `Branches`, `Web`, `Constellation`
  - Phone screens: `Native Design`
- **Desktop Overlays & Screen-Border Glow**: Per-monitor click-through transparent overlays for floating Lyrics, 4-edge Border Lighting (`Music Sync`, `Ambient Drift`, `Breathing`, `Static`), and floating `Now Playing` card.
- **Privacy First**: Zero listening history storage; opt-in WASAPI/PipeWire audio loopback runs strictly in RAM.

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
