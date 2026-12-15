import Link from "next/link";
import { AgentStages } from "@/components/AgentStages";
import { BenchmarkChart } from "@/components/BenchmarkChart";
import { LandingHero } from "@/components/LandingHero";
import { NetworkDiagram } from "@/components/NetworkDiagram";
import { NumbersScene } from "@/components/NumbersScene";
import { SecurityReplay } from "@/components/SecurityReplay";
import { GlyphArrow, GlyphBus } from "@/components/glyphs";
import { Button, SectionLabel, Stat, Tag } from "@/components/primitives";
import { ATTACK_MATRIX, SCENARIO_EMERGENCY, PROJECT_FACTS } from "@/lib/results";

export default function LandingPage() {
  return (
    <>
      {/* Hero */}
      <LandingHero />

      {/* The numbers */}
      <NumbersScene />

      {/* Four agents */}
      <AgentStages />

      {/* Security moment */}
      <section className="border-b border-hairline">
        <div className="shell grid gap-12 py-24 md:grid-cols-12">
          <div className="md:col-span-4">
            <SectionLabel index="04">Security moment</SectionLabel>
            <h2 className="mt-6 font-display text-[clamp(2rem,3.4vw,3rem)] leading-[1.02] text-ink">
              A spoofed request stops at the gate.
            </h2>
            <p className="mt-5 max-w-[38ch] text-sm leading-relaxed text-muted">
              Six injected attacks, six rejections, one legitimate request admitted. Zero signal
              overrides leaked from a rejected request.
            </p>
            <div className="mt-8 grid grid-cols-2 gap-6 border-t border-hairline pt-5">
              <Stat label="Attack block rate" value="100" unit="%" />
              <Stat label="False positives" value="0" unit="%" />
            </div>
            <Link
              href="/security"
              className="mono-label mt-8 inline-flex items-center gap-2 text-ink transition-colors duration-500 ease-instrument hover:text-signal"
            >
              Attack log <GlyphArrow size={14} />
            </Link>
          </div>
          <div className="md:col-span-7 md:col-start-6">
            <SecurityReplay compact />
            <div className="mt-6 grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {ATTACK_MATRIX.slice(0, 4).map((attack) => (
                <div key={attack.vector} className="flex items-center justify-between gap-3 border-b border-hairline py-2">
                  <span className="truncate text-xs text-muted">{attack.vector}</span>
                  <Tag tone={attack.verdict === "BLOCKED" ? "reject" : "accept"}>{attack.verdict}</Tag>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Benchmarks */}
      <section className="border-b border-hairline">
        <div className="shell grid gap-12 py-24 md:grid-cols-12">
          <div className="md:col-span-5">
            <SectionLabel index="05">Benchmarks</SectionLabel>
            <h2 className="mt-6 font-display text-[clamp(2rem,3.4vw,3rem)] leading-[1.02] text-ink">
              Measured, not asserted.
            </h2>
            <p className="mt-5 max-w-[42ch] text-sm leading-relaxed text-muted">
              600-tick normal runs, a 3-way policy comparison, and a five-seed sweep. Every number on
              this surface comes from a documented run.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button href="/benchmarks" variant="ghost">
                Open benchmarks <GlyphArrow size={14} />
              </Button>
            </div>
            <div className="mt-10 grid grid-cols-2 gap-8 border-t border-hairline pt-6">
              <Stat
                label="Mean improvement / 5 seeds"
                value={PROJECT_FACTS.meanImprovementPct}
                unit="%"
              />
              <Stat
                label="Throughput recovery"
                value={(SCENARIO_EMERGENCY.clearpath.throughput_recovery_ratio * 100).toFixed(1)}
                unit="% of baseline"
              />
            </div>
          </div>

          <div className="md:col-span-7 md:col-start-6">
            <BenchmarkChart />

            <div className="mt-8 border border-hairline p-5">
              <div className="mono-label flex items-center justify-between">
                <span>SCENARIO 2 / PREEMPTION ON VS OFF</span>
                <Tag tone="accept">-{SCENARIO_EMERGENCY.improvementPct.toFixed(1)}%</Tag>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-4">
                <div>
                  <div className="mono-label text-[0.5rem]">BASELINE</div>
                  <div className="font-display text-2xl text-ink">
                    {SCENARIO_EMERGENCY.baseline.ambulance_travel_time_s.toFixed(0)} s
                  </div>
                </div>
                <div>
                  <div className="mono-label text-[0.5rem]">CLEARPATH</div>
                  <div className="font-display text-2xl text-signal">
                    {SCENARIO_EMERGENCY.clearpath.ambulance_travel_time_s.toFixed(0)} s
                  </div>
                </div>
                <div>
                  <div className="mono-label text-[0.5rem]">STOPS</div>
                  <div className="font-display text-2xl text-ink">
                    {SCENARIO_EMERGENCY.baseline.ambulance_stops} →{" "}
                    {SCENARIO_EMERGENCY.clearpath.ambulance_stops}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* RL policy */}
      <section className="border-b border-hairline">
        <div className="shell grid gap-12 py-24 md:grid-cols-12">
          <div className="md:col-span-4">
            <SectionLabel index="06">RL policy</SectionLabel>
            <h2 className="mt-6 font-display text-[clamp(2rem,3.4vw,3rem)] leading-[1.02] text-ink">
              Learned, then masked.
            </h2>
            <p className="mt-5 max-w-[38ch] text-sm leading-relaxed text-muted">
              One Q-network shared by all nine junctions. Four actions: hold, switch, extend,
              preempt-green. The safety state machine removes every illegal action before selection,
              so conflicting greens are impossible rather than penalised.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {["hold", "switch", "extend", "preempt-green"].map((action, index) => (
                <Tag key={action} tone={index === 3 ? "accept" : "neutral"}>
                  {String(index)} / {action}
                </Tag>
              ))}
            </div>
          </div>

          <div className="md:col-span-7 md:col-start-6">
            <div className="border border-hairline bg-surface/30 p-6">
              <div className="mono-label flex items-center justify-between">
                <span>LEGACY DQN · 11 → 64 → 32 → 4</span>
                <span className="text-ink">PURE NUMPY</span>
              </div>
              <NetworkDiagram />
              <div className="mt-4 grid gap-3 border-t border-hairline pt-4 sm:grid-cols-3">
                <div>
                  <div className="mono-label text-[0.5rem]">TRAVEL</div>
                  <div className="font-display text-2xl text-ink">39 s</div>
                </div>
                <div>
                  <div className="mono-label text-[0.5rem]">VS BASELINE</div>
                  <div className="font-display text-2xl text-signal">+61.8%</div>
                </div>
                <div>
                  <div className="mono-label text-[0.5rem]">VIOLATIONS</div>
                  <div className="font-display text-2xl text-ink">0</div>
                </div>
              </div>
            </div>
            <p className="mono-label mt-3 text-[0.54rem]">
              HISTORICAL RUN / 3x3 GRID / 160 TICKS / SEED 42
            </p>
          </div>
        </div>
      </section>

      {/* Quickstart */}
      <section>
        <div className="shell grid gap-12 py-24 md:grid-cols-12">
          <div className="md:col-span-4">
            <SectionLabel index="07">Quickstart</SectionLabel>
            <h2 className="mt-6 font-display text-[clamp(2rem,3.4vw,3rem)] leading-[1.02] text-ink">
              Local. Deterministic. No hosted services.
            </h2>
            <p className="mt-5 max-w-[38ch] text-sm leading-relaxed text-muted">
              Python 3.10+ for the engine and API. Node for this surface. The simulator is pure
              Python and seeded, so a run reproduces exactly.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button href="/docs">Open the docs</Button>
              <Button href="/simulator" variant="ghost">
                Run the grid
              </Button>
            </div>
          </div>

          <div className="md:col-span-7 md:col-start-6">
            <div className="border border-hairline bg-code">
              <div className="flex items-center justify-between border-b border-hairline px-5 py-3">
                <span className="mono-label text-[0.56rem]">TERMINAL</span>
                <span className="flex gap-1.5" aria-hidden>
                  <span className="h-1.5 w-1.5 bg-muted/40" />
                  <span className="h-1.5 w-1.5 bg-muted/40" />
                  <span className="h-1.5 w-1.5 bg-emergency" />
                </span>
              </div>
              <pre className="overflow-x-auto px-5 py-5 font-mono text-[0.76rem] leading-[1.95] text-soft">
                <code>{`# engine + API
pip install -r requirements.txt
python -m uvicorn clearpath.api.server:app \\
  --host 127.0.0.1 --port 8000

# benchmark scenarios
python -m clearpath.scenarios.run_all

# this surface
cd web
npm install
npm run dev   # http://localhost:3000

# verification
python -m pytest -q   # ${PROJECT_FACTS.tests} passed`}</code>
              </pre>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="border-t border-hairline pt-3">
                <div className="mono-label text-[0.52rem]">SIMULATOR</div>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  IDM-lite car following, fixed 60 s cycles, Poisson arrivals on a 6x6 Manhattan grid.
                </p>
              </div>
              <div className="border-t border-hairline pt-3">
                <div className="mono-label text-[0.52rem]">BUS</div>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  <GlyphBus size={13} className="mr-1 inline-block align-[-2px]" />
                  In-process typed messages with latency, logging and drop injection.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
