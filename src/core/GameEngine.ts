import * as THREE from 'three';
import { ECSWorld, defineComponent, type System } from './ECS';
import {
  EventBus,
  type CameraMode,
  type GameMode,
  type PaintFinish,
  type QualityPreset,
  type SteeringMode,
  type WeatherPreset
} from './EventBus';
import { InputManager } from './InputManager';
import { AssetManager } from '../assets/AssetManager';
import { ProceduralTextures } from '../graphics/ProceduralTextures';
import { EnvironmentManager } from '../graphics/EnvironmentManager';
import { RendererPipeline } from '../graphics/RendererPipeline';
import { ParticleSystem } from '../graphics/ParticleSystem';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { VehiclePhysics } from '../physics/VehiclePhysics';
import { CAR_CATALOG, getCarSpecById, type CarSpec } from '../vehicles/CarCatalog';
import { ProceduralCarBuilder, type CarVisualRig } from '../vehicles/ProceduralCarBuilder';
import { CameraController } from '../vehicles/CameraController';
import { GarageManager } from '../vehicles/GarageManager';
import { TrafficLightController } from '../world/CityLayout';
import { WorldBuilder } from '../world/WorldBuilder';
import { TrafficSystem } from '../world/TrafficSystem';
import { PedestrianSystem } from '../world/PedestrianSystem';
import { AudioEngine } from '../audio/AudioEngine';
import { SplashUI } from '../ui/SplashUI';
import { DrivingHUD } from '../ui/DrivingHUD';
import { GarageUI } from '../ui/GarageUI';

// ECS Component definitions
interface TransformComp {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

const TransformComponent = defineComponent<TransformComp>('Transform');
const PlayerTagComponent = defineComponent<{ active: boolean }>('PlayerTag');

const WEATHER_ORDER: WeatherPreset[] = ['daylight', 'sunset', 'rainy_night'];
const CAMERA_ORDER: CameraMode[] = ['chase', 'hood', 'cockpit', 'orbit'];
const STEER_ORDER: SteeringMode[] = ['wheel', 'arrows', 'gyro'];
const QUALITY_ORDER: QualityPreset[] = ['ultra', 'high', 'medium'];

export class GameEngine {
  private readonly bus = new EventBus();
  private readonly ecs = new ECSWorld();
  private readonly input: InputManager;
  private readonly assets = new AssetManager();
  private readonly audio = new AudioEngine();
  private readonly splashUI = new SplashUI();
  private readonly drivingHUD: DrivingHUD;
  private readonly garageUI: GarageUI;

  private readonly worldScene = new THREE.Scene();
  private readonly driveCamera: THREE.PerspectiveCamera;
  private readonly pipeline: RendererPipeline;
  private readonly textures = new ProceduralTextures();
  private readonly environment: EnvironmentManager;
  private readonly particles: ParticleSystem;
  private readonly physics = new PhysicsWorld();
  private readonly lights = new TrafficLightController();
  private readonly cameraController: CameraController;
  private readonly garage: GarageManager;

  private traffic!: TrafficSystem;
  private pedestrians!: PedestrianSystem;
  private worldBuilder!: WorldBuilder;
  private vehiclePhysics!: VehiclePhysics;
  private playerRig: CarVisualRig | null = null;
  private playerEntityId = 0;

  private mode: GameMode = 'loading';
  private weather: WeatherPreset = 'daylight';
  private cameraMode: CameraMode = 'chase';
  private steeringMode: SteeringMode = 'wheel';
  private quality: QualityPreset = 'high';
  private tcsEnabled = true;

  private selectedCar: CarSpec = CAR_CATALOG[0];
  private selectedPaint: string = CAR_CATALOG[0].defaultColor;
  private selectedFinish: PaintFinish = 'metallic';
  private selectedRim: string = CAR_CATALOG[0].defaultRimColor;

  // Fixed-timestep simulation loop state
  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private readonly fixedDt = 1 / 60;
  private frameTimeAvgMs = 16.6;
  private emergencyClock = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.input = new InputManager(this.bus);
    this.drivingHUD = new DrivingHUD(this.bus);
    this.garageUI = new GarageUI(this.bus);

    this.driveCamera = new THREE.PerspectiveCamera(
      58,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      0.15,
      900
    );

    this.pipeline = new RendererPipeline(canvas, this.worldScene, this.driveCamera);
    this.environment = new EnvironmentManager(this.worldScene, this.pipeline.renderer);
    if (this.pipeline.isSoftware()) {
      this.environment.setShadowQuality(512);
    }
    this.particles = new ParticleSystem(
      this.worldScene,
      this.textures.smokeTexture,
      this.textures.skidTexture
    );
    this.cameraController = new CameraController(this.driveCamera, canvas);
    this.garage = new GarageManager(canvas, this.pipeline.renderer);

    this.input.onFirstUserGesture(() => {
      this.audio.unlock();
    });

    this.bindEvents();
    window.addEventListener('resize', () => this.onResize());
  }

  public async start(): Promise<void> {
    this.input.bindTouchControls();

    // 1) Initialize Rapier3D Physics & Open-World City in parallel with Automatic 100 MB CDN/Cache Bootstrap
    const physicsReady = this.physics.init();
    const assetsReady = this.assets.initialize((progress) => {
      this.splashUI.update(progress);
    });

    await Promise.all([physicsReady, assetsReady]);

    // 2) Build Seamless Open-World City, AI Traffic & Sidewalk Pedestrians
    this.worldBuilder = new WorldBuilder(this.worldScene, this.textures, this.physics);
    const lightingHooks = this.worldBuilder.build();
    this.environment.registerWorldHooks(lightingHooks);

    this.traffic = new TrafficSystem(this.worldScene, 24);
    this.pedestrians = new PedestrianSystem(this.worldScene, 34);

    // 3) Spawn Player Vehicle & Register ECS Systems
    this.vehiclePhysics = new VehiclePhysics(this.physics, this.bus, this.selectedCar);
    this.vehiclePhysics.resetToRoad(new THREE.Vector3(4.0, 0.08, 42.0), 0);

    this.playerEntityId = this.ecs.createEntity();
    this.ecs.addComponent(this.playerEntityId, PlayerTagComponent, { active: true });
    this.ecs.addComponent(this.playerEntityId, TransformComponent, {
      position: this.vehiclePhysics.position,
      quaternion: this.vehiclePhysics.quaternion
    });

    await this.rebuildPlayerVisuals();
    this.garage.displayCar(
      this.selectedCar,
      this.selectedPaint,
      this.selectedFinish,
      this.selectedRim
    );
    this.audio.setEngineProfile(this.selectedCar.soundProfile);
    this.drivingHUD.setCarName(this.selectedCar.shortName);
    this.cameraController.snapToVehicle(this.vehiclePhysics);

    this.registerECSSystems();
    this.applyWeather('daylight');
    this.exposeTelemetryHook();

    // 4) Instant Auto-Launch at 100% — fade out splash and enter driving world automatically
    this.setMode('driving');
    this.splashUI.fadeOutAndHide();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private registerECSSystems(): void {
    const physicsSystem: System = {
      name: 'RapierVehiclePhysicsSystem',
      fixedUpdate: (dt) => {
        if (this.mode !== 'driving') return;
        const inputState = this.input.update(dt);
        this.vehiclePhysics.fixedUpdate(dt, inputState);
        this.physics.step(dt);
      }
    };

    const worldSimSystem: System = {
      name: 'LivingCitySimulationSystem',
      update: (dt) => {
        if (this.mode !== 'driving') return;
        this.lights.update(dt);
        this.worldBuilder.update(dt, this.lights);
        this.traffic.update(dt, this.vehiclePhysics.position, this.lights);
        this.pedestrians.update(dt, this.vehiclePhysics.position, this.vehiclePhysics.telemetry.speedKmh);
      }
    };

    const visualSyncSystem: System = {
      name: 'VehicleVisualAndFXSystem',
      update: (dt) => {
        if (this.mode === 'garage') {
          this.garage.update(dt);
          return;
        }
        if (this.mode !== 'driving' || !this.playerRig) return;

        const tel = this.vehiclePhysics.telemetry;
        const rig = this.playerRig;

        // Sync vehicle chassis transform
        rig.root.position.copy(this.vehiclePhysics.position);
        rig.root.quaternion.copy(this.vehiclePhysics.quaternion);

        // Animate 4 independent wheels (front steering + 4-wheel rotation + suspension travel)
        const wheelR = rig.spec.dimensions.wheelRadius;
        for (let i = 0; i < 4; i++) {
          const pivot = rig.wheelPivots[i];
          const spin = rig.wheelSpins[i];
          const comp = tel.wheelCompressions[i];
          pivot.position.y = wheelR + (comp - 0.35) * 0.16;
          if (i < 2) {
            pivot.rotation.y = tel.steerAngle;
          }
          spin.rotation.x = tel.wheelSpinAngle;
        }

        // Interior steering wheel animation (visible in Cockpit Cam)
        rig.steeringWheel.rotation.z = tel.steerAngle * 2.4;

        // Dynamic brake lights, reverse lights & nitro flames
        rig.brakeLightMaterial.emissiveIntensity = tel.isBraking
          ? 3.8
          : this.weather === 'rainy_night'
          ? 1.75
          : 0.9;
        rig.reverseLightMaterial.emissiveIntensity = tel.isReversing ? 3.2 : 0.0;

        for (const flame of rig.nitroFlames) {
          flame.visible = tel.nitroActive;
          if (tel.nitroActive) {
            const flicker = 0.8 + Math.random() * 0.55;
            flame.scale.set(0.85 + Math.random() * 0.25, 0.85 + Math.random() * 0.25, flicker);
          }
        }

        // Flashing Police / Ambulance emergency lightbars
        if (rig.emergencyLights) {
          this.emergencyClock += dt * 10;
          const phase = Math.sin(this.emergencyClock) > 0;
          rig.emergencyLights.red.emissiveIntensity = phase ? 3.6 : 0.15;
          rig.emergencyLights.blue.emissiveIntensity = phase ? 0.15 : 3.6;
        }

        // Drift tire smoke & persistent skid marks
        this.particles.emitDriftEffects(
          tel.rearWheelWorldPositions,
          tel.headingYaw,
          tel.driftIntensity,
          dt
        );
        this.particles.update(dt, this.driveCamera.position);

        // Update chase/hood/cockpit/orbit camera + tight player sun shadows
        this.cameraController.update(dt, this.vehiclePhysics);
        this.environment.updateTarget(this.vehiclePhysics.position);

        // Update HUD & Procedural Web Audio
        this.drivingHUD.update(
          dt,
          tel,
          this.vehiclePhysics.position.x,
          this.vehiclePhysics.position.z,
          this.traffic
        );
        this.audio.update(
          true,
          tel.rpmNorm,
          tel.speedKmh,
          this.input.state.throttle,
          tel.driftIntensity,
          tel.nitroActive
        );
      }
    };

    this.ecs.addSystem(physicsSystem);
    this.ecs.addSystem(worldSimSystem);
    this.ecs.addSystem(visualSyncSystem);
  }

  private async rebuildPlayerVisuals(): Promise<void> {
    if (this.playerRig) {
      this.worldScene.remove(this.playerRig.root);
    }

    // Build procedural high-detail PBR car rig (gives wheel/cockpit/light hooks)
    const rig = ProceduralCarBuilder.build(
      this.selectedCar,
      this.selectedPaint,
      this.selectedFinish,
      this.selectedRim,
      true
    );

    // Optional Draco .glb override from GitHub CDN / IndexedDB if present
    const glbScene = await this.assets.tryLoadCarGLB(this.selectedCar.id);
    if (glbScene) {
      rig.bodyGroup.visible = false;
      rig.root.add(glbScene);
    }

    this.playerRig = rig;
    this.worldScene.add(rig.root);
    this.applyHeadlightsForWeather(this.weather);
  }

  private bindEvents(): void {
    this.bus.on('mode:change', ({ mode }) => {
      if (mode === 'garage' && this.mode === 'garage') {
        this.setMode('driving');
      } else {
        this.setMode(mode);
      }
    });

    this.bus.on('weather:change', () => {
      const idx = (WEATHER_ORDER.indexOf(this.weather) + 1) % WEATHER_ORDER.length;
      this.applyWeather(WEATHER_ORDER[idx]);
    });

    this.bus.on('camera:change', () => {
      const idx = (CAMERA_ORDER.indexOf(this.cameraMode) + 1) % CAMERA_ORDER.length;
      this.cameraMode = CAMERA_ORDER[idx];
      this.cameraController.setMode(this.cameraMode);
      this.drivingHUD.setCameraLabel(this.cameraMode);
    });

    this.bus.on('steering:change', () => {
      const idx = (STEER_ORDER.indexOf(this.steeringMode) + 1) % STEER_ORDER.length;
      this.steeringMode = STEER_ORDER[idx];
      this.input.setSteeringMode(this.steeringMode);
      this.drivingHUD.setSteeringModeUI(this.steeringMode);
    });

    this.bus.on('quality:change', () => {
      const idx = (QUALITY_ORDER.indexOf(this.quality) + 1) % QUALITY_ORDER.length;
      this.quality = QUALITY_ORDER[idx];
      this.pipeline.setQuality(this.quality);
      this.environment.setShadowQuality(this.quality === 'ultra' ? 2048 : 1024);
      this.drivingHUD.setQualityLabel(this.quality);
    });

    this.bus.on('tcs:toggle', () => {
      this.tcsEnabled = !this.tcsEnabled;
      this.vehiclePhysics.tcsEnabled = this.tcsEnabled;
      this.drivingHUD.setAssistLabel(this.tcsEnabled);
    });

    this.bus.on('audio:toggle', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.drivingHUD.setAudioLabel(this.audio.muted);
    });

    this.bus.on('car:select', ({ carId }) => {
      const spec = getCarSpecById(carId);
      this.selectedCar = spec;
      this.selectedPaint = spec.defaultColor;
      this.selectedRim = spec.defaultRimColor;
      this.garage.displayCar(spec, this.selectedPaint, this.selectedFinish, this.selectedRim);
      this.vehiclePhysics.setCarSpec(spec, true);
      this.audio.setEngineProfile(spec.soundProfile);
      this.drivingHUD.setCarName(spec.shortName);
      void this.rebuildPlayerVisuals();
    });

    this.bus.on('car:paint', ({ color, finish }) => {
      this.selectedPaint = color;
      this.selectedFinish = finish;
      this.garage.updatePaint(color, finish);
      if (this.playerRig) {
        ProceduralCarBuilder.applyPaintFinish(this.playerRig.paintMaterial, color, finish);
      }
    });

    this.bus.on('car:rims', ({ color }) => {
      this.selectedRim = color;
      this.garage.updateRims(color);
      if (this.playerRig) {
        this.playerRig.rimMaterial.color.set(color);
      }
    });

    this.bus.on('vehicle:gearshift', () => {
      this.audio.triggerGearShiftPop();
    });

    this.bus.on('vehicle:collision', ({ intensity }) => {
      this.audio.triggerCollision(intensity);
    });

    this.bus.on('vehicle:reset', () => {
      this.vehiclePhysics.resetToRoad();
    });
  }

  private setMode(next: GameMode): void {
    this.mode = next;
    if (next === 'garage') {
      this.garage.setActive(true);
      this.drivingHUD.setVisible(false);
      this.garageUI.setVisible(true);
      this.pipeline.setActiveScene(this.garage.scene, this.garage.camera);
      this.audio.update(false, 0, 0, 0, 0, false);
    } else if (next === 'driving') {
      this.garage.setActive(false);
      this.garageUI.setVisible(false);
      this.drivingHUD.setVisible(true);
      this.pipeline.setActiveScene(this.worldScene, this.driveCamera);
      this.cameraController.snapToVehicle(this.vehiclePhysics);
    }
    this.onResize();
  }

  public applyWeather(preset: WeatherPreset): void {
    this.weather = preset;
    this.environment.setWeather(preset);
    this.pipeline.setWeatherBloom(preset);
    this.particles.setRainEnabled(preset === 'rainy_night');
    this.traffic?.setNightMode(preset === 'rainy_night');
    this.audio.setWeather(preset);
    this.drivingHUD.setWeatherLabel(preset);
    this.applyHeadlightsForWeather(preset);
  }

  private applyHeadlightsForWeather(preset: WeatherPreset): void {
    if (!this.playerRig) return;
    const isNight = preset === 'rainy_night';
    const isSunset = preset === 'sunset';

    this.playerRig.headlightMaterial.emissiveIntensity = isNight ? 3.5 : isSunset ? 2.1 : 1.3;
    for (const cone of this.playerRig.headlightCones) {
      cone.visible = isNight;
    }
    for (const spot of this.playerRig.headlightSpots) {
      spot.intensity = isNight ? 55 : isSunset ? 16 : 0;
    }
  }

  private onResize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.driveCamera.aspect = w / h;
    this.driveCamera.updateProjectionMatrix();
    this.garage.camera.aspect = w / h;
    this.garage.camera.updateProjectionMatrix();
    this.pipeline.resize(w, h);
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min(0.2, Math.max(0.001, (now - this.lastTime) / 1000));
    const realMs = Math.max(1, now - this.lastTime);
    this.lastTime = now;
    this.frameTimeAvgMs = this.frameTimeAvgMs * 0.9 + Math.min(60, realMs) * 0.1;
    this.pipeline.adaptPerformance(this.frameTimeAvgMs);

    this.accumulator += rawDt;
    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < 12) {
      this.ecs.fixedUpdate(this.fixedDt);
      this.accumulator -= this.fixedDt;
      steps++;
    }

    const alpha = this.accumulator / this.fixedDt;
    this.ecs.update(rawDt, alpha);
    this.pipeline.render();
  };

  private exposeTelemetryHook(): void {
    const api = {
      getState: () => ({
        mode: this.mode,
        weather: this.weather,
        cameraMode: this.cameraMode,
        carId: this.selectedCar.id,
        carCount: CAR_CATALOG.length,
        position: {
          x: Number(this.vehiclePhysics.position.x.toFixed(2)),
          y: Number(this.vehiclePhysics.position.y.toFixed(2)),
          z: Number(this.vehiclePhysics.position.z.toFixed(2))
        },
        speedKmh: Number(this.vehiclePhysics.telemetry.speedKmh.toFixed(1)),
        gear: this.vehiclePhysics.telemetry.gearLabel,
        groundedWheels: this.vehiclePhysics.telemetry.groundedWheels,
        nitroCharge: Number(this.vehiclePhysics.telemetry.nitroCharge.toFixed(2)),
        avgFrameMs: Number(this.frameTimeAvgMs.toFixed(2)),
        drawCalls: this.pipeline.getDrawCalls()
      })
    };
    (window as unknown as { __APEX_HORIZON__: typeof api }).__APEX_HORIZON__ = api;
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.ecs.dispose();
    this.environment.dispose();
  }
}
