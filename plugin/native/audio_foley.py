#!/usr/bin/env python3
"""Pure-Python Sound Bundle Foley Synthesizer + Isolated Per-Bundle Audio Engine.

Zero external Python dependencies:
- 4 pure-theme built-in Sound Bundles (water, wood-paper, arcade-8bit, minimal),
  each with 100% cohesive synthesis across all 4 channels (ui, progress, stamp, bounce).
- User-created Custom Sound Bundles with selectable fallback ('silent' default, or
  any built-in style) and strictly isolated per-bundle WAV files stored at:
  ~/.config/quota-memes/sounds/<bundle_id>/<slot>.wav
- Exact 0-100% master volume scaling + 8 voices/sec polyphony throttle on bounce
- Cross-platform non-blocking playback: winsound on Windows; pw-play -> paplay -> aplay on Linux.
"""

from __future__ import annotations

import array
import json
import math
import os
import random
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import wave
from collections import deque
from pathlib import Path
from typing import Any, Deque, Dict, Optional, Tuple

SAMPLE_RATE = 22050
MAX_BOUNCE_VOICES_PER_SEC = 8
VALID_SLOTS = ("ui", "progress", "stamp", "bounce")
BUILTIN_STYLES = ("water", "wood-paper", "arcade-8bit", "minimal")
ALLOWED_AUDIO_EXTS = {".wav", ".mp3", ".ogg", ".flac", ".m4a", ".webm", ".opus"}


def _safe_bundle_dir_name(bundle_id: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "-", str(bundle_id or "water")).strip("-")
    return cleaned or "water"


def _find_audio_player() -> Optional[str]:
    if sys.platform == "win32":
        return "winsound"
    for binary in ("pw-play", "paplay", "aplay"):
        found = shutil.which(binary)
        if found:
            return found
    return None


def _get_sfx_dir() -> Path:
    base = os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir()
    d = Path(base) / "quota-memes-sfx"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _get_data_dir() -> Path:
    env = os.environ.get("QUOTA_MEMES_HOME")
    if env:
        return Path(env)
    if sys.platform == "win32":
        appdata = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
        return Path(appdata) / "quota-memes"
    return Path.home() / ".config" / "quota-memes"


def _prune_sfx_cache(sfx_dir: Path) -> None:
    existing = sorted(sfx_dir.glob("*.wav"), key=lambda p: p.stat().st_mtime)
    for old in existing[:-28]:
        try:
            old.unlink()
        except OSError:
            pass


def _wave_sample(phase: float, timbre: str) -> float:
    if timbre == "arcade-8bit":
        return 0.65 if math.sin(phase) >= 0 else -0.65
    if timbre in ("minimal", "water"):
        return math.sin(phase)
    tri = (2.0 / math.pi) * math.asin(math.sin(phase))
    return 0.78 * tri + 0.22 * math.sin(2.0 * phase)


def _write_wav(samples: list[float], name_prefix: str) -> Path:
    sfx_dir = _get_sfx_dir()
    _prune_sfx_cache(sfx_dir)
    out_path = sfx_dir / f"{name_prefix}_{int(time.time() * 1000)}_{random.randint(100, 999)}.wav"
    frames = bytearray()
    for s in samples:
        clamped = max(-1.0, min(1.0, s))
        frames.extend(struct.pack("<h", int(clamped * 32767)))

    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(bytes(frames))
    return out_path


def _scale_wav_to_temp(src_wav: Path, volume_scale: float, prefix: str) -> Optional[Path]:
    """Read 16-bit PCM WAV, apply exact volume scaling, write to temp cache."""
    try:
        with wave.open(str(src_wav), "rb") as rf:
            nchannels = rf.getnchannels()
            sampwidth = rf.getsampwidth()
            framerate = rf.getframerate()
            raw_frames = rf.readframes(rf.getnframes())
    except Exception:
        return None

    if sampwidth != 2:
        return src_wav

    pcm = array.array("h")
    pcm.frombytes(raw_frames)
    scale = max(0.0, min(1.5, float(volume_scale)))
    for i in range(len(pcm)):
        v = int(pcm[i] * scale)
        if v > 32767:
            v = 32767
        elif v < -32768:
            v = -32768
        pcm[i] = v

    sfx_dir = _get_sfx_dir()
    _prune_sfx_cache(sfx_dir)
    out_path = sfx_dir / f"{prefix}_{int(time.time() * 1000)}_{random.randint(100, 999)}.wav"
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(nchannels)
        wf.setsampwidth(2)
        wf.setframerate(framerate)
        wf.writeframes(pcm.tobytes())
    return out_path


def import_custom_sound(
    slot: str,
    source_path: str,
    data_dir: Optional[Path] = None,
    bundle_id: str = "water",
) -> Tuple[str, str]:
    if slot not in VALID_SLOTS:
        raise ValueError(f"Slot không hợp lệ: {slot}. Dùng: ui | progress | stamp | bounce")
    src = Path(source_path).expanduser().resolve()
    if not src.is_file():
        raise FileNotFoundError(f"Không tìm thấy file âm thanh: {src}")
    if src.suffix.lower() not in ALLOWED_AUDIO_EXTS:
        raise ValueError(
            f"Định dạng chưa hỗ trợ ({src.suffix}). Hỗ trợ: .wav, .mp3, .ogg, .flac, .m4a, .webm"
        )

    safe_bid = _safe_bundle_dir_name(bundle_id)
    sounds_dir = (data_dir or _get_data_dir()) / "sounds" / safe_bid
    sounds_dir.mkdir(parents=True, exist_ok=True)
    dest = sounds_dir / f"{slot}.wav"

    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        proc = subprocess.run(
            [
                ffmpeg,
                "-y",
                "-i",
                str(src),
                "-ac",
                "1",
                "-ar",
                str(SAMPLE_RATE),
                "-t",
                "6",
                "-sample_fmt",
                "s16",
                str(dest),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            timeout=15,
            text=True,
        )
        if proc.returncode != 0 or not dest.is_file():
            raise RuntimeError(f"ffmpeg không thể chuyển đổi file âm thanh: {proc.stderr[-200:]}")
    elif src.suffix.lower() == ".wav":
        shutil.copy2(src, dest)
    else:
        raise RuntimeError("Cần ffmpeg để nhập file không phải .wav.")

    return str(dest), src.name


def clear_custom_sound(
    slot: str,
    data_dir: Optional[Path] = None,
    bundle_id: str = "water",
) -> None:
    if slot not in VALID_SLOTS:
        return
    safe_bid = _safe_bundle_dir_name(bundle_id)
    dest = (data_dir or _get_data_dir()) / "sounds" / safe_bid / f"{slot}.wav"
    try:
        if dest.exists():
            dest.unlink()
    except OSError:
        pass


def delete_bundle_sounds(bundle_id: str, data_dir: Optional[Path] = None) -> None:
    safe_bid = _safe_bundle_dir_name(bundle_id)
    target = (data_dir or _get_data_dir()) / "sounds" / safe_bid
    try:
        if target.is_dir():
            shutil.rmtree(target)
    except OSError:
        pass


# --- Pure-Theme 4-Channel Synthesizers --------------------------------------


def synth_ui_tactile(timbre: str = "water", gain: float = 0.35) -> list[float]:
    if timbre == "silent":
        return []
    if timbre == "water":
        # Pure soft droplet tap (upward sine bubble chirp)
        dur = 0.038
        n = int(SAMPLE_RATE * dur)
        out: list[float] = []
        phase = 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = 540.0 + 400.0 * (t / dur)
            phase += 2.0 * math.pi * freq / SAMPLE_RATE
            env = min(1.0, t / 0.004) * math.exp(-t * 76.0)
            out.append(math.sin(phase) * env * gain * 0.85)
        return out
    if timbre == "arcade-8bit":
        # Crisp 8-bit square menu blip
        dur = 0.032
        n = int(SAMPLE_RATE * dur)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = 880.0 if t < 0.015 else 1320.0
            env = math.exp(-t * 80.0)
            out.append(_wave_sample(2.0 * math.pi * freq * t, "arcade-8bit") * env * gain * 0.65)
        return out
    if timbre == "minimal":
        # Whisper-soft sine micro-tick
        dur = 0.018
        n = int(SAMPLE_RATE * dur)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = min(1.0, t / 0.003) * math.exp(-t * 165.0)
            out.append(math.sin(2.0 * math.pi * 640.0 * t) * env * gain * 0.55)
        return out
    # wood-paper: crisp paper flick + warm wooden key tap
    dur = 0.026
    n = int(SAMPLE_RATE * dur)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        freq = 480.0 - 260.0 * (t / dur)
        env = math.exp(-t * 135.0)
        noise = (random.random() * 2.0 - 1.0) * 0.28
        tone = _wave_sample(2.0 * math.pi * freq * t, "wood-paper")
        out.append((tone * 0.72 + noise) * env * gain)
    return out


def synth_progress_fill(
    fill_ratio: float, timbre: str = "water", gain: float = 0.42
) -> list[float]:
    if timbre == "silent":
        return []
    ratio = max(0.0, min(1.0, fill_ratio))
    if timbre == "water":
        # Rising water bubble
        base_f = 360.0 + 360.0 * ratio
        dur = 0.092
        n = int(SAMPLE_RATE * dur)
        out: list[float] = []
        phase = 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = base_f * (1.0 + 0.28 * (t / dur))
            phase += 2.0 * math.pi * freq / SAMPLE_RATE
            env = min(1.0, t / 0.005) * math.exp(-t * 32.0)
            out.append(math.sin(phase) * env * gain * 0.9)
        return out
    if timbre == "arcade-8bit":
        # 2-step 8-bit point-up chirp
        f1 = 440.0 + 380.0 * ratio
        dur = 0.088
        n = int(SAMPLE_RATE * dur)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = f1 if t < 0.042 else f1 * 1.25
            env = math.exp(-t * 28.0)
            out.append(_wave_sample(2.0 * math.pi * freq * t, "arcade-8bit") * env * gain * 0.65)
        return out
    if timbre == "minimal":
        # Calm soft glass sine pulse
        freq = 420.0 + 220.0 * ratio
        dur = 0.072
        n = int(SAMPLE_RATE * dur)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = min(1.0, t / 0.008) * math.exp(-t * 42.0)
            out.append(math.sin(2.0 * math.pi * freq * t) * env * gain * 0.65)
        return out
    # wood-paper: hollow rising woodblock/marimba knock
    freq = 290.0 + 330.0 * ratio
    dur = 0.082
    n = int(SAMPLE_RATE * dur)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        env = min(1.0, t / 0.004) * math.exp(-t * 38.0)
        val = _wave_sample(2.0 * math.pi * freq * t, "wood-paper")
        out.append(val * env * gain)
    return out


def synth_stamp_ding(timbre: str = "water", gain: float = 0.5) -> list[float]:
    if timbre == "silent":
        return []
    if timbre == "water":
        # Plump water drop plop + concentric harmonic ripples (100% pure water)
        dur = 0.34
        n = int(SAMPLE_RATE * dur)
        out: list[float] = []
        ph1 = ph2 = ph3 = 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            s = 0.0
            if t < 0.095:
                f1 = 290.0 + 330.0 * (t / 0.095)
                ph1 += 2.0 * math.pi * f1 / SAMPLE_RATE
                s += math.sin(ph1) * min(1.0, t / 0.004) * math.exp(-t * 30.0) * 0.58
            if t >= 0.055:
                dt2 = t - 0.055
                f2 = 660.0 + 220.0 * min(1.0, dt2 / 0.13)
                ph2 += 2.0 * math.pi * f2 / SAMPLE_RATE
                s += math.sin(ph2) * min(1.0, dt2 / 0.005) * math.exp(-dt2 * 16.0) * 0.50
            if t >= 0.115:
                dt3 = t - 0.115
                f3 = 990.0 + 150.0 * min(1.0, dt3 / 0.20)
                ph3 += 2.0 * math.pi * f3 / SAMPLE_RATE
                s += math.sin(ph3) * min(1.0, dt3 / 0.006) * math.exp(-dt3 * 12.0) * 0.45
            out.append(s * gain)
        return out
    if timbre == "arcade-8bit":
        # Classic 8-bit coin/power-up 4-note arpeggio: E5 -> G#5 -> B5 -> E6
        notes = (659.25, 830.61, 987.77, 1318.5)
        step = 0.055
        dur = 0.30
        n = int(SAMPLE_RATE * dur)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            idx = min(len(notes) - 1, int(t / step))
            dt = t - idx * step
            env = math.exp(-dt * (12.0 if idx == len(notes) - 1 else 22.0))
            out.append(_wave_sample(2.0 * math.pi * notes[idx] * t, "arcade-8bit") * env * gain * 0.6)
        return out
    if timbre == "minimal":
        # Calm airy 2-note sine chime (zero harsh thud)
        dur = 0.25
        n = int(SAMPLE_RATE * dur)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            s = math.sin(2.0 * math.pi * 523.25 * t) * min(1.0, t / 0.008) * math.exp(-t * 15.0) * 0.5
            if t >= 0.065:
                dt = t - 0.065
                s += math.sin(2.0 * math.pi * 659.25 * dt) * min(1.0, dt / 0.008) * math.exp(-dt * 12.0) * 0.55
            out.append(s * gain * 0.85)
        return out
    # wood-paper: wooden stamp "cộp" thud + warm hollow double woodblock knock
    dur = 0.28
    n = int(SAMPLE_RATE * dur)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        s = 0.0
        if t < 0.065:
            thud_f = 155.0 - 85.0 * (t / 0.065)
            s += math.sin(2.0 * math.pi * thud_f * t) * math.exp(-t * 62.0) * 0.6
        if t >= 0.025:
            dt1 = t - 0.025
            s += _wave_sample(2.0 * math.pi * 587.33 * dt1, "wood-paper") * math.exp(-dt1 * 18.0) * 0.55
        if t >= 0.095:
            dt2 = t - 0.095
            s += _wave_sample(2.0 * math.pi * 880.0 * dt2, "wood-paper") * math.exp(-dt2 * 14.0) * 0.62
        out.append(s * gain)
    return out


def synth_rain_bounce(
    batch_count: int = 1, timbre: str = "water", gain: float = 0.34
) -> list[float]:
    if timbre == "silent":
        return []
    if timbre == "water":
        # Tiny splash droplet plink + subtle micro-droplet echo
        base_f = 310.0 if batch_count >= 50 else (400.0 if batch_count >= 10 else 520.0)
        freq = base_f * (1.0 + random.uniform(-0.07, 0.07))
        dur = 0.072
        n = int(SAMPLE_RATE * dur)
        out: list[float] = []
        phase = 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = freq * (1.0 + 0.36 * (t / dur))
            phase += 2.0 * math.pi * p / SAMPLE_RATE
            env = min(1.0, t / 0.004) * math.exp(-t * 48.0)
            s = math.sin(phase) * env * 0.85
            if t >= 0.02:
                dt = t - 0.02
                s += math.sin(2.0 * math.pi * (freq * 1.45) * dt) * math.exp(-dt * 70.0) * 0.25
            out.append(s * gain)
        return out
    if timbre == "arcade-8bit":
        base_f = 180.0 if batch_count >= 50 else (260.0 if batch_count >= 10 else 340.0)
        dur = 0.065
        n = int(SAMPLE_RATE * dur)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = base_f * (1.0 + 0.4 * (t / dur))
            env = math.exp(-t * 46.0)
            out.append(_wave_sample(2.0 * math.pi * freq * t, "arcade-8bit") * env * gain * 0.6)
        return out
    if timbre == "minimal":
        dur = 0.045
        n = int(SAMPLE_RATE * dur)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = 180.0 - 40.0 * (t / dur)
            env = min(1.0, t / 0.004) * math.exp(-t * 72.0)
            out.append(math.sin(2.0 * math.pi * freq * t) * env * gain * 0.55)
        return out
    # wood-paper: hollow wood-tile clack
    base_f = 120.0 if batch_count >= 50 else (160.0 if batch_count >= 10 else 240.0)
    freq = base_f * (1.0 + random.uniform(-0.06, 0.06))
    dur = 0.072
    n = int(SAMPLE_RATE * dur)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        pitch = freq * (1.0 - 0.35 * (t / dur))
        env = math.exp(-t * 46.0)
        out.append(_wave_sample(2.0 * math.pi * pitch * t, "wood-paper") * env * gain)
    return out


class FoleyAudioPlayer:
    def __init__(self) -> None:
        self.player = _find_audio_player()
        self._bounce_ts: Deque[float] = deque()

    def _volume_ratio(self, audio_cfg: Dict[str, Any]) -> float:
        if audio_cfg.get("muted", False):
            return 0.0
        vol = float(audio_cfg.get("masterVolume", 70))
        return max(0.0, min(1.0, vol / 100.0))

    def _effective_gain(self, audio_cfg: Dict[str, Any]) -> float:
        return self._volume_ratio(audio_cfg) * 0.65

    def _resolve_bundle(self, audio_cfg: Dict[str, Any]) -> Tuple[str, str, Dict[str, str]]:
        """Return (active_bundle_id, base_style, custom_files_for_this_bundle_only)."""
        bundles = audio_cfg.get("soundBundles")
        active_id = str(audio_cfg.get("activeBundleId") or audio_cfg.get("timbre") or "water")
        if isinstance(bundles, dict) and active_id in bundles and isinstance(bundles[active_id], dict):
            b = bundles[active_id]
            base_style = str(b.get("baseStyle") or (active_id if active_id in BUILTIN_STYLES else "silent"))
            raw_files = b.get("customFiles")
            files = dict(raw_files) if isinstance(raw_files, dict) else {}
            return active_id, base_style, files

        # Fallback if soundBundles hasn't been initialized yet
        base_style = active_id if active_id in BUILTIN_STYLES else "water"
        legacy = audio_cfg.get("customSounds")
        files = dict(legacy) if isinstance(legacy, dict) else {}
        return active_id, base_style, files

    def _play_file(self, wav_path: Path) -> bool:
        if not self.player or not wav_path.is_file():
            return False
        if self.player == "winsound":
            try:
                import winsound  # type: ignore

                winsound.PlaySound(str(wav_path), winsound.SND_FILENAME | winsound.SND_ASYNC)
                return True
            except Exception:
                return False
        try:
            subprocess.Popen(
                [self.player, str(wav_path)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
            return True
        except Exception:
            return False

    def _play_samples(self, samples: list[float], prefix: str) -> bool:
        if not self.player or not samples:
            return False
        try:
            wav_path = _write_wav(samples, prefix)
            return self._play_file(wav_path)
        except Exception:
            return False

    def _try_play_bundle_file(self, slot: str, custom_files: Dict[str, str], audio_cfg: Dict[str, Any]) -> bool:
        raw_path = custom_files.get(slot)
        if not isinstance(raw_path, str) or not raw_path.strip():
            return False
        src_path = Path(raw_path)
        if not src_path.is_file():
            return False
        vol = self._volume_ratio(audio_cfg)
        if vol <= 0:
            return False
        scaled = _scale_wav_to_temp(src_path, vol, f"bundle_{slot}")
        if scaled is None:
            return False
        return self._play_file(scaled)

    def play_ui(self, audio_cfg: Dict[str, Any]) -> bool:
        gain = self._effective_gain(audio_cfg)
        if gain <= 0 or not audio_cfg.get("enableUiTactile", True):
            return False
        _, base_style, files = self._resolve_bundle(audio_cfg)
        if self._try_play_bundle_file("ui", files, audio_cfg):
            return True
        if base_style == "silent":
            return False
        return self._play_samples(synth_ui_tactile(base_style, gain), f"ui_{base_style}")

    def play_progress(self, fill_ratio: float, audio_cfg: Dict[str, Any]) -> bool:
        gain = self._effective_gain(audio_cfg)
        if gain <= 0 or not audio_cfg.get("enableProgressAndStamp", False):
            return False
        _, base_style, files = self._resolve_bundle(audio_cfg)
        if self._try_play_bundle_file("progress", files, audio_cfg):
            return True
        if base_style == "silent":
            return False
        return self._play_samples(synth_progress_fill(fill_ratio, base_style, gain), f"fill_{base_style}")

    def play_stamp(self, audio_cfg: Dict[str, Any]) -> bool:
        gain = self._effective_gain(audio_cfg)
        if gain <= 0 or not audio_cfg.get("enableProgressAndStamp", False):
            return False
        _, base_style, files = self._resolve_bundle(audio_cfg)
        if self._try_play_bundle_file("stamp", files, audio_cfg):
            return True
        if base_style == "silent":
            return False
        return self._play_samples(synth_stamp_ding(base_style, gain), f"stamp_{base_style}")

    def play_bounce(self, batch_count: int, audio_cfg: Dict[str, Any]) -> bool:
        gain = self._effective_gain(audio_cfg)
        if gain <= 0 or not audio_cfg.get("enableRainBounce", True):
            return False
        now = time.monotonic()
        while self._bounce_ts and (now - self._bounce_ts[0]) >= 1.0:
            self._bounce_ts.popleft()
        if len(self._bounce_ts) >= MAX_BOUNCE_VOICES_PER_SEC:
            return False
        self._bounce_ts.append(now)
        _, base_style, files = self._resolve_bundle(audio_cfg)
        if self._try_play_bundle_file("bounce", files, audio_cfg):
            return True
        if base_style == "silent":
            return False
        return self._play_samples(
            synth_rain_bounce(batch_count, base_style, gain), f"bounce_{base_style}_{batch_count}"
        )

    def play_bundle_preview(self, audio_cfg: Dict[str, Any]) -> bool:
        """Play all 4 channels of the active Sound Bundle in sequence (non-blocking)."""
        if self._effective_gain(audio_cfg) <= 0:
            return False
        preview_cfg = {
            **audio_cfg,
            "enableUiTactile": True,
            "enableProgressAndStamp": True,
            "enableRainBounce": True,
        }

        def _seq() -> None:
            self.play_ui(preview_cfg)
            time.sleep(0.14)
            self.play_progress(0.65, preview_cfg)
            time.sleep(0.16)
            self.play_stamp(preview_cfg)
            time.sleep(0.24)
            self.play_bounce(1, preview_cfg)

        threading.Thread(target=_seq, daemon=True).start()
        return True


def _self_test() -> int:
    # 1. Verify all 4 built-in themes across all 4 channels
    for style in BUILTIN_STYLES:
        for samples, label in (
            (synth_ui_tactile(style), f"{style}_ui"),
            (synth_progress_fill(0.65, style), f"{style}_fill"),
            (synth_stamp_ding(style), f"{style}_stamp"),
            (synth_rain_bounce(10, style), f"{style}_bounce"),
        ):
            wav = _write_wav(samples, f"selftest_{label}")
            assert wav.exists() and wav.stat().st_size > 44, f"Invalid WAV: {wav}"

    # 2. Verify 'silent' fallback returns empty samples
    assert synth_ui_tactile("silent") == []
    assert synth_stamp_ding("silent") == []

    # 3. Verify strict per-bundle file isolation
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        wav_water = _write_wav(synth_stamp_ding("water"), "selftest_src")
        dest, name = import_custom_sound("stamp", str(wav_water), tmp, bundle_id="custom-test")
        assert Path(dest).is_file() and "custom-test" in dest and name.endswith(".wav")
        scaled = _scale_wav_to_temp(Path(dest), 0.5, "selftest_scaled")
        assert scaled is not None and scaled.is_file() and scaled.stat().st_size > 44

        fp = FoleyAudioPlayer()
        silent_cfg = {
            "muted": False,
            "masterVolume": 70,
            "activeBundleId": "custom-empty",
            "soundBundles": {
                "custom-test": {"id": "custom-test", "baseStyle": "silent", "customFiles": {"stamp": dest}},
                "custom-empty": {"id": "custom-empty", "baseStyle": "silent", "customFiles": {}},
            },
        }
        bid, style, files = fp._resolve_bundle(silent_cfg)
        assert bid == "custom-empty" and style == "silent" and files == {}
        assert fp.play_stamp(silent_cfg) is False

        delete_bundle_sounds("custom-test", tmp)
        assert not (tmp / "sounds" / "custom-test").exists()

    print(
        f"audio_foley self-test PASS (4 pure bundles x 4 channels + strict isolation OK, player={_find_audio_player()})"
    )
    return 0


def _arg_value(flag: str, default: str = "water") -> str:
    if flag in sys.argv:
        idx = sys.argv.index(flag)
        if idx + 1 < len(sys.argv):
            return sys.argv[idx + 1]
    return default


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        sys.exit(_self_test())
    if "--import" in sys.argv:
        idx = sys.argv.index("--import")
        slot_arg = sys.argv[idx + 1]
        src_arg = sys.argv[idx + 2]
        bid_arg = _arg_value("--bundle", "water")
        dest_path, orig_name = import_custom_sound(slot_arg, src_arg, _get_data_dir(), bundle_id=bid_arg)
        print(json.dumps({"path": dest_path, "name": orig_name, "bundleId": bid_arg}, ensure_ascii=False))
        sys.exit(0)
    if "--clear" in sys.argv:
        idx = sys.argv.index("--clear")
        bid_arg = _arg_value("--bundle", "water")
        clear_custom_sound(sys.argv[idx + 1], _get_data_dir(), bundle_id=bid_arg)
        print(json.dumps({"cleared": True, "bundleId": bid_arg}))
        sys.exit(0)
    if "--delete-bundle" in sys.argv:
        idx = sys.argv.index("--delete-bundle")
        bid_arg = sys.argv[idx + 1]
        delete_bundle_sounds(bid_arg, _get_data_dir())
        print(json.dumps({"deleted": True, "bundleId": bid_arg}))
        sys.exit(0)
    if "--preview" in sys.argv:
        idx = sys.argv.index("--preview")
        slot_arg = sys.argv[idx + 1] if len(sys.argv) > idx + 1 else "stamp"
        cfg_file = _get_data_dir() / "config.json"
        cfg = json.loads(cfg_file.read_text(encoding="utf-8")) if cfg_file.is_file() else {}
        audio_cfg = cfg.get("audio", {"muted": False, "masterVolume": 70, "activeBundleId": "water"})
        preview_cfg = {
            **audio_cfg,
            "enableUiTactile": True,
            "enableProgressAndStamp": True,
            "enableRainBounce": True,
        }
        p = FoleyAudioPlayer()
        if slot_arg == "bundle":
            p.play_ui(preview_cfg)
            time.sleep(0.14)
            p.play_progress(0.65, preview_cfg)
            time.sleep(0.16)
            p.play_stamp(preview_cfg)
            time.sleep(0.24)
            p.play_bounce(1, preview_cfg)
        elif slot_arg == "ui":
            p.play_ui(preview_cfg)
        elif slot_arg == "progress":
            p.play_progress(0.65, preview_cfg)
        elif slot_arg == "bounce":
            p.play_bounce(1, preview_cfg)
        else:
            p.play_stamp(preview_cfg)
        sys.exit(0)
