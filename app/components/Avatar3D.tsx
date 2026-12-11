"use client";

import {
  Component,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";

type Props = {
  url: string;
  /** Pixel size of the (square) canvas. */
  size?: number;
  /** Auto-spin the avatar (uses a continuous render loop). */
  spin?: boolean;
  /** Allow drag-to-rotate. */
  interactive?: boolean;
  /** Animate mouth + head while this participant is talking. */
  speaking?: boolean;
  /** Always-on idle life: subtle breathing + blinking. Default on. */
  idle?: boolean;
  /** Shown while loading and if the model fails to load. */
  fallback?: ReactNode;
};

// Morph-target names RPM avatars expose, best mouth opener first.
const MOUTH_KEYS = ["jawOpen", "mouthOpen", "viseme_aa", "viseme_O"];
// Eye-close morphs (ARKit pair, then a single-target fallback).
const BLINK_PAIR = ["eyeBlinkLeft", "eyeBlinkRight"];
const BLINK_SINGLE = ["eyesClosed"];
// Chest bone to drive breathing, most-specific first.
const CHEST_BONES = ["Spine2", "Spine1", "Spine"];

const BLINK_DURATION = 0.14; // seconds, one close+open
const lerp = THREE.MathUtils.lerp;
const nextBlinkDelay = () => 2 + Math.random() * 4;

function Model({
  url,
  speaking,
  idle,
}: {
  url: string;
  speaking?: boolean;
  idle?: boolean;
}) {
  const { scene: original } = useGLTF(url);
  const { invalidate } = useThree();

  // Clone per instance so the same avatar can render (and animate) in more
  // than one canvas at once — a shared three object can't live in two graphs.
  const scene = useMemo(() => cloneSkeleton(original), [original]);

  // Locate mouth + blink morph targets and the head/chest bones once.
  const rig = useMemo(() => {
    const mouths: { mesh: THREE.Mesh; index: number }[] = [];
    const blinks: { mesh: THREE.Mesh; index: number }[] = [];
    let head: THREE.Object3D | null = null;
    let chest: THREE.Object3D | null = null;

    scene.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        if (obj.name === "Head") head = obj;
        if (!chest && CHEST_BONES.includes(obj.name)) chest = obj;
      }
      const mesh = obj as THREE.Mesh;
      const dict = mesh.morphTargetDictionary;
      if (!dict || !mesh.morphTargetInfluences) return;
      for (const k of MOUTH_KEYS) {
        if (k in dict) {
          mouths.push({ mesh, index: dict[k] });
          break;
        }
      }
      const pair = BLINK_PAIR.filter((k) => k in dict);
      if (pair.length) {
        for (const k of pair) blinks.push({ mesh, index: dict[k] });
      } else {
        for (const k of BLINK_SINGLE) {
          if (k in dict) blinks.push({ mesh, index: dict[k] });
        }
      }
    });

    const h = head as THREE.Object3D | null;
    const c = chest as THREE.Object3D | null;
    return {
      mouths,
      blinks,
      head: h,
      chest: c,
      headBaseX: h ? h.rotation.x : 0,
      chestBaseX: c ? c.rotation.x : 0,
    };
  }, [scene]);

  const t = useRef(0);
  const blink = useRef({ countdown: nextBlinkDelay(), blinking: false, bt: 0 });

  useFrame((_, delta) => {
    t.current += delta;

    // --- mouth (only while speaking; eases shut otherwise) ---
    const open = speaking
      ? Math.max(0, Math.sin(t.current * 12)) * 0.35 +
        Math.max(0, Math.sin(t.current * 7 + 1)) * 0.15
      : 0;
    for (const m of rig.mouths) {
      const infl = m.mesh.morphTargetInfluences;
      if (infl) infl[m.index] = lerp(infl[m.index], open, delta * 18);
    }

    // --- head nod while speaking ---
    if (rig.head) {
      const nod = speaking ? Math.sin(t.current * 6) * 0.05 : 0;
      rig.head.rotation.x = lerp(rig.head.rotation.x, rig.headBaseX + nod, delta * 10);
    }

    if (!idle) return;

    // --- breathing (gentle chest rise) ---
    if (rig.chest) {
      rig.chest.rotation.x = rig.chestBaseX + Math.sin(t.current * 1.3) * 0.025;
    }

    // --- blinking (randomized, out of sync between avatars) ---
    const b = blink.current;
    let amt = 0;
    if (b.blinking) {
      b.bt += delta;
      const p = Math.min(1, b.bt / BLINK_DURATION);
      amt = Math.sin(p * Math.PI); // 0 → 1 → 0
      if (p >= 1) {
        b.blinking = false;
        b.bt = 0;
        b.countdown = nextBlinkDelay();
      }
    } else {
      b.countdown -= delta;
      if (b.countdown <= 0) b.blinking = true;
    }
    for (const bl of rig.blinks) {
      if (bl.mesh.morphTargetInfluences) bl.mesh.morphTargetInfluences[bl.index] = amt;
    }
  });

  // When idle is off, nothing ticks, so snap mouth/head back to neutral once
  // talking stops (otherwise the mouth could stick open under "demand").
  useEffect(() => {
    if (idle || speaking) return;
    for (const m of rig.mouths) {
      if (m.mesh.morphTargetInfluences) m.mesh.morphTargetInfluences[m.index] = 0;
    }
    if (rig.head) rig.head.rotation.x = rig.headBaseX;
    invalidate();
  }, [speaking, idle, rig, invalidate]);

  return <primitive object={scene} />;
}

/** Falls back to the 2D avatar (or nothing) if the GLB can't be loaded. */
class ModelBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export default function Avatar3D({
  url,
  size = 220,
  spin = false,
  interactive = false,
  speaking = false,
  idle = true,
  fallback = null,
}: Props) {
  // RPM avatars stand with feet at y=0, head near y≈1.6. Frame the head/bust.
  const target: [number, number, number] = [0, 1.5, 0];
  const locked = Math.PI / 2.15; // keep roughly eye-level when not interactive

  return (
    <div className="avatar3d" style={{ width: size, height: size }}>
      <ModelBoundary fallback={<div className="avatar3d-fallback">{fallback}</div>}>
        <Canvas
          camera={{ position: [0, 1.5, 0.95], fov: 30 }}
          dpr={[1, 2]}
          frameloop={idle || spin || interactive || speaking ? "always" : "demand"}
          gl={{ alpha: true, antialias: true }}
        >
          <ambientLight intensity={0.9} />
          <directionalLight position={[3, 5, 3]} intensity={1.1} />
          <directionalLight position={[-3, 2, -2]} intensity={0.4} />
          <Suspense fallback={null}>
            <Model url={url} speaking={speaking} idle={idle} />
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
      </ModelBoundary>
    </div>
  );
}
