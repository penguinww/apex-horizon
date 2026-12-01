import './ui/styles.css';
import { GameEngine } from './core/GameEngine';

function setupOrientationGuard(): void {
  const overlay = document.getElementById('rotate-overlay');
  if (!overlay) return;

  const checkOrientation = () => {
    const isPortrait = window.innerHeight > window.innerWidth;
    overlay.classList.toggle('hidden', !isPortrait);
  };

  checkOrientation();
  window.addEventListener('resize', checkOrientation);
  window.addEventListener('orientationchange', checkOrientation);
}

async function bootstrap(): Promise<void> {
  setupOrientationGuard();

  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Apex Horizon: missing #game-canvas element');
  }

  const engine = new GameEngine(canvas);
  await engine.start();
}

void bootstrap();
