/**
 * Procedural Web Audio API horror soundscape & jumpscare synthesizer.
 * Zero external audio files — works reliably over LAN.
 */
export class HorrorAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private muted = false;
  private started = false;
  private remainingTeeth = 16;
  private heartbeatTimer: number | null = null;
  private dripTimer: number | null = null;
  private active = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.started && this.ctx && this.masterGain) {
      this.started = true;
      this.startAmbientDrone();
      this.scheduleDrip();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setTensionState(inGame: boolean, remainingTeeth: number): void {
    this.active = inGame;
    this.remainingTeeth = Math.max(1, Math.min(16, remainingTeeth));
    if (inGame && this.heartbeatTimer === null) {
      this.scheduleHeartbeat();
    } else if (!inGame && this.heartbeatTimer !== null) {
      window.clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private startAmbientDrone(): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;

    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.14;
    this.droneGain.connect(this.masterGain);

    // Deep sub-bass room drone
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = 42;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.55;
    subOsc.connect(subGain).connect(this.droneGain);
    subOsc.start();

    // Subtle 60Hz incandescent bulb electrical hum
    const humOsc = ctx.createOscillator();
    humOsc.type = 'sawtooth';
    humOsc.frequency.value = 60;
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 140;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.08;
    humOsc.connect(humFilter).connect(humGain).connect(this.droneGain);
    humOsc.start();

    // Filtered basement air noise
    const noiseBuffer = this.createNoiseBuffer(3.0);
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 180;
    noiseFilter.Q.value = 1.4;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.18;
    noiseSrc.connect(noiseFilter).connect(noiseGain).connect(this.droneGain);
    noiseSrc.start();
  }

  private scheduleHeartbeat(): void {
    if (!this.active) {
      this.heartbeatTimer = null;
      return;
    }
    if (this.ctx && this.ctx.state === 'running' && !this.muted) {
      this.playHeartbeatPulse();
    }
    // Accelerate heartbeat as teeth drop from 16 down to 1 (1150ms -> 360ms)
    const tension = 1 - (this.remainingTeeth - 1) / 15;
    const intervalMs = Math.round(1150 - tension * 790);
    this.heartbeatTimer = window.setTimeout(() => this.scheduleHeartbeat(), intervalMs);
  }

  private playHeartbeatPulse(): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const tension = 1 - (this.remainingTeeth - 1) / 15;
    const vol = 0.08 + tension * 0.28;

    const thump = (offset: number, freq: number, gainPeak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.14);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(gainPeak, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      osc.connect(gain).connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    };

    thump(0, 68, vol);
    thump(0.16, 56, vol * 0.72);
  }

  private scheduleDrip(): void {
    const delay = 4500 + Math.random() * 7500;
    this.dripTimer = window.setTimeout(() => {
      if (this.ctx && this.ctx.state === 'running' && !this.muted) {
        this.playWaterDrip();
      }
      this.scheduleDrip();
    }, delay);
  }

  private playWaterDrip(): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const base = 750 + Math.random() * 450;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 2.1, now + 0.065);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /**
   * Mechanical plastic/metal CLACK when pressing a tooth.
   */
  public playToothClack(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Sharp transient click
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(0.08);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 2.0;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    noise.connect(filter).connect(gain).connect(this.masterGain);
    noise.start(now);

    // Low mechanical body knock
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.07);
    oscGain.gain.setValueAtTime(0.32, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(oscGain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  /**
   * Rusty gear-grinding sound (*kẹt kẹt*) as turntable rotates to next player.
   */
  public playGearGrind(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    for (let i = 0; i < 4; i++) {
      const start = now + i * 0.13;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(95 + (i % 2) * 28, start);
      osc.frequency.linearRampToValueAtTime(72, start + 0.1);
      filter.type = 'bandpass';
      filter.frequency.value = 620;
      filter.Q.value = 4.5;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);
      osc.connect(filter).connect(gain).connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.12);
    }
  }

  /**
   * Wooden joint creak SFX while holding middle-finger taunt.
   */
  public playWoodCreak(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160 + Math.random() * 40, now);
    osc.frequency.linearRampToValueAtTime(290 + Math.random() * 60, now + 0.12);
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 6.0;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(filter).connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /**
   * Terrifying 0.16s Fake-Out twitch ("Hù Giả"): rusty spring screech + bulb flicker pop.
   */
  public playFakeoutScreech(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Metallic spring screech
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.18);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1600;
    bp.Q.value = 5.0;
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(bp).connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.23);

    // Quick heart-stopping thud
    const sub = ctx.createOscillator();
    const subG = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.15);
    subG.gain.setValueAtTime(0.5, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    sub.connect(subG).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.18);
  }

  /**
   * Trap Tooth Jumpscare (PHẬP!): layered metallic crunch + distorted horror screech + sub-bass slam.
   */
  public playJumpscareBite(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Massive sub-bass slam
    const slam = ctx.createOscillator();
    const slamGain = ctx.createGain();
    slam.type = 'sine';
    slam.frequency.setValueAtTime(140, now);
    slam.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    slamGain.gain.setValueAtTime(0.95, now);
    slamGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    slam.connect(slamGain).connect(this.masterGain);
    slam.start(now);
    slam.stop(now + 0.8);

    // 2. Metallic jaw crunch (distorted noise burst)
    const crunch = ctx.createBufferSource();
    crunch.buffer = this.createNoiseBuffer(0.45);
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.makeDistortionCurve(80);
    const crunchFilter = ctx.createBiquadFilter();
    crunchFilter.type = 'bandpass';
    crunchFilter.frequency.value = 1100;
    crunchFilter.Q.value = 0.9;
    const crunchGain = ctx.createGain();
    crunchGain.gain.setValueAtTime(0.85, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    crunch.connect(shaper).connect(crunchFilter).connect(crunchGain).connect(this.masterGain);
    crunch.start(now);

    // 3. Dissonant horror screech chord
    const freqs = [620, 665, 1180, 1310];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.62, now + 0.55);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.65);
    }
  }

  /**
   * Mechanical spring crank-open when crocodile resets all 16 teeth.
   */
  public playJawCrankOpen(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.085;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(140 + i * 32, t);
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.07);
    }
  }

  public dispose(): void {
    if (this.heartbeatTimer !== null) window.clearTimeout(this.heartbeatTimer);
    if (this.dripTimer !== null) window.clearTimeout(this.dripTimer);
    if (this.ctx) void this.ctx.close();
  }

  private createNoiseBuffer(durationSec: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buffer = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buffer);
    const deg = Math.PI / 180;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }
}
