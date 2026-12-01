import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from './PhysicsWorld';
import type { CarSpec } from '../vehicles/CarCatalog';
import type { VehicleInputState } from '../core/InputManager';
import type { EventBus } from '../core/EventBus';

export interface VehicleTelemetry {
  speedKmh: number;
  forwardSpeedMs: number;
  rpmNorm: number; // 0..1
  gearLabel: string; // 'R', 'N', '1'..'7', or 'D'
  nitroCharge: number; // 0..1
  nitroActive: boolean;
  driftIntensity: number; // 0..1
  steerAngle: number; // radians
  wheelSpinAngle: number;
  wheelCompressions: [number, number, number, number];
  rearWheelWorldPositions: [THREE.Vector3, THREE.Vector3];
  isBraking: boolean;
  isReversing: boolean;
  headingYaw: number;
  groundedWheels: number;
}

export class VehiclePhysics {
  public body!: RAPIER.RigidBody;
  public collider!: RAPIER.Collider;
  public spec: CarSpec;
  public tcsEnabled = true;

  public readonly position = new THREE.Vector3(4, 0.08, 42);
  public readonly quaternion = new THREE.Quaternion();
  public readonly linearVelocity = new THREE.Vector3();
  public readonly telemetry: VehicleTelemetry;

  private wheelLocalMounts: THREE.Vector3[] = [];
  private prevCompressions = [0.25, 0.25, 0.25, 0.25];
  private currentGear = 1;
  private nitroCharge = 1.0;
  private wheelSpin = 0;
  private lastSpeedMs = 0;
  private spawnPos = new THREE.Vector3(4, 0.08, 42);
  private spawnYaw = 0;

  // Scratch vectors (zero GC per frame)
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpMountWorld = new THREE.Vector3();
  private readonly tmpRayDir = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly bus: EventBus,
    spec: CarSpec
  ) {
    this.spec = spec;
    this.telemetry = {
      speedKmh: 0,
      forwardSpeedMs: 0,
      rpmNorm: 0.12,
      gearLabel: spec.powertrain === 'EV' ? 'D' : 'N',
      nitroCharge: 1,
      nitroActive: false,
      driftIntensity: 0,
      steerAngle: 0,
      wheelSpinAngle: 0,
      wheelCompressions: [0.25, 0.25, 0.25, 0.25],
      rearWheelWorldPositions: [new THREE.Vector3(), new THREE.Vector3()],
      isBraking: false,
      isReversing: false,
      headingYaw: 0,
      groundedWheels: 4
    };
    this.createBody(spec, this.spawnPos, this.spawnYaw);
  }

  public setCarSpec(spec: CarSpec, keepTransform = true): void {
    const pos = keepTransform ? this.position.clone() : this.spawnPos.clone();
    pos.y = Math.max(pos.y, 0.1);
    const yaw = keepTransform ? this.telemetry.headingYaw : this.spawnYaw;

    if (this.body) {
      this.physics.world.removeRigidBody(this.body);
    }
    this.spec = spec;
    this.currentGear = 1;
    this.createBody(spec, pos, yaw);
  }

  public resetToRoad(pos?: THREE.Vector3, yaw?: number): void {
    const targetPos = pos ?? new THREE.Vector3(this.position.x, Math.max(0.12, this.position.y + 0.35), this.position.z);
    const targetYaw = yaw ?? this.telemetry.headingYaw;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), targetYaw);

    this.body.setTranslation({ x: targetPos.x, y: targetPos.y, z: targetPos.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.position.copy(targetPos);
    this.quaternion.copy(q);
  }

  private createBody(spec: CarSpec, pos: THREE.Vector3, yaw: number): void {
    const R = this.physics.getRapier();
    const { width: W, height: H, length: L, wheelRadius } = spec.dimensions;

    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const bodyDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(0.06)
      .setAngularDamping(2.2)
      .setCanSleep(false);

    this.body = this.physics.world.createRigidBody(bodyDesc);

    // Keep chassis collider elevated cleanly above road so 4-wheel raycast suspension carries the vehicle
    const colliderDesc = R.ColliderDesc.cuboid(W * 0.45, H * 0.28, L * 0.46)
      .setTranslation(0, wheelRadius + H * 0.38, 0)
      .setMass(spec.massKg)
      .setFriction(0.05)
      .setRestitution(0.1);

    this.collider = this.physics.world.createCollider(colliderDesc, this.body);

    const trackX = W * 0.47;
    const frontZ = -L * 0.31;
    const rearZ = L * 0.31;
    const mountY = wheelRadius + 0.4;

    this.wheelLocalMounts = [
      new THREE.Vector3(-trackX, mountY, frontZ), // FL
      new THREE.Vector3(trackX, mountY, frontZ), // FR
      new THREE.Vector3(-trackX, mountY, rearZ), // RL
      new THREE.Vector3(trackX, mountY, rearZ) // RR
    ];
    this.prevCompressions = [0.25, 0.25, 0.25, 0.25];
  }

  public fixedUpdate(dt: number, input: VehicleInputState): void {
    const R = this.physics.getRapier();
    const body = this.body;
    body.resetForces(true);
    body.resetTorques(true);

    const t = body.translation();
    const r = body.rotation();
    const lv = body.linvel();
    const av = body.angvel();

    this.position.set(t.x, t.y, t.z);
    this.quaternion.set(r.x, r.y, r.z, r.w);
    this.linearVelocity.set(lv.x, lv.y, lv.z);

    // Local basis vectors (car forward = -Z, right = +X, up = +Y)
    this.tmpForward.set(0, 0, -1).applyQuaternion(this.quaternion).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(this.quaternion).normalize();
    this.tmpUp.set(0, 1, 0).applyQuaternion(this.quaternion).normalize();

    const forwardSpeed = this.linearVelocity.dot(this.tmpForward);
    const lateralSpeed = this.linearVelocity.dot(this.tmpRight);
    const speedMs = Math.hypot(lv.x, lv.z);
    const speedKmh = speedMs * 3.6;

    // Detect sudden collision impact for procedural audio thud
    const deltaSpeed = Math.abs(speedMs - this.lastSpeedMs);
    if (deltaSpeed > 5.5) {
      this.bus.emit('vehicle:collision', { intensity: Math.min(1, (deltaSpeed - 5.5) / 14) });
    }
    this.lastSpeedMs = speedMs;

    // 4-Wheel Raycast Suspension (equilibrium at pos.y ~ 0.05)
    const wheelR = this.spec.dimensions.wheelRadius;
    const restLength = 0.6;
    const maxRayDist = restLength + wheelR + 0.22;
    const mass = body.mass();
    const springStiffness = mass * 11.2;
    const springDamping = mass * 2.1;

    let groundedWheels = 0;
    this.tmpRayDir.copy(this.tmpUp).negate();

    for (let i = 0; i < 4; i++) {
      this.tmpMountWorld
        .copy(this.wheelLocalMounts[i])
        .applyQuaternion(this.quaternion)
        .add(this.position);

      const ray = new R.Ray(
        { x: this.tmpMountWorld.x, y: this.tmpMountWorld.y, z: this.tmpMountWorld.z },
        { x: this.tmpRayDir.x, y: this.tmpRayDir.y, z: this.tmpRayDir.z }
      );
      const hit = this.physics.world.castRay(
        ray,
        maxRayDist,
        true,
        undefined,
        undefined,
        this.collider
      );

      if (hit) {
        groundedWheels++;
        const hitDist = hit.timeOfImpact;
        const currentLen = Math.max(0.06, hitDist - wheelR);
        const compression = Math.max(0, Math.min(1, (restLength - currentLen) / restLength));
        const compVel = (compression - this.prevCompressions[i]) / dt;
        this.prevCompressions[i] = compression;
        this.telemetry.wheelCompressions[i] = compression;

        const suspForce = Math.max(0, compression * springStiffness + compVel * springDamping);

        body.addForceAtPoint(
          {
            x: this.tmpUp.x * suspForce,
            y: this.tmpUp.y * suspForce,
            z: this.tmpUp.z * suspForce
          },
          {
            x: this.tmpMountWorld.x,
            y: this.tmpMountWorld.y - 0.15,
            z: this.tmpMountWorld.z
          },
          true
        );

        if (i === 2 || i === 3) {
          this.telemetry.rearWheelWorldPositions[i - 2].set(
            this.tmpMountWorld.x + this.tmpRayDir.x * hitDist,
            this.tmpMountWorld.y + this.tmpRayDir.y * hitDist,
            this.tmpMountWorld.z + this.tmpRayDir.z * hitDist
          );
        }
      } else {
        this.prevCompressions[i] = 0;
        this.telemetry.wheelCompressions[i] = 0;
      }
    }

    // Nitro charge & boost
    const nitroActive = input.nitro && this.nitroCharge > 0.04 && input.throttle > 0.1;
    if (nitroActive) {
      this.nitroCharge = Math.max(0, this.nitroCharge - dt * 0.26);
    } else {
      this.nitroCharge = Math.min(1, this.nitroCharge + dt * 0.12);
    }

    // Speed-sensitive steering curve
    const speedFactor = Math.min(1, speedKmh / 250);
    const maxSteerRad = 0.56 - speedFactor * 0.32;
    const steerAngle = input.steer * maxSteerRad;
    this.telemetry.steerAngle = steerAngle;

    let isBraking = false;
    let isReversing = false;
    let driftIntensity = 0;

    if (groundedWheels > 0) {
      const groundScale = groundedWheels / 4;
      const maxSpeedMs = (this.spec.topSpeedKmh / 3.6) * (nitroActive ? 1.2 : 1.0);

      // Longitudinal Drive / Brake / Reverse Forces
      let longForce = 0;
      if (input.throttle > 0.02) {
        if (forwardSpeed < -1.5) {
          longForce = mass * 20 * input.throttle;
          isBraking = true;
        } else if (forwardSpeed < maxSpeedMs) {
          const torqueMult =
            this.spec.powertrain === 'EV'
              ? 1.45 - Math.min(0.45, (forwardSpeed / maxSpeedMs) * 0.45)
              : 1.28 - Math.min(0.4, (forwardSpeed / maxSpeedMs) * 0.4);
          longForce = this.spec.engineForce * input.throttle * torqueMult;
        }
      }

      if (input.brake > 0.02) {
        if (forwardSpeed > 1.2) {
          const absFactor = this.tcsEnabled ? 1.0 : 0.88;
          longForce -= mass * (18 + this.spec.brakingScore * 0.09) * input.brake * absFactor;
          isBraking = true;
        } else if (forwardSpeed > -24) {
          longForce -= this.spec.engineForce * 0.62 * input.brake;
          isReversing = true;
        }
      }

      if (input.handbrake) {
        isBraking = true;
        longForce -= Math.sign(forwardSpeed) * mass * 9.0 * Math.min(1, Math.abs(forwardSpeed) / 4);
      }

      if (nitroActive) {
        longForce += this.spec.engineForce * 0.85;
      }

      // Aerodynamic drag + rolling resistance
      const drag = forwardSpeed * Math.abs(forwardSpeed) * (mass * 0.00048);
      const rolling = forwardSpeed * mass * 0.07;
      longForce -= drag + rolling;

      // Apply longitudinal & lateral forces directly on rigid body for crisp, zero-stall physics
      const baseGrip = this.spec.grip * (this.tcsEnabled ? 1.1 : 0.9);
      const driftGrip = input.handbrake ? baseGrip * 0.28 : baseGrip;
      const lateralForce = Math.max(
        -mass * 26,
        Math.min(mass * 26, -lateralSpeed * mass * 6.4 * driftGrip * groundScale)
      );

      body.addForce(
        {
          x: (this.tmpForward.x * longForce + this.tmpRight.x * lateralForce) * groundScale,
          y: 0,
          z: (this.tmpForward.z * longForce + this.tmpRight.z * lateralForce) * groundScale
        },
        true
      );

      // Steering Yaw Torque + realistic suspension Pitch (squat/dive) & Roll (corner lean)
      const dirSign = forwardSpeed >= -0.4 ? 1 : -1;
      const speedSteerCurve = Math.min(1, Math.abs(forwardSpeed) / 3.0);
      const driftTurnBoost = input.handbrake ? 1.48 : 1.0;
      const targetYawRate = steerAngle * 3.15 * speedSteerCurve * driftTurnBoost * dirSign;
      const yawTorque = (targetYawRate - av.y) * mass * 5.2 * groundScale;

      // Pitch under accel/braking & roll under cornering
      const pitchG = Math.max(-1, Math.min(1, longForce / (mass * 18)));
      const rollG = Math.max(-1, Math.min(1, (lateralForce / (mass * 18))));
      const pitchTorque = pitchG * mass * 1.15;
      const rollTorque = rollG * mass * 1.05;

      body.addTorque(
        {
          x: this.tmpRight.x * pitchTorque + this.tmpForward.x * rollTorque,
          y: yawTorque,
          z: this.tmpRight.z * pitchTorque + this.tmpForward.z * rollTorque
        },
        true
      );

      // Drift intensity calculation
      const slipRatio = Math.abs(lateralSpeed) / Math.max(4.0, speedMs);
      driftIntensity = Math.max(
        0,
        Math.min(1, (slipRatio - 0.14) * 2.4 + (input.handbrake && speedMs > 6 ? 0.55 : 0))
      );
    }

    // Soft upright recovery if vehicle flips
    if (this.tmpUp.y < 0.25 && speedMs < 3.0) {
      this.resetToRoad();
    }

    // Keep within outer coastal perimeter smoothly
    if (Math.abs(this.position.x) > 365 || Math.abs(this.position.z) > 365) {
      const pullX = Math.abs(this.position.x) > 365 ? -Math.sign(this.position.x) * mass * 28 : 0;
      const pullZ = Math.abs(this.position.z) > 365 ? -Math.sign(this.position.z) * mass * 28 : 0;
      body.addForce({ x: pullX, y: 0, z: pullZ }, true);
    }

    // Update wheel spin & transmission telemetry
    this.wheelSpin -= (forwardSpeed / wheelR) * dt;
    this.tmpEuler.setFromQuaternion(this.quaternion, 'YXZ');

    let rpmNorm = 0.14;
    let gearLabel = 'N';
    if (this.spec.powertrain === 'EV') {
      gearLabel = isReversing ? 'R' : speedKmh > 1.5 || input.throttle > 0.05 ? 'D' : 'P';
      rpmNorm = Math.min(1, 0.08 + (speedKmh / this.spec.topSpeedKmh) * 0.92);
    } else if (isReversing) {
      gearLabel = 'R';
      rpmNorm = Math.min(0.85, 0.2 + (speedKmh / 65) * 0.65);
    } else if (speedKmh < 1.0 && input.throttle < 0.05) {
      gearLabel = 'N';
      rpmNorm = 0.12 + input.throttle * 0.3;
    } else {
      const top = this.spec.topSpeedKmh;
      const gearThresholds = [0, 0.16, 0.3, 0.45, 0.6, 0.75, 0.89, 1.18];
      const normSpeed = speedKmh / top;
      let targetGear = 1;
      for (let g = 1; g <= 7; g++) {
        if (normSpeed >= gearThresholds[g - 1]) targetGear = g;
      }
      if (targetGear > this.currentGear && speedKmh > 18) {
        this.bus.emit('vehicle:gearshift', { gear: targetGear });
      }
      this.currentGear = targetGear;
      gearLabel = String(targetGear);
      const low = gearThresholds[targetGear - 1];
      const high = gearThresholds[targetGear];
      const gearProg = Math.max(0, Math.min(1, (normSpeed - low) / Math.max(0.08, high - low)));
      rpmNorm = Math.min(1, 0.24 + gearProg * 0.72 + (nitroActive ? 0.08 : 0));
    }

    this.telemetry.speedKmh = speedKmh;
    this.telemetry.forwardSpeedMs = forwardSpeed;
    this.telemetry.rpmNorm = rpmNorm;
    this.telemetry.gearLabel = gearLabel;
    this.telemetry.nitroCharge = this.nitroCharge;
    this.telemetry.nitroActive = nitroActive;
    this.telemetry.driftIntensity = driftIntensity;
    this.telemetry.wheelSpinAngle = this.wheelSpin;
    this.telemetry.isBraking = isBraking;
    this.telemetry.isReversing = isReversing;
    this.telemetry.headingYaw = this.tmpEuler.y;
    this.telemetry.groundedWheels = groundedWheels;
  }
}
