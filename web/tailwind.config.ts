import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "var(--bg)",
        surface: "var(--surface)",
        hairline: "var(--hairline)",
        ink: "var(--text)",
        muted: "var(--muted)",
        emergency: "var(--emergency)",
        signal: "var(--signal)",
        soft: "var(--text-soft)",
        raised: "var(--surface-raised)",
        code: "var(--surface-code)",
        well: "var(--surface-well)",
      },
      fontFamily: {
        body: ["var(--font-sans)", "Geist", "system-ui", "sans-serif"],
        display: ["var(--font-serif)", "Instrument Serif", "Georgia", "serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "SFMono-Regular", "monospace"],
      },
      transitionTimingFunction: {
        instrument: "cubic-bezier(0.16, 1, 0.3, 1)",
      },
      borderRadius: {
        hair: "2px",
      },
    },
  },
  plugins: [],
};

export default config;
