/**
 * 2D/3D grid geometry, hospital directory, and signal color mapping matching
 * clearpath/config.py, clearpath/sim/network.py, and clearpath/data/hospitals.json.
 */

export const GRID_ROWS = 6;
export const GRID_COLS = 6;
export const BLOCK_M = 200;

export interface Point {
  x: number;
  y: number;
}

export interface Hospital {
  id: string;
  name: string;
  node: string;
  x: number;
  y: number;
}

export const HOSPITALS: Hospital[] = [
  {
    id: "HOSP_CENTRAL",
    name: "Central Memorial Hospital",
    node: "j_0_5",
    x: 1000,
    y: 0,
  },
  {
    id: "HOSP_RIVERSIDE",
    name: "Riverside Urgent Care",
    node: "j_2_2",
    x: 400,
    y: 400,
  },
  {
    id: "HOSP_WEST",
    name: "Westside Community Clinic",
    node: "j_5_0",
    x: 0,
    y: 1000,
  },
  {
    id: "HOSP_NORTH",
    name: "North General Hospital",
    node: "j_5_5",
    x: 1000,
    y: 1000,
  },
  {
    id: "HOSP_SOUTH",
    name: "Southgate Trauma Center",
    node: "j_0_1",
    x: 200,
    y: 0,
  },
  {
    id: "HOSP_EAST",
    name: "Eastside Medical Center",
    node: "j_3_5",
    x: 1000,
    y: 600,
  },
  {
    id: "HOSP_MIDTOWN",
    name: "Midtown Emergency Hospital",
    node: "j_3_1",
    x: 200,
    y: 600,
  },
  {
    id: "HOSP_METRO",
    name: "Metro Heart & Stroke Institute",
    node: "j_1_4",
    x: 800,
    y: 200,
  },
];

export function junctionPoint(nodeId: string): Point | null {
  const match = /^j_(\d+)_(\d+)$/.exec(nodeId);
  if (!match) return null;
  const r = Number(match[1]);
  const c = Number(match[2]);
  if (r < 0 || r >= GRID_ROWS || c < 0 || c >= GRID_COLS) return null;
  return { x: c * BLOCK_M, y: r * BLOCK_M };
}

export function hospitalById(id?: string | null): Hospital | null {
  if (!id) return null;
  return HOSPITALS.find((h) => h.id === id) ?? null;
}

export function hospitalByNode(nodeId?: string | null): Hospital | null {
  if (!nodeId) return null;
  return HOSPITALS.find((h) => h.node === nodeId) ?? null;
}

export function hospitalPoint(hospital?: Hospital | null): Point | null {
  if (!hospital) return null;
  return junctionPoint(hospital.node) ?? { x: hospital.x, y: hospital.y };
}

export function routePoints(nodes: string[]): Point[] {
  return nodes
    .map((node) => junctionPoint(node))
    .filter((pt): pt is Point => pt !== null);
}

export type SignalTone = "signal" | "yellow" | "emergency";

export function signalTone(phase: string): SignalTone {
  if (phase.endsWith("GREEN")) return "signal";
  if (phase.endsWith("YELLOW")) return "yellow";
  return "emergency";
}

/** Valid Three.js / SVG colors matching dark and light two-accent palettes. */
export function toneColor(tone: SignalTone, isLight = false): string {
  if (isLight) {
    if (tone === "signal") return "#0D8A53";
    if (tone === "yellow") return "#2D9D68";
    return "#D9381E";
  }
  if (tone === "signal") return "#2BE38A";
  if (tone === "yellow") return "#1D7F53";
  return "#FF4D2E";
}
