# Apex Horizon

**Ultra-Realistic Mobile-First 3D Open-World Driving Game** built with **Vite + TypeScript + Three.js (WebGL2) + Rapier3D (`@dimforge/rapier3d-compat`)**.

Engineered primarily for **horizontal (landscape) phone gameplay** (`915x412` baseline) with ergonomic multi-touch controls, full desktop keyboard support, 32 drivable vehicles, a 3D spinning showroom garage, dynamic Daylight / Golden Hour Sunset / Rainy Night weather, living AI traffic & sidewalk NPCs, procedural Web Audio synthesis, and an automatic IndexedDB + jsDelivr GitHub CDN asset streaming pipeline.

## Quick Start

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Controls
- **Mobile Landscape (Multi-Touch):**
  - Left thumb: Switchable Virtual Steering Wheel, Left/Right Pressure Arrows, or Gyroscope Tilt Steering.
  - Right thumb: Translucent Gas & Brake/Reverse pedals, Drift Handbrake (`DRIFT`), and Nitro Boost (`NOS`) with charge ring.
- **Desktop Keyboard:**
  - `W/A/S/D` or Arrow Keys — Drive & Steer
  - `Space` — Drift Handbrake
  - `Shift` — Nitro Boost
  - `C` — Cycle Camera (Chase / Hood / Cockpit / 360° Orbit)
  - `G` — Open / Close 3D Garage Showroom
  - `T` — Cycle Weather & Time-of-Day (Daylight / Golden Hour Sunset / Rainy Night)
  - `R` — Reset Vehicle to Road

## Connecting External `.glb` / `.ktx2` / `.hdr` Assets via GitHub CDN
1. Upload Draco-compressed `.glb` car models, `.ktx2` textures, and `.hdr` environment maps matching the paths in `public/manifest.json` to a public GitHub repository.
2. Update `cdnBaseUrl` in `public/manifest.json` to `https://cdn.jsdelivr.net/gh/<USER>/<REPO>@main/` and bump `version` to invalidate returning players' IndexedDB caches.
3. Until external assets are hosted, the game automatically runs with built-in multi-part clearcoat PBR cars, procedural HDRI reflections, and normal-mapped city environments with zero 404 errors.
