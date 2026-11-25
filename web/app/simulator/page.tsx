import type { Metadata } from "next";
import { SimulatorView } from "@/components/SimulatorView";

export const metadata: Metadata = {
  title: "Simulator — ClearPath-lite",
  description: "Drive the deterministic grid, submit preemption requests, and read live engine telemetry.",
};

export default function SimulatorPage() {
  return <SimulatorView />;
}
