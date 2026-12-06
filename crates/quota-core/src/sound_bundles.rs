use crate::models::{AudioSettings, AudioTimbre, SoundBundle, SoundBundleFallback, SoundChannel};
use rand::Rng;
use std::collections::BTreeMap;
use unicode_normalization::UnicodeNormalization;

pub const BUILTIN_SOUND_BUNDLE_IDS: [&str; 4] = ["water", "wood-paper", "arcade-8bit", "minimal"];

pub fn is_built_in_bundle_id(id: &str) -> bool {
    BUILTIN_SOUND_BUNDLE_IDS.contains(&id)
}

fn built_in_default_name(timbre: AudioTimbre) -> &'static str {
    match timbre {
        AudioTimbre::Water => "Nước (Water)",
        AudioTimbre::WoodPaper => "Gỗ & Giấy",
        AudioTimbre::Arcade8Bit => "Arcade 8-bit",
        AudioTimbre::Minimal => "Tối giản",
    }
}

pub fn create_built_in_sound_bundles() -> BTreeMap<String, SoundBundle> {
    let mut out = BTreeMap::new();
    for id in BUILTIN_SOUND_BUNDLE_IDS {
        let timbre = AudioTimbre::from_id(id).unwrap_or(AudioTimbre::Water);
        out.insert(
            id.to_string(),
            SoundBundle {
                id: id.to_string(),
                name: built_in_default_name(timbre).to_string(),
                is_custom: false,
                base_style: SoundBundleFallback::from(timbre),
                custom_files: BTreeMap::new(),
                custom_file_names: BTreeMap::new(),
            },
        );
    }
    out
}

pub fn create_custom_sound_bundle(name: &str, base_style: SoundBundleFallback) -> SoundBundle {
    let clean_name = if name.trim().is_empty() {
        "Gói tùy chỉnh".to_string()
    } else {
        name.trim().to_string()
    };

    let folded: String = clean_name
        .to_lowercase()
        .nfd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect();

    let mut slug = String::new();
    let mut last_dash = false;
    for ch in folded.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            last_dash = false;
        } else if !last_dash && !slug.is_empty() {
            slug.push('-');
            last_dash = true;
        }
    }
    let slug = slug.trim_matches('-');
    let slug_truncated: String = slug.chars().take(24).collect();
    let suffix: u32 = rand::thread_rng().gen_range(1000..10000);
    let id = format!(
        "custom-{}-{}",
        if slug_truncated.is_empty() {
            "pack"
        } else {
            &slug_truncated
        },
        suffix
    );

    SoundBundle {
        id,
        name: clean_name,
        is_custom: true,
        base_style,
        custom_files: BTreeMap::new(),
        custom_file_names: BTreeMap::new(),
    }
}

pub fn normalize_audio_bundles(audio: &AudioSettings) -> AudioSettings {
    let built_ins = create_built_in_sound_bundles();
    let has_stored_bundles = audio
        .sound_bundles
        .as_ref()
        .map(|b| !b.is_empty())
        .unwrap_or(false);

    let mut merged_bundles = built_ins;

    if let Some(stored_bundles) = &audio.sound_bundles {
        if !stored_bundles.is_empty() {
            for (key, raw) in stored_bundles {
                let is_built_in = is_built_in_bundle_id(key);
                let timbre_for_key = AudioTimbre::from_id(key);
                let name = if !raw.name.trim().is_empty() {
                    raw.name.trim().to_string()
                } else if let Some(t) = timbre_for_key {
                    built_in_default_name(t).to_string()
                } else {
                    key.clone()
                };
                let base_style = if let Some(t) = timbre_for_key {
                    SoundBundleFallback::from(t)
                } else {
                    raw.base_style
                };
                merged_bundles.insert(
                    key.clone(),
                    SoundBundle {
                        id: key.clone(),
                        name,
                        is_custom: !is_built_in,
                        base_style,
                        custom_files: raw.custom_files.clone(),
                        custom_file_names: raw.custom_file_names.clone(),
                    },
                );
            }
        }
    }

    let candidate_active = if let Some(active_id) = &audio.active_bundle_id {
        if merged_bundles.contains_key(active_id) {
            active_id.clone()
        } else {
            audio.timbre.as_str().to_string()
        }
    } else {
        audio.timbre.as_str().to_string()
    };

    // One-time migration of legacy top-level customSounds into active bundle only (prevents cross-bundle bleed)
    if !has_stored_bundles {
        if let Some(legacy_sounds) = &audio.custom_sounds {
            if let Some(target) = merged_bundles.get_mut(&candidate_active) {
                for ch in SoundChannel::ALL {
                    if let Some(legacy_path) = legacy_sounds.get(&ch) {
                        if !legacy_path.trim().is_empty() {
                            target.custom_files.insert(ch, legacy_path.clone());
                            if let Some(names) = &audio.custom_sound_names {
                                if let Some(legacy_name) = names.get(&ch) {
                                    if !legacy_name.trim().is_empty() {
                                        target.custom_file_names.insert(ch, legacy_name.clone());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let active_bundle = merged_bundles
        .get(&candidate_active)
        .or_else(|| merged_bundles.get("water"))
        .cloned()
        .expect("water built-in bundle always exists");

    let synced_timbre = active_bundle
        .base_style
        .to_timbre()
        .unwrap_or(AudioTimbre::Water);

    AudioSettings {
        muted: audio.muted,
        master_volume: audio.master_volume,
        enable_ui_tactile: audio.enable_ui_tactile,
        enable_progress_and_stamp: audio.enable_progress_and_stamp,
        enable_rain_bounce: audio.enable_rain_bounce,
        timbre: synced_timbre,
        active_bundle_id: Some(active_bundle.id),
        sound_bundles: Some(merged_bundles),
        custom_sounds: None,
        custom_sound_names: None,
    }
}

pub fn resolve_active_sound_bundle(audio: &AudioSettings) -> SoundBundle {
    let normalized = normalize_audio_bundles(audio);
    let id = normalized.active_bundle_id.as_deref().unwrap_or("water");
    let bundles = normalized
        .sound_bundles
        .expect("normalize_audio_bundles populates sound_bundles");
    bundles
        .get(id)
        .or_else(|| bundles.get("water"))
        .cloned()
        .expect("water built-in bundle always exists")
}
