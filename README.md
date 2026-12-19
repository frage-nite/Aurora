<div align="center">

# Aurora

*Where music stops being noise and begins to glow on your screen.*

A quiet, matte-grained Windows companion that listens to what you play and lets every line breathe — bending through optical lenses, blooming with woven stems, drifting across constellations, or arriving softly like a late-night message.

<br />

![Aurora Platform](https://img.shields.io/badge/Windows-10%20%7C%2011-0A8FF8?style=flat-square&logo=windows&logoColor=white)
![Built with Tauri & Rust](https://img.shields.io/badge/Built%20with-Tauri%20%2B%20Rust-F97316?style=flat-square)
![Languages](https://img.shields.io/badge/Emojis-EN%20%C2%B7%20HI%20%C2%B7%20PA%20%C2%B7%20JA%20%C2%B7%20KO-A855F7?style=flat-square)

<br />

![Aurora All Styles Gallery](docs/screenshots/styles-gallery.png)

</div>

---

## Ten Moods for Every Song

*Pick a surface that feels like the song you're playing — every card stays still until you hover or click, waking up smoothly at your display's refresh rate.*

| Native Design | Glyph |
| :---: | :---: |
| *A song told as a late-night thread — soft angled arrivals, curved tails, and fading memories at the top.* | *Words curving through a wide-angle glass drum, crisp and weightless without a single wasted frame.* |
| ![Aurora Native Design](docs/screenshots/hero-native-design.png) | ![Aurora Glyph Optical Drum](docs/screenshots/hero-glyph.png) |

| Whoopy | Floral |
| :---: | :---: |
| *A tight three-word lens paired with custom glossy icons matched to the height of the type.* | *Key words that take root and bloom in ink and crimson petals as each phrase unfolds.* |
| ![Aurora Whoopy Live Icons](docs/screenshots/hero-whoopy.png) | ![Aurora Floral Botanical Scene](docs/screenshots/hero-floral.png) |

---

## Crafted for the Quiet Hours

- **Live System Listening** — Follows what you play automatically across Spotify, Apple Music, YouTube Music, Chrome, Edge, Firefox, Brave, VLC, and `mpv` via Windows GSMTC.
- **Kinetic Type, Motion Scenes & Phone Screens**
  - *Kinetic type:* `Drift` · `Whoopy` · `Glyph` · `Fisheye Visual`
  - *Motion scenes:* `Codestyle` · `Codestyle Visual` · `Floral` · `Bloom` · `Constellation`
  - *Phone screens:* `Native Design`
- **Custom Glossy Multilingual Emoji Pack** — Handcrafted gradient SVG emojis tuned to **English**, **Hindi**, **Punjabi**, **Japanese**, and **Korean**, scaled 1:1 with the typography.
- **Ambient Desktop Presence** — Frameless, matte-grain window with floating click-through overlays, a compact `Now Playing` card, and reactive 4-edge screen-border lighting (`Music Sync`, `Ambient Drift`, `Breathing`, `Static`).
- **Gentle on Your Machine & Privacy** — Zero listening history saved; opt-in WASAPI audio loopback lives strictly in memory. Idle style cards rest at zero background loops.

<br />

| Screen-Border Lighting & WASAPI Sync | Aesthetics & Sync Controls |
| :---: | :---: |
| ![Aurora Screen-Border Lighting and WASAPI Sync](docs/screenshots/border-wasapi-controls.png) | ![Aurora Aesthetics and Sync Controls](docs/screenshots/aesthetics-sync-controls.png) |

---

## Build It Yourself

> **Platform:** Aurora currently supports **Windows only** (Windows 10 & 11 — GSMTC, WASAPI loopback, and DWM click-through overlays).

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm rust:test
pnpm build:desktop
```

## Notes
- [Target Environments](docs/targets.md)
- [Privacy Architecture](docs/privacy.md)
- [Providers & Attribution](docs/provider-terms.md)

<div align="center">
<sub>Made for songs you replay past midnight.</sub>
</div>
