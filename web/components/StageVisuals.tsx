"use client";

/**
 * Stage visuals for the pinned agent walkthrough. Everything here reads the
 * continuous stage value (0..3) from a ref, so scrubbing backwards rewinds the
 * camera, the A* route and the packet flow exactly the way forward drew them.
 */

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { BLOCK_M, CORRIDOR_ROW, GRID, u } from "@/lib/city";

export interface StagePose {
  position: [number, number, number];
  target: [number, number, number];
  zoom: number;
}

function pose(target: [number, number, number], zoom: number): StagePose {
  return {
    position: [target[0] + 9.5, target[1] + 8.5, target[2] + 9.5],
    target,
    zoom,
  };
}

/** Security gate, whole grid, corridor, guidance board. */
export const STAGE_POSES: StagePose[] = [
  pose([u(200), 0.1, u(CORRIDOR_ROW * BLOCK_M)], 200),
  pose([0, 0.2, 0], 98),
  pose([u(500), 0.15, u(CORRIDOR_ROW * BLOCK_M)], 152),
  pose([u(760), 0.25, u(CORRIDOR_ROW * BLOCK_M)], 225),
];

/* ------------------------------------------------------------------ common -- */

function StageGroup({
  active,
  children,
}: {
  active: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  const weight = useRef(0);

  useFrame((_, delta) => {
    const group = ref.current;
    if (!group) return;
    const target = active ? 1 : 0;
    weight.current += (target - weight.current) * Math.min(1, delta * 7);
    group.visible = weight.current > 0.02;
    group.scale.setScalar(0.86 + weight.current * 0.14);
  });

  return <group ref={ref}>{children}</group>;
}

/* ---------------------------------------------------------------- security -- */

function SecurityStage({ glow, isLight }: { glow: THREE.Texture | null; isLight: boolean }) {
  const rings = useRef<THREE.Group>(null);
  const sigHex = isLight ? "#0D8A53" : "#2BE38A";
  const ringSecondary = isLight ? "#11141A" : "#E8E6E1";

  useFrame((state) => {
    if (!rings.current) return;
    const t = state.clock.elapsedTime;
    rings.current.rotation.y = t * 0.5;
    rings.current.rotation.z = Math.sin(t * 0.4) * 0.12;
  });

  return (
    <group position={[u(200), 0.15, u(CORRIDOR_ROW * BLOCK_M)]}>
      <mesh position={[0, 0.032, 0]}>
        <boxGeometry args={[0.085, 0.068, 0.04]} />
        <meshStandardMaterial color={isLight ? "#2A3342" : "#1B2129"} roughness={0.72} metalness={0.28} />
      </mesh>
      <mesh position={[0, 0.074, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.03, 0.0065, 8, 22, Math.PI]} />
        <meshStandardMaterial color={isLight ? "#6C7480" : "#DAD7D0"} roughness={0.35} metalness={0.55} />
      </mesh>
      <mesh position={[0, 0.032, 0.021]}>
        <circleGeometry args={[0.0075, 12]} />
        <meshBasicMaterial color={sigHex} toneMapped={false} />
      </mesh>

      <sprite position={[0, 0.04, 0]} scale={[0.34, 0.34, 1]}>
        <spriteMaterial
          map={glow ?? undefined}
          color={sigHex}
          transparent
          opacity={isLight ? 0.42 : 0.35}
          depthWrite={false}
          blending={isLight ? THREE.NormalBlending : THREE.AdditiveBlending}
          toneMapped={false}
          fog={false}
        />
      </sprite>

      <group ref={rings} position={[0, 0.04, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.068, 0.0018, 6, 40]} />
          <meshBasicMaterial color={sigHex} toneMapped={false} transparent opacity={0.85} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.022, 0]}>
          <torusGeometry args={[0.052, 0.0012, 6, 32]} />
          <meshBasicMaterial color={ringSecondary} toneMapped={false} transparent opacity={0.4} />
        </mesh>
      </group>
    </group>
  );
}

/* -------------------------------------------------------------- dispatcher -- */

const ROUTE_M: Array<[number, number]> = [
  [0, 600],
  [200, 600],
  [200, 400],
  [400, 400],
  [600, 400],
  [600, 200],
];

const HOSPITALS = [
  { xM: 200, yM: 400, score: 0.58, chosen: false },
  { xM: 600, yM: 200, score: 0.94, chosen: true },
  { xM: 800, yM: 600, score: 0.41, chosen: false },
];

function buildRoute() {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < ROUTE_M.length - 1; i += 1) {
    const [ax, ay] = ROUTE_M[i];
    const [bx, by] = ROUTE_M[i + 1];
    const steps = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / 25));
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      points.push(new THREE.Vector3(u(ax + (bx - ax) * t), 0.052, u(ay + (by - ay) * t)));
    }
  }
  const last = ROUTE_M[ROUTE_M.length - 1];
  points.push(new THREE.Vector3(u(last[0]), 0.052, u(last[1])));

  const width = 0.024;
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dir = new THREE.Vector3().subVectors(next, prev).setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(width / 2);
    vertices.push(points[i].x - side.x, points[i].y, points[i].z - side.z);
    vertices.push(points[i].x + side.x, points[i].y, points[i].z + side.z);
    if (i > 0) {
      const base = (i - 1) * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.setDrawRange(0, 0);

  return { points, geometry, segments: (points.length - 1) * 6 };
}

function DispatcherStage({
  stageRef,
  glow,
  isLight,
}: {
  stageRef: React.MutableRefObject<number>;
  glow: THREE.Texture | null;
  isLight: boolean;
}) {
  const route = useMemo(buildRoute, []);
  const headRef = useRef<THREE.Sprite>(null);
  const materialRef = useRef<THREE.MeshBasicMaterial>(null);
  const sigHex = isLight ? "#0D8A53" : "#2BE38A";

  useEffect(() => () => route.geometry.dispose(), [route]);

  useFrame(() => {
    const stage = stageRef.current;
    const draw = THREE.MathUtils.clamp((stage - 0.55) / 0.85, 0, 1);
    route.geometry.setDrawRange(0, Math.round((route.segments * draw) / 6) * 6);

    if (headRef.current) {
      const index = Math.min(
        route.points.length - 1,
        Math.max(0, Math.round((route.points.length - 1) * draw)),
      );
      const point = route.points[index];
      headRef.current.position.set(point.x, 0.08, point.z);
      headRef.current.visible = draw > 0.01 && draw < 0.999;
    }
    if (materialRef.current) {
      materialRef.current.opacity = draw > 0.01 ? 0.9 : 0;
    }
  });

  return (
    <group>
      <mesh geometry={route.geometry} frustumCulled={false}>
        <meshBasicMaterial
          ref={materialRef}
          color={sigHex}
          transparent
          opacity={0.9}
          depthWrite={false}
          toneMapped={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {HOSPITALS.map((hospital) => (
        <group
          key={`${hospital.xM}-${hospital.yM}`}
          position={[u(hospital.xM), 0.02, u(hospital.yM)]}
        >
          <mesh position={[0, 0.09, 0]}>
            <boxGeometry args={[0.005, 0.18, 0.005]} />
            <meshStandardMaterial color={isLight ? "#8A93A2" : "#3A4351"} roughness={0.9} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
            <circleGeometry args={[0.03, 18]} />
            <meshBasicMaterial
              color={hospital.chosen ? sigHex : "#8A8F98"}
              transparent
              opacity={hospital.chosen ? 0.95 : 0.5}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0.014, 0.03 + hospital.score * 0.07, 0]}>
            <boxGeometry args={[0.006, hospital.score * 0.14, 0.006]} />
            <meshBasicMaterial
              color={hospital.chosen ? sigHex : "#6F7681"}
              transparent
              opacity={hospital.chosen ? 0.9 : 0.55}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}

      <sprite ref={headRef} scale={[0.16, 0.16, 1]} visible={false}>
        <spriteMaterial
          map={glow ?? undefined}
          color={sigHex}
          transparent
          opacity={0.65}
          depthWrite={false}
          blending={isLight ? THREE.NormalBlending : THREE.AdditiveBlending}
          toneMapped={false}
          fog={false}
        />
      </sprite>
    </group>
  );
}

/* ---------------------------------------------------------------- junction -- */

interface Packet {
  from: number;
  to: number;
  phase: number;
  ack: boolean;
}

const PACKETS: Packet[] = Array.from({ length: GRID - 1 }).flatMap((_, index) => [
  { from: index, to: index + 1, phase: 0, ack: false },
  { from: index + 1, to: index, phase: 0.46, ack: true },
]);

function JunctionStage({ isLight }: { isLight: boolean }) {
  const ref = useRef<THREE.Points>(null);

  const buffers = useMemo(() => {
    const position = new Float32Array(PACKETS.length * 3);
    const color = new Float32Array(PACKETS.length * 4);
    return { position, color };
  }, []);

  const palette = useMemo(
    () => ({
      request: new THREE.Color(isLight ? "#11141A" : "#E8E6E1"),
      ack: new THREE.Color(isLight ? "#0D8A53" : "#2BE38A"),
    }),
    [isLight],
  );

  useFrame((state) => {
    const points = ref.current;
    if (!points) return;
    const row = CORRIDOR_ROW * BLOCK_M;
    const t = state.clock.elapsedTime;

    PACKETS.forEach((packet, index) => {
      const travel = (t * 0.42 + packet.phase) % 1;
      const eased = travel;
      const fromX = u(packet.from * BLOCK_M);
      const toX = u(packet.to * BLOCK_M);
      buffers.position[index * 3] = fromX + (toX - fromX) * eased;
      buffers.position[index * 3 + 1] = 0.09;
      buffers.position[index * 3 + 2] = u(row) + (packet.ack ? -0.05 : 0.05);

      const color = packet.ack ? palette.ack : palette.request;
      const fade = Math.sin(Math.PI * travel) * 0.85 + 0.15;
      if (isLight) {
        buffers.color[index * 4] = color.r;
        buffers.color[index * 4 + 1] = color.g;
        buffers.color[index * 4 + 2] = color.b;
        buffers.color[index * 4 + 3] = fade;
      } else {
        buffers.color[index * 4] = color.r * fade;
        buffers.color[index * 4 + 1] = color.g * fade;
        buffers.color[index * 4 + 2] = color.b * fade;
        buffers.color[index * 4 + 3] = 1;
      }
    });

    const geometry = points.geometry;
    (geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
  });

  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[buffers.position, 3]} />
        <bufferAttribute attach="attributes-color" args={[buffers.color, 4]} />
      </bufferGeometry>
      <pointsMaterial
        size={9}
        sizeAttenuation={false}
        vertexColors
        transparent
        depthWrite={false}
        blending={isLight ? THREE.NormalBlending : THREE.AdditiveBlending}
        toneMapped={false}
        fog={false}
      />
    </points>
  );
}

/* ---------------------------------------------------------------- guidance -- */

const ADVISORIES = ["CLEAR LANE 1", "MOVE RIGHT"];
const PANEL_W = 512;
const PANEL_H = 160;

function VmsBoard({ active }: { active: boolean }) {
  const [index, setIndex] = useState(0);

  const board = useMemo(() => {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = PANEL_W;
    canvas.height = PANEL_H;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return { canvas, texture, ctx: canvas.getContext("2d") };
  }, []);

  function paint(text: string) {
    if (!board?.ctx) return;
    const { ctx } = board;
    ctx.fillStyle = "#06090D";
    ctx.fillRect(0, 0, PANEL_W, PANEL_H);
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, PANEL_W - 4, PANEL_H - 4);
    ctx.fillStyle = "#2BE38A";
    ctx.font = "600 62px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, PANEL_W / 2, PANEL_H / 2 + 12);
    ctx.fillStyle = "rgba(232,230,225,0.45)";
    ctx.font = "500 26px 'JetBrains Mono', monospace";
    ctx.fillText(`VMS / ROW 0${CORRIDOR_ROW + 1}`, PANEL_W / 2, 26);
    board.texture.needsUpdate = true;
  }

  useEffect(() => {
    paint(ADVISORIES[index]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, board]);

  useEffect(() => {
    if (!active) return;
    setIndex(0);
    const id = window.setInterval(() => setIndex((current) => (current + 1) % ADVISORIES.length), 2800);
    return () => window.clearInterval(id);
  }, [active]);

  if (!board) return null;

  return (
    <group position={[u(760), 0, u(CORRIDOR_ROW * BLOCK_M - 22)]} rotation={[0, Math.PI / 4, 0]}>
      <mesh position={[0, 0.2, 0]}>
        <boxGeometry args={[0.006, 0.4, 0.006]} />
        <meshStandardMaterial color="#2E3641" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.46, 0]}>
        <planeGeometry args={[0.42, 0.132]} />
        <meshBasicMaterial map={board.texture} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.46, -0.004]}>
        <planeGeometry args={[0.44, 0.15]} />
        <meshBasicMaterial color="#05070A" />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ public -- */

export function StageVisuals({
  stageRef,
  active,
  glow,
  isLight = false,
}: {
  stageRef: React.MutableRefObject<number>;
  active: number;
  glow: THREE.Texture | null;
  isLight?: boolean;
}) {
  return (
    <>
      <StageGroup active={active === 0}>
        <SecurityStage glow={glow} isLight={isLight} />
      </StageGroup>
      <StageGroup active={active === 1}>
        <DispatcherStage stageRef={stageRef} glow={glow} isLight={isLight} />
      </StageGroup>
      <StageGroup active={active === 2}>
        <JunctionStage isLight={isLight} />
      </StageGroup>
      <StageGroup active={active === 3}>
        <VmsBoard active={active === 3} />
      </StageGroup>
    </>
  );
}
