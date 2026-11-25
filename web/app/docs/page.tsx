import fs from "node:fs/promises";
import path from "node:path";
import { DocsReader, type DocEntry } from "@/components/DocsReader";
import { SectionLabel } from "@/components/primitives";

export const dynamic = "force-dynamic";

const ORDER = [
  "README",
  "ARCHITECTURE",
  "AGENTS",
  "SECURITY",
  "API",
  "METRICS",
  "RESULTS",
  "RL_POLICY",
  "TESTING",
  "SETUP",
  "SIMULATION",
  "JUNCTION_PROTOCOL",
  "DISPATCHER_ALGORITHM",
  "MESSAGE_PROTOCOL",
  "DASHBOARD_GUIDE",
  "DEMO_SCRIPT",
  "PROJECT_REPORT",
  "design",
];

async function loadDocs(): Promise<DocEntry[]> {
  const directory = path.resolve(process.cwd(), "..", "docs");
  try {
    const files = await fs.readdir(directory);
    const markdown = files.filter((file) => file.endsWith(".md"));
    const entries = await Promise.all(
      markdown.map(async (file) => {
        const content = await fs.readFile(path.join(directory, file), "utf8");
        const slug = file.replace(/\.md$/, "");
        const titleMatch = /^#\s+(.+)$/m.exec(content);
        return {
          slug,
          title: titleMatch ? titleMatch[1].trim() : slug,
          content,
        };
      }),
    );

    const rank = (slug: string) => {
      const index = ORDER.indexOf(slug);
      return index === -1 ? ORDER.length : index;
    };

    return entries.sort((a, b) => rank(a.slug) - rank(b.slug) || a.slug.localeCompare(b.slug));
  } catch {
    return [];
  }
}

export default async function DocsPage() {
  const docs = await loadDocs();

  return (
    <div className="shell py-16">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-6 border-b border-hairline pb-8">
        <div>
          <SectionLabel index="05">Documentation</SectionLabel>
          <h1 className="mt-5 max-w-[20ch] font-display text-[clamp(2.4rem,5vw,3.6rem)] leading-[0.95] text-ink">
            The engineering record.
          </h1>
        </div>
        <p className="max-w-[42ch] text-sm leading-relaxed text-muted">
          {docs.length} documents read directly from{" "}
          <code className="font-mono text-ink">docs/</code>. The source of truth for architecture,
          security, protocol state machines and measured results.
        </p>
      </div>

      <DocsReader docs={docs} />
    </div>
  );
}
