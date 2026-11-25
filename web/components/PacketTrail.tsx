"use client";

import { motion } from "framer-motion";

/** A signal travelling between agent hops. Motion only where it means something. */
export function PacketTrail({
  steps,
  tone = "emergency",
  className = "",
}: {
  steps: string[];
  tone?: "emergency" | "signal";
  className?: string;
}) {
  const color = tone === "emergency" ? "var(--emergency)" : "var(--signal)";
  return (
    <div className={className}>
      <div className="relative my-4 h-px w-full bg-hairline">
        <motion.span
          aria-hidden
          className="absolute -top-[3px] h-[7px] w-[7px]"
          style={{ background: color, boxShadow: `0 0 10px ${color}` }}
          animate={{ left: ["0%", "100%"], opacity: [0, 1, 1, 0] }}
          transition={{ duration: 3.4, repeat: Infinity, ease: [0.16, 1, 0.3, 1], times: [0, 0.08, 0.9, 1] }}
        />
      </div>
      <ol
        className="grid gap-x-3 gap-y-2"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
      >
        {steps.map((step, index) => (
          <li key={step} className="min-w-0">
            <span className="mono-label block text-[0.56rem] tracking-[0.14em] text-muted">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="mt-1 block truncate font-mono text-[0.62rem] uppercase tracking-[0.08em] text-ink">
              {step}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
