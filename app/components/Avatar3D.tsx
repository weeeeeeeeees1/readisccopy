"use client";

import { Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { sanitizeConfig, type AvatarConfig } from "../lib/avatar";

type Props = {
  /** The avatar recipe, as an object or JSON string. */
  config: AvatarConfig | string | null | undefined;
  size?: number;
  spin?: boolean;
  interactive?: boolean;
  speaking?: boolean;
  /** Always-on idle life: breathing + blinking. Default on. */
  idle?: boolean;
  /** Extra yaw (radians) applied to the whole avatar — for arrow rotation. */
  yaw?: number;
  /** Shown while the config is missing/invalid. */
  fallback?: ReactNode;
};

const lerp = THREE.MathUtils.lerp;
const BLINK_DURATION = 0.14;
const nextBlinkDelay = () => 2 + Math.random() * 4;

function Hair({ style, color }: { style: AvatarConfig["hair"]; color: string }) {
  const mat = <meshStandardMaterial color={color} roughness={0.7} />;
  switch (style) {
    case "none":
      return null;
    case "short":
      return (
        <mesh position={[0, 0.06, 0]}>
          <sphereGeometry args={[0.41, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.6]} />
          {mat}
        </mesh>
      );
    case "buzz":
      return (
        <mesh position={[0, 0.03, 0]}>
          <sphereGeometry args={[0.39, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.48]} />
          {mat}
        </mesh>
      );
    case "ponytail":
      return (
        <group>
          <mesh position={[0, 0.06, 0]}>
            <sphereGeometry args={[0.41, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
            {mat}
          </mesh>
          <mesh position={[0, -0.08, -0.34]} rotation={[0.35, 0, 0]}>
            <capsuleGeometry args={[0.07, 0.34, 6, 12]} />
            {mat}
          </mesh>
        </group>
      );
    case "spiky":
      return (
        <group>
          <mesh position={[0, 0.03, 0]}>
            <sphereGeometry args={[0.39, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.45]} />
            {mat}
          </mesh>
          {[
            [0, 0.42, 0, 0, 0, 0],
            [0.2, 0.36, 0.1, 0, 0, 0.5],
            [-0.2, 0.36, 0.1, 0, 0, -0.5],
            [0.12, 0.38, -0.2, 0.4, 0, 0.2],
            [-0.12, 0.38, -0.2, 0.4, 0, -0.2],
          ].map(([x, y, z, rx, ry, rz], i) => (
            <mesh key={i} position={[x, y, z]} rotation={[rx, ry, rz]}>
              <coneGeometry args={[0.08, 0.2, 8]} />
              {mat}
            </mesh>
          ))}
        </group>
      );
    case "long":
      return (
        <group>
          <mesh position={[0, 0.06, 0]}>
            <sphereGeometry args={[0.42, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
            {mat}
          </mesh>
          <mesh position={[0, -0.12, -0.12]}>
            <sphereGeometry args={[0.34, 20, 20, 0, Math.PI * 2, Math.PI * 0.4, Math.PI * 0.6]} />
            {mat}
          </mesh>
        </group>
      );
    case "mohawk":
      return (
        <mesh position={[0, 0.34, 0]}>
          <boxGeometry args={[0.09, 0.26, 0.5]} />
          {mat}
        </mesh>
      );
    case "afro":
      return (
        <mesh position={[0, 0.12, -0.02]}>
          <sphereGeometry args={[0.5, 24, 24]} />
          {mat}
        </mesh>
      );
    case "bun":
      return (
        <group>
          <mesh position={[0, 0.06, 0]}>
            <sphereGeometry args={[0.41, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
            {mat}
          </mesh>
          <mesh position={[0, 0.42, -0.08]}>
            <sphereGeometry args={[0.15, 16, 16]} />
            {mat}
          </mesh>
        </group>
      );
  }
}

function Accessory({
  kind,
  eyeColor,
}: {
  kind: AvatarConfig["accessory"];
  eyeColor: string;
}) {
  switch (kind) {
    case "none":
      return null;
    case "glasses":
      return (
        <group position={[0, 0.05, 0.34]}>
          {[-0.14, 0.14].map((x) => (
            <mesh key={x} position={[x, 0, 0]}>
              <torusGeometry args={[0.09, 0.016, 12, 24]} />
              <meshStandardMaterial color="#1a1b1e" />
            </mesh>
          ))}
          <mesh position={[0, 0, 0]}>
            <boxGeometry args={[0.1, 0.02, 0.02]} />
            <meshStandardMaterial color="#1a1b1e" />
          </mesh>
        </group>
      );
    case "hat":
      return (
        <group position={[0, 0.28, 0]}>
          <mesh>
            <cylinderGeometry args={[0.46, 0.46, 0.04, 24]} />
            <meshStandardMaterial color="#26272b" />
          </mesh>
          <mesh position={[0, 0.16, 0]}>
            <cylinderGeometry args={[0.33, 0.33, 0.3, 24]} />
            <meshStandardMaterial color="#26272b" />
          </mesh>
        </group>
      );
    case "headphones":
      return (
        <group>
          <mesh rotation={[0, 0, 0]}>
            <torusGeometry args={[0.44, 0.03, 12, 32, Math.PI]} />
            <meshStandardMaterial color="#1a1b1e" />
          </mesh>
          {[-0.42, 0.42].map((x) => (
            <mesh key={x} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.1, 0.1, 0.08, 20]} />
              <meshStandardMaterial color={eyeColor} />
            </mesh>
          ))}
        </group>
      );
    case "earrings":
      return (
        <group>
          {[-0.37, 0.37].map((x) => (
            <mesh key={x} position={[x, -0.08, 0.02]}>
              <sphereGeometry args={[0.04, 12, 12]} />
              <meshStandardMaterial color="#d9a441" metalness={0.6} roughness={0.3} />
            </mesh>
          ))}
        </group>
      );
  }
}

function FacialHair({
  kind,
  color,
}: {
  kind: AvatarConfig["facialHair"];
  color: string;
}) {
  const mat = <meshStandardMaterial color={color} roughness={0.85} />;
  switch (kind) {
    case "none":
      return null;
    case "stubble":
      return (
        <mesh position={[0, -0.17, 0.12]} scale={[1, 0.7, 0.85]}>
          <sphereGeometry
            args={[0.32, 20, 20, 0, Math.PI * 2, Math.PI * 0.58, Math.PI * 0.42]}
          />
          <meshStandardMaterial color={color} roughness={0.9} transparent opacity={0.45} />
        </mesh>
      );
    case "mustache":
      return (
        <mesh position={[0, -0.075, 0.34]}>
          <boxGeometry args={[0.15, 0.03, 0.03]} />
          {mat}
        </mesh>
      );
    case "beard":
      return (
        <group>
          <mesh position={[0, -0.2, 0.14]} scale={[1, 1, 0.7]}>
            <sphereGeometry
              args={[0.3, 20, 20, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5]}
            />
            {mat}
          </mesh>
          <mesh position={[0, -0.075, 0.34]}>
            <boxGeometry args={[0.15, 0.03, 0.03]} />
            {mat}
          </mesh>
        </group>
      );
  }
}

function AvatarModel({
  config,
  speaking,
  idle,
  yaw = 0,
}: {
  config: AvatarConfig;
  speaking?: boolean;
  idle?: boolean;
  yaw?: number;
}) {
  const { invalidate } = useThree();
  const head = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const mouth = useRef<THREE.Mesh>(null);
  const leftEye = useRef<THREE.Group>(null);
  const rightEye = useRef<THREE.Group>(null);
  const t = useRef(0);
  const blink = useRef({ countdown: nextBlinkDelay(), blinking: false, bt: 0 });

  const setEyes = (sy: number) => {
    if (leftEye.current) leftEye.current.scale.y = sy;
    if (rightEye.current) rightEye.current.scale.y = sy;
  };

  useFrame((_, delta) => {
    t.current += delta;

    // mouth: open while speaking, eases shut otherwise
    if (mouth.current) {
      const open = speaking
        ? Math.max(0, Math.sin(t.current * 12)) * 4 +
          Math.max(0, Math.sin(t.current * 7 + 1)) * 1.5
        : 0;
      mouth.current.scale.y = lerp(mouth.current.scale.y, 1 + open, delta * 16);
    }
    // head nod while speaking
    if (head.current) {
      const nod = speaking ? Math.sin(t.current * 6) * 0.05 : 0;
      head.current.rotation.x = lerp(head.current.rotation.x, nod, delta * 10);
    }

    if (!idle) return;

    // breathing
    if (body.current) {
      const s = 1 + Math.sin(t.current * 1.3) * 0.02;
      body.current.scale.y = s;
      body.current.scale.x = 1 + Math.sin(t.current * 1.3) * 0.01;
    }
    // blinking
    const b = blink.current;
    if (b.blinking) {
      b.bt += delta;
      const p = Math.min(1, b.bt / BLINK_DURATION);
      setEyes(1 - Math.sin(p * Math.PI) * 0.9);
      if (p >= 1) {
        b.blinking = false;
        b.bt = 0;
        b.countdown = nextBlinkDelay();
      }
    } else {
      b.countdown -= delta;
      if (b.countdown <= 0) b.blinking = true;
    }
  });

  // reset to neutral when idle is off and talking stops (demand frameloop)
  useEffect(() => {
    if (idle || speaking) return;
    if (mouth.current) mouth.current.scale.y = 1;
    if (head.current) head.current.rotation.x = 0;
    setEyes(1);
    invalidate();
  }, [idle, speaking, invalidate]);

  return (
    // whole avatar positioned so the head sits near y≈1.5 (camera framing)
    <group position={[0, 0, 0]} rotation={[0, yaw, 0]}>
      {/* body / torso — breathes */}
      <group ref={body} position={[0, 1.02, 0]}>
        <mesh>
          <capsuleGeometry args={[0.28, 0.4, 8, 20]} />
          <meshStandardMaterial color={config.outfit} roughness={0.6} />
        </mesh>
      </group>

      {/* head group — nods */}
      <group ref={head} position={[0, 1.5, 0]}>
        <mesh>
          <sphereGeometry args={[0.38, 32, 32]} />
          <meshStandardMaterial color={config.skin} roughness={0.55} />
        </mesh>

        {/* eyes (white + pupil), each group scales for blink */}
        {[-0.14, 0.14].map((x, i) => (
          <group
            key={x}
            ref={i === 0 ? leftEye : rightEye}
            position={[x, 0.05, 0.3]}
          >
            <mesh>
              <sphereGeometry args={[0.075, 16, 16]} />
              <meshStandardMaterial color="#ffffff" roughness={0.3} />
            </mesh>
            <mesh position={[0, 0, 0.05]}>
              <sphereGeometry args={[0.038, 16, 16]} />
              <meshStandardMaterial color={config.eyes} roughness={0.2} />
            </mesh>
          </group>
        ))}

        {/* mouth — shaped by expression, opens while speaking */}
        {config.expression === "neutral" ? (
          <mesh ref={mouth} position={[0, -0.14, 0.34]}>
            <boxGeometry args={[0.16, 0.025, 0.02]} />
            <meshStandardMaterial color="#7a3b3b" roughness={0.5} />
          </mesh>
        ) : (
          <mesh
            ref={mouth}
            position={[0, -0.15, 0.33]}
            rotation={[0, 0, config.expression === "smile" ? Math.PI : 0]}
          >
            <torusGeometry args={[0.08, 0.02, 10, 20, Math.PI]} />
            <meshStandardMaterial color="#7a3b3b" roughness={0.5} />
          </mesh>
        )}

        <FacialHair kind={config.facialHair} color={config.hairColor} />
        <Hair style={config.hair} color={config.hairColor} />
        <Accessory kind={config.accessory} eyeColor={config.eyes} />
      </group>
    </group>
  );
}

export default function Avatar3D({
  config,
  size = 220,
  spin = false,
  interactive = false,
  speaking = false,
  idle = true,
  yaw = 0,
  fallback = null,
}: Props) {
  const parsed = useMemo(() => sanitizeConfig(config ?? null), [config]);
  if (!parsed) {
    return (
      <div className="avatar3d" style={{ width: size, height: size }}>
        <div className="avatar3d-fallback">{fallback}</div>
      </div>
    );
  }

  const target: [number, number, number] = [0, 1.42, 0];
  const locked = Math.PI / 2.15;

  return (
    <div className="avatar3d" style={{ width: size, height: size }}>
      <Canvas
        camera={{ position: [0, 1.46, 1.3], fov: 32 }}
        dpr={[1, 2]}
        frameloop={idle || spin || interactive || speaking ? "always" : "demand"}
        gl={{ alpha: true, antialias: true }}
      >
        <ambientLight intensity={0.85} />
        <directionalLight position={[3, 5, 3]} intensity={1.1} />
        <directionalLight position={[-3, 2, -2]} intensity={0.4} />
        <Suspense fallback={null}>
          <AvatarModel config={parsed} speaking={speaking} idle={idle} yaw={yaw} />
        </Suspense>
        <OrbitControls
          enabled={interactive}
          enablePan={false}
          enableZoom={false}
          autoRotate={spin}
          autoRotateSpeed={3}
          target={target}
          minPolarAngle={interactive ? Math.PI / 3 : locked}
          maxPolarAngle={interactive ? Math.PI / 1.9 : locked}
        />
      </Canvas>
    </div>
  );
}
