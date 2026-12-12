"use client";

/**
 * HangoutDiorama — a tiny shared 3D scene for the server Hangout panel.
 *
 * One WebGL canvas renders the REAL procedural avatars (the same AvatarModel as
 * the editor and voice tiles) of whoever is in the voice lounge, standing in a
 * row on a simple ground plane under soft light with a faux contact shadow.
 * Fixed camera framed to the row; no controls, no elaborate scenery — the
 * characters are the focus. Unmounted by the panel when collapsed, so it does
 * no work when hidden.
 */

import { Suspense, useEffect, useMemo } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { sanitizeConfig, DEFAULT_AVATAR, type AvatarConfig } from "../lib/avatar";
import { AvatarModel } from "./Avatar3D";

/** Aim the fixed camera at the row's mid-height so heads/feet aren't cropped. */
function CameraAim({ dist }: { dist: number }) {
  const { camera } = useThree();
  useEffect(() => {
    camera.position.set(0, 1.5, dist);
    camera.lookAt(0, 1.05, 0);
    camera.updateProjectionMatrix();
  }, [camera, dist]);
  return null;
}

export type DioramaPerson = {
  handle: string;
  config: AvatarConfig | string | null | undefined;
  speaking?: boolean;
};

function Shadow({ x, scale }: { x: number; scale: number }) {
  return (
    <mesh position={[x, 0.02, 0.1]} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[0.42 * scale, 24]} />
      <meshBasicMaterial color="#000000" transparent opacity={0.18} />
    </mesh>
  );
}

export default function HangoutDiorama({ people }: { people: DioramaPerson[] }) {
  const laid = useMemo(() => {
    const n = Math.max(1, people.length);
    const spacing = n <= 3 ? 1.25 : n <= 5 ? 1.05 : 0.92;
    return people.map((p, i) => ({
      ...p,
      cfg: sanitizeConfig(p.config ?? null) ?? DEFAULT_AVATAR,
      x: (i - (n - 1) / 2) * spacing,
    }));
  }, [people]);

  const n = Math.max(1, people.length);
  // pull the camera back as the row grows so nobody is cropped
  const dist = 3.4 + Math.min(6, n) * 0.62;

  return (
    <div className="hangout-diorama">
      <Canvas
        camera={{ position: [0, 1.5, dist], fov: 34 }}
        dpr={[1, 1.75]}
        frameloop="always"
        gl={{ alpha: true, antialias: true }}
      >
        <CameraAim dist={dist} />
        <ambientLight intensity={0.9} />
        <directionalLight position={[3, 6, 4]} intensity={1.05} />
        <directionalLight position={[-4, 3, -2]} intensity={0.35} />

        {/* ground plane */}
        <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[40, 40]} />
          <meshStandardMaterial color="#2a2733" roughness={1} />
        </mesh>

        <Suspense fallback={null}>
          {laid.map((p) => (
            <group key={p.handle} position={[p.x, 0, 0]}>
              <Shadow x={0} scale={1} />
              <AvatarModel config={p.cfg} speaking={p.speaking} idle />
            </group>
          ))}
        </Suspense>
      </Canvas>
    </div>
  );
}
