# Apex Horizon — Architecture & Technical Plan

## 1. Project Overview
**Apex Horizon** is a locally runnable, photorealistic, mobile-first 3D open-world driving game engineered specifically for **horizontal (landscape) phone gameplay** (`915x412` baseline), built with **Vite + TypeScript + Three.js (WebGL2) + Rapier3D (`@dimforge/rapier3d-compat`)**.

The engine architecture adapts classic C++ 3D game engine patterns (inspired by `PardCode/CPP-3D-Game-Tutorial-Series`) — Entity-Component-System (ECS), normal-mapped PBR material pipelines, fixed-timestep simulation, and spatial collision geometry — cleanly into browser-native TypeScript and WebGL2 without any Windows/DirectX dependencies or backend game servers.

---

## 2. Modular Folder Architecture

```text
/
├── index.html                  # Viewport lock, landscape metadata, splash/HUD/garage shells
├── package.json                # Vite, TypeScript, Three.js, Rapier3D dependencies
├── tsconfig.json               # Strict TypeScript configuration
├── vite.config.ts              # Vite build & chunking config
├── PLAN.md                     # Architecture plan, manifest schema, mobile GPU budgets
├── STATE.md                    # Live milestone & verification tracker
├── public/
│   └── manifest.json           # Versioned 100 MB GitHub/jsDelivr CDN asset manifest & 32-car catalog
└── src/
    ├── main.ts                 # Entry point, orientation guard, asset bootstrap -> auto-launch
    ├── core/
    │   ├── ECS.ts              # Entity-Component-System (EntityId, ComponentStore, System)
    │   ├── EventBus.ts         # Typed decoupled pub/sub event bus
    │   ├── InputManager.ts     # Unified multi-touch (wheel/arrows/gyro) + keyboard controller
    │   └── GameEngine.ts       # Fixed-timestep (60 Hz) physics + interpolated render loop
    ├── assets/
    │   ├── IndexedDBStore.ts   # IndexedDB ('apex-horizon-assets-v1') + storage.persist()
    │   └── AssetManager.ts     # Streaming CDN downloader, fallback procedural bakery, GLB/KTX2/HDR hooks
    ├── graphics/
    │   ├── RendererPipeline.ts # WebGL2, ACESFilmicToneMapping, PCFSoftShadowMap, UnrealBloomPass, DPR scaling
    │   ├── ProceduralTextures.ts # Offscreen canvas PBR maps (albedo, Sobel normal, roughness, emissive)
    │   ├── EnvironmentManager.ts # Procedural HDR sky dome, PMREM reflections, Daylight/Sunset/Rainy Night
    │   └── ParticleSystem.ts   # Tire drift smoke, road skid marks, nitro exhaust flames, rain streaks
    ├── physics/
    │   ├── PhysicsWorld.ts     # Rapier3D WASM world, static colliders, raycast utilities
    │   └── VehiclePhysics.ts   # Dynamic chassis + 4-wheel raycast suspension, drift, EV/ICE drivetrain, nitro
    ├── vehicles/
    │   ├── CarCatalog.ts       # 32 drivable vehicles across Hypercar, Sports/JDM/Muscle, SUV/Utility classes
    │   ├── ProceduralCarBuilder.ts # Multi-part clearcoat PBR cars, interiors, spinning/steering wheels, lights
    │   ├── CameraController.ts # Chase (FOV boost), Hood, First-Person Cockpit, 360° Orbit cameras
    │   └── GarageManager.ts    # Dark showroom turntable, touch-drag orbit, paint/finish/rim customization
    ├── world/
    │   ├── CityLayout.ts       # Seamless multi-zone coordinates (Downtown, Suburbs, Highway, Bridge, Gas Station)
    │   ├── WorldBuilder.ts     # InstancedMesh & merged-geometry world generator + Rapier static colliders
    │   ├── TrafficSystem.ts    # 20+ AI traffic cars, multi-lane waypoints, traffic-light obedience, player avoidance
    │   └── PedestrianSystem.ts # Animated sidewalk NPCs (idle/walk/run) with player vehicle dodge AI
    ├── audio/
    │   └── AudioEngine.ts      # Procedural Web Audio synthesizer (V12/V8 exhaust, EV whine, tire screech, nitro, ambience)
    └── ui/
        ├── styles.css          # Landscape mobile-first automotive HUD, splash, garage, orientation lock CSS
        ├── SplashUI.ts         # Auto-download progress bar (XX.X MB / 100 MB, speed, active pack) & fade-out
        ├── DrivingHUD.ts       # Speedometer, curved RPM arc, gear, 2D canvas minimap, touch pedals/wheel/arrows
        └── GarageUI.ts         # 3D showroom overlay, 32-car switcher, stat bars, paint/rim pickers
```

---

## 3. Asset Manifest Schema (`public/manifest.json`)

```json
{
  "version": "1.0.0",
  "dbName": "apex-horizon-assets-v1",
  "cdnBaseUrl": "https://cdn.jsdelivr.net/gh/<USER>/<REPO>@main/",
  "totalSizeMB": 100.0,
  "packs": [
    {
      "id": "hdri-environments",
      "label": "HDRI Reflections & Sky Lighting",
      "sizeMB": 14.5,
      "files": [
        { "id": "hdri-daylight", "path": "hdri/daylight_2k.hdr", "type": "hdr", "sizeMB": 5.0 },
        { "id": "hdri-sunset", "path": "hdri/sunset_2k.hdr", "type": "hdr", "sizeMB": 4.8 },
        { "id": "hdri-night", "path": "hdri/rainy_night_2k.hdr", "type": "hdr", "sizeMB": 4.7 }
      ]
    },
    {
      "id": "pbr-world-textures",
      "label": "4K KTX2 PBR Road & City Textures",
      "sizeMB": 28.5,
      "files": []
    },
    {
      "id": "vehicles-hyper-super",
      "label": "Hypercar & Supercar Draco GLB Pack",
      "sizeMB": 29.0,
      "files": []
    },
    {
      "id": "vehicles-street-utility",
      "label": "JDM, Muscle, SUV & Utility GLB Pack",
      "sizeMB": 28.0,
      "files": []
    }
  ]
}
```

### Zero-Interaction Loading Contract
1. On boot, fetch `/manifest.json` and check IndexedDB `apex-horizon-assets-v1` metadata for matching `version`.
2. **Cache Hit:** Skip download immediately and boot straight into the 3D driving scene in `< 2.0s`.
3. **First Visit (Live CDN):** Stream each pack via `fetch()` + `ReadableStream`, updating `XX.X MB / 100.0 MB`, percentage, live throughput (`MB/s`), and active pack name; store `ArrayBuffer` blobs in IndexedDB (requesting `navigator.storage.persist()` with graceful quota fallback).
4. **First Visit (Placeholder `<USER>/<REPO>` or Offline Fallback):** Execute fast procedural PBR texture/HDRI/mesh synthesis pass with live progress readout, write cache stamp to IndexedDB, and launch seamlessly with console-grade procedural assets (zero 404 console errors).
5. **Instant Auto-Launch:** At exact `100%`, fade out splash overlay and activate the 3D world with zero required user clicks.

---

## 4. Mobile GPU Draw-Call & Polygon Budgets (60 FPS Target)

| Quality Preset | Max DPR | Shadow Map | Bloom Pass | Max Draw Calls | Active Triangle Budget |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Ultra** | `min(dpr, 2.0)` | `2048×2048` (PCFSoft) | Half-res `UnrealBloomPass` | `< 140` | `< 220k` tris |
| **High** (Default Mobile) | `min(dpr, 1.5)` | `1024×1024` (PCFSoft) | Half-res `UnrealBloomPass` | `< 120` | `< 160k` tris |
| **Medium** | `min(dpr, 1.0)` | `1024×1024` (PCF) | Disabled (emissive halo only) | `< 100` | `< 110k` tris |

### Optimization Rules
- **Instanced Rendering:** Trees, streetlamps, traffic lights, road barriers, suburban fences, and repeated architectural trims use `THREE.InstancedMesh`.
- **Tight Shadow Frustum:** Directional sun shadow frustum (`96m × 96m`) tracks player vehicle position snapped to texel increments for crisp shadows on car bodywork and nearby buildings without wasting mobile fill-rate.
- **Texture Efficiency:** Shared procedural normal/roughness/albedo `CanvasTexture` atlases with mipmaps and capped anisotropy (`4x`).
- **Zero Per-Frame Allocations:** Reusable `THREE.Vector3`, `THREE.Quaternion`, `THREE.Matrix4`, and `THREE.Object3D` scratch objects inside physics, AI traffic, pedestrian, and particle ticks.
