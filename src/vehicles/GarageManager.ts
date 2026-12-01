import * as THREE from 'three';
import type { PaintFinish } from '../core/EventBus';
import type { CarSpec } from './CarCatalog';
import { ProceduralCarBuilder, type CarVisualRig } from './ProceduralCarBuilder';

export class GarageManager {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  private readonly turntable = new THREE.Group();
  private currentRig: CarVisualRig | null = null;

  private orbitYaw = 2.52;
  private orbitPitch = 0.18;
  private autoSpin = true;
  private pointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private active = false;
  private emergencyClock = 0;

  constructor(
    canvas: HTMLCanvasElement,
    renderer: THREE.WebGLRenderer
  ) {
    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 120);
    this.scene.background = new THREE.Color('#090d14');
    this.scene.fog = new THREE.FogExp2('#090d14', 0.032);

    this.setupStudioEnvironment(renderer);
    this.setupShowroomStage();
    this.scene.add(this.turntable);

    // Smooth touch-drag & mouse orbit on showroom canvas
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.pointerId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.autoSpin = false;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.active || e.pointerId !== this.pointerId) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.orbitYaw -= dx * 0.008;
      this.orbitPitch = Math.max(0.08, Math.min(0.65, this.orbitPitch + dy * 0.005));
    });

    window.addEventListener('pointerup', (e) => {
      if (e.pointerId === this.pointerId) {
        this.pointerId = null;
      }
    });
  }

  private setupStudioEnvironment(renderer: THREE.WebGLRenderer): void {
    // High-contrast studio lightboxes PMREM for showroom clearcoat car reflections
    const w = 512;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#182233');
    grad.addColorStop(0.48, '#0b1019');
    grad.addColorStop(1, '#05070c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Overhead crisp softbox strips
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(w * 0.12, h * 0.08, w * 0.76, h * 0.09);
    ctx.fillStyle = '#8fd8ff';
    ctx.fillRect(w * 0.06, h * 0.28, w * 0.24, h * 0.06);
    ctx.fillStyle = '#ffd59c';
    ctx.fillRect(w * 0.7, h * 0.26, w * 0.24, h * 0.06);

    const eq = new THREE.CanvasTexture(canvas);
    eq.mapping = THREE.EquirectangularReflectionMapping;
    eq.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromEquirectangular(eq).texture;
    eq.dispose();
    pmrem.dispose();
  }

  private setupShowroomStage(): void {
    // Dark reflective showroom floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(28, 48),
      new THREE.MeshStandardMaterial({
        color: 0x0e131c,
        metalness: 0.65,
        roughness: 0.22,
        envMapIntensity: 1.2
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Elevated rotating turntable disc
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 4.7, 0.16, 48),
      new THREE.MeshStandardMaterial({
        color: 0x161d29,
        metalness: 0.72,
        roughness: 0.18
      })
    );
    disc.position.y = 0.08;
    disc.receiveShadow = true;
    this.turntable.add(disc);

    // Glowing showroom perimeter LED ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(4.52, 0.035, 10, 64),
      new THREE.MeshBasicMaterial({ color: 0x26d8ff })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.165;
    this.turntable.add(ring);

    // Overhead illuminated architectural ceiling light rings
    const ceilingRing = new THREE.Mesh(
      new THREE.TorusGeometry(5.2, 0.05, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xdff4ff })
    );
    ceilingRing.rotation.x = Math.PI / 2;
    ceilingRing.position.y = 5.4;
    this.scene.add(ceilingRing);

    // Studio Spotlights (Front-Right Key, Rear-Left Cool Rim, Warm Accent)
    const keySpot = new THREE.SpotLight(0xfff7ec, 88, 32, Math.PI * 0.36, 0.5, 1.2);
    keySpot.position.set(5.2, 6.8, -6.5);
    keySpot.castShadow = true;
    keySpot.shadow.mapSize.set(1024, 1024);
    keySpot.shadow.bias = -0.0005;
    this.scene.add(keySpot);

    const rimSpot = new THREE.SpotLight(0x66c8ff, 54, 28, Math.PI * 0.42, 0.6, 1.3);
    rimSpot.position.set(-6.0, 4.8, 5.8);
    this.scene.add(rimSpot);

    const sideFill = new THREE.PointLight(0xffcb88, 22, 22, 1.3);
    sideFill.position.set(-4.8, 2.2, -4.8);
    this.scene.add(sideFill);

    const hemi = new THREE.HemisphereLight(0x88b4e6, 0x0f1520, 0.95);
    this.scene.add(hemi);
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (active) {
      this.autoSpin = true;
    }
  }

  public displayCar(spec: CarSpec, paintHex: string, finish: PaintFinish, rimHex: string): void {
    if (this.currentRig) {
      this.turntable.remove(this.currentRig.root);
    }
    this.currentRig = ProceduralCarBuilder.build(spec, paintHex, finish, rimHex, false);
    this.currentRig.root.position.set(0, 0.16, 0);
    // Illuminate signature DRLs & taillights in showroom
    this.currentRig.headlightMaterial.emissiveIntensity = 2.0;
    this.currentRig.brakeLightMaterial.emissiveIntensity = 1.6;
    this.turntable.add(this.currentRig.root);
  }

  public updatePaint(paintHex: string, finish: PaintFinish): void {
    if (!this.currentRig) return;
    ProceduralCarBuilder.applyPaintFinish(this.currentRig.paintMaterial, paintHex, finish);
  }

  public updateRims(rimHex: string): void {
    if (!this.currentRig) return;
    this.currentRig.rimMaterial.color.set(rimHex);
  }

  public update(dt: number): void {
    if (!this.active) return;

    if (this.autoSpin) {
      this.turntable.rotation.y += dt * 0.28;
    }

    if (this.currentRig?.emergencyLights) {
      this.emergencyClock += dt * 8;
      const flash = Math.sin(this.emergencyClock) > 0;
      this.currentRig.emergencyLights.red.emissiveIntensity = flash ? 3.2 : 0.2;
      this.currentRig.emergencyLights.blue.emissiveIntensity = flash ? 0.2 : 3.2;
    }

    const len = this.currentRig?.spec.dimensions.length ?? 4.8;
    const radius = Math.max(6.4, len * 1.45);
    const camX = Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * radius;
    const camY = Math.sin(this.orbitPitch) * radius + 1.05;
    const camZ = Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * radius;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, 0.85, 0);
  }
}
