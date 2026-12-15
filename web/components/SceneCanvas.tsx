"use client";

import { AdaptiveDpr, Html, Instance, Instances } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { VehicleState } from "@/lib/api";
import {
  BLOCK_M,
  GRID_COLS,
  GRID_ROWS,
  hospitalPoint,
  junctionPoint,
  signalTone,
  toneColor,
  type Hospital,
  type Point,
} from "@/lib/scene";
import { useTheme } from "./ThemeProvider";

const SCALE = 0.01;
const SPAN_X = (GRID_COLS - 1) * BLOCK_M * SCALE;
const SPAN_Z = (GRID_ROWS - 1) * BLOCK_M * SCALE;

function sceneX(x: number) {
  return x * SCALE - SPAN_X / 2;
}
function sceneZ(y: number) {
  return y * SCALE - SPAN_Z / 2;
}

const HERO_PATH = ["j_0_0", "j_0_1", "j_0_2", "j_1_2", "j_2_2"];

function CityBlocks({ isLight }: { isLight: boolean }) {
  const items = useMemo(() => {
    const list: Array<{ x: number; z: number; h: number; color: string }> = [];
    for (let r = 0; r < GRID_ROWS; r += 1) {
      for (let c = 0; c < GRID_COLS; c += 1) {
        const shade = 0.6 + ((r + c) % 4) * 0.12;
        list.push({
          x: sceneX((c + 0.5) * BLOCK_M),
          z: sceneZ((r + 0.5) * BLOCK_M),
          h: 0.2 + (((r * 7 + c * 11) % 9) / 9) * 1.15,
          color: isLight
            ? `rgb(${Math.round(218 - shade * 24)}, ${Math.round(215 - shade * 24)}, ${Math.round(207 - shade * 24)})`
            : `rgb(${Math.round(30 * shade)}, ${Math.round(34 * shade)}, ${Math.round(41 * shade)})`,
        });
      }
    }
    return list;
  }, [isLight]);

  return (
    <Instances limit={items.length}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.92} metalness={0.04} />
      {items.map((item, index) => (
        <Instance
          key={index}
          position={[item.x, item.h / 2, item.z]}
          scale={[0.56, item.h, 0.56]}
          color={item.color}
        />
      ))}
    </Instances>
  );
}

function Roads({ isLight }: { isLight: boolean }) {
  const roadColor = isLight ? "#CBD0D8" : "#191E26";
  return (
    <group>
      {Array.from({ length: GRID_ROWS }).map((_, r) => (
        <mesh
          key={`row-${r}`}
          position={[0, 0.003, sceneZ(r * BLOCK_M)]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[SPAN_X + 0.95, 0.18]} />
          <meshBasicMaterial color={roadColor} />
        </mesh>
      ))}
      {Array.from({ length: GRID_COLS }).map((_, c) => (
        <mesh
          key={`col-${c}`}
          position={[sceneX(c * BLOCK_M), 0.003, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[0.18, SPAN_Z + 0.95]} />
          <meshBasicMaterial color={roadColor} />
        </mesh>
      ))}
    </group>
  );
}

function axisTones(phase: string): { ns: "signal" | "yellow" | "emergency"; ew: "signal" | "yellow" | "emergency" } {
  if (phase === "NS_GREEN") return { ns: "signal", ew: "emergency" };
  if (phase === "NS_YELLOW") return { ns: "yellow", ew: "emergency" };
  if (phase === "EW_GREEN") return { ns: "emergency", ew: "signal" };
  if (phase === "EW_YELLOW") return { ns: "emergency", ew: "yellow" };
  return { ns: "emergency", ew: "emergency" };
}

function Signals({ signals, isLight }: { signals: Record<string, string>; isLight: boolean }) {
  const nodes = useMemo(() => {
    return Object.entries(signals)
      .map(([id, phase]) => {
        const point = junctionPoint(id);
        if (!point) return null;
        return { id, phase, x: sceneX(point.x), z: sceneZ(point.y) };
      })
      .filter((node): node is { id: string; phase: string; x: number; z: number } => node !== null);
  }, [signals]);

  return (
    <group>
      {nodes.map((node) => {
        const { ns, ew } = axisTones(node.phase);
        const nsColor = toneColor(ns, isLight);
        const ewColor = toneColor(ew, isLight);
        return (
          <group key={node.id} position={[node.x, 0.035, node.z]}>
            <mesh position={[0, 0, -0.11]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.05, 12]} />
              <meshBasicMaterial color={nsColor} toneMapped={false} />
            </mesh>
            <mesh position={[0, 0, 0.11]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.05, 12]} />
              <meshBasicMaterial color={nsColor} toneMapped={false} />
            </mesh>
            <mesh position={[-0.11, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.05, 12]} />
              <meshBasicMaterial color={ewColor} toneMapped={false} />
            </mesh>
            <mesh position={[0.11, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.05, 12]} />
              <meshBasicMaterial color={ewColor} toneMapped={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function Ambulance({
  path,
  progress,
  auto,
  isLight,
}: {
  path: Point[];
  progress: number;
  auto: boolean;
  isLight: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  const pulseRef = useRef<THREE.Mesh>(null);
  const current = useRef(0);
  const emgHex = isLight ? "#D9381E" : "#FF4D2E";

  const points = useMemo(() => path.map((point) => [sceneX(point.x), sceneZ(point.y)] as const), [path]);

  const trail = useMemo(() => {
    const geometry = new THREE.BufferGeometry().setFromPoints(
      points.map(([x, z]) => new THREE.Vector3(x, 0.02, z)),
    );
    const material = new THREE.LineBasicMaterial({
      color: emgHex,
      transparent: true,
      opacity: isLight ? 0.45 : 0.22,
    });
    return new THREE.Line(geometry, material);
  }, [points, emgHex, isLight]);

  useEffect(
    () => () => {
      trail.geometry.dispose();
      (trail.material as THREE.Material).dispose();
    },
    [trail],
  );

  useFrame((state, delta) => {
    const node = group.current;
    if (!node || points.length < 2) return;

    if (auto) {
      current.current = (current.current + delta * 0.085) % 1.12;
    } else {
      current.current = Math.min(1, Math.max(0, progress));
    }

    const scaled = Math.min(1, current.current) * (points.length - 1);
    const index = Math.min(points.length - 2, Math.floor(scaled));
    const local = scaled - index;
    const [ax, az] = points[index];
    const [bx, bz] = points[index + 1];
    node.position.set(ax + (bx - ax) * local, 0.1, az + (bz - az) * local);

    if (light.current) {
      light.current.intensity = 1.5 + Math.sin(state.clock.elapsedTime * 7) * 0.9;
    }
    if (pulseRef.current) {
      const s = 1 + Math.sin(state.clock.elapsedTime * 6) * 0.22;
      pulseRef.current.scale.set(s, s, 1);
    }
  });

  return (
    <>
      <primitive object={trail} />
      <group ref={group}>
        <mesh ref={pulseRef} position={[0, -0.065, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.16, 0.21, 32]} />
          <meshBasicMaterial color={emgHex} toneMapped={false} transparent opacity={isLight ? 0.65 : 0.55} />
        </mesh>
        <mesh>
          <boxGeometry args={[0.28, 0.14, 0.17]} />
          <meshStandardMaterial
            color={emgHex}
            emissive={emgHex}
            emissiveIntensity={isLight ? 0.45 : 0.85}
            roughness={0.4}
          />
        </mesh>
        <pointLight ref={light} color={emgHex} distance={2.6} intensity={2} />
      </group>
    </>
  );
}

/** Flat ribbon laid along the planned corridor so the whole route reads at a glance. */
function Corridor({ path, isLight }: { path: Point[]; isLight: boolean }) {
  const sigHex = isLight ? "#0D8A53" : "#2BE38A";
  const geometry = useMemo(() => {
    const points = path.map((point) => [sceneX(point.x), sceneZ(point.y)] as const);
    const halfWidth = 0.085;
    const y = 0.019;
    const vertices: number[] = [];

    for (let i = 0; i < points.length - 1; i += 1) {
      const [ax, az] = points[i];
      const [bx, bz] = points[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const length = Math.hypot(dx, dz) || 1;
      const nx = (-dz / length) * halfWidth;
      const nz = (dx / length) * halfWidth;

      vertices.push(
        ax + nx, y, az + nz,
        ax - nx, y, az - nz,
        bx + nx, y, bz + nz,
        ax - nx, y, az - nz,
        bx - nx, y, bz - nz,
        bx + nx, y, bz + nz,
      );
    }

    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    return buffer;
  }, [path]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <group>
      <mesh geometry={geometry}>
        <meshBasicMaterial
          color={sigHex}
          toneMapped={false}
          transparent
          opacity={isLight ? 0.36 : 0.3}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      {path.map((point) => (
        <mesh
          key={`${point.x}-${point.y}`}
          position={[sceneX(point.x), 0.024, sceneZ(point.y)]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[0.055, 0.072, 20]} />
          <meshBasicMaterial color={sigHex} toneMapped={false} transparent opacity={isLight ? 0.65 : 0.5} />
        </mesh>
      ))}
    </group>
  );
}

function HospitalMarker({ hospital, isLight }: { hospital: Hospital; isLight: boolean }) {
  const beacon = useRef<THREE.Mesh>(null);
  const point = hospitalPoint(hospital);
  const sigHex = isLight ? "#0D8A53" : "#2BE38A";
  const crossHex = isLight ? "#FFFFFF" : "#0A0C0F";

  useFrame((state) => {
    if (!beacon.current) return;
    const pulse = 1 + Math.sin(state.clock.elapsedTime * 2.1) * 0.12;
    beacon.current.scale.set(pulse, 1, pulse);
  });

  if (!point) return null;
  const x = sceneX(point.x);
  const z = sceneZ(point.y);

  return (
    <group position={[x, 0, z]}>
      <mesh ref={beacon} position={[0, 0.026, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.115, 0.145, 36]} />
        <meshBasicMaterial color={sigHex} toneMapped={false} transparent opacity={0.9} />
      </mesh>
      <mesh position={[0, 0.022, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.1, 28]} />
        <meshBasicMaterial color={sigHex} toneMapped={false} transparent opacity={isLight ? 0.28 : 0.16} />
      </mesh>
      {/* Red-cross-free medical cross, built from two bars. */}
      <mesh position={[0, 0.031, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.11, 0.032]} />
        <meshBasicMaterial color={crossHex} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.031, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.032, 0.11]} />
        <meshBasicMaterial color={crossHex} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.36, 0]}>
        <boxGeometry args={[0.012, 0.7, 0.012]} />
        <meshBasicMaterial color={sigHex} toneMapped={false} transparent opacity={0.45} />
      </mesh>
      <Html position={[0, 0.82, 0]} center style={{ pointerEvents: "none" }} zIndexRange={[30, 0]}>
        <div className="whitespace-nowrap border border-signal/40 bg-bg/95 px-2 py-1 text-center font-mono text-[0.55rem] uppercase leading-[1.6] tracking-[0.14em] text-signal">
          {hospital.id}
          <span className="mt-0.5 block text-[0.5rem] normal-case tracking-normal text-muted">
            {hospital.name}
          </span>
        </div>
      </Html>
    </group>
  );
}

function Rig() {
  const { camera } = useThree();
  useEffect(() => {
    camera.lookAt(0, 0.35, 0);
  }, [camera]);
  return null;
}

function TrafficVehicles({ vehicles, isLight }: { vehicles?: VehicleState[]; isLight: boolean }) {
  const cars = useMemo(
    () => (vehicles ?? []).filter((v) => v.kind !== "ambulance"),
    [vehicles],
  );
  if (cars.length === 0) return null;
  const carHex = isLight ? "#475569" : "#94A3B8";
  return (
    <group>
      {cars.map((v) => {
        const fromPt = junctionPoint(v.edge[0]);
        const toPt = junctionPoint(v.edge[1]);
        const rotY =
          fromPt && toPt
            ? Math.atan2(sceneX(toPt.x) - sceneX(fromPt.x), sceneZ(toPt.y) - sceneZ(fromPt.y))
            : 0;
        return (
          <mesh
            key={v.id}
            position={[sceneX(v.x), 0.055, sceneZ(v.y)]}
            rotation={[0, rotY, 0]}
          >
            <boxGeometry args={[0.11, 0.07, 0.19]} />
            <meshStandardMaterial color={carHex} roughness={0.6} />
          </mesh>
        );
      })}
    </group>
  );
}

export default function SceneCanvas({
  signals = {},
  ambulancePath,
  vehicles,
  progress = 0,
  auto = false,
  className = "",
  frameloop = "always",
  hospital = null,
}: {
  signals?: Record<string, string>;
  ambulancePath?: Point[];
  vehicles?: VehicleState[];
  progress?: number;
  auto?: boolean;
  className?: string;
  frameloop?: "always" | "demand" | "never";
  hospital?: Hospital | null;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const planned = Boolean(ambulancePath && ambulancePath.length > 1);
  const path = useMemo<Point[]>(() => {
    if (ambulancePath && ambulancePath.length > 1) return ambulancePath;
    return HERO_PATH.map((node) => junctionPoint(node)).filter(
      (point): point is Point => point !== null,
    );
  }, [ambulancePath]);

  const bgHex = isLight ? "#F6F5F0" : "#0A0C0F";
  const groundHex = isLight ? "#EAE7DD" : "#080A0D";

  return (
    <div className={className}>
      <Canvas
        orthographic
        frameloop={frameloop}
        dpr={[1, 1.5]}
        camera={{ position: [10, 9, 10], zoom: 58, near: -100, far: 300 }}
        gl={{ antialias: true, alpha: false }}
      >
        <color attach="background" args={[bgHex]} />
        <fog attach="fog" args={[bgHex, 17, 34]} />
        <ambientLight intensity={isLight ? 1.1 : 0.65} />
        <directionalLight position={[7, 10, 5]} intensity={isLight ? 1.45 : 1.35} color={isLight ? "#ffffff" : "#d6dde6"} />
        <directionalLight position={[-6, 5, -4]} intensity={isLight ? 0.55 : 0.35} color={isLight ? "#e2e6ed" : "#8fa3b8"} />
        <Rig />
        <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[26, 26]} />
          <meshBasicMaterial color={groundHex} />
        </mesh>
        <Roads isLight={isLight} />
        <CityBlocks isLight={isLight} />
        <Signals signals={signals} isLight={isLight} />
        <TrafficVehicles vehicles={vehicles} isLight={isLight} />
        {planned ? <Corridor path={path} isLight={isLight} /> : null}
        {hospital ? <HospitalMarker hospital={hospital} isLight={isLight} /> : null}
        <Ambulance path={path} progress={progress} auto={auto} isLight={isLight} />
        <AdaptiveDpr pixelated />
      </Canvas>
    </div>
  );
}
