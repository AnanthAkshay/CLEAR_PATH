import Link from "next/link";
import { PROJECT_FACTS } from "@/lib/results";

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-hairline">
      <div className="shell grid gap-10 py-14 md:grid-cols-12">
        <div className="md:col-span-5">
          <div className="font-display text-2xl leading-none text-ink">ClearPath-lite</div>
          <p className="mt-4 max-w-[42ch] text-sm leading-relaxed text-muted">
            Software-only multi-agent ambulance preemption. Deterministic grid simulator, HMAC-gated
            security, distributed junction negotiation. Runs locally.
          </p>
          <div className="mono-label mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[0.6rem]">
            <span>{PROJECT_FACTS.tests} tests</span>
            <span>{PROJECT_FACTS.safetyViolations} safety violations</span>
            <span>{PROJECT_FACTS.meanImprovementPct}% mean improvement</span>
          </div>
        </div>
        <div className="md:col-span-3 md:col-start-7">
          <div className="mono-label">Console</div>
          <ul className="mt-4 space-y-2 text-sm text-muted">
            <li><Link className="transition-colors duration-500 ease-instrument hover:text-ink" href="/simulator">Simulator</Link></li>
            <li><Link className="transition-colors duration-500 ease-instrument hover:text-ink" href="/agents">Agents</Link></li>
            <li><Link className="transition-colors duration-500 ease-instrument hover:text-ink" href="/security">Security</Link></li>
            <li><Link className="transition-colors duration-500 ease-instrument hover:text-ink" href="/benchmarks">Benchmarks</Link></li>
            <li><Link className="transition-colors duration-500 ease-instrument hover:text-ink" href="/docs">Documentation</Link></li>
            <li><Link className="transition-colors duration-500 ease-instrument hover:text-ink" href="/styleguide">Styleguide</Link></li>
          </ul>
        </div>
        <div className="md:col-span-3">
          <div className="mono-label">Run it</div>
          <ul className="mt-4 space-y-2 text-sm text-muted">
            <li><code className="font-mono text-xs text-ink">uvicorn clearpath.api.server:app</code></li>
            <li><code className="font-mono text-xs text-ink">python -m pytest -q</code></li>
            <li>MIT License</li>
          </ul>
        </div>
      </div>
      <div className="shell flex flex-wrap items-center justify-between gap-3 border-t border-hairline py-5">
        <span className="mono-label text-[0.55rem]">CLEARPATH-LITE / OPERATIONS SURFACE</span>
        <span className="mono-label text-[0.55rem]">DATA FROM THE LOCAL ENGINE</span>
      </div>
    </footer>
  );
}
