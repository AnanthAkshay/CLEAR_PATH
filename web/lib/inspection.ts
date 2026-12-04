export type InspectorKind = "junction" | "vehicle" | "dispatcher";

export interface RoadReading {
  from: string;
  to: string;
  density_veh_km: number;
  queue_vehicles: number;
  closed: boolean;
}

export interface Decision {
  tick: number;
  kind: "learned" | "safety";
  schema?: number;
  algorithm?: string;
  input_signal_phase?: string | null;
  observation?: number[];
  selected_action: number | null;
  q_values?: number[] | null;
  mask?: boolean[];
  mask_reasons?: (string | null)[];
  ambulance_distance_m?: number | null;
  ambulance_eta_s?: number | null;
  include_neighbors?: boolean;
  explanation: string;
}

export interface Conflict {
  tick: number;
  junction_id: string;
  selected_emergency: string;
  reason: string;
  priority_scores: Record<string, number>;
  priority_factors: Record<string, {
    severity: string; eta_s: number; waiting_s: number;
    estimated_denial_s: number; route_overlap: number; alternative_routes: number;
  }>;
  estimated_impact: Record<string, { movement: string; estimated_delay_s: number }>;
  rerouting: { vehicle_id: string; reason: string; new_path?: string[] }[];
}

export interface InspectorSnapshot {
  tick: number;
  policy: string;
  kind: InspectorKind;
  id: string;
  vehicles: string[];
  timeline: { tick: number; kind: string; subject: string; summary: string }[];
  phase?: string;
  phase_elapsed_s?: number;
  transition_target?: string | null;
  override_reason?: string | null;
  junction_state?: string;
  incoming?: RoadReading[];
  outgoing?: RoadReading[];
  neighbors?: { id: string; phase: string; incoming_queue: number }[];
  decision?: Decision | null;
  latest_rule_event?: { t: number; old: string; new: string; reason: string } | null;
  diagnostic_reward?: Record<string, number> | null;
  diagnostic_tick?: number | null;
  vehicle_id?: string | null;
  dispatch?: {
    tick: number;
    selected_hospital: string | null;
    reason: string;
    requested_hospital?: string | null;
    initial_path: string[];
    alternatives: { path: string[]; cost_s: number | null }[];
    hospitals: {
      hospital_id: string;
      travel_time_s: number;
      hospital_wait_s: number;
      beds: number;
      score?: number;
      path: string[];
    }[];
  } | null;
  active_path?: string[];
  estimated_route_cost_s?: number | null;
  route_links?: RoadReading[];
  vehicle?: { edge: string[]; speed_mps: number; wait_s: number } | null;
  completed_tick?: number | null;
  conflicts?: Conflict[];
  reroutes?: { tick: number; reason: string; old_path: string[]; new_path: string[]; estimated_gain_s: number | null }[];
}

export interface BenchmarkRow {
  case: string;
  arm: string;
  metric: string;
  n: number;
  total_runs: number;
  mean: number | null;
  sd: number | null;
  ci95_low: number | null;
  ci95_high: number | null;
}

export interface BenchmarkData {
  source: string;
  evaluation_seeds: number[];
  rows: BenchmarkRow[];
}
