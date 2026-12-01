import type { AssetProgress } from '../assets/AssetManager';

export class SplashUI {
  private readonly root = document.getElementById('splash-screen')!;
  private readonly packEl = document.getElementById('splash-pack-name')!;
  private readonly percentEl = document.getElementById('splash-percent')!;
  private readonly barFillEl = document.getElementById('splash-bar-fill')!;
  private readonly sizeEl = document.getElementById('splash-size-readout')!;
  private readonly speedEl = document.getElementById('splash-speed-readout')!;
  private readonly sourceBadgeEl = document.getElementById('splash-source-badge')!;

  public update(progress: AssetProgress): void {
    const pct = Math.max(0, Math.min(100, progress.percent));
    this.packEl.textContent = progress.activePack;
    this.percentEl.textContent = `${Math.round(pct)}%`;
    this.barFillEl.style.width = `${pct.toFixed(1)}%`;
    this.sizeEl.textContent = `${progress.loadedMB.toFixed(1)} MB / ${progress.totalMB.toFixed(1)} MB`;
    this.speedEl.textContent = progress.fromCache
      ? 'Instant Cache Boot'
      : `${progress.speedMBps.toFixed(1)} MB/s`;
    this.sourceBadgeEl.textContent = progress.sourceLabel;
  }

  public fadeOutAndHide(): void {
    this.root.classList.add('fade-out');
    window.setTimeout(() => {
      this.root.classList.add('hidden');
    }, 420);
  }
}
