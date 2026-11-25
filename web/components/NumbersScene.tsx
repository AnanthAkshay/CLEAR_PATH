"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useEffect, useRef, useState } from "react";
import { THREE_WAY } from "@/lib/results";
import { SectionLabel } from "./primitives";

const STAGE_OFFSETS = [0, 0.5, 1];

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

/**
 * Pinned counter: scroll scrubs the ambulance travel time from the baseline
 * 102 s through the rule-based 71 s down to the RL 39 s. Stops follow 2 → 1 → 0
 * and safety violations never move off zero. Every value is derived from scroll
 * progress, so scrolling back up runs the counter backwards.
 */
export function NumbersScene() {
  const target = useRef<HTMLDivElement>(null);
  const travelRef = useRef<HTMLSpanElement>(null);
  const stopsRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const deltaRef = useRef<HTMLSpanElement>(null);
  const stageRef = useRef(0);
  const [stage, setStage] = useState(0);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    if (reduced) return;
    const element = target.current;
    if (!element) return;

    gsap.registerPlugin(ScrollTrigger);

    const paint = (progress: number) => {
      const t = Math.max(0, Math.min(1, progress)) * (THREE_WAY.length - 1);
      const index = Math.min(THREE_WAY.length - 2, Math.floor(t));
      const local = t - index;
      const from = THREE_WAY[index];
      const to = THREE_WAY[index + 1];

      const travel = lerp(from.travelTimeS, to.travelTimeS, local);
      const stops = Math.round(lerp(from.stops, to.stops, local));
      const improvement = lerp(from.improvementPct, to.improvementPct, local);

      if (travelRef.current) travelRef.current.textContent = travel.toFixed(0);
      if (stopsRef.current) stopsRef.current.textContent = String(stops);
      if (barRef.current) barRef.current.style.transform = `scaleX(${travel / THREE_WAY[0].travelTimeS})`;
      if (deltaRef.current) {
        deltaRef.current.textContent = improvement > 0.05 ? `+${improvement.toFixed(1)}% vs baseline` : "reference";
      }

      const next = Math.min(THREE_WAY.length - 1, Math.max(0, Math.round(t)));
      if (next !== stageRef.current) {
        stageRef.current = next;
        setStage(next);
      }
    };

    paint(0);

    const trigger = ScrollTrigger.create({
      trigger: element,
      start: "top top",
      end: "bottom bottom",
      onUpdate: (self) => paint(self.progress),
    });

    return () => {
      trigger.kill();
      paint(0);
      stageRef.current = 0;
      setStage(0);
    };
  }, [reduced]);

  return (
    <div
      ref={target}
      className="relative border-b border-hairline"
      style={{ height: reduced ? "auto" : "320vh" }}
    >
      <div
        className={
          reduced
            ? "relative"
            : "sticky top-16 flex h-[calc(100vh-4rem)] items-center"
        }
      >
        <div className="shell w-full py-16 md:py-0">
          <div className="flex items-start justify-between gap-6">
            <SectionLabel index="02">The numbers</SectionLabel>
            <span className="mono-label text-[0.54rem]">RESULTS.MD §6 / SEED 42</span>
          </div>

          <h2 className="mt-6 max-w-[22ch] font-display text-[clamp(1.9rem,3.4vw,3rem)] leading-[1.02] text-ink">
            Same city. Same seeds. Different signal policy.
          </h2>

          <div className="mt-10 grid gap-10 md:grid-cols-12 md:items-end">
            <div className="md:col-span-7">
              <div className="mono-label">AMBULANCE_TRAVEL_TIME_S</div>
              <div className="mt-2 flex items-baseline gap-4">
                <span
                  ref={travelRef}
                  className="font-display text-[clamp(5.5rem,14vw,11rem)] leading-[0.8] tabular-nums text-ink"
                >
                  102
                </span>
                <span className="font-mono text-xs uppercase tracking-[0.2em] text-muted">s</span>
              </div>
              <div className="mt-5 flex items-center gap-4">
                <span className="relative block h-px flex-1 bg-hairline">
                  <span
                    ref={barRef}
                    aria-hidden
                    className="block h-px w-full origin-left bg-emergency"
                    style={{ transform: "scaleX(1)" }}
                  />
                </span>
                <span ref={deltaRef} className="mono-label whitespace-nowrap text-[0.54rem]">
                  reference
                </span>
              </div>
            </div>

            <div className="md:col-span-4 md:col-start-9 grid grid-cols-2 gap-8 md:grid-cols-1">
              <div>
                <div className="mono-label">AMBULANCE_STOPS</div>
                <span
                  ref={stopsRef}
                  className="mt-2 block font-display text-[clamp(3rem,6vw,4.6rem)] leading-[0.85] tabular-nums text-ink"
                >
                  2
                </span>
                <p className="mono-label mt-2 text-[0.5rem]">102 → 71 → 39 S</p>
              </div>
              <div>
                <div className="mono-label">SAFETY_VIOLATIONS</div>
                <span className="mt-2 block font-display text-[clamp(3rem,6vw,4.6rem)] leading-[0.85] tabular-nums text-signal">
                  0
                </span>
                <p className="mono-label mt-2 text-[0.5rem]">CONSTANT ACROSS POLICIES</p>
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-hairline pt-4">
            {THREE_WAY.map((policy, index) => {
              const current = reduced || stage === index;
              return (
                <div key={policy.key} className="flex items-baseline gap-3">
                  <span className={`mono-label text-[0.54rem] ${current ? "text-ink" : ""}`}>
                    {policy.short}
                  </span>
                  <span
                    className={`font-mono text-[0.66rem] tabular-nums ${
                      current ? "text-ink" : "text-muted"
                    }`}
                  >
                    {policy.travelTimeS.toFixed(0)} s · {policy.stops} stop
                    {policy.stops === 1 ? "" : "s"}
                  </span>
                </div>
              );
            })}
            <span className="mono-label ml-auto text-[0.54rem]">
              {reduced ? "ALL STAGES" : "SCROLL TO ADVANCE"} / 3X3 GRID / 160 TICKS
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
