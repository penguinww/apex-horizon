import * as THREE from 'three';
import type { ProceduralTextures } from '../graphics/ProceduralTextures';
import type { WeatherLightingHooks } from '../graphics/EnvironmentManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import {
  ROAD_COORDS,
  ROAD_WIDTH,
  getCityBlocks,
  type TrafficLightController
} from './CityLayout';

interface BoxInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotY?: number;
  color?: number;
}

export class WorldBuilder {
  private readonly nsRedMat: THREE.MeshBasicMaterial;
  private readonly nsYellowMat: THREE.MeshBasicMaterial;
  private readonly nsGreenMat: THREE.MeshBasicMaterial;
  private readonly ewRedMat: THREE.MeshBasicMaterial;
  private readonly ewYellowMat: THREE.MeshBasicMaterial;
  private readonly ewGreenMat: THREE.MeshBasicMaterial;
  private waterMesh: THREE.Mesh | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly textures: ProceduralTextures,
    private readonly physics: PhysicsWorld
  ) {
    this.nsRedMat = new THREE.MeshBasicMaterial({ color: 0x330a0a });
    this.nsYellowMat = new THREE.MeshBasicMaterial({ color: 0x33280a });
    this.nsGreenMat = new THREE.MeshBasicMaterial({ color: 0x22ff66 });
    this.ewRedMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
    this.ewYellowMat = new THREE.MeshBasicMaterial({ color: 0x33280a });
    this.ewGreenMat = new THREE.MeshBasicMaterial({ color: 0x0a3316 });
  }

  public build(): WeatherLightingHooks {
    const roadMaterials: THREE.MeshStandardMaterial[] = [];
    const buildingFacadeMaterials: THREE.MeshStandardMaterial[] = [];
    const neonMaterials: THREE.MeshStandardMaterial[] = [];
    const streetLampPoolLights: THREE.PointLight[] = [];

    // 1) Base Terrain & Static Ground Collider
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.textures.grassAlbedo,
      roughness: 0.92,
      metalness: 0.02
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.physics.addStaticBox(0, -1.0, 0, 450, 1.0, 450);

    // 2) Coastal Bay Water (East side under suspension bridge)
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0d547a,
      roughness: 0.16,
      metalness: 0.55,
      normalMap: this.textures.waterNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      envMapIntensity: 1.5
    });
    this.waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(240, 820), waterMat);
    this.waterMesh.rotation.x = -Math.PI / 2;
    this.waterMesh.position.set(295, -0.01, 0);
    this.waterMesh.receiveShadow = true;
    this.scene.add(this.waterMesh);

    // 3) Multi-Lane City Road Grid & Crosswalk Intersections (Instanced!)
    const roadNS = this.createRoadMaterial(this.textures.asphaltAlbedo, 1, 22);
    const roadEW = this.createRoadMaterial(this.textures.asphaltAlbedo, 1, 22);
    const roadInter = this.createRoadMaterial(this.textures.asphaltIntersectionAlbedo, 1, 1);
    const roadHighway = this.createRoadMaterial(this.textures.asphaltHighwayAlbedo, 1, 28);
    roadMaterials.push(roadNS, roadEW, roadInter, roadHighway);

    const roadLen = 360;
    const nsGeo = new THREE.PlaneGeometry(ROAD_WIDTH, roadLen);
    nsGeo.rotateX(-Math.PI / 2);
    const ewGeo = new THREE.PlaneGeometry(ROAD_WIDTH, roadLen);
    ewGeo.rotateX(-Math.PI / 2);
    ewGeo.rotateY(Math.PI / 2);
    const interGeo = new THREE.PlaneGeometry(ROAD_WIDTH + 0.6, ROAD_WIDTH + 0.6);
    interGeo.rotateX(-Math.PI / 2);

    const nsMesh = new THREE.InstancedMesh(nsGeo, roadNS, ROAD_COORDS.length);
    const ewMesh = new THREE.InstancedMesh(ewGeo, roadEW, ROAD_COORDS.length);
    const interMesh = new THREE.InstancedMesh(
      interGeo,
      roadInter,
      ROAD_COORDS.length * ROAD_COORDS.length
    );
    nsMesh.receiveShadow = true;
    ewMesh.receiveShadow = true;
    interMesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    ROAD_COORDS.forEach((coord, i) => {
      dummy.position.set(coord, 0.008, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      nsMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(0, 0.012, coord);
      dummy.updateMatrix();
      ewMesh.setMatrixAt(i, dummy.matrix);
    });

    let interIdx = 0;
    for (const ix of ROAD_COORDS) {
      for (const iz of ROAD_COORDS) {
        dummy.position.set(ix, 0.02, iz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        interMesh.setMatrixAt(interIdx++, dummy.matrix);
      }
    }
    this.scene.add(nsMesh, ewMesh, interMesh);

    // 4) Coastal Suspension Bridge & Perimeter Coastal Highway
    this.buildCoastalSuspensionBridge(roadHighway);
    this.buildPerimeterHighway(roadHighway);

    // 5) Shared Skyscraper Facade & Suburban Window Materials
    for (const set of this.textures.skyscraperFacades) {
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        normalMap: set.normalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughnessMap: set.roughnessMap,
        roughness: 0.72,
        metalness: 0.58,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: set.emissiveMap,
        emissiveIntensity: 0.0,
        envMapIntensity: 1.25
      });
      buildingFacadeMaterials.push(mat);
    }

    const houseWindowMat = new THREE.MeshStandardMaterial({
      color: 0x1e3247,
      emissive: new THREE.Color(0xffd691),
      emissiveIntensity: 0.0,
      roughness: 0.14,
      metalness: 0.55
    });
    buildingFacadeMaterials.push(houseWindowMat);

    for (const sign of this.textures.neonSigns) {
      const mat = new THREE.MeshStandardMaterial({
        map: sign.map,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: sign.emissiveMap,
        emissiveIntensity: 0.5,
        roughness: 0.25,
        metalness: 0.2
      });
      neonMaterials.push(mat);
    }

    // 6) Collect Batched Instanced Geometry across all City Blocks (Mobile GPU Budget: < 70 draw calls!)
    const blocks = getCityBlocks();
    const sidewalkBoxes: BoxInstance[] = [];
    const lawnBoxes: BoxInstance[] = [];
    const towerBuckets: BoxInstance[][] = this.textures.skyscraperFacades.map(() => []);
    const capBoxes: BoxInstance[] = [];
    const spireCyls: BoxInstance[] = [];
    const neonBuckets: BoxInstance[][] = this.textures.neonSigns.map(() => []);

    const houseWalls: BoxInstance[] = [];
    const houseRoofs: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    const houseGarageDoors: BoxInstance[] = [];
    const houseDriveways: BoxInstance[] = [];
    const houseFrontDoors: BoxInstance[] = [];
    const houseWindows: BoxInstance[] = [];

    const treePositions: Array<{ x: number; z: number; scale: number }> = [];
    const fencePositions: Array<{ x: number; z: number; rotY: number; len: number }> = [];
    const wallColors = [0xe8dfd1, 0xd8c3a5, 0xc7d3dc, 0xe5d0c4, 0xd4decb, 0xf0ece2];

    for (const block of blocks) {
      sidewalkBoxes.push({
        x: block.cx,
        y: 0.09,
        z: block.cz,
        sx: block.size,
        sy: 0.18,
        sz: block.size
      });

      if (block.zone === 'downtown') {
        const subOffsets = [
          [-14, -14],
          [14, -14],
          [-14, 14],
          [14, 14]
        ];
        subOffsets.forEach(([ox, oz], idx) => {
          const bx = block.cx + ox;
          const bz = block.cz + oz;
          const seed = Math.abs(Math.sin(bx * 0.13 + bz * 0.29));
          const w = 18 + seed * 6;
          const d = 18 + ((seed * 17) % 6);
          const h = 34 + seed * 68;
          const matIdx = (Math.abs(Math.floor(bx + bz)) + idx) % towerBuckets.length;

          towerBuckets[matIdx].push({ x: bx, y: h * 0.5 + 0.18, z: bz, sx: w, sy: h, sz: d });

          if (h > 52) {
            const crownH = 12 + seed * 14;
            towerBuckets[matIdx].push({
              x: bx,
              y: h + crownH * 0.5 + 0.18,
              z: bz,
              sx: w * 0.68,
              sy: crownH,
              sz: d * 0.68
            });
            capBoxes.push({
              x: bx,
              y: h + crownH + 0.58,
              z: bz,
              sx: w * 0.72,
              sy: 0.8,
              sz: d * 0.72
            });
            if (h > 72) {
              spireCyls.push({ x: bx, y: h + crownH + 8.5, z: bz, sx: 1, sy: 16, sz: 1 });
            }
          } else {
            capBoxes.push({ x: bx, y: h + 0.6, z: bz, sx: w + 0.6, sy: 0.9, sz: d + 0.6 });
          }

          if (idx === 0 || idx === 3) {
            const signIdx = Math.abs(Math.floor(bx * 0.1 + idx)) % neonBuckets.length;
            const faceZ = oz > 0 ? d * 0.5 + 0.3 : -d * 0.5 - 0.3;
            neonBuckets[signIdx].push({
              x: bx,
              y: 11.5,
              z: bz + faceZ,
              sx: 11.5,
              sy: 3.4,
              sz: 0.45,
              rotY: oz < 0 ? Math.PI : 0
            });
          }

          this.physics.addStaticBox(bx, h * 0.5, bz, w * 0.5, h * 0.5, d * 0.5);
        });

        const edge = block.size * 0.5 - 2.6;
        treePositions.push(
          { x: block.cx - edge, z: block.cz - edge, scale: 0.9 },
          { x: block.cx + edge, z: block.cz - edge, scale: 0.9 },
          { x: block.cx - edge, z: block.cz + edge, scale: 0.9 },
          { x: block.cx + edge, z: block.cz + edge, scale: 0.9 }
        );
      } else if (block.zone === 'suburbs') {
        lawnBoxes.push({
          x: block.cx,
          y: 0.21,
          z: block.cz,
          sx: block.size - 6,
          sy: 0.08,
          sz: block.size - 6
        });

        const houseSlots = [
          { ox: -14, oz: -14, rotY: 0 },
          { ox: 14, oz: -14, rotY: 0 },
          { ox: -14, oz: 14, rotY: Math.PI },
          { ox: 14, oz: 14, rotY: Math.PI }
        ];

        houseSlots.forEach((slot, idx) => {
          const hx = block.cx + slot.ox;
          const hz = block.cz + slot.oz;
          const s = slot.rotY === 0 ? 1 : -1;
          const wallColor = wallColors[Math.abs(Math.floor(hx + hz + idx)) % wallColors.length];

          // Main house body
          houseWalls.push({
            x: hx - 1.2 * s,
            y: 0.24 + 2.7,
            z: hz,
            sx: 11.5,
            sy: 5.4,
            sz: 9.2,
            color: wallColor
          });
          // Attached garage wing
          houseWalls.push({
            x: hx + 6.8 * s,
            y: 0.24 + 1.8,
            z: hz + 0.4 * s,
            sx: 5.6,
            sy: 3.6,
            sz: 7.4,
            color: wallColor
          });
          // Pitched gable roof
          houseRoofs.push({
            x: hx - 1.2 * s,
            y: 0.24 + 7.1,
            z: hz,
            rotY: slot.rotY + Math.PI / 4
          });
          // Garage door
          houseGarageDoors.push({
            x: hx + 6.8 * s,
            y: 0.24 + 1.3,
            z: hz - 3.32 * s,
            sx: 4.2,
            sy: 2.5,
            sz: 0.14
          });
          // Concrete driveway
          houseDriveways.push({
            x: hx + 6.8 * s,
            y: 0.27,
            z: hz - 7.8 * s,
            sx: 4.6,
            sy: 0.06,
            sz: 8.8
          });
          // Front door
          houseFrontDoors.push({
            x: hx - 1.2 * s,
            y: 0.24 + 1.15,
            z: hz - 4.62 * s,
            sx: 1.3,
            sy: 2.3,
            sz: 0.15
          });
          // Front & side windows
          for (const wx of [-4.5, 1.8]) {
            houseWindows.push(
              { x: hx + wx * s, y: 2.24, z: hz - 4.63 * s, sx: 1.9, sy: 1.4, sz: 0.14 },
              { x: hx + wx * s, y: 4.34, z: hz - 4.63 * s, sx: 1.9, sy: 1.3, sz: 0.14 }
            );
          }
          for (const wz of [-2.2, 2.2]) {
            houseWindows.push(
              { x: hx - 7.0 * s, y: 2.64, z: hz + wz * s, sx: 0.14, sy: 1.35, sz: 1.7 },
              { x: hx + 9.62 * s, y: 2.24, z: hz + wz * 0.6 * s, sx: 0.14, sy: 1.35, sz: 1.7 }
            );
          }

          this.physics.addStaticBox(hx + 1.5 * s, 3.0, hz, 8.5, 3.0, 5.2);

          treePositions.push({ x: hx - 8.5 * s, z: hz - 9.0 * s, scale: 1.05 });
          fencePositions.push({ x: hx, z: hz + 6.5 * s, rotY: 0, len: 16 });
        });
      } else if (block.zone === 'gas_station') {
        this.buildGasStation(block.cx, block.cz, neonMaterials[0], treePositions);
      } else if (block.zone === 'park') {
        lawnBoxes.push({
          x: block.cx,
          y: 0.21,
          z: block.cz,
          sx: block.size - 6,
          sy: 0.1,
          sz: block.size - 6
        });
        this.populateParkFountain(block.cx, block.cz, treePositions);
      }
    }

    // 7) Commit Batched InstancedMeshes (Ultra-Low Draw Calls for 60 FPS Mobile!)
    const unitBox = new THREE.BoxGeometry(1, 1, 1);

    this.addInstancedBoxes(
      unitBox,
      sidewalkBoxes,
      new THREE.MeshStandardMaterial({
        map: this.textures.sidewalkAlbedo,
        normalMap: this.textures.sidewalkNormal,
        roughness: 0.88
      }),
      false,
      true
    );

    this.addInstancedBoxes(
      unitBox,
      lawnBoxes,
      new THREE.MeshStandardMaterial({ color: 0x3b7035, roughness: 0.94 }),
      false,
      true
    );

    towerBuckets.forEach((bucket, idx) => {
      this.addInstancedBoxes(unitBox, bucket, buildingFacadeMaterials[idx], true, true);
    });

    this.addInstancedBoxes(
      unitBox,
      capBoxes,
      new THREE.MeshStandardMaterial({ color: 0x3b424d, roughness: 0.75, metalness: 0.25 }),
      false,
      false
    );

    if (spireCyls.length > 0) {
      const spireGeo = new THREE.CylinderGeometry(0.18, 0.55, 1, 6);
      const spireMat = new THREE.MeshStandardMaterial({
        color: 0xa2b0c2,
        roughness: 0.3,
        metalness: 0.85
      });
      this.addInstancedBoxes(spireGeo, spireCyls, spireMat, false, false);
    }

    neonBuckets.forEach((bucket, idx) => {
      this.addInstancedBoxes(unitBox, bucket, neonMaterials[idx], false, false);
    });

    // Suburban House Instanced Meshes (7 draw calls total for entire residential district!)
    this.addInstancedBoxes(
      unitBox,
      houseWalls,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }),
      true,
      true
    );

    if (houseRoofs.length > 0) {
      const roofGeo = new THREE.ConeGeometry(8.6, 3.4, 4);
      const roofMat = new THREE.MeshStandardMaterial({
        map: this.textures.roofShingleAlbedo,
        normalMap: this.textures.roofShingleNormal,
        roughness: 0.85
      });
      const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, houseRoofs.length);
      roofInst.castShadow = true;
      houseRoofs.forEach((r, i) => {
        dummy.position.set(r.x, r.y, r.z);
        dummy.rotation.set(0, r.rotY, 0);
        dummy.scale.set(1.05, 1.0, 0.86);
        dummy.updateMatrix();
        roofInst.setMatrixAt(i, dummy.matrix);
      });
      this.scene.add(roofInst);
    }

    this.addInstancedBoxes(
      unitBox,
      houseGarageDoors,
      new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.6 }),
      false,
      true
    );
    this.addInstancedBoxes(
      unitBox,
      houseDriveways,
      new THREE.MeshStandardMaterial({ color: 0x7c828a, roughness: 0.88 }),
      false,
      true
    );
    this.addInstancedBoxes(
      unitBox,
      houseFrontDoors,
      new THREE.MeshStandardMaterial({ color: 0x5c3622, roughness: 0.65 }),
      false,
      false
    );
    this.addInstancedBoxes(unitBox, houseWindows, houseWindowMat, false, false);

    // 8) Instanced Trees, Fences, Streetlamps & Working Traffic Lights
    this.buildInstancedTrees(treePositions);
    this.buildInstancedFences(fencePositions);
    const streetLampBulbMaterial = this.buildStreetLamps(streetLampPoolLights);
    this.buildInstancedTrafficLights();

    return {
      roadMaterials,
      buildingFacadeMaterials,
      neonMaterials,
      streetLampBulbMaterial,
      streetLampPoolLights,
      dryRoughnessMap: this.textures.asphaltRoughnessDry,
      wetRoughnessMap: this.textures.asphaltRoughnessWet
    };
  }

  private addInstancedBoxes(
    geometry: THREE.BufferGeometry,
    items: BoxInstance[],
    material: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean
  ): void {
    if (items.length === 0) return;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let hasColors = false;

    items.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rotY ?? 0, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (b.color !== undefined) {
        hasColors = true;
        col.setHex(b.color);
        mesh.setColorAt(i, col);
      }
    });

    if (hasColors && mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    this.scene.add(mesh);
  }

  private createRoadMaterial(
    albedo: THREE.CanvasTexture,
    repX: number,
    repY: number
  ): THREE.MeshStandardMaterial {
    const map = albedo.clone();
    map.repeat.set(repX, repY);
    map.needsUpdate = true;

    const normal = this.textures.asphaltNormal.clone();
    normal.repeat.set(repX * 2, repY * 2);
    normal.needsUpdate = true;

    return new THREE.MeshStandardMaterial({
      map,
      normalMap: normal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: this.textures.asphaltRoughnessDry,
      roughness: 0.9,
      metalness: 0.06,
      color: new THREE.Color('#d2d6dc')
    });
  }

  private buildGasStation(
    cx: number,
    cz: number,
    neonMat: THREE.MeshStandardMaterial,
    treePositions: Array<{ x: number; z: number; scale: number }>
  ): void {
    const group = new THREE.Group();
    group.position.set(cx, 0.18, cz);

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x626873, roughness: 0.85 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xff6b1a,
      emissive: new THREE.Color(0xff5500),
      emissiveIntensity: 0.9,
      roughness: 0.3
    });
    const storeMat = new THREE.MeshStandardMaterial({ color: 0x222936, roughness: 0.55 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x99e0ff,
      emissive: new THREE.Color(0xffe8ba),
      emissiveIntensity: 0.7,
      roughness: 0.12,
      metalness: 0.5
    });

    const pad = new THREE.Mesh(new THREE.BoxGeometry(52, 0.12, 52), concreteMat);
    pad.receiveShadow = true;
    group.add(pad);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(24, 1.2, 14), canopyMat);
    canopy.position.set(-6, 6.2, -8);
    canopy.castShadow = true;
    group.add(canopy);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(24.3, 0.45, 14.3), accentMat);
    trim.position.set(-6, 6.55, -8);
    group.add(trim);

    const sign = new THREE.Mesh(new THREE.BoxGeometry(10, 2.2, 0.4), neonMat);
    sign.position.set(-6, 7.6, -15.2);
    group.add(sign);

    for (const px of [-14, -6, 2]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 6.0, 0.85), canopyMat);
      pillar.position.set(px, 3.0, -8);
      group.add(pillar);

      const pump = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.1, 0.8), accentMat);
      pump.position.set(px + 2.2, 1.05, -8);
      group.add(pump);

      this.physics.addStaticBox(cx + px, 3.0, cz - 8, 0.7, 3.0, 0.7);
    }

    const store = new THREE.Mesh(new THREE.BoxGeometry(26, 5.4, 12), storeMat);
    store.position.set(4, 2.7, 14);
    store.castShadow = true;
    store.receiveShadow = true;
    group.add(store);

    const storefront = new THREE.Mesh(new THREE.BoxGeometry(20, 3.2, 0.2), glassMat);
    storefront.position.set(4, 2.0, 7.92);
    group.add(storefront);

    this.physics.addStaticBox(cx + 4, 2.7, cz + 14, 13, 2.7, 6);

    this.scene.add(group);
    treePositions.push({ x: cx - 26, z: cz + 22, scale: 1.1 }, { x: cx + 26, z: cz - 22, scale: 1.1 });
  }

  private populateParkFountain(
    cx: number,
    cz: number,
    treePositions: Array<{ x: number; z: number; scale: number }>
  ): void {
    const basin = new THREE.Mesh(
      new THREE.CylinderGeometry(7.5, 8.2, 0.85, 20),
      new THREE.MeshStandardMaterial({ color: 0x9aa2ad, roughness: 0.7 })
    );
    basin.position.set(cx, 0.62, cz);
    basin.receiveShadow = true;
    this.scene.add(basin);

    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(6.8, 6.8, 0.2, 20),
      new THREE.MeshPhysicalMaterial({ color: 0x1ca3d8, roughness: 0.08, clearcoat: 1.0 })
    );
    water.position.set(cx, 0.98, cz);
    this.scene.add(water);
    this.physics.addStaticBox(cx, 0.6, cz, 7.2, 0.6, 7.2);

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      treePositions.push({
        x: cx + Math.cos(a) * 21,
        z: cz + Math.sin(a) * 21,
        scale: 1.15 + (i % 3) * 0.18
      });
    }
  }

  private buildCoastalSuspensionBridge(roadMat: THREE.MeshStandardMaterial): void {
    const deckLen = 175;
    const deckW = 16;
    const bridgeX = 248;

    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 0.6, deckW), roadMat);
    deck.position.set(bridgeX, 0.3, 0);
    deck.receiveShadow = true;
    this.scene.add(deck);

    this.physics.addStaticBox(bridgeX, 0.25, 0, deckLen * 0.5, 0.3, deckW * 0.5);
    this.physics.addStaticBox(bridgeX, 1.2, -deckW * 0.5 - 0.35, deckLen * 0.5, 0.9, 0.35);
    this.physics.addStaticBox(bridgeX, 1.2, deckW * 0.5 + 0.35, deckLen * 0.5, 0.9, 0.35);

    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0xd94132,
      roughness: 0.42,
      metalness: 0.45
    });
    const cableMat = new THREE.MeshStandardMaterial({
      color: 0xdbe3ed,
      roughness: 0.3,
      metalness: 0.85
    });

    const pylonBoxes: BoxInstance[] = [];
    const cableGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 5);
    const cableMatrices: THREE.Matrix4[] = [];
    const upVec = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();

    for (const px of [212, 286]) {
      pylonBoxes.push(
        { x: px, y: 23, z: -9.2, sx: 2.4, sy: 46, sz: 2.4 },
        { x: px, y: 23, z: 9.2, sx: 2.4, sy: 46, sz: 2.4 },
        { x: px, y: 42, z: 0, sx: 2.2, sy: 2.6, sz: 20.8 },
        { x: px, y: 24, z: 0, sx: 2.0, sy: 2.0, sz: 20.4 }
      );

      for (const side of [-1, 1]) {
        for (let k = 1; k <= 5; k++) {
          const span = k * 9.5;
          for (const dir of [-1, 1]) {
            const start = new THREE.Vector3(px, 41 - k * 2.5, side * 9.0);
            const end = new THREE.Vector3(px + dir * span, 0.8, side * 8.2);
            const dist = start.distanceTo(end);
            pos.copy(start).add(end).multiplyScalar(0.5);
            q.setFromUnitVectors(upVec, end.clone().sub(start).normalize());
            scl.set(1, dist, 1);
            cableMatrices.push(new THREE.Matrix4().compose(pos, q, scl));
          }
        }
      }
    }

    this.addInstancedBoxes(new THREE.BoxGeometry(1, 1, 1), pylonBoxes, pylonMat, false, false);

    const cablesInst = new THREE.InstancedMesh(cableGeo, cableMat, cableMatrices.length);
    cableMatrices.forEach((m, i) => cablesInst.setMatrixAt(i, m));
    this.scene.add(cablesInst);

    const railMat = new THREE.MeshStandardMaterial({ color: 0xbac3cf, roughness: 0.55, metalness: 0.35 });
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 1.15, 0.55), railMat);
      rail.position.set(bridgeX, 1.15, side * (deckW * 0.5 + 0.25));
      this.scene.add(rail);
    }
  }

  private buildPerimeterHighway(roadMat: THREE.MeshStandardMaterial): void {
    const railMat = new THREE.MeshStandardMaterial({ color: 0xaab3bf, roughness: 0.6 });
    const segments = [
      { x: 20, z: -220, w: 480, d: 14 },
      { x: 20, z: 220, w: 480, d: 14 },
      { x: -220, z: 0, w: 14, d: 454 },
      { x: 260, z: 0, w: 14, d: 454 }
    ];

    const highwayBoxes: BoxInstance[] = [];
    const railBoxes: BoxInstance[] = [];

    for (const s of segments) {
      highwayBoxes.push({ x: s.x, y: 0.08, z: s.z, sx: s.w, sy: 0.16, sz: s.d });
      if (s.w > s.d) {
        const sign = Math.sign(s.z);
        railBoxes.push({ x: s.x, y: 0.58, z: s.z + sign * 7.4, sx: s.w, sy: 1.0, sz: 0.5 });
        this.physics.addStaticBox(s.x, 1.0, s.z + sign * 7.6, s.w * 0.5, 1.2, 0.5);
      } else {
        const sign = Math.sign(s.x);
        railBoxes.push({ x: s.x + sign * 7.4, y: 0.58, z: s.z, sx: 0.5, sy: 1.0, sz: s.d });
        this.physics.addStaticBox(s.x + sign * 7.6, 1.0, s.z, 0.5, 1.2, s.d * 0.5);
      }
    }

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.addInstancedBoxes(unitBox, highwayBoxes, roadMat, false, true);
    this.addInstancedBoxes(unitBox, railBoxes, railMat, false, false);

    // Scenic elevated skyway overpass along North coastal highway
    const deckH = 6.2;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(160, 0.7, 13), roadMat);
    deck.position.set(0, deckH, -220);
    deck.receiveShadow = true;
    this.scene.add(deck);
    this.physics.addStaticBox(0, deckH, -220, 80, 0.35, 6.5);

    const rampLen = 46;
    const rampAngle = Math.atan2(deckH, rampLen);
    for (const side of [-1, 1]) {
      const rx = side * (80 + rampLen * 0.5 - 1.2);
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(rampLen, 0.7, 13), roadMat);
      ramp.position.set(rx, deckH * 0.5, -220);
      ramp.rotation.z = -side * rampAngle;
      ramp.receiveShadow = true;
      this.scene.add(ramp);
    }

    const pierGeo = new THREE.CylinderGeometry(0.95, 1.1, deckH, 8);
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x79808a, roughness: 0.85 });
    const piers: BoxInstance[] = [];
    for (let px = -70; px <= 70; px += 28) {
      piers.push({ x: px, y: deckH * 0.5, z: -220, sx: 1, sy: 1, sz: 1 });
    }
    this.addInstancedBoxes(pierGeo, piers, pierMat, false, false);
  }

  private buildInstancedTrees(trees: Array<{ x: number; z: number; scale: number }>): void {
    if (trees.length === 0) return;

    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.35, 3.2, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.92 });
    const canopyGeo = new THREE.IcosahedronGeometry(1.75, 1);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x336e38, roughness: 0.86 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, trees.length * 3);
    canopies.castShadow = true;
    canopies.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const shade = new THREE.Color();
    const greens = [0x2c6332, 0x397a3d, 0x26592c, 0x458540];

    trees.forEach((t, i) => {
      dummy.position.set(t.x, 1.6 * t.scale, t.z);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      const offsets: Array<[number, number, number, number]> = [
        [0, 4.4, 0, 1.05],
        [0.85, 3.6, 0.55, 0.85],
        [-0.8, 3.7, -0.5, 0.82]
      ];
      offsets.forEach(([ox, oy, oz, cs], k) => {
        const idx = i * 3 + k;
        dummy.position.set(t.x + ox * t.scale, oy * t.scale, t.z + oz * t.scale);
        dummy.scale.set(t.scale * cs, t.scale * cs * 0.92, t.scale * cs);
        dummy.rotation.set(k * 0.6, i * 1.7 + k, 0);
        dummy.updateMatrix();
        canopies.setMatrixAt(idx, dummy.matrix);
        shade.setHex(greens[(i + k) % greens.length]);
        canopies.setColorAt(idx, shade);
      });
    });

    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    this.scene.add(trunks, canopies);
  }

  private buildInstancedFences(
    fences: Array<{ x: number; z: number; rotY: number; len: number }>
  ): void {
    if (fences.length === 0) return;
    const fenceGeo = new THREE.BoxGeometry(1, 1.15, 0.16);
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0xe6e8eb, roughness: 0.78 });
    const mesh = new THREE.InstancedMesh(fenceGeo, fenceMat, fences.length);
    const dummy = new THREE.Object3D();

    fences.forEach((f, i) => {
      dummy.position.set(f.x, 0.76, f.z);
      dummy.rotation.set(0, f.rotY, 0);
      dummy.scale.set(f.len, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(mesh);
  }

  private buildStreetLamps(poolLights: THREE.PointLight[]): THREE.MeshBasicMaterial {
    const placements: Array<{ x: number; z: number; rotY: number }> = [];
    for (const r of ROAD_COORDS) {
      for (let d = -140; d <= 140; d += 40) {
        if (Math.abs(d % 80) < 12) continue;
        placements.push({ x: r + 9.2, z: d, rotY: Math.PI });
        placements.push({ x: r - 9.2, z: d, rotY: 0 });
      }
    }

    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.6, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x343a44, metalness: 0.7, roughness: 0.4 });
    const armGeo = new THREE.BoxGeometry(2.1, 0.14, 0.14);
    const bulbGeo = new THREE.BoxGeometry(0.68, 0.16, 0.34);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xaeb6c2 });

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, placements.length);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, placements.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, placements.length);

    const dummy = new THREE.Object3D();
    placements.forEach((p, i) => {
      const dir = p.rotY === 0 ? 1 : -1;
      dummy.position.set(p.x, 3.8, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x + dir * 0.95, 7.55, p.z);
      dummy.updateMatrix();
      arms.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x + dir * 1.8, 7.42, p.z);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    });

    this.scene.add(poles, arms, bulbs);

    // Single mobile-friendly dynamic streetlamp pool light (repositioned near player in night mode)
    const poolLight = new THREE.PointLight(0xffcb78, 0, 56, 1.4);
    poolLight.position.set(7, 7.2, 34);
    this.scene.add(poolLight);
    poolLights.push(poolLight);

    return bulbMat;
  }

  private buildInstancedTrafficLights(): void {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x262b33, metalness: 0.65, roughness: 0.45 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.5 });

    const coords = [-80, 0, 80];
    const poles: BoxInstance[] = [];
    const arms: BoxInstance[] = [];
    const housings: BoxInstance[] = [];
    const nsR: BoxInstance[] = [];
    const nsY: BoxInstance[] = [];
    const nsG: BoxInstance[] = [];
    const ewR: BoxInstance[] = [];
    const ewY: BoxInstance[] = [];
    const ewG: BoxInstance[] = [];

    const localToWorld = (cx: number, cz: number, rotY: number, lx: number, lz: number) => {
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      return { x: cx + lx * c + lz * s, z: cz - lx * s + lz * c };
    };

    for (const ix of coords) {
      for (const iz of coords) {
        const corners = [
          { x: ix + 9.4, z: iz + 9.4, rotY: 0, axis: 'ns' as const },
          { x: ix - 9.4, z: iz - 9.4, rotY: Math.PI, axis: 'ns' as const },
          { x: ix + 9.4, z: iz - 9.4, rotY: Math.PI / 2, axis: 'ew' as const },
          { x: ix - 9.4, z: iz + 9.4, rotY: -Math.PI / 2, axis: 'ew' as const }
        ];

        for (const c of corners) {
          poles.push({ x: c.x, y: 3.1, z: c.z, sx: 1, sy: 6.2, sz: 1, rotY: c.rotY });
          const armW = localToWorld(c.x, c.z, c.rotY, -2.6, 0);
          arms.push({ x: armW.x, y: 5.9, z: armW.z, sx: 5.5, sy: 0.16, sz: 0.16, rotY: c.rotY });
          const boxW = localToWorld(c.x, c.z, c.rotY, -4.6, 0);
          housings.push({ x: boxW.x, y: 5.4, z: boxW.z, sx: 0.42, sy: 1.25, sz: 0.42, rotY: c.rotY });

          const bW = localToWorld(c.x, c.z, c.rotY, -4.6, 0.22);
          const rArr = c.axis === 'ns' ? nsR : ewR;
          const yArr = c.axis === 'ns' ? nsY : ewY;
          const gArr = c.axis === 'ns' ? nsG : ewG;
          rArr.push({ x: bW.x, y: 5.75, z: bW.z, sx: 1, sy: 1, sz: 1 });
          yArr.push({ x: bW.x, y: 5.4, z: bW.z, sx: 1, sy: 1, sz: 1 });
          gArr.push({ x: bW.x, y: 5.05, z: bW.z, sx: 1, sy: 1, sz: 1 });
        }
      }
    }

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.18, 1, 6);
    const bulbGeo = new THREE.SphereGeometry(0.14, 7, 6);

    this.addInstancedBoxes(poleGeo, poles, poleMat, false, false);
    this.addInstancedBoxes(unitBox, arms, poleMat, false, false);
    this.addInstancedBoxes(unitBox, housings, housingMat, false, false);
    this.addInstancedBoxes(bulbGeo, nsR, this.nsRedMat, false, false);
    this.addInstancedBoxes(bulbGeo, nsY, this.nsYellowMat, false, false);
    this.addInstancedBoxes(bulbGeo, nsG, this.nsGreenMat, false, false);
    this.addInstancedBoxes(bulbGeo, ewR, this.ewRedMat, false, false);
    this.addInstancedBoxes(bulbGeo, ewY, this.ewYellowMat, false, false);
    this.addInstancedBoxes(bulbGeo, ewG, this.ewGreenMat, false, false);
  }

  public update(dt: number, lights: TrafficLightController): void {
    if (this.waterMesh) {
      const mat = this.waterMesh.material as THREE.MeshPhysicalMaterial;
      if (mat.normalMap) {
        mat.normalMap.offset.x = (mat.normalMap.offset.x + dt * 0.03) % 1;
        mat.normalMap.offset.y = (mat.normalMap.offset.y + dt * 0.02) % 1;
      }
    }

    this.nsRedMat.color.setHex(lights.state.ns === 'red' ? 0xff2233 : 0x26090c);
    this.nsYellowMat.color.setHex(lights.state.ns === 'yellow' ? 0xffbf1a : 0x292008);
    this.nsGreenMat.color.setHex(lights.state.ns === 'green' ? 0x1eff74 : 0x082614);

    this.ewRedMat.color.setHex(lights.state.ew === 'red' ? 0xff2233 : 0x26090c);
    this.ewYellowMat.color.setHex(lights.state.ew === 'yellow' ? 0xffbf1a : 0x292008);
    this.ewGreenMat.color.setHex(lights.state.ew === 'green' ? 0x1eff74 : 0x082614);
  }
}
