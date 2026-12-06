#!/usr/bin/env python3
"""Native Windows Settings Window (Studio) for Quota Memes.

Primary backend: pywebview (Edge WebView2) loading bundled plugin/ui/studio.html
with an injected quotaBridge shim (ZERO public web server).
Zero-dependency fallback: native tkinter Settings window when pywebview is absent.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tkinter as tk
from tkinter import filedialog, ttk
import webbrowser
from pathlib import Path
from typing import Any, Dict, Optional

from audio_foley import (
    FoleyAudioPlayer,
    clear_custom_sound,
    delete_bundle_sounds,
    import_custom_sound,
)
from i18n_native import ITEM_CATALOG_SUMMARY, get_lang, item_name, tr
from ipc_transport import (
    build_overlay_config_slice,
    get_data_dir,
    is_overlay_running,
    resolve_active_item,
    send_overlay_event,
)


def resolve_plugin_root() -> Path:
    env_root = os.environ.get("QUOTA_MEMES_PLUGIN_ROOT") or os.environ.get("PLUGIN_ROOT")
    if env_root:
        return Path(env_root).resolve()
    return Path(__file__).resolve().parent.parent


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


class WindowsStudioBackend:
    def __init__(self) -> None:
        self.data_dir = get_data_dir()
        self.plugin_root = resolve_plugin_root()
        self.audio = FoleyAudioPlayer()
        self._window_ref: Any = None

    def _run_cli_json(self, *args: str) -> Any:
        cli_js = self.plugin_root / "bin" / "quota-meme.mjs"
        if not cli_js.is_file():
            return None
        kwargs: Dict[str, Any] = {
            "capture_output": True,
            "text": True,
            "timeout": 10,
            "env": {**os.environ, "QUOTA_MEMES_HOME": str(self.data_dir)},
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = 0x08000000
        proc = subprocess.run(["node", str(cli_js), *args], **kwargs)
        if proc.returncode != 0 or not proc.stdout.strip():
            return None
        try:
            return json.loads(proc.stdout)
        except json.JSONDecodeError:
            return None

    def build_bootstrap(self) -> Dict[str, Any]:
        cli_data = self._run_cli_json("status", "--json", "--no-quota")
        if isinstance(cli_data, dict) and "config" in cli_data:
            return {
                "config": cli_data["config"],
                "state": cli_data.get("state", {}),
                "item": cli_data.get("item"),
                "customItems": cli_data.get("customItems", []),
                "overlayRunning": is_overlay_running(),
            }
        return {
            "config": read_json_safe(self.data_dir / "config.json", {}),
            "state": read_json_safe(self.data_dir / "state.json", {}),
            "customItems": read_json_safe(self.data_dir / "custom-items.json", []),
            "overlayRunning": is_overlay_running(),
        }

    def dispatch(self, action: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        if action == "getInitialData":
            return {"ok": True, "data": self.build_bootstrap()}
        if action == "saveConfig":
            cfg = payload.get("config")
            if isinstance(cfg, dict):
                atomic_write_json(self.data_dir / "config.json", cfg)
                custom_items = read_json_safe(self.data_dir / "custom-items.json", [])
                if not isinstance(custom_items, list):
                    custom_items = []
                send_overlay_event({
                    "type": "config_updated",
                    "config": build_overlay_config_slice(cfg),
                    "item": resolve_active_item(cfg, custom_items),
                    "customItems": custom_items,
                })
            return {"ok": True, "data": {"saved": True}}
        if action == "saveCustomItems":
            items = payload.get("items")
            if isinstance(items, list):
                atomic_write_json(self.data_dir / "custom-items.json", items)
                cfg = read_json_safe(self.data_dir / "config.json", {})
                if isinstance(cfg, dict):
                    send_overlay_event({
                        "type": "config_updated",
                        "config": build_overlay_config_slice(cfg),
                        "item": resolve_active_item(cfg, items),
                        "customItems": items,
                    })
            return {"ok": True, "data": {"saved": True}}
        if action == "resetSession":
            res = self._run_cli_json("reset", "--json")
            return {"ok": True, "data": (res or {}).get("state", {})}
        if action == "refreshQuota":
            res = self._run_cli_json("status", "--json", "--refresh-quota")
            return {"ok": True, "data": {"quota": (res or {}).get("state", {}).get("lastQuotaSnapshot")}}
        if action == "overlayStart":
            ov = self.plugin_root / "native" / "overlay_win.py"
            if ov.is_file() and not is_overlay_running():
                py_cmd = "python" if sys.platform == "win32" else "python3"
                subprocess.Popen(
                    [py_cmd, str(ov)],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    env={
                        **os.environ,
                        "QUOTA_MEMES_PLUGIN_ROOT": str(self.plugin_root),
                        "QUOTA_MEMES_HOME": str(self.data_dir),
                    },
                )
            return {"ok": True, "data": {"running": True}}
        if action == "overlayStop":
            send_overlay_event({"type": "quit"})
            return {"ok": True, "data": {"running": False}}
        if action == "overlayStatus":
            return {"ok": True, "data": {"running": is_overlay_running()}}
        if action == "testRain":
            self._run_cli_json("overlay", "test", str(int(payload.get("spawnCount", 3))))
            return {"ok": True, "data": {"ok": True}}
        if action == "playSound":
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
            return {"ok": True, "data": {"ok": True}}
        if action == "pickCustomSound":
            slot = str(payload.get("slot", "stamp"))
            cfg = read_json_safe(self.data_dir / "config.json", {})
            audio_cfg = cfg.setdefault("audio", {})
            bundle_id = str(payload.get("bundleId") or audio_cfg.get("activeBundleId") or audio_cfg.get("timbre") or "water")
            root = tk.Tk()
            root.withdraw()
            chosen = filedialog.askopenfilename(
                title="Choose Audio File",
                filetypes=[("Audio", "*.wav *.mp3 *.ogg *.flac *.m4a *.webm")],
            )
            root.destroy()
            if not chosen:
                return {"ok": True, "data": {"canceled": True}}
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
            atomic_write_json(self.data_dir / "config.json", cfg)
            custom_items = read_json_safe(self.data_dir / "custom-items.json", [])
            send_overlay_event({
                "type": "config_updated",
                "config": build_overlay_config_slice(cfg),
                "item": resolve_active_item(cfg, custom_items if isinstance(custom_items, list) else []),
            })
            return {"ok": True, "data": {"path": dest_path, "name": orig_name, "bundleId": bundle_id}}
        if action == "clearCustomSound":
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
            atomic_write_json(self.data_dir / "config.json", cfg)
            custom_items = read_json_safe(self.data_dir / "custom-items.json", [])
            send_overlay_event({
                "type": "config_updated",
                "config": build_overlay_config_slice(cfg),
                "item": resolve_active_item(cfg, custom_items if isinstance(custom_items, list) else []),
            })
            return {"ok": True, "data": {"cleared": True, "bundleId": bundle_id}}
        if action == "deleteSoundBundle":
            bundle_id = str(payload.get("bundleId", ""))
            if bundle_id and bundle_id not in ("water", "wood-paper", "arcade-8bit", "minimal"):
                delete_bundle_sounds(bundle_id, self.data_dir)
            return {"ok": True, "data": {"deleted": True, "bundleId": bundle_id}}
        if action == "closeStudio":
            if self._window_ref is not None:
                try:
                    self._window_ref.destroy()
                except Exception:
                    pass
            return {"ok": True, "data": {"closing": True}}
        if action == "openExternalUrl":
            url = str(payload.get("url", ""))
            if url.startswith("https://"):
                webbrowser.open(url)
            return {"ok": True, "data": {"ok": True}}
        return {"ok": False, "error": f"Unknown action: {action}"}


def run_pywebview(backend: WindowsStudioBackend) -> bool:
    try:
        import webview  # type: ignore
    except Exception:
        return False

    ui_html = backend.plugin_root / "ui" / "studio.html"
    if not ui_html.is_file():
        return False

    class JsApi:
        def invoke(self, action: str, payload_json: str) -> str:
            payload = json.loads(payload_json) if payload_json else {}
            res = backend.dispatch(action, payload)
            return json.dumps(res, ensure_ascii=False)

    cfg = read_json_safe(backend.data_dir / "config.json", {})
    win = webview.create_window(
        tr(get_lang(cfg), "studio_title"),
        url=ui_html.as_uri(),
        width=840,
        height=620,
        min_size=(720, 520),
        js_api=JsApi(),
    )
    backend._window_ref = win

    shim = """
    window.webkit = {
      messageHandlers: {
        quotaBridge: {
          postMessage: async (msg) => {
            const raw = await window.pywebview.api.invoke(msg.action, JSON.stringify(msg.payload || {}));
            const resp = JSON.parse(raw);
            if (window.__quotaStudioResolve) window.__quotaStudioResolve(msg.id, resp);
          }
        }
      }
    };
    """

    def _on_loaded() -> None:
        win.evaluate_js(shim)

    win.events.loaded += _on_loaded
    webview.start()
    return True


def run_tk_fallback(backend: WindowsStudioBackend) -> None:
    """Zero-dependency native tkinter Settings fallback when pywebview is not installed."""
    boot = backend.build_bootstrap()
    cfg = boot.get("config", {})
    lang = get_lang(cfg)
    is_dark = cfg.get("theme") == "dark"
    bg = "#1A1612" if is_dark else "#FFFCF5"
    fg = "#F4EDE0" if is_dark else "#241C14"

    root = tk.Tk()
    root.title(tr(lang, "studio_title"))
    root.geometry("760x540")
    root.configure(bg=bg)

    hdr = tk.Frame(root, bg=bg, padx=12, pady=8)
    hdr.pack(fill="x")
    tk.Label(hdr, text=tr(lang, "studio_title"), bg=bg, fg="#F3CA68" if is_dark else "#8F5E08", font=("Segoe UI", 12, "bold")).pack(side="left")
    tk.Button(hdr, text="×", bg="#C93B2B", fg="#FFFCF5", relief="flat", width=3, command=root.destroy).pack(side="right")

    nb = ttk.Notebook(root)
    nb.pack(fill="both", expand=True, padx=10, pady=8)

    tab_items = tk.Frame(nb, bg=bg, padx=10, pady=10)
    nb.add(tab_items, text="Items" if lang == "en" else "Vật phẩm")
    item_var = tk.StringVar(value=str(cfg.get("selectedItemId", "pho-viet")))
    for iid, _p in ITEM_CATALOG_SUMMARY:
        tk.Radiobutton(
            tab_items,
            text=item_name(lang, iid),
            variable=item_var,
            value=iid,
            bg=bg,
            fg=fg,
            selectcolor="#E5B33A",
            command=lambda: (cfg.update({"selectedItemId": item_var.get()}), backend.dispatch("saveConfig", {"config": cfg})),
        ).pack(anchor="w")

    tab_opts = tk.Frame(nb, bg=bg, padx=10, pady=10)
    nb.add(tab_opts, text="Display & Policy" if lang == "en" else "Hiển thị & Chính sách")
    always_var = tk.BooleanVar(value=bool(cfg.get("alwaysShowIcon", False)))
    offline_var = tk.BooleanVar(value=bool(cfg.get("offlineManualPricing", False)))
    tk.Checkbutton(
        tab_opts,
        text="Always show item on screen" if lang == "en" else "Luôn cho item xuất hiện trên màn hình",
        variable=always_var,
        bg=bg,
        fg=fg,
        selectcolor="#E5B33A",
        command=lambda: (cfg.update({"alwaysShowIcon": always_var.get()}), backend.dispatch("saveConfig", {"config": cfg})),
    ).pack(anchor="w", pady=4)
    tk.Checkbutton(
        tab_opts,
        text="Offline mode (disable OpenRouter requests)" if lang == "en" else "Chế độ Ngoại tuyến (tắt cập nhật giá server)",
        variable=offline_var,
        bg=bg,
        fg=fg,
        selectcolor="#E5B33A",
        command=lambda: (cfg.update({"offlineManualPricing": offline_var.get()}), backend.dispatch("saveConfig", {"config": cfg})),
    ).pack(anchor="w", pady=4)

    root.bind("<Escape>", lambda _e: root.destroy())
    root.mainloop()


if __name__ == "__main__":
    be = WindowsStudioBackend()
    if not run_pywebview(be):
        run_tk_fallback(be)
