"use client";

import { marked } from "marked";
import { useEffect, useMemo, useRef, useState } from "react";
import { GlyphCommand } from "./glyphs";
import { SectionLabel } from "./primitives";

export interface DocEntry {
  slug: string;
  title: string;
  content: string;
}

interface Heading {
  level: number;
  text: string;
  index: number;
}

function headingsOf(markdown: string): Heading[] {
  // Docs are authored on Windows, so lines can end in CRLF; strip the CR or the
  // "$" anchor never matches and the outline comes back empty.
  const lines = markdown.split(/\r?\n/);
  const headings: Heading[] = [];
  let insideFence = false;
  for (const line of lines) {
    if (line.trimStart().startsWith("```")) {
      insideFence = !insideFence;
      continue;
    }
    if (insideFence) continue;
    const match = /^(#{2,3})\s+(.*)$/.exec(line);
    if (match) {
      headings.push({
        level: match[1].length,
        text: match[2].replace(/[#*_`]/g, "").trim(),
        index: headings.length,
      });
    }
  }
  return headings;
}

export function DocsReader({ docs }: { docs: DocEntry[] }) {
  const [slug, setSlug] = useState(docs[0]?.slug ?? "");
  const [query, setQuery] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const paletteInput = useRef<HTMLInputElement>(null);
  const article = useRef<HTMLDivElement>(null);

  const current = docs.find((doc) => doc.slug === slug) ?? docs[0];

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (event.key === "Escape") setPaletteOpen(false);
    }
    function onRequest() {
      setPaletteOpen(true);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("clearpath:palette", onRequest);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("clearpath:palette", onRequest);
    };
  }, []);

  useEffect(() => {
    if (paletteOpen) paletteInput.current?.focus();
  }, [paletteOpen]);

  useEffect(() => {
    article.current?.scrollTo({ top: 0 });
  }, [slug]);

  const headings = useMemo(() => (current ? headingsOf(current.content) : []), [current]);

  const html = useMemo(() => {
    if (!current) return "";
    return marked.parse(current.content, { async: false }) as string;
  }, [current]);

  const visibleDocs = useMemo(() => {
    if (!query.trim()) return docs;
    const needle = query.toLowerCase();
    return docs.filter(
      (doc) =>
        doc.title.toLowerCase().includes(needle) ||
        doc.slug.includes(needle) ||
        doc.content.toLowerCase().includes(needle),
    );
  }, [docs, query]);

  function openFirstPaletteResult() {
    const first = paletteResults[0];
    if (!first) return;
    setSlug(first.slug);
    setPaletteOpen(false);
    setPaletteQuery("");
  }

  const paletteResults = useMemo(() => {
    if (!paletteQuery.trim()) return docs.slice(0, 8);
    const needle = paletteQuery.toLowerCase();
    return docs
      .filter(
        (doc) =>
          doc.title.toLowerCase().includes(needle) ||
          doc.content.toLowerCase().includes(needle),
      )
      .slice(0, 8);
  }, [docs, paletteQuery]);

  function scrollToHeading(index: number) {
    const nodes = article.current?.querySelectorAll(".prose-docs h2, .prose-docs h3");
    const node = nodes?.[index] as HTMLElement | undefined;
    node?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (!current) {
    return (
      <div className="shell py-20">
        <SectionLabel>Docs</SectionLabel>
        <p className="mt-4 text-sm text-muted">No markdown documents were found in docs/.</p>
      </div>
    );
  }

  return (
    <div className="grid min-w-0 gap-10 lg:grid-cols-[248px_minmax(0,1fr)_236px]">
      {/* Document index */}
      <aside className="min-w-0 lg:sticky lg:top-24 lg:h-[calc(100vh-8rem)] lg:overflow-y-auto">
        <SectionLabel index="A">Library</SectionLabel>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter documents"
          aria-label="Filter documents"
          className="mt-4 w-full border border-hairline bg-transparent px-3 py-2 font-mono text-[0.66rem] text-ink placeholder:text-muted focus:border-ink/40"
        />
        <nav aria-label="Documents" className="mt-4">
          {visibleDocs.map((doc) => (
            <button
              key={doc.slug}
              type="button"
              onClick={() => setSlug(doc.slug)}
              aria-current={doc.slug === current.slug ? "page" : undefined}
              className={`flex w-full items-baseline justify-between gap-3 border-b border-hairline py-2 text-left transition-colors duration-500 ease-instrument ${
                doc.slug === current.slug ? "text-ink" : "text-muted hover:text-ink"
              }`}
            >
              <span className="truncate text-[0.8rem]">{doc.title}</span>
              <span className="font-mono text-[0.52rem] uppercase tracking-[0.08em]">
                {doc.slug === current.slug ? "OPEN" : ""}
              </span>
            </button>
          ))}
          {!visibleDocs.length ? (
            <p className="py-4 font-mono text-[0.62rem] text-muted">no match</p>
          ) : null}
        </nav>
      </aside>

      {/* Article */}
      <div className="min-w-0">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
          <span className="mono-label text-[0.56rem]">DOCS / {current.slug.toUpperCase()}</span>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex items-center gap-2 border border-hairline px-2.5 py-1.5 font-mono text-[0.58rem] uppercase tracking-[0.08em] text-muted transition-colors duration-500 ease-instrument hover:border-ink/40 hover:text-ink"
          >
            <GlyphCommand size={12} /> Search <span className="text-[0.5rem]">⌘K</span>
          </button>
        </div>
        <div
          ref={article}
          className="prose-docs max-h-none overflow-visible lg:max-h-[calc(100vh-12rem)] lg:overflow-y-auto lg:pr-4"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>

      {/* Outline */}
      <aside className="hidden min-w-0 lg:sticky lg:top-24 lg:block lg:h-[calc(100vh-8rem)] lg:overflow-y-auto">
        <SectionLabel index="B">On this page</SectionLabel>
        <nav aria-label="Outline" className="mt-4">
          {headings.map((heading) => (
            <button
              key={`${heading.text}-${heading.index}`}
              type="button"
              onClick={() => scrollToHeading(heading.index)}
              className={`block w-full truncate py-1.5 text-left text-[0.72rem] leading-snug transition-colors duration-500 ease-instrument hover:text-ink ${
                heading.level === 3 ? "pl-3 text-muted" : "text-soft"
              }`}
            >
              {heading.text}
            </button>
          ))}
          {!headings.length ? (
            <p className="font-mono text-[0.6rem] text-muted">no headings</p>
          ) : null}
        </nav>
      </aside>

      {paletteOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-start justify-center bg-bg/80 px-4 pt-[12vh] backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Search documentation"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="w-full max-w-xl border border-hairline bg-surface"
            onClick={(event) => event.stopPropagation()}
          >
            <input
              ref={paletteInput}
              value={paletteQuery}
              onChange={(event) => setPaletteQuery(event.target.value)}
              placeholder="Search HMAC, recovery, A*, metrics…"
              aria-label="Search documentation"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  openFirstPaletteResult();
                }
              }}
              className="w-full border-b border-hairline bg-transparent px-4 py-3 font-mono text-[0.72rem] text-ink placeholder:text-muted focus:outline-none"
            />
            <div className="max-h-[52vh] overflow-y-auto">
              {paletteResults.map((doc) => (
                <button
                  key={doc.slug}
                  type="button"
                  onClick={() => {
                    setSlug(doc.slug);
                    setPaletteOpen(false);
                    setPaletteQuery("");
                  }}
                  className="block w-full border-b border-hairline px-4 py-3 text-left transition-colors duration-300 ease-instrument hover:bg-[var(--hover-tint)]"
                >
                  <span className="block text-[0.9rem] text-ink">{doc.title}</span>
                  <span className="mono-label mt-1 block truncate text-[0.52rem]">
                    {doc.content.replace(/[#*`]/g, " ").slice(0, 96)}
                  </span>
                </button>
              ))}
              {!paletteResults.length ? (
                <p className="px-4 py-6 font-mono text-[0.64rem] text-muted">no match</p>
              ) : null}
            </div>
            <div className="mono-label flex justify-between px-4 py-2 text-[0.5rem]">
              <span>ENTER TO OPEN</span>
              <span>ESC TO CLOSE</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
