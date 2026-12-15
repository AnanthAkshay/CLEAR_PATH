"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { cityTime, corridorTelemetry, formatClock } from "@/lib/city";
import { GlyphArrow } from "./glyphs";
import { Button, SectionLabel } from "./primitives";
import { useTheme } from "./ThemeProvider";

const CityScene = dynamic(() => import("./CityScene"), { ssr: false });

/** A frame in which the ambulance is mid-wave — used by the static poster. */
const STATIC_T = 28.2;

type RenderMode = "poster" | "3d";

export function LandingHero() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [mode, setMode] = useState<RenderMode>("poster");
  // Armed only after the first paint has settled: the three.js chunk is ~600 kB
  // of script and must not compete with LCP or the first interaction.
  const [armed, setArmed] = useState(false);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(true);
  const [tabHidden, setTabHidden] = useState(false);
  const [clock, setClock] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);

  // Gate the WebGL scene: reduced motion, weak GPUs and no-WebGL stay on the poster.
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cores = navigator.hardwareConcurrency ?? 8;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    let webgl = false;
    try {
      const probe = document.createElement("canvas");
      webgl = Boolean(probe.getContext("webgl2") ?? probe.getContext("webgl"));
    } catch {
      webgl = false;
    }
    const compact = window.matchMedia("(max-width: 1023px)").matches;
    setMode(motion.matches || compact || cores <= 4 || memory <= 4 || !webgl ? "poster" : "3d");
  }, []);

  useEffect(() => {
    if (mode !== "3d") return;
    type IdleWindow = Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const w = window as IdleWindow;
    let handle = 0;
    let timer = 0;
    if (w.requestIdleCallback) {
      handle = w.requestIdleCallback(() => setArmed(true), { timeout: 2500 });
    } else {
      timer = window.setTimeout(() => setArmed(true), 900);
    }
    return () => {
      if (handle && w.cancelIdleCallback) w.cancelIdleCallback(handle);
      window.clearTimeout(timer);
    };
  }, [mode]);

  // Telemetry animates only while the real scene is running.
  useEffect(() => {
    if (mode !== "3d") {
      setClock(STATIC_T);
      return;
    }
    setClock(cityTime());
    const id = window.setInterval(() => setClock(cityTime()), 500);
    return () => window.clearInterval(id);
  }, [mode]);

  // R3F v8 only configures its root once it has a non-zero measurement, and its
  // first ResizeObserver delivery can be missed, which leaves the canvas blank.
  // Nudge it until the backing store is real, then fade the scene over the poster.
  useEffect(() => {
    if (mode !== "3d" || !armed) return;
    const host = sceneRef.current;
    if (!host) return;

    let attempts = 0;
    let timer = 0;

    const sync = () => {
      const canvas = host.querySelector("canvas");
      if (canvas && canvas.width > 320 && canvas.height > 200) {
        setReady(true);
        return;
      }
      if (canvas && host.clientWidth > 0) window.dispatchEvent(new Event("resize"));
      attempts += 1;
      // Bounded: every dispatch forces a synchronous layout, so never retry forever.
      if (attempts < 12) timer = window.setTimeout(sync, 120);
    };

    timer = window.setTimeout(sync, 60);

    return () => window.clearTimeout(timer);
  }, [mode, armed]);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || mode !== "3d") return;
    const observer = new IntersectionObserver((entries) => {
      setVisible(entries[0]?.isIntersecting ?? true);
    });
    observer.observe(node);
    const onVisibility = () => setTabHidden(document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [mode]);

  const telemetry = corridorTelemetry(clock ?? STATIC_T);
  const items = [
    { label: "ETA", value: clock === null ? "--:--" : formatClock(telemetry.etaS), unit: "" },
    {
      label: "JUNCTIONS CLEARED",
      value: clock === null ? "- / 6" : `${telemetry.cleared} / ${telemetry.total}`,
      unit: "",
    },
    { label: "STATUS", value: clock === null ? "SYNCING" : telemetry.status, unit: "" },
  ];

  return (
    <section className="relative isolate overflow-hidden border-b border-hairline">
      <div ref={rootRef} aria-hidden className="pointer-events-none absolute inset-0">
        <img
          src="/hero-city.svg"
          alt=""
          width={1600}
          height={900}
          decoding="async"
          fetchPriority="high"
          className={`absolute inset-0 h-full w-full object-cover transition-[filter,opacity] duration-500 ${
            isLight ? "invert-[0.94] hue-rotate-180 opacity-85" : ""
          }`}
        />
        {mode === "3d" && armed ? (
          <div
            ref={sceneRef}
            className={`absolute inset-0 transition-opacity duration-[1200ms] ease-instrument ${
              ready ? "opacity-100" : "opacity-0"
            }`}
          >
            <CityScene paused={!visible || tabHidden} />
          </div>
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/10 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-bg/90 via-bg/40 to-transparent" />
      </div>

      <div className="shell relative flex min-h-[86vh] flex-col justify-between gap-14 pb-8 pt-10">
        <div className="flex items-start justify-between gap-8">
          <SectionLabel>ClearPath-lite / Emergency preemption</SectionLabel>
          <div className="hidden text-right md:block">
            <div className="mono-label text-[0.52rem]">CORRIDOR VIEW</div>
            <div className="mt-1 font-mono text-[0.66rem] text-muted">ROW 03 / 6 x 6 / 200 M</div>
          </div>
        </div>

        <div className="max-w-[62ch]">
          <h1 className="max-w-[15ch] font-display text-[clamp(3.2rem,8.6vw,7.6rem)] leading-[0.86] text-ink">
            Every second,
            <br />
            <em className="italic">cleared.</em>
          </h1>
          <p className="mt-7 max-w-[54ch] text-[17px] leading-relaxed text-soft">
            Six junctions turn green before the ambulance reaches them, and traffic is repaid after
            it passes.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button href="/simulator">Launch simulator</Button>
            <Button href="/docs" variant="ghost">
              Read the docs <GlyphArrow size={14} />
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-10 gap-y-3 border-t border-hairline pt-4">
          {items.map((item) => (
            <div key={item.label} className="flex items-baseline gap-2">
              <span className="mono-label text-[0.54rem]">{item.label}</span>
              <span className="font-mono text-[0.74rem] tabular-nums text-ink">{item.value}</span>
            </div>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <span
              aria-hidden
              className="h-1 w-1 bg-signal"
              style={{ boxShadow: "0 0 6px var(--signal)" }}
            />
            <span className="mono-label text-[0.54rem]">
              {mode === "3d" ? "LIVE SCENE / 60 FPS TARGET" : "STATIC SCENE / REDUCED RENDER"}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
