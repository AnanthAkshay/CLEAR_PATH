"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  AMB_SPEED,
  BLOCK_M,
  CORRIDOR_ROW,
  END_M,
  GRID,
  LANE_M,
  M2U,
  ROAD_W_M,
  SPAN_M,
  START_M,
  ambulanceXM,
  carWorld,
  cityTime,
  isGreen,
  makeCars,
  mulberry32,
  nextJunction,
  preemptPhase,
  u,
  type Axis,
  type CarSpec,
} from "@/lib/city";
import { STAGE_POSES, StageVisuals } from "./StageVisuals";
import { useTheme } from "./ThemeProvider";

const CAR_LEN = 5.2 * M2U;
const CAR_W = 2.2 * M2U;
const ROAD_LENGTH = SPAN_M * M2U + 1.6;
const ROAD_WIDTH = ROAD_W_M * M2U;
const TRAIL_SAMPLES = 36;

const BUILDING_COLORS_DARK = ["#3A4351", "#333B47", "#414B5A", "#2E3540", "#37404D"];
const BUILDING_COLORS_LIGHT = ["#D2CEC5", "#C9C5BC", "#DAD6CE", "#BFBBB2", "#CCC8BF"];

/* ------------------------------------------------------------------ glow -- */

/**
 * A single soft radial ramp is all the "bloom" the hero needs: it is applied
 * with additive blending to the signal lamps and the ambulance only, so
 * nothing else in the city can bloom and there is no post pass to pay for.
 *
 * One texture per canvas so unmounting a scene can dispose it without pulling
 * it out from under another live scene.
 */
function makeGlowTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.16, "rgba(255,255,255,0.6)");
  gradient.addColorStop(0.42, "rgba(255,255,255,0.14)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/* ---------------------------------------------------------------- layout -- */

interface Block {
  x: number;
  z: number;
  size: number;
}

interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  color: string;
}

function buildLayout(isLight: boolean) {
  const random = mulberry32(0x1a2b3c);
  const blocks: Block[] = [];
  const buildings: Building[] = [];
  const inner = BLOCK_M - ROAD_W_M;
  const palette = isLight ? BUILDING_COLORS_LIGHT : BUILDING_COLORS_DARK;

  for (let r = 0; r < GRID - 1; r += 1) {
    for (let c = 0; c < GRID - 1; c += 1) {
      const cxM = (c + 0.5) * BLOCK_M;
      const cyM = (r + 0.5) * BLOCK_M;
      blocks.push({ x: u(cxM), z: u(cyM), size: inner * M2U });

      const count = 3 + Math.floor(random() * 3);
      for (let i = 0; i < count; i += 1) {
        const wM = 34 + random() * 40;
        const dM = 34 + random() * 40;
        const slack = Math.max(0, (inner - 30) / 2 - Math.max(wM, dM) / 2);
        const xM = cxM + (random() * 2 - 1) * slack;
        const yM = cyM + (random() * 2 - 1) * slack;
        const centrality = 1 - Math.hypot(xM - SPAN_M / 2, yM - SPAN_M / 2) / (SPAN_M * 0.72);
        const heightFactor = Math.pow(Math.max(0.1, centrality), 2);
        const hM = 12 + heightFactor * 92 * (0.55 + random() * 0.9);
        buildings.push({
          x: u(xM),
          z: u(yM),
          w: wM * M2U,
          d: dM * M2U,
          h: hM * M2U,
          color: palette[Math.floor(random() * palette.length)],
        });
      }
    }
  }

  buildings.sort((a, b) => a.x + a.z - (b.x + b.z));
  return { blocks, buildings };
}

/* ------------------------------------------------------------------ city -- */

function City({ glow, isLight }: { glow: THREE.Texture | null; isLight: boolean }) {
  const { blocks, buildings } = useMemo(() => buildLayout(isLight), [isLight]);
  const blockRef = useRef<THREE.InstancedMesh>(null);
  const buildingRef = useRef<THREE.InstancedMesh>(null);
  const roads = useMemo(() => Array.from({ length: GRID }, (_, index) => index), []);

  useEffect(() => {
    const mesh = blockRef.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    blocks.forEach((block, index) => {
      position.set(block.x, 0.005, block.z);
      scale.set(block.size, block.size, 1);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [blocks]);

  useEffect(() => {
    const mesh = buildingRef.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const color = new THREE.Color();
    buildings.forEach((building, index) => {
      position.set(building.x, building.h / 2, building.z);
      scale.set(building.w, building.h, building.d);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, color.set(building.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [buildings]);

  const roadColor = isLight ? "#B7BEC8" : "#232B36";
  const groundColor = isLight ? "#ECE9DF" : "#0E1218";
  const blockColor = isLight ? "#E2DFD5" : "#1C222B";

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[30, 30]} />
        <meshBasicMaterial color={groundColor} />
      </mesh>

      {roads.map((index) => (
        <mesh
          key={`road-ew-${index}`}
          position={[0, 0.012, u(index * BLOCK_M)]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[ROAD_LENGTH, ROAD_WIDTH]} />
          <meshStandardMaterial color={roadColor} roughness={1} metalness={0} />
        </mesh>
      ))}
      {roads.map((index) => (
        <mesh
          key={`road-ns-${index}`}
          position={[u(index * BLOCK_M), 0.012, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[ROAD_WIDTH, ROAD_LENGTH]} />
          <meshStandardMaterial color={roadColor} roughness={1} metalness={0} />
        </mesh>
      ))}

      <instancedMesh
        ref={blockRef}
        args={[undefined, undefined, blocks.length]}
        frustumCulled={false}
      >
        <planeGeometry args={[1, 1]} />
        <meshStandardMaterial color={blockColor} roughness={1} metalness={0} />
      </instancedMesh>

      <instancedMesh
        ref={buildingRef}
        args={[undefined, undefined, buildings.length]}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.94} metalness={0.02} />
      </instancedMesh>

      <mesh position={[0, 0.009, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[16, 16]} />
        <meshBasicMaterial
          map={glow ?? undefined}
          color={isLight ? "#DFDBD0" : "#151C24"}
          transparent
          opacity={isLight ? 0.45 : 0.5}
          depthWrite={false}
          blending={isLight ? THREE.NormalBlending : THREE.AdditiveBlending}
          toneMapped={false}
          fog={false}
        />
      </mesh>
    </group>
  );
}

/* ----------------------------------------------------------------- lamps -- */

interface Lamp {
  axis: Axis;
  r: number;
  c: number;
  x: number;
  z: number;
}

const LAMPS: Lamp[] = Array.from({ length: GRID }).flatMap((_, r) =>
  Array.from({ length: GRID }, (__, c) => [
    {
      axis: "EW" as Axis,
      r,
      c,
      x: u(c * BLOCK_M - 14),
      z: u(r * BLOCK_M - (ROAD_W_M / 2 + 5)),
    },
    {
      axis: "NS" as Axis,
      r,
      c,
      x: u(c * BLOCK_M + (ROAD_W_M / 2 + 5)),
      z: u(r * BLOCK_M + 14),
    },
  ]),
).flat();

function Signals({ glow, isLight }: { glow: THREE.Texture | null; isLight: boolean }) {
  const haloRef = useRef<THREE.Points>(null);
  const coreRef = useRef<THREE.Points>(null);
  const poleRef = useRef<THREE.InstancedMesh>(null);

  const buffers = useMemo(() => {
    const count = LAMPS.length;
    const haloPosition = new Float32Array(count * 3);
    const corePosition = new Float32Array(count * 3);
    LAMPS.forEach((lamp, index) => {
      haloPosition.set([lamp.x, 0.055, lamp.z], index * 3);
      corePosition.set([lamp.x, 0.055, lamp.z], index * 3);
    });
    return {
      haloPosition,
      haloColor: new Float32Array(count * 4),
      corePosition,
      coreColor: new Float32Array(count * 4),
    };
  }, []);

  const colors = useMemo(
    () => ({
      green: new THREE.Color(isLight ? "#0D8A53" : "#2BE38A"),
      red: new THREE.Color(isLight ? "#D9381E" : "#FF4D2E"),
      scratch: new THREE.Color(),
    }),
    [isLight],
  );

  useEffect(() => {
    const mesh = poleRef.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    LAMPS.forEach((lamp, index) => {
      matrix.makeTranslation(lamp.x, 0.026, lamp.z);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame(() => {
    const t = cityTime();
    const haloGeometry = haloRef.current?.geometry;
    const coreGeometry = coreRef.current?.geometry;
    if (!haloGeometry || !coreGeometry) return;

    LAMPS.forEach((lamp, index) => {
      const open = isGreen(lamp.axis, lamp.r, lamp.c, t);
      const preempting =
        lamp.r === CORRIDOR_ROW && preemptPhase(lamp.c * BLOCK_M, t) !== null;
      const pulse = preempting ? 0.82 + 0.18 * Math.sin(t * 7.5) : 1;
      const source = open ? colors.green : colors.red;
      const strength = (open ? 1 : 0.72) * pulse;

      if (isLight) {
        buffers.haloColor[index * 4] = source.r;
        buffers.haloColor[index * 4 + 1] = source.g;
        buffers.haloColor[index * 4 + 2] = source.b;
        buffers.haloColor[index * 4 + 3] = 0.52 * strength;

        buffers.coreColor[index * 4] = source.r;
        buffers.coreColor[index * 4 + 1] = source.g;
        buffers.coreColor[index * 4 + 2] = source.b;
        buffers.coreColor[index * 4 + 3] = Math.min(1, 0.98 * strength);
      } else {
        colors.scratch.copy(source).multiplyScalar(strength * 0.5);
        buffers.haloColor[index * 4] = colors.scratch.r;
        buffers.haloColor[index * 4 + 1] = colors.scratch.g;
        buffers.haloColor[index * 4 + 2] = colors.scratch.b;
        buffers.haloColor[index * 4 + 3] = 1;

        colors.scratch.copy(source).multiplyScalar(Math.min(1, strength * 0.95));
        buffers.coreColor[index * 4] = colors.scratch.r;
        buffers.coreColor[index * 4 + 1] = colors.scratch.g;
        buffers.coreColor[index * 4 + 2] = colors.scratch.b;
        buffers.coreColor[index * 4 + 3] = 1;
      }
    });

    (haloGeometry.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
    (coreGeometry.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
  });

  const blend = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;

  return (
    <group>
      <instancedMesh ref={poleRef} args={[undefined, undefined, LAMPS.length]} frustumCulled={false}>
        <boxGeometry args={[0.008, 0.05, 0.008]} />
        <meshStandardMaterial color={isLight ? "#7A8290" : "#2A3038"} roughness={1} metalness={0} />
      </instancedMesh>

      <points ref={haloRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[buffers.haloPosition, 3]} />
          <bufferAttribute attach="attributes-color" args={[buffers.haloColor, 4]} />
        </bufferGeometry>
        <pointsMaterial
          map={glow ?? undefined}
          size={isLight ? 28 : 34}
          sizeAttenuation={false}
          vertexColors
          transparent
          depthWrite={false}
          blending={blend}
          toneMapped={false}
          fog={false}
        />
      </points>

      <points ref={coreRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[buffers.corePosition, 3]} />
          <bufferAttribute attach="attributes-color" args={[buffers.coreColor, 4]} />
        </bufferGeometry>
        <pointsMaterial
          map={glow ?? undefined}
          size={isLight ? 10 : 9}
          sizeAttenuation={false}
          vertexColors
          transparent
          depthWrite={false}
          blending={blend}
          toneMapped={false}
          fog={false}
        />
      </points>
    </group>
  );
}

/* ---------------------------------------------------------------- traffic -- */

function Traffic({ cars }: { cars: CarSpec[] }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const state = useMemo(
    () => ({
      along: Float32Array.from(cars.map((car) => car.along)),
      speed: new Float32Array(cars.length),
      dummy: new THREE.Object3D(),
    }),
    [cars],
  );

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const color = new THREE.Color();
    cars.forEach((car, index) => {
      mesh.setColorAt(index, color.set(car.color));
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [cars]);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(0.05, delta);
    const t = cityTime();
    const { along, speed, dummy } = state;

    for (let i = 0; i < cars.length; i += 1) {
      const car = cars[i];
      let target = car.cruise;

      // Signals: brake for the stop line when the approach has no green.
      const approach = nextJunction(car, along[i]);
      let blocked = false;
      if (approach && approach.distance < 85) {
        const junctionRow = car.axis === "EW" ? car.road : approach.index;
        const junctionCol = car.axis === "EW" ? approach.index : car.road;
        if (!isGreen(car.axis, junctionRow, junctionCol, t)) {
          blocked = true;
          target = Math.min(target, Math.max(0, (approach.distance - 4) * 0.85));
        }
      }

      // Car following: keep a gap to the nearest vehicle ahead in the lane.
      let gap = Infinity;
      for (let j = 0; j < cars.length; j += 1) {
        if (j === i) continue;
        const other = cars[j];
        if (other.axis !== car.axis || other.road !== car.road || other.dir !== car.dir) continue;
        const ahead = (along[j] - along[i]) * car.dir;
        if (ahead > 0 && ahead < gap) gap = ahead;
      }
      if (gap < 16) target = Math.min(target, Math.max(0, (gap - 7.5) * 1.8));

      const diff = target - speed[i];
      const rate = diff > 0 ? 3.4 : 11;
      speed[i] += Math.sign(diff) * Math.min(Math.abs(diff), rate * dt);
      along[i] += speed[i] * car.dir * dt;

      // Never creep over a red stop line.
      if (blocked && approach) {
        if (car.dir > 0 && along[i] > approach.stopAtM) {
          along[i] = approach.stopAtM;
          speed[i] = 0;
        } else if (car.dir < 0 && along[i] < approach.stopAtM) {
          along[i] = approach.stopAtM;
          speed[i] = 0;
        }
      }

      // Wrap off-screen so the flow never visibly teleports.
      if (along[i] > END_M + 40) along[i] = START_M - 40;
      if (along[i] < START_M - 40) along[i] = END_M + 40;

      const world = carWorld(car, along[i]);
      const eastWest = car.axis === "EW";
      dummy.position.set(u(world.xM), 0.018, u(world.yM));
      dummy.scale.set(eastWest ? CAR_LEN : CAR_W, 0.02, eastWest ? CAR_W : CAR_LEN);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, cars.length]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.75} metalness={0.15} />
    </instancedMesh>
  );
}

/* -------------------------------------------------------------- ambulance -- */

function Ambulance({ glow, isLight }: { glow: THREE.Texture | null; isLight: boolean }) {
  const groupRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Sprite>(null);
  const trailRef = useRef<THREE.Points>(null);

  const trail = useMemo(
    () => ({
      position: new Float32Array(TRAIL_SAMPLES * 3),
      color: new Float32Array(TRAIL_SAMPLES * 4),
    }),
    [],
  );

  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;
    const t = cityTime();
    const xM = ambulanceXM(t);
    const zM = CORRIDOR_ROW * BLOCK_M + LANE_M;
    const onScreen = xM <= END_M;

    group.visible = onScreen;
    group.position.set(u(xM), 0.02, u(zM));

    const flicker = 0.78 + Math.sin(t * 11) * 0.14 + Math.sin(t * 23) * 0.06;
    if (haloRef.current) {
      (haloRef.current.material as THREE.SpriteMaterial).opacity = (isLight ? 0.65 : 0.5) * flicker;
    }

    for (let k = 0; k < TRAIL_SAMPLES; k += 1) {
      const back = xM - AMB_SPEED * 0.09 * k;
      trail.position[k * 3] = u(back);
      trail.position[k * 3 + 1] = 0.028;
      trail.position[k * 3 + 2] = u(zM);
      const fade = onScreen ? Math.pow(1 - k / TRAIL_SAMPLES, 1.7) * 0.9 : 0;
      if (isLight) {
        trail.color[k * 4] = 0.85;
        trail.color[k * 4 + 1] = 0.22;
        trail.color[k * 4 + 2] = 0.12;
        trail.color[k * 4 + 3] = fade;
      } else {
        trail.color[k * 4] = fade;
        trail.color[k * 4 + 1] = fade * 0.22;
        trail.color[k * 4 + 2] = fade * 0.12;
        trail.color[k * 4 + 3] = 1;
      }
    }

    const geometry = trailRef.current?.geometry;
    if (geometry) {
      (geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
      (geometry.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
    }
  });

  const blend = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
  const emgHex = isLight ? "#D9381E" : "#FF4D2E";

  return (
    <>
      <points ref={trailRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[trail.position, 3]} />
          <bufferAttribute attach="attributes-color" args={[trail.color, 4]} />
        </bufferGeometry>
        <pointsMaterial
          map={glow ?? undefined}
          size={isLight ? 22 : 26}
          sizeAttenuation={false}
          vertexColors
          transparent
          opacity={0.9}
          depthWrite={false}
          blending={blend}
          toneMapped={false}
          fog={false}
        />
      </points>

      <group ref={groupRef}>
        <mesh position={[0, 0.035, 0]}>
          <boxGeometry args={[0.12, 0.042, 0.052]} />
          <meshStandardMaterial color={isLight ? "#FFFFFF" : "#D6D2CA"} roughness={0.9} metalness={0.05} />
        </mesh>
        <mesh position={[-0.038, 0.062, 0]}>
          <boxGeometry args={[0.044, 0.018, 0.042]} />
          <meshStandardMaterial color="#1B2028" roughness={0.7} metalness={0.12} />
        </mesh>
        <mesh position={[0, 0.07, 0]}>
          <boxGeometry args={[0.02, 0.01, 0.04]} />
          <meshBasicMaterial color={emgHex} toneMapped={false} />
        </mesh>
        <sprite ref={haloRef} position={[0, 0.08, 0]} scale={[0.42, 0.42, 1]}>
          <spriteMaterial
            map={glow ?? undefined}
            color={emgHex}
            transparent
            opacity={0.5}
            depthWrite={false}
            blending={blend}
            toneMapped={false}
            fog={false}
          />
        </sprite>
      </group>
    </>
  );
}

/* ------------------------------------------------------------------- rig -- */

function Rig({ stageRef }: { stageRef?: React.MutableRefObject<number> }) {
  const { camera, size } = useThree();
  const pointer = useRef({ x: 0, y: 0 });
  const target = useRef({ x: 0, y: 0 });
  const pose = useMemo(
    () => ({
      position: new THREE.Vector3(),
      target: new THREE.Vector3(),
      look: new THREE.Vector3(),
    }),
    [],
  );

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      target.current.x = (event.clientX / window.innerWidth) * 2 - 1;
      target.current.y = (event.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  useEffect(() => {
    if (stageRef) return;
    const orthographic = camera as THREE.OrthographicCamera;
    if (!orthographic.isOrthographicCamera) return;
    orthographic.zoom = Math.min(size.width / 15.4, size.height / 9.6);
    orthographic.updateProjectionMatrix();
  }, [camera, size.width, size.height, stageRef]);

  useFrame((state, delta) => {
    if (!(camera as THREE.OrthographicCamera).isOrthographicCamera) return;
    const orthographic = camera as THREE.OrthographicCamera;

    // Stage mode: the scroll position owns the camera, scrubbed both ways.
    if (stageRef) {
      const raw = THREE.MathUtils.clamp(stageRef.current, 0, STAGE_POSES.length - 1);
      const index = Math.min(STAGE_POSES.length - 2, Math.floor(raw));
      const local = raw - index;
      const eased = local * local * (3 - 2 * local);
      const from = STAGE_POSES[index];
      const to = STAGE_POSES[index + 1];

      pose.position.set(
        THREE.MathUtils.lerp(from.position[0], to.position[0], eased),
        THREE.MathUtils.lerp(from.position[1], to.position[1], eased),
        THREE.MathUtils.lerp(from.position[2], to.position[2], eased),
      );
      pose.target.set(
        THREE.MathUtils.lerp(from.target[0], to.target[0], eased),
        THREE.MathUtils.lerp(from.target[1], to.target[1], eased),
        THREE.MathUtils.lerp(from.target[2], to.target[2], eased),
      );
      const zoom = THREE.MathUtils.lerp(from.zoom, to.zoom, eased);

      const follow = Math.min(1, delta * 6);
      camera.position.lerp(pose.position, follow);
      orthographic.zoom += (zoom - orthographic.zoom) * follow;
      orthographic.updateProjectionMatrix();
      pose.look.lerp(pose.target, follow);
      camera.lookAt(pose.look);
      return;
    }

    const ease = Math.min(1, delta * 2.4);
    pointer.current.x += (target.current.x - pointer.current.x) * ease;
    pointer.current.y += (target.current.y - pointer.current.y) * ease;

    const drift = state.clock.elapsedTime;
    const swayX = Math.sin(drift * 0.13) * 0.45;
    const swayZ = Math.cos(drift * 0.1) * 0.35;

    camera.position.set(
      16 + swayX + pointer.current.x * 1.35,
      16 - pointer.current.y * 0.8 + Math.sin(drift * 0.07) * 0.25,
      16 + swayZ + pointer.current.x * 1.35,
    );
    camera.lookAt(0, 0.3, 0);
  });

  return null;
}

/* ----------------------------------------------------------------- scene -- */

export default function CityScene({
  paused = false,
  stageRef,
  activeStage = 0,
}: {
  paused?: boolean;
  stageRef?: React.MutableRefObject<number>;
  activeStage?: number;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const glow = useMemo(makeGlowTexture, []);
  const cars = useMemo(() => makeCars(150), []);

  // Route change / unmount: release the GPU texture this canvas owns.
  useEffect(
    () => () => {
      glow?.dispose();
    },
    [glow],
  );

  const bgHex = isLight ? "#F6F5F0" : "#0A0C0F";

  return (
    <Canvas
      orthographic
      frameloop={paused ? "never" : "always"}
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
      camera={{ position: [16, 16, 16], zoom: 84, near: -200, far: 600 }}
    >
      <color attach="background" args={[bgHex]} />
      <fog attach="fog" args={[bgHex, 34, 58]} />
      <ambientLight intensity={isLight ? 1.55 : 1.35} color={isLight ? "#ffffff" : "#ccd7e2"} />
      <hemisphereLight args={isLight ? ["#ffffff", "#d5d0c5", 0.6] : ["#55677a", "#080A0D", 0.55]} />
      <directionalLight position={[10, 16, 8]} intensity={isLight ? 1.65 : 1.9} color={isLight ? "#ffffff" : "#eef4fa"} />
      <directionalLight position={[-12, 8, -10]} intensity={0.65} color={isLight ? "#dce2ea" : "#8497ac"} />

      <Rig stageRef={stageRef} />
      <City glow={glow} isLight={isLight} />
      <Traffic cars={cars} />
      <Signals glow={glow} isLight={isLight} />
      <Ambulance glow={glow} isLight={isLight} />
      {stageRef ? <StageVisuals stageRef={stageRef} active={activeStage} glow={glow} isLight={isLight} /> : null}
    </Canvas>
  );
}
