"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import type { BusMessage } from "@/lib/api";
import { data, type Source } from "@/lib/adapter";
import { AGENT_GLYPHS, GlyphArrow, GlyphBus } from "./glyphs";
import { HairlineGrid, SectionLabel, SourceTag, Tag } from "./primitives";

type ParticipantKey = "amb" | "sec" | "bus" | "dis" | "jct" | "gui" | "sim";

const PARTICIPANTS: Array<{ key: ParticipantKey; label: string }> = [
  { key: "amb", label: "AMBULANCE" },
  { key: "sec", label: "SECURITY" },
  { key: "bus", label: "MESSAGEBUS" },
  { key: "dis", label: "DISPATCHER" },
  { key: "jct", label: "JUNCTIONS" },
  { key: "gui", label: "GUIDANCE" },
  { key: "sim", label: "SIMULATOR" },
];

interface Hop {
  from: ParticipantKey;
  to: ParticipantKey;
  type: string;
  note: string;
}

interface Agent {
  key: string;
  index: string;
  name: string;
  role: string;
  participant: ParticipantKey;
  glyph: keyof typeof AGENT_GLYPHS;
  matcher: RegExp;
  listens: string[];
  emits: string[];
  algorithm: string;
  constants: string[];
  flow: Hop[];
}

const AGENTS: Agent[] = [
  {
    key: "security",
    index: "01",
    name: "SecurityAgent",
    role: "Cryptographic and kinematic gatekeeper",
    participant: "sec",
    glyph: "security",
    matcher: /security/i,
    listens: ["PreemptionRequest", "Telemetry"],
    emits: ["AuthResult", "RevokePreemption"],
    algorithm:
      "Constant-time HMAC-SHA256 over vehicle_id|nonce|ts, a nonce replay cache, then speed, heading, road projection and spatio-temporal continuity checks. Hard reasons reject; soft deviations raise a risk score, capped at 0.6.",
    constants: ["token_ttl_s 60", "clock_skew_s 5", "position_tolerance 30 m", "rate limit 6/min"],
    flow: [
      { from: "amb", to: "sec", type: "PreemptionRequest", note: "token + telemetry" },
      { from: "sec", to: "bus", type: "AuthResult", note: "verdict, reasons, risk" },
      { from: "bus", to: "dis", type: "admitted only", note: "rejected requests stop here" },
    ],
  },
  {
    key: "dispatcher",
    index: "02",
    name: "DispatcherAgent",
    role: "Hospital triage and A* corridor planner",
    participant: "dis",
    glyph: "dispatcher",
    matcher: /dispatch/i,
    listens: ["AuthResult", "ReserveNack"],
    emits: ["RoutePlan", "EtaNotice"],
    algorithm:
      "Scores every qualified hospital on fixed normalised travel time and ER wait, solves density-aware A* to the best candidate, then projects per-junction arrival times along the corridor.",
    constants: ["alpha 0.7", "t_ref_travel 120 s", "t_ref_wait 1800 s", "reroute > 25%"],
    flow: [
      { from: "bus", to: "dis", type: "AuthResult", note: "authenticated = true" },
      { from: "dis", to: "bus", type: "RoutePlan", note: "path + per-junction ETA" },
      { from: "dis", to: "jct", type: "EtaNotice", note: "arrival time per junction" },
    ],
  },
  {
    key: "junction",
    index: "03",
    name: "JunctionAgent",
    role: "One distributed controller per intersection",
    participant: "jct",
    glyph: "junction",
    matcher: /^j_|junction/i,
    listens: ["EtaNotice", "ReserveCorridor", "GreenWavePrepare", "PassedNotice"],
    emits: ["ReserveAck", "ReserveNack", "RecoveryStarted", "RecoveryDone"],
    algorithm:
      "Assesses cross-street queues at the lookahead boundary, requests a reservation, forces yellow then all-red clearance, holds green under a hard cap, then repays the starved cross phase.",
    constants: ["window_s 25", "queue threshold 12", "hold cap 45 s", "recovery 20 s"],
    flow: [
      { from: "dis", to: "jct", type: "EtaNotice", note: "t_minus arrival" },
      { from: "jct", to: "bus", type: "ReserveAck / Nack", note: "consensus per junction" },
      { from: "jct", to: "sim", type: "SignalOverride", note: "hold, switch, extend" },
      { from: "sim", to: "jct", type: "PassedNotice", note: "release → recovery" },
    ],
  },
  {
    key: "guidance",
    index: "04",
    name: "GuidanceAgent",
    role: "Tactical civilian advisories",
    participant: "gui",
    glyph: "guidance",
    matcher: /guidance/i,
    listens: ["RoutePlan"],
    emits: ["GuidanceAdvisory"],
    algorithm:
      "Scans 150 m ahead of the ambulance, classifies civilian vehicles by lane and distance, emits a lane-level instruction, deduplicates identical advisories for 5 s, and updates the junction VMS boards.",
    constants: ["lookahead 150 m", "close 80 m", "dedup 5 s", "severity INFO/WARN/CRITICAL"],
    flow: [
      { from: "dis", to: "bus", type: "RoutePlan", note: "corridor to watch" },
      { from: "bus", to: "gui", type: "RoutePlan", note: "subscribed" },
      { from: "gui", to: "bus", type: "GuidanceAdvisory", note: "lane-level instruction" },
      { from: "bus", to: "sim", type: "VMS update", note: "board text per junction" },
    ],
  },
];

function useCounts(messages: BusMessage[]) {
  return useMemo(() => {
    const counts: Record<string, number> = {};
    for (const agent of AGENTS) {
      counts[agent.key] = messages.filter(
        (message) =>
          agent.matcher.test(String(message.sender ?? "")) ||
          agent.matcher.test(String(message.recipient ?? "")),
      ).length;
    }
    return counts;
  }, [messages]);
}

const EASE = [0.16, 1, 0.3, 1] as const;

function SequenceDiagram({ agent }: { agent: Agent }) {
  const reduced = useReducedMotion();
  const pct = (key: ParticipantKey) =>
    ((PARTICIPANTS.findIndex((participant) => participant.key === key) + 0.5) / PARTICIPANTS.length) *
    100;

  return (
    <div className="relative">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 top-10 hidden sm:block"
      >
        {PARTICIPANTS.map((participant) => (
          <span
            key={participant.key}
            className="absolute bottom-0 top-0 w-px"
            style={{
              left: `${pct(participant.key)}%`,
              background:
                participant.key === agent.participant ? "rgba(255,255,255,0.16)" : "var(--hairline)",
            }}
          />
        ))}
      </div>

      <ol
        className="relative grid gap-x-2"
        style={{ gridTemplateColumns: `repeat(${PARTICIPANTS.length}, minmax(0, 1fr))` }}
      >
        {PARTICIPANTS.map((participant, index) => {
          const active = participant.key === agent.participant;
          return (
            <li key={participant.key} className="min-w-0">
              <span
                className={`mono-label block text-[0.48rem] ${active ? "text-emergency" : ""}`}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span
                className={`mt-1 block truncate font-mono text-[0.56rem] uppercase tracking-[0.04em] ${
                  active ? "text-ink" : "text-muted"
                }`}
              >
                {participant.label}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="relative mt-7 space-y-1">
        {agent.flow.map((hop, index) => {
          const a = pct(hop.from);
          const b = pct(hop.to);
          const left = Math.min(a, b);
          const width = Math.abs(b - a);
          const forward = b > a;
          return (
            <div key={`${hop.from}-${hop.to}-${hop.type}`} className="relative h-11">
              <div
                className="absolute top-1/2 h-px"
                style={{
                  left: `${left}%`,
                  width: `${width}%`,
                  background: "rgba(255,255,255,0.16)",
                }}
              />
              <span
                aria-hidden
                className="absolute top-1/2 h-0 w-0"
                style={{
                  left: forward ? `${left + width}%` : `${left}%`,
                  borderTop: "3px solid transparent",
                  borderBottom: "3px solid transparent",
                  borderLeft: forward ? "4px solid rgba(255,255,255,0.35)" : undefined,
                  borderRight: forward ? undefined : "4px solid rgba(255,255,255,0.35)",
                  transform: "translate(-50%, -50%)",
                }}
              />
              {reduced ? (
                <span
                  className="absolute top-1/2 h-[5px] w-[5px] -translate-y-1/2 bg-emergency"
                  style={{ left: `${left + width / 2}%` }}
                />
              ) : (
                <motion.span
                  aria-hidden
                  className="absolute top-1/2 h-[5px] w-[5px] -translate-y-1/2 bg-emergency"
                  style={{ boxShadow: "0 0 8px var(--emergency)" }}
                  initial={{ left: `${left}%`, opacity: 0 }}
                  animate={{ left: [`${left}%`, `${left + width}%`], opacity: [0, 1, 1, 0] }}
                  transition={{
                    duration: 1.7,
                    times: [0, 0.1, 0.85, 1],
                    repeat: Infinity,
                    repeatDelay: 0.9,
                    delay: index * 0.3,
                    ease: EASE,
                  }}
                />
              )}
              <div
                className="absolute top-0"
                style={{
                  left: `${left}%`,
                  width: `${Math.max(width, 18)}%`,
                }}
              >
                <span className="block truncate font-mono text-[0.56rem] uppercase tracking-[0.05em] text-ink">
                  {hop.type}
                </span>
                <span className="block truncate font-mono text-[0.5rem] text-muted">{hop.note}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AgentsView() {
  const [messages, setMessages] = useState<BusMessage[]>([]);
  const [source, setSource] = useState<Source>("mock");
  const [error, setError] = useState<string | undefined>(undefined);
  const [active, setActive] = useState(AGENTS[0].key);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let live = true;

    async function pull() {
      const result = await data.messages(120);
      if (!live) return;
      setMessages(result.data);
      setSource(result.source);
      setError(result.error);
    }

    pull();
    const timer = window.setInterval(pull, 2500);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);

  const agent = AGENTS.find((entry) => entry.key === active) ?? AGENTS[0];
  const Glyph = AGENT_GLYPHS[agent.glyph];

  const packets = useMemo(() => {
    const list = [...messages].reverse();
    if (showAll) return list;
    return list.filter(
      (message) =>
        agent.matcher.test(String(message.sender ?? "")) ||
        agent.matcher.test(String(message.recipient ?? "")),
    );
  }, [messages, agent, showAll]);

  const counts = useCounts(messages);

  return (
    <div className="shell py-16">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <SectionLabel index="02">Agent bus</SectionLabel>
          <h1 className="mt-5 max-w-[20ch] font-display text-[clamp(2.4rem,5vw,4rem)] leading-[0.95] text-ink">
            Seven participants. One typed bus.
          </h1>
        </div>
        <div className="max-w-[38ch]">
          <p className="text-sm leading-relaxed text-muted">
            The ambulance, SecurityAgent, MessageBus, DispatcherAgent, JunctionAgents, GuidanceAgent
            and simulator exchange typed dataclasses. Pick an agent to trace its hops; every packet on
            the right came from <code className="font-mono text-[0.85em] text-ink">GET /messages</code>
            .
          </p>
          <div className="mt-3">
            <SourceTag source={source} error={error} />
          </div>
        </div>
      </div>

      {/* Agent selector */}
      <div className="mt-12 grid gap-px border border-hairline bg-hairline sm:grid-cols-2 lg:grid-cols-4">
        {AGENTS.map((entry) => {
          const EntryGlyph = AGENT_GLYPHS[entry.glyph];
          const selected = entry.key === active;
          return (
            <button
              key={entry.key}
              type="button"
              onClick={() => setActive(entry.key)}
              aria-pressed={selected}
              className={`flex items-start gap-3 bg-bg p-4 text-left transition-colors duration-500 ease-instrument ${
                selected ? "text-ink" : "text-muted hover:text-ink"
              }`}
            >
              <span className="mono-label pt-0.5 text-[0.55rem]">{entry.index}</span>
              <EntryGlyph size={18} className={selected ? "mt-0.5 text-emergency" : "mt-0.5"} />
              <span className="min-w-0">
                <span className="block font-mono text-[0.68rem] tracking-[0.02em]">{entry.name}</span>
                <span className="mt-1 block truncate text-[0.66rem] leading-snug text-muted">
                  {entry.role}
                </span>
              </span>
              <span className="ml-auto font-mono text-[0.58rem] tabular-nums text-muted">
                {counts[entry.key] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Sequence diagram */}
      <section className="relative mt-8 overflow-hidden border border-hairline bg-bg p-6">
        <HairlineGrid className="opacity-20" />
        <div className="relative flex flex-wrap items-baseline justify-between gap-3">
          <SectionLabel index="SEQ">
            <span className="inline-flex items-center gap-2">
              <GlyphBus size={12} /> {agent.name} message flow
            </span>
          </SectionLabel>
          <span className="font-mono text-[0.55rem] uppercase tracking-[0.1em] text-muted">
            {agent.flow.length} HOPS / AMB → SEC → BUS → DIS → JCT → GUI → SIM
          </span>
        </div>
        <div className="relative mt-6 overflow-x-auto">
          {/* Seven lifelines need room; on phones the diagram scrolls rather than cramping. */}
          <div className="min-w-[600px]">
            <SequenceDiagram agent={agent} />
          </div>
        </div>
      </section>

      <div className="mt-12 grid gap-12 lg:grid-cols-12">
        {/* Agent detail */}
        <article className="lg:col-span-7">
          <div className="flex items-start gap-4 border-b border-hairline pb-6">
            <span className="mono-label pt-1 text-[0.6rem] text-ink">{agent.index}</span>
            <Glyph size={24} className="mt-0.5 text-muted" />
            <div className="min-w-0">
              <h2 className="font-display text-3xl text-ink">{agent.name}</h2>
              <p className="mono-label mt-1 text-[0.55rem]">{agent.role}</p>
            </div>
          </div>

          <p className="mt-5 max-w-[62ch] text-sm leading-relaxed text-soft">{agent.algorithm}</p>

          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <div>
              <div className="mono-label text-[0.5rem]">LISTENS</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {agent.listens.map((item) => (
                  <Tag key={item}>{item}</Tag>
                ))}
              </div>
            </div>
            <div>
              <div className="mono-label text-[0.5rem]">EMITS</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {agent.emits.map((item) => (
                  <Tag key={item} tone="accept">
                    {item}
                  </Tag>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-x-5 gap-y-1 border-t border-hairline pt-4">
            {agent.constants.map((constant) => (
              <span key={constant} className="font-mono text-[0.62rem] text-muted">
                {constant}
              </span>
            ))}
          </div>

          <div className="mt-8">
            <div className="mono-label border-b border-hairline pb-2 text-[0.52rem]">HOP BY HOP</div>
            <ol className="mt-1">
              {agent.flow.map((hop, index) => (
                <li
                  key={`${hop.type}-${index}`}
                  className="grid grid-cols-[26px_1fr] gap-3 border-b border-hairline py-2.5"
                >
                  <span className="font-mono text-[0.58rem] text-muted">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[0.62rem] text-ink">
                      <span className="uppercase">{hop.from}</span>
                      <GlyphArrow size={10} />
                      <span className="uppercase">{hop.to}</span>
                      <span className="text-muted">{hop.note}</span>
                    </div>
                    <span className="mt-0.5 block font-mono text-[0.58rem] text-muted">{hop.type}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </article>

        {/* Live packets */}
        <div className="lg:col-span-5">
          <div className="sticky top-24">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <SectionLabel index="LIVE">
                <span className="inline-flex items-center gap-2">
                  <GlyphBus size={13} /> Bus log
                </span>
              </SectionLabel>
              <span className="font-mono text-[0.6rem] text-muted">{packets.length} PACKETS</span>
            </div>

            <div className="mt-3 flex gap-1.5">
              <button
                type="button"
                onClick={() => setShowAll(false)}
                aria-pressed={!showAll}
                className={`inline-flex min-h-[28px] items-center border px-2 py-1 font-mono text-[0.54rem] uppercase tracking-[0.08em] transition-colors duration-500 ease-instrument ${
                  !showAll
                    ? "border-emergency text-ink"
                    : "border-hairline text-muted hover:border-ink/40 hover:text-ink"
                }`}
              >
                {agent.name}
              </button>
              <button
                type="button"
                onClick={() => setShowAll(true)}
                aria-pressed={showAll}
                className={`inline-flex min-h-[28px] items-center border px-2 py-1 font-mono text-[0.54rem] uppercase tracking-[0.08em] transition-colors duration-500 ease-instrument ${
                  showAll
                    ? "border-emergency text-ink"
                    : "border-hairline text-muted hover:border-ink/40 hover:text-ink"
                }`}
              >
                All traffic
              </button>
            </div>

            <div className="mt-4 max-h-[62vh] overflow-y-auto border border-hairline">
              {packets.length ? (
                packets.map((message) => {
                  const rejected =
                    message.type === "AuthResult" && message.is_authenticated === false;
                  return (
                    <div
                      key={message.id}
                      className="grid grid-cols-[52px_1fr] gap-3 border-b border-hairline px-3 py-2.5 last:border-b-0"
                    >
                      <span className="font-mono text-[0.6rem] tabular-nums text-muted">
                        t={typeof message.ts === "number" ? message.ts.toFixed(0) : "—"}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-mono text-[0.64rem] text-ink">
                            {message.type}
                          </span>
                          {rejected ? <Tag tone="reject">REJECT</Tag> : null}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[0.58rem] text-muted">
                          <span className="truncate">{message.sender || "—"}</span>
                          <GlyphArrow size={10} />
                          <span className="truncate">{message.recipient || "—"}</span>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="px-4 py-10 text-center">
                  <p className="mono-label text-[0.56rem]">NO PACKETS FOR THIS AGENT</p>
                  <p className="mt-2 text-xs leading-relaxed text-muted">
                    Submit a preemption request from the simulator or security page, then watch its
                    packets arrive here.
                  </p>
                </div>
              )}
            </div>

            <p className="mt-3 font-mono text-[0.58rem] leading-relaxed text-muted">
              Negotiation counters: <span className="text-ink">negotiation_messages_sent</span>,{" "}
              <span className="text-ink">negotiation_nack_count</span>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
