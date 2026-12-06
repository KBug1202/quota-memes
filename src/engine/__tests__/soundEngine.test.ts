import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_BOUNCE_VOICES_PER_SEC } from '../../types/models';
import {
  canEmitBounceVoice,
  computeBouncePitchHz,
  computeFillPitchHz,
  getDefaultAudioSettings,
  SoundEngine,
} from '../soundEngine';
import { createCustomSoundBundle, normalizeAudioBundles } from '../soundBundles';

describe('soundEngine (R5 Web Audio Synthesizer)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('enforces max 8 bounce voices per 1000ms sliding window', () => {
    let timestamps: number[] = [];
    for (let i = 0; i < MAX_BOUNCE_VOICES_PER_SEC; i += 1) {
      const check = canEmitBounceVoice(timestamps, 1_000 + i * 50);
      expect(check.allowed).toBe(true);
      timestamps = check.nextTimestamps;
    }

    // 9th voice within 1000ms is throttled
    const blocked = canEmitBounceVoice(timestamps, 1_500);
    expect(blocked.allowed).toBe(false);
    expect(blocked.nextTimestamps).toHaveLength(MAX_BOUNCE_VOICES_PER_SEC);

    // Once earliest timestamp (1000) ages out at 2000ms, next voice is allowed
    const recovered = canEmitBounceVoice(blocked.nextTimestamps, 2_000);
    expect(recovered.allowed).toBe(true);
    expect(recovered.nextTimestamps).toHaveLength(MAX_BOUNCE_VOICES_PER_SEC);
  });

  it('computes progress fill pitch linearly from 320Hz to 680Hz', () => {
    expect(computeFillPitchHz(0)).toBe(320);
    expect(computeFillPitchHz(0.5)).toBe(500);
    expect(computeFillPitchHz(1)).toBe(680);
    expect(computeFillPitchHz(-0.5)).toBe(320);
    expect(computeFillPitchHz(1.5)).toBe(680);
  });

  it('computes deeper bounce pitch for x10/x50 batches with +-6% jitter', () => {
    // randomUnit = 0.5 -> 0% jitter
    expect(computeBouncePitchHz(1, 0.5)).toBeCloseTo(180, 6);
    expect(computeBouncePitchHz(10, 0.5)).toBeCloseTo(130, 6);
    expect(computeBouncePitchHz(50, 0.5)).toBeCloseTo(95, 6);

    // randomUnit = 0 -> -6%, randomUnit = 1 -> +6%
    expect(computeBouncePitchHz(1, 0)).toBeCloseTo(180 * 0.94, 6);
    expect(computeBouncePitchHz(1, 1)).toBeCloseTo(180 * 1.06, 6);
  });

  it('defaults muted to true when prefers-reduced-motion is active', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const reducedSettings = getDefaultAudioSettings();
    expect(reducedSettings.muted).toBe(true);
    expect(reducedSettings.timbre).toBe('water');
    expect(reducedSettings.enableProgressAndStamp).toBe(false);
  });

  it('degrades to safe no-op when AudioContext is absent and resumes suspended AudioContext safely', () => {
    const engine = new SoundEngine({
      muted: false,
      masterVolume: 80,
      enableUiTactile: true,
      enableProgressAndStamp: true,
      enableRainBounce: true,
      timbre: 'wood-paper',
    });

    // No AudioContext in jsdom by default: must not throw
    expect(() => {
      engine.playUiTactile();
      engine.playProgressFill(0.4);
      engine.playStampDing();
      engine.playRainBounce(10);
      engine.playPreviewSequence();
    }).not.toThrow();

    // Mock suspended AudioContext whose resume rejects
    const resumeMock = vi.fn(() => Promise.reject(new Error('Autoplay blocked')));
    const createOscillatorMock = vi.fn(() => ({
      type: 'triangle',
      frequency: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));
    const createGainMock = vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    }));
    const createBufferMock = vi.fn(() => ({
      sampleRate: 44_100,
      getChannelData: () => new Float32Array(100),
    }));
    const createBufferSourceMock = vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));
    const createBiquadFilterMock = vi.fn(() => ({
      type: 'bandpass',
      frequency: { setValueAtTime: vi.fn() },
      Q: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
    }));

    class MockAudioContext {
      state = 'suspended';
      sampleRate = 44_100;
      currentTime = 0;
      destination = {};
      resume = resumeMock;
      createOscillator = createOscillatorMock;
      createGain = createGainMock;
      createBuffer = createBufferMock;
      createBufferSource = createBufferSourceMock;
      createBiquadFilter = createBiquadFilterMock;
    }

    vi.stubGlobal('AudioContext', MockAudioContext);

    const activeEngine = new SoundEngine({
      muted: false,
      masterVolume: 75,
      enableUiTactile: true,
      enableProgressAndStamp: true,
      enableRainBounce: true,
      timbre: 'arcade-8bit',
    });

    activeEngine.playStampDing();
    expect(resumeMock).toHaveBeenCalledTimes(1);
    expect(createOscillatorMock).toHaveBeenCalled();
  });

  it('migrates legacy customSounds into the active bundle only without bleeding to other bundles', () => {
    const legacyStampPath = path.join(os.tmpdir(), 'legacy-stamp.wav');
    const normalized = normalizeAudioBundles({
      muted: false,
      masterVolume: 70,
      enableUiTactile: true,
      enableProgressAndStamp: true,
      enableRainBounce: true,
      timbre: 'wood-paper',
      customSounds: {
        stamp: legacyStampPath,
      },
    });

    expect(normalized.activeBundleId).toBe('wood-paper');
    expect(Object.keys(normalized.soundBundles ?? {})).toHaveLength(4);
    const woodBundle = normalized.soundBundles?.['wood-paper'];
    const waterBundle = normalized.soundBundles?.['water'];
    expect(woodBundle?.customFiles?.stamp).toBe(legacyStampPath);
    expect(waterBundle?.customFiles?.stamp).toBeUndefined();
  });

  it('emits zero tones for silent custom bundles and synthesizes all 4 channels across built-in bundles', () => {
    const createOscillatorMock = vi.fn(() => ({
      type: 'sine',
      frequency: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));
    const createGainMock = vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    }));
    const createBufferMock = vi.fn(() => ({
      sampleRate: 44_100,
      getChannelData: () => new Float32Array(100),
    }));
    const createBufferSourceMock = vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));
    const createBiquadFilterMock = vi.fn(() => ({
      type: 'bandpass',
      frequency: { setValueAtTime: vi.fn() },
      Q: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
    }));

    class MockRunningAudioContext {
      state = 'running';
      sampleRate = 44_100;
      currentTime = 0;
      destination = {};
      resume = vi.fn(() => Promise.resolve());
      createOscillator = createOscillatorMock;
      createGain = createGainMock;
      createBuffer = createBufferMock;
      createBufferSource = createBufferSourceMock;
      createBiquadFilter = createBiquadFilterMock;
    }

    vi.stubGlobal('AudioContext', MockRunningAudioContext);

    const silentBundle = createCustomSoundBundle('Silent Pack', 'silent');
    const base = normalizeAudioBundles({
      muted: false,
      masterVolume: 80,
      enableUiTactile: true,
      enableProgressAndStamp: true,
      enableRainBounce: true,
      timbre: 'water',
    });

    const engine = new SoundEngine({
      ...base,
      activeBundleId: silentBundle.id,
      soundBundles: {
        ...(base.soundBundles ?? {}),
        [silentBundle.id]: silentBundle,
      },
    });

    engine.playUiTactile();
    engine.playProgressFill(0.5);
    engine.playStampDing();
    engine.playRainBounce(1);
    expect(createOscillatorMock).toHaveBeenCalledTimes(0);

    for (const bundleId of ['water', 'wood-paper', 'arcade-8bit', 'minimal'] as const) {
      createOscillatorMock.mockClear();
      engine.updateSettings({
        ...base,
        activeBundleId: bundleId,
        timbre: bundleId,
      });
      engine.playUiTactile();
      engine.playProgressFill(0.6);
      engine.playStampDing();
      engine.playRainBounce(1);
      expect(createOscillatorMock.mock.calls.length).toBeGreaterThanOrEqual(4);
    }
  });
});
