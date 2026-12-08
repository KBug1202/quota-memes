use crate::models::{CatalogItem, ItemCategory};

pub const DEFAULT_SELECTED_ITEM_ID: &str = "pho-viet";

fn item(id: &str, name: &str, price_usd: f64, category: ItemCategory) -> CatalogItem {
    CatalogItem {
        id: id.to_string(),
        name: name.to_string(),
        price_usd,
        category,
        is_custom: false,
        svg_id: Some(id.to_string()),
        image_path: Some(format!("./items/{}.png", id)),
        stamp_data_url: None,
        created_at: None,
    }
}

/// Exact 16 default items matching `src/data/defaultItems.ts`.
pub fn default_items() -> Vec<CatalogItem> {
    vec![
        // Tech, Hardware & Military
        item("su-57", "Chiến Đấu Cơ Su-57", 40_000_000.0, ItemCategory::Tech),
        item("t90m-tank", "Xe Tăng Nga T-90M", 4_500_000.0, ItemCategory::Tech),
        item("brass-bullet", "Đạn Đồng 5.56mm", 0.5, ItemCategory::Tech),
        item("rtx-5090", "GPU RTX 5090", 1_999.0, ItemCategory::Tech),
        item("ram-ddr5-16gb", "RAM DDR5 16GB", 199.0, ItemCategory::Tech),
        item("xbox-5", "Xbox 5", 799.99, ItemCategory::Tech),
        item("mercedes-benz", "Xe Hơi Mercedes-Benz", 63_900.0, ItemCategory::Lifestyle),
        // Gaming & Online Currencies
        item("gta-6", "Game GTA 6", 79.99, ItemCategory::Gaming),
        item("quan-huy", "Quân Huy Liên Quân", 0.0192, ItemCategory::Gaming),
        item("valorant-vp", "Valorant VP", 0.0105, ItemCategory::Gaming),
        item("robux", "Robux Roblox", 0.01, ItemCategory::Gaming),
        item("primogem", "Nguyên Thạch Genshin", 0.0165, ItemCategory::Gaming),
        item("vbucks", "V-Bucks Fortnite", 0.0112, ItemCategory::Gaming),
        item("pubg-uc", "UC PUBG Mobile", 0.0165, ItemCategory::Gaming),
        // Vietnamese Food
        item("pho-viet", "Bát Phở Việt Nam", 1.92, ItemCategory::Food),
        item("mi-hao-hao", "Mì Tôm Hảo Hảo", 0.17, ItemCategory::Food),
    ]
}
