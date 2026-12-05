import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { prefersReducedMotion } from './GameStage';

// Rotation that brings each value to face the camera (+z). Opposite faces sum to 7.
const FACE_ROT = {
  1: [0, 0, 0],
  6: [0, Math.PI, 0],
  3: [0, -Math.PI / 2, 0],
  4: [0, Math.PI / 2, 0],
  2: [Math.PI / 2, 0, 0],
  5: [-Math.PI / 2, 0, 0],
};
// Where each face lives on the cube (rotation of the face's local +z onto the cube side).
const FACE_PLACE = {
  1: [0, 0, 0],
  6: [0, Math.PI, 0],
  3: [0, Math.PI / 2, 0],
  4: [0, -Math.PI / 2, 0],
  2: [-Math.PI / 2, 0, 0],
  5: [Math.PI / 2, 0, 0],
};
const A = 0.4;
const PIPS = {
  1: [[0, 0]],
  2: [[-A, A], [A, -A]],
  3: [[-A, A], [0, 0], [A, -A]],
  4: [[-A, A], [A, A], [-A, -A], [A, -A]],
  5: [[-A, A], [A, A], [0, 0], [-A, -A], [A, -A]],
  6: [[-A, A], [A, A], [-A, 0], [A, 0], [-A, -A], [A, -A]],
};
const TONES = {
  idle: '#f4f1e8',
  win: '#bff5d4',
  lose: '#ffc9c9',
};

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/**
 * Display-only die. `value` (1-6) is the server result; the tumble always ends on it.
 * `tossing` plays the 1.2s tumble, `waiting` wobbles while the request is in flight.
 */
export default function DiceScene({ value = 1, tossing = false, waiting = false, tone = 'idle', duration = 1.2 }) {
  const invalidate = useThree((s) => s.invalidate);
  const hop = useRef();
  const spin = useRef();
  const shadow = useRef();
  const anim = useRef({ t0: null, from: [0, 0, 0], to: [0, 0, 0] });
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const target = FACE_ROT[value] || FACE_ROT[1];

  useFrame(({ clock }) => {
    const a = anim.current;
    const r = spin.current.rotation;

    if (tossing) {
      if (a.t0 === null) {
        a.t0 = clock.elapsedTime;
        a.from = [r.x, r.y, r.z];
        // extra full turns so it visibly tumbles, always ending at the exact face rotation
        a.to = [
          target[0] + Math.PI * 2 * 3,
          target[1] + Math.PI * 2 * 2,
          target[2] + Math.PI * 2,
        ];
      }
      const p = Math.min((clock.elapsedTime - a.t0) / duration, 1);
      const e = reduced ? 1 : easeOut(p);
      r.set(
        a.from[0] + (a.to[0] - a.from[0]) * e,
        a.from[1] + (a.to[1] - a.from[1]) * e,
        a.from[2] + (a.to[2] - a.from[2]) * e,
      );
      const h = reduced ? 0 : Math.sin(Math.PI * p);
      hop.current.position.y = h * 1.1;
      hop.current.scale.setScalar(1 + h * 0.15);
      shadow.current.scale.setScalar(1 - h * 0.4);
      shadow.current.material.opacity = 0.5 - h * 0.3;
      invalidate();
      return;
    }

    a.t0 = null;
    if (waiting && !reduced) {
      r.x += 0.05; r.y += 0.07;
      hop.current.position.y = Math.abs(Math.sin(clock.elapsedTime * 7)) * 0.15;
      invalidate();
    } else {
      // rest exactly on the face
      r.set(target[0], target[1], target[2]);
      hop.current.position.y = 0;
      hop.current.scale.setScalar(1);
    }
  });

  return (
    <group position={[0, 0.1, 0]}>
      <group ref={hop}>
        <group rotation={[0.45, -0.5, 0]}>
          <group ref={spin} scale={0.78}>
            <RoundedBox args={[1.6, 1.6, 1.6]} radius={0.22} smoothness={5} castShadow>
              <meshStandardMaterial color={TONES[tone] || TONES.idle} roughness={0.28} metalness={0.15} />
            </RoundedBox>
            {Object.entries(PIPS).map(([face, pts]) => (
              <group key={face} rotation={FACE_PLACE[face]}>
                {pts.map(([x, y], i) => (
                  <mesh key={i} position={[x, y, 0.806]}>
                    <circleGeometry args={[0.13, 24]} />
                    <meshStandardMaterial color={face === '1' ? '#d62828' : '#1b1b22'} roughness={0.4} />
                  </mesh>
                ))}
              </group>
            ))}
          </group>
        </group>
      </group>

      <mesh ref={shadow} position={[0, -1.15, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.9, 32]} />
        <meshBasicMaterial color="#000" transparent opacity={0.5} depthWrite={false} />
      </mesh>
    </group>
  );
}
