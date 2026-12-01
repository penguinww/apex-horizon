import * as THREE from 'three';

export interface FacadeTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export interface NeonSignTexture {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  color: number;
}

export class ProceduralTextures {
  public readonly asphaltAlbedo: THREE.CanvasTexture;
  public readonly asphaltHighwayAlbedo: THREE.CanvasTexture;
  public readonly asphaltIntersectionAlbedo: THREE.CanvasTexture;
  public readonly asphaltNormal: THREE.CanvasTexture;
  public readonly asphaltRoughnessDry: THREE.CanvasTexture;
  public readonly asphaltRoughnessWet: THREE.CanvasTexture;

  public readonly sidewalkAlbedo: THREE.CanvasTexture;
  public readonly sidewalkNormal: THREE.CanvasTexture;
  public readonly grassAlbedo: THREE.CanvasTexture;
  public readonly waterNormal: THREE.CanvasTexture;
  public readonly roofShingleAlbedo: THREE.CanvasTexture;
  public readonly roofShingleNormal: THREE.CanvasTexture;
  public readonly smokeTexture: THREE.CanvasTexture;
  public readonly skidTexture: THREE.CanvasTexture;

  public readonly skyscraperFacades: FacadeTextureSet[] = [];
  public readonly neonSigns: NeonSignTexture[] = [];

  constructor() {
    this.asphaltAlbedo = this.createAsphaltAlbedo(false);
    this.asphaltHighwayAlbedo = this.createAsphaltAlbedo(true);
    this.asphaltIntersectionAlbedo = this.createIntersectionAlbedo();
    const { normal, roughDry, roughWet } = this.createAsphaltMaps();
    this.asphaltNormal = normal;
    this.asphaltRoughnessDry = roughDry;
    this.asphaltRoughnessWet = roughWet;

    const sw = this.createSidewalkTextures();
    this.sidewalkAlbedo = sw.albedo;
    this.sidewalkNormal = sw.normal;

    this.grassAlbedo = this.createGrassTexture();
    this.waterNormal = this.createWaterNormal();

    const roof = this.createRoofTextures();
    this.roofShingleAlbedo = roof.albedo;
    this.roofShingleNormal = roof.normal;

    this.smokeTexture = this.createSmokeTexture();
    this.skidTexture = this.createSkidTexture();

    // 3 architectural glass curtain-wall palettes
    this.skyscraperFacades.push(
      this.createSkyscraperFacade('#182a3c', '#2e4e6b', '#4d6f8c', '#ffe3a8', '#7cd6ff', 101),
      this.createSkyscraperFacade('#1f2229', '#3b404d', '#585f6e', '#ffd494', '#a8d8ff', 202),
      this.createSkyscraperFacade('#25201e', '#4f433b', '#75665a', '#ffddaa', '#99ccff', 303)
    );

    this.neonSigns.push(
      this.createNeonSign('APEX MOTORS', '#00e5ff', '#061524'),
      this.createNeonSign('HORIZON PLAZA', '#ff8c2b', '#211006'),
      this.createNeonSign('MIDNIGHT GT', '#ff2d6a', '#240612'),
      this.createNeonSign('NITRO LABS', '#38ff9c', '#052114')
    );
  }

  private hash(x: number, y: number, seed: number): number {
    const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return n - Math.floor(n);
  }

  private smoothNoise(x: number, y: number, seed: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = this.hash(ix, iy, seed);
    const b = this.hash(ix + 1, iy, seed);
    const c = this.hash(ix, iy + 1, seed);
    const d = this.hash(ix + 1, iy + 1, seed);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  private configureTexture(
    tex: THREE.CanvasTexture,
    srgb: boolean,
    repeatX = 1,
    repeatY = 1
  ): THREE.CanvasTexture {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private createAsphaltAlbedo(highway: boolean): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#25282e';
    ctx.fillRect(0, 0, size, size);

    // Aggregate mineral grit
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const grit = this.hash(x, y, 7) * 18 - 9;
        const macro = this.smoothNoise(x * 0.03, y * 0.03, 19) * 14 - 7;
        // Subtle darker worn tire tracks in lanes
        const u = x / size;
        const track1 = Math.exp(-Math.pow((u - 0.27) * 14, 2));
        const track2 = Math.exp(-Math.pow((u - 0.73) * 14, 2));
        const wear = (track1 + track2) * -8;
        const base = 40 + grit + macro + wear;
        d[idx] = Math.max(18, Math.min(82, base));
        d[idx + 1] = Math.max(19, Math.min(84, base + 1));
        d[idx + 2] = Math.max(22, Math.min(89, base + 4));
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Outer shoulder solid white lines
    ctx.fillStyle = 'rgba(235, 240, 246, 0.88)';
    ctx.fillRect(18, 0, 8, size);
    ctx.fillRect(size - 26, 0, 8, size);

    if (highway) {
      // Highway: crisp white dashed lane dividers + amber center barrier line
      ctx.fillStyle = 'rgba(245, 190, 52, 0.92)';
      ctx.fillRect(size * 0.5 - 6, 0, 4, size);
      ctx.fillRect(size * 0.5 + 2, 0, 4, size);

      ctx.fillStyle = 'rgba(238, 242, 248, 0.86)';
      for (let y = 24; y < size; y += 128) {
        ctx.fillRect(size * 0.25 - 3, y, 6, 66);
        ctx.fillRect(size * 0.75 - 3, y, 6, 66);
      }
    } else {
      // City avenue: double yellow center line + dashed inner lane dividers
      ctx.fillStyle = 'rgba(238, 182, 46, 0.92)';
      ctx.fillRect(size * 0.5 - 7, 0, 5, size);
      ctx.fillRect(size * 0.5 + 2, 0, 5, size);

      ctx.fillStyle = 'rgba(232, 236, 242, 0.78)';
      for (let y = 28; y < size; y += 128) {
        ctx.fillRect(size * 0.26 - 2, y, 5, 58);
        ctx.fillRect(size * 0.74 - 2, y, 5, 58);
      }
    }

    return this.configureTexture(new THREE.CanvasTexture(canvas), true, 1, 1);
  }

  private createIntersectionAlbedo(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#24272d';
    ctx.fillRect(0, 0, size, size);

    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const grit = this.hash(x, y, 13) * 16 - 8;
        const base = 39 + grit;
        d[idx] = base;
        d[idx + 1] = base + 1;
        d[idx + 2] = base + 3;
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Zebra crosswalk stripes on all 4 edges
    ctx.fillStyle = 'rgba(235, 239, 245, 0.84)';
    const stripeCount = 9;
    const margin = 52;
    const span = size - margin * 2;
    const step = span / stripeCount;

    for (let i = 0; i < stripeCount; i++) {
      const p = margin + i * step + 6;
      const w = step * 0.52;
      // Top & Bottom crosswalks
      ctx.fillRect(p, 16, w, 46);
      ctx.fillRect(p, size - 62, w, 46);
      // Left & Right crosswalks
      ctx.fillRect(16, p, 46, w);
      ctx.fillRect(size - 62, p, 46, w);
    }

    // Crisp stop bars
    ctx.fillRect(margin, 72, size * 0.5 - margin - 6, 8);
    ctx.fillRect(size * 0.5 + 6, size - 80, size * 0.5 - margin - 6, 8);

    return this.configureTexture(new THREE.CanvasTexture(canvas), true, 1, 1);
  }

  private createAsphaltMaps(): {
    normal: THREE.CanvasTexture;
    roughDry: THREE.CanvasTexture;
    roughWet: THREE.CanvasTexture;
  } {
    const size = 256;
    const height = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fine = this.hash(x, y, 41) * 0.55;
        const med = this.smoothNoise(x * 0.12, y * 0.12, 43) * 0.45;
        height[y * size + x] = fine + med;
      }
    }

    // Sobel Normal Map
    const normCanvas = document.createElement('canvas');
    normCanvas.width = size;
    normCanvas.height = size;
    const nCtx = normCanvas.getContext('2d')!;
    const nImg = nCtx.createImageData(size, size);

    const dryCanvas = document.createElement('canvas');
    dryCanvas.width = size;
    dryCanvas.height = size;
    const dCtx = dryCanvas.getContext('2d')!;
    const dImg = dCtx.createImageData(size, size);

    const wetCanvas = document.createElement('canvas');
    wetCanvas.width = size;
    wetCanvas.height = size;
    const wCtx = wetCanvas.getContext('2d')!;
    const wImg = wCtx.createImageData(size, size);

    const strength = 2.4;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const ym = (y - 1 + size) % size;
        const yp = (y + 1) % size;

        const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
        const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
        const len = Math.sqrt(dx * dx + dy * dy + 1);
        const idx = (y * size + x) * 4;

        nImg.data[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
        nImg.data[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
        nImg.data[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
        nImg.data[idx + 3] = 255;

        // Dry roughness: matte 0.78 - 0.94
        const dryVal = Math.round((0.78 + height[y * size + x] * 0.16) * 255);
        dImg.data[idx] = dryVal;
        dImg.data[idx + 1] = dryVal;
        dImg.data[idx + 2] = dryVal;
        dImg.data[idx + 3] = 255;

        // Wet roughness: smooth glossy puddles (0.14) + damp asphalt (0.36) without harsh specular spikes
        const puddleNoise =
          this.smoothNoise(x * 0.035, y * 0.035, 88) * 0.7 +
          this.smoothNoise(x * 0.08, y * 0.08, 91) * 0.3;
        const puddleBlend = Math.max(0, Math.min(1, (puddleNoise - 0.44) / 0.16));
        const wetRough = (1 - puddleBlend) * (0.3 + height[y * size + x] * 0.12) + puddleBlend * 0.14;
        const wetVal = Math.round(wetRough * 255);
        wImg.data[idx] = wetVal;
        wImg.data[idx + 1] = wetVal;
        wImg.data[idx + 2] = wetVal;
        wImg.data[idx + 3] = 255;
      }
    }

    nCtx.putImageData(nImg, 0, 0);
    dCtx.putImageData(dImg, 0, 0);
    wCtx.putImageData(wImg, 0, 0);

    return {
      normal: this.configureTexture(new THREE.CanvasTexture(normCanvas), false, 1, 1),
      roughDry: this.configureTexture(new THREE.CanvasTexture(dryCanvas), false, 1, 1),
      roughWet: this.configureTexture(new THREE.CanvasTexture(wetCanvas), false, 1, 1)
    };
  }

  private createSidewalkTextures(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#9aa0a8';
    ctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 64) {
      for (let x = 0; x < size; x += 64) {
        const shade = 148 + Math.floor(this.hash(x, y, 5) * 18);
        ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 5})`;
        ctx.fillRect(x + 2, y + 2, 60, 60);
      }
    }
    ctx.strokeStyle = '#6f747c';
    ctx.lineWidth = 3;
    for (let i = 0; i <= size; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }

    const nCanvas = document.createElement('canvas');
    nCanvas.width = size;
    nCanvas.height = size;
    const nCtx = nCanvas.getContext('2d')!;
    nCtx.fillStyle = 'rgb(128,128,255)';
    nCtx.fillRect(0, 0, size, size);
    nCtx.strokeStyle = 'rgb(100,100,220)';
    nCtx.lineWidth = 4;
    for (let i = 0; i <= size; i += 64) {
      nCtx.beginPath();
      nCtx.moveTo(i, 0);
      nCtx.lineTo(i, size);
      nCtx.stroke();
      nCtx.beginPath();
      nCtx.moveTo(0, i);
      nCtx.lineTo(size, i);
      nCtx.stroke();
    }

    return {
      albedo: this.configureTexture(new THREE.CanvasTexture(canvas), true, 1, 1),
      normal: this.configureTexture(new THREE.CanvasTexture(nCanvas), false, 1, 1)
    };
  }

  private createGrassTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const n = this.smoothNoise(x * 0.06, y * 0.06, 61);
        const blade = this.hash(x, y, 67) * 18;
        img.data[idx] = Math.round(52 + n * 28 + blade * 0.5);
        img.data[idx + 1] = Math.round(92 + n * 42 + blade);
        img.data[idx + 2] = Math.round(44 + n * 18 + blade * 0.3);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return this.configureTexture(new THREE.CanvasTexture(canvas), true, 36, 36);
  }

  private createWaterNormal(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(size, size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const w1 = Math.sin((x / size) * Math.PI * 12 + Math.cos((y / size) * Math.PI * 6));
        const w2 = Math.cos((y / size) * Math.PI * 10 - (x / size) * Math.PI * 4);
        const dx = w1 * 0.25;
        const dy = w2 * 0.25;
        img.data[idx] = Math.round((dx * 0.5 + 0.5) * 255);
        img.data[idx + 1] = Math.round((dy * 0.5 + 0.5) * 255);
        img.data[idx + 2] = 242;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return this.configureTexture(new THREE.CanvasTexture(canvas), false, 24, 24);
  }

  private createRoofTextures(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#4a3d38';
    ctx.fillRect(0, 0, size, size);

    const nCanvas = document.createElement('canvas');
    nCanvas.width = size;
    nCanvas.height = size;
    const nCtx = nCanvas.getContext('2d')!;
    nCtx.fillStyle = 'rgb(128,128,255)';
    nCtx.fillRect(0, 0, size, size);

    const rowH = 16;
    const colW = 32;
    for (let row = 0; row < size / rowH; row++) {
      const offset = (row % 2) * (colW * 0.5);
      for (let col = -1; col <= size / colW; col++) {
        const x = col * colW + offset;
        const y = row * rowH;
        const v = Math.floor(this.hash(col + 10, row + 10, 77) * 22);
        ctx.fillStyle = `rgb(${78 + v}, ${62 + v}, ${58 + v})`;
        ctx.fillRect(x + 1, y + 1, colW - 2, rowH - 2);
        nCtx.fillStyle = 'rgb(128,156,240)';
        nCtx.fillRect(x, y + rowH - 3, colW, 3);
      }
    }

    return {
      albedo: this.configureTexture(new THREE.CanvasTexture(canvas), true, 3, 2),
      normal: this.configureTexture(new THREE.CanvasTexture(nCanvas), false, 3, 2)
    };
  }

  private createSkyscraperFacade(
    frameHex: string,
    glassDark: string,
    glassLight: string,
    warmLit: string,
    coolLit: string,
    seed: number
  ): FacadeTextureSet {
    const w = 512;
    const h = 512;
    const aCanvas = document.createElement('canvas');
    aCanvas.width = w;
    aCanvas.height = h;
    const aCtx = aCanvas.getContext('2d')!;

    const rCanvas = document.createElement('canvas');
    rCanvas.width = w;
    rCanvas.height = h;
    const rCtx = rCanvas.getContext('2d')!;

    const nCanvas = document.createElement('canvas');
    nCanvas.width = w;
    nCanvas.height = h;
    const nCtx = nCanvas.getContext('2d')!;

    const eCanvas = document.createElement('canvas');
    eCanvas.width = w;
    eCanvas.height = h;
    const eCtx = eCanvas.getContext('2d')!;

    // Mullion structural backing
    aCtx.fillStyle = frameHex;
    aCtx.fillRect(0, 0, w, h);

    rCtx.fillStyle = '#c8c8c8'; // matte concrete/metal mullions
    rCtx.fillRect(0, 0, w, h);

    nCtx.fillStyle = 'rgb(128,128,255)';
    nCtx.fillRect(0, 0, w, h);

    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    const cols = 8;
    const rows = 16;
    const cellW = w / cols;
    const cellH = h / rows;

    for (let r = 0; r < rows; r++) {
      // Floor slab spandrel band
      aCtx.fillStyle = frameHex;
      aCtx.fillRect(0, r * cellH, w, 6);

      const floorLitBias = this.hash(r, seed, 3) > 0.35 ? 0.58 : 0.18;
      for (let c = 0; c < cols; c++) {
        const x = c * cellW + 4;
        const y = r * cellH + 6;
        const pw = cellW - 8;
        const ph = cellH - 8;

        const rnd = this.hash(c + 1, r + 1, seed);
        const grad = aCtx.createLinearGradient(x, y, x, y + ph);
        grad.addColorStop(0, rnd > 0.45 ? glassLight : glassDark);
        grad.addColorStop(1, glassDark);
        aCtx.fillStyle = grad;
        aCtx.fillRect(x, y, pw, ph);

        // Glossy glass roughness
        rCtx.fillStyle = '#191919';
        rCtx.fillRect(x, y, pw, ph);

        // Recessed window bevel normal
        nCtx.fillStyle = 'rgb(128,108,242)';
        nCtx.fillRect(x, y, pw, 2);
        nCtx.fillStyle = 'rgb(128,148,242)';
        nCtx.fillRect(x, y + ph - 2, pw, 2);

        // Realistic lit interior windows at night
        if (rnd < floorLitBias) {
          const isWarm = this.hash(c * 3, r * 5, seed + 11) > 0.32;
          eCtx.fillStyle = isWarm ? warmLit : coolLit;
          const blindFactor = 0.55 + this.hash(c, r, seed + 29) * 0.45;
          eCtx.globalAlpha = 0.45 + this.hash(c + 9, r, seed + 17) * 0.55;
          eCtx.fillRect(x + 2, y + 2, pw - 4, (ph - 4) * blindFactor);
          eCtx.globalAlpha = 1;
        }
      }
    }

    return {
      map: this.configureTexture(new THREE.CanvasTexture(aCanvas), true, 1, 1),
      normalMap: this.configureTexture(new THREE.CanvasTexture(nCanvas), false, 1, 1),
      roughnessMap: this.configureTexture(new THREE.CanvasTexture(rCanvas), false, 1, 1),
      emissiveMap: this.configureTexture(new THREE.CanvasTexture(eCanvas), true, 1, 1)
    };
  }

  private createNeonSign(text: string, neonHex: string, bgHex: string): NeonSignTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 512, 160);

    ctx.strokeStyle = neonHex;
    ctx.lineWidth = 7;
    ctx.strokeRect(10, 10, 492, 140);

    ctx.font = '700 54px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = neonHex;
    ctx.shadowBlur = 18;
    ctx.fillStyle = neonHex;
    ctx.fillText(text, 256, 82);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;

    return {
      map: tex,
      emissiveMap: tex,
      color: new THREE.Color(neonHex).getHex()
    };
  }

  private createSmokeTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, 'rgba(235, 240, 246, 0.72)');
    grad.addColorStop(0.5, 'rgba(200, 206, 214, 0.34)');
    grad.addColorStop(1, 'rgba(180, 188, 198, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createSkidTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 64, 0);
    grad.addColorStop(0, 'rgba(12,12,14,0)');
    grad.addColorStop(0.2, 'rgba(12,12,14,0.85)');
    grad.addColorStop(0.5, 'rgba(12,12,14,0.55)');
    grad.addColorStop(0.8, 'rgba(12,12,14,0.85)');
    grad.addColorStop(1, 'rgba(12,12,14,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
