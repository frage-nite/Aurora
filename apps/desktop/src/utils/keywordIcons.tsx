import React, { useId } from "react";

export interface GlyphSvgProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
  fill?: string;
  monochrome?: boolean;
}

/**
 * Premium glossy Apple/Fluent-inspired multi-layered SVG emoji pack.
 * Each icon uses unique per-instance gradient IDs via `useId()` so multiple
 * badges render crisp 3D shading, specular highlights, and vibrant color at any scale.
 */

const MoonEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`moon-${uid}`} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fef08a"} />
          <stop offset="55%" stopColor={monochrome ? "#e2e8f0" : "#facc15"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#eab308"} />
        </linearGradient>
      </defs>
      <path
        d="M15.8 3.2a9.1 9.1 0 1 0 5.1 15.6A8.8 8.8 0 0 1 15.8 3.2Z"
        fill={`url(#moon-${uid})`}
      />
      <circle cx="9.2" cy="11.5" r="1.15" fill={monochrome ? "rgba(0,0,0,0.14)" : "rgba(180,83,9,0.22)"} />
      <circle cx="12.6" cy="15.8" r="1.65" fill={monochrome ? "rgba(0,0,0,0.12)" : "rgba(180,83,9,0.18)"} />
      <circle cx="8.2" cy="15.3" r="0.7" fill={monochrome ? "rgba(0,0,0,0.1)" : "rgba(180,83,9,0.16)"} />
    </svg>
  );
};

const StarEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`star-${uid}`} x1="12" y1="2" x2="12" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fef9c3"} />
          <stop offset="45%" stopColor={monochrome ? "#f1f5f9" : "#fde047"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#f59e0b"} />
        </linearGradient>
      </defs>
      <path
        d="M12 2.4l2.75 5.75 6.35.85-4.65 4.45 1.18 6.35L12 16.75 6.37 19.8l1.18-6.35L2.9 9l6.35-.85Z"
        fill={`url(#star-${uid})`}
        stroke={monochrome ? "#f8fafc" : "#f59e0b"}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <path
        d="M12 3.8l1.6 3.5-3.2 1.1z"
        fill="rgba(255,255,255,0.45)"
      />
    </svg>
  );
};

const SunEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`sun-${uid}`} cx="40%" cy="35%" r="65%">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fef9c3"} />
          <stop offset="55%" stopColor={monochrome ? "#f1f5f9" : "#fde047"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#f97316"} />
        </radialGradient>
      </defs>
      <circle cx="12" cy="12" r="5" fill={`url(#sun-${uid})`} />
      <path
        d="M12 2.2v2.4M12 19.4v2.4M2.2 12h2.4M19.4 12h2.4M5.1 5.1l1.7 1.7M17.2 17.2l1.7 1.7M18.9 5.1l-1.7 1.7M6.8 17.2l-1.7 1.7"
        stroke={monochrome ? "#f8fafc" : "#facc15"}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
};

const SunriseEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`sr-${uid}`} x1="12" y1="6" x2="12" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fde047"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#fb7185"} />
        </linearGradient>
      </defs>
      <path d="M7 14a5 5 0 0 1 10 0Z" fill={`url(#sr-${uid})`} />
      <path
        d="M12 4.2v2.2M5.8 7.1l1.55 1.55M18.2 7.1l-1.55 1.55M3.2 14h17.6"
        stroke={monochrome ? "#f8fafc" : "#fbbf24"}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M6.2 17.3h11.6M9.2 20.3h5.6"
        stroke={monochrome ? "#cbd5e1" : "#fb923c"}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
};

const SunCloudEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`sc-c-${uid}`} x1="12" y1="10" x2="12" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#dbeafe"} />
        </linearGradient>
      </defs>
      <circle cx="9.2" cy="9" r="3.4" fill={monochrome ? "#f8fafc" : "#fde047"} />
      <path
        d="M9.2 3.1v1.4M4.5 5l1 1M3.1 9h1.4M13.5 5l-1 1"
        stroke={monochrome ? "#f8fafc" : "#facc15"}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M8.5 19.3h8.8a3.6 3.6 0 0 0 .65-7.14 4.7 4.7 0 0 0-9.05-.82 3.65 3.65 0 0 0-.4 7.96Z"
        fill={`url(#sc-c-${uid})`}
      />
    </svg>
  );
};

const CloudEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`cld-${uid}`} x1="12" y1="6" x2="12" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#cbd5e1"} />
        </linearGradient>
      </defs>
      <path
        d="M7.1 18.8h9.9a4.3 4.3 0 0 0 .8-8.5 5.6 5.6 0 0 0-10.8-1A4.4 4.4 0 0 0 7.1 18.8Z"
        fill={`url(#cld-${uid})`}
      />
    </svg>
  );
};

const CloudRainEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`cr-${uid}`} x1="12" y1="4" x2="12" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#e2e8f0"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#94a3b8"} />
        </linearGradient>
      </defs>
      <path
        d="M7 14.7h10a3.8 3.8 0 0 0 .7-7.5A5 5 0 0 0 8 6.3a3.9 3.9 0 0 0-1 8.4Z"
        fill={`url(#cr-${uid})`}
      />
      <path
        d="M8.5 17.3l-1.1 3M12.5 17.3l-1.1 3M16.5 17.3l-1.1 3"
        stroke={monochrome ? "#e2e8f0" : "#38bdf8"}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
};

const FlameEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`flm-${uid}`} x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fde047"} />
          <stop offset="48%" stopColor={monochrome ? "#f1f5f9" : "#fb923c"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#ef4444"} />
        </linearGradient>
      </defs>
      <path
        d="M12.6 2.4c.4 3.2-1.8 5.2-3.4 6.9-1.8 1.9-3 3.9-3 6.2A6.2 6.2 0 0 0 12.4 22a6.4 6.4 0 0 0 6.4-6.5c0-3.3-1.8-5.7-3.4-7.6-.7 1.3-1.8 1.9-2.8 2 .8-2.2.8-4.7 0-7.5Z"
        fill={`url(#flm-${uid})`}
      />
      <path
        d="M12.3 12.8c.5 1.8-.6 3.1-1.3 4.1a2.7 2.7 0 0 0 2.4 4.1 2.9 2.9 0 0 0 2.8-3c0-1.9-1.4-3.6-3.9-5.2Z"
        fill={monochrome ? "rgba(0,0,0,0.12)" : "#fef08a"}
      />
    </svg>
  );
};

const HeartEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`hrt-${uid}`} cx="38%" cy="32%" r="72%">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fda4af"} />
          <stop offset="45%" stopColor={monochrome ? "#f1f5f9" : "#f43f5e"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#be123c"} />
        </radialGradient>
      </defs>
      <path
        d="M12 20.8S3.8 15.6 3.8 9.2A4.7 4.7 0 0 1 12 6a4.7 4.7 0 0 1 8.2 3.2c0 6.4-8.2 11.6-8.2 11.6Z"
        fill={`url(#hrt-${uid})`}
      />
      <ellipse
        cx="8.2"
        cy="8.3"
        rx="1.9"
        ry="1.05"
        transform="rotate(-28 8.2 8.3)"
        fill="rgba(255,255,255,0.42)"
      />
    </svg>
  );
};

const BrokenHeartEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`bhrt-${uid}`} x1="12" y1="4" x2="12" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fb7185"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#9f1239"} />
        </linearGradient>
      </defs>
      <path
        d="M11.6 20.6S3.8 15.5 3.8 9.2A4.7 4.7 0 0 1 11.6 5.9l-1.4 3.4 2.4 2.5-1.8 3.6 1.6 5.2Z"
        fill={`url(#bhrt-${uid})`}
      />
      <path
        d="M12.7 20.6l1.3-5.2 1.8-3.7-2.3-2.5 1.3-3.1a4.7 4.7 0 0 1 5.4 3.1c0 6.3-7.5 11.4-7.5 11.4Z"
        fill={`url(#bhrt-${uid})`}
      />
    </svg>
  );
};

const DropsEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`drp-${uid}`} x1="9" y1="4" x2="16" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#bae6fd"} />
          <stop offset="55%" stopColor={monochrome ? "#f1f5f9" : "#38bdf8"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#0284c7"} />
        </linearGradient>
      </defs>
      <path d="M9.5 4.1S4.9 10 4.9 13.6a4.6 4.6 0 0 0 9.2 0C14.1 10 9.5 4.1 9.5 4.1Z" fill={`url(#drp-${uid})`} />
      <path d="M17.3 10.4s-2.7 3.6-2.7 5.7a2.7 2.7 0 0 0 5.4 0c0-2.1-2.7-5.7-2.7-5.7Z" fill={`url(#drp-${uid})`} />
      <circle cx="8.1" cy="13.8" r="1.05" fill="rgba(255,255,255,0.48)" />
    </svg>
  );
};

const WavesEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`wav-${uid}`} x1="3" y1="7" x2="21" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#67e8f9"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#0ea5e9"} />
        </linearGradient>
      </defs>
      <path
        d="M3 7c1.8-1.5 3.6-1.5 5.4 0s3.6 1.5 5.4 0 3.6-1.5 5.4 0M3 12.2c1.8-1.5 3.6-1.5 5.4 0s3.6 1.5 5.4 0 3.6-1.5 5.4 0M3 17.4c1.8-1.5 3.6-1.5 5.4 0s3.6 1.5 5.4 0 3.6-1.5 5.4 0"
        stroke={`url(#wav-${uid})`}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
};

const RoseEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`rose-${uid}`} cx="40%" cy="35%" r="65%">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fda4af"} />
          <stop offset="55%" stopColor={monochrome ? "#e2e8f0" : "#f43f5e"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#9f1239"} />
        </radialGradient>
      </defs>
      <path d="M12 13.5v8" stroke={monochrome ? "#cbd5e1" : "#22c55e"} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M12 18.2c-2.6-.2-4-1.5-4.4-3.3 2.1-.2 3.7.7 4.4 3.3Z" fill={monochrome ? "#e2e8f0" : "#4ade80"} />
      <path
        d="M12 3.2c2.8 0 5.1 2.1 5.1 5.1 0 3-2.2 5.4-5.1 5.4S6.9 11.3 6.9 8.3c0-3 2.3-5.1 5.1-5.1Z"
        fill={`url(#rose-${uid})`}
      />
      <path
        d="M10.2 7.5c0-1.1.9-1.9 2-1.9 1.2 0 2 .9 2 2s-.9 2-2.1 2c-1.5 0-2.6-1.1-2.6-2.6"
        stroke="rgba(255,255,255,0.45)"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
};

const CrownEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`crn-${uid}`} x1="12" y1="4" x2="12" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fef08a"} />
          <stop offset="55%" stopColor={monochrome ? "#e2e8f0" : "#facc15"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#d97706"} />
        </linearGradient>
      </defs>
      <path
        d="M3.5 17.8L2.6 8.2l5 3.8L12 5.2l4.4 6.8 5-3.8-.9 9.6H3.5Z"
        fill={`url(#crn-${uid})`}
        stroke={monochrome ? "#f8fafc" : "#f59e0b"}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <rect x="4" y="18.6" width="16" height="2.1" rx="1" fill={monochrome ? "#e2e8f0" : "#eab308"} />
      <circle cx="12" cy="14" r="1.2" fill={monochrome ? "rgba(0,0,0,0.18)" : "#ef4444"} />
    </svg>
  );
};

const SparklesEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`spk-${uid}`} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#f9a8d4"} />
          <stop offset="50%" stopColor={monochrome ? "#f1f5f9" : "#e879f9"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#a855f7"} />
        </linearGradient>
      </defs>
      <path
        d="M11 2.8l1.6 4.9 4.9 1.6-4.9 1.6L11 15.8l-1.6-4.9-4.9-1.6 4.9-1.6Z"
        fill={`url(#spk-${uid})`}
      />
      <path
        d="M18.2 13.5l.85 2.5 2.5.85-2.5.85-.85 2.5-.85-2.5-2.5-.85 2.5-.85Z"
        fill={monochrome ? "#e2e8f0" : "#fde047"}
      />
    </svg>
  );
};

const LightningEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`zap-${uid}`} x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#fef9c3"} />
          <stop offset="50%" stopColor={monochrome ? "#f1f5f9" : "#fde047"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#f59e0b"} />
        </linearGradient>
      </defs>
      <path
        d="M13.5 2.2L4.8 13.4h6.1l-1.2 8.4 9.5-11.6h-6.3l.6-8Z"
        fill={`url(#zap-${uid})`}
      />
    </svg>
  );
};

const MusicEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`mus-${uid}`} x1="6" y1="4" x2="19" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#e879f9"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#8b5cf6"} />
        </linearGradient>
      </defs>
      <path
        d="M9.5 17.5V6.2l10-2.1v11.3"
        stroke={`url(#mus-${uid})`}
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="7" cy="17.8" r="2.7" fill={`url(#mus-${uid})`} />
      <circle cx="17" cy="15.7" r="2.7" fill={`url(#mus-${uid})`} />
    </svg>
  );
};

const DiamondEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`dia-${uid}`} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#e0f2fe"} />
          <stop offset="50%" stopColor={monochrome ? "#f1f5f9" : "#38bdf8"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#6366f1"} />
        </linearGradient>
      </defs>
      <path d="M6.5 4.5h11l3.7 5.2L12 20.4 2.8 9.7 6.5 4.5Z" fill={`url(#dia-${uid})`} />
      <path d="M2.8 9.7h18.4M8.5 4.5l3.5 15.9 3.5-15.9" stroke="rgba(255,255,255,0.42)" strokeWidth="1.2" />
    </svg>
  );
};

const OrbitEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`orb-${uid}`} cx="38%" cy="35%" r="65%">
          <stop offset="0%" stopColor={monochrome ? "#ffffff" : "#bae6fd"} />
          <stop offset="100%" stopColor={monochrome ? "#cbd5e1" : "#6366f1"} />
        </radialGradient>
      </defs>
      <circle cx="12" cy="12" r="4.6" fill={`url(#orb-${uid})`} />
      <ellipse
        cx="12"
        cy="12"
        rx="9.8"
        ry="3.6"
        transform="rotate(-24 12 12)"
        stroke={monochrome ? "#e2e8f0" : "#7dd3fc"}
        strokeWidth="1.7"
      />
    </svg>
  );
};

const WindEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M3.5 9.2h11.3a2.4 2.4 0 1 0-2.4-2.4M3.5 13.4h14.6a2.3 2.3 0 1 1-2.3 2.3M3.5 17.5h7.8"
      stroke={monochrome ? "#e2e8f0" : "#bae6fd"}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const EyeEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M2.4 12S6.2 5.8 12 5.8 21.6 12 21.6 12 17.8 18.2 12 18.2 2.4 12 2.4 12Z"
      fill={monochrome ? "#f8fafc" : "#f8fafc"}
    />
    <circle cx="12" cy="12" r="3.4" fill={monochrome ? "#334155" : "#3b82f6"} />
    <circle cx="12" cy="12" r="1.5" fill="#0f172a" />
    <circle cx="13.1" cy="10.9" r="0.7" fill="#ffffff" />
  </svg>
);

const MicEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="8.8" y="2.5" width="6.4" height="11.2" rx="3.2" fill={monochrome ? "#f8fafc" : "#e2e8f0"} />
    <path
      d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M9 21.5h6"
      stroke={monochrome ? "#e2e8f0" : "#94a3b8"}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const SpeakerEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M3.5 9.5h4.2l5.8-4.5v14l-5.8-4.5H3.5z" fill={monochrome ? "#f8fafc" : "#e2e8f0"} />
    <path
      d="M16.5 8.8a4.8 4.8 0 0 1 0 6.4M19 6.3a8.2 8.2 0 0 1 0 11.4"
      stroke={monochrome ? "#e2e8f0" : "#38bdf8"}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const EarEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M7.2 10.2C7.2 6.5 10 3.8 13.5 3.8c3.3 0 5.7 2.4 5.7 5.6 0 2.5-1.4 3.9-2.8 5.1-1.1 1-1.6 1.8-1.7 3-.1 1.6-1.3 2.7-2.8 2.7-1.7 0-3-1.3-3-3.1"
      fill={monochrome ? "#fbbf24" : "#fbbf24"}
    />
    <path
      d="M10.5 10.5c0-1.9 1.4-3.2 3.1-3.2 1.6 0 2.6 1.1 2.6 2.5 0 1.4-1.3 2.1-2.1 2.9"
      stroke="#92400e"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

const HandEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6.8 11V5.6a1.2 1.2 0 1 1 2.4 0V11V4.2a1.2 1.2 0 1 1 2.4 0V11V4.6a1.2 1.2 0 1 1 2.4 0V11V6.5a1.2 1.2 0 1 1 2.4 0v6.7l1.9-1.7a1.3 1.3 0 0 1 1.8 1.9l-3.6 4.7a5.4 5.4 0 0 1-4.3 2.1h-1.8a5.4 5.4 0 0 1-5.4-5.4V11a1.2 1.2 0 1 1 1.8 0Z"
      fill={monochrome ? "#f8fafc" : "#fcd34d"}
    />
  </svg>
);

const PaperEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.4" fill={monochrome ? "#f8fafc" : "#f1f5f9"} />
    <rect x="6.2" y="7.5" width="5.2" height="4.4" rx="0.8" fill="#1e293b" />
    <path
      d="M13.3 8.3h4.5M13.3 11.3h4.5M6.2 14.5h11.6M6.2 16.9h8.2"
      stroke="#334155"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
  </svg>
);

const PlaneEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M21.4 4.2a1.3 1.3 0 0 0-1.7-.3l-15.6 8a1 1 0 0 0 .1 1.8l4.9 1.9 2.2 4.7a1 1 0 0 0 1.8-.1l2-4.4 4.1 2.6a1.1 1.1 0 0 0 1.7-.7l1.3-12a1.3 1.3 0 0 0-.8-1.5Z"
      fill={monochrome ? "#f8fafc" : "#e2e8f0"}
    />
  </svg>
);

const RoadEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6.2 4L3.5 20M17.8 4l2.7 16" stroke={monochrome ? "#f8fafc" : "#cbd5e1"} strokeWidth="2.4" strokeLinecap="round" />
    <path d="M12 4.5v3.2M12 10.6v3.2M12 16.6v3.2" stroke={monochrome ? "#f8fafc" : "#fde047"} strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

const RunnerEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="14.5" cy="4.8" r="2.1" fill={monochrome ? "#f8fafc" : "#fcd34d"} />
    <path
      d="M8.5 9.2l4.1-1.3 2.3 2.5 3.6.7M12.6 10.5l-2.3 4.4 3.4 2.4-1.3 3.9M10.3 14.9L6.4 17.8"
      stroke={monochrome ? "#f8fafc" : "#f8fafc"}
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const HomeEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M3.5 11.2L12 4l8.5 7.2V20a1 1 0 0 1-1 1h-5v-5.5h-5V21h-5a1 1 0 0 1-1-1v-8.8Z" fill={monochrome ? "#e2e8f0" : "#fed7aa"} />
    <path d="M2.4 11.8L12 3.5l9.6 8.3" stroke={monochrome ? "#ffffff" : "#f97316"} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const PhoneEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6.4 4.2a1.6 1.6 0 0 1 1.7-.3l2.6 1a1.5 1.5 0 0 1 .9 1.8l-.6 2.1a1.3 1.3 0 0 0 .3 1.3l2.6 2.6a1.3 1.3 0 0 0 1.3.3l2.1-.6a1.5 1.5 0 0 1 1.8.9l1 2.6a1.6 1.6 0 0 1-.3 1.7l-1.5 1.5c-1.1 1.1-2.8 1.5-4.3 1a15.4 15.4 0 0 1-8.8-8.8c-.5-1.5-.1-3.2 1-4.3l.2-.8Z"
      fill={monochrome ? "#e2e8f0" : "#4ade80"}
    />
  </svg>
);

const UserEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="8.2" r="3.8" fill={monochrome ? "#f8fafc" : "#bae6fd"} />
    <path
      d="M4.8 19.6c0-3.4 3.2-5.4 7.2-5.4s7.2 2 7.2 5.4a1.2 1.2 0 0 1-1.2 1.2H6a1.2 1.2 0 0 1-1.2-1.2Z"
      fill={monochrome ? "#f8fafc" : "#60a5fa"}
    />
  </svg>
);

const CoinsEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="9.5" cy="14" r="5.5" fill={monochrome ? "#e2e8f0" : "#facc15"} stroke={monochrome ? "#cbd5e1" : "#d97706"} strokeWidth="1.2" />
    <circle cx="15" cy="9.5" r="5.2" fill={monochrome ? "#ffffff" : "#fde047"} stroke={monochrome ? "#cbd5e1" : "#eab308"} strokeWidth="1.2" />
  </svg>
);

const ShieldEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 2.8l7.5 3.2v5.4c0 5-3.2 8.7-7.5 10.2-4.3-1.5-7.5-5.2-7.5-10.2V6L12 2.8Z" fill={monochrome ? "#cbd5e1" : "#60a5fa"} />
  </svg>
);

const ClockEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="8.6" fill={monochrome ? "#e2e8f0" : "#f8fafc"} stroke={monochrome ? "#cbd5e1" : "#94a3b8"} strokeWidth="1.4" />
    <path d="M12 7.2v5.1l3.5 2" stroke="#1e293b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const HelpEmoji: React.FC<GlyphSvgProps> = ({ size = 20, monochrome }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill={monochrome ? "rgba(255,255,255,0.22)" : "rgba(148,163,184,0.28)"} stroke={monochrome ? "#e2e8f0" : "#cbd5e1"} strokeWidth="1.8" />
    <path d="M9.6 9.3a2.5 2.5 0 0 1 4.7 1.1c0 1.6-2.3 2.1-2.3 3.7M12 17.3h.01" stroke="#f8fafc" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

interface IconSpec {
  Icon: React.ComponentType<GlyphSvgProps>;
  color: string;
  filled?: boolean;
}

/**
 * Curated keyword -> premium emoji map covering ONLY:
 * English, Hindi (Devanagari + Hinglish), Punjabi (Gurmukhi + Romanized),
 * Japanese (Kanji/Kana + Romaji), and Korean (Hangul + Romanized).
 */
const KEYWORD_MAP: Array<[RegExp, IconSpec]> = [
  // Moon & Night
  [
    /^(moon|moonlight|lunar|midnight|night|dark|shadow|shadows|चाँद|चांद|चाँदनी|रात|अंधेरा|chand|chaand|chandni|raat|andhera|shab|ਚੰਨ|ਚੰਦ|ਰਾਤ|chann|chan|月|夜|月光|つき|よる|tsuki|yoru|달|밤|달빛|dal|bam)$/i,
    { Icon: MoonEmoji, color: "#fde68a", filled: true },
  ],
  // Stars & Gold
  [
    /^(star|stars|starlight|supernova|heavens|celestial|gold|golden|तारा|तारे|सितारा|सितारे|सोना|taara|taare|sitara|sitaare|sona|ਤਾਰਾ|ਤਾਰੇ|ਸੋਨਾ|星|星光|ほし|hoshi|별|별빛|byeol)$/i,
    { Icon: StarEmoji, color: "#fcd34d", filled: true },
  ],
  // Morning & Sunrise
  [
    /^(morning|dawn|sunrise|daybreak|सुबह|सवेरा|भोर|subah|savera|ਸਵੇਰ|ਅੰਮ੍ਰਿਤ|朝|朝日|あさ|あさひ|asa|아침|새벽|achim)$/i,
    { Icon: SunriseEmoji, color: "#fde047", filled: true },
  ],
  // Sun & Light
  [
    /^(sun|sunlight|day|shine|bright|light|सूरज|धूप|रौशनी|रोशनी|चमक|suraj|dhoop|roshni|chamak|ਸੂਰਜ|ਧੁੱਪ|ਰੋਸ਼ਨੀ|太陽|光|ひかり|hikari|taiyou|태양|해|빛|taeyang|bit)$/i,
    { Icon: SunEmoji, color: "#fde047", filled: true },
  ],
  // Sky
  [
    /^(sky|heaven|आसमान|गगन|अंबर|aasman|gagan|ਅਸਮਾਨ|空|そら|sora|하늘|haneul)$/i,
    { Icon: SunCloudEmoji, color: "#e2e8f0", filled: true },
  ],
  // Clouds & Dreams
  [
    /^(cloud|clouds|valleys|fog|mist|smoke|dream|dreaming|dreams|बादल|सपना|सपने|ख़्वाब|ख्वाब|baadal|badal|sapna|sapne|khwaab|ਬੱਦਲ|ਸੁਪਨਾ|雲|夢|くも|ゆめ|kumo|yume|구름|꿈|gureum|kkum)$/i,
    { Icon: CloudEmoji, color: "#e2e8f0", filled: true },
  ],
  // Orbit & Universe
  [
    /^(orbit|planet|world|earth|universe|cosmos|space|galaxy|दुनिया|जहां|ब्रह्मांड|duniya|jahaan|ਦੁਨੀਆ|ਜਹਾਨ|宇宙|世界|地球|うちゅう|せかい|sekai|우주|세상|세계|uju|sesang)$/i,
    { Icon: OrbitEmoji, color: "#7dd3fc", filled: true },
  ],
  // Fire & Heat
  [
    /^(fire|fires|flame|flames|burn|burning|heat|ember|alight|आग|जल|जलना|चिंगारी|aag|chingari|ਅੱਗ|agg|火|炎|ひ|ほのお|honoo|불|불꽃|bul)$/i,
    { Icon: FlameEmoji, color: "#fb923c", filled: true },
  ],
  // Rain & Storm
  [
    /^(rain|raining|rainy|storm|बारिश|बरसात|सावन|barish|baarish|barsaat|sawan|ਮੀਂਹ|ਬਰਸਾਤ|meenh|雨|あめ|ame|비|소나기)$/i,
    { Icon: CloudRainEmoji, color: "#bae6fd", filled: true },
  ],
  // Tears & Cry
  [
    /^(tears|tear|cry|crying|drop|drops|dry|आँसू|आंसू|रो|रोना|aansu|ansoo|rona|ਹੰਝੂ|ਰੋਣਾ|hanju|涙|なみだ|namida|눈물|울다|nunmul)$/i,
    { Icon: DropsEmoji, color: "#60a5fa", filled: true },
  ],
  // Waves & Ocean
  [
    /^(wave|waves|ocean|sea|river|water|tide|blue|drift|सागर|समंदर|लहर|पानी|नदी|samandar|sagar|lehar|paani|ਦਰਿਆ|ਪਾਣੀ|ਲਹਿਰ|dariya|海|波|川|水|うみ|なみ|umi|nami|바다|파도|강|물|bada|pado)$/i,
    { Icon: WavesEmoji, color: "#38bdf8", filled: true },
  ],
  // Wind & Fly
  [
    /^(wind|breeze|air|wings|fly|flying|soar|breathe|हवा|पवन|साँस|सांस|hawa|pawan|ਹਵਾ|pawan|風|翼|かぜ|kaze|바람|날개|baram)$/i,
    { Icon: WindEmoji, color: "#bae6fd", filled: true },
  ],
  // Broken Heart
  [
    /^(heartbreak|broken|hurt|pain|दर्द|टूटा|dard|toota|ਦਿਲਟੁੱਟ|ਟੁੱਟਿਆ|失恋|傷|いたみ|상처|아픔|이별)$/i,
    { Icon: BrokenHeartEmoji, color: "#fb7185", filled: true },
  ],
  // Heart & Love
  [
    /^(heart|hearts|love|loved|loving|soul|pulse|heartbeat|feel|दिल|प्यार|इश्क़|इश्क|मोहब्बत|जान|सनम|महबूब|dil|pyaar|pyar|ishq|mohabbat|jaan|sanam|ਦਿਲ|ਪਿਆਰ|ਇਸ਼ਕ|ਮੁਹੱਬਤ|ਜਾਨ|ਸੱਜਣ|ਮਾਹੀ|ਯਾਰ|sajjan|maahi|mahi|yaar|愛|恋|心|ハート|好き|あい|こい|こころ|すき|ai|koi|kokoro|suki|사랑|마음|심장|하트|좋아|sarang|maeum)$/i,
    { Icon: HeartEmoji, color: "#fb7185", filled: true },
  ],
  // Flower & Rose
  [
    /^(flower|flowers|rose|roses|bloom|petal|petals|फूल|गुलाब|कली|खुशबू|phool|gulab|khushboo|ਫੁੱਲ|ਗੁਲਾਬ|phull|花|桜|ばら|はな|さくら|hana|sakura|꽃|벚꽃|장미|kkot)$/i,
    { Icon: RoseEmoji, color: "#fb7185", filled: true },
  ],
  // Eye & Vision
  [
    /^(eye|eyes|see|look|watch|watching|focus|vision|stare|आँख|आंख|आँखें|नज़र|नजर|aankh|aankhein|nazar|ਅੱਖ|ਅੱਖਾਂ|akkh|akhan|目|瞳|ひとみ|hitomi|눈|시선|nun)$/i,
    { Icon: EyeEmoji, color: "#f8fafc", filled: true },
  ],
  // Crown & Royalty
  [
    /^(crown|king|queen|royal|reign|throne|glory|राजा|रानी|ताज|बादशाह|raja|rani|taaj|ਰਾਜਾ|ਰਾਣੀ|ਤਾਜ|ਸਰਦਾਰ|jatt|sardar|王|女王|王冠|おうかん|왕|여왕|왕관)$/i,
    { Icon: CrownEmoji, color: "#facc15", filled: true },
  ],
  // Diamond & Gem
  [
    /^(diamond|diamonds|gem|crystal|pearl|हीरा|मोती|heera|moti|ਹੀਰਾ|ダイヤ|宝石|다이아|보석)$/i,
    { Icon: DiamondEmoji, color: "#38bdf8", filled: true },
  ],
  // Road & Journey
  [
    /^(road|path|trail|highway|way|रास्ता|राह|सफ़र|सफर|मंज़िल|raasta|safar|manzil|ਰਾਹ|ਸਫ਼ਰ|raah|道|みち|旅|michi|길|여행|gil)$/i,
    { Icon: RoadEmoji, color: "#f8fafc", filled: true },
  ],
  // Run & Dance
  [
    /^(run|runs|running|walk|step|steps|dance|dancing|नाच|नाचना|कदम|दौड़|nach|nachna|kadam|ਭੰਗੜਾ|ਨੱਚ|bhangra|dhol|走る|踊る|おどる|달려|춤|춤춰)$/i,
    { Icon: RunnerEmoji, color: "#f8fafc", filled: true },
  ],
  // Home & City
  [
    /^(home|house|room|door|street|avenue|avenues|city|घर|शहर|गाँव|ghar|shehar|ਘਰ|ਪਿੰਡ|ਸ਼ਹਿਰ|pind|家|街|いえ|まち|집|도시|거리)$/i,
    { Icon: HomeEmoji, color: "#fed7aa", filled: true },
  ],
  // Sing & Mic
  [
    /^(sing|singing|गा|गाना|गाओ|gaa|ਗਾ|ਗਾਉਣਾ|歌う|うたう|노래해|부르다)$/i,
    { Icon: MicEmoji, color: "#f8fafc", filled: true },
  ],
  // Loud & Voice
  [
    /^(loud|voice|shout|scream|sound|आवाज़|आवाज|शोर|aawaz|awaz|shor|ਅਵਾਜ਼|ਰੌਲਾ|声|音|こえ|おと|koe|oto|소리|목소리|외쳐)$/i,
    { Icon: SpeakerEmoji, color: "#38bdf8", filled: true },
  ],
  // Hear & Listen
  [
    /^(hear|listen|ear|ears|सुन|सुनो|कान|sun|suno|ਸੁਣ|ਸੁਣੋ|聞く|きく|耳|듣다|들어|귀)$/i,
    { Icon: EarEmoji, color: "#fbbf24", filled: true },
  ],
  // Hand & Touch
  [
    /^(hold|hand|hands|touch|reach|हाथ|थाम|छू|haath|ਹੱਥ|手|て|손|잡아)$/i,
    { Icon: HandEmoji, color: "#fcd34d", filled: true },
  ],
  // Plane & Flight
  [
    /^(plane|airplane|jet|wing|उड़|उड़ान|udaan|ਉਡਾਣ|飛行機|飛ぶ|비행기|날아)$/i,
    { Icon: PlaneEmoji, color: "#f8fafc", filled: true },
  ],
  // Phone & Call
  [
    /^(call|ring|phone|फ़ोन|फोन|पुकार|call|ਫ਼ੋਨ|電話|でんわ|전화|통화)$/i,
    { Icon: PhoneEmoji, color: "#4ade80", filled: true },
  ],
  // You / Person
  [
    /^(you|your|someone|somebody|nobody|everyone|तुम|तू|तेरा|तुम्हारा|आप|tum|tu|tera|ਤੂੰ|ਤੁਸੀਂ|ਤੇਰਾ|君|あなた|きみ|kimi|anata|너|당신|그대|neo)$/i,
    { Icon: UserEmoji, color: "#60a5fa", filled: true },
  ],
  // Music & Melody
  [
    /^(music|song|melody|beat|rhythm|echo|echoes|गीत|संगीत|धुन|ताल|geet|sangeet|dhun|ਤਾਲ਼|ਗੀਤ|ਗਾਣਾ|歌|音楽|うた|おんがく|uta|ongaku|노래|음악|멜로디|리듬|norae|eumak)$/i,
    { Icon: MusicEmoji, color: "#c4b5fd", filled: true },
  ],
  // Coins & Treasure
  [
    /^(coin|coins|money|lucky|rich|treasure|chance|पैसा|खज़ाना|किस्मत|paisa|kismat|ਪੈਸਾ|ਕਿਸਮਤ|お金|宝|돈|행운)$/i,
    { Icon: CoinsEmoji, color: "#fbbf24", filled: true },
  ],
  // Paper & Letter
  [
    /^(paper|letter|page|news|note|notes|write|story|ख़त|खत|चिट्ठी|कहानी|khat|kahani|ਚਿੱਠੀ|ਕਹਾਣੀ|手紙|てがみ|物語|편지|이야기)$/i,
    { Icon: PaperEmoji, color: "#f8fafc", filled: true },
  ],
  // Lightning & Energy
  [
    /^(lightning|electric|thunder|spark|sparks|energy|flash|बिजली|कड़क|bijli|ਬਿਜਲੀ|稲妻|雷|かみなり|번개|천둥|전율)$/i,
    { Icon: LightningEmoji, color: "#fde047", filled: true },
  ],
  // Shield & Safe
  [
    /^(shield|safe|guard|protect|stay|keep|रक्षा|संभाल|महफ़ूज़|ਰੱਖਿਆ|守る|まもる|지켜|보호)$/i,
    { Icon: ShieldEmoji, color: "#93c5fd", filled: true },
  ],
  // Magic & Sparkles
  [
    /^(magic|glow|radiant|shimmer|silver|stillness|जादू|चमकना|नूर|jadu|jaadu|noor|ਜਾਦੂ|ਨੂਰ|魔法|輝き|きらめき|마법|반짝|빛나)$/i,
    { Icon: SparklesEmoji, color: "#f9a8d4", filled: true },
  ],
  // Clock & Time
  [
    /^(time|clock|hour|hours|moment|forever|वक्त|वक़्त|समय|पल|waqt|samay|pal|ਸਮਾਂ|ਵੇਲਾ|ਵਕਤ|時間|時|永遠|じかん|jikan|시간|순간|영원|sigan)$/i,
    { Icon: ClockEmoji, color: "#e2e8f0", filled: true },
  ],
  // Question
  [
    /^(ask|why|wonder|question|क्यों|क्या|kyun|kya|ਕਿਉਂ|ਕੀ|なぜ|どうして|왜|어째서)$/i,
    { Icon: HelpEmoji, color: "#cbd5e1", filled: true },
  ],
];

// Matches letters + combining marks (matras/diacritics) across English, Hindi, Punjabi, Japanese, Korean
const SCRIPT_LETTER_RE = /[^\p{L}\p{M}]/gu;
const NON_ASCII_RE = /[^\x00-\x7F]/;

export function matchKeywordIcon(word: string): IconSpec | null {
  const trimmed = word.trim();
  const clean = trimmed.replace(SCRIPT_LETTER_RE, "");
  const minLen = NON_ASCII_RE.test(clean) ? 1 : 3;
  if (clean.length >= minLen) {
    for (const [pattern, spec] of KEYWORD_MAP) {
      if (pattern.test(clean)) {
        return spec;
      }
    }
  }
  if (trimmed.endsWith("?") && clean.length >= 1) {
    return { Icon: HelpEmoji, color: "#e2e8f0", filled: true };
  }
  return null;
}

const ICON_STYLE_PRESERVE = {
  filter: "none",
};

export function WatermarkIconBackdrop({
  word,
  size = 185,
}: {
  word: string;
  size?: number;
}) {
  const spec = matchKeywordIcon(word);
  if (!spec) {
    return null;
  }
  const { Icon } = spec;
  return (
    <span style={{ ...ICON_STYLE_PRESERVE, color: "#ffffff", display: "inline-flex" }}>
      <Icon size={size} strokeWidth={1.35} fill="#ffffff" monochrome />
    </span>
  );
}

export function KeywordIconBadge({
  word,
  active,
  size = 18,
  invertOnCutout = false,
  monochromeWhite = false,
  disableDropShadow = false,
}: {
  word: string;
  active?: boolean;
  size?: number;
  invertOnCutout?: boolean;
  monochromeWhite?: boolean;
  disableDropShadow?: boolean;
}) {
  const spec = matchKeywordIcon(word);
  if (!spec) {
    return null;
  }
  const { Icon, color, filled } = spec;
  const preserveTint = color === "#fbbf24" || color === "#60a5fa";
  const useMono = monochromeWhite && !preserveTint;
  const resolvedColor = useMono ? "#f8fafc" : color;
  const strokeColor = invertOnCutout && !filled ? "#111827" : resolvedColor;
  return (
    <span
      className={`keyword-badge ${active ? "is-active" : ""}`}
      style={{
        color: strokeColor,
        filter: disableDropShadow
          ? undefined
          : active
            ? "drop-shadow(0 2px 10px rgba(0,0,0,0.45))"
            : "drop-shadow(0 1px 6px rgba(0,0,0,0.35))",
      }}
      aria-hidden="true"
    >
      <Icon
        size={size}
        strokeWidth={2.2}
        fill={filled ? resolvedColor : "none"}
        monochrome={useMono}
      />
    </span>
  );
}
