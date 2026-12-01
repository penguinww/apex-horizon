import type {
  CameraMode,
  EventBus,
  QualityPreset,
  SteeringMode,
  WeatherPreset
} from '../core/EventBus';
import type { VehicleTelemetry } from '../physics/VehiclePhysics';
import { getRoadSegments2D, getZoneName, type RoadSegment2D } from '../world/CityLayout';
import type { TrafficSystem } from '../world/TrafficSystem';

export class DrivingHUD {
  private readonly root = document.getElementById('driving-hud')!;
  private readonly speedEl = document.getElementById('hud-speed')!;
  private readonly gearEl = document.getElementById('hud-gear')!;
  private readonly carNameEl = document.getElementById('hud-car-name')!;
  private readonly fpsEl = document.getElementById('hud-fps')!;
  private readonly zoneEl = document.getElementById('zone-label')!;
  private readonly rpmFillEl = document.getElementById('rpm-fill') as unknown as SVGPathElement;
  private readonly nitroRingEl = document.getElementById('nitro-ring-fill') as unknown as SVGCircleElement;
  private readonly nitroBtn = document.getElementById('btn-nitro')!;

  private readonly btnGarage = document.getElementById('btn-garage')!;
  private readonly btnCamera = document.getElementById('btn-camera')!;
  private readonly btnWeather = document.getElementById('btn-weather')!;
  private readonly btnSteerMode = document.getElementById('btn-steer-mode')!;
  private readonly btnQuality = document.getElementById('btn-quality')!;
  private readonly btnAssist = document.getElementById('btn-assist')!;
  private readonly btnAudio = document.getElementById('btn-audio')!;

  private readonly wheelZone = document.getElementById('steer-wheel-zone')!;
  private readonly arrowsZone = document.getElementById('steer-arrows-zone')!;
  private readonly gyroZone = document.getElementById('steer-gyro-zone')!;

  private readonly minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  private readonly minimapCtx = this.minimapCanvas.getContext('2d')!;
  private readonly roadSegments: RoadSegment2D[] = getRoadSegments2D();

  private fpsSmooth = 60;
  private hudThrottleTimer = 0;

  constructor(private readonly bus: EventBus) {
    this.btnGarage.addEventListener('click', () => this.bus.emit('mode:change', { mode: 'garage' }));
    this.btnCamera.addEventListener('click', () => this.bus.emit('camera:change', { camera: 'chase' }));
    this.btnWeather.addEventListener('click', () => this.bus.emit('weather:change', { weather: 'daylight' }));
    this.btnSteerMode.addEventListener('click', () => this.bus.emit('steering:change', { mode: 'wheel' }));
    this.btnQuality.addEventListener('click', () => this.bus.emit('quality:change', { quality: 'high' }));
    this.btnAssist.addEventListener('click', () => this.bus.emit('tcs:toggle', { enabled: true }));
    this.btnAudio.addEventListener('click', () => this.bus.emit('audio:toggle', { muted: false }));
  }

  public setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  public setCarName(name: string): void {
    this.carNameEl.textContent = name;
  }

  public setCameraLabel(mode: CameraMode): void {
    const labels: Record<CameraMode, string> = {
      chase: 'CAM: CHASE',
      hood: 'CAM: HOOD',
      cockpit: 'CAM: COCKPIT',
      orbit: 'CAM: ORBIT'
    };
    this.btnCamera.textContent = labels[mode];
  }

  public setWeatherLabel(weather: WeatherPreset): void {
    const labels: Record<WeatherPreset, string> = {
      daylight: 'DAYLIGHT',
      sunset: 'SUNSET',
      rainy_night: 'RAINY NIGHT'
    };
    this.btnWeather.textContent = labels[weather];
  }

  public setSteeringModeUI(mode: SteeringMode): void {
    const labels: Record<SteeringMode, string> = {
      wheel: 'STEER: WHEEL',
      arrows: 'STEER: ARROWS',
      gyro: 'STEER: GYRO'
    };
    this.btnSteerMode.textContent = labels[mode];
    this.wheelZone.classList.toggle('hidden', mode !== 'wheel');
    this.arrowsZone.classList.toggle('hidden', mode !== 'arrows');
    this.gyroZone.classList.toggle('hidden', mode !== 'gyro');
  }

  public setQualityLabel(quality: QualityPreset): void {
    this.btnQuality.textContent = `GFX: ${quality.toUpperCase()}`;
  }

  public setAssistLabel(enabled: boolean): void {
    this.btnAssist.textContent = enabled ? 'TCS: ON' : 'TCS: OFF';
  }

  public setAudioLabel(muted: boolean): void {
    this.btnAudio.textContent = muted ? 'SFX: MUTE' : 'SFX: ON';
  }

  public update(
    dt: number,
    telemetry: VehicleTelemetry,
    playerX: number,
    playerZ: number,
    traffic: TrafficSystem
  ): void {
    const instFps = dt > 0.001 ? 1 / dt : 60;
    this.fpsSmooth = this.fpsSmooth * 0.9 + Math.min(120, instFps) * 0.1;

    this.speedEl.textContent = String(Math.round(telemetry.speedKmh));
    this.gearEl.textContent = telemetry.gearLabel;

    // Curved RPM SVG arc (total length ~226)
    const rpmDash = 226 * (1 - Math.max(0, Math.min(1, telemetry.rpmNorm)));
    this.rpmFillEl.style.strokeDashoffset = rpmDash.toFixed(1);
    this.rpmFillEl.classList.toggle('redline-hot', telemetry.rpmNorm > 0.84);

    // Nitro glowing charge ring (circumference ~170)
    const nitroDash = 170 * (1 - Math.max(0, Math.min(1, telemetry.nitroCharge)));
    this.nitroRingEl.style.strokeDashoffset = nitroDash.toFixed(1);
    this.nitroBtn.classList.toggle('nitro-active', telemetry.nitroActive);

    this.hudThrottleTimer += dt;
    if (this.hudThrottleTimer > 0.08) {
      this.hudThrottleTimer = 0;
      this.fpsEl.textContent = `${Math.round(this.fpsSmooth)} FPS`;
      this.zoneEl.textContent = getZoneName(playerX, playerZ);
      this.renderMinimap(playerX, playerZ, telemetry.headingYaw, traffic);
    }
  }

  private renderMinimap(
    px: number,
    pz: number,
    headingYaw: number,
    traffic: TrafficSystem
  ): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 0.28; // world meters -> minimap px

    ctx.clearRect(0, 0, w, h);

    // Dark map background
    ctx.fillStyle = '#0c121c';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(cx, cy);
    // Rotate map so player always faces UP on radar
    ctx.rotate(headingYaw);

    // Draw Eastern Coastal Bay water tint
    ctx.fillStyle = 'rgba(18, 92, 138, 0.55)';
    ctx.fillRect((178 - px) * scale, (-420 - pz) * scale, 240 * scale, 840 * scale);

    // Draw Roads & Coastal Highway
    ctx.lineCap = 'round';
    for (const seg of this.roadSegments) {
      ctx.strokeStyle = seg.isHighway ? '#4f6b88' : '#354354';
      ctx.lineWidth = Math.max(3, seg.width * scale);
      ctx.beginPath();
      ctx.moveTo((seg.x1 - px) * scale, (seg.z1 - pz) * scale);
      ctx.lineTo((seg.x2 - px) * scale, (seg.z2 - pz) * scale);
      ctx.stroke();
    }

    // Draw nearby AI traffic vehicles
    ctx.fillStyle = '#f59e0b';
    for (const a of traffic.agents) {
      const rx = (a.position.x - px) * scale;
      const rz = (a.position.z - pz) * scale;
      if (Math.abs(rx) > cx + 8 || Math.abs(rz) > cy + 8) continue;
      ctx.beginPath();
      ctx.arc(rx, rz, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Draw Player Chevron Arrow at center pointing UP
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
