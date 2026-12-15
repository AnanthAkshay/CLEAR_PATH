/**
 * Empirical benchmark constants transcribed directly from docs/RESULTS.md
 * and results/summary.json. Do not fabricate metrics.
 */

export const PROJECT_FACTS = {
  tests: 121,
  safetyViolations: 0,
  meanImprovementPct: 59.91,
} as const;

export interface PolicyBenchmark {
  key: "baseline" | "rules" | "rl";
  short: string;
  label: string;
  travelTimeS: number;
  stops: number;
  improvementPct: number;
  safetyViolations: number;
}

/** Section 6 of docs/RESULTS.md: 3x3 grid, 160 ticks, seed 42. */
export const THREE_WAY: PolicyBenchmark[] = [
  {
    key: "baseline",
    short: "Baseline",
    label: "Baseline (No Preemption)",
    travelTimeS: 102.0,
    stops: 2,
    improvementPct: 0.0,
    safetyViolations: 0,
  },
  {
    key: "rules",
    short: "Rules",
    label: "Rule-Based (Green Wave)",
    travelTimeS: 71.0,
    stops: 1,
    improvementPct: 30.4,
    safetyViolations: 0,
  },
  {
    key: "rl",
    short: "RL policy",
    label: "RL Policy (Learned Q-Net)",
    travelTimeS: 39.0,
    stops: 0,
    improvementPct: 61.8,
    safetyViolations: 0,
  },
];

export interface AttackMatrixRow {
  vector: string;
  category: string;
  verdict: "BLOCKED" | "ALLOWED";
  reasons: string[];
}

/** Section 4 of docs/RESULTS.md: Scenario 3 Cyber-Physical Attack Matrix. */
export const ATTACK_MATRIX: AttackMatrixRow[] = [
  {
    vector: "(a) Forged HMAC Signature",
    category: "Cryptographic",
    verdict: "BLOCKED",
    reasons: ["TOKEN"],
  },
  {
    vector: "(b) Expired Token (> 60 s)",
    category: "Cryptographic",
    verdict: "BLOCKED",
    reasons: ["TOKEN"],
  },
  {
    vector: "[+] Legitimate Ambulance",
    category: "Legitimate",
    verdict: "ALLOWED",
    reasons: [],
  },
  {
    vector: "(c) Nonce Replay Attack",
    category: "Cryptographic",
    verdict: "BLOCKED",
    reasons: ["TOKEN"],
  },
  {
    vector: "(d) 180 km/h Telemetry Overspeed",
    category: "Kinematic",
    verdict: "BLOCKED",
    reasons: ["SPEED_LIMIT", "CONTINUITY"],
  },
  {
    vector: "(e) Discontinuous GPS Teleport",
    category: "Kinematic",
    verdict: "BLOCKED",
    reasons: ["CONTINUITY"],
  },
  {
    vector: "(f) Unauthorized Fleet Vehicle ID",
    category: "Authorization",
    verdict: "BLOCKED",
    reasons: ["UNAUTHORIZED_VEHICLE"],
  },
];

export const SECURITY_KPI = {
  totalInjections: 7,
  attacks: 6,
  attacksBlocked: 6,
  legitimateAllowed: 1,
  attackBlockRatePct: 100.0,
  falsePositiveRatePct: 0.0,
  signalOverridesFromAttacks: 0,
} as const;

/** Section 3 of docs/RESULTS.md: Scenario 2 Emergency Preemption vs Baseline (seed=42, demand="med"). */
export const SCENARIO_EMERGENCY = {
  baseline: {
    ambulance_travel_time_s: 111.0,
    ambulance_stops: 7,
    ambulance_stopped_time_s: 48.0,
    network_throughput: 0.9533,
    network_avg_speed_mps: 6.866,
    recovery_throughput_veh_t: 0.3492,
  },
  clearpath: {
    ambulance_travel_time_s: 36.0,
    ambulance_stops: 0,
    ambulance_stopped_time_s: 0.0,
    network_throughput: 0.9533,
    network_avg_speed_mps: 6.956,
    recovery_duration_s: 34.0,
    recovery_throughput_veh_t: 0.373,
    throughput_recovery_ratio: 1.0682,
  },
  improvementPct: 67.57,
  messages: {
    baseline: 336,
    clearpath: 197,
  },
} as const;

export interface SeedSweepRow {
  seed: number;
  baselineS: number;
  clearpathS: number;
  improvementPct: number;
}

/** Section 5 of docs/RESULTS.md: 5-seed robustness sweep (tests/test_scenarios.py seeds [2, 4, 6, 8, 42]). */
export const SEED_SWEEP: SeedSweepRow[] = [
  { seed: 2, baselineS: 138.0, clearpathS: 36.0, improvementPct: 73.91 },
  { seed: 4, baselineS: 103.0, clearpathS: 59.0, improvementPct: 42.72 },
  { seed: 6, baselineS: 73.0, clearpathS: 37.0, improvementPct: 49.32 },
  { seed: 8, baselineS: 103.0, clearpathS: 35.0, improvementPct: 66.02 },
  { seed: 42, baselineS: 111.0, clearpathS: 36.0, improvementPct: 67.57 },
];

export const SEED_SUMMARY = {
  meanImprovementPct: 59.91,
  stdDevPct: 11.83,
  positiveSeeds: 5,
  totalSeeds: 5,
} as const;

export interface NormalDemandRow {
  demand: string;
  lambda: number;
  throughput: number;
  avgSpeed: number;
  maxQueue: number;
}

/** Section 2 of docs/RESULTS.md: 600-tick fixed-time baseline runs. */
export const NORMAL_DEMAND: NormalDemandRow[] = [
  { demand: "Low", lambda: 0.04, throughput: 0.593, avgSpeed: 7.41, maxQueue: 10 },
  { demand: "Medium", lambda: 0.1, throughput: 1.273, avgSpeed: 6.15, maxQueue: 13 },
  { demand: "High", lambda: 0.2, throughput: 2.078, avgSpeed: 5.01, maxQueue: 14 },
];
