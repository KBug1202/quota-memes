#[derive(Debug, Clone)]
pub struct PriceDictionaryEntry {
    pub id: &'static str,
    pub label: &'static str,
    pub keywords: &'static [&'static str],
    pub price_vnd: Option<f64>,
    pub price_usd: Option<f64>,
}

/// Exact 15 Vietnamese/English market price dictionary entries matching `src/data/priceDictionary.ts`.
pub fn price_dictionary() -> &'static [PriceDictionaryEntry] {
    &[
        PriceDictionaryEntry {
            id: "chuot",
            label: "Chuột gaming",
            keywords: &["chuột", "chuot", "mouse"],
            price_vnd: Some(450_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "ban-phim",
            label: "Bàn phím cơ",
            keywords: &["bàn phím", "ban phim", "keyboard", "keychron"],
            price_vnd: Some(1_200_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "ssd",
            label: "Ổ cứng SSD 500GB",
            keywords: &["ssd", "nvme", "ổ cứng", "o cung"],
            price_vnd: Some(950_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "ram",
            label: "Thanh RAM 16GB",
            keywords: &["ram", "ddr4", "ddr5"],
            price_vnd: Some(2_500_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "man-hinh",
            label: "Màn hình 27 inch",
            keywords: &["màn hình", "man hinh", "monitor"],
            price_vnd: Some(4_500_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "tai-nghe",
            label: "Tai nghe Bluetooth",
            keywords: &["tai nghe", "headphone", "earphone", "airpods"],
            price_vnd: Some(650_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "netflix",
            label: "Gói Netflix tháng",
            keywords: &["netflix"],
            price_vnd: Some(273_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "spotify",
            label: "Spotify Premium tháng",
            keywords: &["spotify"],
            price_vnd: Some(65_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "tra-sua",
            label: "Ly trà sữa full topping",
            keywords: &["trà sữa", "tra sua", "milk tea", "boba"],
            price_vnd: Some(55_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "ca-phe",
            label: "Cà phê sữa đá",
            keywords: &["cà phê", "ca phe", "cafe", "coffee"],
            price_vnd: Some(38_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "pho",
            label: "Tô phở đặc biệt",
            keywords: &["phở", "pho"],
            price_vnd: Some(60_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "banh-mi",
            label: "Ổ bánh mì thịt",
            keywords: &["bánh mì", "banh mi"],
            price_vnd: Some(30_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "sach",
            label: "Sách kỹ thuật / tiểu thuyết",
            keywords: &["sách", "sach", "book"],
            price_vnd: Some(180_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "ao",
            label: "Áo thun dev",
            keywords: &["áo", "ao", "shirt", "hoodie"],
            price_vnd: Some(280_000.0),
            price_usd: None,
        },
        PriceDictionaryEntry {
            id: "cap-sac",
            label: "Cáp sạc nhanh Type-C",
            keywords: &["cáp", "cap sac", "sạc", "charger", "cable"],
            price_vnd: Some(150_000.0),
            price_usd: None,
        },
    ]
}
