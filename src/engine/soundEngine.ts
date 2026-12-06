import {
  MAX_BOUNCE_VOICES_PER_SEC,
  type AudioSettings,
  type BounceVoiceCheckResult,
  type SoundBundleFallback,
} from '../types/models';
import { normalizeAudioBundles, resolveActiveSoundBundle } from './soundBundles';

export function canEmitBounceVoice(
  timestamps: number[],
  nowMs: number,
): BounceVoiceCheckResult {
  const recent = timestamps.filter(
    (ts) => Number.isFinite(ts) && nowMs - ts >= 0 && nowMs - ts < 1_000,
  );

  if (recent.length >= MAX_BOUNCE_VOICES_PER_SEC) {
    return {
      allowed: false,
      nextTimestamps: recent,
    };
  }

  return {
    allowed: true,
    nextTimestamps: [...recent, nowMs],
  };
}

export function computeFillPitchHz(fillRatio: number): number {
  const clamped = Math.min(
    1,
    Math.max(0, Number.isFinite(fillRatio) ? fillRatio : 0),
  );
  return 320 + clamped * 360;
}

export function computeBouncePitchHz(
  batchCount: 1 | 10 | 50,
  randomUnit: number,
): number {
  const base = batchCount === 50 ? 95 : batchCount === 10 ? 130 : 180;
  const clampedRandom = Math.min(
    1,
    Math.max(0, Number.isFinite(randomUnit) ? randomUnit : 0.5),
  );
  return base * (1 + (clampedRandom * 0.12 - 0.06));
}

export function getDefaultAudioSettings(): AudioSettings {
  let prefersReducedMotion = false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      prefersReducedMotion = window.matchMedia(
        '(prefers-reduced-motion: reduce)',
      ).matches;
    } catch {
      prefersReducedMotion = false;
    }
  }

  return normalizeAudioBundles({
    muted: prefersReducedMotion,
    masterVolume: 70,
    enableUiTactile: true,
    enableProgressAndStamp: false,
    enableRainBounce: true,
    timbre: 'water',
    activeBundleId: 'water',
  });
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private settings: AudioSettings;
  private bounceTimestamps: number[] = [];

  constructor(initialSettings?: AudioSettings) {
    this.settings = initialSettings
      ? normalizeAudioBundles({ ...initialSettings })
      : getDefaultAudioSettings();
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public updateSettings(next: AudioSettings): void {
    this.settings = normalizeAudioBundles({ ...next });
  }

  private getActiveStyle(): SoundBundleFallback {
    return resolveActiveSoundBundle(this.settings).baseStyle;
  }

  private getMasterGain(): number {
    if (this.settings.muted) return 0;
    const vol = Number.isFinite(this.settings.masterVolume)
      ? Math.min(100, Math.max(0, this.settings.masterVolume))
      : 0;
    return vol / 100;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtor) return null;
      try {
        this.ctx = new AudioCtor();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    try {
      const length = Math.max(1, Math.floor(ctx.sampleRate * 0.04));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  }

  private playTone(
    ctx: AudioContext,
    opts: {
      frequency: number;
      endFrequency?: number;
      durationSec: number;
      gain: number;
      type: OscillatorType;
      startOffsetSec?: number;
    },
  ): void {
    const start = ctx.currentTime + (opts.startOffsetSec ?? 0);
    const end = start + Math.max(0.008, opts.durationSec);

    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();

    osc.type = opts.type;
    osc.frequency.setValueAtTime(Math.max(40, opts.frequency), start);
    if (opts.endFrequency !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, opts.endFrequency),
        end,
      );
    }

    const peak = Math.max(0.0001, opts.gain);
    gainNode.gain.setValueAtTime(0.0001, start);
    gainNode.gain.linearRampToValueAtTime(peak, start + 0.004);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.01);
  }

  public playUiTactile(startOffsetSec = 0): void {
    const master = this.getMasterGain();
    if (master <= 0 || !this.settings.enableUiTactile) return;

    const style = this.getActiveStyle();
    if (style === 'silent') return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (style === 'water') {
      // Pure water droplet tap (gentle upward bubble chirp)
      this.playTone(ctx, {
        frequency: 540,
        endFrequency: 940,
        durationSec: 0.038,
        gain: 0.13 * master,
        type: 'sine',
        startOffsetSec,
      });
      return;
    }

    if (style === 'arcade-8bit') {
      // Crisp 8-bit square menu blip
      this.playTone(ctx, {
        frequency: 880,
        endFrequency: 1320,
        durationSec: 0.03,
        gain: 0.11 * master,
        type: 'square',
        startOffsetSec,
      });
      return;
    }

    if (style === 'minimal') {
      // Whisper-soft minimal sine tick
      this.playTone(ctx, {
        frequency: 640,
        durationSec: 0.016,
        gain: 0.08 * master,
        type: 'sine',
        startOffsetSec,
      });
      return;
    }

    // wood-paper: crisp paper flick + warm wooden key tap
    const start = ctx.currentTime + startOffsetSec;
    const buffer = this.getNoiseBuffer(ctx);
    if (buffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, start);
      filter.Q.setValueAtTime(1.4, start);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.08 * master, start);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.022);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noise.start(start);
      noise.stop(start + 0.025);
    }
    this.playTone(ctx, {
      frequency: 480,
      endFrequency: 220,
      durationSec: 0.026,
      gain: 0.14 * master,
      type: 'triangle',
      startOffsetSec,
    });
  }

  public playProgressFill(fillRatio: number, startOffsetSec = 0): void {
    const master = this.getMasterGain();
    if (master <= 0 || !this.settings.enableProgressAndStamp) return;

    const style = this.getActiveStyle();
    if (style === 'silent') return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const clamped = Math.min(1, Math.max(0, Number.isFinite(fillRatio) ? fillRatio : 0));

    if (style === 'water') {
      // Rising water bubble
      const baseWater = 360 + clamped * 360;
      this.playTone(ctx, {
        frequency: baseWater,
        endFrequency: baseWater * 1.28,
        durationSec: 0.09,
        gain: 0.16 * master,
        type: 'sine',
        startOffsetSec,
      });
      return;
    }

    if (style === 'arcade-8bit') {
      // 2-step 8-bit point-up chirp
      const f1 = 440 + clamped * 380;
      this.playTone(ctx, {
        frequency: f1,
        durationSec: 0.04,
        gain: 0.11 * master,
        type: 'square',
        startOffsetSec,
      });
      this.playTone(ctx, {
        frequency: f1 * 1.25,
        durationSec: 0.045,
        gain: 0.11 * master,
        type: 'square',
        startOffsetSec: startOffsetSec + 0.04,
      });
      return;
    }

    if (style === 'minimal') {
      const f = 420 + clamped * 220;
      this.playTone(ctx, {
        frequency: f,
        durationSec: 0.07,
        gain: 0.1 * master,
        type: 'sine',
        startOffsetSec,
      });
      return;
    }

    // wood-paper: hollow rising woodblock/marimba knock
    const pitch = 290 + clamped * 330;
    this.playTone(ctx, {
      frequency: pitch,
      endFrequency: pitch * 0.94,
      durationSec: 0.08,
      gain: 0.18 * master,
      type: 'triangle',
      startOffsetSec,
    });
  }

  public playStampDing(startOffsetSec = 0): void {
    const master = this.getMasterGain();
    if (master <= 0 || !this.settings.enableProgressAndStamp) return;

    const style = this.getActiveStyle();
    if (style === 'silent') return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (style === 'water') {
      // Plump water plop + concentric water ripples (100% pure water)
      this.playTone(ctx, {
        frequency: 290,
        endFrequency: 620,
        durationSec: 0.075,
        gain: 0.17 * master,
        type: 'sine',
        startOffsetSec,
      });
      this.playTone(ctx, {
        frequency: 660,
        endFrequency: 880,
        durationSec: 0.13,
        gain: 0.16 * master,
        type: 'sine',
        startOffsetSec: startOffsetSec + 0.055,
      });
      this.playTone(ctx, {
        frequency: 990,
        endFrequency: 1140,
        durationSec: 0.21,
        gain: 0.14 * master,
        type: 'sine',
        startOffsetSec: startOffsetSec + 0.115,
      });
      return;
    }

    if (style === 'arcade-8bit') {
      // Classic 8-bit coin/1-UP fanfare: E5 -> G#5 -> B5 -> E6
      const notes = [659.25, 830.61, 987.77, 1318.5];
      notes.forEach((hz, idx) => {
        this.playTone(ctx, {
          frequency: hz,
          durationSec: idx === notes.length - 1 ? 0.12 : 0.055,
          gain: 0.12 * master,
          type: 'square',
          startOffsetSec: startOffsetSec + idx * 0.055,
        });
      });
      return;
    }

    if (style === 'minimal') {
      // Calm, airy 2-note sine chime (zero harsh thud)
      this.playTone(ctx, {
        frequency: 523.25,
        durationSec: 0.12,
        gain: 0.12 * master,
        type: 'sine',
        startOffsetSec,
      });
      this.playTone(ctx, {
        frequency: 659.25,
        durationSec: 0.18,
        gain: 0.13 * master,
        type: 'sine',
        startOffsetSec: startOffsetSec + 0.065,
      });
      return;
    }

    // wood-paper: wooden stamp thud + double hollow woodblock knock
    this.playTone(ctx, {
      frequency: 155,
      endFrequency: 68,
      durationSec: 0.07,
      gain: 0.24 * master,
      type: 'triangle',
      startOffsetSec,
    });
    this.playTone(ctx, {
      frequency: 587.33,
      endFrequency: 550,
      durationSec: 0.11,
      gain: 0.18 * master,
      type: 'triangle',
      startOffsetSec: startOffsetSec + 0.03,
    });
    this.playTone(ctx, {
      frequency: 880,
      endFrequency: 840,
      durationSec: 0.15,
      gain: 0.19 * master,
      type: 'triangle',
      startOffsetSec: startOffsetSec + 0.1,
    });
  }

  public playRainBounce(batchCount: 1 | 10 | 50 = 1): void {
    const master = this.getMasterGain();
    if (master <= 0 || !this.settings.enableRainBounce) return;

    const style = this.getActiveStyle();
    if (style === 'silent') return;

    const nowMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    const check = canEmitBounceVoice(this.bounceTimestamps, nowMs);
    this.bounceTimestamps = check.nextTimestamps;
    if (!check.allowed) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (style === 'water') {
      const waterBase = batchCount === 50 ? 310 : batchCount === 10 ? 400 : 520;
      this.playTone(ctx, {
        frequency: waterBase,
        endFrequency: waterBase * 1.35,
        durationSec: 0.065,
        gain: (batchCount === 1 ? 0.12 : 0.17) * master,
        type: 'sine',
      });
      return;
    }

    if (style === 'arcade-8bit') {
      const base = batchCount === 50 ? 180 : batchCount === 10 ? 260 : 340;
      this.playTone(ctx, {
        frequency: base,
        endFrequency: base * 1.4,
        durationSec: 0.065,
        gain: 0.11 * master,
        type: 'square',
      });
      return;
    }

    if (style === 'minimal') {
      this.playTone(ctx, {
        frequency: 180,
        endFrequency: 140,
        durationSec: 0.045,
        gain: 0.08 * master,
        type: 'sine',
      });
      return;
    }

    // wood-paper: hollow wood-tile clack
    const pitch = computeBouncePitchHz(batchCount, Math.random());
    const durationSec = batchCount === 50 ? 0.095 : batchCount === 10 ? 0.08 : 0.065;
    this.playTone(ctx, {
      frequency: pitch,
      endFrequency: pitch * 0.65,
      durationSec,
      gain: (batchCount === 1 ? 0.14 : 0.2) * master,
      type: 'triangle',
    });
  }

  public playPreviewSequence(): void {
    const master = this.getMasterGain();
    if (master <= 0) return;

    this.playUiTactile(0);
    this.playProgressFill(0.55, 0.11);
    this.playStampDing(0.26);
    this.playRainBounce(1);
  }
}

export const sharedSoundEngine = new SoundEngine();
