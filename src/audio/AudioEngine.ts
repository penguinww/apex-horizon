import type { EngineSoundProfile } from '../vehicles/CarCatalog';
import type { WeatherPreset } from '../core/EventBus';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Engine synth nodes
  private oscPrimary: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Noise-based layers (tire screech, nitro whoosh, ambience/rain)
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;

  private profile: EngineSoundProfile = 'v12';
  private weather: WeatherPreset = 'daylight';
  public muted = false;
  private unlocked = false;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.32;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Shared white noise buffer (2 seconds looped)
      const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // 1) Engine Synthesizer
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 320;
      engineFilter.Q.value = 3.2;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;

      const oscPrimary = ctx.createOscillator();
      const oscHarmonic = ctx.createOscillator();
      const oscSub = ctx.createOscillator();

      oscPrimary.type = 'sawtooth';
      oscHarmonic.type = 'triangle';
      oscSub.type = 'sine';

      const subGain = ctx.createGain();
      subGain.gain.value = 0.55;
      const harmGain = ctx.createGain();
      harmGain.gain.value = 0.42;

      oscPrimary.connect(engineFilter);
      oscHarmonic.connect(harmGain);
      harmGain.connect(engineFilter);
      oscSub.connect(subGain);
      subGain.connect(engineFilter);

      engineFilter.connect(engineGain);
      engineGain.connect(master);

      oscPrimary.start();
      oscHarmonic.start();
      oscSub.start();

      this.oscPrimary = oscPrimary;
      this.oscHarmonic = oscHarmonic;
      this.oscSub = oscSub;
      this.engineFilter = engineFilter;
      this.engineGain = engineGain;

      // 2) Tire Screech Synthesizer
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = noiseBuf;
      screechSrc.loop = true;
      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1450;
      screechFilter.Q.value = 8.5;
      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;
      screechSrc.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(master);
      screechSrc.start();
      this.screechFilter = screechFilter;
      this.screechGain = screechGain;

      // 3) Nitro Turbine Whoosh
      const nitroSrc = ctx.createBufferSource();
      nitroSrc.buffer = noiseBuf;
      nitroSrc.loop = true;
      const nitroFilter = ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 650;
      nitroFilter.Q.value = 1.8;
      const nitroGain = ctx.createGain();
      nitroGain.gain.value = 0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(nitroGain);
      nitroGain.connect(master);
      nitroSrc.start();
      this.nitroFilter = nitroFilter;
      this.nitroGain = nitroGain;

      // 4) City / Rain Ambience
      const ambSrc = ctx.createBufferSource();
      ambSrc.buffer = noiseBuf;
      ambSrc.loop = true;
      const ambFilter = ctx.createBiquadFilter();
      ambFilter.type = 'lowpass';
      ambFilter.frequency.value = 420;
      const ambGain = ctx.createGain();
      ambGain.gain.value = 0.035;
      ambSrc.connect(ambFilter);
      ambFilter.connect(ambGain);
      ambGain.connect(master);
      ambSrc.start();
      this.ambienceFilter = ambFilter;
      this.ambienceGain = ambGain;

      this.applyEngineProfile();
      this.unlocked = true;
    } catch {
      /* ignore if browser blocks audio */
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.32, this.ctx.currentTime, 0.05);
    }
  }

  public setEngineProfile(profile: EngineSoundProfile): void {
    this.profile = profile;
    this.applyEngineProfile();
  }

  public setWeather(weather: WeatherPreset): void {
    this.weather = weather;
    if (!this.ctx || !this.ambienceGain || !this.ambienceFilter) return;
    const now = this.ctx.currentTime;
    if (weather === 'rainy_night') {
      this.ambienceFilter.frequency.setTargetAtTime(1450, now, 0.3);
      this.ambienceGain.gain.setTargetAtTime(0.085, now, 0.3);
    } else {
      this.ambienceFilter.frequency.setTargetAtTime(360, now, 0.3);
      this.ambienceGain.gain.setTargetAtTime(0.028, now, 0.3);
    }
  }

  private applyEngineProfile(): void {
    if (!this.oscPrimary || !this.oscHarmonic || !this.oscSub) return;
    if (this.profile === 'ev') {
      this.oscPrimary.type = 'sine';
      this.oscHarmonic.type = 'triangle';
      this.oscSub.type = 'sine';
    } else if (this.profile === 'v8' || this.profile === 'diesel') {
      this.oscPrimary.type = 'sawtooth';
      this.oscHarmonic.type = 'square';
      this.oscSub.type = 'triangle';
    } else {
      this.oscPrimary.type = 'sawtooth';
      this.oscHarmonic.type = 'triangle';
      this.oscSub.type = 'sine';
    }
  }

  public triggerGearShiftPop(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.profile === 'ev') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public triggerCollision(intensity: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110 + intensity * 45, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.22);
    g.gain.setValueAtTime(Math.min(0.6, 0.22 + intensity * 0.4), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public update(
    activeDriving: boolean,
    rpmNorm: number,
    speedKmh: number,
    throttle: number,
    driftIntensity: number,
    nitroActive: boolean
  ): void {
    if (!this.unlocked || !this.ctx || !this.engineGain) return;
    const now = this.ctx.currentTime;

    if (!activeDriving) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.05);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    if (this.profile === 'ev') {
      // Futuristic electric motor whine
      const speedRatio = Math.min(1.2, speedKmh / 260);
      const baseFreq = 180 + speedRatio * 960 + throttle * 95;
      this.oscPrimary!.frequency.setTargetAtTime(baseFreq, now, 0.04);
      this.oscHarmonic!.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.04);
      this.oscSub!.frequency.setTargetAtTime(70 + speedRatio * 140, now, 0.05);
      this.engineFilter!.frequency.setTargetAtTime(700 + speedRatio * 2400, now, 0.05);
      const vol = 0.04 + (speedRatio * 0.14 + throttle * 0.08);
      this.engineGain.gain.setTargetAtTime(vol, now, 0.06);
    } else {
      // Multi-harmonic ICE exhaust roar
      const pitchBase =
        this.profile === 'v12'
          ? 64
          : this.profile === 'i6'
          ? 58
          : this.profile === 'v8'
          ? 44
          : 36;
      const pitchSpan = this.profile === 'v12' ? 210 : this.profile === 'i6' ? 175 : 132;
      const freq = pitchBase + rpmNorm * pitchSpan;
      this.oscPrimary!.frequency.setTargetAtTime(freq, now, 0.035);
      this.oscHarmonic!.frequency.setTargetAtTime(freq * (this.profile === 'v12' ? 1.5 : 1.98), now, 0.035);
      this.oscSub!.frequency.setTargetAtTime(freq * 0.5, now, 0.04);
      this.engineFilter!.frequency.setTargetAtTime(220 + rpmNorm * 1150 + throttle * 520, now, 0.04);
      const vol = 0.09 + throttle * 0.14 + rpmNorm * 0.08;
      this.engineGain.gain.setTargetAtTime(vol, now, 0.05);
    }

    // Tire screech proportional to drift slip
    if (this.screechGain && this.screechFilter) {
      const sVol = driftIntensity > 0.2 ? Math.min(0.24, (driftIntensity - 0.2) * 0.34) : 0;
      this.screechGain.gain.setTargetAtTime(sVol, now, 0.04);
      this.screechFilter.frequency.setTargetAtTime(1250 + driftIntensity * 580, now, 0.05);
    }

    // Nitro turbine whoosh
    if (this.nitroGain && this.nitroFilter) {
      this.nitroGain.gain.setTargetAtTime(nitroActive ? 0.26 : 0, now, 0.06);
      this.nitroFilter.frequency.setTargetAtTime(nitroActive ? 980 : 420, now, 0.08);
    }

    // Keep weather ambience synced
    if (this.weather === 'rainy_night' && this.ambienceGain) {
      this.ambienceGain.gain.setTargetAtTime(0.08, now, 0.2);
    }
  }
}
