import React, { useId } from "react";

export interface GlyphSvgProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
  fill?: string;
  monochrome?: boolean;
}

/**
 * Option A — Butter & Silk Pure Solid White 2D Emoji Pack.
 * Soft rounded SF-Symbols-inspired flat 2D silhouettes in pure #ffffff
 * with crisp SVG <mask> negative-space cutouts so icons stay clean over any backdrop.
 */

const MoonEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M17.6 14.9c-1 .4-2.2.6-3.4.6-4.3 0-7.4-3.1-7.4-7.4 0-1.3.3-2.5.8-3.6C5.1 5.7 3.4 8.4 3.4 11.4c0 4.5 3.6 8.1 8.1 8.1 3.2 0 6-1.8 7.3-4.6.2-.4-.7-.2-1.2 0Z"
      fill="#ffffff"
    />
  </svg>
);

const StarEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 3.2l2.45 5.25 5.8.75-4.25 4.05 1.08 5.75L12 16.25 6.92 19l1.08-5.75L3.75 9.2l5.8-.75L12 3.2Z"
      fill="#ffffff"
      stroke="#ffffff"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
  </svg>
);

const SunEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="4.8" fill="#ffffff" />
    <path
      d="M12 3.2v1.8M12 19v1.8M3.2 12H5M19 12h1.8M5.8 5.8l1.25 1.25M16.95 16.95l1.25 1.25M18.2 5.8l-1.25 1.25M7.05 16.95L5.8 18.2"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

const SunriseEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M7.2 14a4.8 4.8 0 0 1 9.6 0H7.2Z" fill="#ffffff" />
    <path
      d="M12 4.6v1.9M6 7.4l1.35 1.35M18 7.4l-1.35 1.35M3.5 14h17M6.5 17.3h11M9.4 20.4h5.2"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

const SunCloudEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`sc-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <path
            d="M8.5 19.3h8.8a3.6 3.6 0 0 0 .65-7.14 4.7 4.7 0 0 0-9.05-.82 3.65 3.65 0 0 0-.4 7.96Z"
            fill="black"
            stroke="black"
            strokeWidth="1.4"
          />
        </mask>
      </defs>
      <g mask={`url(#sc-m-${uid})`}>
        <circle cx="9" cy="8.8" r="3.2" fill="#ffffff" />
        <path
          d="M9 3.2v1.3M4.6 5.1l.95.95M3.2 8.8h1.3M13.4 5.1l-.95.95"
          stroke="#ffffff"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </g>
      <path
        d="M8.5 19.3h8.8a3.6 3.6 0 0 0 .65-7.14 4.7 4.7 0 0 0-9.05-.82 3.65 3.65 0 0 0-.4 7.96Z"
        fill="#ffffff"
      />
    </svg>
  );
};

const CloudEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M7.1 18.8h9.9a4.3 4.3 0 0 0 .8-8.5 5.6 5.6 0 0 0-10.8-1A4.4 4.4 0 0 0 7.1 18.8Z"
      fill="#ffffff"
    />
  </svg>
);

const CloudRainEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M7 14.5h10a3.8 3.8 0 0 0 .7-7.5A5 5 0 0 0 8 6.1a3.9 3.9 0 0 0-1 8.4Z"
      fill="#ffffff"
    />
    <path
      d="M8.6 17.4l-1 2.8M12.5 17.4l-1 2.8M16.4 17.4l-1 2.8"
      stroke="#ffffff"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

const FlameEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`flm-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <path
            d="M12 12.8s2 1.6 2 3.4a2 2 0 0 1-4 0c0-1.8 2-3.4 2-3.4Z"
            fill="black"
          />
        </mask>
      </defs>
      <path
        d="M12.4 3.5c.35 0 5.85 4.4 5.85 10A6.2 6.2 0 0 1 12 20.2a6.2 6.2 0 0 1-6.25-6.7c0-2.7 1.5-4.9 3-6.25.35-.3.9-.05.85.4-.1 1.15.4 2.15 1.2 2.6-.5-2.5.35-5.35 1.6-6.75Z"
        fill="#ffffff"
        mask={`url(#flm-m-${uid})`}
      />
    </svg>
  );
};

const HeartEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 20.2c-.45 0-8-4.9-8-10.8C4 6.3 6.4 4 9.2 4c1.6 0 2.4.85 2.8 1.6.4-.75 1.2-1.6 2.8-1.6C17.6 4 20 6.3 20 9.4c0 5.9-7.55 10.8-8 10.8Z"
      fill="#ffffff"
    />
  </svg>
);

const BrokenHeartEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`bh-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <path
            d="M12 5.4l-1.5 3.6 2.5 2.3-1.7 3.6 1.2 4.6"
            stroke="black"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </mask>
      </defs>
      <path
        d="M12 20.2c-.45 0-8-4.9-8-10.8C4 6.3 6.4 4 9.2 4c1.6 0 2.4.85 2.8 1.6.4-.75 1.2-1.6 2.8-1.6C17.6 4 20 6.3 20 9.4c0 5.9-7.55 10.8-8 10.8Z"
        fill="#ffffff"
        mask={`url(#bh-m-${uid})`}
      />
    </svg>
  );
};

const DropsEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M9.4 4.2S5 9.8 5 13.4a4.4 4.4 0 0 0 8.8 0c0-3.6-4.4-9.2-4.4-9.2Z" fill="#ffffff" />
    <path d="M17.2 10.6s-2.6 3.4-2.6 5.4a2.6 2.6 0 0 0 5.2 0c0-2-2.6-5.4-2.6-5.4Z" fill="#ffffff" />
  </svg>
);

const WavesEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M3.5 7.2c1.7-1.4 3.4-1.4 5.1 0s3.4 1.4 5.1 0 3.4-1.4 5.1 0M3.5 12c1.7-1.4 3.4-1.4 5.1 0s3.4 1.4 5.1 0 3.4-1.4 5.1 0M3.5 16.8c1.7-1.4 3.4-1.4 5.1 0s3.4 1.4 5.1 0 3.4-1.4 5.1 0"
      stroke="#ffffff"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const RoseEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`rs-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <path
            d="M10.2 7.5c0-1 .85-1.8 1.9-1.8 1.15 0 1.9.85 1.9 1.9s-.85 1.9-2 1.9c-1.4 0-2.4-1-2.4-2.4"
            stroke="black"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </mask>
      </defs>
      <path d="M12 13.5v7.3" stroke="#ffffff" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M12 18c-2.5-.2-3.9-1.4-4.2-3.1 2-.2 3.5.7 4.2 3.1Z" fill="#ffffff" />
      <path
        d="M12 3.4c2.7 0 4.9 2 4.9 4.9s-2.1 5.2-4.9 5.2-4.9-2.3-4.9-5.2 2.2-4.9 4.9-4.9Z"
        fill="#ffffff"
        mask={`url(#rs-m-${uid})`}
      />
    </svg>
  );
};

const CrownEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`crn-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <circle cx="12" cy="13.8" r="1.15" fill="black" />
        </mask>
      </defs>
      <path
        d="M3.8 17.4L2.9 8.4l4.8 3.6L12 5.4l4.3 6.6 4.8-3.6-.9 9H3.8Z"
        fill="#ffffff"
        stroke="#ffffff"
        strokeWidth="1"
        strokeLinejoin="round"
        mask={`url(#crn-m-${uid})`}
      />
      <rect x="4" y="18.6" width="16" height="2" rx="1" fill="#ffffff" />
    </svg>
  );
};

const SparklesEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M11 3.2l1.55 4.65 4.65 1.55-4.65 1.55L11 15.6l-1.55-4.65L4.8 9.4l4.65-1.55L11 3.2Z" fill="#ffffff" />
    <path d="M18.2 13.8l.8 2.3 2.3.8-2.3.8-.8 2.3-.8-2.3-2.3-.8 2.3-.8.8-2.3Z" fill="#ffffff" />
  </svg>
);

const LightningEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M13.4 2.8L5.2 13.3h5.9l-1.1 7.9 8.8-10.9h-6l.6-7.5Z"
      fill="#ffffff"
      stroke="#ffffff"
      strokeWidth="0.9"
      strokeLinejoin="round"
    />
  </svg>
);

const MusicEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M9.8 16.8V6.8c0-.7.45-1.3 1.15-1.45l6.75-1.5c.9-.2 1.75.5 1.75 1.4v9.5"
      stroke="#ffffff"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <ellipse cx="7.4" cy="17.2" rx="3" ry="2.3" transform="rotate(-14 7.4 17.2)" fill="#ffffff" />
    <ellipse cx="17" cy="15.2" rx="3" ry="2.3" transform="rotate(-14 17 15.2)" fill="#ffffff" />
  </svg>
);

const DiamondEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`dia-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <path d="M3.2 9.6h17.6M8.6 4.8l3.4 15 3.4-15" stroke="black" strokeWidth="1.2" />
        </mask>
      </defs>
      <path
        d="M6.8 4.8h10.4l3.6 4.8L12 19.8 3.2 9.6l3.6-4.8Z"
        fill="#ffffff"
        stroke="#ffffff"
        strokeWidth="0.9"
        strokeLinejoin="round"
        mask={`url(#dia-m-${uid})`}
      />
    </svg>
  );
};

const OrbitEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="4.4" fill="#ffffff" />
    <ellipse
      cx="12"
      cy="12"
      rx="9.5"
      ry="3.5"
      transform="rotate(-24 12 12)"
      stroke="#ffffff"
      strokeWidth="1.7"
    />
  </svg>
);

const WindEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M3.5 9.2h11.3a2.4 2.4 0 1 0-2.4-2.4M3.5 13.4h14.6a2.3 2.3 0 1 1-2.3 2.3M3.5 17.5h7.8"
      stroke="#ffffff"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
  </svg>
);

const EyeEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`eye-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <circle cx="12" cy="12" r="3.4" fill="black" />
        </mask>
      </defs>
      <path
        d="M2.6 12S6.3 6 12 6s9.4 6 9.4 6-3.7 6-9.4 6-9.4-6-9.4-6Z"
        fill="#ffffff"
        mask={`url(#eye-m-${uid})`}
      />
      <circle cx="12" cy="12" r="1.6" fill="#ffffff" />
    </svg>
  );
};

const MicEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="8.8" y="2.8" width="6.4" height="10.8" rx="3.2" fill="#ffffff" />
    <path
      d="M5.6 11.4a6.4 6.4 0 0 0 12.8 0M12 17.8v3.4M9 21.2h6"
      stroke="#ffffff"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

const SpeakerEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M3.8 9.6h4l5.4-4.2v13.2l-5.4-4.2h-4V9.6Z" fill="#ffffff" stroke="#ffffff" strokeWidth="1" strokeLinejoin="round" />
    <path
      d="M16.4 8.8a4.8 4.8 0 0 1 0 6.4M18.9 6.3a8.2 8.2 0 0 1 0 11.4"
      stroke="#ffffff"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

const EarEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`ear-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <path
            d="M10.6 10.6c0-1.8 1.3-3 2.9-3 1.5 0 2.5 1 2.5 2.4 0 1.3-1.2 2-2 2.8"
            stroke="black"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </mask>
      </defs>
      <path
        d="M7.4 10.2C7.4 6.6 10.1 4 13.5 4c3.2 0 5.5 2.3 5.5 5.4 0 2.4-1.3 3.8-2.7 5-1 1-1.5 1.8-1.6 2.9-.1 1.5-1.2 2.6-2.7 2.6-1.6 0-2.9-1.3-2.9-3"
        fill="#ffffff"
        mask={`url(#ear-m-${uid})`}
      />
    </svg>
  );
};

const HandEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6.8 11V5.6a1.2 1.2 0 1 1 2.4 0V11V4.2a1.2 1.2 0 1 1 2.4 0V11V4.6a1.2 1.2 0 1 1 2.4 0V11V6.5a1.2 1.2 0 1 1 2.4 0v6.7l1.9-1.7a1.3 1.3 0 0 1 1.8 1.9l-3.6 4.7a5.4 5.4 0 0 1-4.3 2.1h-1.8a5.4 5.4 0 0 1-5.4-5.4V11a1.2 1.2 0 1 1 1.8 0Z"
      fill="#ffffff"
    />
  </svg>
);

const PaperEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`pap-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <path
            d="M7.5 8.5h9M7.5 12h9M7.5 15.5h6"
            stroke="black"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </mask>
      </defs>
      <rect x="4" y="4.5" width="16" height="15" rx="2.8" fill="#ffffff" mask={`url(#pap-m-${uid})`} />
    </svg>
  );
};

const PlaneEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M21 4.4a1.2 1.2 0 0 0-1.6-.3L4.2 11.9a1 1 0 0 0 .1 1.8l4.7 1.8 2.1 4.5a1 1 0 0 0 1.8-.1l1.9-4.2 3.9 2.5a1 1 0 0 0 1.6-.7l1.3-11.6a1.2 1.2 0 0 0-.6-1.5Z"
      fill="#ffffff"
    />
  </svg>
);

const RoadEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6.4 4.2L3.8 19.8M17.6 4.2l2.6 15.6" stroke="#ffffff" strokeWidth="2.1" strokeLinecap="round" />
    <path d="M12 4.8v2.8M12 10.6v2.8M12 16.4v2.8" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const RunnerEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="14.4" cy="4.8" r="2.1" fill="#ffffff" />
    <path
      d="M8.5 9.2l4.1-1.3 2.3 2.5 3.6.7M12.6 10.5l-2.3 4.4 3.4 2.4-1.3 3.9M10.3 14.9L6.4 17.8"
      stroke="#ffffff"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const HomeEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`hm-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <rect x="9.8" y="14.2" width="4.4" height="6.8" rx="1" fill="black" />
        </mask>
      </defs>
      <path
        d="M3.8 11.2L12 4.2l8.2 7V19a1.5 1.5 0 0 1-1.5 1.5H5.3A1.5 1.5 0 0 1 3.8 19v-7.8Z"
        fill="#ffffff"
        mask={`url(#hm-m-${uid})`}
      />
      <path d="M2.6 11.6L12 3.6l9.4 8" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

const PhoneEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6.4 4.2a1.6 1.6 0 0 1 1.7-.3l2.6 1a1.5 1.5 0 0 1 .9 1.8l-.6 2.1a1.3 1.3 0 0 0 .3 1.3l2.6 2.6a1.3 1.3 0 0 0 1.3.3l2.1-.6a1.5 1.5 0 0 1 1.8.9l1 2.6a1.6 1.6 0 0 1-.3 1.7l-1.5 1.5c-1.1 1.1-2.8 1.5-4.3 1a15.4 15.4 0 0 1-8.8-8.8c-.5-1.5-.1-3.2 1-4.3l.2-.8Z"
      fill="#ffffff"
    />
  </svg>
);

const UserEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="7.8" r="3.75" fill="#ffffff" />
    <path
      d="M4.8 18.2c0-3.1 3.1-5 7.2-5s7.2 1.9 7.2 5c0 1.35-1.15 2.25-2.65 2.25H7.45c-1.5 0-2.65-.9-2.65-2.25Z"
      fill="#ffffff"
    />
  </svg>
);

const CoinsEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`cn-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <ellipse cx="10.2" cy="8.5" rx="5.5" ry="2.3" stroke="black" strokeWidth="1.2" fill="none" />
          <path d="M4.7 11.4c0 1.25 2.45 2.3 5.5 2.3s5.5-1.05 5.5-2.3" stroke="black" strokeWidth="1.2" />
          <path d="M4.7 15.1c0 1.25 2.45 2.3 5.5 2.3s5.5-1.05 5.5-2.3" stroke="black" strokeWidth="1.2" />
        </mask>
      </defs>
      <g mask={`url(#cn-m-${uid})`}>
        <ellipse cx="10.2" cy="8.5" rx="5.5" ry="2.3" fill="#ffffff" />
        <path d="M4.7 11.4c0 1.25 2.45 2.3 5.5 2.3s5.5-1.05 5.5-2.3v1.8c0 1.25-2.45 2.3-5.5 2.3s-5.5-1.05-5.5-2.3v-1.8Z" fill="#ffffff" />
        <path d="M4.7 15.1c0 1.25 2.45 2.3 5.5 2.3s5.5-1.05 5.5-2.3v1.8c0 1.25-2.45 2.3-5.5 2.3s-5.5-1.05-5.5-2.3v-1.8Z" fill="#ffffff" />
      </g>
      <ellipse cx="16.2" cy="15.5" rx="4.2" ry="1.9" fill="#ffffff" />
      <path d="M12 17.6c0 1 1.9 1.9 4.2 1.9s4.2-.9 4.2-1.9v1.5c0 1-1.9 1.9-4.2 1.9s-4.2-.9-4.2-1.9v-1.5Z" fill="#ffffff" />
    </svg>
  );
};

const ShieldEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 3.2l7.2 3v5.2c0 4.8-3.1 8.3-7.2 9.8-4.1-1.5-7.2-5-7.2-9.8V6.2l7.2-3Z"
      fill="#ffffff"
    />
  </svg>
);

const ClockEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`clk-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <path d="M12 7.2v5l3.4 2" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </mask>
      </defs>
      <circle cx="12" cy="12" r="8.6" fill="#ffffff" mask={`url(#clk-m-${uid})`} />
    </svg>
  );
};

const HelpEmoji: React.FC<GlyphSvgProps> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={`hlp-m-${uid}`}>
          <rect width="24" height="24" fill="white" />
          <path d="M9.7 9.4a2.4 2.4 0 0 1 4.6 1c0 1.5-2.3 2-2.3 3.5M12 17.1h.01" stroke="black" strokeWidth="2" strokeLinecap="round" />
        </mask>
      </defs>
      <circle cx="12" cy="12" r="8.8" fill="#ffffff" mask={`url(#hlp-m-${uid})`} />
    </svg>
  );
};

interface IconSpec {
  Icon: React.ComponentType<GlyphSvgProps>;
  color: string;
  filled?: boolean;
}

/**
 * Curated keyword -> 2D pure white emoji map covering ONLY:
 * English, Hindi (Devanagari + Hinglish), Punjabi (Gurmukhi + Romanized),
 * Japanese (Kanji/Kana + Romaji), and Korean (Hangul + Romanized).
 */
const KEYWORD_MAP: Array<[RegExp, IconSpec]> = [
  // Moon & Night
  [
    /^(moon|moonlight|lunar|midnight|night|dark|shadow|shadows|चाँद|चांद|चाँदनी|रात|अंधेरा|chand|chaand|chandni|raat|andhera|shab|ਚੰਨ|ਚੰਦ|ਰਾਤ|chann|chan|月|夜|月光|つき|よる|tsuki|yoru|달|밤|달빛|dal|bam)$/i,
    { Icon: MoonEmoji, color: "#ffffff", filled: true },
  ],
  // Stars & Gold
  [
    /^(star|stars|starlight|supernova|heavens|celestial|gold|golden|तारा|तारे|सितारा|सितारे|सोना|taara|taare|sitara|sitaare|sona|ਤਾਰਾ|ਤਾਰੇ|ਸੋਨਾ|星|星光|ほし|hoshi|별|별빛|byeol)$/i,
    { Icon: StarEmoji, color: "#ffffff", filled: true },
  ],
  // Morning & Sunrise
  [
    /^(morning|dawn|sunrise|daybreak|सुबह|सवेरा|भोर|subah|savera|ਸਵੇਰ|ਅੰਮ੍ਰਿਤ|朝|朝日|あさ|あさひ|asa|아침|새벽|achim)$/i,
    { Icon: SunriseEmoji, color: "#ffffff", filled: true },
  ],
  // Sun & Light
  [
    /^(sun|sunlight|day|shine|bright|light|सूरज|धूप|रौशनी|रोशनी|चमक|suraj|dhoop|roshni|chamak|ਸੂਰਜ|ਧੁੱਪ|ਰੋਸ਼ਨੀ|太陽|光|ひかり|hikari|taiyou|태양|해|빛|taeyang|bit)$/i,
    { Icon: SunEmoji, color: "#ffffff", filled: true },
  ],
  // Sky
  [
    /^(sky|heaven|आसमान|गगन|अंबर|aasman|gagan|ਅਸਮਾਨ|空|そら|sora|하늘|haneul)$/i,
    { Icon: SunCloudEmoji, color: "#ffffff", filled: true },
  ],
  // Clouds & Dreams
  [
    /^(cloud|clouds|valleys|fog|mist|smoke|dream|dreaming|dreams|बादल|सपना|सपने|ख़्वाब|ख्वाब|baadal|badal|sapna|sapne|khwaab|ਬੱਦਲ|ਸੁਪਨਾ|雲|夢|くも|ゆめ|kumo|yume|구름|꿈|gureum|kkum)$/i,
    { Icon: CloudEmoji, color: "#ffffff", filled: true },
  ],
  // Orbit & Universe
  [
    /^(orbit|planet|world|earth|universe|cosmos|space|galaxy|दुनिया|जहां|ब्रह्मांड|duniya|jahaan|ਦੁਨੀਆ|ਜਹਾਨ|宇宙|世界|地球|うちゅう|せかい|sekai|우주|세상|세계|uju|sesang)$/i,
    { Icon: OrbitEmoji, color: "#ffffff", filled: true },
  ],
  // Fire & Heat
  [
    /^(fire|fires|flame|flames|burn|burning|heat|ember|alight|आग|जल|जलना|चिंगारी|aag|chingari|ਅੱਗ|agg|火|炎|ひ|ほのお|honoo|불|불꽃|bul)$/i,
    { Icon: FlameEmoji, color: "#ffffff", filled: true },
  ],
  // Rain & Storm
  [
    /^(rain|raining|rainy|storm|बारिश|बरसात|सावन|barish|baarish|barsaat|sawan|ਮੀਂਹ|ਬਰਸਾਤ|meenh|雨|あめ|ame|비|소나기)$/i,
    { Icon: CloudRainEmoji, color: "#ffffff", filled: true },
  ],
  // Tears & Cry
  [
    /^(tears|tear|cry|crying|drop|drops|dry|आँसू|आंसू|रो|रोना|aansu|ansoo|rona|ਹੰਝੂ|ਰੋਣਾ|hanju|涙|なみだ|namida|눈물|울다|nunmul)$/i,
    { Icon: DropsEmoji, color: "#ffffff", filled: true },
  ],
  // Waves & Ocean
  [
    /^(wave|waves|ocean|sea|river|water|tide|blue|drift|सागर|समंदर|लहर|पानी|नदी|samandar|sagar|lehar|paani|ਦਰਿਆ|ਪਾਣੀ|ਲਹਿਰ|dariya|海|波|川|水|うみ|なみ|umi|nami|바다|파도|강|물|bada|pado)$/i,
    { Icon: WavesEmoji, color: "#ffffff", filled: true },
  ],
  // Wind & Fly
  [
    /^(wind|breeze|air|wings|fly|flying|soar|breathe|हवा|पवन|साँस|सांस|hawa|pawan|ਹਵਾ|pawan|風|翼|かぜ|kaze|바람|날개|baram)$/i,
    { Icon: WindEmoji, color: "#ffffff", filled: true },
  ],
  // Broken Heart
  [
    /^(heartbreak|broken|hurt|pain|दर्द|टूटा|dard|toota|ਦਿਲਟੁੱਟ|ਟੁੱਟਿਆ|失恋|傷|いたみ|상처|아픔|이별)$/i,
    { Icon: BrokenHeartEmoji, color: "#ffffff", filled: true },
  ],
  // Heart & Love
  [
    /^(heart|hearts|love|loved|loving|soul|pulse|heartbeat|feel|दिल|प्यार|इश्क़|इश्क|मोहब्बत|जान|सनम|महबूब|dil|pyaar|pyar|ishq|mohabbat|jaan|sanam|ਦਿਲ|ਪਿਆਰ|ਇਸ਼ਕ|ਮੁਹੱਬਤ|ਜਾਨ|ਸੱਜਣ|ਮਾਹੀ|ਯਾਰ|sajjan|maahi|mahi|yaar|愛|恋|心|ハート|好き|あい|こい|こころ|すき|ai|koi|kokoro|suki|사랑|마음|심장|하트|좋아|sarang|maeum)$/i,
    { Icon: HeartEmoji, color: "#ffffff", filled: true },
  ],
  // Flower & Rose
  [
    /^(flower|flowers|rose|roses|bloom|petal|petals|फूल|गुलाब|कली|खुशबू|phool|gulab|khushboo|ਫੁੱਲ|ਗੁਲਾਬ|phull|花|桜|ばら|はな|さくら|hana|sakura|꽃|벚꽃|장미|kkot)$/i,
    { Icon: RoseEmoji, color: "#ffffff", filled: true },
  ],
  // Eye & Vision
  [
    /^(eye|eyes|see|look|watch|watching|focus|vision|stare|आँख|आंख|आँखें|नज़र|नजर|aankh|aankhein|nazar|ਅੱਖ|ਅੱਖਾਂ|akkh|akhan|目|瞳|ひとみ|hitomi|눈|시선|nun)$/i,
    { Icon: EyeEmoji, color: "#ffffff", filled: true },
  ],
  // Crown & Royalty
  [
    /^(crown|king|queen|royal|reign|throne|glory|राजा|रानी|ताज|बादशाह|raja|rani|taaj|ਰਾਜਾ|ਰਾਣੀ|ਤਾਜ|ਸਰਦਾਰ|jatt|sardar|王|女王|王冠|おうかん|왕|여왕|왕관)$/i,
    { Icon: CrownEmoji, color: "#ffffff", filled: true },
  ],
  // Diamond & Gem
  [
    /^(diamond|diamonds|gem|crystal|pearl|हीरा|मोती|heera|moti|ਹੀਰਾ|ダイヤ|宝石|다이아|보석)$/i,
    { Icon: DiamondEmoji, color: "#ffffff", filled: true },
  ],
  // Road & Journey
  [
    /^(road|path|trail|highway|way|रास्ता|राह|सफ़र|सफर|मंज़िल|raasta|safar|manzil|ਰਾਹ|ਸਫ਼ਰ|raah|道|みち|旅|michi|길|여행|gil)$/i,
    { Icon: RoadEmoji, color: "#ffffff", filled: true },
  ],
  // Run & Dance
  [
    /^(run|runs|running|walk|step|steps|dance|dancing|नाच|नाचना|कदम|दौड़|nach|nachna|kadam|ਭੰਗੜਾ|ਨੱਚ|bhangra|dhol|走る|踊る|おどる|달려|춤|춤춰)$/i,
    { Icon: RunnerEmoji, color: "#ffffff", filled: true },
  ],
  // Home & City
  [
    /^(home|house|room|door|street|avenue|avenues|city|घर|शहर|गाँव|ghar|shehar|ਘਰ|ਪਿੰਡ|ਸ਼ਹਿਰ|pind|家|街|いえ|まち|집|도시|거리)$/i,
    { Icon: HomeEmoji, color: "#ffffff", filled: true },
  ],
  // Sing & Mic
  [
    /^(sing|singing|गा|गाना|गाओ|gaa|ਗਾ|ਗਾਉਣਾ|歌う|うたう|노래해|부르다)$/i,
    { Icon: MicEmoji, color: "#ffffff", filled: true },
  ],
  // Loud & Voice
  [
    /^(loud|voice|shout|scream|sound|आवाज़|आवाज|शोर|aawaz|awaz|shor|ਅਵਾਜ਼|ਰੌਲਾ|声|音|こえ|おと|koe|oto|소리|목소리|외쳐)$/i,
    { Icon: SpeakerEmoji, color: "#ffffff", filled: true },
  ],
  // Hear & Listen
  [
    /^(hear|listen|ear|ears|सुन|सुनो|कान|sun|suno|ਸੁਣ|ਸੁਣੋ|聞く|きく|耳|듣다|들어|귀)$/i,
    { Icon: EarEmoji, color: "#ffffff", filled: true },
  ],
  // Hand & Touch
  [
    /^(hold|hand|hands|touch|reach|हाथ|थाम|छू|haath|ਹੱਥ|手|て|손|잡아)$/i,
    { Icon: HandEmoji, color: "#ffffff", filled: true },
  ],
  // Plane & Flight
  [
    /^(plane|airplane|jet|wing|उड़|उड़ान|udaan|ਉਡਾਣ|飛行機|飛ぶ|비행기|날아)$/i,
    { Icon: PlaneEmoji, color: "#ffffff", filled: true },
  ],
  // Phone & Call
  [
    /^(call|ring|phone|फ़ोन|फोन|पुकार|call|ਫ਼ੋਨ|電話|でんわ|전화|통화)$/i,
    { Icon: PhoneEmoji, color: "#ffffff", filled: true },
  ],
  // You / Person
  [
    /^(you|your|someone|somebody|nobody|everyone|तुम|तू|तेरा|तुम्हारा|आप|tum|tu|tera|ਤੂੰ|ਤੁਸੀਂ|ਤੇਰਾ|君|あなた|きみ|kimi|anata|너|당신|그대|neo)$/i,
    { Icon: UserEmoji, color: "#ffffff", filled: true },
  ],
  // Music & Melody
  [
    /^(music|song|melody|beat|rhythm|echo|echoes|गीत|संगीत|धुन|ताल|geet|sangeet|dhun|ਤਾਲ਼|ਗੀਤ|ਗਾਣਾ|歌|音楽|うた|おんがく|uta|ongaku|노래|음악|멜로디|리듬|norae|eumak)$/i,
    { Icon: MusicEmoji, color: "#ffffff", filled: true },
  ],
  // Coins & Treasure
  [
    /^(coin|coins|money|lucky|rich|treasure|chance|पैसा|खज़ाना|किस्मत|paisa|kismat|ਪੈਸਾ|ਕਿਸਮਤ|お金|宝|돈|행운)$/i,
    { Icon: CoinsEmoji, color: "#ffffff", filled: true },
  ],
  // Paper & Letter
  [
    /^(paper|letter|page|news|note|notes|write|story|ख़त|खत|चिट्ठी|कहानी|khat|kahani|ਚਿੱਠੀ|ਕਹਾਣੀ|手紙|てがみ|物語|편지|이야기)$/i,
    { Icon: PaperEmoji, color: "#ffffff", filled: true },
  ],
  // Lightning & Energy
  [
    /^(lightning|electric|thunder|spark|sparks|energy|flash|बिजली|कड़क|bijli|ਬਿਜਲੀ|稲妻|雷|かみなり|번개|천둥|전율)$/i,
    { Icon: LightningEmoji, color: "#ffffff", filled: true },
  ],
  // Shield & Safe
  [
    /^(shield|safe|guard|protect|stay|keep|रक्षा|संभाल|महफ़ूज़|ਰੱਖਿਆ|守る|まもる|지켜|보호)$/i,
    { Icon: ShieldEmoji, color: "#ffffff", filled: true },
  ],
  // Magic & Sparkles
  [
    /^(magic|glow|radiant|shimmer|silver|stillness|जादू|चमकना|नूर|jadu|jaadu|noor|ਜਾਦੂ|ਨੂਰ|魔法|輝き|きらめき|마법|반짝|빛나)$/i,
    { Icon: SparklesEmoji, color: "#ffffff", filled: true },
  ],
  // Clock & Time
  [
    /^(time|clock|hour|hours|moment|forever|वक्त|वक़्त|समय|पल|waqt|samay|pal|ਸਮਾਂ|ਵੇਲਾ|ਵਕਤ|時間|時|永遠|じかん|jikan|시간|순간|영원|sigan)$/i,
    { Icon: ClockEmoji, color: "#ffffff", filled: true },
  ],
  // Question
  [
    /^(ask|why|wonder|question|क्यों|क्या|kyun|kya|ਕਿਉਂ|ਕੀ|なぜ|どうして|왜|어째서)$/i,
    { Icon: HelpEmoji, color: "#ffffff", filled: true },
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
    return { Icon: HelpEmoji, color: "#ffffff", filled: true };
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
  const { Icon, filled } = spec;
  const resolvedColor = invertOnCutout && !filled ? "#111827" : "#ffffff";
  return (
    <span
      className={`keyword-badge ${active ? "is-active" : ""}`}
      style={{
        color: resolvedColor,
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
        fill={resolvedColor}
        monochrome
      />
    </span>
  );
}
