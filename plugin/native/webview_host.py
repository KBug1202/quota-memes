#!/usr/bin/env python3
"""Shared WebKit2 in-process URI scheme host (quota-memes://app/...).

Serves static Vite bundles directly from plugin/ui/ in-process with ZERO HTTP
server and ZERO open TCP port, with proper CORS headers so Vite ES modules load
cleanly in WebKit2GTK.
"""

from __future__ import annotations

import mimetypes
import os
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import urlparse

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
gi.require_version("Soup", "3.0")
from gi.repository import Gio, GLib, Soup, WebKit2  # noqa: E402

SCHEME_NAME = "quota-memes"
_registered_schemes: set[str] = set()

EXTRA_MIMES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".woff2": "font/woff2",
}


def resolve_plugin_root() -> Path:
    env_root = os.environ.get("QUOTA_MEMES_PLUGIN_ROOT") or os.environ.get("PLUGIN_ROOT")
    if env_root:
        return Path(env_root).resolve()
    return Path(__file__).resolve().parent.parent


def resolve_ui_dir() -> Path:
    root = resolve_plugin_root()
    ui_dir = root / "ui"
    if ui_dir.is_dir():
        return ui_dir.resolve()
    repo_dist = root.parent / "dist"
    if repo_dist.is_dir():
        return repo_dist.resolve()
    return ui_dir.resolve()


def register_local_app_scheme(ui_dir: Optional[Path] = None) -> None:
    if SCHEME_NAME in _registered_schemes:
        return
    base_dir = (ui_dir or resolve_ui_dir()).resolve()
    ctx = WebKit2.WebContext.get_default()
    sm = ctx.get_security_manager()
    sm.register_uri_scheme_as_secure(SCHEME_NAME)
    sm.register_uri_scheme_as_cors_enabled(SCHEME_NAME)

    def _handle_request(request: WebKit2.URISchemeRequest) -> None:
        uri = request.get_uri()
        parsed = urlparse(uri)
        rel_path = (parsed.path or "/").lstrip("/") or "studio.html"
        target = (base_dir / rel_path).resolve()

        # Strict path traversal guard
        try:
            target.relative_to(base_dir)
        except ValueError:
            request.finish_error(GLib.Error("Forbidden path"))
            return

        if not target.is_file():
            request.finish_error(GLib.Error(f"Not found: {rel_path}"))
            return

        data = target.read_bytes()
        mime = EXTRA_MIMES.get(target.suffix.lower())
        if not mime:
            guessed, _ = mimetypes.guess_type(str(target))
            mime = guessed or "application/octet-stream"

        stream = Gio.MemoryInputStream.new_from_bytes(GLib.Bytes.new(data))
        resp = WebKit2.URISchemeResponse.new(stream, len(data))
        resp.set_content_type(mime)
        resp.set_status(200, "OK")
        headers = Soup.MessageHeaders.new(Soup.MessageHeadersType.RESPONSE)
        headers.append("Access-Control-Allow-Origin", "*")
        headers.append("Cache-Control", "no-cache")
        resp.set_http_headers(headers)
        request.finish_with_response(resp)

    ctx.register_uri_scheme(SCHEME_NAME, _handle_request)
    _registered_schemes.add(SCHEME_NAME)


def create_webview(
    on_bridge_message: Optional[Callable[[object], None]] = None,
    disable_context_menu: bool = False,
) -> WebKit2.WebView:
    register_local_app_scheme()
    ucm = WebKit2.UserContentManager()
    if on_bridge_message is not None:
        ucm.register_script_message_handler("quotaBridge")
        ucm.connect("script-message-received::quotaBridge", lambda _m, res: on_bridge_message(res))

    webview = WebKit2.WebView.new_with_user_content_manager(ucm)
    settings = webview.get_settings()
    settings.set_enable_javascript(True)
    settings.set_javascript_can_access_clipboard(True)
    if hasattr(settings, "set_media_playback_requires_user_gesture"):
        settings.set_media_playback_requires_user_gesture(False)

    if disable_context_menu:
        webview.connect("context-menu", lambda *_args: True)

    return webview
