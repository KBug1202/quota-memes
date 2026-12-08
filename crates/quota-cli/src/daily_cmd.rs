use crate::commands::{notify_config_changed, parse_on_off};
use chrono::{Datelike, Local, NaiveDate};
use quota_core::daily::{
    aggregate_period, aggregate_year_by_month, compute_daily_conversion, compute_heatmap_level,
    count_active_days, load_daily_history, local_date_today, local_date_yesterday,
};
use quota_core::models::{
    CatalogItem, CurrencyCode, DailyBreakdownEntry, DailyConversionMetrics, DailyHistoryFile,
    DailyUsageRecord, LanguageCode, MonthlySummaryRow, QuotaScope, RainScope, SummaryPeriod,
};
use quota_core::pricing_math::{format_compact_tokens, format_money};
use quota_core::storage::{
    get_active_catalog_item, get_data_dir, load_plugin_config, save_plugin_config,
};
use serde::Serialize;
use std::collections::BTreeMap;

const HEATMAP_CHARS: [char; 5] = ['·', '░', '▒', '▓', '█'];

enum DailyView {
    Day(String),
    Month(i32, u32, String),
    Year(i32, String),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DailyJson<'a> {
    period: &'a str,
    granularity: &'a str,
    active_days: u32,
    record: &'a DailyUsageRecord,
    conversion: &'a DailyConversionMetrics,
    item: &'a CatalogItem,
    currency: CurrencyCode,
    vnd_rate: f64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    monthly_breakdown: Vec<MonthlySummaryRow>,
    history: &'a DailyHistoryFile,
}

fn parse_year_month(raw: &str) -> Option<(i32, u32)> {
    let (y_str, m_str) = raw.split_once('-')?;
    if y_str.len() != 4 || m_str.len() != 2 {
        return None;
    }
    let year: i32 = y_str.parse().ok()?;
    let month: u32 = m_str.parse().ok()?;
    if (1..=12).contains(&month) {
        Some((year, month))
    } else {
        None
    }
}

fn days_in_month(year: i32, month: u32) -> u32 {
    let (next_y, next_m) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let first = NaiveDate::from_ymd_opt(year, month, 1).unwrap();
    let next_first = NaiveDate::from_ymd_opt(next_y, next_m, 1).unwrap();
    (next_first - first).num_days() as u32
}

fn sorted_top_breakdown(map: &BTreeMap<String, DailyBreakdownEntry>) -> Vec<(&str, &DailyBreakdownEntry)> {
    let mut rows: Vec<(&str, &DailyBreakdownEntry)> =
        map.iter().map(|(k, v)| (k.as_str(), v)).collect();
    rows.sort_by(|a, b| {
        b.1.total_spent_usd
            .partial_cmp(&a.1.total_spent_usd)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b.1.total_tokens.cmp(&a.1.total_tokens))
            .then_with(|| a.0.cmp(b.0))
    });
    rows.truncate(5);
    rows
}

fn print_month_heatmap(history: &DailyHistoryFile, year: i32, month: u32, prefix: &str, lang: LanguageCode) {
    let total_days = days_in_month(year, month);
    let mut max_val: f64 = 0.0;
    for d in 1..=total_days {
        let key = format!("{prefix}-{d:02}");
        if let Some(rec) = history.days.get(&key) {
            if rec.total_spent_usd > max_val {
                max_val = rec.total_spent_usd;
            }
        }
    }

    let first = NaiveDate::from_ymd_opt(year, month, 1).unwrap();
    let start_wd = first.weekday().num_days_from_monday() as usize;

    println!();
    if lang == LanguageCode::En {
        println!("  Heatmap ({prefix}):");
        println!("  Mo Tu We Th Fr Sa Su");
    } else {
        println!("  Bản đồ nhiệt ({prefix}):");
        println!("  T2 T3 T4 T5 T6 T7 CN");
    }

    let mut line = String::from("  ");
    for _ in 0..start_wd {
        line.push_str("   ");
    }
    let mut col = start_wd;
    for d in 1..=total_days {
        let key = format!("{prefix}-{d:02}");
        let val = history
            .days
            .get(&key)
            .map(|r| r.total_spent_usd)
            .unwrap_or(0.0);
        let level = compute_heatmap_level(val, max_val) as usize;
        line.push(HEATMAP_CHARS[level.min(4)]);
        line.push_str("  ");
        col += 1;
        if col == 7 {
            println!("{}", line.trim_end());
            line = String::from("  ");
            col = 0;
        }
    }
    if col > 0 {
        println!("{}", line.trim_end());
    }
    if lang == LanguageCode::En {
        println!("  Less · ░ ▒ ▓ █ More");
    } else {
        println!("  Ít · ░ ▒ ▓ █ Nhiều");
    }
}

fn print_year_heatmap(history: &DailyHistoryFile, year: i32, prefix: &str, lang: LanguageCode) {
    let jan1 = NaiveDate::from_ymd_opt(year, 1, 1).unwrap();
    let dec31 = NaiveDate::from_ymd_opt(year, 12, 31).unwrap();

    let mut max_val: f64 = 0.0;
    for (date, rec) in &history.days {
        if date.starts_with(prefix) && rec.total_spent_usd > max_val {
            max_val = rec.total_spent_usd;
        }
    }

    let start_wd = jan1.weekday().num_days_from_monday() as i64;
    let total_days = (dec31 - jan1).num_days() + 1;
    let total_weeks = ((start_wd + total_days + 6) / 7) as usize;

    let mut grid = vec![vec![' '; total_weeks]; 7];
    for offset in 0..total_days {
        let date = jan1 + chrono::Duration::days(offset);
        let key = date.format("%Y-%m-%d").to_string();
        let val = history
            .days
            .get(&key)
            .map(|r| r.total_spent_usd)
            .unwrap_or(0.0);
        let level = compute_heatmap_level(val, max_val) as usize;
        let idx = (start_wd + offset) as usize;
        let week = idx / 7;
        let row = idx % 7;
        grid[row][week] = HEATMAP_CHARS[level.min(4)];
    }

    println!();
    if lang == LanguageCode::En {
        println!("  Heatmap ({prefix}):");
    } else {
        println!("  Bản đồ nhiệt ({prefix}):");
    }
    let labels = if lang == LanguageCode::En {
        ["Mon", "   ", "Wed", "   ", "Fri", "   ", "Sun"]
    } else {
        ["T2 ", "   ", "T4 ", "   ", "T6 ", "   ", "CN "]
    };
    for (row_idx, row) in grid.iter().enumerate() {
        let row_str: String = row.iter().collect();
        println!("  {} {}", labels[row_idx], row_str.trim_end());
    }
    if lang == LanguageCode::En {
        println!("  Less · ░ ▒ ▓ █ More");
    } else {
        println!("  Ít · ░ ▒ ▓ █ Nhiều");
    }
}

pub fn handle_daily(args: &[String]) -> i32 {
    let as_json = args.iter().any(|a| a == "--json");
    let pos: Vec<&str> = args
        .iter()
        .filter(|a| !a.starts_with("--"))
        .map(String::as_str)
        .collect();

    let data_dir = get_data_dir();
    let config = load_plugin_config(&data_dir);
    let item = get_active_catalog_item(&config, &data_dir);
    let history = load_daily_history(&data_dir);

    let now = Local::now();
    let view = match pos.first().copied() {
        None => match config.summary_period {
            SummaryPeriod::Day => DailyView::Day(local_date_today()),
            SummaryPeriod::Month => {
                let y = now.year();
                let m = now.month();
                DailyView::Month(y, m, format!("{y:04}-{m:02}"))
            }
            SummaryPeriod::Year => {
                let y = now.year();
                DailyView::Year(y, format!("{y:04}"))
            }
        },
        Some("day") => match pos.get(1).copied() {
            None | Some("today") => DailyView::Day(local_date_today()),
            Some("yesterday") => DailyView::Day(local_date_yesterday()),
            Some(raw_date) if NaiveDate::parse_from_str(raw_date, "%Y-%m-%d").is_ok() => {
                DailyView::Day(raw_date.to_string())
            }
            _ => {
                eprintln!("Usage: quota-meme daily day [today | yesterday | YYYY-MM-DD] [--json]");
                return 1;
            }
        },
        Some("today") => DailyView::Day(local_date_today()),
        Some("yesterday") => DailyView::Day(local_date_yesterday()),
        Some("month") => {
            if let Some(arg) = pos.get(1) {
                let Some((y, m)) = parse_year_month(arg) else {
                    eprintln!("Usage: quota-meme daily month [YYYY-MM] [--json]");
                    return 1;
                };
                DailyView::Month(y, m, format!("{y:04}-{m:02}"))
            } else {
                let y = now.year();
                let m = now.month();
                DailyView::Month(y, m, format!("{y:04}-{m:02}"))
            }
        }
        Some("year") => {
            if let Some(arg) = pos.get(1) {
                let Ok(y) = arg.parse::<i32>() else {
                    eprintln!("Usage: quota-meme daily year [YYYY] [--json]");
                    return 1;
                };
                if arg.len() != 4 {
                    eprintln!("Usage: quota-meme daily year [YYYY] [--json]");
                    return 1;
                }
                DailyView::Year(y, format!("{y:04}"))
            } else {
                let y = now.year();
                DailyView::Year(y, format!("{y:04}"))
            }
        }
        Some(raw) => {
            if NaiveDate::parse_from_str(raw, "%Y-%m-%d").is_ok() {
                DailyView::Day(raw.to_string())
            } else if let Some((y, m)) = parse_year_month(raw) {
                DailyView::Month(y, m, format!("{y:04}-{m:02}"))
            } else if raw.len() == 4 && raw.parse::<i32>().is_ok() {
                let y: i32 = raw.parse().unwrap();
                DailyView::Year(y, format!("{y:04}"))
            } else {
                eprintln!(
                    "Usage: quota-meme daily [month [YYYY-MM] | day [today|yesterday|YYYY-MM-DD] | year [YYYY]] [--json]"
                );
                return 1;
            }
        }
    };

    let (granularity, period, record, active_days, monthly_breakdown) = match &view {
        DailyView::Day(date) => {
            let rec = history
                .days
                .get(date)
                .cloned()
                .unwrap_or_else(|| DailyUsageRecord {
                    date: date.clone(),
                    ..Default::default()
                });
            let active = if rec.total_tokens > 0 || rec.total_spent_usd > 0.0 {
                1
            } else {
                0
            };
            ("day", date.clone(), rec, active, Vec::new())
        }
        DailyView::Month(_, _, ym) => (
            "month",
            ym.clone(),
            aggregate_period(&history, ym),
            count_active_days(&history, ym),
            Vec::new(),
        ),
        DailyView::Year(y, yyyy) => (
            "year",
            yyyy.clone(),
            aggregate_period(&history, yyyy),
            count_active_days(&history, yyyy),
            aggregate_year_by_month(&history, *y),
        ),
    };

    let conversion = compute_daily_conversion(record.total_spent_usd, item.price_usd);

    if as_json {
        let payload = DailyJson {
            period: &period,
            granularity,
            active_days,
            record: &record,
            conversion: &conversion,
            item: &item,
            currency: config.currency,
            vnd_rate: config.vnd_rate,
            monthly_breakdown,
            history: &history,
        };
        if let Ok(json) = serde_json::to_string_pretty(&payload) {
            println!("{json}");
        }
        return 0;
    }

    let is_en = config.language == LanguageCode::En;
    let localized_item_name =
        quota_core::i18n::item_name(config.language, &item.id, Some(&item.name));
    let cost_str = format_money(record.total_spent_usd, config.currency, config.vnd_rate);
    let out_and_think = record.output_tokens + record.thinking_tokens;
    let has_split_costs = record.input_cost_usd > 0.0
        || record.cache_write_cost_usd > 0.0
        || record.cache_read_cost_usd > 0.0
        || record.output_cost_usd > 0.0;
    let cw_part = if record.cache_write_tokens > 0 {
        if has_split_costs {
            format!(
                " · CacheW {} ({})",
                format_compact_tokens(record.cache_write_tokens as f64),
                format_money(record.cache_write_cost_usd, config.currency, config.vnd_rate)
            )
        } else {
            format!(
                " · CacheW {}",
                format_compact_tokens(record.cache_write_tokens as f64)
            )
        }
    } else {
        String::new()
    };

    if is_en {
        match &view {
            DailyView::Day(_) => println!("◆ DAILY SUMMARY · {period}"),
            DailyView::Month(_, _, _) => {
                println!("◆ MONTHLY SUMMARY · {period} ({active_days} active days)")
            }
            DailyView::Year(_, _) => {
                println!("◆ YEARLY SUMMARY · {period} ({active_days} active days)")
            }
        }
        println!(
            "  Converted: {:.2} {} (+{} items)",
            conversion.exact_units, localized_item_name, conversion.whole_count
        );
        if has_split_costs {
            println!(
                "  Cost:      {} · {} tokens (In {} [{}]{} · CacheR {} [{}] · Out {} [{}]) · {} turns",
                cost_str,
                format_compact_tokens(record.total_tokens as f64),
                format_compact_tokens(record.input_tokens as f64),
                format_money(record.input_cost_usd, config.currency, config.vnd_rate),
                cw_part,
                format_compact_tokens(record.cache_read_tokens as f64),
                format_money(record.cache_read_cost_usd, config.currency, config.vnd_rate),
                format_compact_tokens(out_and_think as f64),
                format_money(record.output_cost_usd, config.currency, config.vnd_rate),
                record.turn_count,
            );
        } else {
            println!(
                "  Cost:      {} · {} tokens (In {}{} · Cache {} · Out {}) · {} turns",
                cost_str,
                format_compact_tokens(record.total_tokens as f64),
                format_compact_tokens(record.input_tokens as f64),
                cw_part,
                format_compact_tokens(record.cache_read_tokens as f64),
                format_compact_tokens(out_and_think as f64),
                record.turn_count,
            );
        }
    } else {
        match &view {
            DailyView::Day(_) => println!("◆ TỔNG HỢP THEO NGÀY · {period}"),
            DailyView::Month(_, _, _) => {
                println!("◆ TỔNG HỢP THEO THÁNG · {period} ({active_days} ngày hoạt động)")
            }
            DailyView::Year(_, _) => {
                println!("◆ TỔNG HỢP THEO NĂM · {period} ({active_days} ngày hoạt động)")
            }
        }
        println!(
            "  Quy đổi:  {:.2} {} (+{} món)",
            conversion.exact_units, localized_item_name, conversion.whole_count
        );
        if has_split_costs {
            println!(
                "  Chi phí:  {} · {} token (In {} [{}]{} · CacheR {} [{}] · Out {} [{}]) · {} lượt",
                cost_str,
                format_compact_tokens(record.total_tokens as f64),
                format_compact_tokens(record.input_tokens as f64),
                format_money(record.input_cost_usd, config.currency, config.vnd_rate),
                cw_part,
                format_compact_tokens(record.cache_read_tokens as f64),
                format_money(record.cache_read_cost_usd, config.currency, config.vnd_rate),
                format_compact_tokens(out_and_think as f64),
                format_money(record.output_cost_usd, config.currency, config.vnd_rate),
                record.turn_count,
            );
        } else {
            println!(
                "  Chi phí:  {} · {} token (In {}{} · Cache {} · Out {}) · {} lượt",
                cost_str,
                format_compact_tokens(record.total_tokens as f64),
                format_compact_tokens(record.input_tokens as f64),
                cw_part,
                format_compact_tokens(record.cache_read_tokens as f64),
                format_compact_tokens(out_and_think as f64),
                record.turn_count,
            );
        }
    }

    let top_apps = sorted_top_breakdown(&record.by_app);
    if !top_apps.is_empty() {
        let summary: Vec<String> = top_apps
            .iter()
            .map(|(k, v)| {
                format!(
                    "{} ({}, {} tok)",
                    k,
                    format_money(v.total_spent_usd, config.currency, config.vnd_rate),
                    format_compact_tokens(v.total_tokens as f64)
                )
            })
            .collect();
        if is_en {
            println!("  Top CLIs:  {}", summary.join(" · "));
        } else {
            println!("  Top CLI:  {}", summary.join(" · "));
        }
    }

    let top_models = sorted_top_breakdown(&record.by_model);
    if !top_models.is_empty() {
        let summary: Vec<String> = top_models
            .iter()
            .map(|(k, v)| {
                format!(
                    "{} ({})",
                    k,
                    format_money(v.total_spent_usd, config.currency, config.vnd_rate)
                )
            })
            .collect();
        if is_en {
            println!("  Models:    {}", summary.join(" · "));
        } else {
            println!("  Model:    {}", summary.join(" · "));
        }
    }

    match view {
        DailyView::Month(y, m, ym) => print_month_heatmap(&history, y, m, &ym, config.language),
        DailyView::Year(y, yyyy) => {
            let active_months: Vec<&MonthlySummaryRow> = monthly_breakdown
                .iter()
                .filter(|m| m.total_tokens > 0 || m.total_spent_usd > 0.0)
                .collect();
            if !active_months.is_empty() {
                println!();
                if is_en {
                    println!("  Monthly Breakdown ({yyyy}):");
                } else {
                    println!("  Tổng hợp theo từng tháng ({yyyy}):");
                }
                for m in active_months {
                    let m_conv = compute_daily_conversion(m.total_spent_usd, item.price_usd);
                    let m_money = format_money(m.total_spent_usd, config.currency, config.vnd_rate);
                    if is_en {
                        println!(
                            "    {}  {} · {} tok · +{:.0} {} ({}d)",
                            m.month,
                            m_money,
                            format_compact_tokens(m.total_tokens as f64),
                            m_conv.whole_count as f64,
                            localized_item_name,
                            m.active_days
                        );
                    } else {
                        println!(
                            "    {}  {} · {} token · +{} {} ({} ngày)",
                            m.month,
                            m_money,
                            format_compact_tokens(m.total_tokens as f64),
                            m_conv.whole_count,
                            localized_item_name,
                            m.active_days
                        );
                    }
                }
            }
            print_year_heatmap(&history, y, &yyyy, config.language);
        }
        DailyView::Day(_) => {}
    }

    0
}

pub fn handle_summary_period(args: &[String]) -> i32 {
    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    let Some(raw_arg) = args.first() else {
        let cur = cfg.summary_period.as_str();
        if cfg.language == LanguageCode::En {
            println!("Current summaryPeriod = {cur} (day | month | year).");
        } else {
            println!("Kỳ tổng hợp mặc định hiện tại: {cur} (day | month | year).");
        }
        return 0;
    };

    let raw = raw_arg.trim().to_lowercase();
    let period = match raw.as_str() {
        "day" | "daily" | "ngay" | "ngày" => SummaryPeriod::Day,
        "month" | "monthly" | "thang" | "tháng" => SummaryPeriod::Month,
        "year" | "yearly" | "nam" | "năm" => SummaryPeriod::Year,
        _ => {
            eprintln!("Usage: quota-meme summary-period <day | month | year>");
            return 1;
        }
    };

    cfg.summary_period = period;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);

    let canonical = period.as_str();
    if cfg.language == LanguageCode::En {
        println!("Set summaryPeriod = {canonical}.");
    } else {
        println!("Đã đặt kỳ tổng hợp mặc định: {canonical}.");
    }
    0
}

pub fn handle_quota_scope(args: &[String]) -> i32 {
    let raw = args.first().map(|s| s.to_lowercase()).unwrap_or_default();
    let scope = match raw.as_str() {
        "per-cli" => QuotaScope::PerCli,
        "per-session" => QuotaScope::PerSession,
        _ => {
            eprintln!("Usage: quota-meme quota-scope <per-cli|per-session>");
            return 1;
        }
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    cfg.quota_scope = scope;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);

    if cfg.language == LanguageCode::En {
        println!("Set quotaScope = {raw}.");
    } else {
        println!("Đã đặt phạm vi quota: {raw}.");
    }
    0
}

pub fn handle_rain_scope(args: &[String]) -> i32 {
    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    let Some(raw_arg) = args.first() else {
        let cur = cfg.rain_scope.as_str();
        if cfg.language == LanguageCode::En {
            println!("Current rainScope = {cur} (cli-window | everywhere).");
        } else {
            println!("Phạm vi đồ rơi hiện tại: {cur} (cli-window | everywhere).");
        }
        return 0;
    };

    let raw = raw_arg.trim().to_lowercase();
    let scope = match raw.as_str() {
        "cli-window" | "cli" | "window" | "local" => RainScope::CliWindow,
        "everywhere" | "all" | "global" | "screen" => RainScope::Everywhere,
        _ => {
            eprintln!("Usage: quota-meme rain-scope <cli-window|everywhere>");
            return 1;
        }
    };

    cfg.rain_scope = scope;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);

    let canonical = scope.as_str();
    if cfg.language == LanguageCode::En {
        println!("Set rainScope = {canonical}.");
    } else {
        println!("Đã đặt phạm vi đồ rơi: {canonical}.");
    }
    0
}

pub fn handle_daily_reset(args: &[String]) -> i32 {
    let Some(flag) = parse_on_off(args.first().map(String::as_str)) else {
        eprintln!("Usage: quota-meme daily-reset <on|off>");
        return 1;
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    cfg.daily_reset_overlay_at_midnight = flag;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);

    if cfg.language == LanguageCode::En {
        println!("Set daily-reset = {}.", if flag { "on" } else { "off" });
    } else {
        println!(
            "Đã {} tự động reset overlay lúc 00:00.",
            if flag { "bật" } else { "tắt" }
        );
    }
    0
}

pub fn handle_daily_summary(args: &[String]) -> i32 {
    let Some(raw) = args.first().map(|s| s.trim()) else {
        eprintln!("Usage: quota-meme daily-summary <on|off|HH:MM>");
        return 1;
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);

    if let Some(flag) = parse_on_off(Some(raw)) {
        cfg.daily_summary_enabled = flag;
        let _ = save_plugin_config(&cfg, &data_dir);
        notify_config_changed(&data_dir);
        if cfg.language == LanguageCode::En {
            println!("Set daily-summary = {}.", if flag { "on" } else { "off" });
        } else {
            println!(
                "Đã {} tổng kết cuối ngày.",
                if flag { "bật" } else { "tắt" }
            );
        }
        return 0;
    }

    let parsed_hm = raw.split_once(':').and_then(|(h_str, m_str)| {
        let h: u8 = h_str.parse().ok()?;
        let m: u8 = m_str.parse().ok()?;
        if h <= 23 && m <= 59 {
            Some((h, m))
        } else {
            None
        }
    });

    let Some((hour, minute)) = parsed_hm else {
        eprintln!("Usage: quota-meme daily-summary <on|off|HH:MM>");
        return 1;
    };

    cfg.daily_summary_hour = hour;
    cfg.daily_summary_minute = minute;
    cfg.daily_summary_enabled = true;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);

    if cfg.language == LanguageCode::En {
        println!("Enabled daily summary at {hour:02}:{minute:02}.");
    } else {
        println!("Đã bật tổng kết cuối ngày lúc {hour:02}:{minute:02}.");
    }
    0
}
