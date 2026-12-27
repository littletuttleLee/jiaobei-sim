type ImpactKind = 'floor' | 'pair';

interface ModeSpec {
  freq: number;
  type: OscillatorType;
  amp: number;
  decay: number;
}

const DEBOUNCE_MS = 25;

const FLOOR_MODES: readonly ModeSpec[] = [
  { freq: 540, type: 'triangle', amp: 0.48, decay: 0.088 },
  { freq: 1120, type: 'sine', amp: 0.28, decay: 0.062 },
  { freq: 1950, type: 'sine', amp: 0.14, decay: 0.046 },
];

const PAIR_MODES: readonly ModeSpec[] = [
  { freq: 760, type: 'triangle', amp: 0.44, decay: 0.074 },
  { freq: 1480, type: 'sine', amp: 0.34, decay: 0.056 },
  { freq: 2450, type: 'sine', amp: 0.2, decay: 0.045 },
];

export class WoodAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastPlayedMs: Record<ImpactKind, number> = {
    floor: -Infinity,
    pair: -Infinity,
  };

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  playImpact(kind: ImpactKind, intensity: number): void {
    if (this.muted) return;

    const clamped = Math.max(0, Math.min(1, intensity));
    if (clamped <= 0.01) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastPlayedMs[kind] < DEBOUNCE_MS) {
      return;
    }
    this.lastPlayedMs[kind] = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const gainScale = Math.pow(clamped, 1.35) * 0.65;
    const pitchJitter = 0.94 + Math.random() * 0.12;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1.0, now);
    masterGain.connect(ctx.destination);

    // 1. Short 12ms bandpass-filtered noise burst for crisp wooden contact transient
    if (this.noiseBuffer) {
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = this.noiseBuffer;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.setValueAtTime(
        (kind === 'pair' ? 1850 : 1150) * pitchJitter,
        now,
      );
      bandpass.Q.setValueAtTime(kind === 'pair' ? 3.2 : 2.1, now);

      const noiseGain = ctx.createGain();
      const peak = gainScale * (kind === 'pair' ? 0.55 : 0.42);
      noiseGain.gain.setValueAtTime(0.0001, now);
      noiseGain.gain.linearRampToValueAtTime(peak, now + 0.0015);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.0135);

      noiseSource.connect(bandpass);
      bandpass.connect(noiseGain);
      noiseGain.connect(masterGain);

      noiseSource.start(now);
      noiseSource.stop(now + 0.018);
    }

    // 2. Three modal resonators simulating hardwood/bamboo-root clack
    const modes = kind === 'pair' ? PAIR_MODES : FLOOR_MODES;
    for (const mode of modes) {
      const osc = ctx.createOscillator();
      osc.type = mode.type;

      const modeFreq = mode.freq * pitchJitter * (0.985 + Math.random() * 0.03);
      osc.frequency.setValueAtTime(modeFreq * 1.045, now);
      osc.frequency.exponentialRampToValueAtTime(modeFreq, now + 0.008);

      const modeGain = ctx.createGain();
      const amp = Math.max(0.0002, mode.amp * gainScale);
      modeGain.gain.setValueAtTime(0.0001, now);
      modeGain.gain.linearRampToValueAtTime(amp, now + 0.002);
      modeGain.gain.exponentialRampToValueAtTime(0.0001, now + mode.decay);

      osc.connect(modeGain);
      modeGain.connect(masterGain);

      osc.start(now);
      osc.stop(now + mode.decay + 0.015);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    this.ctx = new AudioCtx();
    this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.05));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }
}
