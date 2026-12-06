#!/usr/bin/env python3
"""On-demand Native GTK3 + WebKit2 Studio window for Xưởng Quy Đổi Token.

Loads quota-memes://app/studio.html in-process (ZERO HTTP server) and bridges
JS <-> ~/.config/quota-memes/ JSON files + live Unix socket notifications to
overlay.py.
"""

from __future__ import annotations

import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import webbrowser
from pathlib import Path
from typing import Any, Dict, Optional

os.environ.setdefault("WEBKIT_DISABLE_DMABUF_RENDERER", "1")

import gi  # noqa: E402

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, GLib, Gtk, WebKit2  # noqa: E402

from audio_foley import (  # noqa: E402
    FoleyAudioPlayer,
    clear_custom_sound,
    delete_bundle_sounds,
    import_custom_sound,
)
from i18n_native import get_lang, tr  # noqa: E402
from ipc_transport import (  # noqa: E402
    build_overlay_config_slice,
    get_data_dir,
    is_overlay_running,
    resolve_active_item,
    send_overlay_event,
)
from webview_host import SCHEME_NAME, create_webview, resolve_plugin_root  # noqa: E402


def _file_mtime(path: Path) -> int:
    try:
        return path.stat().st_mtime_ns
    except OSError:
        return 0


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


def send_overlay_socket(event: Dict[str, Any]) -> bool:
    return send_overlay_event(event)


class StudioWindow:
    def __init__(self) -> None:
        self.data_dir = get_data_dir()
        self.plugin_root = resolve_plugin_root()
        self.audio = FoleyAudioPlayer()
        self._last_cfg_mtime: int = _file_mtime(self.data_dir / "config.json")
        self._last_state_mtime: int = _file_mtime(self.data_dir / "state.json")
        self._last_custom_mtime: int = _file_mtime(self.data_dir / "custom-items.json")
        self._last_overlay_running: bool = is_overlay_running()

        initial_cfg = read_json_safe(self.data_dir / "config.json", {})
        self.window = Gtk.Window(type=Gtk.WindowType.TOPLEVEL)
        self.window.set_title(tr(get_lang(initial_cfg), "studio_title"))
        self.window.set_default_size(840, 620)
        self.window.set_size_request(720, 520)
        self.window.set_position(Gtk.WindowPosition.CENTER)

        self.webview = create_webview(
            on_bridge_message=self._on_bridge_message,
            disable_context_menu=False,
        )
        self.webview.set_background_color(Gdk.RGBA(0.11, 0.09, 0.07, 1.0))
        self.window.add(self.webview)
        self.window.connect("destroy", lambda *_: Gtk.main_quit())

    def _resolve_js(self, req_id: str, ok: bool, data: Any = None, error: Optional[str] = None) -> None:
        resp = {"ok": ok, "data": data, "error": error}
        script = (
            f"window.__quotaStudioResolve && "
            f"window.__quotaStudioResolve({json.dumps(req_id)}, {json.dumps(resp, ensure_ascii=False)});"
        )
        if hasattr(self.webview, "evaluate_javascript"):
            self.webview.evaluate_javascript(script, -1, None, None, None, None, None)
        else:
            self.webview.run_javascript(script, None, None, None)

    def _run_cli_json(self, *args: str) -> Any:
        cli_js = self.plugin_root / "bin" / "quota-meme.mjs"
        if not cli_js.is_file():
            return None
        proc = subprocess.run(
            ["node", str(cli_js), *args],
            capture_output=True,
            text=True,
            timeout=10,
            env={**os.environ, "QUOTA_MEMES_HOME": str(self.data_dir)},
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return None
        try:
            return json.loads(proc.stdout)
        except json.JSONDecodeError:
            return None

    def _build_bootstrap(self) -> Dict[str, Any]:
        cli_data = self._run_cli_json("status", "--json", "--no-quota")
        if isinstance(cli_data, dict) and "config" in cli_data and "state" in cli_data:
            return {
                "config": cli_data["config"],
                "state": cli_data["state"],
                "item": cli_data.get("item"),
                "customItems": cli_data.get("customItems", []),
                "overlayRunning": is_overlay_running(),
            }
        cfg = read_json_safe(self.data_dir / "config.json", {})
        state = read_json_safe(self.data_dir / "state.json", {})
        custom_items = read_json_safe(self.data_dir / "custom-items.json", [])
        return {
            "config": cfg,
            "state": state,
            "customItems": custom_items,
            "overlayRunning": is_overlay_running(),
        }

    def _on_bridge_message(self, js_result: Any) -> None:
        try:
            raw = js_result.get_js_value().to_json(0)
            req = json.loads(raw)
        except Exception:
            return
        if not isinstance(req, dict):
            return

        req_id = str(req.get("id", ""))
        action = str(req.get("action", ""))
        payload = req.get("payload") or {}

        try:
            if action == "getInitialData":
                self._resolve_js(req_id, True, self._build_bootstrap())
            elif action == "saveConfig":
                cfg = payload.get("config")
                if isinstance(cfg, dict):
                    self.window.set_title(tr(get_lang(cfg), "studio_title"))
                    cfg_path = self.data_dir / "config.json"
                    atomic_write_json(cfg_path, cfg)
                    self._last_cfg_mtime = _file_mtime(cfg_path)
                    custom_items = read_json_safe(self.data_dir / "custom-items.json", [])
                    if not isinstance(custom_items, list):
                        custom_items = []
                    item = resolve_active_item(cfg, custom_items)
                    send_overlay_socket({
                        "type": "config_updated",
                        "config": build_overlay_config_slice(cfg),
                        "item": item,
                        "customItems": custom_items,
                    })
                self._resolve_js(req_id, True, {"saved": True})
            elif action == "saveCustomItems":
                items = payload.get("items")
                if isinstance(items, list):
                    custom_path = self.data_dir / "custom-items.json"
                    atomic_write_json(custom_path, items)
                    self._last_custom_mtime = _file_mtime(custom_path)
                    cfg = read_json_safe(self.data_dir / "config.json", {})
                    if isinstance(cfg, dict):
                        send_overlay_socket({
                            "type": "config_updated",
                            "config": build_overlay_config_slice(cfg),
                            "item": resolve_active_item(cfg, items),
                            "customItems": items,
                        })
                self._resolve_js(req_id, True, {"saved": True})
            elif action == "resetSession":
                res = self._run_cli_json("reset", "--json")
                self._resolve_js(req_id, True, (res or {}).get("state", {}))
            elif action == "refreshQuota":
                res = self._run_cli_json("status", "--json", "--refresh-quota")
                self._resolve_js(req_id, True, {"quota": (res or {}).get("state", {}).get("lastQuotaSnapshot")})
            elif action == "overlayStart":
                overlay_py = self.plugin_root / "native" / "overlay.py"
                if overlay_py.is_file() and not is_overlay_running():
                    subprocess.Popen(
                        ["python3", str(overlay_py)],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        start_new_session=True,
                        env={
                            **os.environ,
                            "QUOTA_MEMES_PLUGIN_ROOT": str(self.plugin_root),
                            "QUOTA_MEMES_HOME": str(self.data_dir),
                        },
                    )
                self._resolve_js(req_id, True, {"running": True})
            elif action == "overlayStop":
                send_overlay_socket({"type": "quit"})
                self._resolve_js(req_id, True, {"running": False})
            elif action == "overlayStatus":
                self._resolve_js(req_id, True, {"running": is_overlay_running()})
            elif action == "testRain":
                spawn_count = int(payload.get("spawnCount", 3))
                self._run_cli_json("overlay", "test", str(spawn_count))
                self._resolve_js(req_id, True, {"ok": True})
            elif action == "playSound":
                cfg = read_json_safe(self.data_dir / "config.json", {})
                audio_cfg = cfg.get("audio", {})
                preview_cfg = {
                    **audio_cfg,
                    "enableUiTactile": True,
                    "enableProgressAndStamp": True,
                    "enableRainBounce": True,
                }
                kind = payload.get("kind", "stamp")
                if kind == "bundle":
                    self.audio.play_bundle_preview(preview_cfg)
                elif kind == "progress":
                    self.audio.play_progress(0.65, preview_cfg)
                elif kind == "bounce":
                    self.audio.play_bounce(1, preview_cfg)
                elif kind == "stamp":
                    self.audio.play_stamp(preview_cfg)
                else:
                    self.audio.play_ui(preview_cfg)
                self._resolve_js(req_id, True, {"ok": True})
            elif action == "pickCustomSound":
                slot = str(payload.get("slot", "stamp"))
                cfg = read_json_safe(self.data_dir / "config.json", {})
                audio_cfg = cfg.setdefault("audio", {})
                bundle_id = str(payload.get("bundleId") or audio_cfg.get("activeBundleId") or audio_cfg.get("timbre") or "water")
                dialog = Gtk.FileChooserDialog(
                    title="Chọn file âm thanh cá nhân",
                    parent=self.window,
                    action=Gtk.FileChooserAction.OPEN,
                )
                dialog.add_buttons(
                    Gtk.STOCK_CANCEL,
                    Gtk.ResponseType.CANCEL,
                    Gtk.STOCK_OPEN,
                    Gtk.ResponseType.OK,
                )
                flt = Gtk.FileFilter()
                flt.set_name("Tệp âm thanh (WAV, MP3, OGG, FLAC, M4A)")
                for pat in ("*.wav", "*.mp3", "*.ogg", "*.flac", "*.m4a", "*.webm", "*.opus"):
                    flt.add_pattern(pat)
                dialog.add_filter(flt)
                resp_code = dialog.run()
                chosen = dialog.get_filename() if resp_code == Gtk.ResponseType.OK else None
                dialog.destroy()
                if not chosen:
                    self._resolve_js(req_id, True, {"canceled": True})
                    return
                dest_path, orig_name = import_custom_sound(slot, chosen, self.data_dir, bundle_id=bundle_id)
                bundles = audio_cfg.setdefault("soundBundles", {})
                b_entry = bundles.setdefault(
                    bundle_id,
                    {
                        "id": bundle_id,
                        "name": bundle_id,
                        "isCustom": bundle_id not in ("water", "wood-paper", "arcade-8bit", "minimal"),
                        "baseStyle": bundle_id if bundle_id in ("water", "wood-paper", "arcade-8bit", "minimal") else "silent",
                        "customFiles": {},
                        "customFileNames": {},
                    },
                )
                b_entry.setdefault("customFiles", {})[slot] = dest_path
                b_entry.setdefault("customFileNames", {})[slot] = orig_name
                cfg_path = self.data_dir / "config.json"
                atomic_write_json(cfg_path, cfg)
                self._last_cfg_mtime = _file_mtime(cfg_path)
                custom_items = read_json_safe(self.data_dir / "custom-items.json", [])
                send_overlay_socket({
                    "type": "config_updated",
                    "config": build_overlay_config_slice(cfg),
                    "item": resolve_active_item(cfg, custom_items if isinstance(custom_items, list) else []),
                })
                self._resolve_js(req_id, True, {"path": dest_path, "name": orig_name, "bundleId": bundle_id})
            elif action == "clearCustomSound":
                slot = str(payload.get("slot", "stamp"))
                cfg = read_json_safe(self.data_dir / "config.json", {})
                audio_cfg = cfg.setdefault("audio", {})
                bundle_id = str(payload.get("bundleId") or audio_cfg.get("activeBundleId") or audio_cfg.get("timbre") or "water")
                clear_custom_sound(slot, self.data_dir, bundle_id=bundle_id)
                bundles = audio_cfg.get("soundBundles")
                if isinstance(bundles, dict) and isinstance(bundles.get(bundle_id), dict):
                    cf = bundles[bundle_id].get("customFiles")
                    cn = bundles[bundle_id].get("customFileNames")
                    if isinstance(cf, dict):
                        cf.pop(slot, None)
                    if isinstance(cn, dict):
                        cn.pop(slot, None)
                cfg_path = self.data_dir / "config.json"
                atomic_write_json(cfg_path, cfg)
                self._last_cfg_mtime = _file_mtime(cfg_path)
                custom_items = read_json_safe(self.data_dir / "custom-items.json", [])
                send_overlay_socket({
                    "type": "config_updated",
                    "config": build_overlay_config_slice(cfg),
                    "item": resolve_active_item(cfg, custom_items if isinstance(custom_items, list) else []),
                })
                self._resolve_js(req_id, True, {"cleared": True, "bundleId": bundle_id})
            elif action == "deleteSoundBundle":
                bundle_id = str(payload.get("bundleId", ""))
                if bundle_id and bundle_id not in ("water", "wood-paper", "arcade-8bit", "minimal"):
                    delete_bundle_sounds(bundle_id, self.data_dir)
                self._resolve_js(req_id, True, {"deleted": True, "bundleId": bundle_id})
            elif action == "closeStudio":
                self._resolve_js(req_id, True, {"closing": True})
                GLib.idle_add(Gtk.main_quit)
            elif action == "openExternalUrl":
                url = str(payload.get("url", ""))
                if url.startswith("https://"):
                    webbrowser.open(url)
                self._resolve_js(req_id, True, {"ok": True})
            else:
                self._resolve_js(req_id, False, error=f"Unknown action: {action}")
        except Exception as exc:
            self._resolve_js(req_id, False, error=str(exc))

    def _poll_external_changes(self) -> bool:
        cfg_path = self.data_dir / "config.json"
        state_path = self.data_dir / "state.json"
        custom_path = self.data_dir / "custom-items.json"

        cfg_mt = _file_mtime(cfg_path)
        state_mt = _file_mtime(state_path)
        custom_mt = _file_mtime(custom_path)
        ov_running = is_overlay_running()

        patch: Dict[str, Any] = {}
        if cfg_mt and cfg_mt != self._last_cfg_mtime:
            self._last_cfg_mtime = cfg_mt
            cfg = read_json_safe(cfg_path, None)
            if isinstance(cfg, dict):
                self.window.set_title(tr(get_lang(cfg), "studio_title"))
                patch["config"] = cfg
        if state_mt and state_mt != self._last_state_mtime:
            self._last_state_mtime = state_mt
            st = read_json_safe(state_path, None)
            if isinstance(st, dict):
                patch["state"] = st
        if custom_mt and custom_mt != self._last_custom_mtime:
            self._last_custom_mtime = custom_mt
            ci = read_json_safe(custom_path, None)
            if isinstance(ci, list):
                patch["customItems"] = ci
        if ov_running != self._last_overlay_running:
            self._last_overlay_running = ov_running
            patch["overlayRunning"] = ov_running

        if patch:
            patch["overlayRunning"] = ov_running
            script = (
                "window.__quotaStudioExternalUpdate && "
                f"window.__quotaStudioExternalUpdate({json.dumps(patch, ensure_ascii=False)});"
            )
            if hasattr(self.webview, "evaluate_javascript"):
                self.webview.evaluate_javascript(script, -1, None, None, None, None, None)
            else:
                self.webview.run_javascript(script, None, None, None)
        return True

    def run(self) -> None:
        signal.signal(signal.SIGTERM, lambda *_: GLib.idle_add(Gtk.main_quit))
        signal.signal(signal.SIGINT, lambda *_: GLib.idle_add(Gtk.main_quit))
        self.webview.load_uri(f"{SCHEME_NAME}://app/studio.html")
        self.window.show_all()
        GLib.timeout_add(800, self._poll_external_changes)
        Gtk.main()


if __name__ == "__main__":
    StudioWindow().run()
