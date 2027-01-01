use crate::{safe_bundle_dir_name, ALLOWED_AUDIO_EXTS, SAMPLE_RATE, VALID_SLOTS};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

const MAX_IMPORT_SECONDS: usize = 6;

/// Decode any audio file supported by `symphonia` into mono `f32` samples + source sample rate.
/// Stops reading after `max_seconds` of audio if `Some`.
fn decode_mono_with_symphonia(
    path: &Path,
    max_seconds: Option<f64>,
) -> Result<(u32, Vec<f32>), String> {
    let file = File::open(path).map_err(|e| format!("Failed to open audio file: {e}"))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(&ext.to_ascii_lowercase());
    }

    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|e| format!("Symphonia probe failed: {e}"))?;

    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| "No supported audio track found".to_string())?;

    let track_id = track.id;
    let mut src_rate = track.codec_params.sample_rate.unwrap_or(SAMPLE_RATE);

    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|e| format!("Symphonia decoder init failed: {e}"))?;

    let mut mono: Vec<f32> = Vec::new();
    let mut sample_buf: Option<SampleBuffer<f32>> = None;
    let mut consecutive_decode_errors = 0usize;

    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymphoniaError::IoError(ref err))
                if err.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(_) => break,
        };

        if packet.track_id() != track_id {
            continue;
        }

        match decoder.decode(&packet) {
            Ok(decoded) => {
                consecutive_decode_errors = 0;
                let spec = *decoded.spec();
                src_rate = spec.rate.max(1);
                let channels = spec.channels.count().max(1);

                let buf = sample_buf.get_or_insert_with(|| {
                    SampleBuffer::<f32>::new(decoded.capacity() as u64, spec)
                });
                if buf.capacity() < decoded.capacity() * channels {
                    *buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
                }
                buf.copy_interleaved_ref(decoded);

                let interleaved = buf.samples();
                if channels == 1 {
                    mono.extend_from_slice(interleaved);
                } else {
                    let inv_ch = 1.0 / (channels as f32);
                    for frame in interleaved.chunks_exact(channels) {
                        let sum: f32 = frame.iter().copied().sum();
                        mono.push(sum * inv_ch);
                    }
                }

                if let Some(limit_sec) = max_seconds {
                    let max_src_samples = ((src_rate as f64) * (limit_sec + 0.25)) as usize;
                    if mono.len() >= max_src_samples {
                        break;
                    }
                }
            }
            Err(SymphoniaError::DecodeError(_)) => {
                consecutive_decode_errors += 1;
                if consecutive_decode_errors > 16 {
                    break;
                }
                continue;
            }
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(SymphoniaError::IoError(ref err))
                if err.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(e) => return Err(format!("Symphonia decode error: {e}")),
        }
    }

    if mono.is_empty() {
        return Err("Audio file contained no decodable samples".to_string());
    }

    Ok((src_rate, mono))
}

/// Linear resample mono `f32` audio from `src_rate` to `dst_rate`.
fn linear_resample(samples: &[f32], src_rate: u32, dst_rate: u32) -> Vec<f32> {
    if samples.is_empty() || src_rate == 0 || dst_rate == 0 {
        return Vec::new();
    }
    if src_rate == dst_rate {
        return samples.to_vec();
    }
    let ratio = (src_rate as f64) / (dst_rate as f64);
    let out_len = ((samples.len() as f64) / ratio).round().max(1.0) as usize;
    let mut out = Vec::with_capacity(out_len);
    let last_idx = samples.len() - 1;

    for i in 0..out_len {
        let pos = (i as f64) * ratio;
        let idx = (pos.floor() as usize).min(last_idx);
        let next = (idx + 1).min(last_idx);
        let frac = (pos - (idx as f64)) as f32;
        let s = samples[idx] * (1.0 - frac) + samples[next] * frac;
        out.push(s);
    }
    out
}

/// Write mono `f32` samples as 16-bit PCM WAV at `SAMPLE_RATE` (22050 Hz) via `hound`.
fn write_mono_wav_16bit(dest: &Path, samples: &[f32]) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: SAMPLE_RATE,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer =
        hound::WavWriter::create(dest, spec).map_err(|e| format!("Failed to create WAV: {e}"))?;
    for &s in samples {
        let clamped = if s.is_finite() {
            s.clamp(-1.0, 1.0)
        } else {
            0.0
        };
        let pcm = (clamped * 32767.0) as i16;
        writer
            .write_sample(pcm)
            .map_err(|e| format!("Failed to write WAV sample: {e}"))?;
    }
    writer
        .finalize()
        .map_err(|e| format!("Failed to finalize WAV: {e}"))?;
    Ok(())
}

/// Load a WAV or other supported audio file directly into memory for `rodio` playback.
pub(crate) fn load_audio_file_f32(path: &Path) -> Result<(u16, u32, Vec<f32>), String> {
    // Fast path: standard WAV via `hound`
    if let Ok(mut reader) = hound::WavReader::open(path) {
        let spec = reader.spec();
        let channels = spec.channels.max(1);
        let sample_rate = spec.sample_rate.max(1);
        let samples: Result<Vec<f32>, String> = match spec.sample_format {
            hound::SampleFormat::Float => reader
                .samples::<f32>()
                .map(|r| r.map_err(|e| e.to_string()))
                .collect(),
            hound::SampleFormat::Int => {
                let bits = spec.bits_per_sample.clamp(1, 32);
                let max_val = ((1_i64 << (bits - 1)) - 1) as f32;
                reader
                    .samples::<i32>()
                    .map(|r| r.map(|v| (v as f32) / max_val).map_err(|e| e.to_string()))
                    .collect()
            }
        };
        if let Ok(buf) = samples {
            if !buf.is_empty() {
                return Ok((channels, sample_rate, buf));
            }
        }
    }

    // Fallback: decode any symphonia-supported container to mono f32
    let (rate, mono) = decode_mono_with_symphonia(path, None)?;
    Ok((1, rate, mono))
}

/// Import a custom audio file for a specific slot and bundle with strict per-bundle isolation.
///
/// Output path: `<data_dir>/sounds/<safe_bundle_dir_name(bundle_id)>/<slot>.wav`
/// Decodes via `symphonia` -> mono f32 -> linear resample to 22050 Hz -> cap at 6.0s -> 16-bit PCM WAV via `hound`.
/// Falls back to `ffmpeg` if `symphonia` cannot decode an exotic container.
pub fn import_custom_sound(
    slot: &str,
    source_path: &Path,
    data_dir: &Path,
    bundle_id: &str,
) -> Result<(PathBuf, String), String> {
    if !VALID_SLOTS.contains(&slot) {
        return Err(format!(
            "Invalid sound slot: {slot}. Expected one of: ui | progress | stamp | bounce"
        ));
    }
    if !source_path.is_file() {
        return Err(format!(
            "Audio file not found: {}",
            source_path.display()
        ));
    }

    let ext_lower = source_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| format!(".{}", e.to_ascii_lowercase()))
        .unwrap_or_default();

    if !ALLOWED_AUDIO_EXTS.contains(&ext_lower.as_str()) {
        return Err(format!(
            "Unsupported audio format ({ext_lower}). Supported: .wav, .mp3, .ogg, .flac, .m4a, .webm, .opus"
        ));
    }

    let orig_name = source_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("custom.wav")
        .to_string();

    let safe_bid = safe_bundle_dir_name(bundle_id);
    let sounds_dir = data_dir.join("sounds").join(safe_bid);
    std::fs::create_dir_all(&sounds_dir)
        .map_err(|e| format!("Failed to create bundle sound directory: {e}"))?;
    let dest = sounds_dir.join(format!("{slot}.wav"));

    // Primary path: pure-Rust ffmpeg-free transcode via symphonia + hound
    match decode_mono_with_symphonia(source_path, Some(MAX_IMPORT_SECONDS as f64)) {
        Ok((src_rate, mono)) => {
            let mut resampled = linear_resample(&mono, src_rate, SAMPLE_RATE);
            let max_samples = (SAMPLE_RATE as usize) * MAX_IMPORT_SECONDS;
            if resampled.len() > max_samples {
                resampled.truncate(max_samples);
            }
            write_mono_wav_16bit(&dest, &resampled)?;
            Ok((dest, orig_name))
        }
        Err(symphonia_err) => {
            // Fallback for exotic containers (e.g. opus/webm) if ffmpeg is on PATH
            let output = Command::new("ffmpeg")
                .args([
                    "-y",
                    "-i",
                    &source_path.to_string_lossy(),
                    "-ac",
                    "1",
                    "-ar",
                    &SAMPLE_RATE.to_string(),
                    "-t",
                    &MAX_IMPORT_SECONDS.to_string(),
                    "-sample_fmt",
                    "s16",
                    &dest.to_string_lossy(),
                ])
                .stdout(Stdio::null())
                .stderr(Stdio::piped())
                .output();

            match output {
                Ok(out) if out.status.success() && dest.is_file() => Ok((dest, orig_name)),
                Ok(out) => {
                    let stderr = String::from_utf8_lossy(&out.stderr);
                    // Cut on a char boundary: ffmpeg echoes file names, which may be non-ASCII.
                    let mut cut = stderr.len().saturating_sub(200);
                    while !stderr.is_char_boundary(cut) {
                        cut += 1;
                    }
                    let tail = &stderr[cut..];
                    Err(format!(
                        "Could not decode audio ({symphonia_err}); ffmpeg fallback also failed: {tail}"
                    ))
                }
                Err(_) => Err(format!(
                    "Could not decode audio ({symphonia_err}); ffmpeg not found on PATH"
                )),
            }
        }
    }
}

/// Delete a single custom sound slot WAV for a specific bundle.
/// Returns `Ok(true)` if the file existed and was removed, `Ok(false)` if it did not exist.
pub fn clear_custom_sound(
    slot: &str,
    data_dir: &Path,
    bundle_id: &str,
) -> Result<bool, String> {
    if !VALID_SLOTS.contains(&slot) {
        return Err(format!(
            "Invalid sound slot: {slot}. Expected one of: ui | progress | stamp | bounce"
        ));
    }
    let safe_bid = safe_bundle_dir_name(bundle_id);
    let dest = data_dir
        .join("sounds")
        .join(safe_bid)
        .join(format!("{slot}.wav"));
    if dest.exists() {
        std::fs::remove_file(&dest)
            .map_err(|e| format!("Failed to remove custom sound {}: {e}", dest.display()))?;
        Ok(true)
    } else {
        Ok(false)
    }
}

/// Delete the entire isolated sound directory for a bundle.
/// Returns `Ok(true)` if the directory existed and was removed, `Ok(false)` if it did not exist.
pub fn delete_bundle_sounds(bundle_id: &str, data_dir: &Path) -> Result<bool, String> {
    let safe_bid = safe_bundle_dir_name(bundle_id);
    let target = data_dir.join("sounds").join(safe_bid);
    if target.is_dir() {
        std::fs::remove_dir_all(&target)
            .map_err(|e| format!("Failed to delete bundle sounds {}: {e}", target.display()))?;
        Ok(true)
    } else {
        Ok(false)
    }
}
