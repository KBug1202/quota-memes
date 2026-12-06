use crate::data::price_dictionary;
use crate::models::{AutofillResult, PriceChipSource, PriceChipSuggestion, DEFAULT_VND_RATE};
use regex::Regex;
use std::collections::HashSet;
use std::sync::OnceLock;
use unicode_normalization::UnicodeNormalization;
use url::Url;

fn fold_vietnamese(input: &str) -> String {
    input
        .nfd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .map(|c| match c {
            'đ' => 'd',
            'Đ' => 'D',
            other => other,
        })
        .collect::<String>()
        .to_lowercase()
}

fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| raw.to_string())
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn sep_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[-_+]+").unwrap())
}

fn url_ext_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)\.(html?|php|aspx?|png|jpe?g|webp|gif|svg|avif)$").unwrap())
}

fn file_ext_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)\.[a-z0-9]{1,6}$").unwrap())
}

fn extract_url_slug(raw_url: Option<&str>) -> String {
    let Some(raw) = raw_url.map(|s| s.trim()).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let decoded = percent_decode(raw);
    if let Ok(parsed) = Url::parse(&decoded) {
        let last_segment = parsed
            .path()
            .split('/')
            .map(|s| s.trim())
            .rfind(|s| !s.is_empty())
            .unwrap_or("");
        let without_ext = url_ext_re().replace(last_segment, "");
        let cleaned = sep_re().replace_all(&without_ext, " ").trim().to_string();
        if !cleaned.is_empty() {
            return cleaned;
        }
        if let Some(host) = parsed.host_str() {
            let h = host.to_lowercase();
            return h.strip_prefix("www.").unwrap_or(&h).to_string();
        }
    }
    sep_re().replace_all(&decoded, " ").trim().to_string()
}

fn clean_file_name(file_name: Option<&str>) -> String {
    let Some(raw) = file_name.map(|s| s.trim()).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let decoded = percent_decode(raw);
    let base = decoded.rsplit(['/', '\\']).next().unwrap_or(&decoded);
    let without_ext = file_ext_re().replace(base, "");
    sep_re().replace_all(&without_ext, " ").trim().to_string()
}

fn round2(v: f64) -> f64 {
    let r = (v * 100.0).round() / 100.0;
    if r == 0.0 {
        0.0
    } else {
        r
    }
}

fn parse_usd_numeric(raw: &str) -> Option<f64> {
    static GROUPED_USD: OnceLock<Regex> = OnceLock::new();
    static COMMA_DEC: OnceLock<Regex> = OnceLock::new();
    let grouped = GROUPED_USD.get_or_init(|| Regex::new(r"^\d{1,3}(,\d{3})+(\.\d+)?$").unwrap());
    let comma_dec = COMMA_DEC.get_or_init(|| Regex::new(r"^\d+,\d{1,2}$").unwrap());

    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let normalized = if grouped.is_match(trimmed) {
        trimmed.replace(',', "")
    } else if comma_dec.is_match(trimmed) {
        trimmed.replace(',', ".")
    } else {
        trimmed.replace(',', "")
    };
    let n = normalized.parse::<f64>().ok()?;
    if !n.is_finite() || n <= 0.0 {
        return None;
    }
    Some(round2(n))
}

fn parse_vnd_grouped_numeric(raw: &str) -> Option<f64> {
    static GROUPED_VND: OnceLock<Regex> = OnceLock::new();
    let grouped = GROUPED_VND.get_or_init(|| Regex::new(r"^\d{1,3}([.,]\d{3})+$").unwrap());

    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let normalized = if grouped.is_match(trimmed) {
        trimmed.replace(['.', ','], "")
    } else {
        trimmed.replace(',', ".")
    };
    let n = normalized.parse::<f64>().ok()?;
    if !n.is_finite() || n <= 0.0 {
        return None;
    }
    Some(n)
}

fn parse_decimal_flexible(raw: &str) -> Option<f64> {
    let normalized = raw.trim().replace(',', ".");
    let n = normalized.parse::<f64>().ok()?;
    if !n.is_finite() || n <= 0.0 {
        return None;
    }
    Some(n)
}

fn vnd_to_usd_rounded(vnd: f64, vnd_rate: f64) -> f64 {
    let usd = vnd / vnd_rate;
    round2(usd).max(0.01)
}

fn is_word_char(c: char) -> bool {
    c.is_ascii_alphanumeric()
        || c == '_'
        || ('\u{00C0}'..='\u{024F}').contains(&c)
        || ('\u{1E00}'..='\u{1EFF}').contains(&c)
}

fn has_non_word_end(s: &str, end_byte: usize) -> bool {
    match s[end_byte..].chars().next() {
        Some(c) => !is_word_char(c),
        None => true,
    }
}

fn replace_with_non_word_end(input: &str, re: &Regex, replacement: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut last = 0;
    for m in re.find_iter(input) {
        if has_non_word_end(input, m.end()) {
            out.push_str(&input[last..m.start()]);
            out.push_str(replacement);
            last = m.end();
        }
    }
    out.push_str(&input[last..]);
    out
}

fn strip_matched_tokens_for_name(raw: &str) -> String {
    static RE_PREFIX_DOLLAR: OnceLock<Regex> = OnceLock::new();
    static RE_SUFFIX_USD: OnceLock<Regex> = OnceLock::new();
    static RE_EXPLICIT_VND: OnceLock<Regex> = OnceLock::new();
    static RE_TR_K: OnceLock<Regex> = OnceLock::new();
    static RE_MULTI_WS: OnceLock<Regex> = OnceLock::new();

    let r1 = RE_PREFIX_DOLLAR.get_or_init(|| Regex::new(r"(?i)\$\s*\d[\d,]*(?:\.\d+)?").unwrap());
    let r2 = RE_SUFFIX_USD
        .get_or_init(|| Regex::new(r"(?i)\b\d[\d,]*(?:[.,]\d+)?\s*(?:usd|đô|\$)").unwrap());
    let r3 = RE_EXPLICIT_VND
        .get_or_init(|| Regex::new(r"(?i)\b\d[\d.,]*\s*(?:vnđ|vnd|đ|d)").unwrap());
    let r4 = RE_TR_K
        .get_or_init(|| Regex::new(r"(?i)\b\d+(?:[.,]\d+)?\s*(?:triệu|trieu|tr|k)").unwrap());
    let r_ws = RE_MULTI_WS.get_or_init(|| Regex::new(r"\s+").unwrap());

    let s = r1.replace_all(raw, " ").into_owned();
    let s = replace_with_non_word_end(&s, r2, " ");
    let s = replace_with_non_word_end(&s, r3, " ");
    let s = replace_with_non_word_end(&s, r4, " ");
    let s = sep_re().replace_all(&s, " ").into_owned();
    r_ws.replace_all(&s, " ").trim().to_string()
}

fn format_suggested_name(candidate: &str) -> String {
    let cleaned = strip_matched_tokens_for_name(candidate);
    let mut chars = cleaned.chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

#[derive(Debug, Clone, Default)]
pub struct AutofillInput<'a> {
    pub text: Option<&'a str>,
    pub file_name: Option<&'a str>,
    pub url: Option<&'a str>,
    pub vnd_rate: Option<f64>,
}

/// 3-tier price autofill engine matching `src/engine/priceAutofill.ts`.
pub fn suggest_price_autofill(input: &AutofillInput<'_>) -> AutofillResult {
    let vnd_rate = input
        .vnd_rate
        .filter(|r| r.is_finite() && *r > 0.0)
        .unwrap_or(DEFAULT_VND_RATE);

    let text_part = input.text.map(|s| s.trim()).unwrap_or("");
    let file_part = clean_file_name(input.file_name);
    let url_part = extract_url_slug(input.url);

    let combined_raw = [text_part, file_part.as_str(), url_part.as_str()]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let combined_decoded = percent_decode(&combined_raw);

    static RE_SEARCH_SEP: OnceLock<Regex> = OnceLock::new();
    let combined_searchable = RE_SEARCH_SEP
        .get_or_init(|| Regex::new(r"[-_/]+").unwrap())
        .replace_all(&combined_decoded, " ")
        .into_owned();

    let mut chips: Vec<PriceChipSuggestion> = Vec::new();
    let mut seen_cents: HashSet<i64> = HashSet::new();

    let mut push_chip = |chip: PriceChipSuggestion| {
        if !chip.price_usd.is_finite() || chip.price_usd <= 0.0 {
            return;
        }
        let rounded = round2(chip.price_usd);
        let cents = (rounded * 100.0).round() as i64;
        if !seen_cents.insert(cents) {
            return;
        }
        chips.push(PriceChipSuggestion {
            price_usd: rounded,
            ..chip
        });
    };

    // Tier 1: Regex currency extraction
    let mut first_regex_price: Option<f64> = None;

    // 1a. Prefix $: $19.99, $ 25, $1,250.50
    static RE_1A: OnceLock<Regex> = OnceLock::new();
    let re_1a = RE_1A.get_or_init(|| Regex::new(r"\$\s*(\d[\d,]*(?:\.\d+)?)").unwrap());
    for caps in re_1a.captures_iter(&combined_searchable) {
        if let Some(usd) = parse_usd_numeric(&caps[1]) {
            if first_regex_price.is_none() {
                first_regex_price = Some(usd);
            }
            push_chip(PriceChipSuggestion {
                label: format!("${:.2}", usd),
                price_usd: usd,
                source: PriceChipSource::Regex,
                raw_match: Some(caps[0].trim().to_string()),
            });
        }
    }

    // 1b. Suffix USD / $: 15usd, 15.5 USD, 20$
    static RE_1B: OnceLock<Regex> = OnceLock::new();
    let re_1b =
        RE_1B.get_or_init(|| Regex::new(r"(?i)(\d[\d,]*(?:[.,]\d+)?)\s*(?:usd|\$|đô)").unwrap());
    for caps in re_1b.captures_iter(&combined_searchable) {
        let m = caps.get(0).unwrap();
        if !has_non_word_end(&combined_searchable, m.end()) {
            continue;
        }
        if let Some(usd) = parse_usd_numeric(&caps[1]) {
            if first_regex_price.is_none() {
                first_regex_price = Some(usd);
            }
            push_chip(PriceChipSuggestion {
                label: format!("${:.2}", usd),
                price_usd: usd,
                source: PriceChipSource::Regex,
                raw_match: Some(m.as_str().trim().to_string()),
            });
        }
    }

    // 1c. Millions VND: 1.8tr, 1,5 triệu, 2trieu
    static RE_1C: OnceLock<Regex> = OnceLock::new();
    let re_1c =
        RE_1C.get_or_init(|| Regex::new(r"(?i)(\d+(?:[.,]\d+)?)\s*(?:triệu|trieu|tr)").unwrap());
    for caps in re_1c.captures_iter(&combined_searchable) {
        let m = caps.get(0).unwrap();
        if !has_non_word_end(&combined_searchable, m.end()) {
            continue;
        }
        if let Some(millions) = parse_decimal_flexible(&caps[1]) {
            let usd = vnd_to_usd_rounded(millions * 1_000_000.0, vnd_rate);
            if first_regex_price.is_none() {
                first_regex_price = Some(usd);
            }
            push_chip(PriceChipSuggestion {
                label: format!("{} (~${:.2})", m.as_str().trim(), usd),
                price_usd: usd,
                source: PriceChipSource::Regex,
                raw_match: Some(m.as_str().trim().to_string()),
            });
        }
    }

    // 1d. Explicit VND: 450.000đ, 450,000đ, 450000d, 450.000 vnd
    static RE_1D: OnceLock<Regex> = OnceLock::new();
    let re_1d = RE_1D
        .get_or_init(|| Regex::new(r"(?i)(\d+(?:[.,]\d{3})+|\d+)\s*(?:vnđ|vnd|đ|d)").unwrap());
    for caps in re_1d.captures_iter(&combined_searchable) {
        let m = caps.get(0).unwrap();
        if !has_non_word_end(&combined_searchable, m.end()) {
            continue;
        }
        if let Some(vnd) = parse_vnd_grouped_numeric(&caps[1]) {
            let usd = vnd_to_usd_rounded(vnd, vnd_rate);
            if first_regex_price.is_none() {
                first_regex_price = Some(usd);
            }
            push_chip(PriceChipSuggestion {
                label: format!("{} (~${:.2})", m.as_str().trim(), usd),
                price_usd: usd,
                source: PriceChipSource::Regex,
                raw_match: Some(m.as_str().trim().to_string()),
            });
        }
    }

    // 1e. Thousands VND suffix k/K: 250k, 35K, 12.5k
    static RE_1E: OnceLock<Regex> = OnceLock::new();
    let re_1e = RE_1E.get_or_init(|| Regex::new(r"(?i)(\d+(?:[.,]\d{1,2})?)\s*k").unwrap());
    for caps in re_1e.captures_iter(&combined_searchable) {
        let m = caps.get(0).unwrap();
        if !has_non_word_end(&combined_searchable, m.end()) {
            continue;
        }
        if let Some(thousands) = parse_decimal_flexible(&caps[1]) {
            let usd = vnd_to_usd_rounded(thousands * 1_000.0, vnd_rate);
            if first_regex_price.is_none() {
                first_regex_price = Some(usd);
            }
            push_chip(PriceChipSuggestion {
                label: format!("{} (~${:.2})", m.as_str().trim(), usd),
                price_usd: usd,
                source: PriceChipSource::Regex,
                raw_match: Some(m.as_str().trim().to_string()),
            });
        }
    }

    // Tier 2: Local market dictionary matching
    let mut first_dictionary_price: Option<f64> = None;
    let lowered_searchable = combined_searchable.to_lowercase();
    let folded_searchable = fold_vietnamese(&combined_searchable);

    for entry in price_dictionary() {
        let matched = entry.keywords.iter().any(|kw| {
            let kw_lower = kw.to_lowercase();
            let kw_folded = fold_vietnamese(kw);
            lowered_searchable.contains(&kw_lower) || folded_searchable.contains(&kw_folded)
        });
        if matched {
            let usd = if let Some(p_usd) = entry.price_usd {
                round2(p_usd)
            } else {
                vnd_to_usd_rounded(entry.price_vnd.unwrap_or(0.0), vnd_rate)
            };
            if first_dictionary_price.is_none() {
                first_dictionary_price = Some(usd);
            }
            push_chip(PriceChipSuggestion {
                label: format!("{} (~${:.2})", entry.label, usd),
                price_usd: usd,
                source: PriceChipSource::Dictionary,
                raw_match: Some(entry.label.to_string()),
            });
        }
    }

    // Tier 3: Multi-number quick-pick extraction
    let remaining_for_tier3 = strip_matched_tokens_for_name(&combined_searchable);
    let mut first_multi_number_price: Option<f64> = None;

    static RE_NUM: OnceLock<Regex> = OnceLock::new();
    static RE_GROUPED_VND: OnceLock<Regex> = OnceLock::new();
    let re_num =
        RE_NUM.get_or_init(|| Regex::new(r"\b(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\b").unwrap());
    let re_grouped = RE_GROUPED_VND.get_or_init(|| Regex::new(r"^\d{1,3}([.,]\d{3})+$").unwrap());

    for caps in re_num.captures_iter(&remaining_for_tier3) {
        let raw_num = &caps[1];
        let grouped_vnd = if re_grouped.is_match(raw_num) {
            parse_vnd_grouped_numeric(raw_num)
        } else {
            None
        };

        let candidate_usd = if let Some(gv) = grouped_vnd.filter(|&v| v >= 1_000.0) {
            Some(vnd_to_usd_rounded(gv, vnd_rate))
        } else if let Some(n) = parse_decimal_flexible(raw_num) {
            if n >= 10_000.0 {
                Some(vnd_to_usd_rounded(n, vnd_rate))
            } else {
                Some(round2(n))
            }
        } else {
            None
        };

        if let Some(usd) = candidate_usd.filter(|&u| u > 0.0) {
            if first_multi_number_price.is_none() {
                first_multi_number_price = Some(usd);
            }
            push_chip(PriceChipSuggestion {
                label: format!("${:.2}", usd),
                price_usd: usd,
                source: PriceChipSource::MultiNumber,
                raw_match: Some(raw_num.to_string()),
            });
        }
    }

    let name_source = if !text_part.is_empty() {
        text_part
    } else if !file_part.is_empty() {
        file_part.as_str()
    } else {
        url_part.as_str()
    };
    let suggested_name = format_suggested_name(name_source);
    let primary_price_usd = first_regex_price
        .or(first_dictionary_price)
        .or(first_multi_number_price);

    AutofillResult {
        suggested_name,
        primary_price_usd,
        chips,
    }
}

pub fn extract_price_autofill(input: &AutofillInput<'_>) -> AutofillResult {
    suggest_price_autofill(input)
}
