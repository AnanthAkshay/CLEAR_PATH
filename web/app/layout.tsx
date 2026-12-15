import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { BootSequence } from "@/components/BootSequence";
import { CommandPalette } from "@/components/CommandPalette";
import { SceneBackdrop } from "@/components/SceneBackdrop";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { SmoothScroll } from "@/components/SmoothScroll";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ApiConnectionProvider } from "@/lib/connection";

// Local woff2 (latin subset, ~104 kB total): no third-party render-blocking
// request, no FOUT gap, and the typefaces stay identical if Google changes them.
const sans = localFont({
  src: "./fonts/geist.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-sans",
  display: "swap",
});
const serif = localFont({
  src: [
    { path: "./fonts/instrument-serif.woff2", weight: "400", style: "normal" },
    { path: "./fonts/instrument-serif-italic.woff2", weight: "400", style: "italic" },
  ],
  variable: "--font-serif",
  display: "swap",
});
const mono = localFont({
  src: "./fonts/jetbrains-mono.woff2",
  weight: "400 600",
  style: "normal",
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ClearPath-lite — Every second, cleared.",
  description:
    "Multi-agent ambulance preemption: deterministic grid simulator, HMAC-gated security gateway, distributed junction negotiation and a safety-masked RL signal policy.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} ${mono.variable}`}>
      <body className="min-h-screen bg-bg text-ink antialiased">
        <ThemeProvider>
          <ApiConnectionProvider>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:bg-emergency focus:px-4 focus:py-2 focus:font-mono focus:text-[0.66rem] focus:uppercase focus:tracking-widest focus:text-bg"
          >
            Skip to content
          </a>
          <BootSequence />
          <SmoothScroll />
          <SceneBackdrop />
          <SiteHeader />
          <CommandPalette />
          <main id="main" className="relative z-10">
            {children}
          </main>
          <div className="relative z-10">
            <SiteFooter />
          </div>
          </ApiConnectionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
