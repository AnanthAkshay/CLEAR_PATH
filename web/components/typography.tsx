import type { ElementType, ReactNode } from "react";

const DISPLAY_SIZE = {
  hero: "text-[clamp(3.4rem,9vw,8rem)] leading-[0.86]",
  xl: "text-[clamp(2.4rem,5vw,4rem)] leading-[0.95]",
  lg: "text-[clamp(2rem,3.4vw,3rem)] leading-[1.02]",
  md: "text-[clamp(1.5rem,2.2vw,1.9rem)] leading-[1.15]",
} as const;

/** Instrument Serif display type: headlines and large numerals. */
export function Display({
  as = "h2",
  size = "xl",
  children,
  className = "",
}: {
  as?: ElementType;
  size?: keyof typeof DISPLAY_SIZE;
  children: ReactNode;
  className?: string;
}) {
  const Component = as;
  return (
    <Component className={`font-display text-ink ${DISPLAY_SIZE[size]} ${className}`}>
      {children}
    </Component>
  );
}

/** Body copy at the top of a section: 17px, 68ch measure. */
export function Lede({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <p className={`max-w-[68ch] text-[17px] leading-relaxed text-soft ${className}`}>
      {children}
    </p>
  );
}

/** Standard body copy. */
export function Body({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <p className={`max-w-[68ch] text-[15px] leading-relaxed text-soft ${className}`}>
      {children}
    </p>
  );
}

/** Mono, uppercase, letter-spaced caption. The system's annotation voice. */
export function Caption({
  children,
  className = "",
  as = "p",
}: {
  children: ReactNode;
  className?: string;
  as?: "p" | "span" | "div";
}) {
  const Component = as;
  return <Component className={`mono-label ${className}`}>{children}</Component>;
}

/** Telemetry values: JetBrains Mono, tabular figures. */
export function MonoValue({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`font-mono tabular-nums tracking-[-0.01em] text-ink ${className}`}>
      {children}
    </span>
  );
}

/** Inline code in body copy: hairline box, mono, no colour. */
export function InlineCode({ children }: { children: ReactNode }) {
  return (
    <code className="border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[0.82em] text-ink">
      {children}
    </code>
  );
}
