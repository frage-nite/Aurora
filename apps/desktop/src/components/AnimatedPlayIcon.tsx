import React from "react";

interface AnimatedPlayIconProps {
  isPlaying: boolean;
  size?: number;
}

/**
 * Animated transport glyph that shows two living vertical bars (`II`) while
 * music is playing and morphs smoothly into a crisp triangle (`▶`) when paused.
 */
export const AnimatedPlayIcon: React.FC<AnimatedPlayIconProps> = ({
  isPlaying,
  size = 15,
}) => {
  return (
    <span
      className={`aurora-play-glyph ${isPlaying ? "is-playing" : "is-paused"}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        className="aurora-glyph-pause"
        viewBox="0 0 16 16"
        width={size}
        height={size}
        fill="currentColor"
      >
        <rect className="aurora-pause-bar left" x="3.2" y="2.4" width="3.3" height="11.2" rx="1.2" />
        <rect className="aurora-pause-bar right" x="9.5" y="2.4" width="3.3" height="11.2" rx="1.2" />
      </svg>
      <svg
        className="aurora-glyph-play"
        viewBox="0 0 16 16"
        width={size}
        height={size}
        fill="currentColor"
      >
        <path d="M4.2 2.55a.9.9 0 0 1 1.37-.77l8.2 4.95a.9.9 0 0 1 0 1.54l-8.2 4.95a.9.9 0 0 1-1.37-.77V2.55Z" />
      </svg>
    </span>
  );
};
