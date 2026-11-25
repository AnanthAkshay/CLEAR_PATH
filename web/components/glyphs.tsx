import type { SVGProps } from "react";

type GlyphProps = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 20, ...rest }: GlyphProps) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    ...rest,
  };
}

export function GlyphShield(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3 19 6v5.5c0 4.2-2.9 7.4-7 9.5-4.1-2.1-7-5.3-7-9.5V6l7-3Z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </svg>
  );
}

export function GlyphRoute(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <circle cx="5.5" cy="18.5" r="2.2" />
      <circle cx="18.5" cy="5.5" r="2.2" />
      <path d="M5.5 16.3V12a3 3 0 0 1 3-3h2.2" />
      <path d="M18.5 7.7V12a3 3 0 0 1-3 3h-2.2" />
      <path d="m14.4 12.4 1.9 2.6-2.9.6" />
    </svg>
  );
}

export function GlyphSignal(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <rect x="8" y="2.5" width="8" height="19" rx="1" />
      <circle cx="12" cy="7" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="12" cy="17" r="1.6" />
    </svg>
  );
}

export function GlyphWave(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <path d="M2 15c2.5-3.6 5-3.6 7.5 0s5 3.6 7.5 0 3.8-2.6 5-1.6" />
      <path d="M2 9.5c2.5-3.6 5-3.6 7.5 0s5 3.6 7.5 0 3.8-2.6 5-1.6" opacity="0.45" />
    </svg>
  );
}

export function GlyphBus(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 12h18" />
      <path d="m6.5 8.5-3.2 3.5 3.2 3.5" />
      <path d="m17.5 8.5 3.2 3.5-3.2 3.5" />
      <circle cx="12" cy="12" r="1.4" />
    </svg>
  );
}

export function GlyphArrow(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 12h15" />
      <path d="m14 7 5 5-5 5" />
    </svg>
  );
}

export function GlyphPlay(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <path d="M7 4.5 19 12 7 19.5Z" />
    </svg>
  );
}

export function GlyphPause(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <path d="M9 4.5v15M15 4.5v15" />
    </svg>
  );
}

export function GlyphReset(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <path d="M4.5 9.5A8 8 0 1 1 4 14" />
      <path d="M4.5 4v5.5H10" />
    </svg>
  );
}

export function GlyphCommand(props: GlyphProps) {
  return (
    <svg {...base(props)}>
      <path d="M9 6.5a2.5 2.5 0 1 0-2.5 2.5H9m0-2.5v11m0-11h6m0 0a2.5 2.5 0 1 1 2.5 2.5H15m0-2.5v11m0 0a2.5 2.5 0 1 0 2.5-2.5H15m0 2.5H9m0 0a2.5 2.5 0 1 1-2.5-2.5H9" />
    </svg>
  );
}

export const AGENT_GLYPHS = {
  security: GlyphShield,
  dispatcher: GlyphRoute,
  junction: GlyphSignal,
  guidance: GlyphWave,
} as const;
