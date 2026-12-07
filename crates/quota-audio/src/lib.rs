//! Pure-Rust Foley DSP synthesizer, in-memory polyphonic `rodio` player,
//! and ffmpeg-free `symphonia` + `hound` custom sound transcoder for Quota Memes.

pub mod player;
pub mod synth;
pub mod transcode;

pub use player::FoleyAudioPlayer;
pub use synth::{synth_progress_fill, synth_rain_bounce, synth_stamp_ding, synth_ui_tactile};
pub use transcode::{clear_custom_sound, delete_bundle_sounds, import_custom_sound};

pub const SAMPLE_RATE: u32 = 22050;
pub const MAX_BOUNCE_VOICES_PER_SEC: usize = 8;
pub const VALID_SLOTS: [&str; 4] = ["ui", "progress", "stamp", "bounce"];
pub const ALLOWED_AUDIO_EXTS: [&str; 7] =
    [".wav", ".mp3", ".ogg", ".flac", ".m4a", ".webm", ".opus"];

/// Sanitize a bundle ID into a filesystem-safe directory name.
/// Matches Python's `re.sub(r"[^a-zA-Z0-9_-]+", "-", str(bundle_id or "water")).strip("-") or "water"`.
pub fn safe_bundle_dir_name(bundle_id: &str) -> String {
    let input = if bundle_id.is_empty() {
        "water"
    } else {
        bundle_id
    };

    let mut out = String::with_capacity(input.len());
    let mut prev_replaced = false;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            out.push(ch);
            prev_replaced = false;
        } else if !prev_replaced {
            out.push('-');
            prev_replaced = true;
        }
    }

    let trimmed = out.trim_matches('-');
    if trimmed.is_empty() {
        "water".to_string()
    } else {
        trimmed.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use quota_core::models::{AudioSettings, AudioTimbre, SoundBundle, SoundBundleFallback, SoundChannel};
    use std::collections::BTreeMap;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn unique_temp_dir(label: &str) -> PathBuf {
        let id = TEST_DIR_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "quota_audio_test_{label}_{}_{}",
            std::process::id(),
            id
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    fn write_test_wav(path: &std::path::Path, channels: u16, sample_rate: u32, duration_sec: f32) {
        let spec = hound::WavSpec {
            channels,
            sample_rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::create(path, spec).expect("create test wav");
        let frames = (sample_rate as f32 * duration_sec) as usize;
        for i in 0..frames {
            let t = i as f32 / sample_rate as f32;
            let sample = ((2.0 * std::f32::consts::PI * 440.0 * t).sin() * 0.5 * 32767.0) as i16;
            for _ in 0..channels {
                writer.write_sample(sample).expect("write wav sample");
            }
        }
        writer.finalize().expect("finalize test wav");
    }

    #[test]
    fn safe_bundle_dir_name_sanitizes_properly() {
        assert_eq!(safe_bundle_dir_name(""), "water");
        assert_eq!(safe_bundle_dir_name("---"), "water");
        assert_eq!(safe_bundle_dir_name("water"), "water");
        assert_eq!(safe_bundle_dir_name("wood-paper"), "wood-paper");
        assert_eq!(safe_bundle_dir_name("My Bundle!! 123"), "My-Bundle-123");
        assert_eq!(safe_bundle_dir_name("../evil/path"), "evil-path");
        assert_eq!(safe_bundle_dir_name("custom_1-a"), "custom_1-a");
    }

    #[test]
    fn all_builtin_timbres_and_slots_are_non_empty_finite_and_bounded() {
        let timbres = ["water", "wood-paper", "arcade-8bit", "minimal"];
        for timbre in timbres {
            let ui = synth_ui_tactile(timbre, 0.35);
            let progress = synth_progress_fill(0.65, timbre, 0.42);
            let stamp = synth_stamp_ding(timbre, 0.50);
            let bounce_small = synth_rain_bounce(1, timbre, 0.34);
            let bounce_mid = synth_rain_bounce(10, timbre, 0.34);
            let bounce_big = synth_rain_bounce(50, timbre, 0.34);

            for (label, samples) in [
                ("ui", ui),
                ("progress", progress),
                ("stamp", stamp),
                ("bounce_1", bounce_small),
                ("bounce_10", bounce_mid),
                ("bounce_50", bounce_big),
            ] {
                assert!(
                    !samples.is_empty(),
                    "Expected non-empty samples for {timbre}/{label}"
                );
                for &s in &samples {
                    assert!(
                        s.is_finite() && (-1.0..=1.0).contains(&s),
                        "Sample {s} out of bounds for {timbre}/{label}"
                    );
                }
            }
        }
    }

    #[test]
    fn silent_timbre_returns_empty_for_all_slots() {
        assert!(synth_ui_tactile("silent", 0.5).is_empty());
        assert!(synth_progress_fill(0.5, "silent", 0.5).is_empty());
        assert!(synth_stamp_ding("silent", 0.5).is_empty());
        assert!(synth_rain_bounce(1, "silent", 0.5).is_empty());
    }

    #[test]
    fn bounce_throttle_drops_ninth_voice_within_one_second() {
        let player = FoleyAudioPlayer::new();
        let cfg = AudioSettings {
            muted: false,
            master_volume: 70,
            enable_ui_tactile: true,
            enable_progress_and_stamp: true,
            enable_rain_bounce: true,
            timbre: AudioTimbre::Water,
            ..Default::default()
        };

        for i in 0..MAX_BOUNCE_VOICES_PER_SEC {
            assert!(
                player.play_bounce(1, &cfg),
                "Bounce #{} should be accepted within limit",
                i + 1
            );
        }
        assert!(
            !player.play_bounce(1, &cfg),
            "9th bounce within 1 second must be throttled"
        );
    }

    #[test]
    fn import_resamples_caps_at_6s_and_isolates_bundles() {
        let tmp = unique_temp_dir("isolation");
        let src_wav = tmp.join("source_stereo_44k_7s.wav");
        // Generate a 7.5-second stereo 44100 Hz WAV
        write_test_wav(&src_wav, 2, 44100, 7.5);

        // Import into bundle A (stamp + ui)
        let (dest_a_stamp, orig_name) =
            import_custom_sound("stamp", &src_wav, &tmp, "custom-bundle-a")
                .expect("import stamp into bundle A");
        assert_eq!(orig_name, "source_stereo_44k_7s.wav");
        assert!(dest_a_stamp.is_file());
        assert!(dest_a_stamp
            .to_string_lossy()
            .contains("custom-bundle-a"));

        // Verify resampled to mono 22050 Hz 16-bit PCM and capped at 6.0 seconds
        {
            let reader = hound::WavReader::open(&dest_a_stamp).expect("open imported wav");
            let spec = reader.spec();
            assert_eq!(spec.channels, 1);
            assert_eq!(spec.sample_rate, SAMPLE_RATE);
            assert_eq!(spec.bits_per_sample, 16);
            assert_eq!(spec.sample_format, hound::SampleFormat::Int);
            assert_eq!(reader.len(), SAMPLE_RATE * 6);
        }

        let (dest_a_ui, _) = import_custom_sound("ui", &src_wav, &tmp, "custom-bundle-a")
            .expect("import ui into bundle A");
        assert!(dest_a_ui.is_file());

        // Import into bundle B (stamp only)
        let (dest_b_stamp, _) = import_custom_sound("stamp", &src_wav, &tmp, "custom-bundle-b")
            .expect("import stamp into bundle B");
        assert!(dest_b_stamp.is_file());
        assert_ne!(dest_a_stamp, dest_b_stamp);

        // Verify strict per-bundle isolation in FoleyAudioPlayer
        let player = FoleyAudioPlayer::new();
        let mut bundles = BTreeMap::new();
        let mut a_files = BTreeMap::new();
        a_files.insert(
            SoundChannel::Stamp,
            dest_a_stamp.to_string_lossy().to_string(),
        );
        bundles.insert(
            "custom-bundle-a".to_string(),
            SoundBundle {
                id: "custom-bundle-a".to_string(),
                name: "Bundle A".to_string(),
                is_custom: true,
                base_style: SoundBundleFallback::Silent,
                custom_files: a_files,
                custom_file_names: BTreeMap::new(),
            },
        );
        bundles.insert(
            "custom-bundle-empty".to_string(),
            SoundBundle {
                id: "custom-bundle-empty".to_string(),
                name: "Bundle Empty".to_string(),
                is_custom: true,
                base_style: SoundBundleFallback::Silent,
                custom_files: BTreeMap::new(),
                custom_file_names: BTreeMap::new(),
            },
        );

        let cfg_a = AudioSettings {
            muted: false,
            master_volume: 70,
            enable_progress_and_stamp: true,
            active_bundle_id: Some("custom-bundle-a".to_string()),
            sound_bundles: Some(bundles.clone()),
            ..Default::default()
        };
        assert!(player.play_stamp(&cfg_a));

        let cfg_empty = AudioSettings {
            muted: false,
            master_volume: 70,
            enable_progress_and_stamp: true,
            active_bundle_id: Some("custom-bundle-empty".to_string()),
            sound_bundles: Some(bundles),
            ..Default::default()
        };
        // Bundle empty has base_style=silent and no custom files -> must NOT leak bundle A's file
        assert!(!player.play_stamp(&cfg_empty));

        // clear_custom_sound deletes ONLY that slot in bundle A
        assert!(clear_custom_sound("ui", &tmp, "custom-bundle-a").unwrap());
        assert!(!dest_a_ui.exists());
        assert!(dest_a_stamp.exists());
        assert!(dest_b_stamp.exists());
        assert!(!clear_custom_sound("ui", &tmp, "custom-bundle-a").unwrap());

        // delete_bundle_sounds deletes ONLY bundle A's folder, leaving bundle B intact
        assert!(delete_bundle_sounds("custom-bundle-a", &tmp).unwrap());
        assert!(!tmp.join("sounds").join("custom-bundle-a").exists());
        assert!(dest_b_stamp.exists());
        assert!(!delete_bundle_sounds("custom-bundle-a", &tmp).unwrap());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn player_self_test_and_mute_controls_work() {
        let player = FoleyAudioPlayer::new();
        let msg = player.self_test().expect("self_test should pass");
        assert!(msg.contains("PASS"));

        let muted_cfg = AudioSettings {
            muted: true,
            master_volume: 80,
            enable_ui_tactile: true,
            enable_progress_and_stamp: true,
            enable_rain_bounce: true,
            timbre: AudioTimbre::Water,
            ..Default::default()
        };
        assert!(!player.play_ui(&muted_cfg));
        assert!(!player.play_progress(0.5, &muted_cfg));
        assert!(!player.play_stamp(&muted_cfg));
        assert!(!player.play_bounce(1, &muted_cfg));
        assert!(!player.play_bundle_preview(&muted_cfg));
        assert!(!player.play_preview_slot("stamp", &muted_cfg));

        // Channel disables are overridden by play_preview_slot
        let disabled_channels_cfg = AudioSettings {
            muted: false,
            master_volume: 70,
            enable_ui_tactile: false,
            enable_progress_and_stamp: false,
            enable_rain_bounce: false,
            timbre: AudioTimbre::Arcade8Bit,
            ..Default::default()
        };
        assert!(!player.play_stamp(&disabled_channels_cfg));
        assert!(player.play_preview_slot("stamp", &disabled_channels_cfg));
        assert!(player.play_preview_slot("ui", &disabled_channels_cfg));
        assert!(player.play_preview_slot("progress", &disabled_channels_cfg));
        assert!(player.play_preview_slot("bounce", &disabled_channels_cfg));
    }
}
