use crate::commands::{notify_config_changed, parse_on_off};
use quota_audio::{
    clear_custom_sound, delete_bundle_sounds, import_custom_sound, FoleyAudioPlayer,
};
use quota_core::models::{AudioTimbre, SoundBundleFallback, SoundChannel};
use quota_core::sound_bundles::{
    create_custom_sound_bundle, is_built_in_bundle_id, normalize_audio_bundles,
};
use quota_core::storage::{get_data_dir, load_plugin_config, save_plugin_config};
use std::path::Path;
use std::time::Duration;

fn parse_fallback(raw: &str) -> SoundBundleFallback {
    match raw {
        "water" => SoundBundleFallback::Water,
        "wood-paper" => SoundBundleFallback::WoodPaper,
        "arcade-8bit" => SoundBundleFallback::Arcade8Bit,
        "minimal" => SoundBundleFallback::Minimal,
        _ => SoundBundleFallback::Silent,
    }
}

fn fallback_as_str(fb: SoundBundleFallback) -> &'static str {
    match fb {
        SoundBundleFallback::Silent => "silent",
        SoundBundleFallback::Water => "water",
        SoundBundleFallback::WoodPaper => "wood-paper",
        SoundBundleFallback::Arcade8Bit => "arcade-8bit",
        SoundBundleFallback::Minimal => "minimal",
    }
}

fn parse_slot(raw: &str) -> Option<(SoundChannel, &'static str)> {
    match raw {
        "ui" => Some((SoundChannel::Ui, "ui")),
        "progress" => Some((SoundChannel::Progress, "progress")),
        "stamp" => Some((SoundChannel::Stamp, "stamp")),
        "bounce" => Some((SoundChannel::Bounce, "bounce")),
        _ => None,
    }
}

fn on_off_vi(b: bool) -> &'static str {
    if b { "Bật" } else { "Tắt" }
}

pub fn handle_audio(args: &[String]) -> i32 {
    let data_dir = get_data_dir();
    let mut config = load_plugin_config(&data_dir);
    let sub = args.first().map(|s| s.to_lowercase()).unwrap_or_default();

    if sub == "--self-test" {
        let player = FoleyAudioPlayer::new();
        return match player.self_test() {
            Ok(msg) => {
                println!("{msg}");
                0
            }
            Err(err) => {
                eprintln!("{err}");
                1
            }
        };
    }

    if sub.is_empty() || sub == "status" {
        let a = &config.audio;
        let state_str = if a.muted {
            "Đang tắt".to_string()
        } else {
            format!("Đang bật ({}%)", a.master_volume)
        };
        println!(
            "Âm thanh: {} · Chất âm: {} · UI: {} · Tích lũy/Chốt: {} · Mưa nảy: {}",
            state_str,
            a.timbre.as_str(),
            on_off_vi(a.enable_ui_tactile),
            on_off_vi(a.enable_progress_and_stamp),
            on_off_vi(a.enable_rain_bounce),
        );
        return 0;
    }

    match sub.as_str() {
        "mute" | "off" => {
            config.audio.muted = true;
        }
        "unmute" | "on" => {
            config.audio.muted = false;
        }
        "volume" | "vol" => {
            let parsed = args
                .get(1)
                .and_then(|s| s.trim().parse::<i32>().ok())
                .filter(|&v| (0..=100).contains(&v));
            let Some(v) = parsed else {
                eprintln!("Âm lượng phải là số từ 0 đến 100.");
                return 1;
            };
            config.audio.master_volume = v as u32;
            if v > 0 {
                config.audio.muted = false;
            }
        }
        "bundle" | "pack" => {
            config.audio = normalize_audio_bundles(&config.audio);
            let action = args
                .get(1)
                .map(|s| s.to_lowercase())
                .unwrap_or_else(|| "list".to_string());

            if action == "list" {
                let active_id = config.audio.active_bundle_id.as_deref().unwrap_or("");
                if let Some(bundles) = &config.audio.sound_bundles {
                    for b in bundles.values() {
                        let mark = if b.id == active_id { "*" } else { " " };
                        let files_count = b.custom_files.len();
                        let kind = if b.is_custom {
                            format!("custom, fallback={}", fallback_as_str(b.base_style))
                        } else {
                            "built-in".to_string()
                        };
                        println!(
                            " {} {:<20} {} ({}, {} file)",
                            mark, b.id, b.name, kind, files_count
                        );
                    }
                }
                return 0;
            }

            if action == "create" {
                let fb_idx = args.iter().position(|a| a == "--fallback");
                let fallback_raw = fb_idx
                    .and_then(|i| args.get(i + 1))
                    .map(|s| s.to_lowercase())
                    .unwrap_or_else(|| "silent".to_string());
                let fallback = parse_fallback(&fallback_raw);

                let name_tokens: Vec<&str> = args
                    .iter()
                    .enumerate()
                    .skip(2)
                    .filter(|(idx, _)| {
                        fb_idx.map(|fi| *idx != fi && *idx != fi + 1).unwrap_or(true)
                    })
                    .map(|(_, s)| s.as_str())
                    .collect();
                let bundle_name = name_tokens.join(" ").trim().to_string();
                if bundle_name.is_empty() {
                    eprintln!("Usage: quota-meme audio bundle create <name> [--fallback silent|water|wood-paper|arcade-8bit|minimal]");
                    return 1;
                }

                let created = create_custom_sound_bundle(&bundle_name, fallback);
                let created_id = created.id.clone();
                let created_name = created.name.clone();
                let created_fb = fallback_as_str(created.base_style);

                if let Some(bundles) = config.audio.sound_bundles.as_mut() {
                    bundles.insert(created_id.clone(), created);
                }
                config.audio.active_bundle_id = Some(created_id.clone());
                config.audio = normalize_audio_bundles(&config.audio);
                let _ = save_plugin_config(&config, &data_dir);
                notify_config_changed(&data_dir);
                println!(
                    "Đã tạo & kích hoạt gói âm thanh \"{created_name}\" ({created_id}, fallback={created_fb})."
                );
                return 0;
            }

            if action == "delete" {
                let target_id = args.get(2).map(String::as_str).unwrap_or("");
                let exists = config
                    .audio
                    .sound_bundles
                    .as_ref()
                    .map(|m| m.contains_key(target_id))
                    .unwrap_or(false);
                if target_id.is_empty() || is_built_in_bundle_id(target_id) || !exists {
                    eprintln!("Chỉ có thể xóa gói tùy chỉnh tồn tại (không thể xóa 4 gói mẫu).");
                    return 1;
                }
                let _ = delete_bundle_sounds(target_id, &data_dir);
                if let Some(bundles) = config.audio.sound_bundles.as_mut() {
                    bundles.remove(target_id);
                }
                if config.audio.active_bundle_id.as_deref() == Some(target_id) {
                    config.audio.active_bundle_id = Some("water".to_string());
                }
                config.audio = normalize_audio_bundles(&config.audio);
                let _ = save_plugin_config(&config, &data_dir);
                notify_config_changed(&data_dir);
                println!("Đã xóa gói âm thanh \"{target_id}\".");
                return 0;
            }

            // Switch active bundle by id
            let target_id = args.get(1).map(String::as_str).unwrap_or("");
            let exists = config
                .audio
                .sound_bundles
                .as_ref()
                .map(|m| m.contains_key(target_id))
                .unwrap_or(false);
            if !exists {
                eprintln!(
                    "Không tìm thấy gói âm thanh \"{target_id}\". Chạy \"quota-meme audio bundle list\"."
                );
                return 1;
            }
            config.audio.active_bundle_id = Some(target_id.to_string());
            config.audio = normalize_audio_bundles(&config.audio);
        }
        "timbre" | "profile" | "style" => {
            let raw = args.get(1).map(|s| s.to_lowercase()).unwrap_or_default();
            let next = match raw.as_str() {
                "water" | "nuoc" | "nước" => Some(AudioTimbre::Water),
                "wood-paper" | "wood" | "moc" => Some(AudioTimbre::WoodPaper),
                "arcade-8bit" | "8bit" | "arcade" => Some(AudioTimbre::Arcade8Bit),
                "minimal" | "toigian" => Some(AudioTimbre::Minimal),
                _ => None,
            };
            let Some(timbre) = next else {
                eprintln!(
                    "Chất âm hợp lệ / Valid timbres: water | wood-paper | arcade-8bit | minimal."
                );
                return 1;
            };
            config.audio.timbre = timbre;
            config.audio.active_bundle_id = Some(timbre.as_str().to_string());
            config.audio = normalize_audio_bundles(&config.audio);
        }
        "ui" | "progress" | "bounce" => {
            let Some(flag) = parse_on_off(args.get(1).map(String::as_str)) else {
                eprintln!("Vui lòng dùng \"quota-meme audio {sub} on|off\".");
                return 1;
            };
            match sub.as_str() {
                "ui" => config.audio.enable_ui_tactile = flag,
                "progress" => config.audio.enable_progress_and_stamp = flag,
                "bounce" => config.audio.enable_rain_bounce = flag,
                _ => {}
            }
        }
        "custom" => {
            config.audio = normalize_audio_bundles(&config.audio);
            let slot_raw = args.get(1).map(|s| s.to_lowercase()).unwrap_or_default();
            let target = args.get(2).map(String::as_str);
            let b_flag_idx = args.iter().position(|a| a == "--bundle");
            let bundle_id = b_flag_idx
                .and_then(|i| args.get(i + 1))
                .cloned()
                .or_else(|| config.audio.active_bundle_id.clone())
                .unwrap_or_else(|| "water".to_string());

            let (Some((slot_ch, slot_str)), Some(target_str)) = (parse_slot(&slot_raw), target)
            else {
                eprintln!(
                    "Cách dùng: quota-meme audio custom <ui|progress|stamp|bounce> <đường_dẫn_file | clear> [--bundle <id>]"
                );
                return 1;
            };

            let has_bundle = config
                .audio
                .sound_bundles
                .as_ref()
                .map(|m| m.contains_key(&bundle_id))
                .unwrap_or(false);
            if !has_bundle {
                eprintln!("Không tìm thấy gói âm thanh \"{bundle_id}\".");
                return 1;
            }

            let target_lower = target_str.to_lowercase();
            if matches!(
                target_lower.as_str(),
                "clear" | "reset" | "default" | "none" | "xoa" | "xóa"
            ) {
                let _ = clear_custom_sound(slot_str, &data_dir, &bundle_id);
                if let Some(bundle) = config
                    .audio
                    .sound_bundles
                    .as_mut()
                    .and_then(|m| m.get_mut(&bundle_id))
                {
                    bundle.custom_files.remove(&slot_ch);
                    bundle.custom_file_names.remove(&slot_ch);
                }
                let _ = save_plugin_config(&config, &data_dir);
                notify_config_changed(&data_dir);
                println!("Đã xóa âm thanh cá nhân kênh \"{slot_str}\" trong gói \"{bundle_id}\".");
                return 0;
            }

            match import_custom_sound(slot_str, Path::new(target_str), &data_dir, &bundle_id) {
                Ok((dest_path, orig_name)) => {
                    if let Some(bundle) = config
                        .audio
                        .sound_bundles
                        .as_mut()
                        .and_then(|m| m.get_mut(&bundle_id))
                    {
                        bundle
                            .custom_files
                            .insert(slot_ch, dest_path.to_string_lossy().into_owned());
                        bundle.custom_file_names.insert(slot_ch, orig_name.clone());
                    }
                    let _ = save_plugin_config(&config, &data_dir);
                    notify_config_changed(&data_dir);
                    println!(
                        "Đã gắn âm thanh cá nhân cho kênh \"{slot_str}\" trong gói \"{bundle_id}\": {orig_name}"
                    );
                    return 0;
                }
                Err(err) => {
                    eprintln!("Không thể nhập âm thanh cá nhân: {err}");
                    return 1;
                }
            }
        }
        "test" => {
            let slot = args.get(1).map(String::as_str).unwrap_or("bundle");
            let active_label = config
                .audio
                .active_bundle_id
                .as_deref()
                .unwrap_or(config.audio.timbre.as_str());
            let player = FoleyAudioPlayer::new();
            let played = player.play_preview_slot(slot, &config.audio);
            println!(
                "Đang phát thử âm thanh \"{}\" (gói {}, {}%).",
                slot, active_label, config.audio.master_volume
            );
            if played {
                std::thread::sleep(Duration::from_millis(650));
            }
            return 0;
        }
        _ => {
            eprintln!("Lệnh audio không hợp lệ: \"{sub}\".");
            return 1;
        }
    }

    let _ = save_plugin_config(&config, &data_dir);
    notify_config_changed(&data_dir);
    let vol_str = if config.audio.muted {
        "Tắt".to_string()
    } else {
        format!("{}%", config.audio.master_volume)
    };
    println!(
        "Đã cập nhật âm thanh: {} · {} (UI:{} · Chốt:{} · Mưa:{})",
        vol_str,
        config.audio.timbre.as_str(),
        on_off_vi(config.audio.enable_ui_tactile),
        on_off_vi(config.audio.enable_progress_and_stamp),
        on_off_vi(config.audio.enable_rain_bounce),
    );
    0
}
