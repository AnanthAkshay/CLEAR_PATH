/**
 * Deterministic hero city simulation helpers for the 3D WebGL corridor preview
 * (CityScene, StageVisuals, LandingHero).
 */

export const GRID = 6;
export const BLOCK_M = 200;
export const CORRIDOR_ROW = 3;
export const ROAD_W_M = 18;
export const LANE_M = 3.8;
export const SPAN_M = (GRID - 1) * BLOCK_M;
export const START_M = -80;
export const END_M = SPAN_M + 80;
export const M2U = 0.01;
export const AMB_SPEED = 22;

const LOOP_S = 54;
const PREEMPT_AHEAD_M = 240;
const PREEMPT_BEHIND_M = 90;

export function u(meters: number): number {
  return (meters - SPAN_M / 2) * M2U;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function cityTime(): number {
  const nowSec =
    typeof performance !== "undefined" ? performance.now() / 1000 : Date.now() / 1000;
  return nowSec % LOOP_S;
}

export function ambulanceXM(t: number): number {
  const cycleT = ((t % LOOP_S) + LOOP_S) % LOOP_S;
  return START_M + cycleT * AMB_SPEED;
}

export function preemptPhase(
  junctionXM: number,
  t: number,
): "PRE_CLEAR" | "HOLD" | "RECOVERY" | null {
  const ambX = ambulanceXM(t);
  const delta = junctionXM - ambX;
  if (delta <= PREEMPT_AHEAD_M && delta >= -PREEMPT_BEHIND_M) {
    if (delta > 160) return "PRE_CLEAR";
    if (delta >= -20) return "HOLD";
    return "RECOVERY";
  }
  return null;
}

export type Axis = "EW" | "NS";

export function isGreen(axis: Axis, r: number, c: number, t: number): boolean {
  if (r === CORRIDOR_ROW && c >= 0 && c < GRID) {
    const phase = preemptPhase(c * BLOCK_M, t);
    if (phase !== null) {
      return axis === "EW";
    }
  }
  const offset = ((r * 7 + c * 11) % 24);
  const local = (((t + offset) % 24) + 24) % 24;
  if (axis === "EW") {
    return local < 11;
  }
  return local >= 12 && local < 23;
}

export interface CarSpec {
  axis: Axis;
  road: number;
  dir: 1 | -1;
  along: number;
  cruise: number;
  color: string;
}

const CAR_PALETTE = ["#4A5564", "#596577", "#647285", "#3E4754", "#707D90"];

export function makeCars(count: number): CarSpec[] {
  const random = mulberry32(0x42c1ea);
  const cars: CarSpec[] = [];
  const laneBuckets = new Map<string, number[]>();

  for (let i = 0; i < count; i += 1) {
    const axis: Axis = random() < 0.5 ? "EW" : "NS";
    const road = Math.floor(random() * GRID);
    const dir: 1 | -1 = random() < 0.5 ? 1 : -1;
    // Keep the active emergency lane on CORRIDOR_ROW clear so ambulance passes smoothly
    const safeDir: 1 | -1 = axis === "EW" && road === CORRIDOR_ROW ? -1 : dir;
    const key = `${axis}:${road}:${safeDir}`;
    const existing = laneBuckets.get(key) ?? [];

    let along = START_M + random() * (END_M - START_M);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = START_M + random() * (END_M - START_M);
      if (existing.every((pos) => Math.abs(pos - candidate) > 22)) {
        along = candidate;
        break;
      }
    }
    existing.push(along);
    laneBuckets.set(key, existing);

    cars.push({
      axis,
      road,
      dir: safeDir,
      along,
      cruise: 9.5 + random() * 5.0,
      color: CAR_PALETTE[Math.floor(random() * CAR_PALETTE.length)],
    });
  }

  return cars;
}

export function carWorld(car: CarSpec, alongM: number): { xM: number; yM: number } {
  if (car.axis === "EW") {
    return {
      xM: alongM,
      yM: car.road * BLOCK_M + car.dir * LANE_M,
    };
  }
  return {
    xM: car.road * BLOCK_M - car.dir * LANE_M,
    yM: alongM,
  };
}

export function nextJunction(
  car: CarSpec,
  alongM: number,
): { index: number; distance: number; stopAtM: number } | null {
  const stopOffset = ROAD_W_M / 2 + 4;
  let best: { index: number; distance: number; stopAtM: number } | null = null;

  for (let idx = 0; idx < GRID; idx += 1) {
    const jM = idx * BLOCK_M;
    const stopAtM = jM - car.dir * stopOffset;
    const dist = (stopAtM - alongM) * car.dir;
    if (dist > 0 && (best === null || dist < best.distance)) {
      best = { index: idx, distance: dist, stopAtM };
    }
  }

  return best;
}

export function corridorTelemetry(t: number): {
  etaS: number;
  cleared: number;
  total: number;
  status: string;
} {
  const xM = ambulanceXM(t);
  const clamped = Math.max(0, Math.min(SPAN_M, xM));
  const remainingM = Math.max(0, SPAN_M - clamped);
  const etaS = Math.round(remainingM / AMB_SPEED);

  let cleared = 0;
  for (let c = 0; c < GRID; c += 1) {
    if (xM > c * BLOCK_M - PREEMPT_AHEAD_M) {
      cleared += 1;
    }
  }

  const status = xM > END_M ? "STANDBY" : cleared > 0 ? "GREEN WAVE" : "DISPATCHING";
  return { etaS, cleared, total: GRID, status };
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
