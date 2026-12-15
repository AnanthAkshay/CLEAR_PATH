"use client";

import { AnimatePresence, motion } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { GlyphCommand } from "./glyphs";

const EASE = [0.16, 1, 0.3, 1] as const;

const ITEMS = [
  { href: "/", label: "Overview", hint: "the case" },
  { href: "/simulator", label: "Simulator", hint: "run the grid" },
  { href: "/agents", label: "Agents", hint: "typed bus log" },
  { href: "/security", label: "Security", hint: "auth verdicts" },
  { href: "/benchmarks", label: "Benchmarks", hint: "measured runs" },
  { href: "/docs", label: "Docs", hint: "engineering record" },
  { href: "/styleguide", label: "Styleguide", hint: "tokens and primitives" },
];

/**
 * Global command palette. Owns Cmd+K everywhere except /docs, where the
 * documentation reader keeps its full-text search on the same shortcut.
 */
export function CommandPalette() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const docsOwnsShortcut = pathname.startsWith("/docs");

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return ITEMS;
    return ITEMS.filter((item) =>
      `${item.label} ${item.hint} ${item.href}`.toLowerCase().includes(needle),
    );
  }, [query]);

  useEffect(() => {
    setOpen(false);
    setQuery("");
    setActive(0);
  }, [pathname]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (docsOwnsShortcut) return;
        event.preventDefault();
        setOpen((current) => !current);
      }
      if (event.key === "Escape") setOpen(false);
    }
    function onRequest() {
      if (docsOwnsShortcut) return;
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("clearpath:palette", onRequest);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("clearpath:palette", onRequest);
    };
  }, [docsOwnsShortcut]);

  useEffect(() => {
    if (!open) return;
    setActive(0);
    const frame = window.requestAnimationFrame(() => input.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  function go(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
  }

  function onInputKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((current) => Math.min(results.length - 1, current + 1));
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(0, current - 1));
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const item = results[active];
      if (item) go(item.href);
    }
  }

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-[90] flex items-start justify-center bg-bg/85 px-4 pt-[14vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: EASE }}
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          onClick={() => setOpen(false)}
        >
          <motion.div
            className="w-full max-w-lg border border-hairline bg-surface"
            initial={{ y: -10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -10, opacity: 0 }}
            transition={{ duration: 0.4, ease: EASE }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
              <GlyphCommand size={13} className="text-muted" />
              <span className="mono-label text-[0.55rem]">Go to</span>
              <span className="mono-label ml-auto text-[0.5rem] text-ink">⌘K</span>
            </div>
            <input
              ref={input}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onInputKey}
              placeholder="Simulator, security, benchmarks…"
              aria-label="Go to page"
              className="w-full border-b border-hairline bg-transparent px-4 py-3 font-mono text-[0.72rem] text-ink placeholder:text-muted focus:outline-none"
            />
            <ul role="listbox" aria-label="Pages" className="max-h-[52vh] overflow-y-auto">
              {results.map((item, index) => (
                <li key={item.href} role="option" aria-selected={index === active}>
                  <button
                    type="button"
                    onClick={() => go(item.href)}
                    onMouseEnter={() => setActive(index)}
                    className={`flex w-full items-baseline justify-between gap-4 border-b border-hairline px-4 py-3 text-left transition-colors duration-300 ease-instrument ${
                      index === active ? "bg-[var(--hover-tint)]" : ""
                    }`}
                  >
                    <span className="text-[0.9rem] text-ink">{item.label}</span>
                    <span className="mono-label shrink-0 text-[0.5rem]">{item.hint}</span>
                  </button>
                </li>
              ))}
              {!results.length ? (
                <li className="px-4 py-6 font-mono text-[0.64rem] text-muted">no match</li>
              ) : null}
            </ul>
            <div className="mono-label flex justify-between px-4 py-2 text-[0.5rem]">
              <span>↑↓ MOVE · ENTER OPEN</span>
              <span>ESC CLOSE</span>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
