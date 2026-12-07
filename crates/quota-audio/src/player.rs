use crate::synth::{
    synth_progress_fill, synth_rain_bounce, synth_stamp_ding, synth_ui_tactile,
};
use crate::transcode::load_audio_file_f32;
use crate::{MAX_BOUNCE_VOICES_PER_SEC, SAMPLE_RATE};
use quota_core::models::{AudioSettings, AudioTimbre, SoundBundleFallback, SoundChannel};
use std::collections::{BTreeMap, VecDeque};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const BUILTIN_STYLES: [&str; 4] = ["water", "wood-paper", "arcade-8bit", "minimal"];

enum AudioCmd {
    PlayBuffer {
        channels: u16,
        sample_rate: u32,
        samples: Vec<f32>,
        volume: f32,
    },
    Shutdown,
}

struct PlayerInner {
    tx: Mutex<Option<mpsc::Sender<AudioCmd>>>,
    worker: Mutex<Option<thread::JoinHandle<()>>>,
    bounce_ts: Mutex<VecDeque<Instant>>,
    has_device: Arc<AtomicBool>,
}

impl Drop for PlayerInner {
    fn drop(&mut self) {
        if let Ok(mut tx_guard) = self.tx.lock() {
            if let Some(tx) = tx_guard.take() {
                let _ = tx.send(AudioCmd::Shutdown);
            }
        }
        if let Ok(mut worker_guard) = self.worker.lock() {
            if let Some(handle) = worker_guard.take() {
                let _ = handle.join();
            }
        }
    }
}

/// Thread-safe, headless-safe polyphonic Foley audio player backed by `rodio`.
#[derive(Clone)]
pub struct FoleyAudioPlayer {
    inner: Arc<PlayerInner>,
}

// Compile-time guarantee that FoleyAudioPlayer is Send + Sync.
const _: fn() = || {
    fn assert_send_sync<T: Send + Sync>() {}
    assert_send_sync::<FoleyAudioPlayer>();
};

impl Default for FoleyAudioPlayer {
    fn default() -> Self {
        Self::new()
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

fn volume_ratio(audio_cfg: &AudioSettings) -> f32 {
    if audio_cfg.muted {
        return 0.0;
    }
    (audio_cfg.master_volume as f32 / 100.0).clamp(0.0, 1.0)
}

fn effective_gain(audio_cfg: &AudioSettings) -> f32 {
    volume_ratio(audio_cfg) * 0.65
}

fn resolve_bundle(audio_cfg: &AudioSettings) -> (String, &'static str, BTreeMap<SoundChannel, String>) {
    let active_id = audio_cfg
        .active_bundle_id
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| audio_cfg.timbre.as_str())
        .to_string();

    if let Some(bundles) = &audio_cfg.sound_bundles {
        if let Some(bundle) = bundles.get(&active_id) {
            let base_style = fallback_as_str(bundle.base_style);
            return (active_id, base_style, bundle.custom_files.clone());
        }
    }

    // Fallback when soundBundles has not been initialized yet
    let base_style = AudioTimbre::from_id(&active_id)
        .map(|t| t.as_str())
        .unwrap_or("water");
    let files = audio_cfg.custom_sounds.clone().unwrap_or_default();
    (active_id, base_style, files)
}

impl FoleyAudioPlayer {
    /// Create a new `FoleyAudioPlayer` with a background `rodio` worker thread.
    /// Probes the OS audio device lazily on first playback and degrades gracefully to no-op
    /// if no audio output device is available. Joins cleanly on drop to prevent Windows WASAPI
    /// teardown races during process exit.
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<AudioCmd>();
        let has_device = Arc::new(AtomicBool::new(false));
        let worker_has_device = Arc::clone(&has_device);

        let worker = thread::Builder::new()
            .name("quota-audio-worker".to_string())
            .spawn(move || {
                let mut output: Option<(rodio::OutputStream, rodio::OutputStreamHandle)> = None;
                let mut device_probed = false;

                while let Ok(cmd) = rx.recv() {
                    match cmd {
                        AudioCmd::Shutdown => break,
                        AudioCmd::PlayBuffer {
                            channels,
                            sample_rate,
                            samples,
                            volume,
                        } => {
                            if !device_probed {
                                device_probed = true;
                                output = std::panic::catch_unwind(rodio::OutputStream::try_default)
                                    .ok()
                                    .and_then(|res| res.ok());
                                worker_has_device.store(output.is_some(), Ordering::Relaxed);
                            }
                            if let Some((_, ref handle)) = output {
                                if let Ok(sink) = rodio::Sink::try_new(handle) {
                                    sink.set_volume(volume);
                                    let source = rodio::buffer::SamplesBuffer::new(
                                        channels,
                                        sample_rate,
                                        samples,
                                    );
                                    sink.append(source);
                                    sink.detach();
                                }
                            }
                        }
                    }
                }
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
                    drop(output);
                }));
            })
            .ok();

        Self {
            inner: Arc::new(PlayerInner {
                tx: Mutex::new(Some(tx)),
                worker: Mutex::new(worker),
                bounce_ts: Mutex::new(VecDeque::new()),
                has_device,
            }),
        }
    }

    fn dispatch_buffer(
        &self,
        channels: u16,
        sample_rate: u32,
        samples: Vec<f32>,
        volume: f32,
    ) -> bool {
        if samples.is_empty() || channels == 0 || sample_rate == 0 {
            return false;
        }
        if let Ok(tx_guard) = self.inner.tx.lock() {
            if let Some(ref tx) = *tx_guard {
                return tx
                    .send(AudioCmd::PlayBuffer {
                        channels,
                        sample_rate,
                        samples,
                        volume: volume.clamp(0.0, 1.5),
                    })
                    .is_ok();
            }
        }
        false
    }

    fn play_synth_samples(&self, samples: Vec<f32>) -> bool {
        if samples.is_empty() {
            return false;
        }
        // Synth samples already have `effective_gain` baked in.
        self.dispatch_buffer(1, SAMPLE_RATE, samples, 1.0)
    }

    fn try_play_bundle_file(
        &self,
        slot: SoundChannel,
        custom_files: &BTreeMap<SoundChannel, String>,
        audio_cfg: &AudioSettings,
    ) -> bool {
        let Some(raw_path) = custom_files.get(&slot) else {
            return false;
        };
        let trimmed = raw_path.trim();
        if trimmed.is_empty() {
            return false;
        }
        let path = Path::new(trimmed);
        if !path.is_file() {
            return false;
        }
        let vol = volume_ratio(audio_cfg);
        if vol <= 0.0 {
            return false;
        }
        match load_audio_file_f32(path) {
            Ok((channels, sample_rate, samples)) => {
                self.dispatch_buffer(channels, sample_rate, samples, vol)
            }
            Err(_) => false,
        }
    }

    /// Play UI tactile click sound if enabled and not muted.
    pub fn play_ui(&self, audio_cfg: &AudioSettings) -> bool {
        let gain = effective_gain(audio_cfg);
        if gain <= 0.0 || !audio_cfg.enable_ui_tactile {
            return false;
        }
        let (_, base_style, files) = resolve_bundle(audio_cfg);
        if self.try_play_bundle_file(SoundChannel::Ui, &files, audio_cfg) {
            return true;
        }
        if base_style == "silent" {
            return false;
        }
        self.play_synth_samples(synth_ui_tactile(base_style, gain))
    }

    /// Play progress-fill sound scaled by `fill_ratio` in `[0.0, 1.0]`.
    pub fn play_progress(&self, fill_ratio: f32, audio_cfg: &AudioSettings) -> bool {
        let gain = effective_gain(audio_cfg);
        if gain <= 0.0 || !audio_cfg.enable_progress_and_stamp {
            return false;
        }
        let (_, base_style, files) = resolve_bundle(audio_cfg);
        if self.try_play_bundle_file(SoundChannel::Progress, &files, audio_cfg) {
            return true;
        }
        if base_style == "silent" {
            return false;
        }
        self.play_synth_samples(synth_progress_fill(fill_ratio, base_style, gain))
    }

    /// Play stamp ding sound.
    pub fn play_stamp(&self, audio_cfg: &AudioSettings) -> bool {
        let gain = effective_gain(audio_cfg);
        if gain <= 0.0 || !audio_cfg.enable_progress_and_stamp {
            return false;
        }
        let (_, base_style, files) = resolve_bundle(audio_cfg);
        if self.try_play_bundle_file(SoundChannel::Stamp, &files, audio_cfg) {
            return true;
        }
        if base_style == "silent" {
            return false;
        }
        self.play_synth_samples(synth_stamp_ding(base_style, gain))
    }

    /// Play rain-bounce collision sound, enforcing the sliding 1.0s `MAX_BOUNCE_VOICES_PER_SEC = 8` throttle.
    pub fn play_bounce(&self, batch_count: u32, audio_cfg: &AudioSettings) -> bool {
        let gain = effective_gain(audio_cfg);
        if gain <= 0.0 || !audio_cfg.enable_rain_bounce {
            return false;
        }
        {
            let Ok(mut ts) = self.inner.bounce_ts.lock() else {
                return false;
            };
            let now = Instant::now();
            while let Some(&front) = ts.front() {
                if now.duration_since(front) >= Duration::from_secs(1) {
                    ts.pop_front();
                } else {
                    break;
                }
            }
            if ts.len() >= MAX_BOUNCE_VOICES_PER_SEC {
                return false;
            }
            ts.push_back(now);
        }

        let (_, base_style, files) = resolve_bundle(audio_cfg);
        if self.try_play_bundle_file(SoundChannel::Bounce, &files, audio_cfg) {
            return true;
        }
        if base_style == "silent" {
            return false;
        }
        self.play_synth_samples(synth_rain_bounce(batch_count, base_style, gain))
    }

    /// Play all 4 channels of the active Sound Bundle in sequence (non-blocking).
    /// Forces all 3 channel enables `true`, respecting `muted` and `master_volume`.
    /// Timings: `ui` -> 140ms -> `progress(0.65)` -> 160ms -> `stamp` -> 240ms -> `bounce(1)`.
    pub fn play_bundle_preview(&self, audio_cfg: &AudioSettings) -> bool {
        if effective_gain(audio_cfg) <= 0.0 {
            return false;
        }
        let mut preview_cfg = audio_cfg.clone();
        preview_cfg.enable_ui_tactile = true;
        preview_cfg.enable_progress_and_stamp = true;
        preview_cfg.enable_rain_bounce = true;

        let player = self.clone();
        let _ = thread::Builder::new()
            .name("quota-audio-preview".to_string())
            .spawn(move || {
                player.play_ui(&preview_cfg);
                thread::sleep(Duration::from_millis(140));
                player.play_progress(0.65, &preview_cfg);
                thread::sleep(Duration::from_millis(160));
                player.play_stamp(&preview_cfg);
                thread::sleep(Duration::from_millis(240));
                player.play_bounce(1, &preview_cfg);
            });
        true
    }

    /// Play a single preview slot (`"bundle"`, `"ui"`, `"progress"`, `"stamp"`, `"bounce"`),
    /// forcing all 3 channel enables `true` while respecting `muted` and `master_volume`.
    pub fn play_preview_slot(&self, slot: &str, audio_cfg: &AudioSettings) -> bool {
        if effective_gain(audio_cfg) <= 0.0 {
            return false;
        }
        let mut preview_cfg = audio_cfg.clone();
        preview_cfg.enable_ui_tactile = true;
        preview_cfg.enable_progress_and_stamp = true;
        preview_cfg.enable_rain_bounce = true;

        match slot {
            "bundle" => self.play_bundle_preview(&preview_cfg),
            "ui" => self.play_ui(&preview_cfg),
            "progress" => self.play_progress(0.65, &preview_cfg),
            "bounce" => self.play_bounce(1, &preview_cfg),
            _ => self.play_stamp(&preview_cfg),
        }
    }

    /// Synthesize all 4 built-in timbres × 4 slots (plus `"silent"`) and verify finite bounded output.
    pub fn self_test(&self) -> Result<String, String> {
        let mut total_samples: usize = 0;

        for style in BUILTIN_STYLES {
            let checks: [(&str, Vec<f32>); 4] = [
                ("ui", synth_ui_tactile(style, 0.35)),
                ("progress", synth_progress_fill(0.65, style, 0.42)),
                ("stamp", synth_stamp_ding(style, 0.50)),
                ("bounce", synth_rain_bounce(10, style, 0.34)),
            ];

            for (slot, samples) in checks {
                if samples.is_empty() {
                    return Err(format!("Empty synth output for {style}/{slot}"));
                }
                for (idx, &s) in samples.iter().enumerate() {
                    if !s.is_finite() || !(-1.0..=1.0).contains(&s) {
                        return Err(format!(
                            "Invalid sample {s} at index {idx} for {style}/{slot}"
                        ));
                    }
                }
                total_samples += samples.len();
            }
        }

        if !synth_ui_tactile("silent", 0.5).is_empty()
            || !synth_progress_fill(0.5, "silent", 0.5).is_empty()
            || !synth_stamp_ding("silent", 0.5).is_empty()
            || !synth_rain_bounce(1, "silent", 0.5).is_empty()
        {
            return Err("Silent timbre must produce empty samples".to_string());
        }

        let device_ready = self.inner.has_device.load(Ordering::Relaxed);
        Ok(format!(
            "quota-audio self-test PASS (4 built-in timbres x 4 slots = {total_samples} bounded samples + silent OK, audio_device={device_ready})"
        ))
    }
}
