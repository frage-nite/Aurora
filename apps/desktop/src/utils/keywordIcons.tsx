import React from "react";
import {
  Coins,
  Crown,
  Eye,
  HelpCircle,
  Home,
  Music,
  Orbit,
  Shield,
  Sparkles,
  Wind,
  Zap,
} from "lucide-react";

export interface GlyphSvgProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
  fill?: string;
}

const SolidMicIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="9" y="2.5" width="6" height="11" rx="3" fill={fill} />
    <path
      d="M5.5 11.5a6.5 6.5 0 0 0 13 0"
      stroke={fill}
      strokeWidth="2.3"
      strokeLinecap="round"
    />
    <path
      d="M12 18v3.5M9 21.5h6"
      stroke={fill}
      strokeWidth="2.3"
      strokeLinecap="round"
    />
  </svg>
);

const SolidSpeakerIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M3.5 9.5h4.2l5.8-4.5v14l-5.8-4.5H3.5z" fill={fill} />
    <path
      d="M16.5 8.8a4.8 4.8 0 0 1 0 6.4M19 6.3a8.2 8.2 0 0 1 0 11.4"
      stroke={fill}
      strokeWidth="2.3"
      strokeLinecap="round"
    />
  </svg>
);

const SolidMoonIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M15.6 3.5a8.8 8.8 0 1 0 4.9 15.2A8.6 8.6 0 0 1 15.6 3.5Z"
      fill={fill}
    />
  </svg>
);

const SolidEarIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "#fbbf24" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M7.2 10.2C7.2 6.5 10 3.8 13.5 3.8c3.3 0 5.7 2.4 5.7 5.6 0 2.5-1.4 3.9-2.8 5.1-1.1 1-1.6 1.8-1.7 3-.1 1.6-1.3 2.7-2.8 2.7-1.7 0-3-1.3-3-3.1"
      fill={fill}
    />
    <path
      d="M10.5 10.5c0-1.9 1.4-3.2 3.1-3.2 1.6 0 2.6 1.1 2.6 2.5 0 1.4-1.3 2.1-2.1 2.9"
      stroke={fill === "#ffffff" ? "rgba(0, 0, 0, 0.14)" : "#92400e"}
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

const SolidHandIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6.8 11V5.6a1.2 1.2 0 1 1 2.4 0V11V4.2a1.2 1.2 0 1 1 2.4 0V11V4.6a1.2 1.2 0 1 1 2.4 0V11V6.5a1.2 1.2 0 1 1 2.4 0v6.7l1.9-1.7a1.3 1.3 0 0 1 1.8 1.9l-3.6 4.7a5.4 5.4 0 0 1-4.3 2.1h-1.8a5.4 5.4 0 0 1-5.4-5.4V11a1.2 1.2 0 1 1 1.8 0Z"
      fill={fill}
    />
  </svg>
);

const SolidHeartIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 20.6S4.2 15.6 4.2 9.4A4.6 4.6 0 0 1 12 6.2a4.6 4.6 0 0 1 7.8 3.2c0 6.2-7.8 11.2-7.8 11.2Z"
      fill={fill}
    />
  </svg>
);

const SolidPaperIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.4" fill={fill} />
    <rect x="6.2" y="7.5" width="5.2" height="4.4" rx="0.8" fill="#18202c" />
    <path
      d="M13.3 8.3h4.5M13.3 11.3h4.5M6.2 14.5h11.6M6.2 16.9h8.2"
      stroke="#18202c"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
  </svg>
);

const SolidPlaneIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M21.4 4.2a1.3 1.3 0 0 0-1.7-.3l-15.6 8a1 1 0 0 0 .1 1.8l4.9 1.9 2.2 4.7a1 1 0 0 0 1.8-.1l2-4.4 4.1 2.6a1.1 1.1 0 0 0 1.7-.7l1.3-12a1.3 1.3 0 0 0-.8-1.5Z"
      fill={fill}
    />
  </svg>
);

const SolidRoadIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6.2 4L3.5 20M17.8 4l2.7 16"
      stroke={fill}
      strokeWidth="2.4"
      strokeLinecap="round"
    />
    <path
      d="M12 4.5v3.2M12 10.6v3.2M12 16.6v3.2"
      stroke={fill}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const SolidRunnerIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="14.5" cy="4.8" r="2.1" fill={fill} />
    <path
      d="M8.5 9.2l4.1-1.3 2.3 2.5 3.6.7M12.6 10.5l-2.3 4.4 3.4 2.4-1.3 3.9M10.3 14.9L6.4 17.8"
      stroke={fill}
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const SolidDropsIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "#60a5fa" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M9.5 4.2S5 10 5 13.5a4.5 4.5 0 0 0 9 0C14 10 9.5 4.2 9.5 4.2Z"
      fill={fill}
    />
    <path
      d="M17.2 10.5s-2.6 3.5-2.6 5.6a2.6 2.6 0 0 0 5.2 0c0-2.1-2.6-5.6-2.6-5.6Z"
      fill={fill}
    />
  </svg>
);

const SolidStarIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 2.8l2.7 5.7 6.3.8-4.6 4.4 1.2 6.3L12 16.9 6.4 20l1.2-6.3L3 9.3l6.3-.8Z"
      fill={fill}
      stroke={fill}
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
  </svg>
);

const SolidWavesIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M3 7c1.8-1.5 3.6-1.5 5.4 0s3.6 1.5 5.4 0 3.6-1.5 5.4 0M3 12.2c1.8-1.5 3.6-1.5 5.4 0s3.6 1.5 5.4 0 3.6-1.5 5.4 0M3 17.4c1.8-1.5 3.6-1.5 5.4 0s3.6 1.5 5.4 0 3.6-1.5 5.4 0"
      stroke={fill}
      strokeWidth="2.4"
      strokeLinecap="round"
    />
  </svg>
);

const SolidFlameIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12.6 2.6c.4 3.2-1.8 5.2-3.4 6.9-1.8 1.9-3 3.9-3 6.2A6.2 6.2 0 0 0 12.4 22a6.4 6.4 0 0 0 6.4-6.5c0-3.3-1.8-5.7-3.4-7.6-.7 1.3-1.8 1.9-2.8 2 .8-2.2.8-4.7 0-7.3Z"
      fill={fill}
    />
  </svg>
);

const SolidCloudIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M7.2 18.8h9.8a4.3 4.3 0 0 0 .8-8.5 5.6 5.6 0 0 0-10.8-1A4.4 4.4 0 0 0 7.2 18.8Z"
      fill={fill}
    />
  </svg>
);

const SolidCloudRainIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M7 14.8h10a3.8 3.8 0 0 0 .7-7.5A5 5 0 0 0 8 6.4a3.9 3.9 0 0 0-1 8.4Z"
      fill={fill}
    />
    <path
      d="M8.5 17.5l-1 2.8M12.5 17.5l-1 2.8M16.5 17.5l-1 2.8"
      stroke={fill}
      strokeWidth="2.1"
      strokeLinecap="round"
    />
  </svg>
);

const SolidSunIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="4.8" fill={fill} />
    <path
      d="M12 2.4v2.6M12 19v2.6M2.4 12H5M19 12h2.6M5.2 5.2l1.85 1.85M16.95 16.95l1.85 1.85M18.8 5.2l-1.85 1.85M7.05 16.95L5.2 18.8"
      stroke={fill}
      strokeWidth="2.3"
      strokeLinecap="round"
    />
  </svg>
);

const SolidSunriseIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M7.2 13.5a4.8 4.8 0 0 1 9.6 0Z" fill={fill} />
    <path
      d="M12 4.6v2.2M6.2 7.2l1.55 1.55M17.8 7.2l-1.55 1.55M3.5 13.5h17M6.5 16.9h11M9.4 20.1h5.2"
      stroke={fill}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const SolidSunCloudIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="9.2" cy="9.2" r="3.2" fill={fill} />
    <path
      d="M9.2 3.3v1.5M4.6 5.2l1.05 1.05M3.2 9.2h1.5M13.3 5.2l-1.05 1.05M5.1 12.9l-.95.95"
      stroke={fill}
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M8.6 19.2h8.6a3.6 3.6 0 0 0 .65-7.14 4.7 4.7 0 0 0-9.02-.82 3.65 3.65 0 0 0-.23 7.96Z"
      fill={fill}
    />
  </svg>
);

const SolidPhoneIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6.4 4.2a1.6 1.6 0 0 1 1.7-.3l2.6 1a1.5 1.5 0 0 1 .9 1.8l-.6 2.1a1.3 1.3 0 0 0 .3 1.3l2.6 2.6a1.3 1.3 0 0 0 1.3.3l2.1-.6a1.5 1.5 0 0 1 1.8.9l1 2.6a1.6 1.6 0 0 1-.3 1.7l-1.5 1.5c-1.1 1.1-2.8 1.5-4.3 1a15.4 15.4 0 0 1-8.8-8.8c-.5-1.5-.1-3.2 1-4.3l.2-.8Z"
      fill={fill}
    />
  </svg>
);

const SolidUserIcon: React.FC<GlyphSvgProps> = ({ size = 20, fill = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="8.2" r="3.8" fill={fill} />
    <path
      d="M4.8 19.6c0-3.4 3.2-5.4 7.2-5.4s7.2 2 7.2 5.4a1.2 1.2 0 0 1-1.2 1.2H6a1.2 1.2 0 0 1-1.2-1.2Z"
      fill={fill}
    />
  </svg>
);

interface IconSpec {
  Icon: React.ComponentType<GlyphSvgProps>;
  color: string;
  filled?: boolean;
}

const KEYWORD_MAP: Array<[RegExp, IconSpec]> = [
  [/^(moon|moonlight|lunar|midnight|night|dark|shadow|shadows)$/i, { Icon: SolidMoonIcon, color: "#fde68a", filled: true }],
  [/^(star|stars|starlight|supernova|galaxy|heavens|celestial|gold|golden)$/i, { Icon: SolidStarIcon, color: "#fcd34d", filled: true }],
  [/^(morning|dawn|sunrise|daybreak)$/i, { Icon: SolidSunriseIcon, color: "#fde047", filled: true }],
  [/^(sun|sunlight|day|shine|bright|light)$/i, { Icon: SolidSunIcon, color: "#fde047", filled: true }],
  [/^(sky|heavens)$/i, { Icon: SolidSunCloudIcon, color: "#e2e8f0", filled: true }],
  [/^(cloud|clouds|valleys|fog|mist|smoke|dream|dreaming)$/i, { Icon: SolidCloudIcon, color: "#e2e8f0", filled: true }],
  [/^(orbit|planet|world|earth|universe|cosmos|space)$/i, { Icon: Orbit, color: "#7dd3fc" }],
  [/^(fire|fires|flame|flames|burn|burning|heat|ember|alight)$/i, { Icon: SolidFlameIcon, color: "#fb923c", filled: true }],
  [/^(rain|raining|rainy|storm)$/i, { Icon: SolidCloudRainIcon, color: "#bae6fd", filled: true }],
  [/^(tears|cry|crying|drop|drops|dry)$/i, { Icon: SolidDropsIcon, color: "#60a5fa", filled: true }],
  [/^(wave|waves|ocean|sea|river|water|tide|blue|drift)$/i, { Icon: SolidWavesIcon, color: "#38bdf8", filled: true }],
  [/^(wind|breeze|air|wings|fly|flying|soar|breathe)$/i, { Icon: Wind, color: "#bae6fd" }],
  [/^(heart|hearts|love|loved|loving|soul|pulse|heartbeat|feel)$/i, { Icon: SolidHeartIcon, color: "#fb7185", filled: true }],
  [/^(eye|eyes|see|look|watch|watching|focus|vision|stare)$/i, { Icon: Eye, color: "#f8fafc" }],
  [/^(crown|king|queen|royal|reign|throne|glory)$/i, { Icon: Crown, color: "#facc15", filled: true }],
  [/^(road|path|trail|highway)$/i, { Icon: SolidRoadIcon, color: "#f8fafc", filled: true }],
  [/^(run|runs|running|walk|step|steps)$/i, { Icon: SolidRunnerIcon, color: "#f8fafc", filled: true }],
  [/^(home|house|room|door|street|avenue|avenues|city)$/i, { Icon: Home, color: "#cbd5e1", filled: true }],
  [/^(sing|singing)$/i, { Icon: SolidMicIcon, color: "#f8fafc", filled: true }],
  [/^(loud|voice|shout|scream|sound)$/i, { Icon: SolidSpeakerIcon, color: "#f8fafc", filled: true }],
  [/^(hear|listen|ear|ears)$/i, { Icon: SolidEarIcon, color: "#fbbf24", filled: true }],
  [/^(hold|hand|hands|touch|reach)$/i, { Icon: SolidHandIcon, color: "#f8fafc", filled: true }],
  [/^(plane|airplane|jet|wing)$/i, { Icon: SolidPlaneIcon, color: "#f8fafc", filled: true }],
  [/^(call|ring|phone)$/i, { Icon: SolidPhoneIcon, color: "#e2e8f0", filled: true }],
  [/^(you|your|someone|somebody|nobody|everyone)$/i, { Icon: SolidUserIcon, color: "#f8fafc", filled: true }],
  [/^(music|song|melody|beat|rhythm|echo|echoes)$/i, { Icon: Music, color: "#c4b5fd" }],
  [/^(coin|coins|money|lucky|rich|treasure|chance)$/i, { Icon: Coins, color: "#fbbf24" }],
  [/^(paper|letter|page|news|note|notes|write|story)$/i, { Icon: SolidPaperIcon, color: "#f8fafc", filled: true }],
  [/^(lightning|electric|thunder|spark|sparks|energy|flash)$/i, { Icon: Zap, color: "#fde047", filled: true }],
  [/^(shield|safe|guard|protect|stay|keep)$/i, { Icon: Shield, color: "#93c5fd", filled: true }],
  [/^(magic|glow|radiant|shimmer|silver|crystal|stillness)$/i, { Icon: Sparkles, color: "#f9a8d4", filled: true }],
  [/^(ask|why|wonder|question)$/i, { Icon: HelpCircle, color: "#cbd5e1" }],
];

export function matchKeywordIcon(word: string): IconSpec | null {
  const trimmed = word.trim();
  const clean = trimmed.replace(/[^a-zA-Z]/g, "");
  if (clean.length >= 3) {
    for (const [pattern, spec] of KEYWORD_MAP) {
      if (pattern.test(clean)) {
        return spec;
      }
    }
  }
  if (trimmed.endsWith("?") && clean.length >= 2) {
    return { Icon: HelpCircle, color: "#e2e8f0" };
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
      <Icon size={size} strokeWidth={1.35} fill="#ffffff" />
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
  // Preserve signature amber ear & sky-blue drops while matching solid white glyphs in video
  const preserveTint = color === "#fbbf24" || color === "#60a5fa";
  const resolvedColor = monochromeWhite && !preserveTint ? "#f8fafc" : color;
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
      />
    </span>
  );
}
