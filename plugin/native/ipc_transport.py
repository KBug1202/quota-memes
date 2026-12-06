#!/usr/bin/env python3
"""Cross-platform NDJSON IPC transport for Quota Memes.

- Linux / macOS: Unix Domain Socket ($XDG_RUNTIME_DIR/quota-memes.sock)
- Windows (win32) or QUOTA_MEMES_PORT set: Loopback TCP 127.0.0.1:<port> (default 47891)
Zero HTTP server; strictly local machine IPC.
"""

from __future__ import annotations

import json
import os
import socket
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from i18n_native import ITEM_CATALOG_SUMMARY, get_lang, item_name

DEFAULT_TCP_PORT = 47891

OVERLAY_CONFIG_KEYS = (
    "selectedItemId",
    "currency",
    "vndRate",
    "theme",
    "language",
    "uiScale",
    "reducedFx",
    "audio",
    "alwaysShowIcon",
    "offlineManualPricing",
    "showCountBadge",
    "fallDistancePx",
    "defaultIconAnchor",
    "windowIconOffsets",
    "hiddenIcons",
    "components",
)


def build_overlay_config_slice(cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Return only the lightweight config keys Overlay needs (omits 20KB pricingModels)."""
    return {k: cfg[k] for k in OVERLAY_CONFIG_KEYS if k in cfg}


def resolve_active_item(
    cfg: Dict[str, Any], custom_items: Optional[List[Dict[str, Any]]] = None
) -> Dict[str, Any]:
    """Resolve the active catalog item purely in Python (zero node subprocess)."""
    target_id = str(cfg.get("selectedItemId") or "pho-viet")
    lang = get_lang(cfg)
    for cust in custom_items or []:
        if isinstance(cust, dict) and str(cust.get("id", "")) == target_id:
            return cust
    for iid, price in ITEM_CATALOG_SUMMARY:
        if iid == target_id:
            return {
                "id": iid,
                "name": item_name(lang, iid),
                "priceUSD": price,
                "category": "food",
                "isCustom": False,
                "svgId": iid,
                "imagePath": f"./items/{iid}.png",
            }
    return {
        "id": "pho-viet",
        "name": item_name(lang, "pho-viet"),
        "priceUSD": 2.2,
        "category": "food",
        "isCustom": False,
        "svgId": "pho-viet",
        "imagePath": "./items/pho-viet.png",
    }


def get_data_dir() -> Path:
    env = os.environ.get("QUOTA_MEMES_HOME")
    if env:
        return Path(env)
    if sys.platform == "win32":
        appdata = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
        return Path(appdata) / "quota-memes"
    return Path.home() / ".config" / "quota-memes"


def get_socket_path() -> Path:
    if os.environ.get("QUOTA_MEMES_SOCKET"):
        return Path(os.environ["QUOTA_MEMES_SOCKET"])
    runtime_dir = os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir()
    return Path(runtime_dir) / "quota-memes.sock"


def get_tcp_port() -> int:
    raw = os.environ.get("QUOTA_MEMES_PORT", "").strip()
    if raw.isdigit() and int(raw) > 0:
        return int(raw)
    return DEFAULT_TCP_PORT


def use_tcp_ipc() -> bool:
    if os.environ.get("QUOTA_MEMES_PORT", "").strip().isdigit():
        return True
    return sys.platform == "win32"


def send_overlay_event(event: Dict[str, Any], timeout: float = 0.5) -> bool:
    payload = (json.dumps(event, ensure_ascii=False) + "\n").encode("utf-8")
    if use_tcp_ipc():
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.settimeout(timeout)
            s.connect(("127.0.0.1", get_tcp_port()))
            s.sendall(payload)
            return True
        except OSError:
            return False
        finally:
            s.close()

    sock_path = get_socket_path()
    if not sock_path.exists():
        return False
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        s.settimeout(timeout)
        s.connect(str(sock_path))
        s.sendall(payload)
        return True
    except OSError:
        return False
    finally:
        s.close()


def is_overlay_running() -> bool:
    return send_overlay_event({"type": "ping"})


def create_ipc_server() -> Tuple[socket.socket, Optional[Path]]:
    """Create a non-blocking listening IPC socket (TCP loopback on Windows, AF_UNIX on Unix)."""
    if use_tcp_ipc():
        srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.bind(("127.0.0.1", get_tcp_port()))
        srv.listen(16)
        srv.setblocking(False)
        return srv, None

    sock_path = get_socket_path()
    if sock_path.exists():
        try:
            sock_path.unlink()
        except OSError:
            pass
    sock_path.parent.mkdir(parents=True, exist_ok=True)
    srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    srv.bind(str(sock_path))
    srv.listen(16)
    srv.setblocking(False)
    return srv, sock_path
