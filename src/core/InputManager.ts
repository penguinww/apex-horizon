import type { EventBus, SteeringMode } from './EventBus';

export interface VehicleInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left) in Three.js Y-up CCW
  handbrake: boolean;
  nitro: boolean;
}

export class InputManager {
  public steeringMode: SteeringMode = 'wheel';

  // Keyboard digital states
  private keys = new Set<string>();

  // Touch states
  private touchThrottle = 0;
  private touchBrake = 0;
  private touchSteerLeft = 0;
  private touchSteerRight = 0;
  private wheelSteer = 0;
  private gyroSteer = 0;
  private touchHandbrake = false;
  private touchNitro = false;

  // Virtual wheel tracking
  private wheelPointerId: number | null = null;
  private wheelStartAngle = 0;
  private wheelCurrentAngle = 0; // degrees (-135..135)
  private wheelEl: HTMLElement | null = null;
  private wheelZoneEl: HTMLElement | null = null;
  private gyroIndicatorEl: HTMLElement | null = null;

  // Smoothed output
  public readonly state: VehicleInputState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false
  };

  private firstGestureHandled = false;
  private gyroAttached = false;
  private readonly onFirstGestureCallbacks: Array<() => void> = [];

  constructor(private readonly bus: EventBus) {
    this.bindKeyboard();
    this.bindOrientationLock();
  }

  onFirstUserGesture(cb: () => void): void {
    if (this.firstGestureHandled) {
      cb();
    } else {
      this.onFirstGestureCallbacks.push(cb);
    }
  }

  private triggerFirstGesture(): void {
    if (this.firstGestureHandled) return;
    this.firstGestureHandled = true;
    for (const cb of this.onFirstGestureCallbacks) {
      cb();
    }
    this.onFirstGestureCallbacks.length = 0;

    // Best-effort fullscreen & landscape lock on touch/mobile devices
    if (window.matchMedia('(pointer: coarse)').matches) {
      const root = document.documentElement;
      if (root.requestFullscreen && !document.fullscreenElement) {
        root.requestFullscreen().catch(() => {
          /* ignored when blocked by browser policy */
        });
      }
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      if (orientation && typeof orientation.lock === 'function') {
        orientation.lock('landscape').catch(() => {
          /* ignored when unsupported */
        });
      }
    }
  }

  private bindOrientationLock(): void {
    const wake = () => this.triggerFirstGesture();
    window.addEventListener('pointerdown', wake, { passive: true, once: true });
    window.addEventListener('keydown', wake, { passive: true, once: true });
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space'
      ) {
        e.preventDefault();
      }
      const wasDown = this.keys.has(code);
      this.keys.add(code);

      if (!wasDown) {
        if (code === 'KeyC') this.bus.emit('camera:change', { camera: 'chase' }); // cycled by engine
        if (code === 'KeyG') this.bus.emit('mode:change', { mode: 'garage' }); // toggled by engine
        if (code === 'KeyT') this.bus.emit('weather:change', { weather: 'daylight' }); // cycled by engine
        if (code === 'KeyR') this.bus.emit('vehicle:reset', {});
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.resetTouch();
    });
  }

  public bindTouchControls(): void {
    this.wheelZoneEl = document.getElementById('steer-wheel-zone');
    this.wheelEl = document.getElementById('steer-wheel');
    this.gyroIndicatorEl = document.getElementById('gyro-indicator');

    this.bindHoldButton('btn-gas', (down) => {
      this.touchThrottle = down ? 1 : 0;
    });
    this.bindHoldButton('btn-brake', (down) => {
      this.touchBrake = down ? 1 : 0;
    });
    this.bindHoldButton('btn-handbrake', (down) => {
      this.touchHandbrake = down;
    });
    this.bindHoldButton('btn-nitro', (down) => {
      this.touchNitro = down;
    });
    this.bindHoldButton('btn-steer-left', (down) => {
      this.touchSteerLeft = down ? 1 : 0;
    });
    this.bindHoldButton('btn-steer-right', (down) => {
      this.touchSteerRight = down ? 1 : 0;
    });

    this.bindSteeringWheel();
  }

  private bindHoldButton(id: string, onState: (pressed: boolean) => void): void {
    const el = document.getElementById(id);
    if (!el) return;

    const activePointers = new Set<number>();

    const update = () => {
      const pressed = activePointers.size > 0;
      el.classList.toggle('pressed', pressed);
      onState(pressed);
    };

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.triggerFirstGesture();
      el.setPointerCapture(e.pointerId);
      activePointers.add(e.pointerId);
      update();
    });

    const release = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      update();
    };

    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
  }

  private bindSteeringWheel(): void {
    const zone = this.wheelZoneEl;
    if (!zone) return;

    const getAngle = (clientX: number, clientY: number): number => {
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      return Math.atan2(clientY - cy, clientX - cx) * (180 / Math.PI);
    };

    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.triggerFirstGesture();
      if (this.wheelPointerId !== null) return;
      this.wheelPointerId = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      this.wheelStartAngle = getAngle(e.clientX, e.clientY);
      zone.classList.add('active');
    });

    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.wheelPointerId) return;
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      // Blend horizontal drag + angular drag for effortless one-thumb landscape steering
      const dx = (e.clientX - cx) / (rect.width * 0.45);
      const angleNow = getAngle(e.clientX, e.clientY);
      let delta = angleNow - this.wheelStartAngle;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;

      const combined = Math.max(-1, Math.min(1, dx * 0.75 + (delta / 95) * 0.45));
      this.wheelCurrentAngle = combined * 120;
      // Right drag => negative steer (turn right); Left drag => positive steer (turn left)
      this.wheelSteer = -combined;
      if (this.wheelEl) {
        this.wheelEl.style.transform = `rotate(${this.wheelCurrentAngle.toFixed(1)}deg)`;
      }
    });

    const release = (e: PointerEvent) => {
      if (e.pointerId !== this.wheelPointerId) return;
      this.wheelPointerId = null;
      this.wheelSteer = 0;
      this.wheelCurrentAngle = 0;
      zone.classList.remove('active');
      if (this.wheelEl) {
        this.wheelEl.style.transform = 'rotate(0deg)';
      }
    };

    zone.addEventListener('pointerup', release);
    zone.addEventListener('pointercancel', release);
    zone.addEventListener('lostpointercapture', release);
  }

  public setSteeringMode(mode: SteeringMode): void {
    this.steeringMode = mode;
    if (mode === 'gyro' && !this.gyroAttached) {
      this.attachGyroscope();
    }
    this.wheelSteer = 0;
    this.touchSteerLeft = 0;
    this.touchSteerRight = 0;
  }

  private attachGyroscope(): void {
    this.gyroAttached = true;
    const DevOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (DevOrient && typeof DevOrient.requestPermission === 'function') {
      DevOrient.requestPermission().catch(() => {
        /* ignore if unavailable */
      });
    }
    window.addEventListener('deviceorientation', (e) => {
      if (this.steeringMode !== 'gyro') return;
      // In landscape mode, beta reflects steering tilt
      const tilt = e.beta ?? 0;
      const clamped = Math.max(-35, Math.min(35, tilt));
      const deadzone = Math.abs(clamped) < 3 ? 0 : clamped / 35;
      this.gyroSteer = -deadzone;
      if (this.gyroIndicatorEl) {
        const pct = 50 + deadzone * 44;
        this.gyroIndicatorEl.style.left = `${pct.toFixed(1)}%`;
      }
    });
  }

  public resetTouch(): void {
    this.touchThrottle = 0;
    this.touchBrake = 0;
    this.touchSteerLeft = 0;
    this.touchSteerRight = 0;
    this.wheelSteer = 0;
    this.touchHandbrake = false;
    this.touchNitro = false;
  }

  public update(dt: number): VehicleInputState {
    const keyThrottle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const keyBrake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const keyLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const keyRight = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const keyHandbrake = this.keys.has('Space');
    const keyNitro = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    let touchSteer = 0;
    if (this.steeringMode === 'wheel') {
      touchSteer = this.wheelSteer;
    } else if (this.steeringMode === 'arrows') {
      touchSteer = this.touchSteerLeft - this.touchSteerRight;
    } else {
      touchSteer = this.gyroSteer;
    }

    const targetThrottle = Math.max(keyThrottle, this.touchThrottle);
    const targetBrake = Math.max(keyBrake, this.touchBrake);
    const targetSteer = Math.max(-1, Math.min(1, keyLeft - keyRight + touchSteer));

    const smoothRate = Math.min(1, dt * 11);
    const returnRate = Math.min(1, dt * 14);

    this.state.throttle += (targetThrottle - this.state.throttle) * smoothRate;
    this.state.brake += (targetBrake - this.state.brake) * smoothRate;
    const steerLerp = Math.abs(targetSteer) > 0.01 ? smoothRate : returnRate;
    this.state.steer += (targetSteer - this.state.steer) * steerLerp;
    this.state.handbrake = keyHandbrake || this.touchHandbrake;
    this.state.nitro = keyNitro || this.touchNitro;

    return this.state;
  }
}
