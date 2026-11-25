import type { Metadata } from "next";
import { AgentsView } from "@/components/AgentsView";

export const metadata: Metadata = {
  title: "Agents — ClearPath-lite",
  description: "Security, dispatcher, junction and guidance agents with the live message bus log.",
};

export default function AgentsPage() {
  return <AgentsView />;
}
