export type PlaybackStatus =
  | "playing"
  | "paused"
  | "buffering"
  | "stopped"
  | "Playing"
  | "Paused"
  | "Buffering"
  | "Stopped";

export function isPlaybackPlaying(
  status?: string | null,
  audioActive = false
): boolean {
  const norm = status?.toLowerCase();
  return norm === "playing" || (norm === "buffering" && audioActive);
}
export type LyricsSyncKind = "WordSynced" | "LineSynced" | "Plain" | "Unavailable";

export type LyricStyleId =
  | "ship"
  | "fisheye"
  | "visual"
  | "fisheye_visual"
  | "codestyle"
  | "codestyle_visual"
  | "branches"
  | "web"
  | "constellation"
  | "native_design";

export interface TrackIdentity {
  trackId: string | null;
  title: string;
  artists: string[];
  album: string | null;
  durationMs: number | null;
  sourceApp: string;
  normalizedTitle: string;
  normalizedArtist: string;
  firstSeenAtMs: number;
}

export interface MediaTimeline {
  status: PlaybackStatus;
  positionMs: number;
  sampledAtMonotonicMs: number;
  playbackRate: number;
  durationMs: number | null;
  seekable: boolean;
  sessionRevision: number;
}

export interface SessionCapabilities {
  hasTimeline: boolean;
  hasArtwork: boolean;
  canPlayPause: boolean;
  canSkip: boolean;
}

export interface MediaSessionSnapshot {
  sessionId: string;
  appId: string;
  appName: string;
  playerFamily: string;
  identity: TrackIdentity | null;
  timeline: MediaTimeline;
  artworkUri: string | null;
  capabilities: SessionCapabilities;
}

export interface ArbitratedSession {
  selected: MediaSessionSnapshot | null;
  allSessions: MediaSessionSnapshot[];
  selectionReason: string;
}

export interface LyricsWord {
  text: string;
  startMs: number | null;
  endMs: number | null;
}

export interface LyricsLine {
  id: string;
  startMs: number | null;
  endMs: number | null;
  text: string;
  words: LyricsWord[];
}

export interface LyricsDocument {
  trackKey: string;
  language: string | null;
  kind: LyricsSyncKind;
  lines: LyricsLine[];
  plainParagraphs: string[];
  provider: string;
  attribution: string | null;
  retrievedAtMs: number;
  confidence: number;
}

export interface PaletteTokens {
  primary: string;
  secondary: string;
  tertiary: string;
  glow: string;
  accent: string;
}

export interface AudioFeatures {
  active: boolean;
  sourceName: string | null;
  rms: number;
  peak: number;
  low: number;
  mid: number;
  high: number;
  beatPulse: number;
  sampledAtMs: number;
}

export interface UserPreferences {
  lyricStyle: string;
  pinnedStyles: string[];
  lyricSizePercent: number;
  lyricFont: string;
  showDesktopLyrics: boolean;
  keepScreenAwake: boolean;
  hideFromCapture: boolean;
  enabledMonitors: string[];
  matchAlbumCover: boolean;
  blackBackground: boolean;
  lyricTextColor: string;
  lyricHighlightColor: string;
  lyricSecondaryColor: string;

  borderEnabled: boolean;
  borderTheme: string;
  borderAnimation: string;
  borderThickness: number;
  borderIntensity: number;
  borderAutoColors: boolean;
  borderTwoColors: boolean;
  borderColor1: string;
  borderColor2: string;
  borderSmoothGradient: boolean;
  borderInvertColors: boolean;
  borderMonitors: string[];
  showNowPlayingWindow: boolean;
  pauseOnFullscreen: boolean;
  hideTrayIcon: boolean;
  startAtLogin: boolean;

  preferredSessionId: string | null;
  lyricOffsetMs: number;
  remoteLyricsEnabled: boolean;
  audioAnalysisEnabled: boolean;
  audioSourceId: string | null;
  highContrast: boolean;
  reducedMotionOverride: boolean;
  pauseAnimations: boolean;
  cacheLimitMb: number;
}

export interface MonitorDescriptor {
  id: string;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface AudioSourceDescriptor {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface CompositorStatus {
  platform: string;
  sessionType: string;
  compositor: string;
  supportsGlobalOverlay: boolean;
  advisoryNote: string | null;
}

export interface AuroraAppState {
  arbitrated: ArbitratedSession;
  lyrics: LyricsDocument | null;
  palette: PaletteTokens;
  audioFeatures: AudioFeatures;
  preferences: UserPreferences;
  monitors: MonitorDescriptor[];
  audioSources: AudioSourceDescriptor[];
  compositor: CompositorStatus;
  fullscreenPaused: boolean;
  lyricsLoading: boolean;
  runtimeNotice: string | null;
  emittedAtMonotonicMs: number;
}
