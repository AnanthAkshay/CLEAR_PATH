"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GlyphCommand } from "./glyphs";
import { SourceTag } from "./primitives";
import { useTheme } from "./ThemeProvider";
import { useApiConnection } from "@/lib/connection";

const NAV = [
  { href: "/simulator", label: "Simulator" },
  { href: "/agents", label: "Agents" },
  { href: "/security", label: "Security" },
  { href: "/benchmarks", label: "Benchmarks" },
  { href: "/docs", label: "Docs" },
];

function BrandMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden>
      <rect x="0.5" y="0.5" width="25" height="25" stroke="var(--hairline)" />
      <path d="M7 9.5 13 5l6 4.5" stroke="var(--text)" strokeWidth="1.1" />
      <path d="M7 15.5 13 11l6 4.5" stroke="var(--text)" strokeWidth="1.1" opacity="0.55" />
      <rect x="11.5" y="18" width="3" height="3" fill="var(--emergency)" />
    </svg>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const { status, error } = useApiConnection();

  return (
    <header className="sticky top-0 z-40 border-b border-hairline bg-bg/90 backdrop-blur-md">
      <div className="shell flex h-16 items-center justify-between gap-6">
        <Link href="/" className="group flex items-center gap-3" aria-label="ClearPath-lite home">
          <BrandMark />
          <span className="flex items-baseline gap-3">
            <span className="font-mono text-[0.8rem] font-medium uppercase leading-none tracking-[0.22em] text-ink">
              ClearPath
            </span>
            <span className="mono-label hidden text-[0.5rem] text-muted sm:inline">PREEMPTION OS</span>
          </span>
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-6 md:flex">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`mono-label relative py-1 transition-colors duration-500 ease-instrument hover:text-ink ${
                  active ? "text-ink" : ""
                }`}
              >
                {item.label}
                <span
                  aria-hidden
                  className={`absolute -bottom-[3px] left-0 h-px bg-emergency transition-all duration-500 ease-instrument ${
                    active ? "w-full opacity-100" : "w-0 opacity-0"
                  }`}
                />
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            className="flex items-center border border-hairline px-2.5 py-1.5 font-mono text-[0.55rem] uppercase tracking-[0.14em] text-muted transition-colors duration-500 ease-instrument hover:border-ink/40 hover:text-ink"
          >
            {theme === "dark" ? "Light" : "Dark"}
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("clearpath:palette"))}
            title="Command palette"
            className="flex items-center gap-2 border border-hairline px-2.5 py-1.5 font-mono text-[0.55rem] uppercase tracking-[0.14em] text-muted transition-colors duration-500 ease-instrument hover:border-ink/40 hover:text-ink"
          >
            <GlyphCommand size={12} />
            <span className="sr-only sm:not-sr-only">Search</span>
            <span aria-hidden className="text-ink">⌘K</span>
          </button>
          <span className="hidden sm:inline-flex">
            <SourceTag source={status} error={error} />
          </span>
          <Link href="/simulator" className="btn btn-ghost hidden min-h-[34px] px-3 text-[0.6rem] lg:inline-flex">
            Launch simulator
          </Link>
        </div>
      </div>
      <nav aria-label="Primary mobile" className="shell flex gap-5 overflow-x-auto pb-3 md:hidden">
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={pathname === item.href ? "page" : undefined}
            className={`mono-label whitespace-nowrap py-1 text-[0.58rem] transition-colors duration-500 ease-instrument hover:text-ink ${
              pathname === item.href ? "text-ink" : ""
            }`}
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
