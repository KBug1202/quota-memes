use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};

const BIN: &str = env!("CARGO_BIN_EXE_quota-meme");

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

struct TestEnv {
    home: PathBuf,
    sock: PathBuf,
}

impl TestEnv {
    fn new(label: &str) -> Self {
        let id = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!(
            "quota_cli_test_{label}_{}_{}",
            std::process::id(),
            id
        ));
        let _ = fs::remove_dir_all(&base);
        let home = base.join("home");
        fs::create_dir_all(&home).expect("create isolated QUOTA_MEMES_HOME");
        let sock = base.join("nonexistent-overlay.sock");
        Self { home, sock }
    }

    fn cmd(&self, args: &[&str]) -> Output {
        Command::new(BIN)
            .args(args)
            .env("QUOTA_MEMES_HOME", &self.home)
            .env("QUOTA_MEMES_SOCKET", &self.sock)
            .env("QUOTA_MEMES_PORT", "1")
            .stdin(Stdio::null())
            .output()
            .expect("run quota-meme")
    }

    fn cmd_stdin(&self, args: &[&str], stdin_data: &str) -> Output {
        let mut child = Command::new(BIN)
            .args(args)
            .env("QUOTA_MEMES_HOME", &self.home)
            .env("QUOTA_MEMES_SOCKET", &self.sock)
            .env("QUOTA_MEMES_PORT", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("spawn quota-meme");

        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(stdin_data.as_bytes())
                .expect("write stdin");
        }
        child.wait_with_output().expect("wait quota-meme")
    }

    fn status_json(&self) -> Value {
        let out = self.cmd(&["status", "--json", "--no-quota"]);
        assert!(
            out.status.success(),
            "status --json failed: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        serde_json::from_slice(&out.stdout).expect("valid status JSON")
    }
}

impl Drop for TestEnv {
    fn drop(&mut self) {
        if let Some(parent) = self.home.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }
}

fn write_minimal_wav(path: &Path) {
    // 22050 Hz, 16-bit mono PCM, 0.05s silence (1102 samples = 2204 bytes)
    let sample_rate: u32 = 22050;
    let num_samples: u32 = 1102;
    let data_size: u32 = num_samples * 2;
    let chunk_size: u32 = 36 + data_size;

    let mut buf = Vec::with_capacity((44 + data_size) as usize);
    buf.extend_from_slice(b"RIFF");
    buf.extend_from_slice(&chunk_size.to_le_bytes());
    buf.extend_from_slice(b"WAVE");
    buf.extend_from_slice(b"fmt ");
    buf.extend_from_slice(&16u32.to_le_bytes()); // PCM chunk size
    buf.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    buf.extend_from_slice(&1u16.to_le_bytes()); // Mono
    buf.extend_from_slice(&sample_rate.to_le_bytes());
    buf.extend_from_slice(&(sample_rate * 2).to_le_bytes()); // Byte rate
    buf.extend_from_slice(&2u16.to_le_bytes()); // Block align
    buf.extend_from_slice(&16u16.to_le_bytes()); // Bits per sample
    buf.extend_from_slice(b"data");
    buf.extend_from_slice(&data_size.to_le_bytes());
    buf.resize((44 + data_size) as usize, 0);
    fs::write(path, &buf).expect("write test wav");
}

#[test]
fn status_and_apps_json_schemas_match_contract() {
    let env = TestEnv::new("status_apps");
    let status = env.status_json();
    let obj = status.as_object().expect("status root object");

    for key in ["config", "state", "item", "customItems", "overlayRunning"] {
        assert!(obj.contains_key(key), "Missing key '{key}' in status --json");
    }
    assert_eq!(obj.len(), 5, "Unexpected extra keys in status --json");
    assert_eq!(status["overlayRunning"], Value::Bool(false));
    assert!(status["customItems"].is_array());
    assert_eq!(status["config"]["autoPricingSync"], Value::Bool(true));
    assert_eq!(status["config"]["pricingSyncIntervalMinutes"], Value::from(1440));
    assert_eq!(status["config"]["dailyRefreshIntervalMinutes"], Value::from(60));
    assert_eq!(status["config"]["tokenPollIntervalSeconds"], Value::from(30));

    let apps_out = env.cmd(&["apps", "--json"]);
    assert!(apps_out.status.success());
    let apps: Value = serde_json::from_slice(&apps_out.stdout).expect("valid apps JSON");
    let apps_obj = apps.as_object().expect("apps root object");
    for key in ["windows", "sessions", "windowToSession"] {
        assert!(apps_obj.contains_key(key), "Missing key '{key}' in apps --json");
    }
    assert_eq!(apps_obj.len(), 3);
}

#[test]
fn item_commands_list_switch_and_reject_invalid() {
    let env = TestEnv::new("item");

    let list_out = env.cmd(&["item", "list"]);
    assert!(list_out.status.success());
    let list_str = String::from_utf8_lossy(&list_out.stdout);
    assert!(list_str.contains("pho-viet"));

    let switch_out = env.cmd(&["item", "mi-hao-hao"]);
    assert!(switch_out.status.success());
    let status = env.status_json();
    assert_eq!(status["config"]["selectedItemId"], "mi-hao-hao");
    assert_eq!(status["item"]["id"], "mi-hao-hao");

    // Case-insensitive match by name
    let by_name = env.cmd(&["item", "BÁT PHỞ VIỆT NAM"]);
    assert!(by_name.status.success());
    assert_eq!(env.status_json()["config"]["selectedItemId"], "pho-viet");

    let bad = env.cmd(&["item", "nonexistent-item-xyz"]);
    assert!(!bad.status.success());
}

#[test]
fn audio_commands_bundles_custom_and_self_test() {
    let env = TestEnv::new("audio");

    // Self-test
    let st = env.cmd(&["audio", "--self-test"]);
    assert!(st.status.success(), "stderr: {}", String::from_utf8_lossy(&st.stderr));
    assert!(String::from_utf8_lossy(&st.stdout).contains("PASS"));

    // Top-level mute / unmute
    assert!(env.cmd(&["mute"]).status.success());
    assert_eq!(env.status_json()["config"]["audio"]["muted"], true);
    assert!(env.cmd(&["unmute"]).status.success());
    assert_eq!(env.status_json()["config"]["audio"]["muted"], false);

    // Volume auto-unmutes when > 0
    assert!(env.cmd(&["audio", "mute"]).status.success());
    assert!(env.cmd(&["audio", "vol", "45"]).status.success());
    let s = env.status_json();
    assert_eq!(s["config"]["audio"]["masterVolume"], 45);
    assert_eq!(s["config"]["audio"]["muted"], false);
    assert!(!env.cmd(&["audio", "volume", "150"]).status.success());

    // Timbre aliases
    assert!(env.cmd(&["audio", "timbre", "8bit"]).status.success());
    assert_eq!(env.status_json()["config"]["audio"]["timbre"], "arcade-8bit");
    assert!(env.cmd(&["audio", "style", "moc"]).status.success());
    assert_eq!(env.status_json()["config"]["audio"]["timbre"], "wood-paper");

    // Channels
    assert!(env.cmd(&["audio", "ui", "off"]).status.success());
    assert!(env.cmd(&["audio", "progress", "on"]).status.success());
    assert!(env.cmd(&["audio", "bounce", "off"]).status.success());
    let s = env.status_json();
    assert_eq!(s["config"]["audio"]["enableUiTactile"], false);
    assert_eq!(s["config"]["audio"]["enableProgressAndStamp"], true);
    assert_eq!(s["config"]["audio"]["enableRainBounce"], false);

    // Bundle create, list, custom import, custom clear, delete (and built-in reject)
    let create_out = env.cmd(&[
        "audio",
        "bundle",
        "create",
        "My",
        "Pack",
        "--fallback",
        "minimal",
    ]);
    assert!(create_out.status.success());
    let s = env.status_json();
    let created_id = s["config"]["audio"]["activeBundleId"]
        .as_str()
        .expect("activeBundleId")
        .to_string();
    assert!(created_id.starts_with("custom-my-pack-"));

    // Import custom WAV into active custom bundle
    let wav_path = env.home.join("sample.wav");
    write_minimal_wav(&wav_path);
    let imp_out = env.cmd(&[
        "audio",
        "custom",
        "stamp",
        wav_path.to_str().unwrap(),
        "--bundle",
        &created_id,
    ]);
    assert!(
        imp_out.status.success(),
        "custom import failed: {}",
        String::from_utf8_lossy(&imp_out.stderr)
    );
    let s = env.status_json();
    assert!(
        s["config"]["audio"]["soundBundles"][&created_id]["customFiles"]["stamp"]
            .as_str()
            .is_some()
    );

    // Clear custom slot
    let clr_out = env.cmd(&[
        "audio",
        "custom",
        "stamp",
        "clear",
        "--bundle",
        &created_id,
    ]);
    assert!(clr_out.status.success());
    let s = env.status_json();
    assert!(
        s["config"]["audio"]["soundBundles"][&created_id]["customFiles"]["stamp"].is_null()
    );

    // Cannot delete built-in bundle
    assert!(!env.cmd(&["audio", "bundle", "delete", "water"]).status.success());

    // Can delete custom bundle -> resets active to water
    assert!(env
        .cmd(&["audio", "bundle", "delete", &created_id])
        .status
        .success());
    let s = env.status_json();
    assert_eq!(s["config"]["audio"]["activeBundleId"], "water");
    assert!(s["config"]["audio"]["soundBundles"][&created_id].is_null());
}

#[test]
fn fall_position_component_icon_and_flags() {
    let env = TestEnv::new("settings");

    // Fall
    assert!(env.cmd(&["fall", "320px"]).status.success());
    assert_eq!(env.status_json()["config"]["fallDistancePx"], 320);
    assert!(env.cmd(&["fall", "bottom"]).status.success());
    assert_eq!(env.status_json()["config"]["fallDistancePx"], 0);
    assert!(!env.cmd(&["fall", "50"]).status.success());

    // Position
    assert!(env.cmd(&["position", "top-left"]).status.success());
    let s = env.status_json();
    assert_eq!(s["config"]["defaultIconAnchor"]["relX"], 0.05);
    assert_eq!(s["config"]["defaultIconAnchor"]["relY"], 0.08);
    assert!(env.cmd(&["position", "reset"]).status.success());
    let s = env.status_json();
    assert_eq!(s["config"]["defaultIconAnchor"]["relX"], 0.93);
    assert_eq!(s["config"]["defaultIconAnchor"]["relY"], 0.88);
    assert_eq!(
        s["config"]["windowIconOffsets"].as_object().unwrap().len(),
        0
    );

    // Components (all 9 boolean keys + showCountBadge mirror)
    let keys = [
        "showCountBadge",
        "showHoverRing",
        "showFadedBase",
        "showRainEffect",
        "showQuickPopupAudio",
        "showQuickPopupFall",
        "showQuickPopupItems",
        "showStudioActiveBar",
        "showStudioQuotaCard",
    ];
    for key in keys {
        assert!(env.cmd(&["component", key, "off"]).status.success());
    }
    let s = env.status_json();
    for key in keys {
        assert_eq!(s["config"]["components"][key], false, "component {key}");
    }
    assert_eq!(s["config"]["showCountBadge"], false);

    // badge mirrors both
    assert!(env.cmd(&["badge", "on"]).status.success());
    let s = env.status_json();
    assert_eq!(s["config"]["showCountBadge"], true);
    assert_eq!(s["config"]["components"]["showCountBadge"], true);

    // icon hide / list / show
    assert!(env
        .cmd(&["icon", "hide", "agy:sess-1", "My", "Terminal"])
        .status
        .success());
    let s = env.status_json();
    assert_eq!(s["config"]["hiddenIcons"]["agy:sess-1"], "My Terminal");
    let list_out = env.cmd(&["icon", "list"]);
    assert!(String::from_utf8_lossy(&list_out.stdout).contains("agy:sess-1"));
    assert!(env.cmd(&["icon", "show", "agy:sess-1"]).status.success());
    assert!(env.status_json()["config"]["hiddenIcons"]
        .as_object()
        .unwrap()
        .is_empty());

    // icon-size & icon-opacity
    assert!(env.cmd(&["icon-size", "80"]).status.success());
    assert!(env.cmd(&["icon-opacity", "75"]).status.success());
    let s = env.status_json();
    assert_eq!(s["config"]["components"]["iconSizePx"], 80);
    assert_eq!(s["config"]["components"]["iconOpacity"], 75);
    assert!(!env.cmd(&["icon-size", "10"]).status.success());
    assert!(!env.cmd(&["icon-opacity", "20"]).status.success());

    // lang, theme, currency, lock, unlock, auto-sync, sync-interval, offline
    assert!(env.cmd(&["lang", "en"]).status.success());
    assert!(env.cmd(&["theme", "dark"]).status.success());
    assert!(env.cmd(&["currency", "vnd"]).status.success());
    assert!(env.cmd(&["lock"]).status.success());
    assert!(env.cmd(&["auto-sync", "off"]).status.success());
    assert!(env.cmd(&["sync-interval", "720"]).status.success());
    assert!(env.cmd(&["offline", "on"]).status.success());
    let s = env.status_json();
    assert_eq!(s["config"]["language"], "en");
    assert_eq!(s["config"]["theme"], "dark");
    assert_eq!(s["config"]["currency"], "VND");
    assert_eq!(s["config"]["pricingLocked"], true);
    assert_eq!(s["config"]["autoPricingSync"], false);
    assert_eq!(s["config"]["pricingSyncIntervalMinutes"], 720);
    assert_eq!(s["config"]["offlineManualPricing"], true);

    // Invalid sync-interval
    assert!(!env.cmd(&["sync-interval", "5"]).status.success());
    assert!(!env.cmd(&["sync-interval", "99999"]).status.success());

    // Localized EN help
    let help_en = env.cmd(&["--help"]);
    assert!(help_en.status.success());
    assert!(String::from_utf8_lossy(&help_en.stdout).contains("Quota Memes — CLI"));

    // sync blocked when offline on
    let sync_out = env.cmd(&["sync"]);
    assert!(sync_out.status.success());
    assert!(String::from_utf8_lossy(&sync_out.stdout).contains("Offline manual pricing mode"));

    // unlock
    assert!(env.cmd(&["unlock"]).status.success());
    assert_eq!(env.status_json()["config"]["pricingLocked"], false);
}

#[test]
fn hook_counts_swarm_coordinator_and_worker_renders_inline_card_and_fails_open() {
    let env = TestEnv::new("hook_swarm");

    // Enable inline card so PostInvocation emits injectSteps
    assert!(env.cmd(&["inline", "on"]).status.success());

    // Create synthetic /swarm brain directory:
    // <brain>/<coord_id>/.system_generated/logs/transcript.jsonl
    // <brain>/<coord_id>/.system_generated/swarm/members.json
    // <brain>/<worker_id>/.system_generated/logs/transcript.jsonl
    let brain_dir = env.home.join("brain");
    let coord_id = "11111111-2222-3333-4444-555555555555";
    let worker_id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

    let coord_logs = brain_dir
        .join(coord_id)
        .join(".system_generated")
        .join("logs");
    let coord_swarm = brain_dir
        .join(coord_id)
        .join(".system_generated")
        .join("swarm");
    let worker_logs = brain_dir
        .join(worker_id)
        .join(".system_generated")
        .join("logs");

    fs::create_dir_all(&coord_logs).unwrap();
    fs::create_dir_all(&coord_swarm).unwrap();
    fs::create_dir_all(&worker_logs).unwrap();

    let members_json = format!(
        r#"{{"members": {{"worker-1": {{"conversation_id": "{worker_id}", "status": "completed"}}}}}}"#
    );
    fs::write(coord_swarm.join("members.json"), members_json).unwrap();

    let coord_transcript = coord_logs.join("transcript.jsonl");
    let coord_lines = concat!(
        r#"{"step_index": 1, "source": "MODEL", "status": "DONE", "model": "claude-sonnet-4.6", "input_tokens": 10000, "cache_read_tokens": 2000, "output_tokens": 1500, "created_at": "2026-12-06T03:00:00Z"}"#,
        "\n"
    );
    fs::write(&coord_transcript, coord_lines).unwrap();

    let worker_transcript = worker_logs.join("transcript.jsonl");
    let worker_lines = concat!(
        r#"{"step_index": 1, "source": "MODEL", "status": "DONE", "model": "claude-sonnet-4.6", "input_tokens": 25000, "cache_read_tokens": 5000, "output_tokens": 3500, "created_at": "2026-12-06T03:00:05Z"}"#,
        "\n"
    );
    fs::write(&worker_transcript, worker_lines).unwrap();

    let hook_payload = serde_json::json!({
        "hookEventName": "PostInvocation",
        "conversationId": coord_id,
        "transcriptPath": coord_transcript.to_string_lossy(),
        "modelName": "claude-sonnet-4.6"
    });

    let out = env.cmd_stdin(&["hook"], &hook_payload.to_string());
    assert!(out.status.success(), "hook must exit 0");
    let parsed: Value = serde_json::from_slice(&out.stdout).expect("hook stdout valid JSON");
    let md = parsed["injectSteps"][0]["systemMessage"]["metadata"]["user_markdown"]
        .as_str()
        .expect("inline card user_markdown should be rendered when inline on");
    assert!(md.contains("XƯỞNG QUOTA"));
    assert!(md.contains("subagent"));

    // Verify both coordinator (10k in / 2k cache / 1.5k out) + worker (25k in / 5k cache / 3.5k out) are counted
    let status = env.status_json();
    assert_eq!(status["state"]["totalInputTokens"], 35_000);
    assert_eq!(status["state"]["totalCacheReadTokens"], 7_000);
    assert_eq!(status["state"]["totalOutputTokens"], 5_000);
    assert!(status["state"]["totalSpentUSD"].as_f64().unwrap() > 0.0);

    // Reset --json schema & effect
    let reset_out = env.cmd(&["reset", "--json"]);
    assert!(reset_out.status.success());
    let reset_val: Value = serde_json::from_slice(&reset_out.stdout).expect("valid reset JSON");
    assert_eq!(reset_val.as_object().unwrap().len(), 1);
    assert!(reset_val.get("state").is_some());
    assert_eq!(reset_val["state"]["totalSpentUSD"], 0.0);

    // Fail-open on malformed JSON
    let bad_out = env.cmd_stdin(&["hook"], "{not valid json!!!");
    assert!(bad_out.status.success(), "malformed hook must exit 0");
    assert_eq!(String::from_utf8_lossy(&bad_out.stdout).trim(), "{}");

    // Fail-open on empty stdin
    let empty_out = env.cmd_stdin(&["hook"], "   \n");
    assert!(empty_out.status.success(), "empty hook must exit 0");
    assert_eq!(String::from_utf8_lossy(&empty_out.stdout).trim(), "{}");
}

#[test]
fn shared_per_cli_pool_and_daily_summary_and_heatmaps() {
    let env = TestEnv::new("daily_pool");
    let brain_dir = env.home.join("brain");

    // Conversation A
    let conv_a = "conv-a";
    let logs_a = brain_dir
        .join(conv_a)
        .join(".system_generated")
        .join("logs");
    fs::create_dir_all(&logs_a).unwrap();
    let transcript_a = logs_a.join("transcript.jsonl");
    fs::write(
        &transcript_a,
        concat!(
            r#"{"step_index": 1, "source": "MODEL", "status": "DONE", "model": "claude-sonnet-4.6", "input_tokens": 100000, "cache_read_tokens": 0, "output_tokens": 10000, "created_at": "2026-12-06T03:10:00Z"}"#,
            "\n"
        ),
    )
    .unwrap();

    // Conversation B
    let conv_b = "conv-b";
    let logs_b = brain_dir
        .join(conv_b)
        .join(".system_generated")
        .join("logs");
    fs::create_dir_all(&logs_b).unwrap();
    let transcript_b = logs_b.join("transcript.jsonl");
    fs::write(
        &transcript_b,
        concat!(
            r#"{"step_index": 1, "source": "MODEL", "status": "DONE", "model": "claude-sonnet-4.6", "input_tokens": 200000, "cache_read_tokens": 50000, "output_tokens": 20000, "created_at": "2026-12-06T03:15:00Z"}"#,
            "\n"
        ),
    )
    .unwrap();

    for (cid, path) in [(conv_a, &transcript_a), (conv_b, &transcript_b)] {
        // Use turn-end "Stop" so back-to-back completed conversations are both recorded immediately
        let payload = serde_json::json!({
            "hookEventName": "Stop",
            "conversationId": cid,
            "transcriptPath": path.to_string_lossy(),
            "modelName": "claude-sonnet-4.6"
        });
        let out = env.cmd_stdin(&["hook"], &payload.to_string());
        assert!(out.status.success());
    }

    // Verify status --json has ONE unified state.cliPools["antigravity-cli"] summing BOTH conversations
    let status = env.status_json();
    let pools = status["state"]["cliPools"]
        .as_object()
        .expect("cliPools object");
    assert_eq!(pools.len(), 1, "Expected 1 unified CLI pool");
    let agy_pool = pools
        .get("antigravity-cli")
        .expect("antigravity-cli pool");
    let expected_spent = status["state"]["totalSpentUSD"].as_f64().unwrap();
    assert!(expected_spent > 0.0);
    assert!((agy_pool["totalSpentUSD"].as_f64().unwrap() - expected_spent).abs() < 1e-9);
    assert_eq!(agy_pool["totalInputTokens"], 300_000);
    assert_eq!(agy_pool["totalCacheReadTokens"], 50_000);
    assert_eq!(agy_pool["totalOutputTokens"], 30_000);

    // Verify default quotaScope is per-session and rainScope is cli-window
    let init_cfg = &status["config"];
    assert_eq!(init_cfg["quotaScope"], "per-session");
    assert_eq!(init_cfg["rainScope"], "cli-window");

    // Human-readable status shows Scope & Rain
    let status_human = env.cmd(&["status", "--no-quota"]);
    assert!(status_human.status.success());
    let status_out = String::from_utf8_lossy(&status_human.stdout);
    assert!(status_out.contains("per-session"));
    assert!(status_out.contains("cli-window"));

    // Verify quota-meme daily --json exact schema & combined totals + lossless conversion
    let daily_out = env.cmd(&["daily", "--json"]);
    assert!(
        daily_out.status.success(),
        "daily --json failed: {}",
        String::from_utf8_lossy(&daily_out.stderr)
    );
    let daily: Value = serde_json::from_slice(&daily_out.stdout).expect("valid daily JSON");
    let obj = daily.as_object().expect("daily root object");
    for key in [
        "period",
        "granularity",
        "activeDays",
        "record",
        "conversion",
        "item",
        "currency",
        "vndRate",
        "history",
    ] {
        assert!(obj.contains_key(key), "Missing key '{key}' in daily --json");
    }
    assert_eq!(daily["granularity"], "month");
    assert_eq!(daily["period"].as_str().unwrap().len(), 7); // YYYY-MM default monthly
    let daily_spent = daily["record"]["totalSpentUSD"].as_f64().unwrap();
    assert!((daily_spent - expected_spent).abs() < 1e-9);
    assert_eq!(daily["record"]["totalTokens"], 380_000);

    let item_price = daily["item"]["priceUSD"].as_f64().unwrap();
    let exact_units = daily["conversion"]["exactUnits"].as_f64().unwrap();
    assert!((exact_units - (daily_spent / item_price)).abs() < 1e-9);

    // Verify daily day, summary alias, year monthlyBreakdown & summary-period config
    let day_json_out = env.cmd(&["daily", "day", "--json"]);
    assert!(day_json_out.status.success());
    let day_json: Value = serde_json::from_slice(&day_json_out.stdout).expect("valid day JSON");
    assert_eq!(day_json["granularity"], "day");

    let summary_alias_out = env.cmd(&["summary", "--json"]);
    assert!(summary_alias_out.status.success());
    let summary_alias: Value =
        serde_json::from_slice(&summary_alias_out.stdout).expect("valid summary alias JSON");
    assert_eq!(summary_alias["granularity"], "month");

    let year_json_out = env.cmd(&["daily", "year", "--json"]);
    assert!(year_json_out.status.success());
    let year_json: Value = serde_json::from_slice(&year_json_out.stdout).expect("valid year JSON");
    assert_eq!(year_json["granularity"], "year");
    assert_eq!(year_json["monthlyBreakdown"].as_array().unwrap().len(), 12);

    assert!(env.cmd(&["summary-period", "day"]).status.success());
    assert_eq!(env.status_json()["config"]["summaryPeriod"], "day");
    assert!(env.cmd(&["summary-period", "month"]).status.success());
    assert_eq!(env.status_json()["config"]["summaryPeriod"], "month");
    assert!(!env.cmd(&["summary-period", "invalid"]).status.success());

    // Verify daily month & year render GitHub-style Unicode heatmap
    let month_out = env.cmd(&["daily", "month"]);
    assert!(month_out.status.success());
    let month_str = String::from_utf8_lossy(&month_out.stdout);
    assert!(month_str.contains("· ░ ▒ ▓ █"));
    assert!(month_str.contains('█'));

    let year_out = env.cmd(&["daily", "year"]);
    assert!(year_out.status.success());
    let year_str = String::from_utf8_lossy(&year_out.stdout);
    assert!(year_str.contains("· ░ ▒ ▓ █"));
    assert!(year_str.contains('█'));

    // Verify quota-scope, rain-scope, daily-reset, daily-summary commands
    assert!(env
        .cmd(&["quota-scope", "per-cli"])
        .status
        .success());
    assert!(env
        .cmd(&["rain-scope", "everywhere"])
        .status
        .success());
    assert!(env.cmd(&["daily-reset", "off"]).status.success());
    assert!(env.cmd(&["daily-summary", "21:30"]).status.success());

    let cfg = &env.status_json()["config"];
    assert_eq!(cfg["quotaScope"], "per-cli");
    assert_eq!(cfg["rainScope"], "everywhere");
    assert_eq!(cfg["dailyResetOverlayAtMidnight"], false);
    assert_eq!(cfg["dailySummaryEnabled"], true);
    assert_eq!(cfg["dailySummaryHour"], 21);
    assert_eq!(cfg["dailySummaryMinute"], 30);

    // Human-readable status in per-cli mode shows CLI Pool line
    let status_per_cli = env.cmd(&["status", "--no-quota"]);
    assert!(status_per_cli.status.success());
    assert!(String::from_utf8_lossy(&status_per_cli.stdout).contains("antigravity-cli"));

    // rain-scope with no args prints current mode; switch back to cli-window & reject invalid
    let rs_show = env.cmd(&["rain-scope"]);
    assert!(rs_show.status.success());
    assert!(String::from_utf8_lossy(&rs_show.stdout).contains("everywhere"));
    assert!(env.cmd(&["rain-scope", "cli-window"]).status.success());
    assert_eq!(env.status_json()["config"]["rainScope"], "cli-window");
    assert!(!env.cmd(&["rain-scope", "invalid"]).status.success());

    // Toggle daily-summary off & reject invalid inputs
    assert!(env.cmd(&["daily-summary", "off"]).status.success());
    assert_eq!(
        env.status_json()["config"]["dailySummaryEnabled"],
        false
    );
    assert!(!env.cmd(&["daily-summary", "25:99"]).status.success());
    assert!(!env.cmd(&["quota-scope", "invalid"]).status.success());
}

#[test]
fn recalculate_command_reprices_state_and_preserves_cursors() {
    let env = TestEnv::new("recalculate");

    // Seed one turn via Stop hook
    let brain_dir = env.home.join("brain");
    let conv_id = "recalc-conv-1";
    let logs = brain_dir
        .join(conv_id)
        .join(".system_generated")
        .join("logs");
    fs::create_dir_all(&logs).unwrap();
    let transcript = logs.join("transcript.jsonl");
    fs::write(
        &transcript,
        concat!(
            r#"{"step_index": 1, "source": "MODEL", "status": "DONE", "model": "claude-opus-4-6", "input_tokens": 100000, "cache_write_tokens": 50000, "cache_read_tokens": 500000, "output_tokens": 20000, "created_at": "2026-12-07T01:00:00Z"}"#,
            "\n"
        ),
    )
    .unwrap();

    let payload = serde_json::json!({
        "hookEventName": "Stop",
        "conversationId": conv_id,
        "transcriptPath": transcript.to_string_lossy(),
        "modelName": "claude-opus-4-6"
    });
    assert!(env.cmd_stdin(&["hook"], &payload.to_string()).status.success());

    // Expected claude-opus-4.6 ($5 in, $6.25 cw, $0.5 cr, $25 out):
    // 100k*$5 ($0.5) + 50k*$6.25 ($0.3125) + 500k*$0.5 ($0.25) + 20k*$25 ($0.5) = $1.5625
    let before = env.status_json();
    let before_spent = before["state"]["totalSpentUSD"].as_f64().unwrap();
    assert!((before_spent - 1.5625).abs() < 1e-6, "got {before_spent}");

    // Switch item to mi-hao-hao ($0.20) and run recalculate --no-transcripts --json
    assert!(env.cmd(&["item", "mi-hao-hao"]).status.success());
    let rec_out = env.cmd(&["recalculate", "--no-transcripts", "--json"]);
    assert!(
        rec_out.status.success(),
        "recalculate failed: {}",
        String::from_utf8_lossy(&rec_out.stderr)
    );
    let rec_json: Value = serde_json::from_slice(&rec_out.stdout).expect("valid recalculate JSON");
    assert!(
        (rec_json["summary"]["newTotalSpentUSD"].as_f64().unwrap() - 1.5625).abs() < 1e-6
    );
    assert_eq!(rec_json["summary"]["itemCountAfter"], 9); // floor(1.5625 / 0.17) = 9
    assert_eq!(
        rec_json["state"]["cursors"][format!("antigravity-cli:{conv_id}")],
        serde_json::json!([1])
    );
    assert!((rec_json["state"]["totalInputCostUSD"].as_f64().unwrap() - 0.5).abs() < 1e-6);
    assert!((rec_json["state"]["totalCacheWriteCostUSD"].as_f64().unwrap() - 0.3125).abs() < 1e-6);
    assert!((rec_json["state"]["totalCacheReadCostUSD"].as_f64().unwrap() - 0.25).abs() < 1e-6);
    assert!((rec_json["state"]["totalOutputCostUSD"].as_f64().unwrap() - 0.5).abs() < 1e-6);
}

#[test]
fn english_locale_outputs_for_status_item_daily_and_recalculate() {
    let env = TestEnv::new("en_locale");
    assert!(env.cmd(&["lang", "en"]).status.success());

    let status_out = env.cmd(&["status", "--no-quota"]);
    assert!(status_out.status.success());
    let status_str = String::from_utf8_lossy(&status_out.stdout);
    assert!(status_str.contains("QUOTA MEMES"), "got: {status_str}");
    assert!(status_str.contains("Vietnamese Pho Bowl"), "got: {status_str}");
    assert!(status_str.contains("Summary:"), "got: {status_str}");
    assert!(status_str.contains("Display:"), "got: {status_str}");
    assert!(!status_str.contains("XƯỞNG QUOTA"), "got: {status_str}");

    let list_out = env.cmd(&["item", "list"]);
    assert!(list_out.status.success());
    let list_str = String::from_utf8_lossy(&list_out.stdout);
    assert!(list_str.contains("Vietnamese Pho Bowl"), "got: {list_str}");
    assert!(list_str.contains("Hao Hao Noodles"), "got: {list_str}");

    let switch_out = env.cmd(&["item", "Hao Hao Noodles"]);
    assert!(switch_out.status.success());
    let switch_str = String::from_utf8_lossy(&switch_out.stdout);
    assert!(
        switch_str.contains("Selected item: Hao Hao Noodles"),
        "got: {switch_str}"
    );
    assert_eq!(env.status_json()["config"]["selectedItemId"], "mi-hao-hao");

    let daily_out = env.cmd(&["daily", "today"]);
    assert!(daily_out.status.success());
    let daily_str = String::from_utf8_lossy(&daily_out.stdout);
    assert!(daily_str.contains("DAILY SUMMARY"), "got: {daily_str}");
    assert!(daily_str.contains("Hao Hao Noodles"), "got: {daily_str}");

    let rec_out = env.cmd(&["recalculate", "--no-transcripts", "--json"]);
    assert!(rec_out.status.success());
    let rec_json: Value = serde_json::from_slice(&rec_out.stdout).expect("valid recalculate JSON");
    assert_eq!(rec_json["summary"]["itemName"], "Hao Hao Noodles");
}

#[test]
fn close_behavior_and_quit_commands_work_in_english() {
    let env = TestEnv::new("close_quit");

    // Default is ask
    let get_out = env.cmd(&["close-behavior"]);
    assert!(get_out.status.success());
    let get_str = String::from_utf8_lossy(&get_out.stdout);
    assert!(get_str.contains("studioCloseBehavior = ask"), "got: {get_str}");

    // Switch to all
    let set_all = env.cmd(&["close-behavior", "all"]);
    assert!(set_all.status.success());
    assert_eq!(env.status_json()["config"]["studioCloseBehavior"], "all");

    // Switch to studio
    let set_studio = env.cmd(&["close-behavior", "studio"]);
    assert!(set_studio.status.success());
    assert_eq!(env.status_json()["config"]["studioCloseBehavior"], "studio");

    // Invalid value fails
    assert!(!env.cmd(&["close-behavior", "invalid"]).status.success());

    // quit writes studio-quit.signal and prints English confirmation
    let quit_out = env.cmd(&["quit"]);
    assert!(quit_out.status.success());
    let quit_str = String::from_utf8_lossy(&quit_out.stdout);
    assert!(quit_str.contains("Quota Memes stopped"), "got: {quit_str}");
    assert!(env.home.join("studio-quit.signal").is_file());
}
