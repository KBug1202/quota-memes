#!/usr/bin/env python3
"""Bilingual (VI/EN) strings for native Linux & Windows Quota Memes runtimes."""

from __future__ import annotations

from typing import Dict, List, Tuple

ITEM_CATALOG_SUMMARY: List[Tuple[str, float]] = [
    ("pho-viet", 2.2),
    ("mi-hao-hao", 0.2),
    ("brass-bullet", 0.4),
    ("rtx-5090", 1_999.0),
    ("mercedes-benz", 65_000.0),
    ("su-57", 35_000_000.0),
    ("t90m-tank", 4_500_000.0),
    ("ram-ddr5-16gb", 55.0),
    ("xbox-5", 599.99),
    ("gta-6", 79.99),
    ("quan-huy", 0.4),
    ("valorant-rr", 1.0),
    ("robux", 0.99),
    ("primogem", 0.99),
    ("vbucks", 0.9),
    ("pubg-uc", 0.99),
]

ITEM_NAMES: Dict[str, Dict[str, str]] = {
    "vi": {
        "pho-viet": "Bát Phở Việt Nam",
        "mi-hao-hao": "Mì Tôm Hảo Hảo",
        "brass-bullet": "Đạn Đồng 5.56mm",
        "rtx-5090": "GPU RTX 5090",
        "mercedes-benz": "Xe Hơi Mercedes-Benz",
        "su-57": "Chiến Đấu Cơ Su-57",
        "t90m-tank": "Xe Tăng Nga T-90M",
        "ram-ddr5-16gb": "RAM DDR5 16GB",
        "xbox-5": "Xbox 5",
        "gta-6": "Game GTA 6",
        "quan-huy": "Quân Huy Liên Quân",
        "valorant-rr": "Valorant RR",
        "robux": "Robux Roblox",
        "primogem": "Nguyên Thạch Genshin",
        "vbucks": "V-Bucks Fortnite",
        "pubg-uc": "UC PUBG Mobile",
    },
    "en": {
        "pho-viet": "Vietnamese Pho Bowl",
        "mi-hao-hao": "Hao Hao Noodles",
        "brass-bullet": "5.56mm Brass Bullet",
        "rtx-5090": "NVIDIA RTX 5090",
        "mercedes-benz": "Mercedes-Benz Car",
        "su-57": "Su-57 Stealth Fighter",
        "t90m-tank": "Russian T-90M Tank",
        "ram-ddr5-16gb": "16GB DDR5 RAM",
        "xbox-5": "Xbox 5 Console",
        "gta-6": "GTA 6 Game",
        "quan-huy": "AoV Vouchers",
        "valorant-rr": "Valorant RR",
        "robux": "Roblox Robux",
        "primogem": "Genshin Primogem",
        "vbucks": "Fortnite V-Bucks",
        "pubg-uc": "PUBG Mobile UC",
    },
}

STRINGS: Dict[str, Dict[str, str]] = {
    "vi": {
        "studio_title": "Cài đặt — Xưởng Quy Đổi Token",
        "popup_title": "XƯỞNG QUOTA · CÀI ĐẶT NHANH",
        "volume": "Âm lượng",
        "muted": "Tắt",
        "mute": "Tắt tiếng",
        "unmute": "Bật tiếng",
        "timbre_water": "Nước",
        "timbre_wood": "Mộc",
        "timbre_8bit": "8-Bit",
        "timbre_minimal": "Tối giản",
        "fall_height": "Độ cao rơi:",
        "fall_bottom": "Đáy",
        "pick_item": "Đổi vật phẩm nhanh:",
        "open_studio": "Mở Cài đặt đầy đủ (Studio)",
        "test_drop": "Spam",
        "reset": "Đặt lại",
        "save_anchor": "Lưu góc",
        "hide_icon": "Ẩn icon này",
        "quit": "Tắt hết",
    },
    "en": {
        "studio_title": "Settings — Quota Memes",
        "popup_title": "QUOTA MEMES · QUICK CONTROLS",
        "volume": "Volume",
        "muted": "Muted",
        "mute": "Mute",
        "unmute": "Unmute",
        "timbre_water": "Water",
        "timbre_wood": "Wood",
        "timbre_8bit": "8-Bit",
        "timbre_minimal": "Minimal",
        "fall_height": "Fall height:",
        "fall_bottom": "Bottom",
        "pick_item": "Quick switch item:",
        "open_studio": "Open Full Settings (Studio)",
        "test_drop": "Spam",
        "reset": "Reset",
        "save_anchor": "Save pos",
        "hide_icon": "Hide this icon",
        "quit": "Quit all",
    },
}


def get_lang(cfg: dict) -> str:
    return "en" if str(cfg.get("language", "vi")).lower() == "en" else "vi"


def tr(lang: str, key: str) -> str:
    l = "en" if lang == "en" else "vi"
    return STRINGS[l].get(key, STRINGS["vi"].get(key, key))


def item_name(lang: str, item_id: str, fallback: str = "") -> str:
    l = "en" if lang == "en" else "vi"
    return ITEM_NAMES[l].get(item_id, fallback or item_id)
