import * as THREE from 'three';
import type { PaintFinish } from '../core/EventBus';
import type { CarSpec } from './CarCatalog';

export interface CarVisualRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  paintMaterial: THREE.MeshPhysicalMaterial;
  rimMaterial: THREE.MeshStandardMaterial;
  brakeLightMaterial: THREE.MeshStandardMaterial;
  reverseLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  headlightCones: THREE.Mesh[];
  headlightSpots: THREE.SpotLight[];
  nitroFlames: THREE.Mesh[];
  steeringWheel: THREE.Object3D;
  wheelPivots: THREE.Group[]; // 0:FL, 1:FR, 2:RL, 3:RR
  wheelSpins: THREE.Group[];
  emergencyLights?: { red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial };
  spec: CarSpec;
}

export class ProceduralCarBuilder {
  public static build(
    spec: CarSpec,
    paintHex?: string,
    finish: PaintFinish = 'metallic',
    rimHex?: string,
    withSpotlights = true
  ): CarVisualRig {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const { width: W, height: H, length: L, wheelRadius: R } = spec.dimensions;

    // 1) Primary Clearcoat Car Paint Material
    const paintMaterial = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(paintHex ?? spec.defaultColor),
      metalness: 0.72,
      roughness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      envMapIntensity: 1.65
    });
    ProceduralCarBuilder.applyPaintFinish(paintMaterial, paintHex ?? spec.defaultColor, finish);

    const trimMaterial = new THREE.MeshStandardMaterial({
      color: 0x16191f,
      metalness: 0.35,
      roughness: 0.55
    });

    const carbonMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e222b,
      metalness: 0.55,
      roughness: 0.35
    });

    const glassMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x0e1824,
      metalness: 0.15,
      roughness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.72,
      envMapIntensity: 2.1
    });

    const rimMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(rimHex ?? spec.defaultRimColor),
      metalness: 0.88,
      roughness: 0.22,
      envMapIntensity: 1.4
    });

    const tireMaterial = new THREE.MeshStandardMaterial({
      color: 0x181a1e,
      metalness: 0.05,
      roughness: 0.86
    });

    const headlightMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xeef6ff),
      emissiveIntensity: 1.6,
      roughness: 0.1
    });

    const brakeLightMaterial = new THREE.MeshStandardMaterial({
      color: 0x8a0912,
      emissive: new THREE.Color(0xff1428),
      emissiveIntensity: 1.1,
      roughness: 0.15
    });

    const reverseLightMaterial = new THREE.MeshStandardMaterial({
      color: 0xcfd6de,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.0,
      roughness: 0.2
    });

    // 2) Sculpted Extruded Main Body Silhouette (car faces -Z)
    const groundClear = R * 0.48;
    const profilePoints = ProceduralCarBuilder.getBodyProfile(spec.archetype, L, H, groundClear);
    const shape = new THREE.Shape();
    shape.moveTo(profilePoints[0][0], profilePoints[0][1]);
    for (let i = 1; i < profilePoints.length; i++) {
      shape.lineTo(profilePoints[i][0], profilePoints[i][1]);
    }
    shape.closePath();

    const bodyWidth = W * 0.88;
    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: bodyWidth,
      bevelEnabled: true,
      bevelThickness: Math.min(0.11, W * 0.055),
      bevelSize: Math.min(0.08, H * 0.06),
      bevelSegments: 3
    });
    // Extrude is in XY (X = length along Z, Y = height), depth along +Z -> rotate to align car facing -Z
    extrudeGeo.center();
    extrudeGeo.rotateY(Math.PI / 2);
    // Align bottom to groundClear
    extrudeGeo.computeBoundingBox();
    const minY = extrudeGeo.boundingBox!.min.y;
    extrudeGeo.translate(0, groundClear - minY, 0);

    const chassisMesh = new THREE.Mesh(extrudeGeo, paintMaterial);
    chassisMesh.castShadow = true;
    chassisMesh.receiveShadow = true;
    bodyGroup.add(chassisMesh);

    // Police livery white doors/roof accent
    if (spec.archetype === 'police') {
      const whiteDoorMat = new THREE.MeshPhysicalMaterial({
        color: 0xf4f7fa,
        metalness: 0.25,
        roughness: 0.2,
        clearcoat: 1.0
      });
      const doorBand = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.99, H * 0.34, L * 0.36),
        whiteDoorMat
      );
      doorBand.position.set(0, groundClear + H * 0.36, 0.08);
      doorBand.castShadow = true;
      bodyGroup.add(doorBand);
    }

    // Ambulance red cross stripe
    if (spec.archetype === 'ambulance') {
      const stripeMat = new THREE.MeshStandardMaterial({
        color: 0xd91e2a,
        roughness: 0.3,
        metalness: 0.2
      });
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.97, 0.26, L * 0.68),
        stripeMat
      );
      stripe.position.set(0, groundClear + H * 0.45, 0.42);
      bodyGroup.add(stripe);
    }

    // 3) Sculpted Cabin Glasshouse (Windshield + Side Windows + Rear Glass)
    if (spec.archetype !== 'bus' && spec.archetype !== 'ambulance' && spec.archetype !== 'van') {
      const cabinH =
        spec.archetype === 'hypercar' || spec.archetype === 'supercar'
          ? H * 0.44
          : spec.archetype === 'suv' || spec.archetype === 'pickup'
          ? H * 0.44
          : H * 0.42;
      const cabinLen =
        spec.archetype === 'pickup'
          ? L * 0.36
          : spec.archetype === 'suv'
          ? L * 0.56
          : spec.archetype === 'cybertruck'
          ? L * 0.52
          : L * 0.44;
      const cabinZ =
        spec.archetype === 'pickup'
          ? -L * 0.05
          : spec.archetype === 'hypercar'
          ? -L * 0.03
          : L * 0.03;

      const cabinGeo = new THREE.BoxGeometry(W * 0.84, cabinH, cabinLen);
      // Taper top vertices inward for sleek automotive glasshouse
      const posAttr = cabinGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        const y = posAttr.getY(i);
        const z = posAttr.getZ(i);
        if (y > 0) {
          posAttr.setX(i, posAttr.getX(i) * 0.82);
          posAttr.setZ(i, z > 0 ? z * 0.68 : z * 0.56);
        }
      }
      cabinGeo.computeVertexNormals();
      const cabinMesh = new THREE.Mesh(cabinGeo, glassMaterial);
      cabinMesh.position.set(0, groundClear + H * 0.68, cabinZ);
      bodyGroup.add(cabinMesh);

      // Painted roof cap over glasshouse
      const roofCap = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.66, 0.07, cabinLen * 0.56),
        spec.archetype === 'hypercar' ? carbonMaterial : paintMaterial
      );
      roofCap.position.set(0, groundClear + H * 0.64 + cabinH * 0.49, cabinZ + cabinLen * 0.02);
      roofCap.castShadow = true;
      bodyGroup.add(roofCap);
    } else {
      // Utility / Bus / Van panoramic front & side windows
      const frontGlass = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.86, H * 0.34, 0.08),
        glassMaterial
      );
      frontGlass.position.set(0, groundClear + H * 0.68, -L * 0.47);
      bodyGroup.add(frontGlass);

      const sideGlass = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.96, H * 0.3, L * 0.74),
        glassMaterial
      );
      sideGlass.position.set(0, groundClear + H * 0.68, 0.1);
      bodyGroup.add(sideGlass);
    }

    // 4) Aerodynamic Details: Front Splitter, Grille, Side Skirts, Rear Diffuser, Exhausts
    const splitter = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.96, 0.07, 0.42),
      carbonMaterial
    );
    splitter.position.set(0, groundClear + 0.03, -L * 0.47);
    bodyGroup.add(splitter);

    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.58, H * 0.2, 0.08),
      trimMaterial
    );
    grille.position.set(0, groundClear + H * 0.24, -L * 0.495);
    bodyGroup.add(grille);

    const skirtL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, L * 0.52), carbonMaterial);
    skirtL.position.set(-W * 0.48, groundClear + 0.04, 0);
    const skirtR = skirtL.clone();
    skirtR.position.x = W * 0.48;
    bodyGroup.add(skirtL, skirtR);

    const diffuser = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.9, 0.2, 0.3),
      carbonMaterial
    );
    diffuser.position.set(0, groundClear + 0.1, L * 0.475);
    bodyGroup.add(diffuser);

    // Sculpted Rear Bumper Vent Fascia & Vertical Aero Diffuser Strakes
    const rearVent = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.84, H * 0.2, 0.07),
      trimMaterial
    );
    rearVent.position.set(0, groundClear + H * 0.3, L * 0.495);
    bodyGroup.add(rearVent);

    const strakeGeo = new THREE.BoxGeometry(0.035, 0.18, 0.34);
    for (const sx of [-W * 0.32, -W * 0.16, W * 0.16, W * 0.32]) {
      const strake = new THREE.Mesh(strakeGeo, carbonMaterial);
      strake.position.set(sx, groundClear + 0.1, L * 0.485);
      bodyGroup.add(strake);
    }

    // Rear Engine Deck Glass / Louvers on Hypercars & Supercars
    if (spec.archetype === 'hypercar' || spec.archetype === 'supercar') {
      const louverBase = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.56, 0.06, L * 0.24),
        trimMaterial
      );
      louverBase.position.set(0, groundClear + H * 0.68, L * 0.25);
      louverBase.rotation.x = 0.26;
      bodyGroup.add(louverBase);

      for (let lv = 0; lv < 4; lv++) {
        const slat = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.52, 0.03, 0.09),
          carbonMaterial
        );
        slat.position.set(0, groundClear + H * 0.72 - lv * 0.045, L * 0.18 + lv * 0.17);
        slat.rotation.x = 0.35;
        bodyGroup.add(slat);
      }
    }

    // Side Mirrors
    const mirrorGeo = new THREE.BoxGeometry(0.18, 0.09, 0.14);
    const mirrorL = new THREE.Mesh(mirrorGeo, paintMaterial);
    mirrorL.position.set(-W * 0.52, groundClear + H * 0.58, -L * 0.12);
    const mirrorR = mirrorL.clone();
    mirrorR.position.x = W * 0.52;
    bodyGroup.add(mirrorL, mirrorR);

    // GT Rear Wing / Spoiler
    if (spec.hasWing) {
      const wingY = groundClear + H * 0.78;
      const wingZ = L * 0.44;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(W * 0.94, 0.055, 0.26), carbonMaterial);
      blade.position.set(0, wingY, wingZ);
      blade.rotation.x = 0.08;
      blade.castShadow = true;

      const strutGeo = new THREE.BoxGeometry(0.05, H * 0.24, 0.14);
      const strutL = new THREE.Mesh(strutGeo, carbonMaterial);
      strutL.position.set(-W * 0.26, wingY - H * 0.12, wingZ);
      const strutR = strutL.clone();
      strutR.position.x = W * 0.26;

      const endplateGeo = new THREE.BoxGeometry(0.03, 0.16, 0.3);
      const endL = new THREE.Mesh(endplateGeo, paintMaterial);
      endL.position.set(-W * 0.47, wingY, wingZ);
      const endR = endL.clone();
      endR.position.x = W * 0.47;

      bodyGroup.add(blade, strutL, strutR, endL, endR);
    }

    // 5) Emissive Headlights, Taillights, Reverse Lights, Volumetric Cones & Nitro Flames
    const hlY = groundClear + H * 0.36;
    const hlZ = -L * 0.5 - 0.06;
    const hlGeo = new THREE.BoxGeometry(W * 0.25, 0.1, 0.12);
    const hlL = new THREE.Mesh(hlGeo, headlightMaterial);
    hlL.position.set(-W * 0.32, hlY, hlZ);
    const hlR = hlL.clone();
    hlR.position.x = W * 0.32;
    bodyGroup.add(hlL, hlR);

    // Front lower intake grille proud of beveled bumper
    const frontIntake = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.64, H * 0.17, 0.09),
      trimMaterial
    );
    frontIntake.position.set(0, groundClear + H * 0.18, hlZ - 0.01);
    bodyGroup.add(frontIntake);

    const tlY = groundClear + H * 0.44;
    const tlZ = L * 0.495;
    const tlGeo = new THREE.BoxGeometry(W * 0.26, 0.085, 0.07);
    const tlL = new THREE.Mesh(tlGeo, brakeLightMaterial);
    tlL.position.set(-W * 0.32, tlY, tlZ);
    const tlR = tlL.clone();
    tlR.position.x = W * 0.32;
    bodyGroup.add(tlL, tlR);

    // Sleek LED rear lightbar connector on hypercars/cybertruck
    if (spec.archetype === 'hypercar' || spec.archetype === 'cybertruck' || spec.archetype === 'supercar') {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.035, 0.06), brakeLightMaterial);
      bar.position.set(0, tlY, tlZ + 0.01);
      bodyGroup.add(bar);
    }

    const revGeo = new THREE.BoxGeometry(0.14, 0.06, 0.06);
    const revL = new THREE.Mesh(revGeo, reverseLightMaterial);
    revL.position.set(-W * 0.16, tlY - 0.08, tlZ);
    const revR = revL.clone();
    revR.position.x = W * 0.16;
    bodyGroup.add(revL, revR);

    // Exhaust Pipes & Nitro Flame Cones
    const nitroFlames: THREE.Mesh[] = [];
    const pipeOffsets = spec.powertrain === 'EV' ? [-0.28, 0.28] : [-0.32, 0.32];
    const pipeGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.2, 10);
    pipeGeo.rotateX(Math.PI / 2);
    const flameGeo = new THREE.ConeGeometry(0.095, 0.95, 10);
    flameGeo.rotateX(Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({
      color: spec.powertrain === 'EV' ? 0x22e8ff : 0x3bc4ff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    for (const px of pipeOffsets) {
      if (spec.powertrain !== 'EV') {
        const pipe = new THREE.Mesh(pipeGeo, rimMaterial);
        pipe.position.set(px, groundClear + 0.1, L * 0.5);
        bodyGroup.add(pipe);
      }
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(px, groundClear + 0.11, L * 0.5 + 0.52);
      flame.visible = false;
      bodyGroup.add(flame);
      nitroFlames.push(flame);
    }

    // Volumetric-style Headlight Cones (soft gradient fade, pitched onto road) + Real SpotLight
    const headlightCones: THREE.Mesh[] = [];
    const headlightSpots: THREE.SpotLight[] = [];
    const beamCanvas = document.createElement('canvas');
    beamCanvas.width = 64;
    beamCanvas.height = 128;
    const bCtx = beamCanvas.getContext('2d')!;
    const bGrad = bCtx.createLinearGradient(0, 0, 0, 128);
    bGrad.addColorStop(0.0, 'rgba(230, 245, 255, 0.45)');
    bGrad.addColorStop(0.35, 'rgba(200, 232, 255, 0.18)');
    bGrad.addColorStop(0.8, 'rgba(180, 220, 255, 0.04)');
    bGrad.addColorStop(1.0, 'rgba(180, 220, 255, 0.0)');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, 0, 64, 128);
    const beamTex = new THREE.CanvasTexture(beamCanvas);

    const coneGeo = new THREE.ConeGeometry(1.45, 13.5, 18, 1, true);
    coneGeo.translate(0, -6.75, 0);
    coneGeo.rotateX(Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    for (const side of [-1, 1]) {
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(side * W * 0.33, hlY - 0.04, hlZ - 0.08);
      cone.rotation.x = -0.065;
      cone.visible = false;
      bodyGroup.add(cone);
      headlightCones.push(cone);
    }

    if (withSpotlights) {
      const spot = new THREE.SpotLight(0xeef6ff, 0, 62, Math.PI * 0.27, 0.55, 1.3);
      spot.position.set(0, hlY + 0.1, hlZ - 0.15);
      const target = new THREE.Object3D();
      target.position.set(0, 0.2, -26);
      bodyGroup.add(spot);
      bodyGroup.add(target);
      spot.target = target;
      headlightSpots.push(spot);
    }

    // 6) Working Emergency Lightbars (Police / Ambulance) or Taxi Sign
    let emergencyLights: CarVisualRig['emergencyLights'];
    if (spec.hasLightbar) {
      const redMat = new THREE.MeshStandardMaterial({
        color: 0xff1e2d,
        emissive: new THREE.Color(0xff1e2d),
        emissiveIntensity: 2.2
      });
      const blueMat = new THREE.MeshStandardMaterial({
        color: 0x1e78ff,
        emissive: new THREE.Color(0x1e78ff),
        emissiveIntensity: 2.2
      });
      const barY = groundClear + H + 0.06;
      const barZ = spec.archetype === 'ambulance' ? -L * 0.25 : 0.0;
      const base = new THREE.Mesh(new THREE.BoxGeometry(W * 0.58, 0.06, 0.22), trimMaterial);
      base.position.set(0, barY, barZ);
      const redPod = new THREE.Mesh(new THREE.BoxGeometry(W * 0.25, 0.11, 0.2), redMat);
      redPod.position.set(-W * 0.15, barY + 0.05, barZ);
      const bluePod = new THREE.Mesh(new THREE.BoxGeometry(W * 0.25, 0.11, 0.2), blueMat);
      bluePod.position.set(W * 0.15, barY + 0.05, barZ);
      bodyGroup.add(base, redPod, bluePod);
      emergencyLights = { red: redMat, blue: blueMat };
    }

    if (spec.hasTaxiSign) {
      const taxiMat = new THREE.MeshStandardMaterial({
        color: 0xffe46b,
        emissive: new THREE.Color(0xffc824),
        emissiveIntensity: 1.5
      });
      const taxiSign = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.2), taxiMat);
      taxiSign.position.set(0, groundClear + H + 0.06, 0.0);
      bodyGroup.add(taxiSign);
    }

    // 7) First-Person Cockpit Interior (Dashboard Glow + Animated Steering Wheel)
    const cockpitGroup = new THREE.Group();
    const dashY = groundClear + H * 0.54;
    const dashZ = -L * 0.12;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.24, 0.44), trimMaterial);
    dash.position.set(0, dashY, dashZ);
    cockpitGroup.add(dash);

    const clusterMat = new THREE.MeshBasicMaterial({ color: 0x24d8ff });
    const clusterScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.11), clusterMat);
    clusterScreen.position.set(-W * 0.18, dashY + 0.08, dashZ + 0.225);
    cockpitGroup.add(clusterScreen);

    const steeringWheel = new THREE.Group();
    steeringWheel.position.set(-W * 0.18, dashY + 0.09, dashZ + 0.34);
    steeringWheel.rotation.x = -0.32;
    const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.02, 8, 22), trimMaterial);
    const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.02), rimMaterial);
    const swTopStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.045, 0.03),
      new THREE.MeshBasicMaterial({ color: 0xff3b2f })
    );
    swTopStripe.position.set(0, 0.155, 0);
    steeringWheel.add(swRim, swSpoke, swTopStripe);
    cockpitGroup.add(steeringWheel);
    bodyGroup.add(cockpitGroup);

    // 8) 4 Independent Detailed Wheel Assemblies (Tire + Multi-Spoke Rim + Brake Rotor + Caliper)
    const wheelPivots: THREE.Group[] = [];
    const wheelSpins: THREE.Group[] = [];
    const trackX = W * 0.47;
    const frontZ = -L * 0.31;
    const rearZ = L * 0.31;
    const wheelWidth = Math.max(0.24, R * 0.72);

    const tireGeo = new THREE.CylinderGeometry(R, R, wheelWidth, 24);
    tireGeo.rotateZ(Math.PI / 2);

    const rimBarrelGeo = new THREE.CylinderGeometry(R * 0.68, R * 0.68, wheelWidth * 0.88, 18);
    rimBarrelGeo.rotateZ(Math.PI / 2);

    const rotorGeo = new THREE.CylinderGeometry(R * 0.52, R * 0.52, 0.04, 16);
    rotorGeo.rotateZ(Math.PI / 2);
    const rotorMat = new THREE.MeshStandardMaterial({
      color: 0x8f97a3,
      metalness: 0.85,
      roughness: 0.35
    });

    const caliperMat = new THREE.MeshStandardMaterial({
      color: spec.category === 'hypercar' ? 0xe5242e : 0xf0a818,
      metalness: 0.45,
      roughness: 0.3
    });

    const spokeGeo = new THREE.BoxGeometry(wheelWidth * 0.92, R * 1.24, 0.045);

    const wheelCoords: Array<[number, number]> = [
      [-trackX, frontZ], // FL
      [trackX, frontZ], // FR
      [-trackX, rearZ], // RL
      [trackX, rearZ] // RR
    ];

    for (let i = 0; i < 4; i++) {
      const [wx, wz] = wheelCoords[i];
      const pivot = new THREE.Group();
      pivot.position.set(wx, R, wz);

      // Static brake caliper attached to pivot (doesn't spin with tire)
      const caliper = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, R * 0.42, R * 0.28),
        caliperMat
      );
      caliper.position.set(wx < 0 ? 0.04 : -0.04, R * 0.14, -R * 0.25);
      pivot.add(caliper);

      const spin = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMaterial);
      tire.castShadow = true;
      tire.receiveShadow = true;

      const rimBarrel = new THREE.Mesh(rimBarrelGeo, rimMaterial);
      const rotor = new THREE.Mesh(rotorGeo, rotorMat);

      spin.add(tire, rimBarrel, rotor);

      // 5 radial spokes
      for (let s = 0; s < 5; s++) {
        const spoke = new THREE.Mesh(spokeGeo, rimMaterial);
        spoke.rotation.x = (s / 5) * Math.PI;
        spin.add(spoke);
      }

      pivot.add(spin);
      root.add(pivot);
      wheelPivots.push(pivot);
      wheelSpins.push(spin);
    }

    return {
      root,
      bodyGroup,
      paintMaterial,
      rimMaterial,
      brakeLightMaterial,
      reverseLightMaterial,
      headlightMaterial,
      headlightCones,
      headlightSpots,
      nitroFlames,
      steeringWheel,
      wheelPivots,
      wheelSpins,
      emergencyLights,
      spec
    };
  }

  public static applyPaintFinish(
    mat: THREE.MeshPhysicalMaterial,
    hex: string,
    finish: PaintFinish
  ): void {
    mat.color.set(hex);
    if (finish === 'metallic') {
      mat.metalness = 0.72;
      mat.roughness = 0.2;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.07;
      mat.iridescence = 0.0;
      mat.envMapIntensity = 1.65;
    } else if (finish === 'matte') {
      mat.metalness = 0.28;
      mat.roughness = 0.62;
      mat.clearcoat = 0.12;
      mat.clearcoatRoughness = 0.45;
      mat.iridescence = 0.0;
      mat.envMapIntensity = 0.85;
    } else {
      // Pearlescent
      mat.metalness = 0.62;
      mat.roughness = 0.16;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.05;
      mat.iridescence = 0.85;
      mat.iridescenceIOR = 1.45;
      mat.envMapIntensity = 1.85;
    }
    mat.needsUpdate = true;
  }

  private static getBodyProfile(
    archetype: CarSpec['archetype'],
    L: number,
    H: number,
    gc: number
  ): Array<[number, number]> {
    const hL = L * 0.5;
    const b = 0; // relative to groundClear
    const top = H - gc;

    switch (archetype) {
      case 'hypercar':
        return [
          [-hL, b + 0.04],
          [-hL * 0.94, b + top * 0.34],
          [-hL * 0.55, b + top * 0.52],
          [-hL * 0.18, b + top * 0.96],
          [hL * 0.32, b + top * 0.95],
          [hL * 0.76, b + top * 0.62],
          [hL, b + top * 0.52],
          [hL * 0.97, b + 0.06]
        ];
      case 'supercar':
        return [
          [-hL, b + 0.05],
          [-hL * 0.95, b + top * 0.38],
          [-hL * 0.48, b + top * 0.56],
          [-hL * 0.14, b + top * 0.96],
          [hL * 0.36, b + top * 0.95],
          [hL * 0.84, b + top * 0.6],
          [hL, b + top * 0.48],
          [hL * 0.97, b + 0.06]
        ];
      case 'cybertruck':
        return [
          [-hL, b + 0.08],
          [-hL * 0.96, b + top * 0.48],
          [-hL * 0.06, b + top * 1.0],
          [hL * 0.98, b + top * 0.62],
          [hL, b + 0.12]
        ];
      case 'suv':
        return [
          [-hL, b + 0.06],
          [-hL * 0.98, b + top * 0.52],
          [-hL * 0.48, b + top * 0.56],
          [-hL * 0.28, b + top * 0.98],
          [hL * 0.86, b + top * 0.97],
          [hL, b + top * 0.56],
          [hL * 0.98, b + 0.06]
        ];
      case 'pickup':
        return [
          [-hL, b + 0.08],
          [-hL * 0.98, b + top * 0.52],
          [-hL * 0.44, b + top * 0.56],
          [-hL * 0.26, b + top * 0.98],
          [hL * 0.26, b + top * 0.98],
          [hL * 0.32, b + top * 0.55],
          [hL, b + top * 0.55],
          [hL * 0.98, b + 0.08]
        ];
      case 'bus':
      case 'ambulance':
      case 'van':
        return [
          [-hL, b + 0.08],
          [-hL * 0.98, b + top * 0.88],
          [-hL * 0.88, b + top],
          [hL * 0.96, b + top],
          [hL, b + top * 0.85],
          [hL, b + 0.08]
        ];
      case 'muscle':
      case 'luxury':
      case 'police':
      case 'taxi':
        return [
          [-hL, b + 0.05],
          [-hL * 0.98, b + top * 0.46],
          [-hL * 0.4, b + top * 0.56],
          [-hL * 0.18, b + top * 0.96],
          [hL * 0.42, b + top * 0.95],
          [hL * 0.72, b + top * 0.58],
          [hL, b + top * 0.54],
          [hL * 0.98, b + 0.05]
        ];
      default:
        // coupe / JDM
        return [
          [-hL, b + 0.05],
          [-hL * 0.96, b + top * 0.42],
          [-hL * 0.44, b + top * 0.55],
          [-hL * 0.16, b + top * 0.96],
          [hL * 0.36, b + top * 0.94],
          [hL * 0.76, b + top * 0.58],
          [hL, b + top * 0.52],
          [hL * 0.97, b + 0.05]
        ];
    }
  }
}
