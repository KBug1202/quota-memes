use crate::SAMPLE_RATE;
use rand::Rng;
use std::f64::consts::{PI, TAU};

#[inline]
fn wave_sample(phase: f64, timbre: &str) -> f64 {
    match timbre {
        "arcade-8bit" => {
            if phase.sin() >= 0.0 {
                0.65
            } else {
                -0.65
            }
        }
        "minimal" | "water" => phase.sin(),
        _ => {
            let tri = (2.0 / PI) * phase.sin().asin();
            0.78 * tri + 0.22 * (2.0 * phase).sin()
        }
    }
}

#[inline]
fn clamp_sample(v: f64) -> f32 {
    if v.is_finite() {
        v.clamp(-1.0, 1.0) as f32
    } else {
        0.0
    }
}

/// Synthesize UI tactile feedback sound at 22050 Hz.
/// Returns an empty vector for `"silent"`.
pub fn synth_ui_tactile(timbre: &str, gain: f32) -> Vec<f32> {
    if timbre == "silent" {
        return Vec::new();
    }
    let sr = SAMPLE_RATE as f64;
    let gain = if gain.is_finite() { gain as f64 } else { 0.0 };

    match timbre {
        "water" => {
            // Pure soft droplet tap (upward sine bubble chirp)
            let dur = 0.038_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            let mut phase = 0.0_f64;
            for i in 0..n {
                let t = i as f64 / sr;
                let freq = 540.0 + 400.0 * (t / dur);
                phase += TAU * freq / sr;
                let env = (t / 0.004).min(1.0) * (-t * 76.0).exp();
                out.push(clamp_sample(phase.sin() * env * gain * 0.85));
            }
            out
        }
        "arcade-8bit" => {
            // Crisp 8-bit square menu blip
            let dur = 0.032_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let freq = if t < 0.015 { 880.0 } else { 1320.0 };
                let env = (-t * 80.0).exp();
                out.push(clamp_sample(
                    wave_sample(TAU * freq * t, "arcade-8bit") * env * gain * 0.65,
                ));
            }
            out
        }
        "minimal" => {
            // Whisper-soft sine micro-tick
            let dur = 0.018_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let env = (t / 0.003).min(1.0) * (-t * 165.0).exp();
                out.push(clamp_sample((TAU * 640.0 * t).sin() * env * gain * 0.55));
            }
            out
        }
        _ => {
            // wood-paper: crisp paper flick + warm wooden key tap
            let dur = 0.026_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            let mut rng = rand::thread_rng();
            for i in 0..n {
                let t = i as f64 / sr;
                let freq = 480.0 - 260.0 * (t / dur);
                let env = (-t * 135.0).exp();
                let noise = (rng.gen::<f64>() * 2.0 - 1.0) * 0.28;
                let tone = wave_sample(TAU * freq * t, "wood-paper");
                out.push(clamp_sample((tone * 0.72 + noise) * env * gain));
            }
            out
        }
    }
}

/// Synthesize progress-fill sound scaled by `fill_ratio` in `[0.0, 1.0]` at 22050 Hz.
/// Returns an empty vector for `"silent"`.
pub fn synth_progress_fill(fill_ratio: f32, timbre: &str, gain: f32) -> Vec<f32> {
    if timbre == "silent" {
        return Vec::new();
    }
    let sr = SAMPLE_RATE as f64;
    let gain = if gain.is_finite() { gain as f64 } else { 0.0 };
    let ratio = if fill_ratio.is_finite() {
        (fill_ratio as f64).clamp(0.0, 1.0)
    } else {
        0.0
    };

    match timbre {
        "water" => {
            // Rising water bubble
            let base_f = 360.0 + 360.0 * ratio;
            let dur = 0.092_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            let mut phase = 0.0_f64;
            for i in 0..n {
                let t = i as f64 / sr;
                let freq = base_f * (1.0 + 0.28 * (t / dur));
                phase += TAU * freq / sr;
                let env = (t / 0.005).min(1.0) * (-t * 32.0).exp();
                out.push(clamp_sample(phase.sin() * env * gain * 0.9));
            }
            out
        }
        "arcade-8bit" => {
            // 2-step 8-bit point-up chirp
            let f1 = 440.0 + 380.0 * ratio;
            let dur = 0.088_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let freq = if t < 0.042 { f1 } else { f1 * 1.25 };
                let env = (-t * 28.0).exp();
                out.push(clamp_sample(
                    wave_sample(TAU * freq * t, "arcade-8bit") * env * gain * 0.65,
                ));
            }
            out
        }
        "minimal" => {
            // Calm soft glass sine pulse
            let freq = 420.0 + 220.0 * ratio;
            let dur = 0.072_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let env = (t / 0.008).min(1.0) * (-t * 42.0).exp();
                out.push(clamp_sample((TAU * freq * t).sin() * env * gain * 0.65));
            }
            out
        }
        _ => {
            // wood-paper: hollow rising woodblock/marimba knock
            let freq = 290.0 + 330.0 * ratio;
            let dur = 0.082_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let env = (t / 0.004).min(1.0) * (-t * 38.0).exp();
                let val = wave_sample(TAU * freq * t, "wood-paper");
                out.push(clamp_sample(val * env * gain));
            }
            out
        }
    }
}

/// Synthesize item-stamp ding sound at 22050 Hz.
/// Returns an empty vector for `"silent"`.
pub fn synth_stamp_ding(timbre: &str, gain: f32) -> Vec<f32> {
    if timbre == "silent" {
        return Vec::new();
    }
    let sr = SAMPLE_RATE as f64;
    let gain = if gain.is_finite() { gain as f64 } else { 0.0 };

    match timbre {
        "water" => {
            // Plump water drop plop + concentric harmonic ripples (100% pure water)
            let dur = 0.34_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            let (mut ph1, mut ph2, mut ph3) = (0.0_f64, 0.0_f64, 0.0_f64);
            for i in 0..n {
                let t = i as f64 / sr;
                let mut s = 0.0_f64;
                if t < 0.095 {
                    let f1 = 290.0 + 330.0 * (t / 0.095);
                    ph1 += TAU * f1 / sr;
                    s += ph1.sin() * (t / 0.004).min(1.0) * (-t * 30.0).exp() * 0.58;
                }
                if t >= 0.055 {
                    let dt2 = t - 0.055;
                    let f2 = 660.0 + 220.0 * (dt2 / 0.13).min(1.0);
                    ph2 += TAU * f2 / sr;
                    s += ph2.sin() * (dt2 / 0.005).min(1.0) * (-dt2 * 16.0).exp() * 0.50;
                }
                if t >= 0.115 {
                    let dt3 = t - 0.115;
                    let f3 = 990.0 + 150.0 * (dt3 / 0.20).min(1.0);
                    ph3 += TAU * f3 / sr;
                    s += ph3.sin() * (dt3 / 0.006).min(1.0) * (-dt3 * 12.0).exp() * 0.45;
                }
                out.push(clamp_sample(s * gain));
            }
            out
        }
        "arcade-8bit" => {
            // Classic 8-bit coin/power-up 4-note arpeggio: E5 -> G#5 -> B5 -> E6
            let notes = [659.25_f64, 830.61, 987.77, 1318.5];
            let step = 0.055_f64;
            let dur = 0.30_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let idx = ((t / step) as usize).min(notes.len() - 1);
                let dt = t - (idx as f64) * step;
                let decay = if idx == notes.len() - 1 { 12.0 } else { 22.0 };
                let env = (-dt * decay).exp();
                out.push(clamp_sample(
                    wave_sample(TAU * notes[idx] * t, "arcade-8bit") * env * gain * 0.6,
                ));
            }
            out
        }
        "minimal" => {
            // Calm airy 2-note sine chime (zero harsh thud)
            let dur = 0.25_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let mut s =
                    (TAU * 523.25 * t).sin() * (t / 0.008).min(1.0) * (-t * 15.0).exp() * 0.5;
                if t >= 0.065 {
                    let dt = t - 0.065;
                    s += (TAU * 659.25 * dt).sin()
                        * (dt / 0.008).min(1.0)
                        * (-dt * 12.0).exp()
                        * 0.55;
                }
                out.push(clamp_sample(s * gain * 0.85));
            }
            out
        }
        _ => {
            // wood-paper: wooden stamp "cộp" thud + warm hollow double woodblock knock
            let dur = 0.28_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let mut s = 0.0_f64;
                if t < 0.065 {
                    let thud_f = 155.0 - 85.0 * (t / 0.065);
                    s += (TAU * thud_f * t).sin() * (-t * 62.0).exp() * 0.6;
                }
                if t >= 0.025 {
                    let dt1 = t - 0.025;
                    s += wave_sample(TAU * 587.33 * dt1, "wood-paper")
                        * (-dt1 * 18.0).exp()
                        * 0.55;
                }
                if t >= 0.095 {
                    let dt2 = t - 0.095;
                    s += wave_sample(TAU * 880.0 * dt2, "wood-paper")
                        * (-dt2 * 14.0).exp()
                        * 0.62;
                }
                out.push(clamp_sample(s * gain));
            }
            out
        }
    }
}

/// Synthesize rain-bounce collision sound scaled by `batch_count` at 22050 Hz.
/// Returns an empty vector for `"silent"`.
pub fn synth_rain_bounce(batch_count: u32, timbre: &str, gain: f32) -> Vec<f32> {
    if timbre == "silent" {
        return Vec::new();
    }
    let sr = SAMPLE_RATE as f64;
    let gain = if gain.is_finite() { gain as f64 } else { 0.0 };

    match timbre {
        "water" => {
            // Tiny splash droplet plink + subtle micro-droplet echo
            let base_f = if batch_count >= 50 {
                310.0
            } else if batch_count >= 10 {
                400.0
            } else {
                520.0
            };
            let mut rng = rand::thread_rng();
            let freq = base_f * (1.0 + rng.gen_range(-0.07_f64..=0.07_f64));
            let dur = 0.072_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            let mut phase = 0.0_f64;
            for i in 0..n {
                let t = i as f64 / sr;
                let p = freq * (1.0 + 0.36 * (t / dur));
                phase += TAU * p / sr;
                let env = (t / 0.004).min(1.0) * (-t * 48.0).exp();
                let mut s = phase.sin() * env * 0.85;
                if t >= 0.02 {
                    let dt = t - 0.02;
                    s += (TAU * (freq * 1.45) * dt).sin() * (-dt * 70.0).exp() * 0.25;
                }
                out.push(clamp_sample(s * gain));
            }
            out
        }
        "arcade-8bit" => {
            let base_f = if batch_count >= 50 {
                180.0
            } else if batch_count >= 10 {
                260.0
            } else {
                340.0
            };
            let dur = 0.065_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let freq = base_f * (1.0 + 0.4 * (t / dur));
                let env = (-t * 46.0).exp();
                out.push(clamp_sample(
                    wave_sample(TAU * freq * t, "arcade-8bit") * env * gain * 0.6,
                ));
            }
            out
        }
        "minimal" => {
            let dur = 0.045_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let freq = 180.0 - 40.0 * (t / dur);
                let env = (t / 0.004).min(1.0) * (-t * 72.0).exp();
                out.push(clamp_sample((TAU * freq * t).sin() * env * gain * 0.55));
            }
            out
        }
        _ => {
            // wood-paper: hollow wood-tile clack
            let base_f = if batch_count >= 50 {
                120.0
            } else if batch_count >= 10 {
                160.0
            } else {
                240.0
            };
            let mut rng = rand::thread_rng();
            let freq = base_f * (1.0 + rng.gen_range(-0.06_f64..=0.06_f64));
            let dur = 0.072_f64;
            let n = (sr * dur) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                let t = i as f64 / sr;
                let pitch = freq * (1.0 - 0.35 * (t / dur));
                let env = (-t * 46.0).exp();
                out.push(clamp_sample(
                    wave_sample(TAU * pitch * t, "wood-paper") * env * gain,
                ));
            }
            out
        }
    }
}
