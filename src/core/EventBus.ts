export type WeatherPreset = 'daylight' | 'sunset' | 'rainy_night';
export type CameraMode = 'chase' | 'hood' | 'cockpit' | 'orbit';
export type QualityPreset = 'ultra' | 'high' | 'medium';
export type SteeringMode = 'wheel' | 'arrows' | 'gyro';
export type PaintFinish = 'metallic' | 'matte' | 'pearlescent';
export type GameMode = 'loading' | 'driving' | 'garage';

export interface GameEventMap {
  'mode:change': { mode: GameMode };
  'weather:change': { weather: WeatherPreset };
  'camera:change': { camera: CameraMode };
  'quality:change': { quality: QualityPreset };
  'steering:change': { mode: SteeringMode };
  'car:select': { carId: string };
  'car:paint': { color: string; finish: PaintFinish };
  'car:rims': { color: string };
  'tcs:toggle': { enabled: boolean };
  'audio:toggle': { muted: boolean };
  'vehicle:collision': { intensity: number };
  'vehicle:gearshift': { gear: number };
  'vehicle:reset': Record<string, never>;
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private readonly listeners = new Map<keyof GameEventMap, Set<Listener<unknown>>>();

  on<K extends keyof GameEventMap>(event: K, fn: Listener<GameEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Listener<unknown>);
    return () => set?.delete(fn as Listener<unknown>);
  }

  emit<K extends keyof GameEventMap>(event: K, payload: GameEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Listener<GameEventMap[K]>)(payload);
    }
  }
}
