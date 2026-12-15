"use client";

import { motion } from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { SectionLabel } from "./primitives";
import { useTheme } from "./ThemeProvider";

const CityScene = dynamic(() => import("./CityScene"), { ssr: false });

interface Stage {
  id: string;
  agent: string;
  title: string;
  copy: string;
  meta: string[];
}

const STAGES: Stage[] = [
  {
    id: "01",
    agent: "SecurityAgent",
    title: "The gate checks before the grid moves.",
    copy: "Every preemption request is verified with HMAC-SHA256 in constant time, checked against a nonce replay cache, then validated kinematically. A token that fails never reaches a signal.",
    meta: ["HMAC-SHA256 · COMPARE_DIGEST", "RISK 0.02 · ADMITTED"],
  },
  {
    id: "02",
    agent: "DispatcherAgent",
    title: "A* picks the corridor, then the hospital.",
    copy: "Density-aware A* lays the route across the grid while hospitals are ranked on travel time and ER wait. The corridor draws itself as the schedule is published.",
    meta: ["A* / DENSITY COST · α 0.7", "H2 CHOSEN · 36 S"],
  },
  {
    id: "03",
    agent: "JunctionAgent",
    title: "Neighbours negotiate the green wave.",
    copy: "One agent per intersection reserves the corridor, holds green under a hard cap, then repays the cross street. Requests and acknowledgements travel junction to junction.",
    meta: ["RESERVECORRIDOR → RESERVEACK", "HOLD ≤ 45 S · RECOVERY 6 S"],
  },
  {
    id: "04",
    agent: "GuidanceAgent",
    title: "Civilians are told where to go.",
    copy: "Advisories are pushed 150 m ahead of the ambulance and mirrored on the variable message sign, so the lane is already clear when the corridor arrives.",
    meta: ['"CLEAR LANE 1" · "MOVE RIGHT"', "VMS ROW 03 · DEDUP 5 S"],
  },
];

const EASE = [0.16, 1, 0.3, 1] as const;

export function AgentStages() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef(0);
  const [active, setActive] = useState(0);
  const [reduced, setReduced] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setInView(entry.isIntersecting);
        if (entry.isIntersecting) setMounted(true);
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reduced) return;
    const section = sectionRef.current;
    if (!section) return;

    gsap.registerPlugin(ScrollTrigger);

    const trigger = ScrollTrigger.create({
      trigger: section,
      start: "top top",
      end: "bottom bottom",
      onUpdate: (self) => {
        const progress = Math.min(0.9999, Math.max(0, self.progress));
        stageRef.current = progress * (STAGES.length - 1);
        const next = Math.min(STAGES.length - 1, Math.max(0, Math.round(progress * (STAGES.length - 1))));
        setActive((current) => (current === next ? current : next));
      },
    });

    return () => {
      trigger.kill();
      stageRef.current = 0;
    };
  }, [reduced]);

  if (reduced) {
    return (
      <section className="border-b border-hairline">
        <div className="shell py-20">
          <SectionLabel index="03">Four agents</SectionLabel>
          <div className="mt-10 grid gap-10 md:grid-cols-2">
            {STAGES.map((stage) => (
              <article key={stage.id} className="border-t border-hairline pt-5">
                <div className="mono-label">
                  {stage.id} / {stage.agent}
                </div>
                <h3 className="mt-3 font-display text-[clamp(1.6rem,2.4vw,2.2rem)] leading-[1.05] text-ink">
                  {stage.title}
                </h3>
                <p className="mt-3 max-w-[46ch] text-[15px] leading-relaxed text-soft">
                  {stage.copy}
                </p>
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 font-mono text-[0.6rem] uppercase tracking-[0.14em] text-muted">
                  {stage.meta.map((item) => (
                    <span key={item}>{item}</span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section ref={sectionRef} className="relative border-b border-hairline" style={{ height: "420vh" }}>
      <div className="sticky top-16 h-[calc(100vh-4rem)] overflow-hidden">
        <div aria-hidden className="absolute inset-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/hero-city.svg"
            alt=""
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-instrument ${
              mounted ? "opacity-0" : isLight ? "invert-[0.94] hue-rotate-180 opacity-85" : "opacity-100"
            }`}
          />
          {mounted ? (
            <div className="absolute inset-0">
              <CityScene stageRef={stageRef} activeStage={active} paused={!inView} />
            </div>
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/35 to-bg/70" />
          <div className="absolute inset-0 bg-gradient-to-r from-bg/95 via-bg/55 to-transparent" />
        </div>

        <div className="shell relative flex h-full flex-col justify-between py-8">
          <div className="flex items-center justify-between gap-6">
            <SectionLabel index="03">Four agents</SectionLabel>
            <span className="font-mono text-[0.6rem] uppercase tracking-[0.18em] text-muted">
              {STAGES[active].id} / 04
            </span>
          </div>

          <div className="relative flex-1">
            {STAGES.map((stage, index) => (
              <div key={stage.id} className="pointer-events-none absolute inset-0 flex items-center">
                <motion.article
                  initial={false}
                  animate={{ opacity: active === index ? 1 : 0, y: active === index ? 0 : 18 }}
                  transition={{ duration: 0.75, ease: EASE }}
                  aria-hidden={active !== index}
                  className={`max-w-[52ch] ${active === index ? "pointer-events-auto" : ""}`}
                >
                <div className="mono-label">
                  {stage.id} / {stage.agent}
                </div>
                <h2 className="mt-4 font-display text-[clamp(1.9rem,3.8vw,3.4rem)] leading-[1.02] text-ink">
                  {stage.title}
                </h2>
                <p className="mt-4 max-w-[46ch] text-[15px] leading-relaxed text-soft">
                  {stage.copy}
                </p>
                <div className="mt-5 flex flex-wrap gap-x-6 gap-y-1 font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink">
                  {stage.meta.map((item) => (
                    <span key={item}>{item}</span>
                  ))}
                </div>
                </motion.article>
              </div>
            ))}
          </div>

          <div className="flex items-end justify-between gap-6 border-t border-hairline pt-3">
            <span className="mono-label text-[0.54rem]">SCROLL / FOUR STAGES</span>
            <span className="mono-label text-[0.54rem]">PINNED VIEW / ROW 03</span>
          </div>
        </div>

        <div
          aria-hidden
          className="absolute right-4 top-1/2 flex -translate-y-1/2 flex-col items-end gap-3 md:right-8"
        >
          {STAGES.map((stage, index) => (
            <span
              key={stage.id}
              className={`block h-px transition-all duration-500 ease-instrument ${
                active === index ? "w-9 bg-ink" : "w-4 bg-hairline"
              }`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
