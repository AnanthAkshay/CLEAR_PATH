import type { BenchmarkData, InspectorKind, InspectorSnapshot } from "./inspection";

/**
 * Typed FastAPI client and HMAC-SHA256 request builders matching clearpath/api/server.py
 * and clearpath/agents/tokens.py.
 */

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE?.replace(/\/$/, "") || "http://127.0.0.1:8000";

const DEV_DEFAULT_SECRET = "clearpath-dev-secret-key-12345";

export interface Telemetry {
  x: number;
  y: number;
  speed_mps: number;
  accel_mps2: number;
  heading_deg: number;
  edge_id: string;
  lane: number;
  vehicle_id: string;
}

export interface EmergencyRequest {
  vehicle_id: string;
  token: string;
  nonce: string;
  incident_loc: [number, number];
  severity: string;
  telemetry: Telemetry;
}

export interface DispatchPlan {
  dispatched?: boolean;
  vehicle_id?: string;
  hospital_id: string;
  path: string[];
  eta_by_junction?: Record<string, number>;
  total_eta_s: number;
  reason?: string;
  ranked?: Array<Record<string, unknown>>;
}

export interface AuthPayload {
  vehicle_id: string;
  is_authenticated: boolean;
  reasons: string[];
  security_log: string;
  risk_score: number;
  ts?: number;
}

export interface EmergencyResponse {
  authenticated: boolean;
  auth: AuthPayload | null;
  dispatch: DispatchPlan | null;
}

export interface VehicleState {
  id: string;
  kind: string;
  edge: [string, string];
  offset_m: number;
  speed_mps: number;
  lane: number;
  x: number;
  y: number;
  heading_deg: number;
  is_stopped: boolean;
  wait_time_s: number;
}

export interface Metrics {
  ticks_elapsed: number;
  ambulance_travel_time_s: number | null;
  ambulance_stops: number;
  ambulance_stopped_time_s: number;
  ambulance_improvement_pct: number | null;
  cross_delay_avg_s: number;
  cross_delay_p95_s: number;
  network_throughput: number;
  network_avg_speed_mps: number;
  network_max_queue: number;
  network_gridlock_ticks: number;
  security_total_requests: number;
  security_blocked: number;
  security_block_rate: number;
  security_total_attacks: number;
  security_blocked_attacks: number;
  security_attack_block_rate: number;
  security_total_legitimate: number;
  security_false_positive_rate: number;
  security_false_accept: number;
  security_false_reject: number;
  security_reason_histogram: Record<string, number>;
  negotiation_messages_sent: number;
  negotiation_nack_count: number;
  negotiation_avg_latency_s: number;
  recovery_times: Record<string, number[]>;
  ts_avg_speed?: number[];
  ts_max_queue?: number[];
  ts_completed?: number[];
}

export interface SimulationState {
  junction_policy?: string;
  tick_seconds?: number;
  inspector_vehicle_ids?: string[];
  tick: number;
  preemption_enabled: boolean;
  vehicles: VehicleState[];
  signals: Record<string, string>;
  queues: Record<string, number>;
  densities: Record<string, number>;
  active_ambulances: string[];
  blocked_requests: Array<Record<string, unknown>>;
  vms_board: Record<string, string>;
  metrics_summary: Metrics;
}

export interface BusMessage {
  id: string;
  ts: number;
  sender: string;
  recipient: string;
  type: string;
  [key: string]: unknown;
}

export interface HealthResponse {
  status: string;
  service: string;
  tick: number;
}

let reqSeq = 0;

export function buildEmergencyRequest(
  overrides: Partial<EmergencyRequest> = {},
): EmergencyRequest {
  reqSeq += 1;
  const vehicleId = overrides.vehicle_id ?? overrides.telemetry?.vehicle_id ?? "AMB_1";
  const nonce = overrides.nonce ?? `req-${Date.now()}-${reqSeq}`;
  const defaultTelemetry: Telemetry = {
    x: 0.0,
    y: 0.0,
    speed_mps: 10.0,
    accel_mps2: 0.0,
    heading_deg: 90.0,
    edge_id: "j_0_0_j_0_1",
    lane: 0,
    vehicle_id: vehicleId,
  };
  const telemetry: Telemetry = {
    ...defaultTelemetry,
    ...(overrides.telemetry ?? {}),
    vehicle_id: overrides.telemetry?.vehicle_id ?? vehicleId,
  };

  return {
    vehicle_id: vehicleId,
    nonce,
    token: overrides.token ?? `${vehicleId}.${nonce}.0.unsigned`,
    incident_loc: overrides.incident_loc ?? [telemetry.x, telemetry.y],
    severity: overrides.severity ?? "HIGH",
    telemetry,
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/* Minimal SHA-256 + HMAC-SHA256 fallback when crypto.subtle is unavailable on insecure origins */
function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    outView.setUint32(i * 4, h[i], false);
  }
  return out;
}

function hmacSha256Fallback(keyBytes: Uint8Array, msgBytes: Uint8Array): Uint8Array {
  const key = keyBytes.length > 64 ? sha256Bytes(keyBytes) : keyBytes;
  const oPad = new Uint8Array(64 + 32);
  const iPad = new Uint8Array(64 + msgBytes.length);
  for (let i = 0; i < 64; i += 1) {
    const k = i < key.length ? key[i] : 0;
    oPad[i] = k ^ 0x5c;
    iPad[i] = k ^ 0x36;
  }
  iPad.set(msgBytes, 64);
  oPad.set(sha256Bytes(iPad), 64);
  return sha256Bytes(oPad);
}

async function signHmacSha256Base64Url(payload: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const keyData = enc.encode(secret);
  const msgData = enc.encode(payload);

  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    const key = await globalThis.crypto.subtle.importKey(
      "raw",
      keyData,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = await globalThis.crypto.subtle.sign("HMAC", key, msgData);
    return bytesToBase64Url(new Uint8Array(sig));
  }

  return bytesToBase64Url(hmacSha256Fallback(keyData, msgData));
}

/**
 * Issue a signed token compatible with clearpath/agents/tokens.py using the
 * development HMAC secret so the live FastAPI gateway accepts emergency runs.
 */
export async function buildSignedEmergencyRequest(
  tick: number,
  overrides: Partial<EmergencyRequest> = {},
): Promise<EmergencyRequest> {
  reqSeq += 1;
  const base = buildEmergencyRequest({
    ...overrides,
    nonce: overrides.nonce ?? `emg-${Math.round(tick)}-${Date.now()}-${reqSeq}`,
  });
  const tsText = String(Math.round(tick));
  const payload = `${base.vehicle_id}|${base.nonce}|${tsText}`;
  const signature = await signHmacSha256Base64Url(payload, DEV_DEFAULT_SECRET);
  return {
    ...base,
    token: `${base.vehicle_id}.${base.nonce}.${tsText}.${signature}`,
  };
}

export class ApiHttpError extends Error {}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new ApiHttpError(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

export const liveApi = {
  health: () => requestJson<HealthResponse>("/health"),
  inspect: (kind: InspectorKind, identifier: string) =>
    requestJson<InspectorSnapshot>(`/inspector?kind=${kind}&identifier=${encodeURIComponent(identifier)}`),
  evaluation: () => requestJson<BenchmarkData>("/evaluation"),
  state: () => requestJson<SimulationState>("/state"),
  metrics: () => requestJson<Metrics>("/metrics"),
  messages: (limit = 50) => requestJson<BusMessage[]>(`/messages?limit=${limit}`),
  step: (n = 1) => requestJson<SimulationState>(`/step?n=${n}`, { method: "POST" }),
  reset: (seed?: number) =>
    requestJson<{ status: string; seed?: number | null; tick: number }>(
      seed != null ? `/reset?seed=${seed}` : "/reset",
      { method: "POST" },
    ),
  emergency: (body: EmergencyRequest) =>
    requestJson<EmergencyResponse>("/emergency", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
