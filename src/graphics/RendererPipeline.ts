import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { QualityPreset, WeatherPreset } from '../core/EventBus';

export class RendererPipeline {
  public readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloomPass: UnrealBloomPass;
  private outputPass: OutputPass;

  public quality: QualityPreset = 'high';
  private bloomEnabled = true;
  private currentDpr = 1.0;
  private maxPresetDpr = 1.5;
  private lastSceneDrawCalls = 0;
  private slowFrameCount = 0;
  private fastFrameCount = 0;
  private isSoftwareRenderer = false;

  constructor(
    canvas: HTMLCanvasElement,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false
    });

    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Detect software WebGL (e.g., headless SwiftShader) to calibrate initial dynamic DPR cleanly
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const str = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        this.isSoftwareRenderer = /swiftshader|llvmpipe|software/i.test(str);
      }
    } catch {
      /* ignore */
    }

    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);

    const renderTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: 0
    });
    this.composer = new EffectComposer(this.renderer, renderTarget);
    this.renderPass = new RenderPass(this.scene, this.camera);
    const origRender = this.renderPass.render.bind(this.renderPass);
    this.renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      origRender(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      this.lastSceneDrawCalls = renderer.info.render.calls;
    };
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
      0.28,
      0.42,
      0.9
    );
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    this.setQuality('high');
    this.resize(width, height);
  }

  public setActiveScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.scene = scene;
    this.camera = camera;
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
  }

  public setWeatherBloom(weather: WeatherPreset): void {
    if (weather === 'rainy_night') {
      this.bloomPass.strength = 0.48;
      this.bloomPass.radius = 0.52;
      this.bloomPass.threshold = 0.86;
    } else if (weather === 'sunset') {
      this.bloomPass.strength = 0.34;
      this.bloomPass.radius = 0.45;
      this.bloomPass.threshold = 0.88;
    } else {
      this.bloomPass.strength = 0.2;
      this.bloomPass.radius = 0.35;
      this.bloomPass.threshold = 0.94;
    }
  }

  public setQuality(preset: QualityPreset): void {
    this.quality = preset;
    this.maxPresetDpr = preset === 'ultra' ? 2.0 : preset === 'high' ? 1.5 : 1.0;
    const baseDpr = this.isSoftwareRenderer
      ? Math.min(1.0, this.maxPresetDpr)
      : Math.min(window.devicePixelRatio || 1, this.maxPresetDpr);
    this.applyDpr(baseDpr);
    this.bloomEnabled = preset !== 'medium';
    this.bloomPass.enabled = this.bloomEnabled;
  }

  private applyDpr(dpr: number): void {
    this.currentDpr = Math.max(0.85, Math.min(this.maxPresetDpr, dpr));
    this.renderer.setPixelRatio(this.currentDpr);
    this.composer.setPixelRatio(this.currentDpr);
  }

  /**
   * Dynamic DPR scaling to protect mobile 60 FPS target under heavy GPU load.
   */
  public adaptPerformance(frameMs: number): void {
    if (this.isSoftwareRenderer) return;
    if (frameMs > 34) {
      this.slowFrameCount++;
      this.fastFrameCount = 0;
      if (this.slowFrameCount >= 8 && this.currentDpr > 0.85) {
        this.slowFrameCount = 0;
        this.applyDpr(this.currentDpr - 0.15);
      }
    } else if (frameMs < 18) {
      this.fastFrameCount++;
      this.slowFrameCount = 0;
      const targetMax = Math.min(window.devicePixelRatio || 1, this.maxPresetDpr);
      if (this.fastFrameCount >= 60 && this.currentDpr < targetMax) {
        this.fastFrameCount = 0;
        this.applyDpr(Math.min(targetMax, this.currentDpr + 0.1));
      }
    }
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(
      Math.max(1, Math.floor(w * 0.5)),
      Math.max(1, Math.floor(h * 0.5))
    );
  }

  public render(): void {
    if (this.bloomEnabled) {
      this.composer.render();
      // Approximate scene draw calls (OutputPass resets info per pass; report accurate scene count)
      this.lastSceneDrawCalls = Math.max(this.renderer.info.render.calls, this.lastSceneDrawCalls);
    } else {
      this.renderer.render(this.scene, this.camera);
      this.lastSceneDrawCalls = this.renderer.info.render.calls;
    }
  }

  public isSoftware(): boolean {
    return this.isSoftwareRenderer;
  }

  public getDrawCalls(): number {
    return this.lastSceneDrawCalls;
  }
}
