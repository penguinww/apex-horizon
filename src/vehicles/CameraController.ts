import * as THREE from 'three';
import type { CameraMode } from '../core/EventBus';
import type { VehiclePhysics } from '../physics/VehiclePhysics';

export class CameraController {
  public mode: CameraMode = 'chase';
  private readonly currentPos = new THREE.Vector3(0, 4, 42);
  private readonly currentLook = new THREE.Vector3(0, 1.2, 32);
  private readonly targetPos = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  private readonly tmpOffset = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();

  private orbitYaw = 0.65;
  private orbitPitch = 0.26;
  private orbitPointerId: number | null = null;
  private lastOrbitX = 0;
  private lastOrbitY = 0;

  constructor(
    public readonly camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement
  ) {
    canvas.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'orbit') return;
      this.orbitPointerId = e.pointerId;
      this.lastOrbitX = e.clientX;
      this.lastOrbitY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (this.mode !== 'orbit' || e.pointerId !== this.orbitPointerId) return;
      const dx = e.clientX - this.lastOrbitX;
      const dy = e.clientY - this.lastOrbitY;
      this.lastOrbitX = e.clientX;
      this.lastOrbitY = e.clientY;
      this.orbitYaw -= dx * 0.007;
      this.orbitPitch = Math.max(0.08, Math.min(0.95, this.orbitPitch + dy * 0.005));
    });

    window.addEventListener('pointerup', (e) => {
      if (e.pointerId === this.orbitPointerId) this.orbitPointerId = null;
    });
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  public snapToVehicle(vehicle: VehiclePhysics): void {
    const L = vehicle.spec.dimensions.length;
    const H = vehicle.spec.dimensions.height;
    this.tmpOffset.set(0, Math.max(2.75, H * 2.2), Math.max(6.8, L * 1.48)).applyQuaternion(vehicle.quaternion);
    this.currentPos.copy(vehicle.position).add(this.tmpOffset);
    this.currentLook.copy(vehicle.position).add(new THREE.Vector3(0, H * 0.48, -3.5));
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public update(dt: number, vehicle: VehiclePhysics): void {
    const { length: L, height: H, width: W } = vehicle.spec.dimensions;
    const speedKmh = vehicle.telemetry.speedKmh;
    const nitro = vehicle.telemetry.nitroActive;

    // Dynamic FOV stretch with speed + Nitro Boost
    const baseFov = this.mode === 'cockpit' ? 68 : this.mode === 'hood' ? 66 : 58;
    const speedFov = Math.min(10, (speedKmh / 320) * 10);
    const targetFov = baseFov + speedFov + (nitro ? 11 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    if (this.mode === 'chase') {
      const dist = Math.max(6.8, L * 1.48) + (nitro ? 0.65 : 0);
      const height = Math.max(2.75, H * 2.2);
      // Use heading yaw so chase camera stays level and cinematic even over suspension bumps
      const yawQ = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        vehicle.telemetry.headingYaw
      );
      this.tmpOffset.set(0, height, dist).applyQuaternion(yawQ);
      this.targetPos.copy(vehicle.position).add(this.tmpOffset);
      this.targetPos.y = Math.max(this.targetPos.y, vehicle.position.y + 1.8);

      this.tmpForward.set(0, 0, -1).applyQuaternion(yawQ);
      this.targetLook
        .copy(vehicle.position)
        .addScaledVector(this.tmpForward, 5.2)
        .add(new THREE.Vector3(0, H * 0.42, 0));

      const posLerp = 1 - Math.exp(-dt * 8.5);
      const lookLerp = 1 - Math.exp(-dt * 12.0);
      this.currentPos.lerp(this.targetPos, posLerp);
      this.currentLook.lerp(this.targetLook, lookLerp);

      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
    } else if (this.mode === 'hood') {
      this.tmpOffset.set(0, H * 0.84, -L * 0.14).applyQuaternion(vehicle.quaternion);
      this.targetPos.copy(vehicle.position).add(this.tmpOffset);
      this.tmpForward.set(0, 0, -1).applyQuaternion(vehicle.quaternion);
      this.targetLook.copy(this.targetPos).addScaledVector(this.tmpForward, 24);
      this.camera.position.copy(this.targetPos);
      this.camera.lookAt(this.targetLook);
    } else if (this.mode === 'cockpit') {
      this.tmpOffset
        .set(-W * 0.18, H * 0.77, L * 0.02)
        .applyQuaternion(vehicle.quaternion);
      this.targetPos.copy(vehicle.position).add(this.tmpOffset);
      this.tmpForward.set(0, -0.05, -1).applyQuaternion(vehicle.quaternion);
      this.targetLook.copy(this.targetPos).addScaledVector(this.tmpForward, 18);
      this.camera.position.copy(this.targetPos);
      this.camera.lookAt(this.targetLook);
    } else {
      // 360° Cinematic Orbit
      if (this.orbitPointerId === null) {
        this.orbitYaw += dt * 0.42;
      }
      const radius = Math.max(6.8, L * 1.55);
      const ox = Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * radius;
      const oy = Math.sin(this.orbitPitch) * radius + 1.1;
      const oz = Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * radius;
      this.targetPos.set(vehicle.position.x + ox, vehicle.position.y + oy, vehicle.position.z + oz);
      this.targetLook.set(vehicle.position.x, vehicle.position.y + H * 0.55, vehicle.position.z);
      this.currentPos.lerp(this.targetPos, 1 - Math.exp(-dt * 9));
      this.currentLook.lerp(this.targetLook, 1 - Math.exp(-dt * 12));
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
    }
  }
}
