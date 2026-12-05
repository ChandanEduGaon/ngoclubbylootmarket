import { Suspense, lazy } from 'react';

// Light entry point for pages: keeps three.js / react-three-fiber out of the main
// bundle. Shows `fallback` (the original DOM visual) while the 3D chunk loads
// and whenever WebGL is unavailable.
const GameStage = lazy(() => import('./GameStage'));

export default function Stage3D({ fallback = null, ...props }) {
  return (
    <Suspense fallback={fallback}>
      <GameStage fallback={fallback} {...props} />
    </Suspense>
  );
}
