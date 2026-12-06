#!/usr/bin/env python3
"""Native Windows Per-Window Transparent Overlay for Quota Memes.

Runs on Windows 10/11 with pure Python stdlib (tkinter + ctypes Win32 API + winsound)
and optional Pillow (PIL) for smooth RGBA PNG alpha-composited faded-to-crisp rendering.

Features:
- Tracks visible AI CLI/Desktop windows via Win32 EnumWindows + GetWindowRect
- Per-window borderless transparent always-on-top draggable icons (ZERO dashed lines)
- Respects alwaysShowIcon (pins corner fallback icon if no AI window open) & zero-token gate
- Synced Light/Dark + VI/EN right-click QuickControlPopup (stays open until Close/Esc)
- Temporary click-through (WS_EX_TRANSPARENT | WS_EX_LAYERED) window-bounded rain bursts
- Loopback TCP 127.0.0.1:47891 NDJSON IPC for instant live sync from CLI / Studio
"""

from __future__ import annotations

import base64
import ctypes
import io
import json
import math
import os
import random
import select
import socket
import subprocess
import sys
import threading
import time
import tkinter as tk
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from audio_foley import FoleyAudioPlayer
from i18n_native import ITEM_CATALOG_SUMMARY, get_lang, item_name, tr
from ipc_transport import create_ipc_server, get_data_dir, resolve_active_item


def _file_mtime(path: Path) -> int:
    try:
        return path.stat().st_mtime_ns
    except OSError:
        return 0


def _read_json_safe(path: Path, default: Any) -> Any:
    try:
        if path.is_file():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default

try:
    from PIL import Image, ImageTk  # type: ignore

    HAS_PIL = True
except Exception:
    HAS_PIL = False

CHROMA_KEY = "#010203"
DEFAULT_PHO_ITEM: Dict[str, Any] = {
    "id": "pho-viet",
    "name": "Bát Phở Việt Nam",
    "priceUSD": 2.2,
    "category": "food",
    "isCustom": False,
    "svgId": "pho-viet",
    "imagePath": "./items/pho-viet.png",
}

AI_PROCESS_NAMES = {
    "windowsterminal.exe",
    "pwsh.exe",
    "powershell.exe",
    "cmd.exe",
    "alacritty.exe",
    "wezterm-gui.exe",
    "code.exe",
    "cursor.exe",
    "antigravity.exe",
    "claude.exe",
    "chatgpt.exe",
}


def resolve_plugin_root() -> Path:
    env_root = os.environ.get("QUOTA_MEMES_PLUGIN_ROOT") or os.environ.get("PLUGIN_ROOT")
    if env_root:
        return Path(env_root).resolve()
    return Path(__file__).resolve().parent.parent


def has_spent_tokens(bucket: Optional[Dict[str, Any]]) -> bool:
    if not isinstance(bucket, dict):
        return False
    return (
        float(bucket.get("totalSpentUSD", 0.0) or 0.0) > 0.0
        or float(bucket.get("accumulatedUSD", 0.0) or 0.0) > 0.0
        or int(bucket.get("sessionCount", 0) or 0) > 0
    )


@dataclass
class WinRect:
    address: str
    pid: int
    x: int
    y: int
    width: int
    height: int
    title: str
    proc_name: str


def enumerate_windows_ai() -> List[WinRect]:
    """Enumerate visible non-minimized AI CLI/Desktop windows using Win32 user32/psapi."""
    if sys.platform != "win32":
        return []
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    psapi = ctypes.windll.psapi

    class RECT(ctypes.Structure):
        _fields_ = [
            ("left", ctypes.c_long),
            ("top", ctypes.c_long),
            ("right", ctypes.c_long),
            ("bottom", ctypes.c_long),
        ]

    results: List[WinRect] = []
    PROCESS_QUERY_LIMITED_INFORMATION = 0x1000

    @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_long)
    def _enum_cb(hwnd: int, _lparam: int) -> bool:
        if not user32.IsWindowVisible(hwnd) or user32.IsIconic(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip()
        if not title:
            return True

        pid = ctypes.c_ulong(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        proc_name = ""
        hproc = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
        if hproc:
            try:
                nbuf = ctypes.create_unicode_buffer(260)
                if psapi.GetModuleBaseNameW(hproc, None, nbuf, 260) > 0:
                    proc_name = nbuf.value.lower()
            finally:
                kernel32.CloseHandle(hproc)

        ltitle = title.lower()
        is_ai = proc_name in AI_PROCESS_NAMES or any(
            k in ltitle for k in ("antigravity", "claude", "codex", "gemini", "cursor", "agy")
        )
        if not is_ai:
            return True

        rect = RECT()
        if user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            w = rect.right - rect.left
            h = rect.bottom - rect.top
            if w >= 200 and h >= 140:
                results.append(
                    WinRect(
                        address=f"win:{hwnd}",
                        pid=int(pid.value),
                        x=int(rect.left),
                        y=int(rect.top),
                        width=int(w),
                        height=int(h),
                        title=title,
                        proc_name=proc_name,
                    )
                )
        return True

    user32.EnumWindows(_enum_cb, 0)
    return results


def make_hwnd_clickthrough(hwnd: int) -> None:
    if sys.platform != "win32":
        return
    try:
        user32 = ctypes.windll.user32
        GWL_EXSTYLE = -20
        WS_EX_LAYERED = 0x00080000
        WS_EX_TRANSPARENT = 0x00000020
        style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        user32.SetWindowLongW(hwnd, GWL_EXSTYLE, style | WS_EX_LAYERED | WS_EX_TRANSPARENT)
    except Exception:
        pass


class WinSpriteCache:
    def __init__(self, items_dir: Path) -> None:
        self.items_dir = items_dir
        self._pil_cache: Dict[str, Any] = {}

    def clear(self) -> None:
        self._pil_cache.clear()

    def load_pil(self, item: Dict[str, Any], size: int) -> Optional[Any]:
        if not HAS_PIL:
            return None
        stamp_url = item.get("stampDataUrl")
        if isinstance(stamp_url, str) and stamp_url.startswith("data:image/"):
            key = f"stamp:{item.get('id')}:{len(stamp_url)}:{size}"
            if key in self._pil_cache:
                return self._pil_cache[key]
            try:
                _, b64 = stamp_url.split(",", 1)
                im = Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGBA")
                im = im.resize((size, size), Image.LANCZOS)
                self._pil_cache[key] = im
                return im
            except Exception:
                return None

        iid = str(item.get("svgId") or item.get("id") or "pho-viet")
        key = f"png:{iid}:{size}"
        if key in self._pil_cache:
            return self._pil_cache[key]
        png_path = self.items_dir / f"{iid}.png"
        if not png_path.is_file():
            png_path = self.items_dir / "pho-viet.png"
        if not png_path.is_file():
            return None
        try:
            im = Image.open(png_path).convert("RGBA").resize((size, size), Image.LANCZOS)
            self._pil_cache[key] = im
            return im
        except Exception:
            return None

    def render_filled_tk(
        self, item: Dict[str, Any], size: int, fill_ratio: float, show_faded: bool
    ) -> Optional[Any]:
        """Compose smooth faded-to-crisp rising image (ZERO dashed line)."""
        if HAS_PIL:
            base = self.load_pil(item, size)
            if base is None:
                return None
            out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
            if show_faded:
                r, g, b, a = base.split()
                faded_a = a.point(lambda p: int(p * 0.24))
                out.paste(Image.merge("RGBA", (r, g, b, faded_a)), (0, 0))
            clip_h = int(round(size * max(0.0, min(0.9999, fill_ratio))))
            if clip_h > 0:
                crop = base.crop((0, size - clip_h, size, size))
                out.paste(crop, (0, size - clip_h), crop)
            elif not show_faded:
                r, g, b, a = base.split()
                ghost_a = a.point(lambda p: int(p * 0.35))
                out.paste(Image.merge("RGBA", (r, g, b, ghost_a)), (0, 0))
            return ImageTk.PhotoImage(out)

        # Pure-tkinter fallback without Pillow
        iid = str(item.get("svgId") or item.get("id") or "pho-viet")
        png_path = self.items_dir / f"{iid}.png"
        if not png_path.is_file():
            png_path = self.items_dir / "pho-viet.png"
        if png_path.is_file():
            try:
                img = tk.PhotoImage(file=str(png_path))
                sub = max(1, img.width() // max(1, size))
                return img.subsample(sub, sub)
            except Exception:
                return None
        return None


class WindowsOverlayDaemon:
    def __init__(self) -> None:
        self.plugin_root = resolve_plugin_root()
        self.items_dir = self.plugin_root / "ui" / "items"
        self.data_dir = get_data_dir()
        self.audio = FoleyAudioPlayer()
        self.sprites = WinSpriteCache(self.items_dir)

        self.config: Dict[str, Any] = {}
        self.item: Dict[str, Any] = dict(DEFAULT_PHO_ITEM)
        self.custom_items: List[Dict[str, Any]] = []
        self.sessions: Dict[str, Dict[str, Any]] = {}
        self.window_to_session: Dict[str, str] = {}
        self.global_state: Dict[str, Any] = {
            "accumulatedUSD": 0.0,
            "sessionCount": 0,
            "totalSpentUSD": 0.0,
        }
        self.audio_cfg: Dict[str, Any] = {
            "muted": False,
            "masterVolume": 70,
            "enableUiTactile": True,
            "enableProgressAndStamp": False,
            "enableRainBounce": True,
            "timbre": "water",
        }

        self.root = tk.Tk()
        self.root.withdraw()
        self.icon_windows: Dict[str, Dict[str, Any]] = {}
        self.quick_popup: Optional[tk.Toplevel] = None
        self._popup_anchor_addr: Optional[str] = None
        self._pending_events: List[Dict[str, Any]] = []
        self._ev_lock = threading.Lock()
        self._running = True
        self._last_cfg_mtime: int = _file_mtime(self.data_dir / "config.json")
        self._last_custom_mtime: int = _file_mtime(self.data_dir / "custom-items.json")

    def get_components(self) -> Dict[str, Any]:
        defaults = {
            "showCountBadge": bool(self.config.get("showCountBadge", True)),
            "showHoverRing": True,
            "showFadedBase": True,
            "showRainEffect": True,
            "showQuickPopupAudio": True,
            "showQuickPopupFall": True,
            "showQuickPopupItems": True,
            "iconSizePx": 64,
            "iconOpacity": 100,
        }
        raw = self.config.get("components")
        if isinstance(raw, dict):
            defaults.update(raw)
        return defaults

    def get_metrics(self) -> Tuple[int, int, float]:
        c = self.get_components()
        art = max(44, min(112, int(c.get("iconSizePx", 64) or 64)))
        win = art + 16
        op = max(35, min(100, int(c.get("iconOpacity", 100) or 100))) / 100.0
        return art, win, op

    def hydrate_from_cli(self) -> None:
        cli_js = self.plugin_root / "bin" / "quota-meme.mjs"
        if not cli_js.is_file():
            return
        try:
            proc = subprocess.run(
                ["node", str(cli_js), "status", "--json", "--no-quota"],
                capture_output=True,
                text=True,
                timeout=4,
                env={**os.environ, "QUOTA_MEMES_HOME": str(self.data_dir)},
            )
            if proc.returncode == 0 and proc.stdout.strip():
                data = json.loads(proc.stdout)
                self.config = data.get("config", {})
                if isinstance(self.config.get("audio"), dict):
                    self.audio_cfg.update(self.config["audio"])
                if isinstance(data.get("item"), dict):
                    self.item = data["item"]
                if isinstance(data.get("customItems"), list):
                    self.custom_items = data["customItems"]
                st = data.get("state", {})
                self.global_state = {
                    "accumulatedUSD": float(st.get("accumulatedUSD", 0.0) or 0.0),
                    "sessionCount": int(st.get("sessionCount", 0) or 0),
                    "totalSpentUSD": float(st.get("totalSpentUSD", 0.0) or 0.0),
                }
                if isinstance(st.get("sessions"), dict):
                    self.sessions = st["sessions"]
                if isinstance(st.get("windowToSession"), dict):
                    self.window_to_session = st["windowToSession"]
        except Exception:
            pass

    def run_cli_async(self, *args: str) -> None:
        cli_js = self.plugin_root / "bin" / "quota-meme.mjs"
        if not cli_js.is_file():
            return
        kwargs: Dict[str, Any] = {
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
            "env": {
                **os.environ,
                "QUOTA_MEMES_PLUGIN_ROOT": str(self.plugin_root),
                "QUOTA_MEMES_HOME": str(self.data_dir),
            },
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = 0x08000000  # CREATE_NO_WINDOW
        subprocess.Popen(["node", str(cli_js), *args], **kwargs)

    def launch_studio(self) -> None:
        studio_py = self.plugin_root / "native" / "studio_win.py"
        if not studio_py.is_file():
            return
        py_cmd = "python" if sys.platform == "win32" else "python3"
        subprocess.Popen(
            [py_cmd, str(studio_py)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env={
                **os.environ,
                "QUOTA_MEMES_PLUGIN_ROOT": str(self.plugin_root),
                "QUOTA_MEMES_HOME": str(self.data_dir),
            },
        )

    def get_session(self, addr: str) -> Optional[Dict[str, Any]]:
        if addr == "__pinned_desktop__":
            return self.global_state
        skey = self.window_to_session.get(addr)
        if skey and skey in self.sessions:
            return self.sessions[skey]
        return None

    def _start_ipc_thread(self) -> None:
        def _loop() -> None:
            try:
                srv, _ = create_ipc_server()
            except OSError:
                return
            while self._running:
                try:
                    readable, _, _ = select.select([srv], [], [], 0.25)
                    if not readable:
                        continue
                    conn, _ = srv.accept()
                    with conn:
                        conn.settimeout(0.5)
                        chunks: List[bytes] = []
                        while True:
                            data = conn.recv(65536)
                            if not data:
                                break
                            chunks.append(data)
                            if b"\n" in data:
                                break
                        raw = b"".join(chunks).decode("utf-8", errors="ignore")
                        for line in raw.splitlines():
                            line = line.strip()
                            if not line:
                                continue
                            try:
                                ev = json.loads(line)
                                if isinstance(ev, dict):
                                    with self._ev_lock:
                                        self._pending_events.append(ev)
                            except json.JSONDecodeError:
                                pass
                except Exception:
                    continue
            try:
                srv.close()
            except OSError:
                pass

        t = threading.Thread(target=_loop, daemon=True)
        t.start()

    def close_quick_popup(self) -> None:
        if self.quick_popup is not None:
            try:
                self.quick_popup.destroy()
            except Exception:
                pass
            self.quick_popup = None
            self._popup_anchor_addr = None

    def open_quick_popup(self, addr: str) -> None:
        self.close_quick_popup()
        self._popup_anchor_addr = addr
        is_dark = self.config.get("theme") == "dark"
        lang = get_lang(self.config)
        comps = self.get_components()

        bg = "#1A1612" if is_dark else "#FFFCF5"
        btn_bg = "#231E18" if is_dark else "#F7F0E0"
        fg = "#F4EDE0" if is_dark else "#241C14"
        title_fg = "#F3CA68" if is_dark else "#8F5E08"
        border = "#D4A548" if is_dark else "#241C14"

        pop = tk.Toplevel(self.root)
        pop.overrideredirect(True)
        pop.attributes("-topmost", True)
        pop.configure(bg=border, padx=2, pady=2)

        inner = tk.Frame(pop, bg=bg, padx=10, pady=8)
        inner.pack(fill="both", expand=True)

        # Header + top-right Close
        hdr = tk.Frame(inner, bg=bg)
        hdr.pack(fill="x", pady=(0, 6))
        tk.Label(hdr, text=tr(lang, "popup_title"), bg=bg, fg=title_fg, font=("Segoe UI", 9, "bold")).pack(side="left")
        tk.Button(
            hdr,
            text="×",
            bg="#351715" if is_dark else "#FDECE8",
            fg="#F87171" if is_dark else "#8F2318",
            relief="flat",
            font=("Segoe UI", 10, "bold"),
            command=self.close_quick_popup,
        ).pack(side="right")

        if comps.get("showQuickPopupAudio", True):
            vol = tk.IntVar(value=int(self.audio_cfg.get("masterVolume", 70)))
            tk.Label(inner, text=f"{tr(lang, 'volume')}: {vol.get()}%", bg=bg, fg=fg, font=("Segoe UI", 8, "bold")).pack(anchor="w")
            sc = tk.Scale(
                inner,
                from_=0,
                to=100,
                orient="horizontal",
                variable=vol,
                bg=bg,
                fg=fg,
                troughcolor=btn_bg,
                highlightthickness=0,
                showvalue=False,
                command=lambda v: self.audio_cfg.update({"masterVolume": int(float(v)), "muted": False}),
            )
            sc.bind("<ButtonRelease-1>", lambda _e: self.run_cli_async("audio", "volume", str(vol.get())))
            sc.pack(fill="x", pady=(0, 4))

            t_row = tk.Frame(inner, bg=bg)
            t_row.pack(fill="x", pady=(0, 6))
            cur_bundle = str(self.audio_cfg.get("activeBundleId") or self.audio_cfg.get("timbre", "water"))
            for bid, tkey in (("water", "timbre_water"), ("wood-paper", "timbre_wood"), ("arcade-8bit", "timbre_8bit"), ("minimal", "timbre_minimal")):
                active = cur_bundle == bid
                tk.Button(
                    t_row,
                    text=tr(lang, tkey),
                    bg="#F7DA7E" if active else btn_bg,
                    fg="#241C14" if active else fg,
                    relief="flat",
                    font=("Segoe UI", 8, "bold"),
                    command=lambda b_id=bid: (
                        self.audio_cfg.update({"activeBundleId": b_id, "timbre": b_id}),
                        self.run_cli_async("audio", "bundle", b_id),
                        self.audio.play_stamp(self.audio_cfg),
                    ),
                ).pack(side="left", expand=True, fill="x", padx=1)

        if comps.get("showQuickPopupItems", True):
            tk.Label(inner, text=tr(lang, "pick_item"), bg=bg, fg=fg, font=("Segoe UI", 8, "bold")).pack(anchor="w")
            grid_f = tk.Frame(inner, bg=bg)
            grid_f.pack(fill="x", pady=(2, 6))
            cur_id = self.item.get("id", "pho-viet")
            for idx, (iid, _p) in enumerate(ITEM_CATALOG_SUMMARY[:8]):
                active = iid == cur_id
                tk.Button(
                    grid_f,
                    text=item_name(lang, iid)[:14],
                    bg="#F7DA7E" if active else btn_bg,
                    fg="#241C14" if active else fg,
                    relief="flat",
                    font=("Segoe UI", 8, "bold"),
                    command=lambda target=iid: self.run_cli_async("item", target),
                ).grid(row=idx // 2, column=idx % 2, sticky="ew", padx=1, pady=1)
            grid_f.columnconfigure(0, weight=1)
            grid_f.columnconfigure(1, weight=1)

        tk.Button(
            inner,
            text=tr(lang, "open_studio"),
            bg="#E5B33A",
            fg="#241C14",
            relief="flat",
            font=("Segoe UI", 9, "bold"),
            command=lambda: (self.close_quick_popup(), self.launch_studio()),
        ).pack(fill="x", pady=(2, 4))

        act = tk.Frame(inner, bg=bg)
        act.pack(fill="x", pady=(0, 3))
        for lbl, fn in (
            (tr(lang, "test_drop"), lambda: self.spawn_rain(addr, 1)),
            (tr(lang, "reset"), lambda: self.run_cli_async("reset", "all")),
        ):
            tk.Button(act, text=lbl, bg=btn_bg, fg=fg, relief="flat", font=("Segoe UI", 8, "bold"), command=fn).pack(
                side="left", expand=True, fill="x", padx=1
            )

        vis = tk.Frame(inner, bg=bg)
        vis.pack(fill="x")
        for lbl, fn in (
            (tr(lang, "hide_icon"), lambda a=addr: self.hide_window_icon(a)),
            (tr(lang, "quit"), self._quit),
        ):
            tk.Button(vis, text=lbl, bg=btn_bg, fg=fg, relief="flat", font=("Segoe UI", 8, "bold"), command=fn).pack(
                side="left", expand=True, fill="x", padx=1
            )

        pop.bind("<Escape>", lambda _e: self.close_quick_popup())
        entry = self.icon_windows.get(addr)
        px = max(12, (entry["x"] - 260) if entry else 200)
        py = max(12, (entry["y"] - 350) if entry else 200)
        pop.geometry(f"290x380+{px}+{py}")
        self.quick_popup = pop

    def spawn_rain(self, addr: Optional[str], count: int) -> None:
        if count <= 0 or not self.get_components().get("showRainEffect", True):
            return
        if self.config.get("reducedFx"):
            return
        entry = self.icon_windows.get(addr or "") if addr else None
        sw = self.root.winfo_screenwidth()
        sh = self.root.winfo_screenheight()
        ox = entry["x"] if entry else sw - 120
        oy = entry["y"] if entry else sh - 160
        fall_px = int(self.config.get("fallDistancePx", 0) or 0)
        floor_y = min(sh - 48, oy + fall_px) if fall_px > 0 else sh - 48

        rain = tk.Toplevel(self.root)
        rain.overrideredirect(True)
        rain.attributes("-topmost", True)
        rain.configure(bg=CHROMA_KEY)
        if sys.platform == "win32":
            rain.attributes("-transparentcolor", CHROMA_KEY)
            rain.update_idletasks()
            make_hwnd_clickthrough(rain.winfo_id())
        w_box, h_box = 260, max(180, floor_y - max(0, oy - 80) + 60)
        rx = max(0, min(sw - w_box, ox - w_box // 2))
        ry = max(0, oy - 60)
        rain.geometry(f"{w_box}x{h_box}+{rx}+{ry}")
        canvas = tk.Canvas(rain, width=w_box, height=h_box, bg=CHROMA_KEY, highlightthickness=0)
        canvas.pack()

        img = self.sprites.render_filled_tk(self.item, 40, 1.0, False)
        particles = []
        for _ in range(min(count, 16)):
            particles.append({
                "x": w_box / 2.0 + random.uniform(-24, 24),
                "y": 60.0,
                "vx": random.uniform(-110, 110),
                "vy": random.uniform(-180, -60),
                "bounces": 0,
            })

        t0 = time.monotonic()

        def _step() -> None:
            if not self._running or (time.monotonic() - t0) > 2.2:
                try:
                    rain.destroy()
                except Exception:
                    pass
                return
            canvas.delete("all")
            dt = 0.025
            for p in particles:
                p["vy"] += 1350.0 * dt
                p["x"] += p["vx"] * dt
                p["y"] += p["vy"] * dt
                if p["y"] > h_box - 28:
                    p["y"] = h_box - 28
                    p["vy"] = -abs(p["vy"]) * 0.45
                    p["vx"] *= 0.85
                    if p["bounces"] < 2:
                        self.audio.play_bounce(1, self.audio_cfg)
                        p["bounces"] += 1
                if img is not None:
                    canvas.create_image(p["x"], p["y"], image=img)
                else:
                    canvas.create_oval(p["x"] - 12, p["y"] - 12, p["x"] + 12, p["y"] + 12, fill="#E5B33A")
            rain._img_ref = img  # type: ignore[attr-defined]
            self.root.after(25, _step)

        _step()

    def _draw_icon_window(self, addr: str, entry: Dict[str, Any]) -> None:
        art_size, win_size, opacity = self.get_metrics()
        comps = self.get_components()
        win: tk.Toplevel = entry["win"]
        canvas: tk.Canvas = entry["canvas"]
        canvas.config(width=win_size, height=win_size)
        win.attributes("-alpha", opacity)

        bucket = self.get_session(addr)
        safe_price = max(0.01, float(self.item.get("priceUSD", 2.2)))
        total_spent = float(bucket.get("totalSpentUSD", 0.0) or 0.0) if bucket else 0.0
        if total_spent > 0.0:
            cnt = int(math.floor((total_spent + safe_price * 1e-9) / safe_price))
            acc = max(0.0, total_spent - cnt * safe_price)
        else:
            acc = float(bucket.get("accumulatedUSD", 0.0)) if bucket else 0.0
            cnt = int(bucket.get("sessionCount", 0)) if bucket else 0
        fill = max(0.0, min(0.9999, acc / safe_price))

        canvas.delete("all")
        img = self.sprites.render_filled_tk(
            self.item, art_size, fill, bool(comps.get("showFadedBase", True))
        )
        if img is not None:
            canvas.create_image(win_size / 2, win_size / 2, image=img)
            entry["img_ref"] = img
        if comps.get("showCountBadge", True) and cnt > 0:
            txt = f"+{cnt}"
            canvas.create_rectangle(win_size - 28, 2, win_size - 2, 18, fill="#F7DA7E", outline="#241C14", width=1.5)
            canvas.create_text(win_size - 15, 10, text=txt, fill="#241C14", font=("Segoe UI", 8, "bold"))

    def is_window_hidden(self, addr: str) -> bool:
        hidden = self.config.get("hiddenIcons")
        if not isinstance(hidden, dict) or not hidden:
            return False
        if addr in hidden:
            return True
        skey = self.window_to_session.get(addr)
        if skey and skey in hidden:
            return True
        return False

    def hide_window_icon(self, addr: str) -> None:
        skey = self.window_to_session.get(addr)
        key = skey or addr
        label = "Desktop (Pinned)" if addr == "__pinned_desktop__" else key
        hidden = self.config.setdefault("hiddenIcons", {})
        if not isinstance(hidden, dict):
            hidden = {}
            self.config["hiddenIcons"] = hidden
        hidden[key] = label

        cfg_path = self.data_dir / "config.json"
        disk_cfg = _read_json_safe(cfg_path, dict(self.config))
        if not isinstance(disk_cfg, dict):
            disk_cfg = dict(self.config)
        disk_hidden = disk_cfg.setdefault("hiddenIcons", {})
        if not isinstance(disk_hidden, dict):
            disk_hidden = {}
            disk_cfg["hiddenIcons"] = disk_hidden
        disk_hidden[key] = label
        try:
            cfg_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = cfg_path.with_suffix(f".tmp.{os.getpid()}")
            tmp.write_text(json.dumps(disk_cfg, indent=2, ensure_ascii=False), encoding="utf-8")
            tmp.replace(cfg_path)
            self._last_cfg_mtime = _file_mtime(cfg_path)
        except Exception:
            pass

        self.close_quick_popup()
        self._sync_windows()

    def _sync_windows(self) -> None:
        if not self._running:
            return
        always_show = bool(self.config.get("alwaysShowIcon", False))
        _, win_size, _ = self.get_metrics()
        anchor = self.config.get("defaultIconAnchor", {"relX": 0.93, "relY": 0.88})
        rx = max(0.0, min(1.0, float(anchor.get("relX", 0.93))))
        ry = max(0.0, min(1.0, float(anchor.get("relY", 0.88))))

        rects = enumerate_windows_ai()
        visible: Dict[str, WinRect] = {}
        for r in rects:
            if self.is_window_hidden(r.address):
                continue
            bucket = self.get_session(r.address)
            if not always_show and not has_spent_tokens(bucket):
                continue
            visible[r.address] = r

        if always_show and not visible and not self.is_window_hidden("__pinned_desktop__"):
            sw = self.root.winfo_screenwidth()
            sh = self.root.winfo_screenheight()
            visible["__pinned_desktop__"] = WinRect(
                address="__pinned_desktop__",
                pid=os.getpid(),
                x=0,
                y=0,
                width=sw,
                height=sh,
                title="Quota Memes",
                proc_name="desktop",
            )

        for addr, r in visible.items():
            tx = int(r.x + max(0, r.width - win_size) * rx)
            ty = int(r.y + max(0, r.height - win_size) * ry)
            if addr not in self.icon_windows:
                w = tk.Toplevel(self.root)
                w.overrideredirect(True)
                w.attributes("-topmost", True)
                w.configure(bg=CHROMA_KEY)
                if sys.platform == "win32":
                    w.attributes("-transparentcolor", CHROMA_KEY)
                c = tk.Canvas(w, width=win_size, height=win_size, bg=CHROMA_KEY, highlightthickness=0)
                c.pack()
                entry = {"win": w, "canvas": c, "x": tx, "y": ty, "img_ref": None}
                c.bind("<Button-3>", lambda _e, a=addr: self.close_quick_popup() if self.quick_popup else self.open_quick_popup(a))
                self.icon_windows[addr] = entry
            entry = self.icon_windows[addr]
            entry["x"], entry["y"] = tx, ty
            entry["win"].geometry(f"{win_size}x{win_size}+{tx}+{ty}")
            self._draw_icon_window(addr, entry)

        for addr in list(self.icon_windows.keys()):
            if addr not in visible:
                try:
                    self.icon_windows.pop(addr)["win"].destroy()
                except Exception:
                    pass

    def _poll_tick(self) -> None:
        if not self._running:
            return
        with self._ev_lock:
            events = list(self._pending_events)
            self._pending_events.clear()

        for ev in events:
            et = ev.get("type")
            if et == "quit":
                self._quit()
                return
            if isinstance(ev.get("config"), dict):
                self.config.update(ev["config"])
                if isinstance(ev["config"].get("audio"), dict):
                    self.audio_cfg = dict(ev["config"]["audio"])
            if isinstance(ev.get("customItems"), list):
                self.custom_items = ev["customItems"]
            if isinstance(ev.get("item"), dict):
                self.item = ev["item"]

            if et == "config_updated":
                self._last_cfg_mtime = _file_mtime(self.data_dir / "config.json")
                self._last_custom_mtime = _file_mtime(self.data_dir / "custom-items.json")
                if not isinstance(ev.get("item"), dict):
                    self.item = resolve_active_item(self.config, self.custom_items)
                self.sprites.clear()
                self._sync_windows()
                if self.quick_popup is not None and self._popup_anchor_addr:
                    self.open_quick_popup(self._popup_anchor_addr)
            elif et == "turn_delta":
                skey = str(ev.get("sessionKey", "global"))
                addr = ev.get("windowAddress")
                if isinstance(addr, str) and addr:
                    self.window_to_session[addr] = skey
                b = self.sessions.setdefault(skey, {})
                b["accumulatedUSD"] = float(ev.get("accumulatedUSD", 0.0))
                b["sessionCount"] = int(ev.get("sessionCount", 0))
                b["totalSpentUSD"] = float(ev.get("totalSpentUSD", 0.0))
                self._sync_windows()
                sc = int(ev.get("spawnCount", 0))
                if sc > 0:
                    self.audio.play_stamp(self.audio_cfg)
                    self.spawn_rain(addr if isinstance(addr, str) else None, sc)
                else:
                    self.audio.play_progress(float(ev.get("fillRatio", 0.0)), self.audio_cfg)
            elif et == "state_reset":
                for b in self.sessions.values():
                    b["accumulatedUSD"] = 0.0
                    b["sessionCount"] = 0
                    b["totalSpentUSD"] = 0.0
                self.global_state = {"accumulatedUSD": 0.0, "sessionCount": 0, "totalSpentUSD": 0.0}
                self._sync_windows()
            elif et == "test_rain":
                self.audio.play_stamp(self.audio_cfg)
                self.spawn_rain(ev.get("windowAddress"), int(ev.get("spawnCount", 3)))

        # Continuous disk-watch safety net for config.json / custom-items.json
        cfg_path = self.data_dir / "config.json"
        custom_path = self.data_dir / "custom-items.json"
        cfg_mt = _file_mtime(cfg_path)
        custom_mt = _file_mtime(custom_path)
        if cfg_mt != self._last_cfg_mtime or custom_mt != self._last_custom_mtime:
            self._last_cfg_mtime = cfg_mt
            self._last_custom_mtime = custom_mt
            disk_cfg = _read_json_safe(cfg_path, None)
            disk_custom = _read_json_safe(custom_path, None)
            if isinstance(disk_cfg, dict):
                self.config.update(disk_cfg)
                if isinstance(disk_cfg.get("audio"), dict):
                    self.audio_cfg = dict(disk_cfg["audio"])
            if isinstance(disk_custom, list):
                self.custom_items = disk_custom
            self.item = resolve_active_item(self.config, self.custom_items)
            self.sprites.clear()
            if self.quick_popup is not None and self._popup_anchor_addr:
                self.open_quick_popup(self._popup_anchor_addr)

        self._sync_windows()
        self.root.after(450, self._poll_tick)

    def _quit(self) -> None:
        self._running = False
        self.close_quick_popup()
        try:
            self.root.quit()
        except Exception:
            pass

    def run(self) -> None:
        self.hydrate_from_cli()
        self._start_ipc_thread()
        self._sync_windows()
        self.root.after(350, self._poll_tick)
        self.root.mainloop()


if __name__ == "__main__":
    WindowsOverlayDaemon().run()
