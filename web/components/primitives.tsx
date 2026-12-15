import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export function SectionLabel({
  index,
  children,
  className = "",
}: {
  index?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`mono-label flex flex-wrap items-center gap-3 ${className}`}>
      {index ? (
        <>
          <span className="text-ink">{index}</span>
          <span aria-hidden className="h-px w-5 bg-hairline" />
        </>
      ) : null}
      <span>{children}</span>
    </div>
  );
}

/**
 * Stat: a numeral plus a mono caption.
 *
 * `mono` is the default telemetry treatment. `display` is the editorial
 * Instrument Serif numeral called for by docs/design.md §3 / §7.
 */
export function Stat({
  label,
  value,
  unit,
  note,
  variant = "mono",
  className = "",
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  note?: ReactNode;
  variant?: "mono" | "display";
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="mono-label">{label}</div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span
          className={
            variant === "mono"
              ? "font-mono text-[clamp(2rem,4vw,3.2rem)] font-medium leading-[0.95] tabular-nums tracking-[-0.03em] text-ink"
              : "font-display text-[clamp(3rem,6.4vw,5.6rem)] leading-[0.86] text-ink"
          }
        >
          {value}
        </span>
        {unit ? (
          <span className="font-mono text-[0.66rem] uppercase tracking-[0.16em] text-muted">
            {unit}
          </span>
        ) : null}
      </div>
      {note ? <div className="mt-3 max-w-[36ch] text-sm leading-relaxed text-muted">{note}</div> : null}
    </div>
  );
}

export type TagTone = "accept" | "reject" | "active" | "preclear" | "neutral";

const TAG_TONE: Record<TagTone, string> = {
  accept: "text-signal border-signal/40 bg-signal/[0.06]",
  reject: "text-emergency border-emergency/40 bg-emergency/[0.06]",
  active: "text-ink border-hairline bg-[var(--hover-tint)]",
  preclear: "text-ink border-ink/30 bg-transparent",
  neutral: "text-muted border-hairline",
};

export function Tag({
  tone = "neutral",
  children,
  className = "",
  title,
}: {
  tone?: TagTone;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 border px-2 py-1 font-mono text-[0.6rem] uppercase leading-none tracking-[0.14em] ${TAG_TONE[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function HairlineGrid({
  columns = 12,
  className = "",
}: {
  columns?: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-0 grid ${className}`}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: columns }).map((_, index) => (
        <div key={index} className="h-full border-l border-hairline first:border-l-0" />
      ))}
    </div>
  );
}

type ButtonProps = {
  children: ReactNode;
  variant?: "primary" | "ghost";
  href?: string;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className">;

export function Button({ children, variant = "primary", href, className = "", ...rest }: ButtonProps) {
  const classes = `btn ${variant === "primary" ? "btn-primary" : "btn-ghost"} ${className}`;
  if (href) {
    return (
      <Link href={href} className={classes}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" className={classes} {...rest}>
      {children}
    </button>
  );
}

export function Gauge({
  value,
  label,
  caption,
  tone = "signal",
}: {
  value: number;
  label: string;
  caption?: string;
  tone?: "signal" | "emergency";
}) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const stroke = tone === "signal" ? "var(--signal)" : "var(--emergency)";
  const arc = "M 8 66 A 52 52 0 0 1 112 66";
  return (
    <div>
      <svg viewBox="0 0 120 74" className="w-full max-w-[168px]" role="img" aria-label={`${label}: ${Math.round(clamped * 100)} percent`}>
        <path d={arc} fill="none" stroke="var(--hairline)" strokeWidth="2" pathLength={100} />
        <path
          d={arc}
          fill="none"
          stroke={stroke}
          strokeWidth="2"
          pathLength={100}
          strokeDasharray={`${clamped * 100} 100`}
          strokeLinecap="butt"
        />
        {[0, 25, 50, 75, 100].map((tick) => (
          <line
            key={tick}
            x1={60 + 48 * Math.cos(Math.PI - (tick / 100) * Math.PI)}
            y1={66 - 48 * Math.sin(Math.PI - (tick / 100) * Math.PI)}
            x2={60 + 53 * Math.cos(Math.PI - (tick / 100) * Math.PI)}
            y2={66 - 53 * Math.sin(Math.PI - (tick / 100) * Math.PI)}
            stroke="var(--hairline)"
            strokeWidth="1"
          />
        ))}
        <text x="60" y="58" textAnchor="middle" fill="var(--text)" fontSize="19" fontFamily="Instrument Serif, serif">
          {(clamped * 100).toFixed(1)}
        </text>
        <text x="60" y="70" textAnchor="middle" fill="var(--muted)" fontSize="6" fontFamily="JetBrains Mono, monospace" letterSpacing="1.4">
          PERCENT
        </text>
      </svg>
      <div className="mono-label mt-2">{label}</div>
      {caption ? <p className="mt-1 text-xs leading-relaxed text-muted">{caption}</p> : null}
    </div>
  );
}

export function Scrubber({
  value,
  max,
  onSeek,
  label = "TIMELINE",
}: {
  value: number;
  max: number;
  onSeek?: (value: number) => void;
  label?: string;
}) {
  return (
    <div className="w-full">
      <div className="mono-label mb-1 flex items-center justify-between">
        <span>{label}</span>
        <span className="text-ink">
          {String(value).padStart(3, "0")} / {String(max).padStart(3, "0")}
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={max}
        step={1}
        value={Math.min(value, max)}
        disabled={!onSeek}
        onChange={(event) => onSeek?.(Number(event.target.value))}
        aria-label={`${label} position`}
      />
    </div>
  );
}

export function SourceTag({
  source,
  error,
}: {
  source: "live" | "mock" | "connecting";
  error?: string;
}) {
  if (source === "connecting") {
    return (
      <Tag tone="neutral" title={error ?? "Waiting for the API"}>
        <span aria-hidden className="h-1 w-1 animate-pulse bg-muted" />
        CONNECTING...
      </Tag>
    );
  }
  return (
    <Tag tone={source === "live" ? "accept" : "reject"} title={error ? `Fallback reason: ${error}` : undefined}>
      <span
        aria-hidden
        className={`h-1 w-1 ${source === "live" ? "bg-signal" : "bg-emergency"}`}
        style={{ boxShadow: `0 0 6px ${source === "live" ? "var(--signal)" : "var(--emergency)"}` }}
      />
      {source === "live" ? "LIVE API" : "MOCK FALLBACK"}
    </Tag>
  );
}
