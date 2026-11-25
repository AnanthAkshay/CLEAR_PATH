"use client";

import { usePathname } from "next/navigation";
import { SceneLayer } from "./SceneLayer";

const SIGNALS = Object.fromEntries(
  Array.from({ length: 6 }).flatMap((_, row) =>
    Array.from({ length: 6 }).map((__, column) => [
      `j_${row}_${column}`,
      column === 2 ? "EW_YELLOW" : (row + column) % 5 === 0 ? "ALL_RED_TO_NS" : "EW_GREEN",
    ]),
  ),
) as Record<string, string>;

/**
 * One WebGL context for the whole session, mounted in the root layout so the
 * city survives client-side navigation. The landing hero and the simulator
 * each own a richer scene, so this layer stays out of their way instead of
 * keeping a second context alive.
 */
export function SceneBackdrop() {
  const pathname = usePathname();
  const dedicated = pathname.startsWith("/simulator");

  if (pathname === "/") return null;

  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed inset-0 z-0 transition-opacity duration-700 ease-instrument ${
        dedicated ? "opacity-0" : "opacity-30 md:opacity-[0.55]"
      }`}
    >
      <SceneLayer
        className="h-full w-full"
        auto
        signals={SIGNALS}
        frameloop={dedicated ? "never" : "always"}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-bg/55 via-bg/65 to-bg/90" />
      <div className="absolute inset-0 grid-backdrop opacity-[0.18]" />
    </div>
  );
}
