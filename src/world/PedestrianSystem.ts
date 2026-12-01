import * as THREE from 'three';
import { ROAD_COORDS } from './CityLayout';

interface PedestrianNPC {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  yaw: number;
  baseSpeed: number;
  phase: number;
  swing: number;
  state: 'walk' | 'idle' | 'run';
  stateTimer: number;
  homeBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

const SHIRT_COLORS = [0x2a69c4, 0xd4423a, 0xe8e2d8, 0x2b8a57, 0xd98c2b, 0x454f63, 0xc7427e];
const SKIN_COLORS = [0xf2c9a0, 0xd9a173, 0xa86f46, 0x6e472d];

/**
 * Mobile-optimized Animated Pedestrian System:
 * Renders all 34 articulated walking/dodging NPCs in just 4 InstancedMesh draw calls!
 */
export class PedestrianSystem {
  private readonly npcs: PedestrianNPC[] = [];
  private readonly headInst: THREE.InstancedMesh;
  private readonly torsoInst: THREE.InstancedMesh;
  private readonly legInst: THREE.InstancedMesh;
  private readonly armInst: THREE.InstancedMesh;

  private readonly dummy = new THREE.Object3D();
  private readonly localVec = new THREE.Vector3();
  private readonly yawQuat = new THREE.Quaternion();
  private readonly swingQuat = new THREE.Quaternion();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly xAxis = new THREE.Vector3(1, 0, 0);

  constructor(scene: THREE.Scene, count = 34) {
    const headGeo = new THREE.SphereGeometry(0.16, 7, 7);
    const torsoGeo = new THREE.BoxGeometry(0.38, 0.56, 0.22);
    const limbGeo = new THREE.BoxGeometry(0.12, 0.56, 0.12);

    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x232936, roughness: 0.85 });

    this.headInst = new THREE.InstancedMesh(headGeo, skinMat, count);
    this.torsoInst = new THREE.InstancedMesh(torsoGeo, shirtMat, count);
    this.legInst = new THREE.InstancedMesh(limbGeo, pantsMat, count * 2);
    this.armInst = new THREE.InstancedMesh(limbGeo, shirtMat, count * 2);

    this.headInst.frustumCulled = false;
    this.torsoInst.frustumCulled = false;
    this.legInst.frustumCulled = false;
    this.armInst.frustumCulled = false;

    const col = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const roadIdx = i % ROAD_COORDS.length;
      const roadVal = i < 8 ? 0 : ROAD_COORDS[roadIdx];
      const side = i % 2 === 0 ? 10.6 : -10.6;
      const along = i < 8 ? -20 + i * 11 : -130 + ((i * 23) % 260);
      const onNS = i % 3 !== 2;

      const pos = onNS
        ? new THREE.Vector3(roadVal + side, 0.18, along)
        : new THREE.Vector3(along, 0.18, roadVal + side);

      const dir = onNS
        ? new THREE.Vector3(0, 0, i % 2 === 0 ? 1 : -1)
        : new THREE.Vector3(i % 2 === 0 ? 1 : -1, 0, 0);

      const npc: PedestrianNPC = {
        pos,
        dir,
        yaw: Math.atan2(dir.x, dir.z),
        baseSpeed: 1.45 + (i % 4) * 0.22,
        phase: i * 0.9,
        swing: 0,
        state: 'walk',
        stateTimer: 4 + (i % 6),
        homeBounds: {
          minX: pos.x - 24,
          maxX: pos.x + 24,
          minZ: pos.z - 24,
          maxZ: pos.z + 24
        }
      };

      this.npcs.push(npc);

      col.setHex(SKIN_COLORS[i % SKIN_COLORS.length]);
      this.headInst.setColorAt(i, col);

      col.setHex(SHIRT_COLORS[i % SHIRT_COLORS.length]);
      this.torsoInst.setColorAt(i, col);
      this.armInst.setColorAt(i * 2, col);
      this.armInst.setColorAt(i * 2 + 1, col);

      this.writeNpcTransforms(npc, i);
    }

    if (this.headInst.instanceColor) this.headInst.instanceColor.needsUpdate = true;
    if (this.torsoInst.instanceColor) this.torsoInst.instanceColor.needsUpdate = true;
    if (this.armInst.instanceColor) this.armInst.instanceColor.needsUpdate = true;
    this.flushInstances();

    scene.add(this.headInst, this.torsoInst, this.legInst, this.armInst);
  }

  private writeNpcTransforms(npc: PedestrianNPC, idx: number): void {
    this.yawQuat.setFromAxisAngle(this.upAxis, npc.yaw);
    this.dummy.scale.set(1, 1, 1);

    // Head
    this.dummy.position.set(npc.pos.x, npc.pos.y + 1.56, npc.pos.z);
    this.dummy.quaternion.copy(this.yawQuat);
    this.dummy.updateMatrix();
    this.headInst.setMatrixAt(idx, this.dummy.matrix);

    // Torso
    this.dummy.position.set(npc.pos.x, npc.pos.y + 1.12, npc.pos.z);
    this.dummy.updateMatrix();
    this.torsoInst.setMatrixAt(idx, this.dummy.matrix);

    // Animated Legs
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? -0.1 : 0.1;
      const angle = side === 0 ? npc.swing : -npc.swing;
      this.localVec.set(sx, 0.56, 0).applyQuaternion(this.yawQuat);
      this.dummy.position.copy(npc.pos).add(this.localVec);
      this.swingQuat.setFromAxisAngle(this.xAxis, angle);
      this.dummy.quaternion.copy(this.yawQuat).multiply(this.swingQuat);
      this.dummy.updateMatrix();
      this.legInst.setMatrixAt(idx * 2 + side, this.dummy.matrix);

      const ax = side === 0 ? -0.26 : 0.26;
      const armAngle = side === 0 ? -npc.swing * 0.85 : npc.swing * 0.85;
      this.localVec.set(ax, 1.1, 0).applyQuaternion(this.yawQuat);
      this.dummy.position.copy(npc.pos).add(this.localVec);
      this.swingQuat.setFromAxisAngle(this.xAxis, armAngle);
      this.dummy.quaternion.copy(this.yawQuat).multiply(this.swingQuat);
      this.dummy.updateMatrix();
      this.armInst.setMatrixAt(idx * 2 + side, this.dummy.matrix);
    }
  }

  private flushInstances(): void {
    this.headInst.instanceMatrix.needsUpdate = true;
    this.torsoInst.instanceMatrix.needsUpdate = true;
    this.legInst.instanceMatrix.needsUpdate = true;
    this.armInst.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number, playerPos: THREE.Vector3, playerSpeedKmh: number): void {
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const dx = npc.pos.x - playerPos.x;
      const dz = npc.pos.z - playerPos.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 14 && (playerSpeedKmh > 6 || dist < 6.5)) {
        npc.state = 'run';
        const inv = 1 / Math.max(0.1, dist);
        npc.dir.set(dx * inv, 0, dz * inv);
        npc.stateTimer = 1.6;
      } else {
        npc.stateTimer -= dt;
        if (npc.stateTimer <= 0) {
          if (npc.state === 'run') {
            npc.state = 'walk';
            npc.stateTimer = 5.0;
          } else if (npc.state === 'walk') {
            npc.state = 'idle';
            npc.stateTimer = 1.5 + Math.random() * 2.0;
          } else {
            npc.state = 'walk';
            npc.dir.negate();
            npc.stateTimer = 5.0 + Math.random() * 4.0;
          }
        }
      }

      const speed = npc.state === 'run' ? 5.2 : npc.state === 'walk' ? npc.baseSpeed : 0;
      if (speed > 0.05) {
        npc.pos.x += npc.dir.x * speed * dt;
        npc.pos.z += npc.dir.z * speed * dt;

        if (npc.state !== 'run') {
          if (npc.pos.x < npc.homeBounds.minX || npc.pos.x > npc.homeBounds.maxX) {
            npc.dir.x *= -1;
          }
          if (npc.pos.z < npc.homeBounds.minZ || npc.pos.z > npc.homeBounds.maxZ) {
            npc.dir.z *= -1;
          }
        }

        npc.yaw = Math.atan2(npc.dir.x, npc.dir.z);
        const swingRate = npc.state === 'run' ? 14 : 7.5;
        const swingAmp = npc.state === 'run' ? 0.72 : 0.42;
        npc.phase += dt * swingRate;
        npc.swing = Math.sin(npc.phase) * swingAmp;
      } else {
        npc.swing *= 0.85;
      }

      this.writeNpcTransforms(npc, i);
    }
    this.flushInstances();
  }
}
