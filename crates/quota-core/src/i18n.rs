use crate::models::{LanguageCode, PluginConfig};

/// Exact 16 bilingual item names matching `plugin/native/i18n_native.py`.
pub fn item_name(lang: LanguageCode, item_id: &str, fallback: Option<&str>) -> String {
    let found = match lang {
        LanguageCode::Vi => match item_id {
            "pho-viet" => Some("Bát Phở Việt Nam"),
            "mi-hao-hao" => Some("Mì Tôm Hảo Hảo"),
            "brass-bullet" => Some("Đạn Đồng 5.56mm"),
            "rtx-5090" => Some("GPU RTX 5090"),
            "mercedes-benz" => Some("Xe Hơi Mercedes-Benz"),
            "su-57" => Some("Chiến Đấu Cơ Su-57"),
            "t90m-tank" => Some("Xe Tăng Nga T-90M"),
            "ram-ddr5-16gb" => Some("RAM DDR5 16GB"),
            "xbox-5" => Some("Xbox 5"),
            "gta-6" => Some("Game GTA 6"),
            "quan-huy" => Some("Quân Huy Liên Quân"),
            "valorant-vp" => Some("Valorant VP"),
            "robux" => Some("Robux Roblox"),
            "primogem" => Some("Nguyên Thạch Genshin"),
            "vbucks" => Some("V-Bucks Fortnite"),
            "pubg-uc" => Some("UC PUBG Mobile"),
            _ => None,
        },
        LanguageCode::En => match item_id {
            "pho-viet" => Some("Vietnamese Pho Bowl"),
            "mi-hao-hao" => Some("Hao Hao Noodles"),
            "brass-bullet" => Some("5.56mm Brass Bullet"),
            "rtx-5090" => Some("NVIDIA RTX 5090"),
            "mercedes-benz" => Some("Mercedes-Benz Car"),
            "su-57" => Some("Su-57 Stealth Fighter"),
            "t90m-tank" => Some("Russian T-90M Tank"),
            "ram-ddr5-16gb" => Some("16GB DDR5 RAM"),
            "xbox-5" => Some("Xbox 5 Console"),
            "gta-6" => Some("GTA 6 Game"),
            "quan-huy" => Some("AoV Vouchers"),
            "valorant-vp" => Some("Valorant VP"),
            "robux" => Some("Roblox Robux"),
            "primogem" => Some("Genshin Primogem"),
            "vbucks" => Some("Fortnite V-Bucks"),
            "pubg-uc" => Some("PUBG Mobile UC"),
            _ => None,
        },
    };
    if let Some(s) = found {
        return s.to_string();
    }
    if let Some(fb) = fallback {
        if !fb.is_empty() {
            return fb.to_string();
        }
    }
    item_id.to_string()
}

/// Exact 19 bilingual native UI strings matching `plugin/native/i18n_native.py`.
pub fn tr(lang: LanguageCode, key: &str) -> &'static str {
    let en = match key {
        "studio_title" => Some("Settings — Quota Memes"),
        "popup_title" => Some("QUOTA MEMES · QUICK CONTROLS"),
        "volume" => Some("Volume"),
        "muted" => Some("Muted"),
        "mute" => Some("Mute"),
        "unmute" => Some("Unmute"),
        "timbre_water" => Some("Water"),
        "timbre_wood" => Some("Wood"),
        "timbre_8bit" => Some("8-Bit"),
        "timbre_minimal" => Some("Minimal"),
        "fall_height" => Some("Fall height:"),
        "fall_bottom" => Some("Bottom"),
        "rain_scope" => Some("Rain display:"),
        "rain_scope_cli" => Some("CLI window"),
        "rain_scope_everywhere" => Some("All screens"),
        "pick_item" => Some("Quick switch item:"),
        "open_studio" => Some("Open Full Settings (Studio)"),
        "test_drop" => Some("Spam"),
        "reset" => Some("Reset"),
        "save_anchor" => Some("Save pos"),
        "hide_icon" => Some("Hide this icon"),
        "quit" => Some("Quit all"),
        _ => None,
    };

    let vi = match key {
        "studio_title" => Some("Cài đặt — Xưởng Quy Đổi Token"),
        "popup_title" => Some("XƯỞNG QUOTA · CÀI ĐẶT NHANH"),
        "volume" => Some("Âm lượng"),
        "muted" => Some("Tắt"),
        "mute" => Some("Tắt tiếng"),
        "unmute" => Some("Bật tiếng"),
        "timbre_water" => Some("Nước"),
        "timbre_wood" => Some("Mộc"),
        "timbre_8bit" => Some("8-Bit"),
        "timbre_minimal" => Some("Tối giản"),
        "fall_height" => Some("Độ cao rơi:"),
        "fall_bottom" => Some("Đáy"),
        "rain_scope" => Some("Phạm vi đồ rơi:"),
        "rain_scope_cli" => Some("Chỉ CLI riêng"),
        "rain_scope_everywhere" => Some("Mọi màn hình"),
        "pick_item" => Some("Đổi vật phẩm nhanh:"),
        "open_studio" => Some("Mở Cài đặt đầy đủ (Studio)"),
        "test_drop" => Some("Spam"),
        "reset" => Some("Đặt lại"),
        "save_anchor" => Some("Lưu góc"),
        "hide_icon" => Some("Ẩn icon này"),
        "quit" => Some("Tắt hết"),
        _ => None,
    };

    match lang {
        LanguageCode::En => en.or(vi).unwrap_or(""),
        LanguageCode::Vi => vi.unwrap_or(""),
    }
}

pub fn tr_owned(lang: LanguageCode, key: &str) -> String {
    let val = tr(lang, key);
    if val.is_empty() {
        key.to_string()
    } else {
        val.to_string()
    }
}

pub fn get_lang(cfg: &PluginConfig) -> LanguageCode {
    cfg.language
}
