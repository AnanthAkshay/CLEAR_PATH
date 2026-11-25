"use client";

import { useEffect, useRef, useState } from "react";

const LINES = [
  "INITIALIZING AGENTS...",
  "MESSAGEBUS ......... ONLINE",
  "SECURITY GATE ...... HMAC-SHA256 / CONSTANT TIME",
  "SIMULATOR .......... 6 x 6 / 200 M BLOCKS",
  "RL POLICY .......... 11-64-32-4 / MASKED",
  "STATUS ............. READY",
];

type Phase = "boot" | "fade" | "gone";

/**
 * Mono boot log over the first paint, then a reveal.
 *
 * The overlay is removed on a timer rather than by an exit animation: an
 * animation can never finish if the tab is throttled, and a loading screen that
 * gates the whole app must not depend on a frame being delivered.
 */
export function BootSequence() {
  const [phase, setPhase] = useState<Phase>("boot");
  const [stage, setStage] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPhase("gone");
      return;
    }
    if (window.sessionStorage.getItem("clearpath-boot") === "done") {
      setPhase("gone");
      return;
    }

    LINES.forEach((_, index) => {
      timers.current.push(window.setTimeout(() => setStage(index + 1), 85 * (index + 1)));
    });
    const fadeAt = 85 * LINES.length + 260;
    timers.current.push(
      window.setTimeout(() => {
        setPhase("fade");
        window.sessionStorage.setItem("clearpath-boot", "done");
      }, fadeAt),
    );
    timers.current.push(window.setTimeout(() => setPhase("gone"), fadeAt + 420));

    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  if (phase === "gone") return null;

  const progress = Math.round((stage / LINES.length) * 100);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[100] flex flex-col justify-end bg-bg px-6 pb-10 md:px-12"
      style={{
        opacity: phase === "fade" ? 0 : 1,
        transition: "opacity 380ms var(--ease)",
      }}
      role="status"
      aria-live="polite"
      aria-label="Starting ClearPath-lite"
    >
      <div className="shell">
        <div className="font-mono text-[0.68rem] leading-[2.1] tracking-[0.08em] text-muted">
          {LINES.slice(0, stage).map((line) => (
            <div key={line} className="flex gap-3">
              <span className="text-signal">›</span>
              <span>{line}</span>
            </div>
          ))}
        </div>
        <div className="mt-8 h-px w-full bg-hairline">
          <div
            className="h-px bg-emergency"
            style={{ width: `${progress}%`, transition: "width 260ms var(--ease)" }}
          />
        </div>
      </div>
    </div>
  );
}
