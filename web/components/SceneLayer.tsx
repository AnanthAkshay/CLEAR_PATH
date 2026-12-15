"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { Hospital, Point } from "@/lib/scene";
import type { VehicleState } from "@/lib/api";
import { SceneFallback } from "./SceneFallback";

const SceneCanvas = dynamic(() => import("./SceneCanvas"), {
  ssr: false,
  loading: () => <SceneFallback />,
});

export function SceneLayer(props: {
  signals?: Record<string, string>;
  ambulancePath?: Point[];
  vehicles?: VehicleState[];
  progress?: number;
  auto?: boolean;
  className?: string;
  frameloop?: "always" | "demand" | "never";
  hospital?: Hospital | null;
}) {
  const [reduced, setReduced] = useState(false);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Tablets get the static isometric SVG too: one canvas per session is enough
    // on touch hardware, and the poster keeps the layout honest.
    const small = window.matchMedia("(max-width: 1023px)");
    const sync = () => {
      setReduced(motion.matches);
      setCompact(small.matches);
    };
    sync();
    motion.addEventListener("change", sync);
    small.addEventListener("change", sync);
    return () => {
      motion.removeEventListener("change", sync);
      small.removeEventListener("change", sync);
    };
  }, []);

  if (reduced || compact) {
    return (
      <SceneFallback
        signals={props.signals}
        ambulancePath={props.ambulancePath}
        progress={props.progress}
        hospital={props.hospital}
        className={props.className}
      />
    );
  }

  return <SceneCanvas {...props} />;
}
