# Apex Horizon — Development & Verification State

## Milestone Checklist

- [x] **Phase 0: Planning & Disk State**
  - [x] Create `PLAN.md` (architecture, manifest schema, GPU budgets)
  - [x] Create `STATE.md` (milestone tracker)
- [x] **Phase 1: Project Scaffolding & Dependencies**
  - [x] `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`
  - [x] Install `three`, `@types/three`, `@dimforge/rapier3d-compat`, `vite`, `typescript`
  - [x] Create `public/manifest.json`
- [x] **Phase 2: Core ECS, Input & Asset Pipeline**
  - [x] `src/core/ECS.ts`, `src/core/EventBus.ts`, `src/core/InputManager.ts`
  - [x] `src/assets/IndexedDBStore.ts`, `src/assets/AssetManager.ts`
- [x] **Phase 3: Ultra-Realistic Graphics Pipeline**
  - [x] `src/graphics/ProceduralTextures.ts` (asphalt normal/roughness/puddles, skyscraper facades, house textures, neon signs)
  - [x] `src/graphics/EnvironmentManager.ts` (HDRI PMREM, Daylight / Golden Hour Sunset / Rainy Night)
  - [x] `src/graphics/RendererPipeline.ts` (ACESFilmic, tight player shadows, UnrealBloomPass, quality presets, dynamic DPR)
  - [x] `src/graphics/ParticleSystem.ts` (drift smoke, skid marks, nitro flames, rain streaks)
- [x] **Phase 4: Vehicles, Physics & 3D Garage**
  - [x] `src/vehicles/CarCatalog.ts` (32 vehicles across Hypercar, Sports/JDM/Muscle, SUV/Utility)
  - [x] `src/vehicles/ProceduralCarBuilder.ts` (clearcoat PBR meshes, wheels, cockpit, lights, GLB hook)
  - [x] `src/physics/PhysicsWorld.ts` & `src/physics/VehiclePhysics.ts` (Rapier3D 4-wheel raycast suspension, drift, nitro, EV/ICE)
  - [x] `src/vehicles/CameraController.ts` (Chase, Hood, Cockpit, 360° Orbit)
  - [x] `src/vehicles/GarageManager.ts` (3D showroom turntable, orbit, paint/finish/rim customization)
- [x] **Phase 5: Living Open-World City, Traffic & NPCs**
  - [x] `src/world/CityLayout.ts` & `src/world/WorldBuilder.ts` (Instanced Downtown, Suburbs, Coastal Highway, Suspension Bridge, Gas Station, Traffic Lights)
  - [x] `src/world/TrafficSystem.ts` (24 instanced AI traffic cars obeying lights & avoiding player)
  - [x] `src/world/PedestrianSystem.ts` (34 instanced animated sidewalk NPCs with dodge/sprint AI)
- [x] **Phase 6: Procedural Web Audio & Mobile Landscape UI**
  - [x] `src/audio/AudioEngine.ts` (V12/V8/I6/EV engine synth, tire screech, nitro, collision, ambience)
  - [x] `src/ui/styles.css`, `src/ui/SplashUI.ts`, `src/ui/DrivingHUD.ts`, `src/ui/GarageUI.ts`
  - [x] `src/core/GameEngine.ts` & `src/main.ts`
- [x] **Phase 7: Production Build & Headless Browser Verification**
  - [x] `npm run build` succeeds cleanly (`tsc --noEmit && vite build`, 3.87s, zero errors)
  - [x] Playwright verification (`915x412`, touch enabled, WebGL enabled): 0 console errors, 0 page errors, 0 WebGL warnings
  - [x] Auto-download completes to 100% and auto-launches without user clicks
  - [x] Visual inspection of all 5 screenshots: Splash, 3D Garage, Daylight Driving, Rainy Night Driving, Portrait Rotate Overlay
  - [x] Input drive test (throttle + steer + nitro -> vehicle moves smoothly, speedometer updates live, 4/4 wheels grounded)
  - [x] Visual polish fixes applied & re-verified green (instanced city/traffic/NPCs, volumetric headlight gradient beams, wet asphalt normal smoothing, front 3/4 garage lighting, instant CSS portrait guard)

## Current Status
All phases and mandatory browser verification checks PASSED cleanly.
