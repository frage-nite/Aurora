<div align="center">

# Aurora

*Where music stops being noise and begins to glow on your screen.*

A quiet, matte-grained Windows companion that listens to what you play and lets every line breathe — spinning beside a transparent Sony FX 60 cassette through a glowing CRT fisheye lens, blooming with animated ASCII lavender roses, bending across optical drums, or arriving softly like a late-night message.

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

| Side B | Petalwire |
| :---: | :---: |
| *Spherical purple-and-white CRT fisheye lyrics springing word by word beside a transparent, counter-spinning Sony FX 60 cassette.* | *Animated ASCII lavender roses and sage foliage framing your screen edges with a live cursor-dissolve reveal.* |
| ![Aurora Side B Cassette and CRT Fisheye](docs/screenshots/hero-side-b.png) | ![Aurora Petalwire ASCII Roses](docs/screenshots/hero-petalwire.png) |

| Thread | Optica |
| :---: | :---: |
| *A song told as a late-night thread — soft angled arrivals, curved tails, and fading memories at the top.* | *Words curving through a wide-angle glass drum, crisp and weightless without a single wasted frame.* |
| ![Aurora Thread](docs/screenshots/hero-thread.png) | ![Aurora Optica Optical Drum](docs/screenshots/hero-optica.png) |

| PopLens | Botanica |
| :---: | :---: |
| *A tight three-word lens paired with pure white 2D vector icons matched to the height of the type.* | *Key words that take root and bloom in ink and crimson petals as each phrase unfolds.* |
| ![Aurora PopLens Live Icons](docs/screenshots/hero-poplens.png) | ![Aurora Botanica Scene](docs/screenshots/hero-botanica.png) |

| Parallax | Cipher |
| :---: | :---: |
| *Words land one by one on a wall that drifts softly in 3D space.* | *Typed code fragments paired with luminous inline symbols and a blinking red cursor.* |
| ![Aurora Parallax 3D Wall](docs/screenshots/hero-parallax.png) | ![Aurora Cipher Scene](docs/screenshots/hero-cipher.png) |

| Emblem | Syntax |
| :---: | :---: |
| *A centered stack pairing every recognized keyword with crisp pure white 2D silhouettes.* | *Each lyric typed out as live code under a blinking red cursor.* |
| ![Aurora Emblem Scene](docs/screenshots/hero-emblem.png) | ![Aurora Syntax Scene](docs/screenshots/hero-syntax.png) |

---

## Crafted for the Quiet Hours

- **Live System Listening** — Follows what you play automatically across Spotify, Apple Music, YouTube Music, Chrome, Edge, Firefox, Brave, VLC, and `mpv` via Windows GSMTC.
- **Kinetic Type, Motion Scenes & Phone Screens**
  - *Kinetic type:* `Parallax` · `PopLens` · `Optica` · `Emblem`
  - *Motion scenes:* `Syntax` · `Cipher` · `Botanica` · `Petalwire` · `Side B`
  - *Phone screens:* `Thread`
- **Pure White 2D Multilingual Emoji Pack** — SF-Symbols-inspired pure white (`#ffffff`) 2D vector silhouettes with negative-space cutouts tuned to **English**, **Hindi**, **Punjabi**, **Japanese**, and **Korean**, scaled 1:1 with the typography.
- **Ambient Desktop Presence** — Frameless, matte-grain single-instance window with `85%–200%` lyric text scaling, floating click-through overlays (kept cleanly behind the Studio window when open), a compact `Now Playing` card, pitch-black display mode (`Esc` to exit), and reactive 4-edge screen-border lighting (`Music Sync`, `Ambient Drift`, `Breathing`, `Static`).
- **Gentle on Your Machine & Privacy** — Zero listening history saved; opt-in WASAPI audio loopback lives strictly in memory. Idle style cards rest at zero background loops.

<br />

| Screen-Border Lighting & WASAPI Sync | Aesthetics & Sync Controls |
| :---: | :---: |
| ![Aurora Screen-Border Lighting and WASAPI Sync](docs/screenshots/border-wasapi-controls.png) | ![Aurora Aesthetics and Sync Controls](docs/screenshots/aesthetics-sync-controls.png) |

---

## Build It Yourself

> **Platform:** Aurora supports **Windows only** (Windows 10 & 11 — GSMTC, WASAPI loopback, and DWM click-through overlays).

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
