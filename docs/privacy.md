# Aurora Privacy Architecture

1. **Zero Listening History Storage**: Aurora holds only the active arbitrated playback snapshot and session list in memory. No play history database or analytics telemetry exists.
2. **In-Memory Audio Loopback**: When `Music Sync` or `Audio Sync` is enabled by the user, WASAPI loopback (Windows) or PipeWire monitor (Linux) computes RMS bands and onset pulses exclusively in RAM. Raw audio buffers are never saved to disk or transmitted over the network.
3. **Outbound Network Requests**:
   - Lyrics Lookup: Explicit HTTP GET calls to `https://lrclib.net/api/get` and `/api/search` using cleaned track title, artist, album, and duration.
   - Artwork URLs: Strictly validated (`https`, `http`, `file` local cache, or `data:image/*` base64) before loading into UI or color palette extraction.
4. **Screen Capture Protection**: Enabling `Hide from screen capture` calls Tauri's `set_content_protected(true)` across Studio, Desktop Lyrics, Border Glow, and Now Playing windows.
