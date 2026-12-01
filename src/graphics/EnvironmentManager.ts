import * as THREE from 'three';
import type { WeatherPreset } from '../core/EventBus';

export interface WeatherLightingHooks {
  roadMaterials: THREE.MeshStandardMaterial[];
  buildingFacadeMaterials: THREE.MeshStandardMaterial[];
  neonMaterials: THREE.MeshStandardMaterial[];
  streetLampBulbMaterial: THREE.MeshBasicMaterial | null;
  streetLampPoolLights: THREE.PointLight[];
  dryRoughnessMap: THREE.Texture;
  wetRoughnessMap: THREE.Texture;
}

export class EnvironmentManager {
  public currentWeather: WeatherPreset = 'daylight';
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uGroundColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSunPower: { value: number };
    uCloudIntensity: { value: number };
    uNightFactor: { value: number };
  };

  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly envMaps = new Map<WeatherPreset, THREE.Texture>();
  private hooks: WeatherLightingHooks | null = null;
  private readonly sunOffset = new THREE.Vector3(62, 85, 48);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer
  ) {
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.sunLight = new THREE.DirectionalLight(0xfff6e5, 3.0);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 230;
    const frustum = 52;
    this.sunLight.shadow.camera.left = -frustum;
    this.sunLight.shadow.camera.right = frustum;
    this.sunLight.shadow.camera.top = frustum;
    this.sunLight.shadow.camera.bottom = -frustum;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x8ec5ff, 0x3b424d, 0.85);
    this.scene.add(this.hemiLight);

    // Atmospheric Sky Dome Shader
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color('#1d5db0') },
      uHorizonColor: { value: new THREE.Color('#b6dcfa') },
      uGroundColor: { value: new THREE.Color('#475464') },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.35).normalize() },
      uSunColor: { value: new THREE.Color('#fff5dc') },
      uSunPower: { value: 96.0 },
      uCloudIntensity: { value: 0.4 },
      uNightFactor: { value: 0.0 }
    };

    const skyGeo = new THREE.SphereGeometry(680, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunPower;
        uniform float uCloudIntensity;
        uniform float uNightFactor;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 col = mix(uHorizonColor, uTopColor, pow(max(h, 0.0), 0.55));
          if (h < 0.0) {
            col = mix(uHorizonColor, uGroundColor, min(1.0, -h * 4.0));
          }

          // Soft procedural cloud streaks
          if (h > 0.03 && uCloudIntensity > 0.01) {
            vec2 uv = dir.xz / (h + 0.18) * 1.4;
            float c = noise(uv * 2.2) * 0.65 + noise(uv * 5.0) * 0.35;
            float cloudMask = smoothstep(0.52, 0.85, c) * smoothstep(0.03, 0.25, h) * uCloudIntensity;
            vec3 cloudCol = mix(vec3(0.95, 0.97, 1.0), uSunColor, 0.35);
            col = mix(col, cloudCol, cloudMask * 0.65);
          }

          // Sun/Moon halo & disk
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunDot, uSunPower) * (1.4 - uNightFactor * 0.95);
          col += uSunColor * pow(sunDot, 10.0) * (0.28 - uNightFactor * 0.2);

          // Subtle urban horizon glow at night
          if (uNightFactor > 0.5) {
            float horizonGlow = exp(-abs(h) * 8.0);
            col += vec3(0.07, 0.12, 0.22) * horizonGlow;
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.frustumCulled = false;
    this.scene.add(this.skyMesh);

    this.bakeAllEnvironmentMaps();
    this.setWeather('daylight');
  }

  public registerWorldHooks(hooks: WeatherLightingHooks): void {
    this.hooks = hooks;
    this.applyWorldMaterialWeather(this.currentWeather);
  }

  private bakeAllEnvironmentMaps(): void {
    this.envMaps.set('daylight', this.createProceduralPMREM('#1d65c2', '#b8defc', '#4a5562', '#fff7e0', 0.32, false));
    this.envMaps.set('sunset', this.createProceduralPMREM('#222a52', '#ff8b4a', '#2c242c', '#ffd180', 0.14, false));
    this.envMaps.set('rainy_night', this.createProceduralPMREM('#040814', '#162847', '#080b12', '#64b8ff', 0.2, true));
  }

  private createProceduralPMREM(
    topHex: string,
    horizonHex: string,
    groundHex: string,
    sunHex: string,
    sunElev: number,
    withCityLights: boolean
  ): THREE.Texture {
    const w = 512;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, topHex);
    grad.addColorStop(0.46, horizonHex);
    grad.addColorStop(0.52, groundHex);
    grad.addColorStop(1.0, groundHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Bright specular sky studio strip for sharp clearcoat car reflections
    const sunX = w * 0.68;
    const sunY = h * (0.5 - sunElev);
    const sunGrad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 72);
    sunGrad.addColorStop(0, sunHex);
    sunGrad.addColorStop(0.35, sunHex + 'aa');
    sunGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, w, h);

    // Soft overhead reflection panels so curved car bodywork gleams naturally
    ctx.fillStyle = withCityLights ? 'rgba(65, 130, 220, 0.25)' : 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(w * 0.1, h * 0.14, w * 0.8, h * 0.08);

    if (withCityLights) {
      const neonPalette = ['#00e5ff', '#ff9436', '#ff3b77', '#ffffff', '#6eb8ff'];
      for (let i = 0; i < 42; i++) {
        const lx = (i * 19.7) % w;
        const ly = h * 0.44 + ((i * 7) % 14);
        ctx.fillStyle = neonPalette[i % neonPalette.length];
        ctx.fillRect(lx, ly, 6, 10);
      }
    }

    const eqTex = new THREE.CanvasTexture(canvas);
    eqTex.mapping = THREE.EquirectangularReflectionMapping;
    eqTex.colorSpace = THREE.SRGBColorSpace;
    const pmrem = this.pmremGenerator.fromEquirectangular(eqTex).texture;
    eqTex.dispose();
    return pmrem;
  }

  public setWeather(preset: WeatherPreset): void {
    this.currentWeather = preset;
    const envTex = this.envMaps.get(preset);
    if (envTex) {
      this.scene.environment = envTex;
    }

    if (preset === 'daylight') {
      this.sunOffset.set(58, 86, 46);
      this.sunLight.color.set('#fff7e8');
      this.sunLight.intensity = 2.95;
      this.hemiLight.color.set('#96ccff');
      this.hemiLight.groundColor.set('#4c525a');
      this.hemiLight.intensity = 0.95;
      this.scene.fog = new THREE.FogExp2('#b5d5f0', 0.0021);
      this.renderer.toneMappingExposure = 1.08;

      this.skyUniforms.uTopColor.value.set('#1a5fb4');
      this.skyUniforms.uHorizonColor.value.set('#bfe0fa');
      this.skyUniforms.uGroundColor.value.set('#55606e');
      this.skyUniforms.uSunColor.value.set('#fff5da');
      this.skyUniforms.uSunPower.value = 110;
      this.skyUniforms.uCloudIntensity.value = 0.45;
      this.skyUniforms.uNightFactor.value = 0.0;
    } else if (preset === 'sunset') {
      this.sunOffset.set(-92, 24, 52);
      this.sunLight.color.set('#ff964f');
      this.sunLight.intensity = 3.2;
      this.hemiLight.color.set('#ffad75');
      this.hemiLight.groundColor.set('#2c2838');
      this.hemiLight.intensity = 0.85;
      this.scene.fog = new THREE.FogExp2('#c97a5b', 0.0028);
      this.renderer.toneMappingExposure = 1.12;

      this.skyUniforms.uTopColor.value.set('#1f2854');
      this.skyUniforms.uHorizonColor.value.set('#ff8f4c');
      this.skyUniforms.uGroundColor.value.set('#2a222b');
      this.skyUniforms.uSunColor.value.set('#ffd288');
      this.skyUniforms.uSunPower.value = 64;
      this.skyUniforms.uCloudIntensity.value = 0.52;
      this.skyUniforms.uNightFactor.value = 0.15;
    } else {
      // Rainy Night
      this.sunOffset.set(-45, 72, -55);
      this.sunLight.color.set('#5c89cc');
      this.sunLight.intensity = 0.72;
      this.hemiLight.color.set('#274370');
      this.hemiLight.groundColor.set('#111622');
      this.hemiLight.intensity = 0.65;
      this.scene.fog = new THREE.FogExp2('#09101f', 0.0046);
      this.renderer.toneMappingExposure = 1.18;

      this.skyUniforms.uTopColor.value.set('#040814');
      this.skyUniforms.uHorizonColor.value.set('#142542');
      this.skyUniforms.uGroundColor.value.set('#070b14');
      this.skyUniforms.uSunColor.value.set('#8ab8ff');
      this.skyUniforms.uSunPower.value = 180;
      this.skyUniforms.uCloudIntensity.value = 0.2;
      this.skyUniforms.uNightFactor.value = 1.0;
    }

    this.skyUniforms.uSunDir.value.copy(this.sunOffset).normalize();
    this.applyWorldMaterialWeather(preset);
  }

  private applyWorldMaterialWeather(preset: WeatherPreset): void {
    if (!this.hooks) return;
    const isNight = preset === 'rainy_night';
    const isSunset = preset === 'sunset';

    for (const mat of this.hooks.roadMaterials) {
      mat.roughnessMap = isNight ? this.hooks.wetRoughnessMap : this.hooks.dryRoughnessMap;
      mat.roughness = isNight ? 0.56 : 0.92;
      mat.metalness = isNight ? 0.26 : 0.06;
      mat.normalScale.set(isNight ? 0.16 : 0.7, isNight ? 0.16 : 0.7);
      mat.envMapIntensity = isNight ? 2.1 : isSunset ? 1.0 : 0.65;
      mat.color.set(isNight ? '#8c99ad' : '#d2d6dc');
      mat.needsUpdate = true;
    }

    for (const mat of this.hooks.buildingFacadeMaterials) {
      mat.emissiveIntensity = isNight ? 1.45 : isSunset ? 0.42 : 0.0;
      mat.envMapIntensity = isNight ? 1.3 : 1.15;
    }

    for (const mat of this.hooks.neonMaterials) {
      mat.emissiveIntensity = isNight ? 2.2 : isSunset ? 1.15 : 0.45;
    }

    if (this.hooks.streetLampBulbMaterial) {
      this.hooks.streetLampBulbMaterial.color.set(
        isNight ? '#ffdf9e' : isSunset ? '#ffcf86' : '#aeb6c2'
      );
    }

    for (const pl of this.hooks.streetLampPoolLights) {
      pl.intensity = isNight ? 14 : isSunset ? 5 : 0;
    }
  }

  public setShadowQuality(mapSize: number): void {
    if (this.sunLight.shadow.mapSize.x === mapSize) return;
    this.sunLight.shadow.mapSize.set(mapSize, mapSize);
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  public updateTarget(focusPos: THREE.Vector3): void {
    // Snap shadow camera to texel-sized steps to eliminate shadow shimmer
    const snap = 1.5;
    const sx = Math.round(focusPos.x / snap) * snap;
    const sz = Math.round(focusPos.z / snap) * snap;
    this.sunLight.target.position.set(sx, focusPos.y, sz);
    this.sunLight.position.set(
      sx + this.sunOffset.x,
      focusPos.y + this.sunOffset.y,
      sz + this.sunOffset.z
    );
    this.skyMesh.position.set(focusPos.x, 0, focusPos.z);

    if (this.hooks && this.hooks.streetLampPoolLights.length > 0 && this.currentWeather !== 'daylight') {
      const lamp = this.hooks.streetLampPoolLights[0];
      const snapZ = Math.round(focusPos.z / 40) * 40;
      lamp.position.set(focusPos.x + 6, 7.5, snapZ - 12);
    }
  }

  public getEnvironmentMap(preset?: WeatherPreset): THREE.Texture | null {
    return this.envMaps.get(preset ?? this.currentWeather) ?? null;
  }

  public dispose(): void {
    this.pmremGenerator.dispose();
    for (const tex of this.envMaps.values()) {
      tex.dispose();
    }
  }
}
