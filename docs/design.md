# ClearPath-lite: Frontend Design Spec

> Source of truth for all UI work. Read this fully before writing or changing any frontend code. If a request conflicts with this file, follow this file and flag the conflict.

## 0. Context

ClearPath-lite is a multi-agent platform for emergency ambulance preemption (SecurityAgent, DispatcherAgent, JunctionAgent, GuidanceAgent) with a deterministic grid simulator, a FastAPI service, and an optional RL junction policy. The backend and simulator already exist in this repo. This spec covers a **new custom frontend only**. Do not modify backend logic, simulator behavior, or agent code.

**Design concept: "Mission control meets cartography."** A calm, precise instrument. Dark, editorial, data-first. Time and safety are the story.

## 1. Working in the existing codebase

- Before writing UI, inspect the repo: read `README.md`, `docs/API.md`, `docs/DASHBOARD_GUIDE.md`, and the FastAPI app to learn real endpoints, request/response shapes, and metric names.
- Put the frontend in `/web` (Next.js). Do not touch `clearpath/` Python packages unless a missing API endpoint is required; if so, propose the change first and keep it additive.
- Build a typed API client in `web/lib/api.ts` from the real endpoints. Add a mock adapter (`web/lib/mock.ts`) selected by `NEXT_PUBLIC_USE_MOCK=true`, so the UI runs without the backend.
- Use real metric names (`ambulance_travel_time_s`, `ambulance_stops`, `security_attack_block_rate`, `network_throughput`, etc.) and real numbers from `docs/RESULTS.md`. Never invent benchmark values.
- The Streamlit dashboard stays as is. The new UI replaces it visually, not functionally.

## 2. Stack

Next.js 14 (App Router), TypeScript, Tailwind CSS, Framer Motion (page and component transitions), GSAP + ScrollTrigger (pinned scroll scenes), Lenis (smooth scroll), React Three Fiber + drei (3D), D3 (custom charts). No component library with a recognizable default look (no stock shadcn styling left unmodified).

## 3. Visual system

### Color (CSS variables)
| Token | Value | Use |
|---|---|---|
| `--bg` | `#0A0C0F` | Page background |
| `--surface` | `#11141A` | Raised panels |
| `--hairline` | `rgba(255,255,255,0.08)` | All borders and dividers |
| `--text` | `#E8E6E1` | Primary text |
| `--muted` | `#8A8F98` | Secondary text, captions |
| `--emergency` | `#FF4D2E` | Ambulance, alerts, blocked/rejected |
| `--signal` | `#2BE38A` | Green wave, success, accepted |

Rules: only these two accents. Red means emergency/danger, green means cleared/safe, always. No purple or blue gradients. No gradient text. No colored glows except bloom on signals and the ambulance.

### Typography
- Display: **Instrument Serif** for headlines and large numerals.
- Body: **Geist**.
- Data: **JetBrains Mono** for labels, telemetry, numbers, code, and captions.
- Captions are mono, uppercase, letter-spaced, e.g. `01 / SECURITY AGENT`.
- Large type, tight leading on headlines; body 16–18px, max 68ch line length.

### Layout
- 12-column grid, consistent gutters. Asymmetric compositions, big type, deliberate whitespace.
- 1px hairline borders and dividers instead of cards with shadows or heavy rounding. Corner radius 0–4px.
- No three-equal-column rounded card grids. No glassmorphism. No emoji as icons.
- Icons: custom or minimal line glyphs drawn for this project. Do not fill the UI with generic icon-library icons.

## 4. Motion language

- Single easing: `cubic-bezier(0.16, 1, 0.3, 1)`. Durations: 0.4s (micro), 0.8s (component), 1.2s (scene).
- **Motion carries meaning**: a signal changing, a packet traveling between agents, a route drawing. No decorative fade-up on every element.
- Page transitions: a hairline grid wipe sweeps the screen, then content staggers in. The 3D scene layer persists across routes.
- Scroll: Lenis smooth scrolling; GSAP pinned scenes must reverse correctly when scrolling up.
- Respect `prefers-reduced-motion`: replace scene motion with static states and simple crossfades.

## 5. 3D rules

- React Three Fiber; instanced meshes for buildings and vehicles; matte dark materials; baked-looking soft lighting.
- Bloom only on signals and the ambulance. Cap `devicePixelRatio` at 2. Dispose geometries, materials, and textures on route change.
- Target 60fps on a mid-range laptop. If heavy, reduce instance counts before changing the look.
- Lazy-load the 3D scene. Provide a static image fallback for low-end devices, mobile, and reduced motion.
- The scene is a stylized isometric grid (6x6 default, matching `grid_rows`/`grid_cols`), not a photoreal city.

## 6. Pages

### `/` Landing (one scroll-driven story)
1. **Hero**: 3D grid; ambulance light trail; junctions flip red to green just ahead of it. Serif headline "Every second, cleared." Two actions: Launch simulator, Read the docs. Mono telemetry strip (ETA, junctions cleared, status).
2. **The numbers** (pinned): 102 s to 71 s to 39 s (Baseline, Rules, RL); stops 2 to 1 to 0; safety violations stay 0. Values from `docs/RESULTS.md`.
3. **Four agents** (pinned, camera moves through the scene): Security (HMAC and kinematic checks, risk score), Dispatcher (A* route draws itself, hospital scoring), Junction (ReserveCorridor / ReserveAck packets), Guidance (VMS advisories like "Clear lane 1").
4. **Security moment**: a spoofed request is rejected live, showing the risk score in mono.
5. **Benchmarks**: custom D3 charts, hairline axes, hover crosshair readouts, metric toggle with morphing transitions.
6. **RL policy**: animated 11 to 64 to 32 to 4 network, action labels (hold, switch, extend, preempt-green), note on safety action masking (no conflicting greens possible).
7. **Quickstart**: real terminal block with install and run commands from the README, then footer.

### `/simulator`
Full-bleed canvas. Floating left control rail (scenario: Normal / Emergency / Spoofed; sliders for `window_s`, `queue_flush_threshold`, `alpha`; Run, Pause, Reset). Bottom timeline scrubber with tick counter. Right mono telemetry panel (ambulance speed, ETA, chosen hospital, junction phase states). Security alerts as slim top bars.

### `/agents`
One detail view per agent. Animate the real message flow: Ambulance, SecurityAgent, MessageBus, DispatcherAgent, JunctionAgents, GuidanceAgent, Simulator.

### `/security`
Attack log as hairline rows with ACCEPT / REJECT tags, risk-score gauges, and a replay of a blocked spoofed request. Show attack block rate and false positive rate.

### `/benchmarks`
3-way comparison (Baseline, Rules, RL) with metric toggles and seed-sweep results.

### `/docs`
Markdown reader sourced from `docs/`, sticky outline, mono code blocks, Cmd+K search palette.

## 7. Components (build once, reuse)

`SectionLabel`, `Stat` (serif numeral + mono caption), `Tag` (ACCEPT / REJECT / ACTIVE / PRE-CLEAR), `HairlineGrid`, `Button` (primary, ghost), `Scrubber`, `Gauge`, `PacketTrail`, `SceneCanvas` (persistent 3D layer), `BootSequence`.

## 8. Copy

- Specific and technical. Pull from the README and docs.
- Use real numbers: 39 s, +61.8%, 114 tests, 0 safety violations, HMAC-SHA256, constant-time verification.
- Banned phrases: "revolutionize", "next-generation", "seamless", "cutting-edge", "unlock the power of", "10x".
- Short sentences. Confident, quiet tone.

## 9. Do / Don't

**Do**: use hairlines, mono labels, real data, asymmetric layouts, meaningful motion, strong hierarchy, visible focus states, keyboard navigation.

**Don't**: purple/blue gradients, glassmorphism, emoji icons, uniform rounded card grids, gradient text, fade-up on everything, stock placeholder copy, unmodified component-library defaults, off-palette colors.

## 10. Quality bar

- Lighthouse performance 85+ on desktop; no layout shift; 3D lazy-loaded.
- WCAG AA contrast; full keyboard navigation; reduced-motion support.
- Responsive: tablet and mobile get simplified 3D or static fallback, never a broken layout.
- Loading sequence: mono boot log ("INITIALIZING AGENTS...") then reveal.
- Every interactive element has hover, focus, and active states in the design language.

## 11. Working agreement

- Check this file before each task. Reuse existing tokens and components before creating new ones.
- One feature per session. After each, list what changed and anything that deviates from this spec.
- If a needed backend endpoint or data field is missing, say so and propose an additive change instead of faking data in production code.
