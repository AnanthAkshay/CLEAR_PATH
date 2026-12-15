/**
 * Unified data adapter selecting live FastAPI engine responses with automatic
 * fallback to an in-memory deterministic simulator when the API is unreachable
 * or NEXT_PUBLIC_USE_MOCK=true.
 */

import {
  ApiHttpError,
  liveApi,
  type BusMessage,
  type DispatchPlan,
  type EmergencyRequest,
  type EmergencyResponse,
  type HealthResponse,
  type Metrics,
  type SimulationState,
} from "./api";
import { GRID_COLS, GRID_ROWS, HOSPITALS, junctionPoint } from "./scene";

export type Source = "live" | "mock";

export interface AdapterResult<T> {
  data: T;
  source: Source;
  error?: string;
}

const FORCE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "true";

interface MockContext {
  tick: number;
  usedNonces: Set<string>;
  messages: BusMessage[];
  activeRoute: string[] | null;
  activeHospitalId: string | null;
  activeUnit: string | null;
  dispatchTick: number | null;
  etaByJunction: Record<string, number>;
  totalRequests: number;
  blockedRequests: number;
  totalAttacks: number;
  blockedAttacks: number;
  totalLegitimate: number;
  reasonHistogram: Record<string, number>;
}

const mock: MockContext = {
  tick: 0,
  usedNonces: new Set(),
  messages: [],
  activeRoute: null,
  activeHospitalId: null,
  activeUnit: null,
  dispatchTick: null,
  etaByJunction: {},
  totalRequests: 0,
  blockedRequests: 0,
  totalAttacks: 0,
  blockedAttacks: 0,
  totalLegitimate: 0,
  reasonHistogram: {},
};

let msgCounter = 0;
function pushMsg(partial: {
  ts: number;
  sender: string;
  recipient: string;
  type: string;
  [key: string]: unknown;
}): BusMessage {
  msgCounter += 1;
  const entry: BusMessage = { id: `mock-msg-${msgCounter}`, ...partial };
  mock.messages.push(entry);
  if (mock.messages.length > 400) mock.messages.shift();
  return entry;
}

function buildSignals(): Record<string, string> {
  const out: Record<string, string> = {};
  const routeSet = new Set(mock.activeRoute ?? []);
  for (let r = 0; r < GRID_ROWS; r += 1) {
    for (let c = 0; c < GRID_COLS; c += 1) {
      const id = `j_${r}_${c}`;
      if (routeSet.has(id) && mock.activeUnit) {
        out[id] = "EW_GREEN";
        continue;
      }
      const offset = (r * 7 + c * 11) % 60;
      const t = (mock.tick + offset) % 60;
      if (t < 26) out[id] = "NS_GREEN";
      else if (t < 29) out[id] = "NS_YELLOW";
      else if (t < 30) out[id] = "ALL_RED_TO_EW";
      else if (t < 56) out[id] = "EW_GREEN";
      else if (t < 59) out[id] = "EW_YELLOW";
      else out[id] = "ALL_RED_TO_NS";
    }
  }
  return out;
}

function buildMetrics(): Metrics {
  const completed =
    mock.dispatchTick !== null && mock.tick - mock.dispatchTick >= 36 ? 36 : null;
  return {
    ticks_elapsed: mock.tick,
    ambulance_travel_time_s: completed,
    ambulance_stops: 0,
    ambulance_stopped_time_s: 0,
    ambulance_improvement_pct: completed !== null ? 67.57 : null,
    cross_delay_avg_s: 0,
    cross_delay_p95_s: 0,
    network_throughput: mock.tick > 0 ? 1.15 : 0,
    network_avg_speed_mps: 6.8,
    network_max_queue: 6,
    network_gridlock_ticks: 0,
    security_total_requests: mock.totalRequests,
    security_blocked: mock.blockedRequests,
    security_block_rate:
      mock.totalRequests > 0 ? mock.blockedRequests / mock.totalRequests : 0,
    security_total_attacks: mock.totalAttacks,
    security_blocked_attacks: mock.blockedAttacks,
    security_attack_block_rate:
      mock.totalAttacks > 0 ? mock.blockedAttacks / mock.totalAttacks : 0,
    security_total_legitimate: mock.totalLegitimate,
    security_false_positive_rate: 0,
    security_false_accept: 0,
    security_false_reject: 0,
    security_reason_histogram: { ...mock.reasonHistogram },
    negotiation_messages_sent: mock.activeRoute ? mock.activeRoute.length * 2 : 0,
    negotiation_nack_count: 0,
    negotiation_avg_latency_s: 0.0,
    recovery_times: {},
  };
}

function buildState(): SimulationState {
  const vehicles = [];
  if (mock.activeUnit && mock.activeRoute && mock.activeRoute.length >= 2 && mock.dispatchTick !== null) {
    const elapsed = Math.max(0, mock.tick - mock.dispatchTick);
    const totalEta = Math.max(1, (mock.activeRoute.length - 1) * 10);
    const frac = Math.min(1, elapsed / totalEta);
    const idx = Math.min(mock.activeRoute.length - 2, Math.floor(frac * (mock.activeRoute.length - 1)));
    const p = junctionPoint(mock.activeRoute[idx]) ?? { x: 0, y: 0 };
    vehicles.push({
      id: mock.activeUnit,
      kind: "ambulance",
      edge: [mock.activeRoute[idx], mock.activeRoute[idx + 1]] as [string, string],
      offset_m: (elapsed % 10) * 20,
      speed_mps: 20,
      lane: 0,
      x: p.x,
      y: p.y,
      heading_deg: 90,
      is_stopped: false,
      wait_time_s: 0,
    });
  }

  const vms: Record<string, string> = {};
  if (mock.activeRoute && mock.activeRoute.length > 1) {
    vms[mock.activeRoute[1]] = "EMERGENCY VEHICLE APPROACHING - CLEAR LANE 1";
  }

  return {
    tick: mock.tick,
    preemption_enabled: true,
    vehicles,
    signals: buildSignals(),
    queues: {},
    densities: {},
    active_ambulances: mock.activeUnit ? [mock.activeUnit] : [],
    blocked_requests: [],
    vms_board: vms,
    metrics_summary: buildMetrics(),
  };
}

function manhattanRoute(origin: string, dest: string): string[] {
  const m1 = /^j_(\d+)_(\d+)$/.exec(origin);
  const m2 = /^j_(\d+)_(\d+)$/.exec(dest);
  if (!m1 || !m2) return ["j_0_0", "j_0_1", "j_0_2", "j_1_2", "j_2_2"];
  let r = Number(m1[1]);
  let c = Number(m1[2]);
  const tr = Number(m2[1]);
  const tc = Number(m2[2]);
  const path = [`j_${r}_${c}`];
  while (c !== tc) {
    c += c < tc ? 1 : -1;
    path.push(`j_${r}_${c}`);
  }
  while (r !== tr) {
    r += r < tr ? 1 : -1;
    path.push(`j_${r}_${c}`);
  }
  return path;
}

function mockEmergency(req: EmergencyRequest): EmergencyResponse {
  mock.totalRequests += 1;
  const reasons: string[] = [];

  if (!req.token || req.token.includes("forged") || req.token.split(".").length !== 4) {
    reasons.push("TOKEN");
  } else if (mock.usedNonces.has(req.nonce)) {
    reasons.push("TOKEN");
  }

  if (req.telemetry.speed_mps > 25) {
    reasons.push("SPEED_LIMIT", "CONTINUITY");
  }
  if (
    req.telemetry.x < 0 ||
    req.telemetry.x > 1000 ||
    req.telemetry.y < 0 ||
    req.telemetry.y > 1000
  ) {
    reasons.push("CONTINUITY");
  }

  const authenticated = reasons.length === 0;
  if (!authenticated) {
    mock.blockedRequests += 1;
    mock.totalAttacks += 1;
    mock.blockedAttacks += 1;
    for (const r of reasons) {
      mock.reasonHistogram[r] = (mock.reasonHistogram[r] ?? 0) + 1;
    }
    const detail = `rejected (${reasons.join(", ")})`;
    pushMsg({
      ts: mock.tick,
      sender: "security",
      recipient: "dispatcher",
      type: "AuthResult",
      vehicle_id: req.vehicle_id,
      is_authenticated: false,
      reasons,
      risk_score: 0.0,
      security_log: detail,
    });
    return {
      authenticated: false,
      auth: {
        vehicle_id: req.vehicle_id,
        is_authenticated: false,
        reasons,
        risk_score: 0.0,
        security_log: detail,
        ts: mock.tick,
      },
      dispatch: null,
    };
  }

  mock.totalLegitimate += 1;
  mock.usedNonces.add(req.nonce);

  const originNode = `j_${Math.min(5, Math.max(0, Math.round(req.incident_loc[1] / 200)))}_${Math.min(5, Math.max(0, Math.round(req.incident_loc[0] / 200)))}`;
  let nearestHosp = HOSPITALS[1];
  let bestDist = Infinity;
  for (const h of HOSPITALS) {
    const d = Math.hypot(h.x - req.incident_loc[0], h.y - req.incident_loc[1]);
    if (d < bestDist) {
      bestDist = d;
      nearestHosp = h;
    }
  }
  const path = manhattanRoute(originNode, nearestHosp.node);
  const etaMap: Record<string, number> = {};
  path.forEach((node, idx) => {
    etaMap[node] = idx * 10.0;
  });
  const totalEta = Math.max(10.0, (path.length - 1) * 10.0);

  mock.activeRoute = path;
  mock.activeHospitalId = nearestHosp.id;
  mock.activeUnit = req.vehicle_id;
  mock.dispatchTick = mock.tick;
  mock.etaByJunction = etaMap;

  pushMsg({
    ts: mock.tick,
    sender: "security",
    recipient: "dispatcher",
    type: "AuthResult",
    vehicle_id: req.vehicle_id,
    is_authenticated: true,
    reasons: [],
    risk_score: 0.0,
    security_log: "accepted",
  });
  pushMsg({
    ts: mock.tick,
    sender: "dispatcher",
    recipient: "*",
    type: "RoutePlan",
    vehicle_id: req.vehicle_id,
    hospital_id: nearestHosp.id,
    path_nodes: path,
    eta_by_junction: etaMap,
    total_eta_s: totalEta,
  });
  for (const node of path.slice(1)) {
    pushMsg({
      ts: mock.tick,
      sender: "dispatcher",
      recipient: node,
      type: "EtaNotice",
      junction_id: node,
      eta_s: etaMap[node],
    });
    pushMsg({
      ts: mock.tick,
      sender: node,
      recipient: "dispatcher",
      type: "ReserveAck",
      junction_id: node,
    });
  }
  pushMsg({
    ts: mock.tick,
    sender: "guidance",
    recipient: "*",
    type: "GuidanceAdvisory",
    message: "CLEAR LANE 1",
  });

  const dispatch: DispatchPlan = {
    dispatched: true,
    vehicle_id: req.vehicle_id,
    hospital_id: nearestHosp.id,
    path,
    eta_by_junction: etaMap,
    total_eta_s: totalEta,
    reason: "ok",
  };

  return {
    authenticated: true,
    auth: {
      vehicle_id: req.vehicle_id,
      is_authenticated: true,
      reasons: [],
      risk_score: 0.0,
      security_log: "accepted",
      ts: mock.tick,
    },
    dispatch,
  };
}

async function withFallback<T>(
  remote: () => Promise<T>,
  fallback: () => T,
  selectedSource?: Source,
): Promise<AdapterResult<T>> {
  if (FORCE_MOCK || selectedSource === "mock") {
    return { data: fallback(), source: "mock" };
  }
  try {
    const res = await remote();
    return { data: res, source: "live" };
  } catch (err) {
    if (selectedSource === "live" || err instanceof ApiHttpError) throw err;
    return {
      data: fallback(),
      source: "mock",
      error: err instanceof Error ? err.message : "API unreachable",
    };
  }
}

export const data = {
  health: (source?: Source): Promise<AdapterResult<HealthResponse>> =>
    withFallback(
      liveApi.health,
      () => ({
        status: "ok",
        service: "clearpath-lite-mock",
        tick: mock.tick,
      }),
      source,
    ),

  state: (source?: Source): Promise<AdapterResult<SimulationState>> =>
    withFallback(liveApi.state, () => buildState(), source),

  metrics: (source?: Source): Promise<AdapterResult<Metrics>> =>
    withFallback(liveApi.metrics, () => buildMetrics(), source),

  messages: (limit = 50, source?: Source): Promise<AdapterResult<BusMessage[]>> =>
    withFallback(
      () => liveApi.messages(limit),
      () => mock.messages.slice(-limit),
      source,
    ),

  step: (n = 1, source?: Source): Promise<AdapterResult<SimulationState>> =>
    withFallback(
      () => liveApi.step(n),
      () => {
        mock.tick += Math.max(1, Math.round(n));
        return buildState();
      },
      source,
    ),

  reset: (seed?: number, source?: Source): Promise<AdapterResult<{ status: string; seed?: number | null; tick: number }>> =>
    withFallback(
      () => liveApi.reset(seed),
      () => {
        mock.tick = 0;
        mock.usedNonces.clear();
        mock.messages = [];
        mock.activeRoute = null;
        mock.activeHospitalId = null;
        mock.activeUnit = null;
        mock.dispatchTick = null;
        mock.etaByJunction = {};
        mock.totalRequests = 0;
        mock.blockedRequests = 0;
        mock.totalAttacks = 0;
        mock.blockedAttacks = 0;
        mock.totalLegitimate = 0;
        mock.reasonHistogram = {};
        return { status: "reset", seed: seed ?? 42, tick: 0 };
      },
      source,
    ),

  emergency: (body: EmergencyRequest, source?: Source): Promise<AdapterResult<EmergencyResponse>> =>
    withFallback(
      () => liveApi.emergency(body),
      () => mockEmergency(body),
      source,
    ),
};
