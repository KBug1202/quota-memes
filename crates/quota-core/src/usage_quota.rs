use crate::models::{QuotaBucketSnapshot, UsageQuotaSnapshot};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Debug, Deserialize)]
struct RawAgyBucket {
    id: Option<String>,
    name: Option<String>,
    window: Option<String>,
    remaining_fraction: Option<f64>,
    reset_time: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawAgyGroup {
    name: Option<String>,
    buckets: Option<Vec<RawAgyBucket>>,
}

#[derive(Debug, Deserialize)]
struct RawAgyData {
    groups: Option<Vec<RawAgyGroup>>,
}

#[derive(Debug, Deserialize)]
struct RawAgyCommand {
    data: Option<RawAgyData>,
}

#[derive(Debug, Deserialize)]
struct RawAgyUsageOutput {
    command: Option<RawAgyCommand>,
}

pub fn parse_agy_usage_json(
    raw_json: &str,
    fetched_at: Option<&str>,
) -> Option<UsageQuotaSnapshot> {
    let parsed: RawAgyUsageOutput = serde_json::from_str(raw_json).ok()?;
    let groups = parsed.command?.data?.groups?;

    let mut buckets = Vec::new();
    for group in groups {
        let group_name = group.name.unwrap_or_else(|| "Models".to_string());
        let Some(raw_buckets) = group.buckets else {
            continue;
        };
        for b in raw_buckets {
            let Some(frac) = b.remaining_fraction else {
                continue;
            };
            if !frac.is_finite() {
                continue;
            }
            let window = b.window.clone().unwrap_or_else(|| "unknown".to_string());
            let id = b
                .id
                .unwrap_or_else(|| format!("{}-{}", group_name, b.window.as_deref().unwrap_or("window")));
            let name = b
                .name
                .or(b.window)
                .unwrap_or_else(|| "Quota".to_string());
            buckets.push(QuotaBucketSnapshot {
                id,
                group_name: group_name.clone(),
                name,
                window,
                remaining_fraction: frac.clamp(0.0, 1.0),
                reset_time: b.reset_time.unwrap_or_default(),
            });
        }
    }

    if buckets.is_empty() {
        return None;
    }

    Some(UsageQuotaSnapshot {
        fetched_at: fetched_at
            .map(|s| s.to_string())
            .unwrap_or_else(|| Utc::now().to_rfc3339()),
        buckets,
    })
}

#[derive(Debug, Clone)]
pub struct FetchQuotaOptions {
    pub force_refresh: bool,
    pub cache_ttl_ms: u64,
    pub timeout_ms: u64,
    pub agy_bin: String,
}

impl Default for FetchQuotaOptions {
    fn default() -> Self {
        Self {
            force_refresh: false,
            cache_ttl_ms: 60_000,
            timeout_ms: 8_000,
            agy_bin: "agy".to_string(),
        }
    }
}

pub fn fetch_agy_usage_quota(
    cached_snapshot: Option<&UsageQuotaSnapshot>,
    options: &FetchQuotaOptions,
) -> Option<UsageQuotaSnapshot> {
    if !options.force_refresh {
        if let Some(cached) = cached_snapshot {
            if let Ok(parsed_ts) = DateTime::parse_from_rfc3339(&cached.fetched_at) {
                let age_ms = (Utc::now() - parsed_ts.with_timezone(&Utc)).num_milliseconds();
                if age_ms >= 0 && (age_ms as u64) < options.cache_ttl_ms {
                    return Some(cached.clone());
                }
            }
        }
    }

    let mut cmd = Command::new(&options.agy_bin);
    cmd.args(["usage", "--json"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        // Studio has no console of its own: without this flag a terminal window pops up.
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(_) => return cached_snapshot.cloned(),
    };

    let start = Instant::now();
    let timeout = Duration::from_millis(options.timeout_ms);
    let exited_ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    break false;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(_) => break false,
        }
    };

    if !exited_ok {
        return cached_snapshot.cloned();
    }

    let mut stdout_buf = String::new();
    if let Some(mut stdout) = child.stdout.take() {
        let _ = stdout.read_to_string(&mut stdout_buf);
    }

    if stdout_buf.trim().is_empty() {
        return cached_snapshot.cloned();
    }

    parse_agy_usage_json(&stdout_buf, None).or_else(|| cached_snapshot.cloned())
}

pub fn format_quota_summary_line(quota: Option<&UsageQuotaSnapshot>) -> String {
    let Some(quota) = quota else {
        return String::new();
    };
    if quota.buckets.is_empty() {
        return String::new();
    }

    let gem_5h = quota.buckets.iter().find(|b| b.id == "gemini-5h");
    let gem_wk = quota.buckets.iter().find(|b| b.id == "gemini-weekly");
    let tp_5h = quota.buckets.iter().find(|b| b.id == "3p-5h");
    let tp_wk = quota.buckets.iter().find(|b| b.id == "3p-weekly");

    let mut parts = Vec::new();
    if gem_5h.is_some() || gem_wk.is_some() {
        let mut sub = Vec::new();
        if let Some(b) = gem_5h {
            sub.push(format!("5h {}%", (b.remaining_fraction * 100.0).round() as u32));
        }
        if let Some(b) = gem_wk {
            sub.push(format!("Tuần {}%", (b.remaining_fraction * 100.0).round() as u32));
        }
        parts.push(format!("Gemini {}", sub.join(" · ")));
    }
    if tp_5h.is_some() || tp_wk.is_some() {
        let mut sub = Vec::new();
        if let Some(b) = tp_5h {
            sub.push(format!("5h {}%", (b.remaining_fraction * 100.0).round() as u32));
        }
        if let Some(b) = tp_wk {
            sub.push(format!("Tuần {}%", (b.remaining_fraction * 100.0).round() as u32));
        }
        parts.push(format!("Claude/GPT {}", sub.join(" · ")));
    }
    parts.join(" | ")
}
