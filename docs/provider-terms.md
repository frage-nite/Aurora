# Third-Party Providers & Attribution

- **LRCLIB (`https://lrclib.net`)**: Crowd-sourced synced (LRC) and plain lyrics API queried with clean-room request logic and proper `User-Agent: Aurora/1.0.0`. Lyrics attribution is displayed in the UI (`Lyrics by LRCLIB` or `Local LRC`).
- **System Media Sessions**: Read locally via official OS APIs (Windows GSMTC, Linux D-Bus MPRIS). Aurora does not bundle, scrape, or inject into third-party media player binaries.
- **Typography**: Studio and overlays use bundled/system fonts (`Inter`, `Fraunces`, `Geist`, `Instrument Serif`, `Gelasio`, `Playfair Display`, `Syne`, `JetBrains Mono`) with clean system fallbacks so everything renders offline cleanly too.
