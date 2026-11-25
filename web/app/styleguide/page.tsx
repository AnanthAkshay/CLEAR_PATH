import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PacketTrail } from "@/components/PacketTrail";
import { Button, HairlineGrid, SectionLabel, Stat, Tag } from "@/components/primitives";
import { Body, Caption, Display, InlineCode, Lede, MonoValue } from "@/components/typography";

export const metadata: Metadata = {
  title: "Styleguide — ClearPath-lite",
  description:
    "The ClearPath-lite design system: colour tokens, type scale, section labels, buttons, tags, stats and the hairline grid.",
};

const COLOR_TOKENS = [
  { token: "bg", cssVar: "--bg", value: "#0A0C0F", use: "Page background" },
  { token: "surface", cssVar: "--surface", value: "#11141A", use: "Raised panels" },
  { token: "hairline", cssVar: "--hairline", value: "rgba(255, 255, 255, 0.08)", use: "Every border and divider" },
  { token: "text", cssVar: "--text", value: "#E8E6E1", use: "Primary text" },
  { token: "muted", cssVar: "--muted", value: "#8A8F98", use: "Secondary text, captions" },
  { token: "emergency", cssVar: "--emergency", value: "#FF4D2E", use: "Ambulance, alerts, blocked, rejected" },
  { token: "signal", cssVar: "--signal", value: "#2BE38A", use: "Green wave, success, accepted" },
];

const DURATIONS = [
  { token: "0.4s", name: "micro", use: "Hover, focus, a tag changing state" },
  { token: "0.8s", name: "component", use: "Panel reveal, page wipe, numeral swap" },
  { token: "1.2s", name: "scene", use: "Camera move, corridor drawing, boot reveal" },
];

function Specimen({
  name,
  note,
  meta,
  children,
}: {
  name: string;
  note?: string;
  meta?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-5 border-t border-hairline py-9 md:grid-cols-12">
      <div className="md:col-span-3">
        <div className="font-mono text-[0.8rem] text-ink">{name}</div>
        {meta ? <div className="mono-label mt-1 text-[0.5rem]">{meta}</div> : null}
        {note ? (
          <p className="mt-3 max-w-[28ch] text-xs leading-relaxed text-muted">{note}</p>
        ) : null}
      </div>
      <div className="min-w-0 md:col-span-9">{children}</div>
    </div>
  );
}

export default function StyleguidePage() {
  return (
    <div className="shell py-16">
      {/* Masthead */}
      <div className="grid gap-8 border-b border-hairline pb-12 md:grid-cols-12">
        <div className="md:col-span-7">
          <SectionLabel index="00">Styleguide</SectionLabel>
          <Display as="h1" size="xl" className="mt-5 max-w-[18ch]">
            The instrument, disassembled.
          </Display>
        </div>
        <div className="md:col-span-4 md:col-start-9">
          <Lede className="text-[15px]">
            Every token, type level and primitive in one place. Built from{" "}
            <InlineCode>docs/design.md</InlineCode>; tokens live in{" "}
            <InlineCode>app/globals.css</InlineCode> and are mapped in{" "}
            <InlineCode>tailwind.config.ts</InlineCode>.
          </Lede>
          <Caption className="mt-5 text-[0.55rem]">MISSION CONTROL MEETS CARTOGRAPHY</Caption>
        </div>
      </div>

      {/* Colour */}
      <section className="grid gap-8 py-14 md:grid-cols-12">
        <div className="md:col-span-3">
          <SectionLabel index="01">Colour</SectionLabel>
          <p className="mt-4 max-w-[26ch] text-sm leading-relaxed text-muted">
            Seven tokens. Two accents, and they never trade meaning: red is emergency, green is
            cleared.
          </p>
        </div>
        <div className="md:col-span-9">
          {COLOR_TOKENS.map((color) => (
            <div
              key={color.token}
              className="grid grid-cols-[40px_1fr_auto] items-center gap-4 border-t border-hairline py-3 last:border-b sm:grid-cols-[40px_180px_1fr_auto]"
            >
              <span className="block h-9 w-9 border border-hairline bg-surface">
                <span className="block h-full w-full" style={{ background: `var(${color.cssVar})` }} />
              </span>
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-[0.78rem] text-ink">{color.token}</span>
                <span className="mono-label text-[0.48rem]">{color.cssVar}</span>
              </div>
              <span className="hidden text-xs leading-relaxed text-muted sm:block">{color.use}</span>
              <code className="font-mono text-[0.64rem] text-muted">{color.value}</code>
            </div>
          ))}
          <p className="mt-5 text-xs leading-relaxed text-muted">
            Not in the system: purple, blue gradients, coloured glows, gradient text, glassmorphism.
            Bloom is reserved for the ambulance and signal markers in the 3D scene.
          </p>
        </div>
      </section>

      {/* Typography */}
      <section className="grid gap-8 border-t border-hairline py-14 md:grid-cols-12">
        <div className="md:col-span-3">
          <SectionLabel index="02">Typography</SectionLabel>
          <p className="mt-4 max-w-[26ch] text-sm leading-relaxed text-muted">
            Instrument Serif carries voice. Geist carries reading. JetBrains Mono carries
            instruments — labels, numbers, telemetry, code.
          </p>
        </div>
        <div className="md:col-span-9">
          <Specimen name="Display / hero" meta="INSTRUMENT SERIF 400 · -0.02EM">
            <p className="font-display text-[clamp(2.6rem,6vw,4.8rem)] leading-[0.88] text-ink">
              Every second, <em className="italic">cleared.</em>
            </p>
          </Specimen>

          <Specimen name="Display / section" meta="INSTRUMENT SERIF 400 · 1.02 LINE">
            <Display size="lg">Decoupled by a typed message bus.</Display>
          </Specimen>

          <Specimen name="Lede" meta="GEIST 400 · 17PX · 68CH MEASURE">
            <Lede>
              Four autonomous agents authenticate an ambulance, route it past congestion, and
              pre-clear the corridor ahead of it. Civilian traffic is repaid afterwards.
            </Lede>
          </Specimen>

          <Specimen name="Body" meta="GEIST 400 · 15–18PX">
            <Body>
              All state-mutating endpoints are guarded by an async lock, so concurrent clients
              serialise instead of corrupting the tick. None of these numbers are estimates: they
              come from <InlineCode>GET /metrics</InlineCode>.
            </Body>
          </Specimen>

          <Specimen name="Caption" meta="JETBRAINS MONO 500 · 11PX · 0.18EM · UPPERCASE">
            <div className="space-y-3">
              <Caption>01 / SECURITY AGENT</Caption>
              <Caption className="text-ink">AMBULANCE_TRAVEL_TIME_S</Caption>
              <Caption>RISK ≤ 0.6 · HMAC-SHA256</Caption>
            </div>
          </Specimen>

          <Specimen name="Mono value" meta="JETBRAINS MONO · TABULAR FIGURES">
            <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
              <MonoValue className="text-2xl">39.0 s</MonoValue>
              <MonoValue className="text-2xl">+61.8%</MonoValue>
              <MonoValue className="text-sm">security_attack_block_rate 1.000</MonoValue>
            </div>
          </Specimen>
        </div>
      </section>

      {/* Components */}
      <section className="border-t border-hairline pt-14">
        <div className="grid gap-8 md:grid-cols-12">
          <div className="md:col-span-3">
            <SectionLabel index="03">Components</SectionLabel>
            <p className="mt-4 max-w-[26ch] text-sm leading-relaxed text-muted">
              Built once in <InlineCode>components/</InlineCode>, reused across every route.
            </p>
          </div>
          <div className="md:col-span-9">
            <Specimen
              name="SectionLabel"
              meta="CAPTION + INDEX"
              note="The chapter marker at the top of every block. Index in text colour, a 20px hairline rule, then the mono caption."
            >
              <div className="space-y-6">
                <SectionLabel index="01">The numbers</SectionLabel>
                <SectionLabel index="04">Security moment</SectionLabel>
                <SectionLabel>Without an index</SectionLabel>
              </div>
            </Specimen>

            <Specimen
              name="Button"
              meta="PRIMARY / GHOST / DISABLED"
              note="44px minimum height, 2px radius, mono uppercase. Hover moves ghost to signal; focus is a 1px signal outline at 3px offset."
            >
              <div className="flex flex-wrap items-center gap-4">
                <Button>Launch simulator</Button>
                <Button variant="ghost">Read the docs</Button>
                <Button disabled>Reset</Button>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-4 border-t border-hairline pt-5">
                <span className="mono-label text-[0.5rem]">STATES</span>
                <span className="btn btn-primary pointer-events-none border-[var(--emergency-hover)] bg-[var(--emergency-hover)]">
                  Hover / primary
                </span>
                <span className="btn btn-ghost pointer-events-none border-signal text-signal">
                  Hover / ghost
                </span>
                <span className="btn btn-ghost pointer-events-none outline outline-1 outline-offset-[3px] outline-signal">
                  Focus
                </span>
              </div>
            </Specimen>

            <Specimen
              name="Tag"
              meta="ACCEPT / REJECT / ACTIVE / PRE-CLEAR / NEUTRAL"
              note="Status is never colour alone: the label text states the verdict. Used for verdicts, policy state and actuator state."
            >
              <div className="flex flex-wrap items-center gap-3">
                <Tag tone="accept">ACCEPT</Tag>
                <Tag tone="reject">REJECT</Tag>
                <Tag tone="active">ACTIVE</Tag>
                <Tag tone="preclear">PRE-CLEAR</Tag>
                <Tag tone="neutral">HOLD</Tag>
                <Tag tone="reject">TOKEN</Tag>
                <Tag tone="reject">CONTINUITY</Tag>
                <Tag tone="accept">ALLOWED</Tag>
              </div>
            </Specimen>

            <Specimen
              name="Stat"
              meta="NUMERAL + MONO CAPTION"
              note="Default is the mono treatment for telemetry. The display variant is the Instrument Serif numeral called for by design.md §3 and §7."
            >
              <div className="grid gap-8 sm:grid-cols-2">
                <Stat
                  label="MONO / TELEMETRY"
                  value="39.0"
                  unit="s"
                  note="Tabular figures keep columns from shifting as values update."
                />
                <Stat
                  variant="display"
                  label="DISPLAY / EDITORIAL"
                  value="39"
                  unit="s"
                  note="Serif numeral, used where a number is the headline."
                />
              </div>
              <div className="mt-8 grid gap-8 border-t border-hairline pt-6 sm:grid-cols-3">
                <Stat label="Stops" value="0" unit="stops" />
                <Stat label="Attack block rate" value="100" unit="%" />
                <Stat label="Seed sweep" value="+58.51" unit="% mean" />
              </div>
            </Specimen>

            <Specimen
              name="HairlineGrid"
              meta="12 COLUMNS · 1PX RULES"
              note="Layout scaffolding, drawn rather than implied. Decorative only, never interactive."
            >
              <div className="relative h-44 border border-hairline">
                <HairlineGrid />
                <div className="absolute inset-x-0 bottom-0 flex items-end justify-between p-4">
                  <Caption>12 columns</Caption>
                  <Caption>no shadows</Caption>
                </div>
              </div>
              <div className="relative mt-4 h-28 border border-hairline">
                <HairlineGrid columns={6} className="opacity-70" />
                <div className="absolute inset-x-0 bottom-0 flex items-end justify-between p-4">
                  <Caption>6 columns / compact</Caption>
                </div>
              </div>
            </Specimen>
          </div>
        </div>
      </section>

      {/* Motion */}
      <section className="mt-14 grid gap-8 border-t border-hairline py-14 md:grid-cols-12">
        <div className="md:col-span-3">
          <SectionLabel index="04">Motion</SectionLabel>
          <p className="mt-4 max-w-[26ch] text-sm leading-relaxed text-muted">
            One easing: <InlineCode>cubic-bezier(0.16, 1, 0.3, 1)</InlineCode>. Motion carries
            meaning or it does not ship.
          </p>
        </div>
        <div className="md:col-span-9">
          <div className="border-t border-hairline">
            {DURATIONS.map((duration) => (
              <div
                key={duration.name}
                className="grid grid-cols-[72px_1fr] items-baseline gap-4 border-b border-hairline py-3 sm:grid-cols-[72px_120px_1fr]"
              >
                <MonoValue className="text-sm">{duration.token}</MonoValue>
                <span className="mono-label text-[0.55rem] text-ink">{duration.name}</span>
                <span className="text-xs leading-relaxed text-muted">{duration.use}</span>
              </div>
            ))}
          </div>

          <div className="mt-8 border border-hairline p-6">
            <div className="flex items-center justify-between">
              <Caption className="text-[0.55rem]">MEANINGFUL MOTION / A PACKET MOVES</Caption>
              <Caption className="text-[0.55rem]">1.2S · REPEAT</Caption>
            </div>
            <PacketTrail steps={["AMBULANCE", "SECURITY", "BUS", "DISPATCHER", "JUNCTIONS", "GUIDANCE"]} />
          </div>

          <div className="mt-5 grid gap-x-8 gap-y-2 sm:grid-cols-2">
            <div className="flex items-start gap-2 border-t border-hairline pt-3">
              <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 bg-signal" />
              <p className="text-xs leading-relaxed text-muted">
                Animate state changes: a signal flipping green, a route drawing, a verdict landing.
              </p>
            </div>
            <div className="flex items-start gap-2 border-t border-hairline pt-3">
              <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 bg-emergency" />
              <p className="text-xs leading-relaxed text-muted">
                No decorative fade-up on every element. Under{" "}
                <InlineCode>prefers-reduced-motion</InlineCode>, motion becomes a static state or a
                crossfade.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Rules */}
      <section className="grid gap-8 border-t border-hairline py-14 md:grid-cols-12">
        <div className="md:col-span-3">
          <SectionLabel index="05">Rules</SectionLabel>
        </div>
        <div className="grid gap-10 md:col-span-9 md:grid-cols-2">
          <div>
            <Caption className="text-ink">DO</Caption>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted">
              <li>Hairlines and whitespace instead of cards and shadows.</li>
              <li>Mono captions in uppercase with 0.14–0.18em tracking.</li>
              <li>Asymmetric 12-column compositions with a deliberate empty column.</li>
              <li>Real metric names and real numbers, sourced from the engine or docs/RESULTS.md.</li>
              <li>Visible focus states and full keyboard navigation.</li>
            </ul>
          </div>
          <div>
            <Caption className="text-ink">DON'T</Caption>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted">
              <li>Purple or blue gradients, gradient text, coloured glows.</li>
              <li>Glassmorphism, heavy rounding, drop shadows.</li>
              <li>Emoji as icons, or generic icon-library glyphs.</li>
              <li>Three equal rounded cards in a row.</li>
              <li>Stock placeholder copy or invented benchmark values.</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
