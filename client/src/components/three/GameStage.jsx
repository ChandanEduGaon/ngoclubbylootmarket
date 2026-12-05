import { Component, Suspense, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';

// Shared 3D stage for the games. Pure display layer: scenes receive the server
// result as props and play a scripted animation that lands on it. Never decide
// outcomes here.
//
// - one <Canvas> per page (browsers cap WebGL contexts)
// - dpr capped for phones, frameloop "demand" while idle (scenes call invalidate())
// - falls back to `fallback` (the original DOM visual) if WebGL is missing,
//   the context is lost, or anything inside throws

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

class StageBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { console.warn('[GameStage] falling back to 2D:', err?.message); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export default function GameStage({
  children,
  fallback = null,
  className = '',
  camera = { position: [0, 0, 6], fov: 40 },
  frameloop = 'demand',
}) {
  const ok = useMemo(() => webglAvailable(), []);
  if (!ok) return fallback;

  return (
    <StageBoundary fallback={fallback}>
      <div className={`relative ${className}`}>
        <Canvas
          dpr={[1, 1.75]}
          frameloop={frameloop}
          camera={camera}
          shadows
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
          }}
        >
          <ambientLight intensity={0.5} />
          <directionalLight
            position={[3, 5, 4]}
            intensity={1.4}
            castShadow
            shadow-mapSize={[512, 512]}
          />
          <pointLight position={[-4, 2, 3]} intensity={0.8} color="#fde68a" />
          <Suspense fallback={null}>
            {/* procedural studio reflections: no network fetch, metals still look metallic */}
            <Environment resolution={128}>
              <Lightformer form="rect" intensity={3} position={[0, 4, 3]} scale={[8, 3, 1]} color="#fff3c4" />
              <Lightformer form="rect" intensity={1.5} position={[-5, 1, 2]} scale={[3, 5, 1]} color="#a7f3d0" />
              <Lightformer form="rect" intensity={1.5} position={[5, 1, 2]} scale={[3, 5, 1]} color="#fde68a" />
            </Environment>
            {children}
          </Suspense>
        </Canvas>
      </div>
    </StageBoundary>
  );
}
