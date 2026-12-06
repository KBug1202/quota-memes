import type {
  AudioSettings,
  AudioTimbre,
  BuiltInSoundBundleId,
  SoundBundle,
  SoundBundleFallback,
  SoundChannel,
} from '../types/models';

export const BUILTIN_SOUND_BUNDLE_IDS: BuiltInSoundBundleId[] = [
  'water',
  'wood-paper',
  'arcade-8bit',
  'minimal',
];

export const SOUND_CHANNELS: SoundChannel[] = ['ui', 'progress', 'stamp', 'bounce'];

const BUILTIN_DEFAULT_NAMES: Record<BuiltInSoundBundleId, string> = {
  water: 'Nước (Water)',
  'wood-paper': 'Gỗ & Giấy',
  'arcade-8bit': 'Arcade 8-bit',
  minimal: 'Tối giản',
};

export function isBuiltInBundleId(id: string): id is BuiltInSoundBundleId {
  return (BUILTIN_SOUND_BUNDLE_IDS as string[]).includes(id);
}

export function createBuiltInSoundBundles(): Record<string, SoundBundle> {
  const out: Record<string, SoundBundle> = {};
  for (const id of BUILTIN_SOUND_BUNDLE_IDS) {
    out[id] = {
      id,
      name: BUILTIN_DEFAULT_NAMES[id],
      isCustom: false,
      baseStyle: id,
      customFiles: {},
      customFileNames: {},
    };
  }
  return out;
}

export function createCustomSoundBundle(
  name: string,
  baseStyle: SoundBundleFallback = 'silent',
): SoundBundle {
  const cleanName = name.trim() || 'Gói tùy chỉnh';
  const slug = cleanName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  const id = `custom-${slug || 'pack'}-${suffix}`;
  return {
    id,
    name: cleanName,
    isCustom: true,
    baseStyle,
    customFiles: {},
    customFileNames: {},
  };
}

export function normalizeAudioBundles(audio: AudioSettings): AudioSettings {
  const builtIns = createBuiltInSoundBundles();
  const hasStoredBundles = Boolean(
    audio.soundBundles && typeof audio.soundBundles === 'object' && Object.keys(audio.soundBundles).length > 0,
  );

  const mergedBundles: Record<string, SoundBundle> = { ...builtIns };

  if (hasStoredBundles && audio.soundBundles) {
    for (const [key, raw] of Object.entries(audio.soundBundles)) {
      if (!raw || typeof raw !== 'object') continue;
      const isBuiltIn = isBuiltInBundleId(key);
      const validFallback: SoundBundleFallback =
        raw.baseStyle === 'silent' || isBuiltInBundleId(String(raw.baseStyle))
          ? raw.baseStyle
          : isBuiltIn
            ? key
            : 'silent';

      mergedBundles[key] = {
        id: key,
        name:
          typeof raw.name === 'string' && raw.name.trim()
            ? raw.name.trim()
            : isBuiltIn
              ? BUILTIN_DEFAULT_NAMES[key]
              : key,
        isCustom: !isBuiltIn,
        baseStyle: isBuiltIn ? key : validFallback,
        customFiles:
          raw.customFiles && typeof raw.customFiles === 'object'
            ? { ...raw.customFiles }
            : {},
        customFileNames:
          raw.customFileNames && typeof raw.customFileNames === 'object'
            ? { ...raw.customFileNames }
            : {},
      };
    }
  }

  const candidateActive =
    typeof audio.activeBundleId === 'string' && mergedBundles[audio.activeBundleId]
      ? audio.activeBundleId
      : isBuiltInBundleId(audio.timbre)
        ? audio.timbre
        : 'water';

  // One-time migration of legacy top-level customSounds into active bundle only (prevents cross-bundle bleed)
  if (!hasStoredBundles && audio.customSounds && typeof audio.customSounds === 'object') {
    const target = mergedBundles[candidateActive];
    for (const ch of SOUND_CHANNELS) {
      const legacyPath = audio.customSounds[ch];
      if (typeof legacyPath === 'string' && legacyPath.trim()) {
        target.customFiles[ch] = legacyPath;
        const legacyName = audio.customSoundNames?.[ch];
        if (typeof legacyName === 'string' && legacyName.trim()) {
          target.customFileNames[ch] = legacyName;
        }
      }
    }
  }

  const activeBundle = mergedBundles[candidateActive] ?? mergedBundles.water;
  const syncedTimbre: AudioTimbre =
    activeBundle.baseStyle === 'silent' ? 'water' : activeBundle.baseStyle;

  return {
    ...audio,
    timbre: syncedTimbre,
    activeBundleId: activeBundle.id,
    soundBundles: mergedBundles,
    customSounds: undefined,
    customSoundNames: undefined,
  };
}

export function resolveActiveSoundBundle(audio: AudioSettings): SoundBundle {
  const normalized = normalizeAudioBundles(audio);
  const id = normalized.activeBundleId ?? 'water';
  return normalized.soundBundles![id] ?? normalized.soundBundles!.water;
}
