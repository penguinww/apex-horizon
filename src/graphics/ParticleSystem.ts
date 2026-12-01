import * as THREE from 'three';

interface SmokeParticle {
  mesh: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  active: boolean;
}

export class ParticleSystem {
  private readonly smokePool: SmokeParticle[] = [];
  private smokeCursor = 0;
  private smokeEmitTimer = 0;

  // Persistent road skid marks (instanced quads on road plane with polygonOffset)
  private readonly maxSkids = 360;
  private readonly skidMesh: THREE.InstancedMesh;
  private skidCursor = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  // Rainy Night streaks
  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private readonly rainCount = 650;
  private rainActive = false;

  constructor(
    private readonly scene: THREE.Scene,
    smokeTexture: THREE.Texture,
    skidTexture: THREE.Texture
  ) {
    // 1) Tire drift smoke pool
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.SpriteMaterial({
        map: smokeTexture,
        color: 0xdbe2ea,
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.smokePool.push({
        mesh: sprite,
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.9,
        startScale: 0.45,
        endScale: 2.3,
        active: false
      });
    }

    // 2) Persistent road skid marks
    const skidGeo = new THREE.PlaneGeometry(0.32, 0.92);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      map: skidTexture,
      color: 0x0b0c0e,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, this.maxSkids);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < this.maxSkids; i++) {
      this.skidMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.skidMesh);

    // 3) Animated Rain Streaks (localized around camera)
    this.rainPositions = new Float32Array(this.rainCount * 6);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = (Math.random() - 0.5) * 76;
      const ry = Math.random() * 28;
      const rz = (Math.random() - 0.5) * 76;
      const base = i * 6;
      this.rainPositions[base] = rx;
      this.rainPositions[base + 1] = ry;
      this.rainPositions[base + 2] = rz;
      this.rainPositions[base + 3] = rx - 0.14;
      this.rainPositions[base + 4] = ry - 1.15;
      this.rainPositions[base + 5] = rz - 0.08;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xaad4ff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.visible = false;
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);
  }

  public setRainEnabled(enabled: boolean): void {
    this.rainActive = enabled;
    this.rainLines.visible = enabled;
  }

  public emitDriftEffects(
    rearWheelWorldPositions: THREE.Vector3[],
    headingYaw: number,
    intensity: number,
    dt: number
  ): void {
    if (intensity < 0.22) return;
    this.smokeEmitTimer += dt;
    if (this.smokeEmitTimer < 0.032) return;
    this.smokeEmitTimer = 0;

    for (const pos of rearWheelWorldPositions) {
      // Spawn smoke puff
      const p = this.smokePool[this.smokeCursor];
      this.smokeCursor = (this.smokeCursor + 1) % this.smokePool.length;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.65 + Math.random() * 0.45;
      p.startScale = 0.42 + intensity * 0.25;
      p.endScale = 1.9 + intensity * 1.4;
      p.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.2,
        pos.y + 0.16,
        pos.z + (Math.random() - 0.5) * 0.2
      );
      p.vel.set((Math.random() - 0.5) * 1.2, 0.9 + Math.random() * 0.8, (Math.random() - 0.5) * 1.2);
      p.mesh.visible = true;
      p.mesh.scale.setScalar(p.startScale);
      (p.mesh.material as THREE.SpriteMaterial).opacity = Math.min(0.62, intensity * 0.58);

      // Stamp persistent skid mark
      this.dummy.position.set(pos.x, pos.y + 0.035, pos.z);
      this.dummy.rotation.set(0, headingYaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.skidMesh.setMatrixAt(this.skidCursor, this.dummy.matrix);
      this.skidCursor = (this.skidCursor + 1) % this.maxSkids;
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number, cameraPos: THREE.Vector3): void {
    // Update smoke puffs
    for (let i = 0; i < this.smokePool.length; i++) {
      const p = this.smokePool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.maxAge;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(0.95);
      const scale = p.startScale + (p.endScale - p.startScale) * t;
      p.mesh.scale.setScalar(scale);
      (p.mesh.material as THREE.SpriteMaterial).opacity = (1 - t) * (1 - t) * 0.52;
    }

    // Update rain streaks
    if (this.rainActive) {
      const fallSpeed = 38 * dt;
      const windX = -5.5 * dt;
      const arr = this.rainPositions;
      const cx = cameraPos.x;
      const cz = cameraPos.z;
      const half = 38;

      for (let i = 0; i < this.rainCount; i++) {
        const b = i * 6;
        let x = arr[b] + windX;
        let y = arr[b + 1] - fallSpeed;
        let z = arr[b + 2];

        if (y < 0.2) {
          y = 22 + Math.random() * 10;
          x = cx + (Math.random() - 0.5) * 76;
          z = cz + (Math.random() - 0.5) * 76;
        } else {
          if (x - cx > half) x -= 76;
          if (x - cx < -half) x += 76;
          if (z - cz > half) z -= 76;
          if (z - cz < -half) z += 76;
        }

        arr[b] = x;
        arr[b + 1] = y;
        arr[b + 2] = z;
        arr[b + 3] = x - 0.16;
        arr[b + 4] = y - 1.25;
        arr[b + 5] = z - 0.08;
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
