import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { WHEEL, surfaceHeight } from './engine/wheelGeometry.js';

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.8)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.4)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Ivory roulette ball; its position is driven entirely by the RouletteMotion controller. */
export default function RouletteBall({ motion }) {
  const ref = useRef();
  const glint = useRef();
  const blob = useRef();
  const blobTex = useMemo(() => blobTexture(), []);
  const R = WHEEL.ballRadius;

  useFrame(({ clock }) => {
    const { pos, speed } = motion.sampleBall(clock.elapsedTime);
    if (!ref.current) return;
    ref.current.position.set(pos[0], pos[1], pos[2]);
    ref.current.rotation.x += speed * 0.05;
    if (glint.current) glint.current.intensity = 0.15 + Math.min(1, speed / 10) * 0.25;

    // contact shadow stays on the surface, so hops read clearly
    const ground = surfaceHeight(Math.hypot(pos[0], pos[2]));
    const lift = Math.max(0, pos[1] - R - ground);
    if (blob.current) {
      blob.current.position.set(pos[0], ground + 0.003, pos[2]);
      const s = 1 + lift * 8;
      blob.current.scale.set(s, s, s);
      blob.current.material.opacity = 0.5 / (1 + lift * 35);
    }
  });

  return (
    <>
      <group ref={ref}>
        <mesh castShadow>
          <sphereGeometry args={[R, 48, 32]} />
          <meshPhysicalMaterial color="#f7f3ea" roughness={0.14} metalness={0} clearcoat={1} clearcoatRoughness={0.05} />
        </mesh>
        <pointLight ref={glint} color="#fff3dc" intensity={0.2} distance={0.25} decay={2} />
      </group>
      <mesh ref={blob} rotation-x={-Math.PI / 2} renderOrder={2}>
        <planeGeometry args={[R * 3.2, R * 3.2]} />
        <meshBasicMaterial map={blobTex} transparent depthWrite={false} opacity={0.5} />
      </mesh>
    </>
  );
}
