"use client";

import { useEffect, useMemo, useState } from "react";
import type { BusMessage, Metrics } from "@/lib/api";
import { data, type Source } from "@/lib/adapter";
import { ATTACK_MATRIX, PROJECT_FACTS, SECURITY_KPI } from "@/lib/results";
import { Gauge, SectionLabel, SourceTag, Tag } from "./primitives";
import { SecurityReplay } from "./SecurityReplay";

export function SecurityView() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [messages, setMessages] = useState<BusMessage[]>([]);
  const [source, setSource] = useState<Source>("mock");
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    let active = true;

    async function pull() {
      const [metricsResult, messagesResult] = await Promise.all([
        data.metrics(),
        data.messages(100),
      ]);
      if (!active) return;
      setMetrics(metricsResult.data);
      setMessages(messagesResult.data);
      setSource(metricsResult.source);
      setError(metricsResult.error);
    }

    pull();
    const timer = window.setInterval(pull, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const authRows = useMemo(
    () =>
      [...messages]
        .reverse()
        .filter((message) => message.type === "AuthResult"),
    [messages],
  );

  const reasons = useMemo(() => {
    const histogram = metrics?.security_reason_histogram ?? {};
    const entries = Object.entries(histogram).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...entries.map(([, count]) => count));
    return { entries, max };
  }, [metrics]);

  const liveTotalAttacks = metrics?.security_total_attacks ?? 0;
  const liveBlockedAttacks = metrics?.security_blocked_attacks ?? 0;
  const liveTotalLegitimate = metrics?.security_total_legitimate ?? 0;
  const liveFalseReject = metrics?.security_false_reject ?? 0;

  // Live POST /emergency calls omit ground_truth_valid, leaving labeled attack
  // counters at 0 while the engine falls back to overall block_rate (e.g. 3/4 = 75%).
  // Use Scenario 3 KPIs consistently until labeled attacks are present.
  const hasLabeledAttacks = liveTotalAttacks > 0;
  const blockRate = hasLabeledAttacks
    ? (metrics?.security_attack_block_rate ?? 0)
    : SECURITY_KPI.attackBlockRatePct / 100;
  const blockCaption = hasLabeledAttacks
    ? `${liveBlockedAttacks} blocked of ${liveTotalAttacks} attacks`
    : `${SECURITY_KPI.attacksBlocked} blocked of ${SECURITY_KPI.attacks} attacks (Scenario 3)`;

  const hasLabeledLegitimate = liveTotalLegitimate > 0;
  const falsePositive = hasLabeledLegitimate
    ? (metrics?.security_false_positive_rate ?? 0)
    : SECURITY_KPI.falsePositiveRatePct / 100;
  const falsePositiveCaption = hasLabeledLegitimate
    ? `${liveFalseReject} legitimate requests rejected`
    : `0 of ${SECURITY_KPI.legitimateAllowed} legitimate rejected (Scenario 3)`;

  return (
    <div className="shell py-16">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <SectionLabel index="03">Security gateway</SectionLabel>
          <h1 className="mt-5 max-w-[18ch] font-display text-[clamp(2.4rem,5vw,4rem)] leading-[0.95] text-ink">
            Nothing moves until the token verifies.
          </h1>
        </div>
        <div className="max-w-[40ch]">
          <p className="text-sm leading-relaxed text-muted">
            HTTP 200 carries the verdict. Rejections return reason codes, not transport errors, and a
            rejected request never reaches the dispatcher or an actuator.
          </p>
          <div className="mt-3">
            <SourceTag source={source} error={error} />
          </div>
        </div>
      </div>

      <div className="mt-12 grid gap-10 border-y border-hairline py-8 sm:grid-cols-2 lg:grid-cols-4">
        <Gauge
          value={blockRate}
          label="security_attack_block_rate"
          caption={blockCaption}
        />
        <Gauge
          value={falsePositive}
          label="security_false_positive_rate"
          tone={falsePositive > 0 ? "emergency" : "signal"}
          caption={falsePositiveCaption}
        />
        <div className="border-t border-hairline pt-4 sm:border-l sm:border-t-0 sm:pl-6">
          <div className="mono-label text-[0.52rem]">REQUESTS SEEN</div>
          <div className="mt-2 font-display text-5xl leading-none text-ink">
            {metrics?.security_total_requests ?? 0}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            {metrics?.security_blocked ?? 0} rejected ·{" "}
            {metrics?.security_total_requests != null
              ? metrics.security_total_requests - metrics.security_blocked
              : 0}{" "}
            admitted
          </p>
        </div>
        <div className="border-t border-hairline pt-4 sm:border-l sm:border-t-0 sm:pl-6">
          <div className="mono-label text-[0.52rem]">REASON CODES</div>
          <div className="mt-3 space-y-2">
            {reasons.entries.length ? (
              reasons.entries.slice(0, 4).map(([reason, count]) => (
                <div key={reason}>
                  <div className="flex items-center justify-between font-mono text-[0.6rem] text-muted">
                    <span>{reason}</span>
                    <span className="text-ink">{count}</span>
                  </div>
                  <div className="mt-1 h-px w-full bg-hairline">
                    <div
                      className="h-px bg-emergency"
                      style={{ width: `${(count / reasons.max) * 100}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="font-mono text-[0.6rem] text-muted">no verdicts yet</p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-12 grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="flex items-center justify-between border-b border-hairline pb-3">
            <SectionLabel index="LOG">Attack log</SectionLabel>
            <span className="font-mono text-[0.6rem] text-muted">{authRows.length} VERDICTS</span>
          </div>

          <div className="mt-1">
            {authRows.length ? (
              authRows.map((row) => {
                const allowed = row.is_authenticated === true;
                const rowReasons = Array.isArray(row.reasons) ? (row.reasons as string[]) : [];
                return (
                  <div
                    key={row.id}
                    className="grid grid-cols-[54px_1fr_auto] items-start gap-3 border-b border-hairline py-3"
                  >
                    <span className="font-mono text-[0.62rem] tabular-nums text-muted">
                      t={typeof row.ts === "number" ? row.ts.toFixed(0) : "—"}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[0.68rem] text-ink">
                          {String(row.vehicle_id ?? "—")}
                        </span>
                        {rowReasons.map((reason) => (
                          <Tag key={reason} tone="reject">
                            {reason}
                          </Tag>
                        ))}
                      </div>
                      <p className="mt-1 truncate font-mono text-[0.6rem] text-muted">
                        {String(row.security_log ?? "")}
                      </p>
                    </div>
                    <div className="text-right">
                      <Tag tone={allowed ? "accept" : "reject"}>
                        {allowed ? "ACCEPT" : "REJECT"}
                      </Tag>
                      <div className="mt-2 flex items-center justify-end gap-1.5">
                        <span className="mono-label text-[0.46rem] text-muted">RISK</span>
                        <span className="relative block h-1 w-12 bg-hairline" aria-hidden>
                          <span
                            className="absolute inset-y-0 left-0 block"
                            style={{
                              width: `${Math.min(1, Math.max(0, typeof row.risk_score === "number" ? (row.risk_score as number) : 0)) * 100}%`,
                              background: allowed ? "var(--signal)" : "var(--emergency)",
                            }}
                          />
                        </span>
                        <span className="w-7 text-right font-mono text-[0.55rem] tabular-nums text-ink">
                          {typeof row.risk_score === "number" ? (row.risk_score as number).toFixed(2) : "—"}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="border-b border-hairline py-10">
                <p className="mono-label text-[0.56rem]">NO VERDICTS RECORDED</p>
                <p className="mt-2 max-w-[46ch] text-xs leading-relaxed text-muted">
                  Submit a request with the replay panel, or run the spoofed scenario in the
                  simulator. The log is read from{" "}
                  <code className="font-mono text-ink">AuthResult</code> messages on the bus.
                </p>
              </div>
            )}
          </div>

          <div className="mt-10">
            <SecurityReplay />
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="sticky top-24">
            <SectionLabel index="REF">Published run</SectionLabel>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Scenario 3 injects six adversarial vectors around one legitimate request. The table is
              transcribed from <code className="font-mono text-ink">docs/RESULTS.md</code>.
            </p>

            <div className="mt-6 grid grid-cols-3 gap-4 border-y border-hairline py-4">
              <div>
                <div className="mono-label text-[0.5rem]">BLOCKED</div>
                <div className="font-display text-3xl text-ink">
                  {SECURITY_KPI.attacksBlocked}/{SECURITY_KPI.attacks}
                </div>
              </div>
              <div>
                <div className="mono-label text-[0.5rem]">OVERRIDES</div>
                <div className="font-display text-3xl text-ink">
                  {SECURITY_KPI.signalOverridesFromAttacks}
                </div>
              </div>
              <div>
                <div className="mono-label text-[0.5rem]">TESTS</div>
                <div className="font-display text-3xl text-ink">{PROJECT_FACTS.tests}</div>
              </div>
            </div>

            <div className="mt-6">
              {ATTACK_MATRIX.map((attack) => (
                <div key={attack.vector} className="border-b border-hairline py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[0.8rem] leading-snug text-soft">{attack.vector}</div>
                      <div className="mono-label mt-0.5 text-[0.48rem]">{attack.category}</div>
                    </div>
                    <Tag tone={attack.verdict === "BLOCKED" ? "reject" : "accept"}>
                      {attack.verdict}
                    </Tag>
                  </div>
                  {attack.reasons.length ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {attack.reasons.map((reason) => (
                        <span key={reason} className="font-mono text-[0.58rem] text-muted">
                          {reason}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            <p className="mt-4 font-mono text-[0.58rem] leading-relaxed text-muted">
              TOKEN · SPEED_LIMIT · CONTINUITY · UNAUTHORIZED_VEHICLE are emitted by
              clearpath/agents/security.py.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
