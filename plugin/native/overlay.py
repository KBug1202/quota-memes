#!/usr/bin/env python3
"""Per-Window Minimalist Cel-Shaded Icon Overlay & Window-Bounded Rain (Pure GTK3+Cairo).

Zero WebKit2, zero screen blocking:
- Each visible AI CLI / Desktop window on the active Hyprland workspace gets its
  own tiny 76x76 pure-GTK3+Cairo LayerShell icon window (KeyboardMode.NONE).
- Left-drag moves the icon anywhere inside its CLI window and persists the
  relative offset.
- Right-click opens a native quick-settings menu (Studio, Items, Audio, Fall
  Distance, Test Rain, Reset This Window, Save Default Position, Stop Overlay).
- Item rain bursts spawn a temporary 100% click-through pure-Cairo window
  bounded strictly to that CLI window's frame, honoring `fallDistancePx`
  (0 = window bottom bounce; >0 = fade out mid-air after N px), and destroy
  themselves automatically when particles finish.
"""

from __future__ import annotations

import base64
import ctypes
import json
import math
import os
import random
import signal
import socket
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import cairo
import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
gi.require_version("GtkLayerShell", "0.1")
from gi.repository import Gdk, GdkPixbuf, GLib, Gtk, GtkLayerShell  # noqa: E402

from audio_foley import FoleyAudioPlayer  # noqa: E402
from i18n_native import ITEM_CATALOG_SUMMARY, get_lang, item_name, tr  # noqa: E402
from ipc_transport import get_data_dir as _ipc_get_data_dir, resolve_active_item  # noqa: E402

ICON_WIN_SIZE = 76
ART_SIZE = 56


def _file_mtime(path: Path) -> int:
    try:
        return path.stat().st_mtime_ns
    except OSError:
        return 0


def resolve_plugin_root() -> Path:
    env_root = os.environ.get("QUOTA_MEMES_PLUGIN_ROOT") or os.environ.get("PLUGIN_ROOT")
    if env_root:
        return Path(env_root).resolve()
    return Path(__file__).resolve().parent.parent


def get_data_dir() -> Path:
    return _ipc_get_data_dir()


def get_socket_path() -> Path:
    if os.environ.get("QUOTA_MEMES_SOCKET"):
        return Path(os.environ["QUOTA_MEMES_SOCKET"])
    runtime_dir = os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir()
    return Path(runtime_dir) / "quota-memes.sock"


def get_pid_path() -> Path:
    runtime_dir = os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir()
    return Path(runtime_dir) / "quota-memes.pid"


def hex_rgba(hex_color: str, alpha: float = 1.0) -> Tuple[float, float, float, float]:
    h = hex_color.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
        alpha,
    )


def rounded_rect(
    ctx: cairo.Context, x: float, y: float, w: float, h: float, r: float
) -> None:
    r = min(r, w / 2.0, h / 2.0)
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
    ctx.close_path()


def apply_click_through(window: Gtk.Window) -> None:
    empty = cairo.Region()
    window.input_shape_combine_region(empty)
    gdk_win = window.get_window()
    if gdk_win is not None:
        gdk_win.input_shape_combine_region(empty, 0, 0)
        if hasattr(gdk_win, "set_pass_through"):
            gdk_win.set_pass_through(True)


def atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".tmp.{os.getpid()}")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def read_json_safe(path: Path, default: Any) -> Any:
    try:
        if path.is_file():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default


class SpriteCache:
    def __init__(self, items_dir: Path) -> None:
        self.items_dir = items_dir
        self._cache: Dict[str, Optional[cairo.Surface]] = {}

    def _pixbuf_to_surface(self, pb: GdkPixbuf.Pixbuf, size: int) -> cairo.Surface:
        scaled = pb.scale_simple(size, size, GdkPixbuf.InterpType.BILINEAR)
        return Gdk.cairo_surface_create_from_pixbuf(scaled or pb, 1, None)

    def get_surface(self, item: Dict[str, Any], size: int = ART_SIZE) -> Optional[cairo.Surface]:
        stamp_url = item.get("stampDataUrl")
        if isinstance(stamp_url, str) and stamp_url.startswith("data:image/"):
            key = f"stamp:{item.get('id')}:{len(stamp_url)}:{size}"
            if key in self._cache:
                return self._cache[key]
            try:
                _, b64 = stamp_url.split(",", 1)
                raw = base64.b64decode(b64)
                loader = GdkPixbuf.PixbufLoader()
                loader.write(raw)
                loader.close()
                pb = loader.get_pixbuf()
                surf = self._pixbuf_to_surface(pb, size) if pb else None
            except Exception:
                surf = None
            self._cache[key] = surf
            return surf

        item_id = str(item.get("svgId") or item.get("id") or "pho-viet")
        key = f"png:{item_id}:{size}"
        if key in self._cache:
            return self._cache[key]

        png_path = self.items_dir / f"{item_id}.png"
        if not png_path.is_file():
            png_path = self.items_dir / "pho-viet.png"
        surf = None
        if png_path.is_file():
            try:
                pb = GdkPixbuf.Pixbuf.new_from_file_at_scale(
                    str(png_path), size, size, True
                )
                if pb is not None:
                    surf = Gdk.cairo_surface_create_from_pixbuf(pb, 1, None)
            except Exception:
                surf = None
        self._cache[key] = surf
        return surf


@dataclass
class HyprMonitor:
    mon_id: int
    name: str
    x: int
    y: int
    width: int
    height: int
    active_ws: int
    gdk_monitor: Optional[Gdk.Monitor] = None


@dataclass
class TrackedWindow:
    address: str
    pid: int
    workspace_id: int
    monitor_id: int
    x: int
    y: int
    width: int
    height: int
    class_name: str
    title: str
    app_id: str


@dataclass
class RainParticle:
    item: Dict[str, Any]
    batch_count: int
    start_y: float
    x: float
    y: float
    vx: float
    vy: float
    angle: float
    ang_vel: float
    radius: float
    bounces: int = 0
    alpha: float = 1.0
    age_ms: float = 0.0


def plan_batches(spawn_count: int) -> List[int]:
    if spawn_count <= 0:
        return []
    out: List[int] = []
    rem = spawn_count
    if rem >= 100:
        fifties = rem // 50
        out.extend([50] * min(fifties, 20))
        rem -= fifties * 50
    if rem >= 20:
        tens = rem // 10
        out.extend([10] * min(tens, 20))
        rem -= tens * 10
    out.extend([1] * min(rem, 24))
    return out


DEFAULT_ITEMS_SUMMARY = [
    ("pho-viet", "Bát Phở Việt Nam ($2.20)", 2.2),
    ("su-57", "Chiến Đấu Cơ Su-57 ($35M)", 35_000_000.0),
    ("t90m-tank", "Xe Tăng Nga T-90M ($4.5M)", 4_500_000.0),
    ("ram-ddr5-16gb", "RAM DDR5 16GB ($55.00)", 55.0),
    ("xbox-5", "Xbox 5 ($599.99)", 599.99),
    ("gta-6", "Game GTA 6 ($79.99)", 79.99),
    ("quan-huy", "Quân Huy Liên Quân ($0.40)", 0.4),
    ("valorant-rr", "Valorant RR ($1.00)", 1.0),
    ("robux", "Robux Roblox ($0.99)", 0.99),
    ("primogem", "Nguyên Thạch Genshin ($0.99)", 0.99),
    ("vbucks", "V-Bucks Fortnite ($0.90)", 0.9),
    ("pubg-uc", "UC PUBG Mobile ($0.99)", 0.99),
]

DEFAULT_PHO_ITEM: Dict[str, Any] = {
    "id": "pho-viet",
    "name": "Bát Phở Việt Nam",
    "priceUSD": 2.2,
    "category": "food",
    "isCustom": False,
    "svgId": "pho-viet",
    "imagePath": "./items/pho-viet.png",
}


def has_spent_tokens(bucket: Optional[Dict[str, Any]]) -> bool:
    """Return True only when this window's session has actually spent tokens."""
    if not isinstance(bucket, dict):
        return False
    return (
        float(bucket.get("totalSpentUSD", 0.0) or 0.0) > 0.0
        or float(bucket.get("accumulatedUSD", 0.0) or 0.0) > 0.0
        or int(bucket.get("sessionCount", 0) or 0) > 0
    )


def query_hypr_json(cmd: str) -> Any:
    try:
        out = subprocess.check_output(
            ["hyprctl", cmd, "-j"],
            stderr=subprocess.DEVNULL,
            timeout=0.6,
            text=True,
        )
        return json.loads(out)
    except Exception:
        return []


def build_proc_tree() -> Tuple[Dict[int, List[int]], Dict[int, str]]:
    children: Dict[int, List[int]] = {}
    comms: Dict[int, str] = {}
    try:
        for name in os.listdir("/proc"):
            if not name.isdigit():
                continue
            pid = int(name)
            try:
                stat = Path(f"/proc/{pid}/stat").read_text(encoding="utf-8", errors="ignore")
                op = stat.find("(")
                cp = stat.rfind(")")
                if op == -1 or cp == -1:
                    continue
                comm = stat[op + 1 : cp].lower()
                fields = stat[cp + 2 :].strip().split()
                ppid = int(fields[1]) if len(fields) > 1 else 0
                comms[pid] = comm
                children.setdefault(ppid, []).append(pid)
            except OSError:
                continue
    except OSError:
        pass
    return children, comms


def detect_window_app_id(
    root_pid: int,
    class_name: str,
    title: str,
    children: Dict[int, List[int]],
    comms: Dict[int, str],
) -> Optional[str]:
    cls = class_name.lower()
    ttl = title.lower()
    if "antigravity" in cls or "antigravity" in ttl:
        return "antigravity-desktop"
    if cls == "cursor" or "cursor" in cls:
        return "cursor-ext"
    if cls in ("code", "code-oss") or "visual studio code" in cls:
        return "vscode-ext"

    queue = [root_pid]
    seen = {root_pid}
    while queue:
        pid = queue.pop(0)
        comm = comms.get(pid, "")
        if comm == "agy" or comm.startswith("antigravity"):
            return "antigravity-cli"
        if comm == "claude":
            return "claude-code-cli"
        if comm == "codex":
            return "codex-cli"
        if comm == "gemini":
            return "gemini-cli"
        if comm in ("node", "bun", "python3"):
            try:
                cmdline = (
                    Path(f"/proc/{pid}/cmdline")
                    .read_bytes()
                    .replace(b"\x00", b" ")
                    .decode("utf-8", errors="ignore")
                    .lower()
                )
                if "claude" in cmdline and "quota-meme" not in cmdline:
                    return "claude-code-cli"
                if "codex" in cmdline:
                    return "codex-cli"
                if "gemini" in cmdline and "antigravity" not in cmdline:
                    return "gemini-cli"
            except OSError:
                pass
        for ch in children.get(pid, ()):
            if ch not in seen:
                seen.add(ch)
                queue.append(ch)

    if ttl == "agy" or ttl.startswith("agy "):
        return "antigravity-cli"
    return None


class WindowRainBurst:
    """Temporary 100% click-through pure-Cairo rain window bounded to one CLI window."""

    def __init__(
        self,
        monitor: HyprMonitor,
        local_x: int,
        local_y: int,
        width: int,
        height: int,
        origin_x: float,
        origin_y: float,
        item: Dict[str, Any],
        spawn_count: int,
        fall_distance_px: int,
        sprites: SpriteCache,
        audio: FoleyAudioPlayer,
        audio_cfg: Dict[str, Any],
        on_done: Callable[["WindowRainBurst"], None],
    ) -> None:
        self.width = max(120, width)
        self.height = max(120, height)
        self.fall_distance_px = max(0, int(fall_distance_px))
        self.sprites = sprites
        self.audio = audio
        self.audio_cfg = audio_cfg
        self.on_done = on_done
        self.particles: List[RainParticle] = []
        self.tick_id: Optional[int] = None
        self.last_ts = time.monotonic()
        self.destroyed = False

        win = Gtk.Window(type=Gtk.WindowType.TOPLEVEL)
        win.set_decorated(False)
        win.set_app_paintable(True)
        win.set_accept_focus(False)
        win.set_focus_on_map(False)
        win.set_size_request(self.width, self.height)
        win.set_default_size(self.width, self.height)

        screen = win.get_screen()
        visual = screen.get_rgba_visual()
        if visual is not None and screen.is_composited():
            win.set_visual(visual)

        if GtkLayerShell.is_supported():
            GtkLayerShell.init_for_window(win)
            GtkLayerShell.set_layer(win, GtkLayerShell.Layer.OVERLAY)
            GtkLayerShell.set_namespace(win, "quota-memes-rain")
            GtkLayerShell.set_keyboard_mode(win, GtkLayerShell.KeyboardMode.NONE)
            GtkLayerShell.set_exclusive_zone(win, -1)
            if monitor.gdk_monitor is not None:
                GtkLayerShell.set_monitor(win, monitor.gdk_monitor)
            GtkLayerShell.set_anchor(win, GtkLayerShell.Edge.TOP, True)
            GtkLayerShell.set_anchor(win, GtkLayerShell.Edge.LEFT, True)
            GtkLayerShell.set_margin(win, GtkLayerShell.Edge.LEFT, max(0, local_x))
            GtkLayerShell.set_margin(win, GtkLayerShell.Edge.TOP, max(0, local_y))

        area = Gtk.DrawingArea()
        area.set_sensitive(False)
        area.connect("draw", self._draw)
        win.add(area)
        win.connect("realize", lambda w: apply_click_through(w))
        win.connect("map-event", lambda w, _e: (apply_click_through(w), False)[1])
        win.connect("size-allocate", lambda w, _a: apply_click_through(w))
        win.show_all()
        apply_click_through(win)
        GLib.idle_add(lambda: (apply_click_through(win), False)[1])

        self.win = win
        self.area = area

        batches = plan_batches(spawn_count)
        for idx, b in enumerate(batches):
            if idx == 0:
                self._emit(item, b, origin_x, origin_y)
            else:
                GLib.timeout_add(idx * 45, self._emit, item, b, origin_x, origin_y)

        self.tick_id = GLib.timeout_add(16, self._tick)

    def _emit(self, item: Dict[str, Any], batch: int, ox: float, oy: float) -> bool:
        if self.destroyed:
            return False
        radius = 30.0 if batch >= 50 else (26.0 if batch >= 10 else 20.0)
        sx = max(radius, min(self.width - radius, ox + random.uniform(-18.0, 18.0)))
        sy = max(radius, min(self.height - radius, oy))
        # Gentle arc inward from whichever horizontal half the icon sits on
        vx_dir = -1.0 if sx > self.width * 0.5 else 1.0
        vx = vx_dir * random.uniform(45.0, 180.0)
        vy = random.uniform(-220.0, -90.0) if self.fall_distance_px == 0 else random.uniform(-90.0, -20.0)
        self.particles.append(
            RainParticle(
                item=dict(item),
                batch_count=batch,
                start_y=sy,
                x=sx,
                y=sy,
                vx=vx,
                vy=vy,
                angle=random.uniform(-0.3, 0.3),
                ang_vel=random.uniform(-4.0, 4.0),
                radius=radius,
            )
        )
        return False

    def _tick(self) -> bool:
        if self.destroyed:
            return False
        now = time.monotonic()
        dt = min(0.04, max(0.004, now - self.last_ts))
        self.last_ts = now

        gravity = 1100.0 if self.fall_distance_px == 0 else 780.0
        alive: List[RainParticle] = []

        for p in self.particles:
            p.age_ms += dt * 1000.0
            p.vy += gravity * dt
            p.x += p.vx * dt
            p.y += p.vy * dt
            p.angle += p.ang_vel * dt

            if p.x < p.radius:
                p.x = p.radius
                p.vx = abs(p.vx) * 0.6
            elif p.x > self.width - p.radius:
                p.x = self.width - p.radius
                p.vx = -abs(p.vx) * 0.6

            if self.fall_distance_px > 0:
                fallen = max(0.0, p.y - p.start_y)
                fade_start = self.fall_distance_px * 0.5
                if fallen >= fade_start:
                    span = max(1.0, self.fall_distance_px - fade_start)
                    p.alpha = max(0.0, 1.0 - (fallen - fade_start) / span)
                if p.y > self.height - p.radius:
                    p.alpha = 0.0
            else:
                floor_y = self.height - p.radius - 6.0
                if p.y >= floor_y:
                    p.y = floor_y
                    if abs(p.vy) > 110.0:
                        p.vy = -abs(p.vy) * 0.54
                        p.vx *= 0.85
                        p.ang_vel *= 0.8
                        p.bounces += 1
                        self.audio.play_bounce(p.batch_count, self.audio_cfg)
                    else:
                        p.vy = 0.0
                        p.vx *= 0.88
                if p.age_ms > 2400.0:
                    p.alpha = max(0.0, 1.0 - (p.age_ms - 2400.0) / 750.0)

            if p.alpha > 0.02 and p.age_ms < 3600.0:
                alive.append(p)

        self.particles = alive
        self.area.queue_draw()

        if not self.particles:
            self.destroy()
            return False
        return True

    def _draw(self, _area: Gtk.DrawingArea, ctx: cairo.Context) -> bool:
        ctx.set_operator(cairo.OPERATOR_SOURCE)
        ctx.set_source_rgba(0, 0, 0, 0)
        ctx.paint()
        ctx.set_operator(cairo.OPERATOR_OVER)

        for p in self.particles:
            ctx.save()
            ctx.translate(p.x, p.y)
            ctx.rotate(p.angle)
            r = p.radius

            if p.batch_count > 1:
                rounded_rect(ctx, -r, -r, r * 2, r * 2, 9)
                ctx.set_source_rgba(*hex_rgba("#F7DA7E", p.alpha))
                ctx.fill_preserve()
                ctx.set_source_rgba(*hex_rgba("#241C14", p.alpha))
                ctx.set_line_width(2.4)
                ctx.stroke()

            surf_sz = int(r * 1.85)
            surf = self.sprites.get_surface(p.item, surf_sz)
            if surf is not None:
                ctx.set_source_surface(surf, -surf_sz / 2.0, -surf_sz / 2.0)
                ctx.paint_with_alpha(p.alpha)

            if p.batch_count > 1:
                badge = f"x{p.batch_count}"
                ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
                ctx.set_font_size(11.0)
                ext = ctx.text_extents(badge)
                bw = ext.width + 10
                bh = 15
                bx = r - bw + 3
                by = r - bh + 3
                rounded_rect(ctx, bx, by, bw, bh, 5)
                ctx.set_source_rgba(*hex_rgba("#E5B33A", p.alpha))
                ctx.fill_preserve()
                ctx.set_source_rgba(*hex_rgba("#241C14", p.alpha))
                ctx.set_line_width(1.5)
                ctx.stroke()
                ctx.set_source_rgba(*hex_rgba("#241C14", p.alpha))
                ctx.move_to(bx + 5, by + 11.5)
                ctx.show_text(badge)

            ctx.restore()
        return False

    def destroy(self) -> None:
        if self.destroyed:
            return
        self.destroyed = True
        if self.tick_id is not None:
            GLib.source_remove(self.tick_id)
            self.tick_id = None
        try:
            self.win.destroy()
        except Exception:
            pass
        self.on_done(self)


class WindowIconWidget:
    """Tiny 76x76 draggable, right-clickable minimalist item icon bound to one CLI window."""

    def __init__(
        self,
        daemon: "PerWindowOverlayDaemon",
        win_info: TrackedWindow,
        monitor: HyprMonitor,
    ) -> None:
        self.daemon = daemon
        self.win_info = win_info
        self.monitor = monitor
        self.margin_left = 0
        self.margin_top = 0
        self.hovered = False
        self.dragging = False
        self.drag_start_x = 0.0
        self.drag_start_y = 0.0
        self.pulse_until = 0.0

        art_size, win_size, _ = daemon.get_icon_metrics()
        self.win_size = win_size
        self.art_size = art_size

        win = Gtk.Window(type=Gtk.WindowType.TOPLEVEL)
        win.set_decorated(False)
        win.set_app_paintable(True)
        win.set_accept_focus(False)
        win.set_focus_on_map(False)
        win.set_size_request(win_size, win_size)
        win.set_default_size(win_size, win_size)

        screen = win.get_screen()
        visual = screen.get_rgba_visual()
        if visual is not None and screen.is_composited():
            win.set_visual(visual)

        if GtkLayerShell.is_supported():
            GtkLayerShell.init_for_window(win)
            GtkLayerShell.set_layer(win, GtkLayerShell.Layer.OVERLAY)
            GtkLayerShell.set_namespace(win, f"quota-memes-icon-{win_info.address[-6:]}")
            GtkLayerShell.set_keyboard_mode(win, GtkLayerShell.KeyboardMode.NONE)
            GtkLayerShell.set_exclusive_zone(win, -1)
            if monitor.gdk_monitor is not None:
                GtkLayerShell.set_monitor(win, monitor.gdk_monitor)
            GtkLayerShell.set_anchor(win, GtkLayerShell.Edge.TOP, True)
            GtkLayerShell.set_anchor(win, GtkLayerShell.Edge.LEFT, True)

        area = Gtk.DrawingArea()
        area.set_size_request(win_size, win_size)
        area.add_events(
            Gdk.EventMask.BUTTON_PRESS_MASK
            | Gdk.EventMask.BUTTON_RELEASE_MASK
            | Gdk.EventMask.POINTER_MOTION_MASK
            | Gdk.EventMask.ENTER_NOTIFY_MASK
            | Gdk.EventMask.LEAVE_NOTIFY_MASK
        )
        area.connect("draw", self._draw)
        area.connect("button-press-event", self._on_button_press)
        area.connect("motion-notify-event", self._on_motion)
        area.connect("button-release-event", self._on_button_release)
        area.connect("enter-notify-event", self._on_enter)
        area.connect("leave-notify-event", self._on_leave)
        win.add(area)

        self.win = win
        self.area = area
        self.reposition(win_info, monitor)
        self.win.show_all()

    def sync_size(self) -> None:
        art_size, win_size, _ = self.daemon.get_icon_metrics()
        if win_size != self.win_size or art_size != self.art_size:
            self.art_size = art_size
            self.win_size = win_size
            self.win.set_default_size(win_size, win_size)
            self.win.set_size_request(win_size, win_size)
            self.win.resize(win_size, win_size)
            self.area.set_size_request(win_size, win_size)
        self.reposition(self.win_info, self.monitor)
        self.area.queue_draw()

    def _window_local_bounds(self) -> Tuple[int, int, int, int]:
        lx = self.win_info.x - self.monitor.x
        ly = self.win_info.y - self.monitor.y
        return lx, ly, max(self.win_size, self.win_info.width), max(self.win_size, self.win_info.height)

    def _offset_key(self) -> str:
        skey = self.daemon.window_to_session.get(self.win_info.address)
        return skey or self.win_info.address

    def reposition(self, win_info: TrackedWindow, monitor: HyprMonitor) -> None:
        self.win_info = win_info
        monitor_changed = self.monitor.mon_id != monitor.mon_id
        self.monitor = monitor
        if monitor_changed and GtkLayerShell.is_supported() and monitor.gdk_monitor is not None:
            GtkLayerShell.set_monitor(self.win, monitor.gdk_monitor)

        if self.dragging:
            return

        lx, ly, ww, wh = self._window_local_bounds()
        offsets = self.daemon.config.get("windowIconOffsets", {})
        anchor = offsets.get(self._offset_key()) or offsets.get(win_info.address) or self.daemon.config.get(
            "defaultIconAnchor", {"relX": 0.93, "relY": 0.88}
        )
        rel_x = max(0.0, min(1.0, float(anchor.get("relX", 0.93))))
        rel_y = max(0.0, min(1.0, float(anchor.get("relY", 0.88))))

        avail_w = max(0, ww - self.win_size)
        avail_h = max(0, wh - self.win_size)
        target_x = int(lx + avail_w * rel_x)
        target_y = int(ly + avail_h * rel_y)

        if target_x != self.margin_left or target_y != self.margin_top:
            self.margin_left = max(0, target_x)
            self.margin_top = max(0, target_y)
            if GtkLayerShell.is_supported():
                GtkLayerShell.set_margin(self.win, GtkLayerShell.Edge.LEFT, self.margin_left)
                GtkLayerShell.set_margin(self.win, GtkLayerShell.Edge.TOP, self.margin_top)

    def get_relative_anchor(self) -> Dict[str, float]:
        lx, ly, ww, wh = self._window_local_bounds()
        avail_w = max(1, ww - self.win_size)
        avail_h = max(1, wh - self.win_size)
        rx = max(0.0, min(1.0, (self.margin_left - lx) / avail_w))
        ry = max(0.0, min(1.0, (self.margin_top - ly) / avail_h))
        return {"relX": round(rx, 4), "relY": round(ry, 4)}

    def get_icon_center_in_window(self) -> Tuple[float, float]:
        lx, ly, _, _ = self._window_local_bounds()
        return (
            float(self.margin_left - lx) + self.win_size / 2.0,
            float(self.margin_top - ly) + self.win_size / 2.0,
        )

    def trigger_pulse(self) -> None:
        self.pulse_until = time.monotonic() + 0.35
        self.area.queue_draw()
        GLib.timeout_add(380, lambda: (self.area.queue_draw(), False)[1])

    def _on_enter(self, *_args: Any) -> bool:
        self.hovered = True
        self.area.queue_draw()
        return False

    def _on_leave(self, *_args: Any) -> bool:
        if not self.dragging:
            self.hovered = False
            self.area.queue_draw()
        return False

    def _on_button_press(self, _widget: Gtk.Widget, ev: Gdk.EventButton) -> bool:
        if ev.button == 1:
            self.dragging = True
            self.drag_start_x = ev.x
            self.drag_start_y = ev.y
            self.area.queue_draw()
            return True
        if ev.button == 3:
            self._show_context_menu(ev)
            return True
        return False

    def _on_motion(self, _widget: Gtk.Widget, ev: Gdk.EventMotion) -> bool:
        if not self.dragging:
            return False
        dx = int(round(ev.x - self.drag_start_x))
        dy = int(round(ev.y - self.drag_start_y))
        if dx == 0 and dy == 0:
            return True

        lx, ly, ww, wh = self._window_local_bounds()
        min_x, max_x = max(0, lx), max(0, lx + ww - self.win_size)
        min_y, max_y = max(0, ly), max(0, ly + wh - self.win_size)
        self.margin_left = max(min_x, min(max_x, self.margin_left + dx))
        self.margin_top = max(min_y, min(max_y, self.margin_top + dy))

        if GtkLayerShell.is_supported():
            GtkLayerShell.set_margin(self.win, GtkLayerShell.Edge.LEFT, self.margin_left)
            GtkLayerShell.set_margin(self.win, GtkLayerShell.Edge.TOP, self.margin_top)
        return True

    def _on_button_release(self, _widget: Gtk.Widget, ev: Gdk.EventButton) -> bool:
        if ev.button == 1 and self.dragging:
            self.dragging = False
            anchor = self.get_relative_anchor()
            self.daemon.save_window_offset(self._offset_key(), anchor)
            self.area.queue_draw()
            return True
        return False

    def _show_context_menu(self, ev: Gdk.EventButton) -> None:
        if self.daemon.quick_popup is not None:
            self.daemon.close_quick_popup()
        else:
            self.daemon.open_quick_popup(self)

    def _draw(self, _area: Gtk.DrawingArea, ctx: cairo.Context) -> bool:
        ctx.set_operator(cairo.OPERATOR_SOURCE)
        ctx.set_source_rgba(0, 0, 0, 0)
        ctx.paint()
        ctx.set_operator(cairo.OPERATOR_OVER)

        comps = self.daemon.get_components()
        art_size, win_size, opacity = self.daemon.get_icon_metrics()
        bucket = self.daemon.get_session_for_window(self.win_info.address)
        item = self.daemon.item
        safe_price = max(0.01, float(item.get("priceUSD", 2.2)))
        total_spent = float(bucket.get("totalSpentUSD", 0.0) or 0.0) if bucket else 0.0
        if total_spent > 0.0:
            count = int(math.floor((total_spent + safe_price * 1e-9) / safe_price))
            acc_usd = max(0.0, total_spent - count * safe_price)
        else:
            acc_usd = float(bucket.get("accumulatedUSD", 0.0)) if bucket else 0.0
            count = int(bucket.get("sessionCount", 0)) if bucket else 0
        fill_ratio = max(0.0, min(0.9999, acc_usd / safe_price))

        cx = win_size / 2.0
        cy = win_size / 2.0
        scale = 1.12 if (time.monotonic() < self.pulse_until and not self.daemon.reduced_fx) else 1.0

        ctx.save()
        ctx.translate(cx, cy)
        ctx.scale(scale, scale)

        # Subtle hover/drag ring ONLY while hovered or dragging (respects showHoverRing)
        if comps.get("showHoverRing", True) and (self.hovered or self.dragging):
            ctx.arc(0, 0, art_size / 2.0 + 3.0, 0, math.tau)
            ctx.set_source_rgba(*hex_rgba("#FFFCF5", 0.16 * opacity))
            ctx.fill_preserve()
            ctx.set_source_rgba(*hex_rgba("#E5B33A", 0.92 * opacity))
            ctx.set_line_width(2.0)
            ctx.stroke()

        surf = self.daemon.sprites.get_surface(item, art_size)
        half = art_size / 2.0
        if surf is not None:
            # Bottom layer: faded blueprint outline (respects showFadedBase)
            if comps.get("showFadedBase", True):
                ctx.set_source_surface(surf, -half, -half)
                ctx.paint_with_alpha(0.24 * opacity)

            # Top layer: crisp full-color rising bottom-to-top (ZERO dashed lines)
            clip_h = art_size * fill_ratio
            if clip_h > 0.5:
                ctx.save()
                ctx.rectangle(-half, half - clip_h, art_size, clip_h)
                ctx.clip()
                ctx.set_source_surface(surf, -half, -half)
                ctx.paint_with_alpha(opacity)
                ctx.restore()
            elif not comps.get("showFadedBase", True):
                ctx.set_source_surface(surf, -half, -half)
                ctx.paint_with_alpha(0.35 * opacity)
        ctx.restore()

        # Tiny +N gold badge (only if showCountBadge is enabled and count > 0)
        if comps.get("showCountBadge", True) and self.daemon.config.get("showCountBadge", True) and count > 0:
            txt = f"+{count}"
            ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
            ctx.set_font_size(10.5)
            ext = ctx.text_extents(txt)
            bw = max(20.0, ext.width + 9.0)
            bh = 16.0
            bx = win_size - bw - 2.0
            by = 2.0
            rounded_rect(ctx, bx, by, bw, bh, 6.0)
            ctx.set_source_rgba(*hex_rgba("#F7DA7E", 0.98 * opacity))
            ctx.fill_preserve()
            ctx.set_source_rgba(*hex_rgba("#241C14", 0.98 * opacity))
            ctx.set_line_width(1.6)
            ctx.stroke()
            # data-keep-ink: dark ink on gold
            ctx.set_source_rgba(*hex_rgba("#241C14", opacity))
            ctx.move_to(bx + (bw - ext.width) / 2.0 - ext.x_bearing, by + 12.0)
            ctx.show_text(txt)

        return False

    def destroy(self) -> None:
        try:
            self.win.destroy()
        except Exception:
            pass


class PerWindowOverlayDaemon:
    def __init__(self) -> None:
        self.plugin_root = resolve_plugin_root()
        self.items_dir = self.plugin_root / "ui" / "items"
        self.socket_path = get_socket_path()
        self.pid_path = get_pid_path()
        self.data_dir = get_data_dir()
        self.audio = FoleyAudioPlayer()
        self.sprites = SpriteCache(self.items_dir)
        self.server_sock: Optional[socket.socket] = None
        self.hypr_sock: Optional[socket.socket] = None
        self.watcher_proc: Optional[subprocess.Popen[Any]] = None

        self.config: Dict[str, Any] = {}
        self.item: Dict[str, Any] = dict(DEFAULT_PHO_ITEM)
        self.custom_items: List[Dict[str, Any]] = []
        self.sessions: Dict[str, Dict[str, Any]] = {}
        self.window_to_session: Dict[str, str] = {}
        self.audio_cfg: Dict[str, Any] = {
            "muted": False,
            "masterVolume": 70,
            "enableUiTactile": True,
            "enableProgressAndStamp": False,
            "enableRainBounce": True,
            "timbre": "water",
        }
        self.reduced_fx: bool = False
        self.global_state: Dict[str, Any] = {
            "accumulatedUSD": 0.0,
            "sessionCount": 0,
            "totalSpentUSD": 0.0,
        }

        self.monitors_by_id: Dict[int, HyprMonitor] = {}
        self.icon_widgets: Dict[str, WindowIconWidget] = {}
        self.active_rain_bursts: List[WindowRainBurst] = []
        self.quick_popup: Optional[Gtk.Window] = None
        self._popup_anchor_widget: Optional[WindowIconWidget] = None
        self._popup_css_provider: Optional[Gtk.CssProvider] = None
        self._last_cfg_mtime: int = _file_mtime(self.data_dir / "config.json")
        self._last_custom_mtime: int = _file_mtime(self.data_dir / "custom-items.json")

    def get_components(self) -> Dict[str, Any]:
        defaults: Dict[str, Any] = {
            "showCountBadge": bool(self.config.get("showCountBadge", True)),
            "showHoverRing": True,
            "showFadedBase": True,
            "showRainEffect": True,
            "showQuickPopupAudio": True,
            "showQuickPopupFall": True,
            "showQuickPopupItems": True,
            "showStudioActiveBar": True,
            "showStudioQuotaCard": True,
            "iconSizePx": 64,
            "iconOpacity": 100,
        }
        raw = self.config.get("components")
        if isinstance(raw, dict):
            defaults.update(raw)
        return defaults

    def get_icon_metrics(self) -> Tuple[int, int, float]:
        comps = self.get_components()
        art_size = max(44, min(112, int(comps.get("iconSizePx", 64) or 64)))
        win_size = art_size + 16
        opacity = max(35, min(100, int(comps.get("iconOpacity", 100) or 100))) / 100.0
        return art_size, win_size, opacity

    def close_quick_popup(self) -> None:
        if self.quick_popup is not None:
            try:
                self.quick_popup.destroy()
            except Exception:
                pass
            self.quick_popup = None
            self._popup_anchor_widget = None

    def open_quick_popup(self, widget: WindowIconWidget) -> None:
        self.close_quick_popup()
        self._popup_anchor_widget = widget
        comps = self.get_components()
        lang = get_lang(self.config)
        pop_w = 296
        pop_h = 392

        screen = Gdk.Screen.get_default()
        if self._popup_css_provider is not None and screen is not None:
            try:
                Gtk.StyleContext.remove_provider_for_screen(screen, self._popup_css_provider)
            except Exception:
                pass
            self._popup_css_provider = None

        is_dark = self.config.get("theme") == "dark"
        css = Gtk.CssProvider()
        if is_dark:
            css.load_from_data(
                b"""
                window.qm-popup { background-color: #1A1612; background-image: none; border: 2px solid #D4A548; border-radius: 10px; }
                window.qm-popup scrolledwindow, window.qm-popup viewport, window.qm-popup flowbox { background-color: #1A1612; background-image: none; }
                .qm-title { color: #F3CA68; font-weight: 800; font-size: 12px; }
                .qm-label { color: #F4EDE0; font-weight: 700; font-size: 11px; }
                button.qm-btn { background-color: #231E18; background-image: none; color: #F4EDE0; border: 1.5px solid #5A4A35; border-radius: 6px; padding: 3px 7px; font-weight: 700; font-size: 11px; text-shadow: none; box-shadow: none; }
                button.qm-btn:hover { background-color: #2F271E; border-color: #D4A548; }
                button.qm-btn-close { background-color: #351715; background-image: none; color: #F87171; border: 1.5px solid #D4A548; border-radius: 6px; padding: 2px 8px; font-weight: 800; font-size: 12px; text-shadow: none; box-shadow: none; }
                button.qm-btn-close:hover { background-color: #C93B2B; color: #FFFCF5; }
                button.qm-btn-gold { background-color: #E5B33A; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 4px 8px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
                button.qm-btn-active { background-color: #F7DA7E; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 3px 7px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
                scale trough { background-color: #2F271E; background-image: none; border: 1px solid #5A4A35; border-radius: 6px; min-height: 6px; }
                scale highlight { background-color: #E5B33A; background-image: none; border-radius: 6px; }
                scale slider { background-color: #F7DA7E; background-image: none; border: 1.5px solid #241C14; border-radius: 50%; min-width: 14px; min-height: 14px; }
                """
            )
        else:
            css.load_from_data(
                b"""
                window.qm-popup { background-color: #FFFCF5; background-image: none; border: 2px solid #241C14; border-radius: 10px; }
                window.qm-popup scrolledwindow, window.qm-popup viewport, window.qm-popup flowbox { background-color: #FFFCF5; background-image: none; }
                .qm-title { color: #8F5E08; font-weight: 800; font-size: 12px; }
                .qm-label { color: #241C14; font-weight: 700; font-size: 11px; }
                button.qm-btn { background-color: #F7F0E0; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 3px 7px; font-weight: 700; font-size: 11px; text-shadow: none; box-shadow: none; }
                button.qm-btn:hover { background-color: #EDE1C9; }
                button.qm-btn-close { background-color: #FDECE8; background-image: none; color: #8F2318; border: 1.5px solid #241C14; border-radius: 6px; padding: 2px 8px; font-weight: 800; font-size: 12px; text-shadow: none; box-shadow: none; }
                button.qm-btn-close:hover { background-color: #C93B2B; color: #FFFCF5; }
                button.qm-btn-gold { background-color: #E5B33A; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 4px 8px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
                button.qm-btn-active { background-color: #F7DA7E; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 3px 7px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
                scale trough { background-color: #EDE1C9; background-image: none; border: 1px solid #241C14; border-radius: 6px; min-height: 6px; }
                scale highlight { background-color: #E5B33A; background-image: none; border-radius: 6px; }
                scale slider { background-color: #F7DA7E; background-image: none; border: 1.5px solid #241C14; border-radius: 50%; min-width: 14px; min-height: 14px; }
                """
            )
        if screen is not None:
            Gtk.StyleContext.add_provider_for_screen(
                screen, css, Gtk.STYLE_PROVIDER_PRIORITY_USER
            )
            self._popup_css_provider = css

        win = Gtk.Window(type=Gtk.WindowType.TOPLEVEL)
        win.get_style_context().add_class("qm-popup")
        win.set_decorated(False)
        win.set_size_request(pop_w, -1)
        win.set_default_size(pop_w, pop_h)

        mon = widget.monitor
        px = min(max(8, widget.margin_left - pop_w + widget.win_size), max(8, mon.width - pop_w - 8))
        py = min(max(8, widget.margin_top - pop_h - 6), max(8, mon.height - pop_h - 8))
        if widget.margin_top < pop_h + 12:
            py = min(max(8, widget.margin_top + widget.win_size + 6), max(8, mon.height - pop_h - 8))

        if GtkLayerShell.is_supported():
            GtkLayerShell.init_for_window(win)
            GtkLayerShell.set_layer(win, GtkLayerShell.Layer.OVERLAY)
            GtkLayerShell.set_namespace(win, "quota-memes-popup")
            GtkLayerShell.set_keyboard_mode(win, GtkLayerShell.KeyboardMode.ON_DEMAND)
            GtkLayerShell.set_exclusive_zone(win, -1)
            if mon.gdk_monitor is not None:
                GtkLayerShell.set_monitor(win, mon.gdk_monitor)
            GtkLayerShell.set_anchor(win, GtkLayerShell.Edge.TOP, True)
            GtkLayerShell.set_anchor(win, GtkLayerShell.Edge.LEFT, True)
            GtkLayerShell.set_margin(win, GtkLayerShell.Edge.LEFT, px)
            GtkLayerShell.set_margin(win, GtkLayerShell.Edge.TOP, py)

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        box.set_margin_top(10)
        box.set_margin_bottom(10)
        box.set_margin_start(10)
        box.set_margin_end(10)

        # Header + Fixed Top-Right Close
        hdr = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        title = Gtk.Label(label=tr(lang, "popup_title"))
        title.get_style_context().add_class("qm-title")
        title.set_xalign(0)
        hdr.pack_start(title, True, True, 0)
        btn_close = Gtk.Button(label="×")
        btn_close.get_style_context().add_class("qm-btn-close")
        btn_close.connect("clicked", lambda *_: self.close_quick_popup())
        hdr.pack_end(btn_close, False, False, 0)
        box.pack_start(hdr, False, False, 0)

        # Audio section (respects showQuickPopupAudio)
        if comps.get("showQuickPopupAudio", True):
            cur_vol = int(self.audio_cfg.get("masterVolume", 70))
            muted = bool(self.audio_cfg.get("muted", False))
            vol_hdr = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
            vol_lbl = Gtk.Label(
                label=f"{tr(lang, 'volume')}: {tr(lang, 'muted') if muted else f'{cur_vol}%'}"
            )
            vol_lbl.get_style_context().add_class("qm-label")
            vol_lbl.set_xalign(0)
            vol_hdr.pack_start(vol_lbl, True, True, 0)
            btn_mute = Gtk.Button(label=tr(lang, "unmute") if muted else tr(lang, "mute"))
            btn_mute.get_style_context().add_class("qm-btn")

            def _toggle_mute(*_a: Any) -> None:
                next_m = not bool(self.audio_cfg.get("muted", False))
                self.audio_cfg["muted"] = next_m
                self.run_cli_async("audio", "mute" if next_m else "unmute")
                btn_mute.set_label(tr(lang, "unmute") if next_m else tr(lang, "mute"))
                cur_v = int(self.audio_cfg.get("masterVolume", 70))
                vol_lbl.set_label(
                    f"{tr(lang, 'volume')}: {tr(lang, 'muted') if next_m else f'{cur_v}%'}"
                )

            btn_mute.connect("clicked", _toggle_mute)
            vol_hdr.pack_end(btn_mute, False, False, 0)
            box.pack_start(vol_hdr, False, False, 0)

            adj = Gtk.Adjustment(value=cur_vol, lower=0, upper=100, step_increment=1, page_increment=10)
            scale = Gtk.Scale(orientation=Gtk.Orientation.HORIZONTAL, adjustment=adj)
            scale.set_draw_value(False)
            scale.set_hexpand(True)

            def _on_vol_changed(sc: Gtk.Scale) -> None:
                val = int(round(sc.get_value()))
                self.audio_cfg["masterVolume"] = val
                if val > 0:
                    self.audio_cfg["muted"] = False
                    btn_mute.set_label(tr(lang, "mute"))
                vol_lbl.set_label(f"{tr(lang, 'volume')}: {val}%")

            def _on_vol_release(_sc: Gtk.Scale, _ev: Any) -> bool:
                val = int(round(scale.get_value()))
                self.run_cli_async("audio", "volume", str(val))
                self.audio.play_ui(self.audio_cfg)
                return False

            scale.connect("value-changed", _on_vol_changed)
            scale.connect("button-release-event", _on_vol_release)
            box.pack_start(scale, False, False, 0)

            # Sound Bundle switcher (4 built-in + any custom bundles)
            t_grid = Gtk.FlowBox()
            t_grid.set_max_children_per_line(4)
            t_grid.set_selection_mode(Gtk.SelectionMode.NONE)
            bundle_btns: Dict[str, Gtk.Button] = {}
            cur_bundle = str(
                self.audio_cfg.get("activeBundleId") or self.audio_cfg.get("timbre", "water")
            )

            def _select_bundle(_w: Any, b_id: str) -> None:
                self.audio_cfg["activeBundleId"] = b_id
                if b_id in ("water", "wood-paper", "arcade-8bit", "minimal"):
                    self.audio_cfg["timbre"] = b_id
                self.run_cli_async("audio", "bundle", b_id)
                self.audio.play_stamp(self.audio_cfg)
                for k, btn_ref in bundle_btns.items():
                    sc_ctx = btn_ref.get_style_context()
                    sc_ctx.remove_class("qm-btn-active")
                    sc_ctx.remove_class("qm-btn")
                    sc_ctx.add_class("qm-btn-active" if k == b_id else "qm-btn")

            for bid, tkey in (
                ("water", "timbre_water"),
                ("wood-paper", "timbre_wood"),
                ("arcade-8bit", "timbre_8bit"),
                ("minimal", "timbre_minimal"),
            ):
                b = Gtk.Button(label=tr(lang, tkey))
                b.get_style_context().add_class(
                    "qm-btn-active" if cur_bundle == bid else "qm-btn"
                )
                b.connect("clicked", _select_bundle, bid)
                bundle_btns[bid] = b
                t_grid.add(b)

            raw_bundles = self.audio_cfg.get("soundBundles")
            if isinstance(raw_bundles, dict):
                for cid, bdata in raw_bundles.items():
                    if cid in bundle_btns or not isinstance(bdata, dict):
                        continue
                    b = Gtk.Button(label=str(bdata.get("name", cid))[:10])
                    b.get_style_context().add_class(
                        "qm-btn-active" if cur_bundle == cid else "qm-btn"
                    )
                    b.connect("clicked", _select_bundle, cid)
                    bundle_btns[cid] = b
                    t_grid.add(b)
            box.pack_start(t_grid, False, False, 0)

        # Fall distance section (respects showQuickPopupFall)
        if comps.get("showQuickPopupFall", True):
            f_lbl = Gtk.Label(label=tr(lang, "fall_height"))
            f_lbl.get_style_context().add_class("qm-label")
            f_lbl.set_xalign(0)
            box.pack_start(f_lbl, False, False, 0)
            cur_fall = int(self.config.get("fallDistancePx", 0))
            f_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)
            fall_btns: Dict[int, Gtk.Button] = {}

            def _select_fall(_w: Any, fv: int) -> None:
                self.config["fallDistancePx"] = fv
                self.run_cli_async("fall", "bottom" if fv == 0 else str(fv))
                for k, btn_ref in fall_btns.items():
                    sc_ctx = btn_ref.get_style_context()
                    sc_ctx.remove_class("qm-btn-active")
                    sc_ctx.remove_class("qm-btn")
                    sc_ctx.add_class("qm-btn-active" if k == fv else "qm-btn")

            for fval, flbl in ((160, "160px"), (300, "300px"), (500, "500px"), (0, tr(lang, "fall_bottom"))):
                b = Gtk.Button(label=flbl)
                b.get_style_context().add_class("qm-btn-active" if cur_fall == fval else "qm-btn")
                b.connect("clicked", _select_fall, fval)
                fall_btns[fval] = b
                f_row.pack_start(b, True, True, 0)
            box.pack_start(f_row, False, False, 0)

        # Item switcher section (respects showQuickPopupItems; stays open on click!)
        if comps.get("showQuickPopupItems", True):
            i_lbl = Gtk.Label(label=tr(lang, "pick_item"))
            i_lbl.get_style_context().add_class("qm-label")
            i_lbl.set_xalign(0)
            box.pack_start(i_lbl, False, False, 0)
            scroll = Gtk.ScrolledWindow()
            scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
            scroll.set_min_content_height(96)
            item_grid = Gtk.FlowBox()
            item_grid.set_max_children_per_line(2)
            item_grid.set_selection_mode(Gtk.SelectionMode.NONE)
            cur_id = self.item.get("id", "pho-viet")
            item_btns: Dict[str, Gtk.Button] = {}

            def _select_item(_w: Any, target: str) -> None:
                self.run_cli_async("item", target)
                for k, btn_ref in item_btns.items():
                    sc_ctx = btn_ref.get_style_context()
                    sc_ctx.remove_class("qm-btn-active")
                    sc_ctx.remove_class("qm-btn")
                    sc_ctx.add_class("qm-btn-active" if k == target else "qm-btn")

            for iid, _p in ITEM_CATALOG_SUMMARY:
                b = Gtk.Button(label=item_name(lang, iid))
                b.get_style_context().add_class("qm-btn-active" if iid == cur_id else "qm-btn")
                b.connect("clicked", _select_item, iid)
                item_btns[iid] = b
                item_grid.add(b)
            for cust in self.custom_items:
                cid = str(cust.get("id", ""))
                cname = str(cust.get("name", cid))[:14]
                b = Gtk.Button(label=cname)
                b.get_style_context().add_class("qm-btn-active" if cid == cur_id else "qm-btn")
                b.connect("clicked", _select_item, cid)
                item_btns[cid] = b
                item_grid.add(b)
            scroll.add(item_grid)
            box.pack_start(scroll, True, True, 0)

        # Action buttons
        btn_studio = Gtk.Button(label=tr(lang, "open_studio"))
        btn_studio.get_style_context().add_class("qm-btn-gold")
        btn_studio.connect("clicked", lambda *_: (self.close_quick_popup(), self.launch_studio()))
        box.pack_start(btn_studio, False, False, 0)

        act_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)
        for albl, acb in (
            (tr(lang, "test_drop"), lambda: self.spawn_rain_for_window(widget.win_info.address, 1)),
            (tr(lang, "reset"), lambda: self.reset_window_session(widget.win_info.address)),
            (tr(lang, "save_anchor"), lambda: self.save_default_anchor(widget.get_relative_anchor())),
        ):
            b = Gtk.Button(label=albl)
            b.get_style_context().add_class("qm-btn")
            b.connect("clicked", lambda _w, fn=acb: fn())
            act_row.pack_start(b, True, True, 0)
        box.pack_start(act_row, False, False, 0)

        vis_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)
        btn_hide_one = Gtk.Button(label=tr(lang, "hide_icon"))
        btn_hide_one.get_style_context().add_class("qm-btn")
        btn_hide_one.connect("clicked", lambda *_: self.hide_window_icon(widget))
        vis_row.pack_start(btn_hide_one, True, True, 0)

        btn_quit_all = Gtk.Button(label=tr(lang, "quit"))
        btn_quit_all.get_style_context().add_class("qm-btn")
        btn_quit_all.connect("clicked", lambda *_: Gtk.main_quit())
        vis_row.pack_start(btn_quit_all, True, True, 0)
        box.pack_start(vis_row, False, False, 0)

        win.add(box)
        win.connect(
            "key-press-event",
            lambda _w, kev: (self.close_quick_popup(), True)[1]
            if kev.keyval == Gdk.KEY_Escape
            else False,
        )
        # NOTE: Intentionally NO focus-out-event auto-close!
        # On Hyprland follow_mouse, focus-out fires when moving down across child widgets.
        win.show_all()
        self.quick_popup = win

    def _hydrate_from_cli(self) -> None:
        cli_js = self.plugin_root / "bin" / "quota-meme.mjs"
        if not cli_js.is_file():
            return
        try:
            proc = subprocess.run(
                ["node", str(cli_js), "status", "--json", "--no-quota"],
                capture_output=True,
                text=True,
                timeout=3,
                env={**os.environ, "QUOTA_MEMES_HOME": str(self.data_dir)},
            )
            if proc.returncode == 0 and proc.stdout.strip():
                data = json.loads(proc.stdout)
                self.config = data.get("config", {})
                self.reduced_fx = bool(self.config.get("reducedFx", False))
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

    def is_window_hidden(self, address: str) -> bool:
        hidden = self.config.get("hiddenIcons")
        if not isinstance(hidden, dict) or not hidden:
            return False
        if address in hidden:
            return True
        skey = self.window_to_session.get(address)
        if skey and skey in hidden:
            return True
        return False

    def hide_window_icon(self, widget: WindowIconWidget) -> None:
        addr = widget.win_info.address
        key = widget._offset_key()
        if addr == "__pinned_desktop__":
            label = "Desktop (Pinned)"
        else:
            cls_name = widget.win_info.class_name or widget.win_info.app_id or "window"
            ttl = (widget.win_info.title or addr).strip()[:28]
            label = f"{cls_name} · {ttl}" if ttl else cls_name

        hidden = self.config.setdefault("hiddenIcons", {})
        if not isinstance(hidden, dict):
            hidden = {}
            self.config["hiddenIcons"] = hidden
        hidden[key] = label

        cfg_path = self.data_dir / "config.json"
        disk_cfg = read_json_safe(cfg_path, dict(self.config))
        disk_hidden = disk_cfg.setdefault("hiddenIcons", {})
        if not isinstance(disk_hidden, dict):
            disk_hidden = {}
            disk_cfg["hiddenIcons"] = disk_hidden
        disk_hidden[key] = label
        atomic_write_json(cfg_path, disk_cfg)
        self._last_cfg_mtime = _file_mtime(cfg_path)

        self.close_quick_popup()
        self._sync_windows()

    def get_session_for_window(self, address: str) -> Optional[Dict[str, Any]]:
        if address == "__pinned_desktop__":
            return self.global_state
        skey = self.window_to_session.get(address)
        if skey and skey in self.sessions:
            return self.sessions[skey]
        return None

    def save_window_offset(self, key: str, anchor: Dict[str, float]) -> None:
        offsets = self.config.setdefault("windowIconOffsets", {})
        offsets[key] = anchor
        cfg_path = self.data_dir / "config.json"
        disk_cfg = read_json_safe(cfg_path, dict(self.config))
        disk_offsets = disk_cfg.setdefault("windowIconOffsets", {})
        disk_offsets[key] = anchor
        atomic_write_json(cfg_path, disk_cfg)
        self._last_cfg_mtime = _file_mtime(cfg_path)

    def save_default_anchor(self, anchor: Dict[str, float]) -> None:
        self.config["defaultIconAnchor"] = anchor
        self.config["windowIconOffsets"] = {}
        cfg_path = self.data_dir / "config.json"
        disk_cfg = read_json_safe(cfg_path, dict(self.config))
        disk_cfg["defaultIconAnchor"] = anchor
        disk_cfg["windowIconOffsets"] = {}
        atomic_write_json(cfg_path, disk_cfg)
        self._last_cfg_mtime = _file_mtime(cfg_path)
        self._sync_windows()

    def run_cli_async(self, *args: str) -> None:
        cli_js = self.plugin_root / "bin" / "quota-meme.mjs"
        if not cli_js.is_file():
            return
        subprocess.Popen(
            ["node", str(cli_js), *args],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
            env={
                **os.environ,
                "QUOTA_MEMES_PLUGIN_ROOT": str(self.plugin_root),
                "QUOTA_MEMES_HOME": str(self.data_dir),
            },
        )

    def launch_studio(self) -> None:
        studio_py = self.plugin_root / "native" / "studio.py"
        if not studio_py.is_file():
            return
        subprocess.Popen(
            ["python3", str(studio_py)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
            env={
                **os.environ,
                "QUOTA_MEMES_PLUGIN_ROOT": str(self.plugin_root),
                "QUOTA_MEMES_HOME": str(self.data_dir),
            },
        )

    def reset_window_session(self, address: str) -> None:
        skey = self.window_to_session.get(address)
        if skey:
            self.run_cli_async("reset", skey)
            if skey in self.sessions:
                self.sessions[skey]["accumulatedUSD"] = 0.0
                self.sessions[skey]["sessionCount"] = 0
                self.sessions[skey]["totalSpentUSD"] = 0.0
        self._sync_windows()

    def _refresh_monitors(self) -> None:
        raw_mons = query_hypr_json("monitors")
        disp = Gdk.Display.get_default()
        gdk_mons: List[Tuple[Gdk.Rectangle, Gdk.Monitor]] = []
        if disp is not None:
            for i in range(disp.get_n_monitors()):
                m = disp.get_monitor(i)
                if m is not None:
                    gdk_mons.append((m.get_geometry(), m))

        new_map: Dict[int, HyprMonitor] = {}
        for rm in raw_mons if isinstance(raw_mons, list) else []:
            if not isinstance(rm, dict):
                continue
            mid = int(rm.get("id", 0))
            mx = int(rm.get("x", 0))
            my = int(rm.get("y", 0))
            mw = int(rm.get("width", 1920))
            mh = int(rm.get("height", 1080))
            aws = int((rm.get("activeWorkspace") or {}).get("id", 0))
            matched_gdk = None
            for rect, gm in gdk_mons:
                if rect.x == mx and rect.y == my:
                    matched_gdk = gm
                    break
            if matched_gdk is None and gdk_mons:
                matched_gdk = gdk_mons[min(mid, len(gdk_mons) - 1)][1]
            new_map[mid] = HyprMonitor(
                mon_id=mid,
                name=str(rm.get("name", "")),
                x=mx,
                y=my,
                width=mw,
                height=mh,
                active_ws=aws,
                gdk_monitor=matched_gdk,
            )
        self.monitors_by_id = new_map

    def _sync_windows(self) -> bool:
        self._refresh_monitors()
        raw_clients = query_hypr_json("clients")
        if not isinstance(raw_clients, list):
            return True

        children, comms = build_proc_tree()
        visible_addrs: set[str] = set()

        for c in raw_clients:
            if not isinstance(c, dict):
                continue
            addr = str(c.get("address", ""))
            pid = c.get("pid")
            if not addr or not isinstance(pid, int):
                continue
            ws_id = int((c.get("workspace") or {}).get("id", -1))
            mon_id = int(c.get("monitor", 0))
            mon = self.monitors_by_id.get(mon_id)
            if mon is None or ws_id != mon.active_ws:
                continue
            if c.get("hidden"):
                continue

            at = c.get("at") or [0, 0]
            sz = c.get("size") or [0, 0]
            w, h = int(sz[0]), int(sz[1])
            if w < 100 or h < 80:
                continue

            app_id = detect_window_app_id(
                pid, str(c.get("class", "")), str(c.get("title", "")), children, comms
            )
            if not app_id and addr not in self.window_to_session:
                continue

            if self.is_window_hidden(addr):
                continue

            # Zero-Token Gate (overridden when alwaysShowIcon is enabled)
            always_show = bool(self.config.get("alwaysShowIcon", False))
            bucket = self.get_session_for_window(addr)
            if not always_show and not has_spent_tokens(bucket):
                continue

            info = TrackedWindow(
                address=addr,
                pid=pid,
                workspace_id=ws_id,
                monitor_id=mon_id,
                x=int(at[0]),
                y=int(at[1]),
                width=w,
                height=h,
                class_name=str(c.get("class", "")),
                title=str(c.get("title", "")),
                app_id=app_id or "antigravity-cli",
            )
            visible_addrs.add(addr)

            existing = self.icon_widgets.get(addr)
            if existing is None:
                self.icon_widgets[addr] = WindowIconWidget(self, info, mon)
            else:
                existing.reposition(info, mon)

        # Always-show fallback: if alwaysShowIcon is ON and no AI window is visible, pin 1 corner icon on primary monitor
        if (
            bool(self.config.get("alwaysShowIcon", False))
            and not visible_addrs
            and self.monitors_by_id
            and not self.is_window_hidden("__pinned_desktop__")
        ):
            primary_mon = next(iter(self.monitors_by_id.values()))
            pinned_addr = "__pinned_desktop__"
            pinned_info = TrackedWindow(
                address=pinned_addr,
                pid=os.getpid(),
                workspace_id=primary_mon.active_ws,
                monitor_id=primary_mon.mon_id,
                x=primary_mon.x,
                y=primary_mon.y,
                width=primary_mon.width,
                height=primary_mon.height,
                class_name="desktop",
                title="Quota Memes",
                app_id="antigravity-desktop",
            )
            visible_addrs.add(pinned_addr)
            existing_pinned = self.icon_widgets.get(pinned_addr)
            if existing_pinned is None:
                self.icon_widgets[pinned_addr] = WindowIconWidget(self, pinned_info, primary_mon)
            else:
                existing_pinned.reposition(pinned_info, primary_mon)

        # Destroy icons for closed or non-visible workspace windows
        for addr in list(self.icon_widgets.keys()):
            if addr not in visible_addrs:
                w = self.icon_widgets.pop(addr)
                w.destroy()

        return True

    def spawn_rain_for_window(self, address: Optional[str], spawn_count: int) -> None:
        if self.reduced_fx or spawn_count <= 0 or not self.get_components().get("showRainEffect", True):
            return
        if address and self.is_window_hidden(address):
            return
        widget = self.icon_widgets.get(address or "") if address else None
        if widget is None and self.icon_widgets:
            widget = next(iter(self.icon_widgets.values()))

        def _on_done(burst: WindowRainBurst) -> None:
            if burst in self.active_rain_bursts:
                self.active_rain_bursts.remove(burst)

        fall_px = int(self.config.get("fallDistancePx", 0))

        if widget is not None:
            widget.trigger_pulse()
            lx, ly, ww, wh = widget._window_local_bounds()
            ox, oy = widget.get_icon_center_in_window()
            mon = widget.monitor
        else:
            # Fallback for "Thử mưa" when 0 tokens spent (no permanent icon shown)
            if not self.monitors_by_id:
                self._refresh_monitors()
            if not self.monitors_by_id:
                return
            mon = next(iter(self.monitors_by_id.values()))
            ww = min(560, mon.width - 40)
            wh = min(460, mon.height - 40)
            lx = max(20, (mon.width - ww) // 2)
            ly = max(20, (mon.height - wh) // 2)
            ox = ww / 2.0
            oy = 48.0

        burst = WindowRainBurst(
            monitor=mon,
            local_x=lx,
            local_y=ly,
            width=ww,
            height=wh,
            origin_x=ox,
            origin_y=oy,
            item=self.item,
            spawn_count=spawn_count,
            fall_distance_px=fall_px,
            sprites=self.sprites,
            audio=self.audio,
            audio_cfg=self.audio_cfg,
            on_done=_on_done,
        )
        self.active_rain_bursts.append(burst)

    def _apply_config_dict(
        self,
        cfg_patch: Dict[str, Any],
        item: Optional[Dict[str, Any]] = None,
        custom_items: Optional[List[Dict[str, Any]]] = None,
    ) -> None:
        if isinstance(cfg_patch, dict) and cfg_patch:
            self.config.update(cfg_patch)
            self.reduced_fx = bool(self.config.get("reducedFx", self.reduced_fx))
            if isinstance(cfg_patch.get("audio"), dict):
                self.audio_cfg = dict(cfg_patch["audio"])
        if isinstance(custom_items, list):
            self.custom_items = custom_items
        if isinstance(item, dict) and item:
            self.item = item
        else:
            self.item = resolve_active_item(self.config, self.custom_items)
        self.sprites._cache.clear()
        self._sync_windows()
        for w in self.icon_widgets.values():
            w.sync_size()
        if self.quick_popup is not None and self._popup_anchor_widget is not None:
            anchor_w = self._popup_anchor_widget
            if anchor_w in self.icon_widgets.values():
                self.open_quick_popup(anchor_w)
            else:
                self.close_quick_popup()

    def _poll_disk_config(self) -> bool:
        cfg_path = self.data_dir / "config.json"
        custom_path = self.data_dir / "custom-items.json"
        cfg_mt = _file_mtime(cfg_path)
        custom_mt = _file_mtime(custom_path)
        if cfg_mt == self._last_cfg_mtime and custom_mt == self._last_custom_mtime:
            return True
        self._last_cfg_mtime = cfg_mt
        self._last_custom_mtime = custom_mt
        disk_cfg = read_json_safe(cfg_path, None)
        disk_custom = read_json_safe(custom_path, None)
        if isinstance(disk_cfg, dict) or isinstance(disk_custom, list):
            self._apply_config_dict(
                disk_cfg if isinstance(disk_cfg, dict) else {},
                None,
                disk_custom if isinstance(disk_custom, list) else None,
            )
        return True

    def _dispatch_event(self, ev: Dict[str, Any]) -> None:
        ev_type = ev.get("type")
        if ev_type == "quit":
            Gtk.main_quit()
            return
        if ev_type == "ping":
            return

        if ev_type == "config_updated":
            self._last_cfg_mtime = _file_mtime(self.data_dir / "config.json")
            self._last_custom_mtime = _file_mtime(self.data_dir / "custom-items.json")
            self._apply_config_dict(
                ev.get("config") if isinstance(ev.get("config"), dict) else {},
                ev.get("item") if isinstance(ev.get("item"), dict) else None,
                ev.get("customItems") if isinstance(ev.get("customItems"), list) else None,
            )
            return

        if isinstance(ev.get("config"), dict):
            self.config.update(ev["config"])
            self.reduced_fx = bool(self.config.get("reducedFx", self.reduced_fx))
            if isinstance(ev["config"].get("audio"), dict):
                self.audio_cfg = dict(ev["config"]["audio"])
        if isinstance(ev.get("item"), dict):
            self.item = ev["item"]

        if ev_type == "session_bound":
            addr = str(ev.get("windowAddress", ""))
            skey = str(ev.get("sessionKey", ""))
            if addr and skey:
                self.window_to_session[addr] = skey
                if isinstance(ev.get("session"), dict):
                    self.sessions[skey] = ev["session"]
                self._sync_windows()
                w = self.icon_widgets.get(addr)
                if w:
                    w.area.queue_draw()

        elif ev_type == "turn_delta":
            skey = str(ev.get("sessionKey", "global"))
            addr = ev.get("windowAddress")
            if isinstance(addr, str) and addr:
                self.window_to_session[addr] = skey
            bucket = self.sessions.setdefault(skey, {})
            bucket["accumulatedUSD"] = float(ev.get("accumulatedUSD", 0.0))
            bucket["sessionCount"] = int(ev.get("sessionCount", 0))
            bucket["totalSpentUSD"] = float(ev.get("totalSpentUSD", 0.0))
            bucket["lastModel"] = str(ev.get("model", ""))

            self._sync_windows()
            spawn_count = int(ev.get("spawnCount", 0))
            fill_ratio = float(ev.get("fillRatio", 0.0))

            if isinstance(addr, str) and addr in self.icon_widgets:
                self.icon_widgets[addr].area.queue_draw()
            else:
                for w in self.icon_widgets.values():
                    w.area.queue_draw()

            if spawn_count > 0:
                self.audio.play_stamp(self.audio_cfg)
                self.spawn_rain_for_window(addr if isinstance(addr, str) else None, spawn_count)
            else:
                self.audio.play_progress(fill_ratio, self.audio_cfg)

        elif ev_type == "state_reset":
            skey = ev.get("sessionKey")
            if isinstance(skey, str) and skey in self.sessions:
                self.sessions[skey]["accumulatedUSD"] = 0.0
                self.sessions[skey]["sessionCount"] = 0
                self.sessions[skey]["totalSpentUSD"] = 0.0
            else:
                for b in self.sessions.values():
                    b["accumulatedUSD"] = 0.0
                    b["sessionCount"] = 0
                    b["totalSpentUSD"] = 0.0
            self._sync_windows()
            for w in self.icon_widgets.values():
                w.area.queue_draw()

        elif ev_type == "test_rain":
            spawn_count = int(ev.get("spawnCount", 3))
            addr = ev.get("windowAddress")
            self._sync_windows()
            self.audio.play_stamp(self.audio_cfg)
            self.spawn_rain_for_window(addr if isinstance(addr, str) else None, spawn_count)

    def _start_hypr_socket(self) -> None:
        sig = os.environ.get("HYPRLAND_INSTANCE_SIGNATURE")
        runtime = os.environ.get("XDG_RUNTIME_DIR")
        if not sig or not runtime:
            return
        sock_path = Path(runtime) / "hypr" / sig / ".socket2.sock"
        if not sock_path.exists():
            return
        try:
            s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            s.connect(str(sock_path))
            s.setblocking(False)
            self.hypr_sock = s
            GLib.io_add_watch(s.fileno(), GLib.IO_IN, self._on_hypr_event)
        except OSError:
            pass

    def _on_hypr_event(self, _fd: int, _cond: int) -> bool:
        if self.hypr_sock is None:
            return False
        try:
            data = self.hypr_sock.recv(8192)
            if not data:
                return False
            text = data.decode("utf-8", errors="ignore")
            triggers = (
                "workspace>>",
                "focusedmon>>",
                "openwindow>>",
                "closewindow>>",
                "movewindow>>",
                "changefloatingmode>>",
                "fullscreen>>",
            )
            if any(t in text for t in triggers):
                self._sync_windows()
        except OSError:
            pass
        return True

    def _start_multi_app_watcher(self) -> None:
        cli_js = self.plugin_root / "bin" / "quota-meme.mjs"
        if not cli_js.is_file():
            return

        def _set_pdeathsig() -> None:
            try:
                libc = ctypes.CDLL("libc.so.6")
                PR_SET_PDEATHSIG = 1
                libc.prctl(PR_SET_PDEATHSIG, signal.SIGTERM)
            except Exception:
                pass

        try:
            self.watcher_proc = subprocess.Popen(
                ["node", str(cli_js), "watch"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                preexec_fn=_set_pdeathsig,
                env={
                    **os.environ,
                    "QUOTA_MEMES_PLUGIN_ROOT": str(self.plugin_root),
                    "QUOTA_MEMES_HOME": str(self.data_dir),
                    "QUOTA_MEMES_WATCH_PARENT_PID": str(os.getpid()),
                },
            )
        except OSError:
            self.watcher_proc = None

    def _start_socket_server(self) -> None:
        if self.socket_path.exists():
            probe = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            try:
                probe.settimeout(0.2)
                probe.connect(str(self.socket_path))
                probe.sendall(b'{"type":"ping"}\n')
                probe.close()
                sys.exit(0)
            except OSError:
                try:
                    self.socket_path.unlink()
                except OSError:
                    pass
            finally:
                probe.close()

        self.server_sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.server_sock.bind(str(self.socket_path))
        self.server_sock.listen(16)
        self.server_sock.setblocking(False)
        self.pid_path.write_text(str(os.getpid()), encoding="utf-8")
        GLib.io_add_watch(self.server_sock.fileno(), GLib.IO_IN, self._on_socket_accept)

    def _on_socket_accept(self, _fd: int, _cond: int) -> bool:
        assert self.server_sock is not None
        try:
            conn, _ = self.server_sock.accept()
        except OSError:
            return True
        with conn:
            conn.settimeout(0.5)
            chunks: list[bytes] = []
            try:
                while True:
                    chunk = conn.recv(65536)
                    if not chunk:
                        break
                    chunks.append(chunk)
                    if b"\n" in chunk:
                        break
            except OSError:
                pass
            raw = b"".join(chunks).decode("utf-8", errors="replace").strip()
            for line in raw.splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    ev = json.loads(line)
                    if isinstance(ev, dict):
                        self._dispatch_event(ev)
                except json.JSONDecodeError:
                    continue
        return True

    def _cleanup(self) -> None:
        self.close_quick_popup()
        for b in list(self.active_rain_bursts):
            b.destroy()
        for w in list(self.icon_widgets.values()):
            w.destroy()
        self.icon_widgets.clear()
        if self.watcher_proc is not None:
            try:
                self.watcher_proc.terminate()
            except OSError:
                pass
            self.watcher_proc = None
        for sock in (self.server_sock, self.hypr_sock):
            if sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass
        for p in (self.socket_path, self.pid_path):
            try:
                if p.exists():
                    p.unlink()
            except OSError:
                pass

    def run(self) -> None:
        self._hydrate_from_cli()
        self._start_socket_server()
        self._start_hypr_socket()
        self._start_multi_app_watcher()
        signal.signal(signal.SIGTERM, lambda *_: GLib.idle_add(Gtk.main_quit))
        signal.signal(signal.SIGINT, lambda *_: GLib.idle_add(Gtk.main_quit))

        self._sync_windows()
        self._last_cfg_mtime = _file_mtime(self.data_dir / "config.json")
        self._last_custom_mtime = _file_mtime(self.data_dir / "custom-items.json")
        GLib.timeout_add(500, self._poll_disk_config)
        GLib.timeout_add(1200, self._sync_windows)

        try:
            Gtk.main()
        finally:
            self._cleanup()


if __name__ == "__main__":
    PerWindowOverlayDaemon().run()
