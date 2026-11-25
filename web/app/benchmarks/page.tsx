import type { Metadata } from "next";
import { BenchmarksView } from "@/components/BenchmarksView";

export const metadata: Metadata = {
  title: "Benchmarks — ClearPath-lite",
  description: "Baseline, rule-based and RL signal policies, plus five-seed robustness results.",
};

export default function BenchmarksPage() {
  return <BenchmarksView />;
}
