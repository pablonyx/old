import React from "react";

/**
 * BasicLoader — 5-block arch loader.
 * Sides drop deepest, middle keystone wider & now bounces progressively higher.
 */
export interface BasicLoaderProps {
  size?: number;
  color?: string;
  speed?: number;
  className?: string;
}

const KeystoneBasicLoader: React.FC<BasicLoaderProps> = ({
  size = 50,
  color = "#000",
  speed = 1.6,
  className = "",
}) => {
  const css = `
    .keystone-arch {
      --size: ${size}px;
      --color: ${color};
      --speed: ${speed}s;

      display: flex;
      align-items: flex-end;
      justify-content: center;
      gap: calc(var(--size) * 0.12);
      height: var(--size);
    }

    .arch-block {
      flex-shrink: 0;
      width: calc(var(--size) * 0.15);
      height: calc(var(--size) * 0.15);
      transform-origin: center bottom;
      --offset: 0%;
      --peak: 230%;
      transform: translateY(var(--offset));
      animation: arch-jump var(--speed) ease-in-out infinite;
    }

    /* Keystone (middle) wider */
    .arch-block:nth-child(3) {
      width: calc(var(--size) * 0.22);
      /* second animation dramatically increases the peak height with noticeable steps */
      animation: arch-jump var(--speed) ease-in-out infinite,
                 arch-escalate calc(var(--speed) * 4) steps(4,end) infinite;
    }

    .arch-block__inner {
      width: 100%;
      height: 100%;
      background: var(--color);
      border-radius: 22%;
      animation: arch-morph var(--speed) ease-in-out infinite;
    }

    /* Extreme arch offsets */
    .arch-block:nth-child(1) { --offset: 130%; animation-delay: calc(var(--speed) * -0.55); }
    .arch-block:nth-child(2) { --offset:  85%; animation-delay: calc(var(--speed) * -0.3);  }
    .arch-block:nth-child(3) { --offset:   0%; animation-delay: 0s;                         }
    .arch-block:nth-child(4) { --offset:  85%; animation-delay: calc(var(--speed) * -0.3);  }
    .arch-block:nth-child(5) { --offset: 130%; animation-delay: calc(var(--speed) * -0.55); }

    .arch-block:nth-child(3) .arch-block__inner { border-radius: 10%; }

    @keyframes arch-jump {
      0%, 30%   { transform: translateY(var(--offset)); }
      50%       { transform: translateY(calc(var(--offset) - var(--peak))); }
      75%, 100% { transform: translateY(var(--offset)); }
    }

    /* Dramatically increase --peak with noticeable differences for each bounce */
    @keyframes arch-escalate {
      0%   { --peak: 250%; }
      25%  { --peak: 400%; }
      50%  { --peak: 600%; }
      75%  { --peak: 850%; }
      100% { --peak: 1200%; }
    }

    @keyframes arch-morph {
      0%, 10%   { transform: scaleY(1) scaleX(1); }
      25%       { transform: scaleY(0.6) scaleX(1.3); }
      30%       { transform: scaleY(1.15) scaleX(0.9); }
      40%, 100% { transform: scaleY(1) scaleX(1); }
    }
  `;

  return (
    <div
      className={`keystone-arch ${className}`.trim()}
      role="status"
      aria-label="Loading…"
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <div className="arch-block" key={i}>
          <div className="arch-block__inner" />
        </div>
      ))}
      <style>{css}</style>
    </div>
  );
};

export default KeystoneBasicLoader;

export const BasicLoader = ({ size = 4, className = "", color = "#000" }: { size?: number, className?: string, color?: string }) => {
  return (
    <div
      className={`animate-spin rounded-full border-2 border-transparent ${className}`}
      style={{
        height: `${size * 0.08}rem`,
        width: `${size * 0.08}rem`,
        borderTopColor: color,
        borderRightColor: color,
        borderBottomColor: 'transparent',
        borderLeftColor: 'transparent'
      }}
    />
  );
};
