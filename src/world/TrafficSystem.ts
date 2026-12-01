import * as THREE from 'three';
import { LANE_OFFSET, ROAD_COORDS, type TrafficLightController } from './CityLayout';

interface TrafficAgent {
  width: number;
  height: number;
  length: number;
  isBus: boolean;
  color: number;
  axis: 'ns' | 'ew';
  dir: 1 | -1;
  roadCoord: number;
  posAlong: number;
  speed: number;
  maxSpeed: number;
  targetYaw: number;
  currentYaw: number;
  position: THREE.Vector3;
  turnCooldown: number;
  braking: boolean;
}

const TRAFFIC_COLORS = [
  0xdbe2ec, 0x2a3342, 0xb8242e, 0x1d5bbf, 0x3b6e52, 0xd4a428, 0x626b78, 0xe86c2c
];

/**
 * Mobile-optimized AI Traffic System:
 * Renders all 24 AI vehicles in just 5 InstancedMesh draw calls total!
 */
export class TrafficSystem {
  public readonly agents: TrafficAgent[] = [];
  private isNight = false;

  private readonly bodyInst: THREE.InstancedMesh;
  private readonly cabinInst: THREE.InstancedMesh;
  private readonly wheelInst: THREE.InstancedMesh;
  private readonly headInst: THREE.InstancedMesh;
  private readonly tailInst: THREE.InstancedMesh;

  private readonly headMat: THREE.MeshStandardMaterial;
  private readonly tailMat: THREE.MeshStandardMaterial;

  private readonly dummy = new THREE.Object3D();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly tmpMat = new THREE.Matrix4();
  private readonly localVec = new THREE.Vector3();
  private readonly tailColor = new THREE.Color();

  constructor(scene: THREE.Scene, count = 24) {
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.55,
      roughness: 0.24,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x111a26,
      roughness: 0.08,
      metalness: 0.25,
      clearcoat: 1.0
    });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.85 });

    this.headMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xfff4dd),
      emissiveIntensity: 0.6
    });
    this.tailMat = new THREE.MeshStandardMaterial({
      color: 0xff2233,
      emissive: new THREE.Color(0xff1428),
      emissiveIntensity: 0.9
    });

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10);
    wheelGeo.rotateZ(Math.PI / 2);

    this.bodyInst = new THREE.InstancedMesh(boxGeo, paintMat, count);
    this.bodyInst.castShadow = true;
    this.bodyInst.receiveShadow = true;
    this.bodyInst.frustumCulled = false;

    this.cabinInst = new THREE.InstancedMesh(boxGeo, glassMat, count);
    this.cabinInst.frustumCulled = false;

    this.wheelInst = new THREE.InstancedMesh(wheelGeo, wheelMat, count * 4);
    this.wheelInst.frustumCulled = false;

    this.headInst = new THREE.InstancedMesh(boxGeo, this.headMat, count);
    this.headInst.frustumCulled = false;

    this.tailInst = new THREE.InstancedMesh(boxGeo, this.tailMat, count);
    this.tailInst.frustumCulled = false;

    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const isBus = i % 9 === 0;
      const isSUV = !isBus && i % 3 === 0;
      const isTaxi = !isBus && !isSUV && i % 5 === 0;

      const width = isBus ? 2.3 : isSUV ? 1.95 : 1.82;
      const height = isBus ? 2.55 : isSUV ? 1.62 : 1.3;
      const length = isBus ? 7.6 : isSUV ? 4.65 : 4.35;
      const color = isTaxi
        ? 0xf0b818
        : isBus
        ? 0x1b62c4
        : TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];

      const axis: 'ns' | 'ew' = i % 2 === 0 ? 'ns' : 'ew';
      const dir: 1 | -1 = i % 4 < 2 ? 1 : -1;
      const roadCoord = ROAD_COORDS[i % ROAD_COORDS.length];
      let posAlong = -140 + ((i * 37) % 280);
      if (axis === 'ns' && roadCoord === 0 && Math.abs(posAlong - 36) < 28) {
        posAlong = -45;
      }

      const yaw = this.computeYaw(axis, dir);
      const agent: TrafficAgent = {
        width,
        height,
        length,
        isBus,
        color,
        axis,
        dir,
        roadCoord,
        posAlong,
        speed: 10 + (i % 5) * 2.2,
        maxSpeed: isBus ? 11 : 13 + (i % 5) * 2.4,
        targetYaw: yaw,
        currentYaw: yaw,
        position: new THREE.Vector3(),
        turnCooldown: 0,
        braking: false
      };

      this.agents.push(agent);
      col.setHex(color);
      this.bodyInst.setColorAt(i, col);
      this.syncAgentPosition(agent, i);
    }

    if (this.bodyInst.instanceColor) this.bodyInst.instanceColor.needsUpdate = true;
    this.flushInstances();
    scene.add(this.bodyInst, this.cabinInst, this.wheelInst, this.headInst, this.tailInst);
  }

  private computeYaw(axis: 'ns' | 'ew', dir: 1 | -1): number {
    if (axis === 'ns') {
      return dir === -1 ? 0 : Math.PI;
    }
    return dir === -1 ? Math.PI / 2 : -Math.PI / 2;
  }

  private syncAgentPosition(a: TrafficAgent, idx: number): void {
    if (a.axis === 'ns') {
      const laneX = a.roadCoord + (a.dir === -1 ? LANE_OFFSET : -LANE_OFFSET);
      a.position.set(laneX, 0.02, a.posAlong);
    } else {
      const laneZ = a.roadCoord + (a.dir === 1 ? LANE_OFFSET : -LANE_OFFSET);
      a.position.set(a.posAlong, 0.02, laneZ);
    }

    this.tmpQuat.setFromAxisAngle(this.upAxis, a.currentYaw);

    // Lower body
    this.tmpPos.set(a.position.x, 0.34 + a.height * 0.28, a.position.z);
    this.tmpScale.set(a.width, a.height * 0.56, a.length);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.bodyInst.setMatrixAt(idx, this.tmpMat);

    // Upper cabin
    this.localVec.set(0, 0.34 + a.height * 0.74, a.isBus ? 0 : 0.1).applyQuaternion(this.tmpQuat);
    this.tmpPos.copy(a.position).add(this.localVec);
    this.tmpScale.set(a.width * 0.86, a.height * 0.44, a.isBus ? a.length * 0.92 : a.length * 0.52);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.cabinInst.setMatrixAt(idx, this.tmpMat);

    // Headlight bar (-Z)
    this.localVec.set(0, 0.58, -a.length * 0.5 - 0.02).applyQuaternion(this.tmpQuat);
    this.tmpPos.copy(a.position).add(this.localVec);
    this.tmpScale.set(a.width * 0.78, 0.14, 0.08);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.headInst.setMatrixAt(idx, this.tmpMat);

    // Taillight bar (+Z)
    this.localVec.set(0, 0.62, a.length * 0.5 + 0.02).applyQuaternion(this.tmpQuat);
    this.tmpPos.copy(a.position).add(this.localVec);
    this.tmpScale.set(a.width * 0.78, 0.14, 0.08);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.tailInst.setMatrixAt(idx, this.tmpMat);
    this.tailColor.setHex(a.braking ? 0xff4455 : 0xaa1122);
    this.tailInst.setColorAt(idx, this.tailColor);

    // 4 wheels
    const wx = a.width * 0.48;
    const wz = a.length * 0.32;
    const wheelOffsets: Array<[number, number]> = [
      [-wx, -wz],
      [wx, -wz],
      [-wx, wz],
      [wx, wz]
    ];
    this.dummy.quaternion.copy(this.tmpQuat);
    this.dummy.scale.set(1, 1, 1);
    for (let w = 0; w < 4; w++) {
      this.localVec.set(wheelOffsets[w][0], 0.34, wheelOffsets[w][1]).applyQuaternion(this.tmpQuat);
      this.dummy.position.copy(a.position).add(this.localVec);
      this.dummy.updateMatrix();
      this.wheelInst.setMatrixAt(idx * 4 + w, this.dummy.matrix);
    }
  }

  private flushInstances(): void {
    this.bodyInst.instanceMatrix.needsUpdate = true;
    this.cabinInst.instanceMatrix.needsUpdate = true;
    this.wheelInst.instanceMatrix.needsUpdate = true;
    this.headInst.instanceMatrix.needsUpdate = true;
    this.tailInst.instanceMatrix.needsUpdate = true;
    if (this.tailInst.instanceColor) this.tailInst.instanceColor.needsUpdate = true;
  }

  public setNightMode(night: boolean): void {
    this.isNight = night;
    this.headMat.emissiveIntensity = night ? 3.2 : 0.45;
    this.tailMat.emissiveIntensity = night ? 2.6 : 0.75;
  }

  public update(dt: number, playerPos: THREE.Vector3, lights: TrafficLightController): void {
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      a.turnCooldown = Math.max(0, a.turnCooldown - dt);

      let targetSpeed = a.maxSpeed;

      // 1) Obey intersection traffic lights
      const lightState = a.axis === 'ns' ? lights.state.ns : lights.state.ew;
      for (const inter of ROAD_COORDS) {
        const distToInter = (inter - a.posAlong) * a.dir;
        if (distToInter > 9.5 && distToInter < 20) {
          if (lightState !== 'green') {
            targetSpeed = 0;
          }
        } else if (distToInter > -2.5 && distToInter < 2.5 && a.turnCooldown <= 0) {
          const shouldTurn = Math.abs(inter) >= 160 || Math.random() < 0.28;
          if (shouldTurn) {
            const newAxis: 'ns' | 'ew' = a.axis === 'ns' ? 'ew' : 'ns';
            let newDir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
            if (a.roadCoord >= 160) newDir = -1;
            if (a.roadCoord <= -160) newDir = 1;
            const prevRoad = a.roadCoord;
            a.axis = newAxis;
            a.dir = newDir;
            a.roadCoord = inter;
            a.posAlong = prevRoad;
            a.targetYaw = this.computeYaw(a.axis, a.dir);
            a.turnCooldown = 2.8;
          }
        }
      }

      if (Math.abs(a.posAlong) > 168 && Math.sign(a.posAlong) === a.dir) {
        a.dir = (a.dir * -1) as 1 | -1;
        a.targetYaw = this.computeYaw(a.axis, a.dir);
      }

      // 2) Brake smoothly for player car ahead
      const dxP = playerPos.x - a.position.x;
      const dzP = playerPos.z - a.position.z;
      const distP = Math.hypot(dxP, dzP);
      if (distP < 18) {
        const fwdX = -Math.sin(a.currentYaw);
        const fwdZ = -Math.cos(a.currentYaw);
        const aheadDot = (dxP * fwdX + dzP * fwdZ) / Math.max(0.1, distP);
        if (aheadDot > 0.65) targetSpeed = 0;
      }

      // 3) Safe spacing behind other traffic vehicles
      for (let j = 0; j < this.agents.length; j++) {
        if (i === j) continue;
        const other = this.agents[j];
        const dx = other.position.x - a.position.x;
        const dz = other.position.z - a.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 14) {
          const fwdX = -Math.sin(a.currentYaw);
          const fwdZ = -Math.cos(a.currentYaw);
          const dot = (dx * fwdX + dz * fwdZ) / Math.max(0.1, dist);
          if (dot > 0.72) {
            targetSpeed = Math.min(targetSpeed, other.speed * 0.6);
            if (dist < 8.5) targetSpeed = 0;
          }
        }
      }

      const rate = targetSpeed < a.speed ? 14 : 5.5;
      a.speed += (targetSpeed - a.speed) * Math.min(1, dt * rate);
      a.posAlong += a.dir * a.speed * dt;
      a.braking = targetSpeed < 1.0;

      let yawDiff = a.targetYaw - a.currentYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      a.currentYaw += yawDiff * Math.min(1, dt * 8);

      this.syncAgentPosition(a, i);
    }
    this.flushInstances();
  }
}
