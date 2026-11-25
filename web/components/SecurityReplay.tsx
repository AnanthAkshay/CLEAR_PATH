"use client";

import { useState } from "react";
import { buildEmergencyRequest, type EmergencyRequest, type EmergencyResponse } from "@/lib/api";
import { data, type Source } from "@/lib/adapter";
import { SectionLabel, SourceTag, Tag } from "./primitives";

const REASON_COPY: Record<string, string> = {
  TOKEN: "HMAC signature, nonce or TTL failed",
  SPEED_LIMIT: "Kinematic speed ceiling exceeded",
  CONTINUITY: "Position continuity violated",
  UNAUTHORIZED_VEHICLE: "Vehicle not in the authorized fleet",
  POSITION_ON_ROAD: "GPS point not on the road geometry",
  HEADING: "Heading disagrees with the road bearing",
  RATE_LIMIT: "Request rate limit per vehicle",
  ACCELERATION: "Acceleration outside bounds",
};

const PRESETS: Array<{
  key: string;
  label: string;
  detail: string;
  make: () => EmergencyRequest;
}> = [
  {
    key: "forged",
    label: "Forged HMAC",
    detail: "token = AMB_1.forged.0.deadbeef",
    make: () => buildEmergencyRequest({ token: "AMB_1.forged.0.deadbeef" }),
  },
  {
    key: "overspeed",
    label: "180 km/h telemetry",
    detail: "speed_mps = 50",
    make: () => buildEmergencyRequest({ telemetry: { ...buildEmergencyRequest().telemetry, speed_mps: 50 } }),
  },
  {
    key: "teleport",
    label: "GPS teleport",
    detail: "x = 4000 m, y = 4000 m",
    make: () =>
      buildEmergencyRequest({
        telemetry: { ...buildEmergencyRequest().telemetry, x: 4000, y: 4000, speed_mps: 12 },
      }),
  },
  {
    key: "legit",
    label: "Signed-shaped request",
    detail: "four-part token, plausible kinematics",
    make: () => buildEmergencyRequest(),
  },
];

export function SecurityReplay({ compact = false }: { compact?: boolean }) {
  const [pending, setPending] = useState<string | null>(null);
  const [result, setResult] = useState<{ key: string; body: EmergencyResponse; source: Source } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  async function replay(preset: (typeof PRESETS)[number]) {
    setPending(preset.key);
    setError(null);
    try {
      const response = await data.emergency(preset.make());
      setResult({ key: preset.key, body: response.data, source: response.source });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed");
    } finally {
      setPending(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionLabel>Gateway replay</SectionLabel>
        {result ? <SourceTag source={result.source} /> : null}
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            onClick={() => replay(preset)}
            disabled={pending !== null}
            className="group border border-hairline px-4 py-3 text-left transition-colors duration-500 ease-instrument hover:border-ink/40 disabled:opacity-50"
          >
            <span className="flex items-center justify-between gap-3">
              <span className="font-mono text-[0.68rem] uppercase tracking-[0.1em] text-ink">
                {preset.label}
              </span>
              <span className="mono-label text-[0.52rem] group-hover:text-emergency">
                {pending === preset.key ? "SENDING" : "POST /emergency"}
              </span>
            </span>
            <span className="mt-1 block font-mono text-[0.62rem] text-muted">{preset.detail}</span>
          </button>
        ))}
      </div>

      <div className="mt-5 border border-hairline bg-surface/40 p-5">
        {error ? <p className="font-mono text-xs text-emergency">{error}</p> : null}

        {!result && !error ? (
          <p className="max-w-[52ch] text-sm leading-relaxed text-muted">
            Send a preemption request. The gateway returns HTTP 200 with{" "}
            <code className="font-mono text-[0.8em] text-ink">authenticated</code> and reason codes —
            a rejection is a verdict, not a transport error.
          </p>
        ) : null}

        {result ? (
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <Tag tone={result.body.authenticated ? "accept" : "reject"}>
                {result.body.authenticated ? "ACCEPT" : "REJECT"}
              </Tag>
              <span className="mono-label text-[0.58rem]">
                {PRESETS.find((preset) => preset.key === result.key)?.label}
              </span>
              <span className="ml-auto font-mono text-[0.68rem] text-muted">
                risk_score {result.body.auth?.risk_score?.toFixed(2) ?? "—"}
              </span>
            </div>

            <div className="mt-4 font-mono text-[0.7rem] leading-relaxed text-muted">
              {result.body.auth?.security_log ?? "no auth payload"}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {(result.body.auth?.reasons ?? []).length === 0 ? (
                <Tag tone="accept">NO REASON CODES</Tag>
              ) : (
                (result.body.auth?.reasons ?? []).map((reason) => (
                  <Tag key={reason} tone="reject">
                    {reason}
                  </Tag>
                ))
              )}
            </div>

            {result.body.dispatch ? (
              <div className="mt-5 border-t border-hairline pt-4">
                <div className="mono-label mb-2">DISPATCH PLAN</div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <div className="mono-label text-[0.52rem]">HOSPITAL</div>
                    <div className="font-mono text-xs text-ink">{result.body.dispatch.hospital_id}</div>
                  </div>
                  <div>
                    <div className="mono-label text-[0.52rem]">TOTAL ETA</div>
                    <div className="font-mono text-xs text-ink">
                      {result.body.dispatch.total_eta_s.toFixed(2)} s
                    </div>
                  </div>
                  <div>
                    <div className="mono-label text-[0.52rem]">PATH</div>
                    <div className="font-mono text-xs text-ink">
                      {result.body.dispatch.path.join(" → ")}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-5 border-t border-hairline pt-4 text-xs leading-relaxed text-muted">
                No dispatch plan. Unauthenticated requests never reach the dispatcher, so no signal
                override can originate from them.
              </p>
            )}

            {!compact ? (
              <p className="mt-4 text-xs leading-relaxed text-muted">
                Browser-side tokens are unsigned; a live gateway rejects the shaped request with{" "}
                <code className="font-mono text-[0.8em] text-ink">TOKEN</code>. Sign with{" "}
                <code className="font-mono text-[0.8em] text-ink">CLEARPATH_SECRET</code> to see an
                ACCEPT.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
