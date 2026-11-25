import type { Metadata } from "next";
import { SecurityView } from "@/components/SecurityView";

export const metadata: Metadata = {
  title: "Security — ClearPath-lite",
  description: "HMAC-SHA256 gateway verdicts, kinematic rejections and the attack injection matrix.",
};

export default function SecurityPage() {
  return <SecurityView />;
}
