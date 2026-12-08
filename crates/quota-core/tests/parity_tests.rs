use quota_core::accumulator::{accumulate_cost, compute_live_item_metrics};
use quota_core::adapters::antigravity::AntigravityAdapter;
use quota_core::adapters::claude_code::ClaudeCodeAdapter;
use quota_core::adapters::codex::CodexAdapter;
use quota_core::adapters::gemini_cli::GeminiCliAdapter;
use quota_core::adapters::ide_ext::IdeExtAdapter;
use quota_core::adapters::TranscriptAdapter;
use quota_core::daily::{
    aggregate_period, check_due_daily_summary, compute_daily_conversion, compute_heatmap_level,
    ensure_daily_rollover, load_daily_history, local_date_today, record_daily_delta,
};
use quota_core::data::{
    clone_snapshot_models, default_items, official_pricing_url, price_dictionary, snapshot_models,
};
use quota_core::hook_processor::{process_hook_event, ProcessHookDeps};
use quota_core::i18n::{item_name, tr};
use quota_core::ipc::{
    build_overlay_config_slice, send_overlay_event, IpcEndpoint, IpcServer,
};
use quota_core::model_mapper::resolve_cli_model_pricing;
use quota_core::models::*;
use quota_core::price_autofill::{suggest_price_autofill, AutofillInput};
use quota_core::price_registry::{
    apply_manual_price_override, apply_price_diffs, compute_price_diffs, discover_litellm_models,
    maybe_auto_sync_pricing_with_fetcher, normalize_models_dev_models, normalize_openrouter_models,
    parse_per_million_price, reset_model_price_override, sync_model_prices, ManualPricePatch,
    SyncOptions,
};
use quota_core::pricing_math::{
    calculate_cost_receipt, calculate_total_prompt_cost_usd, calculate_turn_cost_usd, format_money,
    usd_to_vnd,
};
use quota_core::sound_bundles::{
    create_custom_sound_bundle, is_built_in_bundle_id, normalize_audio_bundles,
    resolve_active_sound_bundle,
};
use quota_core::storage::{
    acquire_state_lock, create_default_plugin_config, get_active_catalog_item, get_data_dir,
    get_or_create_cli_pool, load_plugin_config, load_plugin_state, reset_session_state,
    reset_single_session_state, save_plugin_config, save_plugin_state, SessionBucketMeta,
};
use quota_core::usage_quota::{format_quota_summary_line, parse_agy_usage_json};
use quota_core::watcher::discover_candidates_for_home;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn make_temp_dir(prefix: &str) -> PathBuf {
    let n = TEMP_COUNTER.fetch_add(1, Ordering::SeqCst);
    let dir = std::env::temp_dir().join(format!(
        "quota-core-test-{}-{}-{}",
        prefix,
        std::process::id(),
        n
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn assert_close(a: f64, b: f64, tol: f64) {
    assert!(
        (a - b).abs() <= tol,
        "expected {} to be close to {} (tol {})",
        a,
        b,
        tol
    );
}

// ============================================================================
// 1. JSON Schema Parity Tests (*USD renames, UiScale, HookOutputPayload)
// ============================================================================

#[test]
fn json_schema_usd_renames_and_special_types() {
    let item = &default_items()[0];
    let item_json: Value = serde_json::to_value(item).unwrap();
    assert!(item_json.get("priceUSD").is_some());
    assert!(item_json.get("priceUsd").is_none());

    let receipt = CostReceipt {
        uncached_input_usd: 1.0,
        cache_write_usd: 2.0,
        cache_read_usd: 3.0,
        output_and_thinking_usd: 4.0,
        turn_cost_usd: 10.0,
        agentic_turns: 2.0,
        total_prompt_cost_usd: 20.0,
    };
    let r_json: Value = serde_json::to_value(&receipt).unwrap();
    for key in [
        "uncachedInputUSD",
        "cacheWriteUSD",
        "cacheReadUSD",
        "outputAndThinkingUSD",
        "turnCostUSD",
        "totalPromptCostUSD",
    ] {
        assert!(r_json.get(key).is_some(), "missing key {}", key);
    }

    let state = PluginState::default();
    let s_json: Value = serde_json::to_value(&state).unwrap();
    assert!(s_json.get("accumulatedUSD").is_some());
    assert!(s_json.get("totalSpentUSD").is_some());

    // UiScale serializes as JSON number 0.9 | 1.0 | 1.1 and parses integer 1
    assert_eq!(serde_json::to_string(&UiScale::Small).unwrap(), "0.9");
    assert_eq!(serde_json::to_string(&UiScale::Default).unwrap(), "1.0");
    assert_eq!(serde_json::to_string(&UiScale::Large).unwrap(), "1.1");
    assert_eq!(serde_json::from_str::<UiScale>("1").unwrap(), UiScale::Default);
    assert_eq!(serde_json::from_str::<UiScale>("0.9").unwrap(), UiScale::Small);
    assert_eq!(serde_json::from_str::<UiScale>("1.1").unwrap(), UiScale::Large);

    // HookOutputPayload serializes as {} when inject_steps is None
    let empty_hook = HookOutputPayload::default();
    assert_eq!(serde_json::to_string(&empty_hook).unwrap(), "{}");

    // AudioSettings omits customSounds / customSoundNames when None
    let audio = normalize_audio_bundles(&AudioSettings::default());
    let audio_json: Value = serde_json::to_value(&audio).unwrap();
    assert!(audio_json.get("customSounds").is_none());
    assert!(audio_json.get("customSoundNames").is_none());
}

// ============================================================================
// 2. Data & i18n Parity Tests
// ============================================================================

#[test]
fn data_catalogs_and_i18n_counts() {
    let items = default_items();
    assert_eq!(items.len(), 16);
    let categories: HashSet<_> = items.iter().map(|i| i.category).collect();
    assert_eq!(categories.len(), 4);
    assert!(categories.contains(&ItemCategory::Tech));
    assert!(categories.contains(&ItemCategory::Gaming));
    assert!(categories.contains(&ItemCategory::Lifestyle));
    assert!(categories.contains(&ItemCategory::Food));

    let price_of = |id: &str| items.iter().find(|i| i.id == id).unwrap().price_usd;
    assert_eq!(price_of("su-57"), 40_000_000.0);
    assert_eq!(price_of("t90m-tank"), 4_500_000.0);
    assert_eq!(price_of("brass-bullet"), 0.5);
    assert_eq!(price_of("rtx-5090"), 1_999.0);
    assert_eq!(price_of("ram-ddr5-16gb"), 199.0);
    assert_eq!(price_of("xbox-5"), 799.99);
    assert_eq!(price_of("mercedes-benz"), 63_900.0);
    assert_eq!(price_of("gta-6"), 79.99);
    assert_eq!(price_of("quan-huy"), 0.0192);
    assert_eq!(price_of("valorant-vp"), 0.0105);
    assert_eq!(price_of("robux"), 0.01);
    assert_eq!(price_of("primogem"), 0.0165);
    assert_eq!(price_of("vbucks"), 0.0112);
    assert_eq!(price_of("pubg-uc"), 0.0165);
    assert_eq!(price_of("pho-viet"), 1.92);
    assert_eq!(price_of("mi-hao-hao"), 0.17);

    assert_eq!(price_dictionary().len(), 15);
    let snaps = snapshot_models();
    assert_eq!(snaps.len(), 64);
    for m in &snaps {
        assert!(m.price_in > 0.0, "price_in > 0 for {}", m.id);
        assert!(m.price_out > 0.0, "price_out > 0 for {}", m.id);
        assert!(m.price_cache_read >= 0.0, "price_cache_read >= 0 for {}", m.id);
        assert!(m.price_cache_write >= 0.0, "price_cache_write >= 0 for {}", m.id);
        assert!(!m.official_pricing_url.is_empty(), "official_pricing_url for {}", m.id);
    }

    assert!(official_pricing_url(ProviderName::Anthropic).contains("anthropic.com"));
    assert!(official_pricing_url(ProviderName::OpenAI).contains("openai.com"));
    assert!(official_pricing_url(ProviderName::Google).contains("ai.google.dev"));
    assert!(official_pricing_url(ProviderName::DeepSeek).contains("deepseek.com"));
    assert!(official_pricing_url(ProviderName::Xai).contains("x.ai"));

    for item in &items {
        assert!(!item_name(LanguageCode::Vi, &item.id, None).is_empty());
        assert!(!item_name(LanguageCode::En, &item.id, None).is_empty());
    }
    assert_eq!(item_name(LanguageCode::Vi, "pho-viet", None), "Bát Phở Việt Nam");
    assert_eq!(item_name(LanguageCode::En, "pho-viet", None), "Vietnamese Pho Bowl");
    assert_eq!(item_name(LanguageCode::Vi, "valorant-vp", None), "Valorant VP");
    assert_eq!(item_name(LanguageCode::En, "valorant-vp", None), "Valorant VP");
    assert_eq!(tr(LanguageCode::Vi, "popup_title"), "XƯỞNG QUOTA · CÀI ĐẶT NHANH");
    assert_eq!(tr(LanguageCode::En, "popup_title"), "QUOTA MEMES · QUICK CONTROLS");
}

// ============================================================================
// 3. Accumulator Parity Tests (from accumulator.test.ts)
// ============================================================================

#[test]
fn accumulator_float_boundaries_and_lossless_metrics() {
    let mut acc = 0.0;
    let mut total_spawned = 0;
    for _ in 0..10 {
        let res = accumulate_cost(acc, 0.01, 0.1);
        total_spawned += res.spawn_count;
        acc = res.next_remainder;
    }
    assert_eq!(total_spawned, 1);
    assert_eq!(acc, 0.0);

    let exact_boundary = accumulate_cost(0.1, 0.2, 0.3);
    assert_eq!(exact_boundary.spawn_count, 1);
    assert_eq!(exact_boundary.next_remainder, 0.0);
    assert_eq!(exact_boundary.fill_ratio, 0.0);

    let multi_boundary = accumulate_cost(0.15, 0.15, 0.1);
    assert_eq!(multi_boundary.spawn_count, 3);
    assert_eq!(multi_boundary.next_remainder, 0.0);

    let huge = accumulate_cost(0.0, 247.5, 1.5);
    assert_eq!(huge.spawn_count, 165);
    assert_eq!(huge.next_remainder, 0.0);

    let partial = accumulate_cost(3.0, 12.345, 4.99);
    assert_eq!(partial.spawn_count, 3);
    assert_close(partial.next_remainder, 0.375, 1e-6);
    assert_close(partial.fill_ratio, 0.375 / 4.99, 1e-6);

    let rollover = accumulate_cost(0.0, 0.9999999, 1.0);
    assert_eq!(rollover.spawn_count, 1);
    assert_eq!(rollover.next_remainder, 0.0);
    assert_eq!(rollover.fill_ratio, 0.0);

    let neg = accumulate_cost(-5.0, -2.0, 1.5);
    assert_eq!(neg.total, 0.0);
    assert_eq!(neg.spawn_count, 0);
    assert_eq!(neg.next_remainder, 0.0);
    assert_eq!(neg.fill_ratio, 0.0);

    let invalid_price = accumulate_cost(0.0, 0.05, 0.0);
    assert_eq!(invalid_price.spawn_count, 5);

    // Lossless live conversion
    let spent = 17.3;
    let on_rr = compute_live_item_metrics(spent, 1.0);
    assert_eq!(on_rr.count, 17);
    assert_close(on_rr.remainder_usd, 0.3, 1e-6);

    let on_haohao = compute_live_item_metrics(spent, 0.2);
    assert_eq!(on_haohao.count, 86);
    assert_close(on_haohao.fill_ratio, 0.5, 1e-4);

    let on_rtx = compute_live_item_metrics(spent, 1999.0);
    assert_eq!(on_rtx.count, 0);
    assert_close(on_rtx.fill_ratio, 17.3 / 1999.0, 1e-5);

    let back_to_rr = compute_live_item_metrics(spent, 1.0);
    assert_eq!(back_to_rr.count, 17);
    assert_close(back_to_rr.fill_ratio, 0.3, 1e-5);
}

// ============================================================================
// 4. Pricing Math Parity Tests (from pricingMath.test.ts)
// ============================================================================

#[test]
fn pricing_math_cost_receipt_and_formatting() {
    let models = snapshot_models();
    let claude_sonnet = models.iter().find(|m| m.id == "claude-sonnet-4").unwrap();
    let usage = TokenUsageInput {
        uncached_input_tokens: 20_000.0,
        cache_write_tokens: 10_000.0,
        cache_read_tokens: 100_000.0,
        output_tokens: 2_000.0,
        thinking_tokens: 3_000.0,
        agentic_turns: 4.0,
    };

    let receipt = calculate_cost_receipt(&usage, claude_sonnet);
    assert_close(receipt.uncached_input_usd, 0.06, 1e-8);
    assert_close(receipt.cache_write_usd, 0.0375, 1e-8);
    assert_close(receipt.cache_read_usd, 0.03, 1e-8);
    assert_close(receipt.output_and_thinking_usd, 0.075, 1e-8);
    assert_close(receipt.turn_cost_usd, 0.2025, 1e-8);
    assert_close(receipt.total_prompt_cost_usd, 0.81, 1e-8);
    assert_close(calculate_turn_cost_usd(&usage, claude_sonnet), 0.2025, 1e-8);
    assert_close(
        calculate_total_prompt_cost_usd(&usage, claude_sonnet),
        0.81,
        1e-8,
    );

    assert_eq!(usd_to_vnd(2.0, DEFAULT_VND_RATE), 52_100.0);
    assert_eq!(format_money(1.5, CurrencyCode::USD, DEFAULT_VND_RATE), "$1.50");
    assert_eq!(
        format_money(0.0042, CurrencyCode::USD, DEFAULT_VND_RATE),
        "$0.0042"
    );
    assert_eq!(format_money(0.01, CurrencyCode::USD, DEFAULT_VND_RATE), "$0.01");
    assert_eq!(format_money(0.05, CurrencyCode::USD, DEFAULT_VND_RATE), "$0.05");
    assert_eq!(format_money(0.1, CurrencyCode::USD, DEFAULT_VND_RATE), "$0.10");
    assert_eq!(
        format_money(0.0105, CurrencyCode::USD, DEFAULT_VND_RATE),
        "$0.0105"
    );
    assert_eq!(
        format_money(0.0112, CurrencyCode::USD, DEFAULT_VND_RATE),
        "$0.0112"
    );
    assert_eq!(
        format_money(0.0125, CurrencyCode::USD, DEFAULT_VND_RATE),
        "$0.0125"
    );
    assert_eq!(
        format_money(0.0165, CurrencyCode::USD, DEFAULT_VND_RATE),
        "$0.0165"
    );
    assert_eq!(
        format_money(0.0196, CurrencyCode::USD, DEFAULT_VND_RATE),
        "$0.0196"
    );
    assert_eq!(format_money(1.0, CurrencyCode::VND, 25_450.0), "25.450₫");
    assert_eq!(format_money(0.0196, CurrencyCode::VND, 25_450.0), "499₫");
    assert_eq!(format_money(0.0165, CurrencyCode::VND, 25_450.0), "420₫");
    assert_eq!(format_money(0.0, CurrencyCode::USD, DEFAULT_VND_RATE), "$0.00");
    assert_eq!(format_money(0.0, CurrencyCode::VND, DEFAULT_VND_RATE), "0₫");
}

// ============================================================================
// 5. Model Mapper Parity Tests (from cliModelMapper.test.ts)
// ============================================================================

#[test]
fn model_mapper_4_tier_resolution() {
    let models = snapshot_models();
    let empty_overrides = BTreeMap::new();

    let neon = resolve_cli_model_pricing("gemini-4-neon-xhigh", &models, &empty_overrides);
    assert_eq!(neon.match_type, ModelMatchType::FamilyMapped);
    assert_eq!(neon.matched_model_id, "gemini-4-neon");
    assert!(neon.provenance_label.contains("Ước tính ánh xạ"));

    let orch = resolve_cli_model_pricing("gemini-pro-orchestrator-neon", &models, &empty_overrides);
    assert_eq!(orch.match_type, ModelMatchType::FamilyMapped);
    assert_eq!(orch.matched_model_id, "gemini-4-neon");

    let carbon = resolve_cli_model_pricing("gemini-4-carbon-medium", &models, &empty_overrides);
    assert_eq!(carbon.match_type, ModelMatchType::FamilyMapped);
    assert_eq!(carbon.matched_model_id, "gemini-4-carbon");

    let hydrogen = resolve_cli_model_pricing("gemini-4-hydrogen-low", &models, &empty_overrides);
    assert_eq!(hydrogen.match_type, ModelMatchType::FamilyMapped);
    assert_eq!(hydrogen.matched_model_id, "gemini-4-hydrogen");

    let opus = resolve_cli_model_pricing("claude-opus-5-5-high", &models, &empty_overrides);
    assert_eq!(opus.match_type, ModelMatchType::FamilyMapped);
    assert_eq!(opus.matched_model_id, "claude-opus-5.5");

    let sonnet = resolve_cli_model_pricing("claude-sonnet-5-5-medium", &models, &empty_overrides);
    assert_eq!(sonnet.match_type, ModelMatchType::FamilyMapped);
    assert_eq!(sonnet.matched_model_id, "claude-sonnet-5.5");

    let exact = resolve_cli_model_pricing("anthropic/claude-sonnet-4", &models, &empty_overrides);
    assert_eq!(exact.match_type, ModelMatchType::Exact);
    assert_eq!(exact.matched_model_id, "claude-sonnet-4");
    assert_eq!(exact.provenance_label, "Snapshot Chuẩn");

    let mut overrides = BTreeMap::new();
    overrides.insert(
        "gemini-4-neon-xhigh".to_string(),
        ModelRateOverride {
            price_in: 4.5,
            price_cache_write: 4.5,
            price_cache_read: 0.45,
            price_out: 18.0,
            name: None,
            updated_at: None,
        },
    );
    let custom = resolve_cli_model_pricing("gemini-4-neon-xhigh", &models, &overrides);
    assert_eq!(custom.match_type, ModelMatchType::CustomOverride);
    assert_eq!(custom.pricing.price_in, 4.5);
    assert_eq!(custom.pricing.price_out, 18.0);
    assert_eq!(custom.provenance_label, "Tùy chỉnh");

    let fallback = resolve_cli_model_pricing("mystery-model-99", &models, &empty_overrides);
    assert_eq!(fallback.match_type, ModelMatchType::Fallback);
    assert_eq!(fallback.provenance_label, "Mặc định tạm tính");
    assert!(fallback.pricing.price_in > 0.0);
}

// ============================================================================
// 6. Price Registry Parity Tests (from priceRegistry.test.ts)
// ============================================================================

#[test]
fn price_registry_parsers_diffs_and_auto_fallback() {
    assert_eq!(parse_per_million_price(Some(&json!("0.000003"))), Some(3.0));
    assert_eq!(parse_per_million_price(Some(&json!("0.000015"))), Some(15.0));
    assert_eq!(parse_per_million_price(Some(&json!("0"))), Some(0.0));
    assert_eq!(parse_per_million_price(Some(&json!("-1"))), None);
    assert_eq!(parse_per_million_price(Some(&json!(""))), None);
    assert_eq!(parse_per_million_price(None), None);
    assert_eq!(parse_per_million_price(Some(&json!("NaN"))), None);

    // OpenRouter preserves cache pricing when omitted
    let base = clone_snapshot_models();
    let claude_before = base.iter().find(|m| m.id == "claude-sonnet-4").unwrap();
    let normalized = normalize_openrouter_models(
        &json!({
            "data": [{
                "id": "anthropic/claude-sonnet-4",
                "context_length": 200_000,
                "pricing": { "prompt": "0.0000035", "completion": "0.000016" }
            }]
        }),
        &base,
        "2026-06-01T00:00:00.000Z",
    );
    let claude_after = normalized.iter().find(|m| m.id == "claude-sonnet-4").unwrap();
    assert_eq!(claude_after.price_in, 3.5);
    assert_eq!(claude_after.price_out, 16.0);
    assert_eq!(claude_after.price_cache_read, claude_before.price_cache_read);
    assert_eq!(claude_after.price_cache_write, claude_before.price_cache_write);
    assert_eq!(claude_after.source, PriceSource::OpenRouter);

    // Locked, offline, diffs, apply, reset
    let overridden: Vec<ModelPricing> = base
        .iter()
        .map(|m| {
            if m.id == "gpt-4o" {
                apply_manual_price_override(
                    m,
                    &ManualPricePatch {
                        price_in: Some(9.99),
                        ..Default::default()
                    },
                )
            } else {
                m.clone()
            }
        })
        .collect();

    let call_count = RefCell::new(0usize);
    let mock_fetch = |_url: &str, _timeout: u64| -> Result<Value, String> {
        *call_count.borrow_mut() += 1;
        Ok(json!({
            "data": [
                { "id": "anthropic/claude-sonnet-4", "pricing": { "prompt": "0.000004", "completion": "0.000018" } },
                { "id": "openai/gpt-4o", "pricing": { "prompt": "0.000001", "completion": "0.000005" } }
            ]
        }))
    };

    // Offline check first
    let offline_res = sync_model_prices(
        &overridden,
        &SyncOptions {
            offline_only: true,
            fetcher: Some(&mock_fetch),
            ..Default::default()
        },
    );
    assert_eq!(offline_res.status, PricingSyncStatus::Locked);
    assert_eq!(offline_res.error_message.as_deref(), Some("offline-manual-mode"));
    assert_eq!(*call_count.borrow(), 0);

    // Locked check
    let locked_res = sync_model_prices(
        &overridden,
        &SyncOptions {
            locked: true,
            fetcher: Some(&mock_fetch),
            ..Default::default()
        },
    );
    assert_eq!(locked_res.status, PricingSyncStatus::Locked);
    assert!(locked_res.diffs.is_empty());
    assert_eq!(*call_count.borrow(), 0);

    // Unlocked sync reports diffs without mutating
    let sync_res = sync_model_prices(
        &overridden,
        &SyncOptions {
            locked: false,
            now_iso: Some("2026-06-01T12:00:00.000Z".to_string()),
            fetcher: Some(&mock_fetch),
            ..Default::default()
        },
    );
    assert_eq!(sync_res.status, PricingSyncStatus::Synced);
    assert_eq!(sync_res.diffs.len(), 1);
    assert_eq!(sync_res.diffs[0].model_id, "claude-sonnet-4");
    assert_eq!(sync_res.diffs[0].old_pricing.price_in, 3.0);
    assert_eq!(sync_res.diffs[0].new_pricing.price_in, 4.0);
    assert_eq!(
        sync_res.models.iter().find(|m| m.id == "claude-sonnet-4").unwrap().price_in,
        3.0
    );

    let applied = apply_price_diffs(&sync_res.models, &sync_res.diffs, None, None);
    assert_eq!(applied.iter().find(|m| m.id == "claude-sonnet-4").unwrap().price_in, 4.0);
    assert_eq!(applied.iter().find(|m| m.id == "gpt-4o").unwrap().price_in, 9.99);
    assert_eq!(
        applied.iter().find(|m| m.id == "gpt-4o").unwrap().is_custom_override,
        Some(true)
    );

    let reset = reset_model_price_override("gpt-4o", &snapshot_models(), &applied);
    let gpt = reset.iter().find(|m| m.id == "gpt-4o").unwrap();
    assert_eq!(gpt.is_custom_override, Some(false));
    assert_eq!(gpt.price_in, 2.5);
    assert_eq!(gpt.source, PriceSource::LiteLlmSnapshot);

    // models.dev discovery + noise filtering
    let (md_models, md_added) = normalize_models_dev_models(
        &json!({
            "anthropic": {
                "models": {
                    "claude-future-6": {
                        "name": "Claude Future 6",
                        "release_date": "2026-12-01",
                        "cost": { "input": 6, "output": 30, "cache_read": 0.3, "cache_write": 7.5 },
                        "limit": { "context": 2_000_000 }
                    },
                    "claude-future-6-preview": {
                        "name": "Noise Preview",
                        "release_date": "2026-12-05",
                        "cost": { "input": 6, "output": 30 }
                    }
                }
            }
        }),
        &base,
        "2026-12-06T00:00:00.000Z",
        true,
    );
    assert!(md_added.iter().any(|m| m.id == "claude-future-6"));
    assert!(!md_added.iter().any(|m| m.id.contains("preview")));
    let disc = md_models.iter().find(|m| m.id == "claude-future-6").unwrap();
    assert_eq!(disc.price_in, 6.0);
    assert_eq!(disc.price_out, 30.0);
    assert_eq!(disc.source, PriceSource::ModelsDev);

    // LiteLLM regional prefix filter
    let (_ll_models, ll_added) = discover_litellm_models(
        &json!({
            "us.anthropic.claude-opus-9": { "input_cost_per_token": 0.00001, "output_cost_per_token": 0.00005 },
            "gpt-6.5-nova": {
                "litellm_provider": "openai",
                "input_cost_per_token": 0.000003,
                "output_cost_per_token": 0.000015,
                "cache_read_input_token_cost": 0.0000003,
                "max_input_tokens": 1_000_000
            }
        }),
        &base,
        "2026-12-06T00:00:00.000Z",
    );
    assert!(ll_added.iter().any(|m| m.id == "gpt-6.5-nova"));
    assert!(!ll_added.iter().any(|m| m.id.contains("us.")));

    // Auto fallback: models.dev fails -> OpenRouter succeeds
    let auto_calls = RefCell::new(0usize);
    let mock_auto = |url: &str, _t: u64| -> Result<Value, String> {
        *auto_calls.borrow_mut() += 1;
        if url.contains("models.dev") {
            return Err("models.dev temporarily down".to_string());
        }
        Ok(json!({
            "data": [{
                "id": "openai/gpt-6.9-ultra",
                "name": "OpenAI: GPT-6.9 Ultra",
                "created": 1796000000,
                "context_length": 1_050_000,
                "pricing": { "prompt": "0.000009", "completion": "0.000045" }
            }]
        }))
    };
    let auto_res = sync_model_prices(
        &base,
        &SyncOptions {
            locked: false,
            source: PricingRegistryId::Auto,
            discover_new: true,
            apply_immediately: true,
            fetcher: Some(&mock_auto),
            ..Default::default()
        },
    );
    assert_eq!(*auto_calls.borrow(), 2);
    assert_eq!(auto_res.status, PricingSyncStatus::Synced);
    assert_eq!(auto_res.source_used, Some(PriceSource::OpenRouter));
    assert!(auto_res.added_models.iter().any(|m| m.id == "gpt-6.9-ultra"));
    assert!(auto_res.models.iter().any(|m| m.id == "gpt-6.9-ultra"));

    // computePriceDiffs excludes custom overrides directly
    let cur_custom: Vec<_> = clone_snapshot_models()
        .into_iter()
        .map(|m| {
            if m.id == "gemini-2.5-pro" {
                apply_manual_price_override(
                    &m,
                    &ManualPricePatch {
                        price_in: Some(99.0),
                        ..Default::default()
                    },
                )
            } else {
                m
            }
        })
        .collect();
    let cand: Vec<_> = clone_snapshot_models()
        .into_iter()
        .map(|mut m| {
            if m.id == "gemini-2.5-pro" {
                m.price_in = 2.0;
            }
            m
        })
        .collect();
    assert!(compute_price_diffs(&cur_custom, &cand).is_empty());
}

// ============================================================================
// 7. Price Autofill Parity Tests (from priceAutofill.test.ts)
// ============================================================================

#[test]
fn price_autofill_3_tiers() {
    let usd_dollar = suggest_price_autofill(&AutofillInput {
        file_name: Some("keycap-artisan-$19.99.png"),
        ..Default::default()
    });
    assert_eq!(usd_dollar.primary_price_usd, Some(19.99));
    assert!(usd_dollar.suggested_name.to_lowercase().contains("keycap artisan"));

    let usd_suffix = suggest_price_autofill(&AutofillInput {
        text: Some("Mechanical switch 15usd"),
        ..Default::default()
    });
    assert_eq!(usd_suffix.primary_price_usd, Some(15.0));

    let vnd_k = suggest_price_autofill(&AutofillInput {
        url: Some("https://shop.example/chuot-logitech-250k"),
        vnd_rate: Some(25_000.0),
        ..Default::default()
    });
    assert_eq!(vnd_k.primary_price_usd, Some(10.0));

    let vnd_dong = suggest_price_autofill(&AutofillInput {
        text: Some("Tai nghe Sony 450.000đ"),
        vnd_rate: Some(25_000.0),
        ..Default::default()
    });
    assert_eq!(vnd_dong.primary_price_usd, Some(18.0));

    let vnd_trieu = suggest_price_autofill(&AutofillInput {
        text: Some("Màn hình 1,5 triệu"),
        vnd_rate: Some(25_000.0),
        ..Default::default()
    });
    assert_eq!(vnd_trieu.primary_price_usd, Some(60.0));

    let vnd_tr = suggest_price_autofill(&AutofillInput {
        text: Some("SSD 1.8tr"),
        vnd_rate: Some(25_000.0),
        ..Default::default()
    });
    assert_eq!(vnd_tr.primary_price_usd, Some(72.0));

    let dict_tra_sua = suggest_price_autofill(&AutofillInput {
        text: Some("Ly trà sữa trân châu"),
        vnd_rate: Some(25_000.0),
        ..Default::default()
    });
    assert_close(dict_tra_sua.primary_price_usd.unwrap(), 2.2, 0.01);
    assert!(dict_tra_sua
        .chips
        .iter()
        .any(|c| c.source == PriceChipSource::Dictionary));

    let dict_ssd = suggest_price_autofill(&AutofillInput {
        file_name: Some("o-cung-ssd-samsung.jpg"),
        vnd_rate: Some(25_000.0),
        ..Default::default()
    });
    assert!(dict_ssd
        .chips
        .iter()
        .any(|c| c.source == PriceChipSource::Dictionary));
    assert_close(dict_ssd.primary_price_usd.unwrap(), 38.0, 0.01);

    let multi = suggest_price_autofill(&AutofillInput {
        text: Some("Combo 12.50 hoac 29.99 hoac 12.50"),
        ..Default::default()
    });
    let multi_chips: Vec<_> = multi
        .chips
        .iter()
        .filter(|c| c.source == PriceChipSource::MultiNumber)
        .collect();
    assert_eq!(multi_chips.len(), 2);
    assert_eq!(multi_chips[0].price_usd, 12.5);
    assert_eq!(multi_chips[1].price_usd, 29.99);

    let empty = suggest_price_autofill(&AutofillInput::default());
    assert_eq!(empty.suggested_name, "");
    assert_eq!(empty.primary_price_usd, None);
    assert!(empty.chips.is_empty());
}

// ============================================================================
// 8. Sound Bundles Migration Tests
// ============================================================================

#[test]
fn sound_bundles_legacy_migration_without_cross_bundle_bleed() {
    assert!(is_built_in_bundle_id("water"));
    assert!(!is_built_in_bundle_id("custom-pack-1234"));

    let sample_wav = std::env::temp_dir()
        .join("boing.wav")
        .to_string_lossy()
        .into_owned();
    let mut legacy_sounds = BTreeMap::new();
    legacy_sounds.insert(SoundChannel::Bounce, sample_wav.clone());
    let mut legacy_names = BTreeMap::new();
    legacy_names.insert(SoundChannel::Bounce, "boing.wav".to_string());

    let legacy_audio = AudioSettings {
        timbre: AudioTimbre::Arcade8Bit,
        custom_sounds: Some(legacy_sounds),
        custom_sound_names: Some(legacy_names),
        ..Default::default()
    };

    let normalized = normalize_audio_bundles(&legacy_audio);
    assert_eq!(normalized.active_bundle_id.as_deref(), Some("arcade-8bit"));
    assert!(normalized.custom_sounds.is_none());
    let bundles = normalized.sound_bundles.as_ref().unwrap();
    assert_eq!(
        bundles["arcade-8bit"].custom_files.get(&SoundChannel::Bounce).map(|s| s.as_str()),
        Some(sample_wav.as_str())
    );
    // Must NOT bleed into water bundle
    assert!(bundles["water"].custom_files.is_empty());

    let active = resolve_active_sound_bundle(&normalized);
    assert_eq!(active.id, "arcade-8bit");

    let custom = create_custom_sound_bundle("Gói Mèo Kêu!", SoundBundleFallback::Silent);
    assert!(custom.id.starts_with("custom-goi-meo-keu-"));
    assert!(custom.is_custom);
}

// ============================================================================
// 9. All 5 Transcript Adapters + Usage Quota Parity Tests (cliAdapters.test.ts)
// ============================================================================

#[test]
fn all_five_transcript_adapters_and_quota_parser() {
    // 1. Antigravity: CANCELED included, cursor dedup, terminal turn detection, subagent BFS
    let root = make_temp_dir("adapters");
    let conv_id = "11111111-1111-1111-1111-111111111111";
    let log_dir = root.join(conv_id).join(".system_generated").join("logs");
    fs::create_dir_all(&log_dir).unwrap();
    let transcript_path = log_dir.join("transcript.jsonl");
    let lines = [
        json!({"step_index": 0, "source": "USER_EXPLICIT", "type": "USER_INPUT", "status": "DONE", "content": "hi"}).to_string(),
        json!({"step_index": 1, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "CANCELED", "model": "gemini-4-neon-xhigh", "input_tokens": 2000, "cache_read_tokens": 10000, "output_tokens": 300}).to_string(),
        json!({"step_index": 2, "source": "MODEL", "type": "GENERIC", "status": "DONE", "content": "tool output"}).to_string(),
        json!({"step_index": 3, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE", "model": "gemini-4-neon-xhigh", "input_tokens": 2500, "cache_read_tokens": 22000, "output_tokens": 800, "tool_calls": [{"name": "run_command"}]}).to_string(),
    ];
    fs::write(&transcript_path, format!("{}\n", lines.join("\n"))).unwrap();

    let agy = AntigravityAdapter;
    let first = agy.read_turn_deltas(
        &AdapterContext {
            conversation_id: conv_id.to_string(),
            transcript_path: transcript_path.to_string_lossy().into_owned(),
            model_name: None,
            include_subagents: true,
            cursor_prefix: None,
        },
        &BTreeMap::new(),
    );
    assert_eq!(first.deltas.len(), 2);
    assert_eq!(first.deltas[0].uncached_input_tokens, 2000);
    assert_eq!(first.deltas[0].cache_read_tokens, 10000);
    assert_eq!(first.deltas[1].uncached_input_tokens, 2500);
    assert_eq!(first.deltas[1].cache_read_tokens, 22000);
    assert!(!first.is_terminal_turn);

    // Append terminal step
    let mut existing = fs::read_to_string(&transcript_path).unwrap();
    existing.push_str(&format!(
        "{}\n",
        json!({"step_index": 5, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE", "model": "gemini-4-neon-xhigh", "input_tokens": 1000, "cache_read_tokens": 25000, "output_tokens": 400})
    ));
    fs::write(&transcript_path, existing).unwrap();

    let second = agy.read_turn_deltas(
        &AdapterContext {
            conversation_id: conv_id.to_string(),
            transcript_path: transcript_path.to_string_lossy().into_owned(),
            model_name: None,
            include_subagents: true,
            cursor_prefix: None,
        },
        &first.updated_cursors,
    );
    assert_eq!(second.deltas.len(), 1);
    assert_eq!(second.deltas[0].step_index, 5);
    assert!(second.is_terminal_turn);

    // Subagent rollup
    let main_id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    let sub_id = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    let main_path = root.join(main_id).join(".system_generated").join("logs").join("transcript.jsonl");
    let sub_path = root.join(sub_id).join(".system_generated").join("logs").join("transcript.jsonl");
    fs::create_dir_all(main_path.parent().unwrap()).unwrap();
    fs::create_dir_all(sub_path.parent().unwrap()).unwrap();
    let sub_content = format!(
        "Created the following subagent:\n{{\n  \"conversationId\": \"{}\",\n  \"logAbsoluteUri\": \"file://{}\"\n}}",
        sub_id,
        sub_path.to_string_lossy()
    );
    fs::write(
        &main_path,
        format!(
            "{}\n{}\n",
            json!({"step_index": 1, "source": "MODEL", "status": "DONE", "model": "gemini-4-neon-xhigh", "input_tokens": 3000, "cache_read_tokens": 0, "output_tokens": 500, "tool_calls": [{"name": "invoke_subagent"}]}),
            json!({"step_index": 2, "source": "MODEL", "type": "GENERIC", "status": "DONE", "content": sub_content})
        ),
    ).unwrap();
    fs::write(
        &sub_path,
        format!(
            "{}\n",
            json!({"step_index": 1, "source": "MODEL", "status": "DONE", "model": "gemini-4-carbon-medium", "input_tokens": 4000, "cache_read_tokens": 1000, "output_tokens": 600})
        ),
    ).unwrap();
    let sub_res = agy.read_turn_deltas(
        &AdapterContext {
            conversation_id: main_id.to_string(),
            transcript_path: main_path.to_string_lossy().into_owned(),
            model_name: None,
            include_subagents: true,
            cursor_prefix: None,
        },
        &BTreeMap::new(),
    );
    assert_eq!(sub_res.subagent_ids, vec![sub_id.to_string()]);
    assert_eq!(sub_res.deltas.len(), 2);
    assert_eq!(sub_res.deltas.iter().filter(|d| d.is_subagent).count(), 1);
    assert_eq!(
        sub_res.deltas.iter().find(|d| d.is_subagent).unwrap().uncached_input_tokens,
        4000
    );

    // 2. Claude Code
    let claude_dir = root.join(".claude").join("projects").join("demo");
    fs::create_dir_all(&claude_dir).unwrap();
    let claude_file = claude_dir.join("session.jsonl");
    fs::write(
        &claude_file,
        format!(
            "{}\n",
            json!({
                "type": "assistant",
                "timestamp": "2026-12-06T00:00:00Z",
                "message": {
                    "role": "assistant",
                    "model": "claude-sonnet-4",
                    "stop_reason": "end_turn",
                    "usage": {
                        "input_tokens": 1200,
                        "cache_creation_input_tokens": 5000,
                        "cache_read_input_tokens": 30000,
                        "output_tokens": 900
                    }
                }
            })
        ),
    ).unwrap();
    let claude = ClaudeCodeAdapter;
    let c_ctx = AdapterContext {
        conversation_id: "c1".to_string(),
        transcript_path: claude_file.to_string_lossy().into_owned(),
        model_name: None,
        include_subagents: true,
        cursor_prefix: None,
    };
    assert!(claude.can_handle(&c_ctx));
    let c_res = claude.read_turn_deltas(&c_ctx, &BTreeMap::new());
    assert_eq!(c_res.deltas.len(), 1);
    assert_eq!(c_res.deltas[0].cache_write_tokens, 5000);
    assert_eq!(c_res.deltas[0].cache_read_tokens, 30000);
    assert!(c_res.is_terminal_turn);

    // 3. Codex CLI
    let codex_dir = root.join(".codex").join("sessions");
    fs::create_dir_all(&codex_dir).unwrap();
    let codex_file = codex_dir.join("rollout-1.jsonl");
    fs::write(
        &codex_file,
        format!(
            "{}\n{}\n",
            json!({"type": "session_meta", "payload": {"model": "gpt-4.1"}}),
            json!({
                "type": "event_msg",
                "timestamp": "2026-12-06T00:00:00Z",
                "payload": {
                    "type": "token_count",
                    "info": {
                        "last_token_usage": {
                            "input_tokens": 10000,
                            "cached_input_tokens": 6000,
                            "output_tokens": 500,
                            "reasoning_output_tokens": 200
                        }
                    }
                }
            })
        ),
    ).unwrap();
    let codex = CodexAdapter;
    let cx_ctx = AdapterContext {
        conversation_id: "cx1".to_string(),
        transcript_path: codex_file.to_string_lossy().into_owned(),
        model_name: None,
        include_subagents: true,
        cursor_prefix: None,
    };
    assert!(codex.can_handle(&cx_ctx));
    let cx1 = codex.read_turn_deltas(&cx_ctx, &BTreeMap::new());
    assert_eq!(cx1.deltas.len(), 1);
    assert_eq!(cx1.deltas[0].uncached_input_tokens, 4000);
    assert_eq!(cx1.deltas[0].cache_read_tokens, 6000);
    assert_eq!(cx1.deltas[0].thinking_tokens, 200);
    let cx2 = codex.read_turn_deltas(&cx_ctx, &cx1.updated_cursors);
    assert!(cx2.deltas.is_empty());

    // 4. Gemini CLI
    let gem_dir = root.join(".gemini").join("tmp").join("proj").join("chats");
    fs::create_dir_all(&gem_dir).unwrap();
    let gem_file = gem_dir.join("session-1.json");
    fs::write(
        &gem_file,
        json!({
            "sessionId": "g1",
            "messages": [
                {"type": "user", "text": "hello"},
                {"type": "gemini", "model": "gemini-2.5-pro", "tokens": {"input": 8000, "cached": 3000, "output": 450, "thoughts": 150}}
            ]
        }).to_string(),
    ).unwrap();
    let gem = GeminiCliAdapter;
    let g_ctx = AdapterContext {
        conversation_id: "g1".to_string(),
        transcript_path: gem_file.to_string_lossy().into_owned(),
        model_name: None,
        include_subagents: true,
        cursor_prefix: None,
    };
    assert!(gem.can_handle(&g_ctx));
    let g_res = gem.read_turn_deltas(&g_ctx, &BTreeMap::new());
    assert_eq!(g_res.deltas.len(), 1);
    assert_eq!(g_res.deltas[0].uncached_input_tokens, 5000);
    assert_eq!(g_res.deltas[0].cache_read_tokens, 3000);
    assert_eq!(g_res.deltas[0].thinking_tokens, 150);

    // 5. IDE Ext (including zero-token-before-seenSet behavior!)
    let ide_dir = root.join("saoudrizwan.claude-dev").join("tasks").join("t1");
    fs::create_dir_all(&ide_dir).unwrap();
    let ide_file = ide_dir.join("ui_messages.json");
    // First write with 0 tokens (in-progress request)
    fs::write(
        &ide_file,
        json!([{
            "ts": 1733443200000_i64,
            "type": "say",
            "say": "api_req_started",
            "text": json!({"tokensIn": 0, "tokensOut": 0, "model": "claude-sonnet-4"}).to_string()
        }]).to_string(),
    ).unwrap();
    let ide = IdeExtAdapter;
    let ide_ctx = AdapterContext {
        conversation_id: "t1".to_string(),
        transcript_path: ide_file.to_string_lossy().into_owned(),
        model_name: None,
        include_subagents: true,
        cursor_prefix: None,
    };
    assert!(ide.can_handle(&ide_ctx));
    let ide_pending = ide.read_turn_deltas(&ide_ctx, &BTreeMap::new());
    assert!(ide_pending.deltas.is_empty());
    // Must NOT have added index 0 to seenSet!
    assert!(ide_pending.updated_cursors.get("t1").map(|v| v.is_empty()).unwrap_or(true));

    // Now update same entry with real tokens
    fs::write(
        &ide_file,
        json!([{
            "ts": 1733443200000_i64,
            "type": "say",
            "say": "api_req_started",
            "text": json!({"tokensIn": 2400, "tokensOut": 600, "cacheWrites": 1200, "cacheReads": 9000, "model": "claude-sonnet-4"}).to_string()
        }]).to_string(),
    ).unwrap();
    let ide_done = ide.read_turn_deltas(&ide_ctx, &ide_pending.updated_cursors);
    assert_eq!(ide_done.deltas.len(), 1);
    assert_eq!(ide_done.deltas[0].uncached_input_tokens, 2400);
    assert_eq!(ide_done.deltas[0].cache_write_tokens, 1200);
    assert_eq!(ide_done.deltas[0].cache_read_tokens, 9000);

    // 6. Usage quota parser
    let sample = json!({
        "status": "SUCCESS",
        "command": {
            "name": "usage",
            "data": {
                "groups": [{
                    "name": "Gemini Models",
                    "buckets": [
                        {"id": "gemini-weekly", "name": "Weekly", "window": "weekly", "remaining_fraction": 0.99, "reset_time": "2026-12-12T21:52:52Z"},
                        {"id": "gemini-5h", "name": "5h", "window": "5h", "remaining_fraction": 0.97, "reset_time": "2026-12-06T02:52:52Z"}
                    ]
                }]
            }
        }
    }).to_string();
    let parsed_q = parse_agy_usage_json(&sample, None).unwrap();
    assert_eq!(parsed_q.buckets.len(), 2);
    assert_eq!(parsed_q.buckets[0].id, "gemini-weekly");
    assert_close(parsed_q.buckets[1].remaining_fraction, 0.97, 1e-4);
    assert_eq!(
        format_quota_summary_line(Some(&parsed_q)),
        "Gemini 5h 97% · Tuần 99%"
    );

    let _ = fs::remove_dir_all(&root);
}

// ============================================================================
// 10. Hook Processor Parity Tests (from hookProcessor.test.ts)
// ============================================================================

#[test]
fn hook_processor_inline_card_and_independent_sessions() {
    let data_dir = make_temp_dir("hook");
    let mut cfg = load_plugin_config(&data_dir);
    assert!(!cfg.inline_card_enabled);
    cfg.inline_card_enabled = true;
    save_plugin_config(&cfg, &data_dir).unwrap();

    let conv_id = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    let log_dir = data_dir.join("brain").join(conv_id).join(".system_generated").join("logs");
    fs::create_dir_all(&log_dir).unwrap();
    let transcript_path = log_dir.join("transcript.jsonl");

    let sent_events: RefCell<Vec<OverlayEvent>> = RefCell::new(Vec::new());
    let mock_quota = UsageQuotaSnapshot {
        fetched_at: "2026-12-06T00:00:00Z".to_string(),
        buckets: vec![QuotaBucketSnapshot {
            id: "gemini-5h".to_string(),
            group_name: "Gemini Models".to_string(),
            name: "5h".to_string(),
            window: "5h".to_string(),
            remaining_fraction: 0.98,
            reset_time: "2026-12-06T05:00:00Z".to_string(),
        }],
    };

    // Step 1: intermediate tool call (non-terminal)
    fs::write(
        &transcript_path,
        format!(
            "{}\n",
            json!({
                "step_index": 1,
                "source": "MODEL",
                "status": "DONE",
                "model": "gemini-4-neon-xhigh",
                "input_tokens": 100_000,
                "cache_read_tokens": 200_000,
                "output_tokens": 20_000,
                "tool_calls": [{"name": "run_command"}]
            })
        ),
    ).unwrap();

    let sender = |ev: &OverlayEvent| {
        sent_events.borrow_mut().push(ev.clone());
        true
    };
    let q_fetcher = |_cached: Option<&UsageQuotaSnapshot>, _force: bool| Some(mock_quota.clone());

    let out1 = process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some(conv_id.to_string()),
            transcript_path: Some(transcript_path.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            quota_fetcher: Some(&q_fetcher),
            overlay_sender: Some(&sender),
            ..Default::default()
        },
    );
    assert!(out1.inject_steps.is_none());
    assert_eq!(sent_events.borrow().len(), 1);

    // Step 2: terminal model turn
    let mut content = fs::read_to_string(&transcript_path).unwrap();
    content.push_str(&format!(
        "{}\n",
        json!({
            "step_index": 3,
            "source": "MODEL",
            "status": "DONE",
            "model": "gemini-4-neon-xhigh",
            "input_tokens": 50_000,
            "cache_read_tokens": 300_000,
            "output_tokens": 180_000
        })
    ));
    fs::write(&transcript_path, content).unwrap();

    let out2 = process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some(conv_id.to_string()),
            transcript_path: Some(transcript_path.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            quota_fetcher: Some(&q_fetcher),
            overlay_sender: Some(&sender),
            ..Default::default()
        },
    );
    let steps = out2.inject_steps.as_ref().unwrap();
    assert_eq!(steps.len(), 1);
    assert_eq!(steps[0].system_message.system_message, "");
    let md = steps[0]
        .system_message
        .metadata
        .as_ref()
        .unwrap()
        .user_markdown
        .as_deref()
        .unwrap();
    assert!(md.contains("XƯỞNG QUOTA"));
    assert!(md.contains("Bát Phở Việt Nam"));
    assert!(md.contains("Gemini 5h 98%"));
    assert_eq!(sent_events.borrow().len(), 2);

    let persisted = load_plugin_state(&data_dir);
    assert_eq!(persisted.total_input_tokens, 150_000);
    assert_eq!(persisted.total_cache_read_tokens, 500_000);
    assert_eq!(persisted.total_output_tokens, 200_000);
    assert!(persisted.session_count >= 1);
    assert!(persisted.sessions[&format!("agy:{}", conv_id)].session_count >= 1);

    // Second independent CLI window/session
    let conv_id2 = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    let log_dir2 = data_dir.join("brain").join(conv_id2).join(".system_generated").join("logs");
    fs::create_dir_all(&log_dir2).unwrap();
    let transcript_path2 = log_dir2.join("transcript.jsonl");
    fs::write(
        &transcript_path2,
        format!(
            "{}\n",
            json!({
                "step_index": 1,
                "source": "MODEL",
                "status": "DONE",
                "model": "gemini-4-neon-xhigh",
                "input_tokens": 10_000,
                "cache_read_tokens": 0,
                "output_tokens": 1_000
            })
        ),
    ).unwrap();
    let win_resolver = || {
        Some(HyprlandWindowInfo {
            address: "0xwin2".to_string(),
            pid: 9999,
            workspace_id: 2,
            monitor_id: 1,
            x: 0,
            y: 0,
            width: 900,
            height: 600,
            class_name: "kitty".to_string(),
            title: "agy".to_string(),
            app_id: None,
            cwd: None,
        })
    };
    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some(conv_id2.to_string()),
            transcript_path: Some(transcript_path2.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            window_resolver: Some(&win_resolver),
            overlay_sender: Some(&sender),
            ..Default::default()
        },
    );
    let persisted2 = load_plugin_state(&data_dir);
    assert_eq!(persisted2.sessions[&format!("agy:{}", conv_id2)].session_count, 0);
    assert_eq!(
        persisted2.window_to_session.get("0xwin2").map(|s| s.as_str()),
        Some(format!("agy:{}", conv_id2).as_str())
    );

    // Fail open when transcriptPath is missing
    let empty_out = process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            transcript_path: Some(String::new()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            ..Default::default()
        },
    );
    assert!(empty_out.inject_steps.is_none());

    let _ = fs::remove_dir_all(&data_dir);
}

// ============================================================================
// 11. Cross-Platform Config, Migrations & Loopback TCP IPC Tests
// ============================================================================

#[test]
fn storage_migrations_and_loopback_tcp_ipc() {
    let tmp_dir = make_temp_dir("cfg");

    // Persist and reload extended config
    let mut cfg = create_default_plugin_config();
    cfg.language = LanguageCode::En;
    cfg.always_show_icon = true;
    cfg.offline_manual_pricing = true;
    cfg.components.icon_size_px = 88;
    cfg.components.show_hover_ring = false;
    cfg.hidden_icons
        .insert("agy:session-1".to_string(), "kitty · agy".to_string());
    save_plugin_config(&cfg, &tmp_dir).unwrap();

    let loaded = load_plugin_config(&tmp_dir);
    assert_eq!(loaded.language, LanguageCode::En);
    assert!(loaded.always_show_icon);
    assert!(loaded.offline_manual_pricing);
    assert_eq!(loaded.components.icon_size_px, 88);
    assert!(!loaded.components.show_hover_ring);
    assert_eq!(
        loaded.hidden_icons.get("agy:session-1").map(|s| s.as_str()),
        Some("kitty · agy")
    );

    // Legacy selectedItemId 'coffee' auto-migrates to 'pho-viet' & legacy showCountBadge syncs
    fs::write(
        tmp_dir.join("config.json"),
        json!({
            "selectedItemId": "coffee",
            "showCountBadge": false
        })
        .to_string(),
    )
    .unwrap();
    let migrated = load_plugin_config(&tmp_dir);
    assert_eq!(migrated.selected_item_id, "pho-viet");
    assert!(!migrated.show_count_badge);
    assert!(!migrated.components.show_count_badge);

    // Renamed selectedItemId 'valorant-rr' auto-migrates to 'valorant-vp'
    fs::write(
        tmp_dir.join("config.json"),
        json!({
            "selectedItemId": "valorant-rr"
        })
        .to_string(),
    )
    .unwrap();
    let migrated_vp = load_plugin_config(&tmp_dir);
    assert_eq!(migrated_vp.selected_item_id, "valorant-vp");

    // build_overlay_config_slice preserves selectedItemId & omits pricingModels
    let slice = build_overlay_config_slice(&loaded);
    assert_eq!(slice.selected_item_id.as_deref(), Some("pho-viet"));
    let slice_json: Value = serde_json::to_value(&slice).unwrap();
    assert!(slice_json.get("pricingModels").is_none());

    // Loopback TCP IPC server + client roundtrip
    let mut server = IpcServer::bind(&IpcEndpoint::Tcp {
        host: "127.0.0.1".to_string(),
        port: 0,
    })
    .unwrap();
    let ep = server.endpoint();
    assert!(send_overlay_event(&OverlayEvent::Ping, Some(&ep), 1000));
    let mut events = Vec::new();
    for _ in 0..60 {
        events = server.poll_events();
        if !events.is_empty() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    assert_eq!(events.len(), 1);
    assert_eq!(events[0], OverlayEvent::Ping);

    // get_data_dir ignores PLUGIN_DATA
    let prev_home = std::env::var("QUOTA_MEMES_HOME").ok();
    let prev_pd = std::env::var("PLUGIN_DATA").ok();
    std::env::remove_var("QUOTA_MEMES_HOME");
    let ignored_plugin_data = std::env::temp_dir()
        .join("should-be-ignored-plugin-data")
        .to_string_lossy()
        .into_owned();
    std::env::set_var("PLUGIN_DATA", &ignored_plugin_data);
    let resolved = get_data_dir();
    assert_ne!(resolved.to_string_lossy(), ignored_plugin_data.as_str());
    assert!(resolved.to_string_lossy().contains("quota-memes"));
    if let Some(v) = prev_home {
        std::env::set_var("QUOTA_MEMES_HOME", v);
    }
    if let Some(v) = prev_pd {
        std::env::set_var("PLUGIN_DATA", v);
    } else {
        std::env::remove_var("PLUGIN_DATA");
    }

    let _ = fs::remove_dir_all(&tmp_dir);
}

// ============================================================================
// 12. Continuous Auto-Pricing Sync Tests (offline, locked, disabled, interval, clamping)
// ============================================================================

#[test]
fn auto_pricing_sync_guards_clamping_and_persistence() {
    let tmp_dir = make_temp_dir("auto-sync");

    // 1. Defaults & clamping on load: pricing (<15 -> 15, >10080 -> 10080), daily refresh (<5 -> 5, >1440 -> 1440), token poll (<5 -> 5, >3600 -> 3600)
    let fresh_defaults = create_default_plugin_config();
    assert_eq!(fresh_defaults.pricing_sync_interval_minutes, 1440);
    assert_eq!(fresh_defaults.daily_refresh_interval_minutes, 60);
    assert_eq!(fresh_defaults.token_poll_interval_seconds, 30);

    fs::write(
        tmp_dir.join("config.json"),
        json!({
            "pricingSyncIntervalMinutes": 5,
            "dailyRefreshIntervalMinutes": 1,
            "tokenPollIntervalSeconds": 1
        })
        .to_string(),
    )
    .unwrap();
    let clamped_low = load_plugin_config(&tmp_dir);
    assert_eq!(clamped_low.pricing_sync_interval_minutes, 15);
    assert_eq!(clamped_low.daily_refresh_interval_minutes, 5);
    assert_eq!(clamped_low.token_poll_interval_seconds, 5);

    fs::write(
        tmp_dir.join("config.json"),
        json!({
            "pricingSyncIntervalMinutes": 999999,
            "dailyRefreshIntervalMinutes": 999999,
            "tokenPollIntervalSeconds": 999999
        })
        .to_string(),
    )
    .unwrap();
    let clamped_high = load_plugin_config(&tmp_dir);
    assert_eq!(clamped_high.pricing_sync_interval_minutes, 10_080);
    assert_eq!(clamped_high.daily_refresh_interval_minutes, 1440);
    assert_eq!(clamped_high.token_poll_interval_seconds, 3600);

    let call_count = RefCell::new(0usize);
    let mock_fetcher = |_url: &str, _timeout: u64| -> Result<Value, String> {
        *call_count.borrow_mut() += 1;
        Ok(json!({
            "openai": {
                "models": {
                    "gpt-7-omega": {
                        "name": "GPT-7 Omega",
                        "release_date": "2026-12-05",
                        "cost": { "input": 5.0, "output": 25.0, "cache_read": 0.5, "cache_write": 6.25 },
                        "limit": { "context": 2_000_000 }
                    }
                }
            }
        }))
    };

    // 2. Offline bypass (0 HTTP calls even when force=true)
    let mut cfg = create_default_plugin_config();
    cfg.offline_manual_pricing = true;
    cfg.last_pricing_sync_at = "2020-01-01T00:00:00Z".to_string();
    save_plugin_config(&cfg, &tmp_dir).unwrap();
    assert!(maybe_auto_sync_pricing_with_fetcher(&tmp_dir, true, Some(&mock_fetcher), false).is_none());
    assert_eq!(*call_count.borrow(), 0);

    // 3. Locked bypass (0 HTTP calls even when force=true)
    cfg.offline_manual_pricing = false;
    cfg.pricing_locked = true;
    save_plugin_config(&cfg, &tmp_dir).unwrap();
    assert!(maybe_auto_sync_pricing_with_fetcher(&tmp_dir, true, Some(&mock_fetcher), false).is_none());
    assert_eq!(*call_count.borrow(), 0);

    // 4. Disabled bypass when force=false
    cfg.pricing_locked = false;
    cfg.auto_pricing_sync = false;
    save_plugin_config(&cfg, &tmp_dir).unwrap();
    assert!(maybe_auto_sync_pricing_with_fetcher(&tmp_dir, false, Some(&mock_fetcher), false).is_none());
    assert_eq!(*call_count.borrow(), 0);

    // 5. Fresh interval skip when force=false
    cfg.auto_pricing_sync = true;
    cfg.pricing_sync_interval_minutes = 360;
    cfg.last_pricing_sync_at = chrono::Utc::now().to_rfc3339();
    save_plugin_config(&cfg, &tmp_dir).unwrap();
    assert!(maybe_auto_sync_pricing_with_fetcher(&tmp_dir, false, Some(&mock_fetcher), false).is_none());
    assert_eq!(*call_count.borrow(), 0);

    // 6. Stale interval triggers sync, persists discovered model & updates last_pricing_sync_at
    cfg.last_pricing_sync_at = "2020-01-01T00:00:00Z".to_string();
    cfg.pricing_source_id = PricingRegistryId::ModelsDev;
    save_plugin_config(&cfg, &tmp_dir).unwrap();
    let res = maybe_auto_sync_pricing_with_fetcher(&tmp_dir, false, Some(&mock_fetcher), false)
        .expect("expected sync result");
    assert_eq!(res.status, PricingSyncStatus::Synced);
    assert_eq!(*call_count.borrow(), 1);
    let reloaded = load_plugin_config(&tmp_dir);
    assert!(reloaded.pricing_models.iter().any(|m| m.id == "gpt-7-omega"));
    assert_eq!(reloaded.last_pricing_source, PriceSource::ModelsDev);
    assert_ne!(reloaded.last_pricing_sync_at, "2020-01-01T00:00:00Z");

    let _ = fs::remove_dir_all(&tmp_dir);
}

// ============================================================================
// 13. Swarm / Subagent / Workflow / Claude Code Depth-4 / Cursor Dedup Tests
// ============================================================================

#[test]
fn swarm_subagents_workflow_links_and_dedup() {
    let root = make_temp_dir("swarm");
    let brain = root.join(".gemini").join("antigravity-cli").join("brain");

    let coord_id = "10000000-0000-0000-0000-000000000001";
    let member_id = "20000000-0000-0000-0000-000000000002";
    let subagent_file_id = "30000000-0000-0000-0000-000000000003";
    let added_regex_id = "40000000-0000-0000-0000-000000000004";
    let nested_helper_id = "50000000-0000-0000-0000-000000000005";
    let workflow_link_id = "60000000-0000-0000-0000-000000000006";

    let write_transcript = |id: &str, lines: &[String]| -> PathBuf {
        let p = brain.join(id).join(".system_generated").join("logs").join("transcript.jsonl");
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, format!("{}\n", lines.join("\n"))).unwrap();
        p
    };

    // (a) .system_generated/subagents/*.json on coordinator
    let subagents_dir = brain.join(coord_id).join(".system_generated").join("subagents");
    fs::create_dir_all(&subagents_dir).unwrap();
    fs::write(
        subagents_dir.join("worker-a.json"),
        json!({ "conversationId": subagent_file_id }).to_string(),
    )
    .unwrap();

    // (b) .system_generated/swarm/members.json on coordinator
    let swarm_dir = brain.join(coord_id).join(".system_generated").join("swarm");
    fs::create_dir_all(&swarm_dir).unwrap();
    fs::write(
        swarm_dir.join("members.json"),
        json!({
            "members": {
                "worker-1": { "conversation_id": member_id, "role": "researcher" }
            }
        })
        .to_string(),
    )
    .unwrap();

    // Nested helper linked from member_id via subagents/*.json
    let member_sub_dir = brain.join(member_id).join(".system_generated").join("subagents");
    fs::create_dir_all(&member_sub_dir).unwrap();
    fs::write(
        member_sub_dir.join("nested.json"),
        json!({ "conversationId": nested_helper_id }).to_string(),
    )
    .unwrap();

    // Coordinator transcript with (c) swarm added JSON and (d) conversation:// workflow link
    let coord_path = write_transcript(
        coord_id,
        &[
            json!({"step_index": 1, "source": "MODEL", "status": "DONE", "model": "gemini-4-neon", "input_tokens": 1000, "output_tokens": 100}).to_string(),
            json!({"step_index": 2, "source": "MODEL", "type": "GENERIC", "status": "DONE", "content": format!(r#"{{"status": "added", "name": "worker-added", "conversation_id": "{}"}}"#, added_regex_id)}).to_string(),
            json!({"step_index": 3, "source": "MODEL", "type": "GENERIC", "status": "DONE", "content": format!("Delegated to workflow agent conversation://{}", workflow_link_id)}).to_string(),
        ],
    );

    write_transcript(
        member_id,
        &[json!({"step_index": 1, "source": "MODEL", "status": "DONE", "model": "gemini-4-neon", "input_tokens": 2000, "output_tokens": 200}).to_string()],
    );
    write_transcript(
        subagent_file_id,
        &[json!({"step_index": 1, "source": "MODEL", "status": "DONE", "model": "gemini-4-neon", "input_tokens": 3000, "output_tokens": 300}).to_string()],
    );
    write_transcript(
        added_regex_id,
        &[json!({"step_index": 1, "source": "MODEL", "status": "DONE", "model": "gemini-4-neon", "input_tokens": 4000, "output_tokens": 400}).to_string()],
    );
    write_transcript(
        nested_helper_id,
        &[json!({"step_index": 1, "source": "MODEL", "status": "DONE", "model": "gemini-4-neon", "input_tokens": 5000, "output_tokens": 500}).to_string()],
    );
    write_transcript(
        workflow_link_id,
        &[json!({"step_index": 1, "source": "MODEL", "status": "DONE", "model": "gemini-4-neon", "input_tokens": 6000, "output_tokens": 600}).to_string()],
    );

    let agy = AntigravityAdapter;
    let ctx = AdapterContext {
        conversation_id: coord_id.to_string(),
        transcript_path: coord_path.to_string_lossy().into_owned(),
        model_name: None,
        include_subagents: true,
        cursor_prefix: None,
    };

    // 1 & 2. All 6 transcripts (coord + 4 direct + 1 nested) counted = 21,000 input + 2,100 output
    let res1 = agy.read_turn_deltas(&ctx, &BTreeMap::new());
    assert_eq!(res1.deltas.len(), 6);
    let total_in: u64 = res1.deltas.iter().map(|d| d.uncached_input_tokens).sum();
    let total_out: u64 = res1.deltas.iter().map(|d| d.output_tokens).sum();
    assert_eq!(total_in, 21_000);
    assert_eq!(total_out, 2_100);
    assert!(res1.subagent_ids.contains(&workflow_link_id.to_string()));
    assert!(res1.subagent_ids.contains(&nested_helper_id.to_string()));

    // Repeat read with updated cursors -> 0 double-counting
    let res2 = agy.read_turn_deltas(&ctx, &res1.updated_cursors);
    assert!(res2.deltas.is_empty());

    // 3. include_subagents = false excludes all swarm/subagent workers
    let ctx_no_sub = AdapterContext {
        include_subagents: false,
        ..ctx.clone()
    };
    let res_no_sub = agy.read_turn_deltas(&ctx_no_sub, &BTreeMap::new());
    assert_eq!(res_no_sub.deltas.len(), 1);
    assert_eq!(res_no_sub.deltas[0].uncached_input_tokens, 1000);

    // 4. Watcher discovers antigravity-cli brain + attributes nested children to root & discovers Claude Code depth-4 subagents
    let claude_sub = root
        .join(".claude")
        .join("projects")
        .join("my-proj")
        .join("sess-abc")
        .join("subagents")
        .join("agent-1.jsonl");
    fs::create_dir_all(claude_sub.parent().unwrap()).unwrap();
    fs::write(&claude_sub, "{}\n").unwrap();

    let watched_with_sub = discover_candidates_for_home(&root, 60 * 60 * 1000, true);
    let claude_cand = watched_with_sub
        .iter()
        .find(|c| c.conversation_id == "agent-1")
        .expect("Claude Code depth-4 subagent must be discovered");
    assert_eq!(claude_cand.session_key, "claude:sess-abc");
    assert_eq!(claude_cand.app_id, TrackedAppId::ClaudeCodeCli);

    let nested_cand = watched_with_sub
        .iter()
        .find(|c| c.conversation_id == nested_helper_id)
        .expect("nested helper must be discovered in antigravity-cli brain");
    assert_eq!(nested_cand.session_key, format!("agy:{}", coord_id));
    assert_eq!(nested_cand.app_id, TrackedAppId::AntigravityCli);

    let watched_no_sub = discover_candidates_for_home(&root, 60 * 60 * 1000, false);
    assert!(!watched_no_sub.iter().any(|c| c.conversation_id == "agent-1"));
    assert!(!watched_no_sub.iter().any(|c| c.conversation_id == member_id));
    assert!(!watched_no_sub.iter().any(|c| c.conversation_id == nested_helper_id));

    // 5. Running hook_processor after child steps are already in state.cursors[child_id] produces 0 duplicate deltas
    let data_dir = make_temp_dir("swarm-hook");
    {
        let lock = acquire_state_lock(&data_dir);
        assert!(lock.is_some());
        let mut st = load_plugin_state(&data_dir);
        // Simulate watcher already having parsed all 5 child workers
        for child in [
            member_id,
            subagent_file_id,
            added_regex_id,
            nested_helper_id,
            workflow_link_id,
        ] {
            st.cursors.insert(child.to_string(), vec![1]);
        }
        save_plugin_state(&st, &data_dir).unwrap();
    }
    assert!(!data_dir.join(".state.lock").exists());

    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some(coord_id.to_string()),
            transcript_path: Some(coord_path.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            ..Default::default()
        },
    );
    let final_state = load_plugin_state(&data_dir);
    // Only coordinator's own 1000 input + 100 output should be counted; 0 duplicate child tokens!
    assert_eq!(final_state.total_input_tokens, 1000);
    assert_eq!(final_state.total_output_tokens, 100);

    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&data_dir);
}

// ============================================================================
// 14. Shared Per-CLI Quota Pooling & Daily History / EOD Summary Tests
// ============================================================================

#[test]
fn shared_per_cli_pooling_and_cli_isolation() {
    let data_dir = make_temp_dir("per-cli-pool");
    let mut cfg = load_plugin_config(&data_dir);
    assert_eq!(cfg.quota_scope, QuotaScope::PerSession);
    assert_eq!(cfg.rain_scope, RainScope::CliWindow);
    // Explicitly enable PerCli to test unified per-CLI pooling
    cfg.quota_scope = QuotaScope::PerCli;
    save_plugin_config(&cfg, &data_dir).unwrap();

    let brain = data_dir.join("brain");
    let write_step = |conv: &str, step: u64, input: u64, output: u64| -> PathBuf {
        let p = brain
            .join(conv)
            .join(".system_generated")
            .join("logs")
            .join("transcript.jsonl");
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        // gemini-4-neon: $3/1M in, $15/1M out => 100k in ($0.30) + 80k out ($1.20) = $1.50
        fs::write(
            &p,
            format!(
                "{}\n",
                json!({
                    "step_index": step,
                    "source": "MODEL",
                    "status": "DONE",
                    "model": "gemini-4-neon",
                    "input_tokens": input,
                    "output_tokens": output
                })
            ),
        )
        .unwrap();
        p
    };

    // Conv 1 spends $1.50 (pho-viet is $2.20 -> 0 bowls, $1.50 remainder)
    let p1 = write_step("conv-alpha", 1, 100_000, 80_000);
    // Conv 2 spends $1.50 -> combined Per-CLI pool is $3.00 -> spawns 1 bowl ($0.80 remainder)!
    let p2 = write_step("conv-beta", 1, 100_000, 80_000);

    let sent_events: RefCell<Vec<OverlayEvent>> = RefCell::new(Vec::new());
    let sender = |ev: &OverlayEvent| {
        sent_events.borrow_mut().push(ev.clone());
        true
    };

    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some("conv-alpha".to_string()),
            transcript_path: Some(p1.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            overlay_sender: Some(&sender),
            ..Default::default()
        },
    );

    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some("conv-beta".to_string()),
            transcript_path: Some(p2.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            overlay_sender: Some(&sender),
            ..Default::default()
        },
    );

    let events = sent_events.borrow();
    assert_eq!(events.len(), 2);
    match &events[1] {
        OverlayEvent::TurnDelta {
            spawn_count,
            session_count,
            total_spent_usd,
            accumulated_usd,
            ..
        } => {
            assert_eq!(*spawn_count, 1);
            assert_eq!(*session_count, 1);
            assert_close(*total_spent_usd, 3.0, 1e-6);
            assert_close(*accumulated_usd, 1.08, 1e-6);
        }
        other => panic!("expected TurnDelta, got {:?}", other),
    }

    let mut st = load_plugin_state(&data_dir);
    assert_eq!(st.cli_pools["antigravity-cli"].session_count, 1);
    assert_close(st.cli_pools["antigravity-cli"].total_spent_usd, 3.0, 1e-6);
    // Another CLI (claude-code-cli) has its own completely isolated pool
    let claude_pool = get_or_create_cli_pool(
        &mut st,
        TrackedAppId::ClaudeCodeCli,
        SessionBucketMeta::default(),
    );
    assert_eq!(claude_pool.total_spent_usd, 0.0);
    assert_eq!(claude_pool.session_count, 0);
    save_plugin_state(&st, &data_dir).unwrap();

    // Daily ledger recorded today's $3.00 spend
    let today = local_date_today();
    let history = load_daily_history(&data_dir);
    let rec = history.days.get(&today).expect("today record exists");
    assert_close(rec.total_spent_usd, 3.0, 1e-6);
    assert_eq!(rec.turn_count, 2);
    assert_close(rec.by_app["antigravity-cli"].total_spent_usd, 3.0, 1e-6);

    // reset_single_session_state can reset a CLI pool via "cli:<app_id>"
    let after_single = reset_single_session_state("cli:antigravity-cli", &data_dir);
    assert_eq!(after_single.cli_pools["antigravity-cli"].total_spent_usd, 0.0);

    // reset_session_state clears cli_pools but NEVER touches daily-history.json
    let after_reset = reset_session_state(&data_dir);
    assert!(after_reset.cli_pools.is_empty());
    assert_close(
        load_daily_history(&data_dir).days[&today].total_spent_usd,
        3.0,
        1e-6,
    );

    let _ = fs::remove_dir_all(&data_dir);
}

#[test]
fn daily_rollover_conversion_heatmap_and_eod_summary() {
    use chrono::{Local, TimeZone};

    let data_dir = make_temp_dir("daily-ledger");

    // 1. Clamping daily_summary_hour & daily_summary_minute on load
    fs::write(
        data_dir.join("config.json"),
        json!({ "dailySummaryHour": 99, "dailySummaryMinute": 99 }).to_string(),
    )
    .unwrap();
    let clamped_cfg = load_plugin_config(&data_dir);
    assert_eq!(clamped_cfg.daily_summary_hour, 23);
    assert_eq!(clamped_cfg.daily_summary_minute, 59);

    // 2. Midnight rollover resets active counters/sessions/cli_pools, preserves cursors & daily-history.json
    let mut cfg = create_default_plugin_config();
    cfg.daily_reset_overlay_at_midnight = true;
    save_plugin_config(&cfg, &data_dir).unwrap();

    record_daily_delta(
        &data_dir,
        "2026-12-05",
        "antigravity-cli",
        "gemini-4-neon",
        4.4,
        100_000,
        0,
        50_000,
        20_000,
        0,
        3,
    );

    let mut st = load_plugin_state(&data_dir);
    st.active_date = "2026-12-05".to_string();
    st.total_spent_usd = 4.4;
    st.session_count = 2;
    st.cursors.insert("conv-1".to_string(), vec![1, 2, 3]);
    st.window_to_session
        .insert("0xabc".to_string(), "agy:conv-1".to_string());
    let _ = get_or_create_cli_pool(
        &mut st,
        TrackedAppId::AntigravityCli,
        SessionBucketMeta::default(),
    );

    let rolled = ensure_daily_rollover(&mut st, &cfg, &data_dir, "2026-12-06");
    assert!(rolled);
    assert_eq!(st.active_date, "2026-12-06");
    assert_eq!(st.total_spent_usd, 0.0);
    assert_eq!(st.session_count, 0);
    assert!(st.cli_pools.is_empty());
    assert!(st.sessions.is_empty());
    assert_eq!(st.cursors.get("conv-1"), Some(&vec![1, 2, 3]));
    assert_eq!(
        st.window_to_session.get("0xabc").map(|s| s.as_str()),
        Some("agy:conv-1")
    );
    // daily-history.json preserved yesterday's $4.40 record
    let hist = load_daily_history(&data_dir);
    assert_close(hist.days["2026-12-05"].total_spent_usd, 4.4, 1e-6);
    assert_eq!(hist.last_active_date, "2026-12-06");

    // 3. Lossless live item-switch conversion & period aggregation
    let conv_pho = compute_daily_conversion(4.4, 2.2);
    assert_close(conv_pho.exact_units, 2.0, 1e-6);
    assert_eq!(conv_pho.whole_count, 2);
    assert_eq!(conv_pho.remainder_usd, 0.0);

    let conv_haohao = compute_daily_conversion(4.4, 0.2);
    assert_close(conv_haohao.exact_units, 22.0, 1e-6);
    assert_eq!(conv_haohao.whole_count, 22);

    record_daily_delta(
        &data_dir,
        "2026-12-06",
        "claude-code-cli",
        "claude-sonnet-4",
        1.1,
        50_000,
        0,
        0,
        10_000,
        0,
        1,
    );
    let hist2 = load_daily_history(&data_dir);
    let month_agg = aggregate_period(&hist2, "2026-12");
    assert_close(month_agg.total_spent_usd, 5.5, 1e-6);
    assert_eq!(month_agg.turn_count, 4);
    assert_eq!(month_agg.by_app.len(), 2);

    // 4. Heatmap levels 0..=4
    assert_eq!(compute_heatmap_level(0.0, 10.0), 0);
    assert_eq!(compute_heatmap_level(-1.0, 10.0), 0);
    assert_eq!(compute_heatmap_level(2.0, 10.0), 1);
    assert_eq!(compute_heatmap_level(5.0, 10.0), 2);
    assert_eq!(compute_heatmap_level(7.5, 10.0), 3);
    assert_eq!(compute_heatmap_level(9.0, 10.0), 4);

    // 5. EOD Summary: yesterday catch-up fires first at 09:00 on 2026-12-06, then today fires at 22:00
    let active_item = get_active_catalog_item(&cfg, &data_dir);
    let morning = Local.with_ymd_and_hms(2026, 12, 6, 9, 0, 0).unwrap();
    let catchup = check_due_daily_summary(&data_dir, &cfg, &active_item, morning)
        .expect("yesterday catch-up should trigger");
    assert!(catchup.is_catchup);
    assert_eq!(catchup.date, "2026-12-05");
    assert_eq!(catchup.whole_count, 2);

    // Calling again at 09:05 must NOT re-trigger catch-up or today's summary (not yet 22:00)
    let morning2 = Local.with_ymd_and_hms(2026, 12, 6, 9, 5, 0).unwrap();
    assert!(check_due_daily_summary(&data_dir, &cfg, &active_item, morning2).is_none());

    // At 22:00 on 2026-12-06, today's summary fires once
    let evening = Local.with_ymd_and_hms(2026, 12, 6, 22, 0, 0).unwrap();
    let today_sum = check_due_daily_summary(&data_dir, &cfg, &active_item, evening)
        .expect("today 22:00 summary should trigger");
    assert!(!today_sum.is_catchup);
    assert_eq!(today_sum.date, "2026-12-06");
    assert_close(today_sum.total_spent_usd, 1.1, 1e-6);

    // Calling again at 22:05 must NOT re-trigger
    let evening2 = Local.with_ymd_and_hms(2026, 12, 6, 22, 5, 0).unwrap();
    assert!(check_due_daily_summary(&data_dir, &cfg, &active_item, evening2).is_none());

    // Disabled flag suppresses all summaries
    cfg.daily_summary_enabled = false;
    assert!(check_due_daily_summary(&data_dir, &cfg, &active_item, evening2).is_none());

    let _ = fs::remove_dir_all(&data_dir);
}

#[test]
fn hook_throttles_post_invocation_but_allows_stop_and_skips_clean_writes() {
    let data_dir = make_temp_dir("hook-throttle");
    let mut cfg = create_default_plugin_config();
    cfg.token_poll_interval_seconds = 30;
    cfg.inline_card_enabled = false;
    save_plugin_config(&cfg, &data_dir).unwrap();

    let conv_id = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
    let transcript_path = data_dir
        .join("brain")
        .join(conv_id)
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl");
    fs::create_dir_all(transcript_path.parent().unwrap()).unwrap();
    fs::write(
        &transcript_path,
        format!(
            "{}\n",
            json!({
                "step_index": 1,
                "source": "MODEL",
                "status": "DONE",
                "model": "gemini-4-neon",
                "input_tokens": 20_000,
                "output_tokens": 5_000
            })
        ),
    )
    .unwrap();

    let sent_events: RefCell<Vec<OverlayEvent>> = RefCell::new(Vec::new());
    let sender = |ev: &OverlayEvent| {
        sent_events.borrow_mut().push(ev.clone());
        true
    };

    // 1. First PostInvocation runs immediately (no prior poll marker/state)
    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some(conv_id.to_string()),
            transcript_path: Some(transcript_path.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            overlay_sender: Some(&sender),
            enforce_poll_interval: true,
            ..Default::default()
        },
    );
    assert_eq!(sent_events.borrow().len(), 1);
    let st1 = load_plugin_state(&data_dir);
    assert_eq!(st1.total_input_tokens, 20_000);
    let state_raw_after_first = fs::read_to_string(data_dir.join("state.json")).unwrap();

    // 2. Append step 2 and fire PostInvocation immediately within 30s -> must be throttled
    let mut content = fs::read_to_string(&transcript_path).unwrap();
    content.push_str(&format!(
        "{}\n",
        json!({
            "step_index": 2,
            "source": "MODEL",
            "status": "DONE",
            "model": "gemini-4-neon",
            "input_tokens": 30_000,
            "output_tokens": 10_000
        })
    ));
    fs::write(&transcript_path, content).unwrap();

    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some(conv_id.to_string()),
            transcript_path: Some(transcript_path.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            overlay_sender: Some(&sender),
            enforce_poll_interval: true,
            ..Default::default()
        },
    );
    assert_eq!(sent_events.borrow().len(), 1, "second PostInvocation within 30s should be throttled");
    assert_eq!(
        fs::read_to_string(data_dir.join("state.json")).unwrap(),
        state_raw_after_first,
        "throttled PostInvocation must not rewrite state.json"
    );

    // 3. Stop event bypasses throttle and captures step 2 immediately
    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("Stop".to_string()),
            conversation_id: Some(conv_id.to_string()),
            transcript_path: Some(transcript_path.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            overlay_sender: Some(&sender),
            enforce_poll_interval: true,
            ..Default::default()
        },
    );
    assert_eq!(sent_events.borrow().len(), 2, "Stop must bypass throttle and emit TurnDelta");
    let st2 = load_plugin_state(&data_dir);
    assert_eq!(st2.total_input_tokens, 50_000);
    assert_eq!(st2.total_output_tokens, 15_000);

    // 4. Another Stop with zero new deltas must NOT rewrite state.json
    let state_mtime_before_noop = fs::metadata(data_dir.join("state.json"))
        .unwrap()
        .modified()
        .unwrap();
    let state_raw_before_noop = fs::read_to_string(data_dir.join("state.json")).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));

    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("Stop".to_string()),
            conversation_id: Some(conv_id.to_string()),
            transcript_path: Some(transcript_path.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            overlay_sender: Some(&sender),
            enforce_poll_interval: true,
            ..Default::default()
        },
    );
    assert_eq!(sent_events.borrow().len(), 2);
    assert_eq!(
        fs::metadata(data_dir.join("state.json"))
            .unwrap()
            .modified()
            .unwrap(),
        state_mtime_before_noop,
        "no-op Stop must not rewrite state.json"
    );
    assert_eq!(
        fs::read_to_string(data_dir.join("state.json")).unwrap(),
        state_raw_before_noop
    );

    let _ = fs::remove_dir_all(&data_dir);
}

#[test]
fn context_tiered_pricing_canonical_mapping_and_recalculate_pipeline() {
    use quota_core::daily::{record_daily_deltas_batch, DailyDeltaRecord};
    use quota_core::ipc::{IpcEndpoint, IpcServer};
    use quota_core::recalculate::{recalculate_all_costs, RecalculateOptions};

    let models = snapshot_models();
    let empty_overrides = BTreeMap::new();

    // 1. Context-tiered pricing: GPT-6.2 Astra <=272k vs >272k
    let astra = models.iter().find(|m| m.id == "gpt-6.2-astra").unwrap();
    let below_tier = calculate_cost_receipt(
        &TokenUsageInput {
            uncached_input_tokens: 100_000.0,
            cache_write_tokens: 0.0,
            cache_read_tokens: 100_000.0,
            output_tokens: 10_000.0,
            thinking_tokens: 0.0,
            agentic_turns: 1.0,
        },
        astra,
    );
    // 100k*$8 + 100k*$0.4 + 10k*$40 = 0.8 + 0.04 + 0.4 = 1.24
    assert_close(below_tier.uncached_input_usd, 0.8, 1e-8);
    assert_close(below_tier.cache_read_usd, 0.04, 1e-8);
    assert_close(below_tier.output_and_thinking_usd, 0.4, 1e-8);
    assert_close(below_tier.turn_cost_usd, 1.24, 1e-8);

    let above_tier = calculate_cost_receipt(
        &TokenUsageInput {
            uncached_input_tokens: 100_000.0,
            cache_write_tokens: 0.0,
            cache_read_tokens: 200_000.0, // total prompt context = 300k > 272k
            output_tokens: 10_000.0,
            thinking_tokens: 0.0,
            agentic_turns: 1.0,
        },
        astra,
    );
    // 100k*$16 + 200k*$0.8 + 10k*$60 = 1.6 + 0.16 + 0.6 = 2.36
    assert_close(above_tier.uncached_input_usd, 1.6, 1e-8);
    assert_close(above_tier.cache_read_usd, 0.16, 1e-8);
    assert_close(above_tier.output_and_thinking_usd, 0.6, 1e-8);
    assert_close(above_tier.turn_cost_usd, 2.36, 1e-8);

    // 2. Canonical dot/dash exact match: claude-opus-4-6 -> claude-opus-4.6 ($5/$25, NOT claude-opus-4 $15/$75)
    let opus46 = resolve_cli_model_pricing("claude-opus-4-6", &models, &empty_overrides);
    assert_eq!(opus46.matched_model_id, "claude-opus-4.6");
    assert_eq!(opus46.match_type, ModelMatchType::Exact);
    assert_close(opus46.pricing.price_in, 5.0, 1e-9);
    assert_close(opus46.pricing.price_out, 25.0, 1e-9);

    // Dynamic suffix stripping on newly discovered model
    let mut custom_catalog = models.clone();
    custom_catalog.push(ModelPricing {
        id: "nova-ultra-2.5".to_string(),
        open_router_id: None,
        name: "Nova Ultra 2.5".to_string(),
        provider: ProviderName::Custom,
        price_in: 1.5,
        price_cache_write: 1.5,
        price_cache_read: 0.15,
        price_out: 6.0,
        context_window: 200_000,
        source: PriceSource::ModelsDev,
        updated_at: "2026-12-07T00:00:00Z".to_string(),
        official_pricing_url: String::new(),
        is_custom_override: None,
        context_tier: None,
    });
    let dyn_res = resolve_cli_model_pricing("nova-ultra-2-5-xhigh", &custom_catalog, &empty_overrides);
    assert_eq!(dyn_res.matched_model_id, "nova-ultra-2.5");
    assert_eq!(dyn_res.match_type, ModelMatchType::FamilyMapped);

    // 3. models.dev context tier parsing & stale non-Anthropic cache_write sanitization
    let (md_parsed, _) = normalize_models_dev_models(
        &json!({
            "google": {
                "models": {
                    "gemini-2.5-pro": {
                        "name": "Gemini 2.5 Pro",
                        "cost": {
                            "input": 0.75,
                            "output": 3.75,
                            "cache_read": 0.075,
                            "context_over_200k": { "input": 1.5, "output": 7.5, "cache_read": 0.15 }
                        }
                    }
                }
            }
        }),
        &models,
        "2026-12-07T00:00:00Z",
        false,
    );
    let g25 = md_parsed.iter().find(|m| m.id == "gemini-2.5-pro").unwrap();
    assert_close(g25.price_in, 0.75, 1e-9);
    assert_close(g25.price_cache_write, 0.75, 1e-9); // sanitized from stale 1.25 -> 0.75
    let g25_tier = g25.context_tier.as_ref().expect("parsed context_over_200k tier");
    assert_eq!(g25_tier.threshold_tokens, 200_000);
    assert_close(g25_tier.price_in, 1.5, 1e-9);
    assert_close(g25_tier.price_out, 7.5, 1e-9);

    // 4. Multi-model batch daily recording + non-destructive recalculate_all_costs + IPC hot-reload
    let data_dir = make_temp_dir("recalc-pipeline");
    let mut cfg = create_default_plugin_config();
    cfg.selected_item_id = "mi-hao-hao".to_string(); // $0.20 per item
    save_plugin_config(&cfg, &data_dir).unwrap();

    // Seed mixed-model daily history with intentionally stale cost ($99.0)
    record_daily_deltas_batch(
        &data_dir,
        &[
            DailyDeltaRecord {
                date: "2026-12-07".to_string(),
                app_id: "antigravity-cli".to_string(),
                model: "gemini-4-neon-xhigh".to_string(),
                input_tokens: 1_000_000,
                cache_write_tokens: 0,
                cache_read_tokens: 10_000_000,
                output_tokens: 100_000,
                thinking_tokens: 0,
                input_cost_usd: 50.0,
                cache_write_cost_usd: 0.0,
                cache_read_cost_usd: 25.0,
                output_cost_usd: 24.0,
                total_cost_usd: 99.0,
                turn_count: 5,
            },
            DailyDeltaRecord {
                date: "2026-12-07".to_string(),
                app_id: "antigravity-cli".to_string(),
                model: "claude-opus-4-6".to_string(),
                input_tokens: 200_000,
                cache_write_tokens: 100_000,
                cache_read_tokens: 1_000_000,
                output_tokens: 40_000,
                thinking_tokens: 0,
                input_cost_usd: 10.0,
                cache_write_cost_usd: 5.0,
                cache_read_cost_usd: 5.0,
                output_cost_usd: 10.0,
                total_cost_usd: 30.0,
                turn_count: 2,
            },
        ],
    );

    let mut st = load_plugin_state(&data_dir);
    st.active_date = "2026-12-07".to_string();
    st.cursors.insert("conv-keep".to_string(), vec![1, 2, 3]);
    st.total_spent_usd = 99.0;
    let b = quota_core::storage::get_or_create_session_bucket(
        &mut st,
        "agy:conv-keep",
        SessionBucketMeta {
            app_id: Some(TrackedAppId::AntigravityCli),
            last_model: Some("gemini-4-neon-xhigh".to_string()),
            ..Default::default()
        },
    );
    b.total_input_tokens = 1_000_000;
    b.total_cache_read_tokens = 10_000_000;
    b.total_output_tokens = 100_000;
    b.total_spent_usd = 99.0;
    let p = quota_core::storage::get_or_create_cli_pool(
        &mut st,
        TrackedAppId::AntigravityCli,
        SessionBucketMeta {
            last_model: Some("gemini-4-neon-xhigh".to_string()),
            ..Default::default()
        },
    );
    p.total_input_tokens = 1_000_000;
    p.total_cache_read_tokens = 10_000_000;
    p.total_output_tokens = 100_000;
    p.total_spent_usd = 99.0;
    save_plugin_state(&st, &data_dir).unwrap();

    let mut server = IpcServer::bind(&IpcEndpoint::Tcp {
        host: "127.0.0.1".to_string(),
        port: 0,
    })
    .expect("bind loopback ipc server");
    let ep = server.endpoint();

    let recalc = recalculate_all_costs(
        &data_dir,
        &RecalculateOptions {
            sync_prices_first: false,
            scan_transcripts: false,
            home_dir_override: None,
            broadcast_ipc: true,
            ipc_endpoint_override: Some(ep),
        },
    );

    // Expected gemini-4-neon: 1M*$3 ($3.0) + 10M*$0.15 ($1.5) + 100k*$15 ($1.5) = $6.00
    assert_close(recalc.summary.old_total_spent_usd, 99.0, 1e-6);
    assert_close(recalc.summary.new_total_spent_usd, 6.0, 1e-6);
    assert_close(recalc.state.total_input_cost_usd, 3.0, 1e-6);
    assert_close(recalc.state.total_cache_read_cost_usd, 1.5, 1e-6);
    assert_close(recalc.state.total_output_cost_usd, 1.5, 1e-6);
    assert_eq!(recalc.state.session_count, 35); // $6.00 / $0.17 = 35 packs
    assert_eq!(recalc.state.cursors.get("conv-keep"), Some(&vec![1, 2, 3]));

    // Expected daily: gemini-4-neon ($6.00) + claude-opus-4-6 (0.2M*$5=$1 + 0.1M*$6.25=$0.625 + 1M*$0.5=$0.5 + 40k*$25=$1.0 = $3.125) = $9.125
    let day = &recalc.daily_history.days["2026-12-07"];
    assert_close(day.total_spent_usd, 9.125, 1e-6);
    assert_close(day.by_model["gemini-4-neon-xhigh"].total_spent_usd, 6.0, 1e-6);
    assert_close(day.by_model["claude-opus-4-6"].total_spent_usd, 3.125, 1e-6);
    assert_close(day.by_model["claude-opus-4-6"].cache_write_cost_usd, 0.625, 1e-6);

    // IPC ConfigUpdated broadcast delivered updated state to live overlay
    let mut events = Vec::new();
    for _ in 0..60 {
        events = server.poll_events();
        if !events.is_empty() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    assert!(events.iter().any(|e| matches!(
        e,
        OverlayEvent::ConfigUpdated { state: Some(s), .. } if (s.total_spent_usd - 6.0).abs() < 1e-6
    )));

    let _ = fs::remove_dir_all(&data_dir);
}

#[test]
fn manual_override_clears_context_tier_and_reset_restores_it() {
    let models = clone_snapshot_models();
    let base = models
        .iter()
        .find(|m| m.id == "gemini-2.5-pro")
        .expect("gemini-2.5-pro in snapshot");
    assert!(
        base.context_tier.is_some(),
        "gemini-2.5-pro should start with >200k context tier"
    );

    let overridden = apply_manual_price_override(
        base,
        &ManualPricePatch {
            price_in: Some(1.0),
            price_cache_write: Some(1.0),
            price_cache_read: Some(0.1),
            price_out: Some(2.0),
        },
    );
    assert!(
        overridden.context_tier.is_none(),
        "manual override must clear context_tier so >200k prompts honor manual rates"
    );
    let receipt = calculate_cost_receipt(
        &TokenUsageInput {
            uncached_input_tokens: 300_000.0,
            cache_write_tokens: 0.0,
            cache_read_tokens: 0.0,
            output_tokens: 100_000.0,
            thinking_tokens: 0.0,
            agentic_turns: 1.0,
        },
        &overridden,
    );
    assert_close(receipt.turn_cost_usd, 0.50, 1e-6);

    let updated_list: Vec<ModelPricing> = models
        .iter()
        .map(|m| {
            if m.id == "gemini-2.5-pro" {
                overridden.clone()
            } else {
                m.clone()
            }
        })
        .collect();
    let restored = reset_model_price_override("gemini-2.5-pro", &snapshot_models(), &updated_list);
    let restored_gem = restored
        .iter()
        .find(|m| m.id == "gemini-2.5-pro")
        .expect("restored gemini-2.5-pro");
    assert_eq!(restored_gem.is_custom_override, Some(false));
    assert!(
        restored_gem.context_tier.is_some(),
        "reset must restore reference context_tier"
    );
    assert_eq!(
        restored_gem.context_tier.as_ref().unwrap().threshold_tokens,
        200_000
    );
}

#[test]
fn storage_reload_preserves_custom_model_order() {
    let dir = make_temp_dir("custom_model_order");
    let mut cfg = create_default_plugin_config();
    let make_custom = |id: &str, name: &str| ModelPricing {
        id: id.to_string(),
        name: name.to_string(),
        provider: ProviderName::Custom,
        price_in: 1.0,
        price_cache_write: 1.0,
        price_cache_read: 0.1,
        price_out: 4.0,
        context_window: 128_000,
        context_tier: None,
        source: PriceSource::Custom,
        updated_at: "2026-12-07T00:00:00Z".to_string(),
        official_pricing_url: String::new(),
        open_router_id: None,
        is_custom_override: Some(true),
    };
    cfg.pricing_models
        .insert(0, make_custom("custom-beta", "Custom Beta"));
    cfg.pricing_models
        .insert(0, make_custom("custom-alpha", "Custom Alpha"));
    save_plugin_config(&cfg, &dir).unwrap();

    let first = load_plugin_config(&dir);
    assert_eq!(first.pricing_models[0].id, "custom-alpha");
    assert_eq!(first.pricing_models[1].id, "custom-beta");

    save_plugin_config(&first, &dir).unwrap();
    let second = load_plugin_config(&dir);
    assert_eq!(second.pricing_models[0].id, "custom-alpha");
    assert_eq!(second.pricing_models[1].id, "custom-beta");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn windows_app_classifier_handles_codex_vscode_terminals_and_self_exclusion() {
    use quota_core::window_matcher::{
        classify_linux_window_class, classify_linux_window_title_fallback, classify_windows_app,
        is_browser_app,
    };

    assert_eq!(
        classify_windows_app("codex", "codex"),
        Some(TrackedAppId::CodexCli)
    );
    assert_eq!(
        classify_windows_app("code", "main.rs - visual studio code"),
        Some(TrackedAppId::VscodeExt)
    );
    assert_eq!(
        classify_windows_app("code - insiders", "workspace"),
        Some(TrackedAppId::VscodeExt)
    );
    assert_eq!(
        classify_windows_app("antigravity", "antigravity"),
        Some(TrackedAppId::AntigravityDesktop)
    );
    assert_eq!(
        classify_windows_app("claude", "claude"),
        Some(TrackedAppId::ClaudeCodeCli)
    );
    assert_eq!(
        classify_windows_app("quota-meme-studio", "settings — quota memes"),
        None
    );
    assert_eq!(
        classify_windows_app("windowsterminal", "claude — ~/project"),
        Some(TrackedAppId::ClaudeCodeCli)
    );
    assert_eq!(
        classify_windows_app("windowsterminal", "codex — ~/project"),
        Some(TrackedAppId::CodexCli)
    );
    assert_eq!(
        classify_windows_app("pwsh", "gemini cli"),
        Some(TrackedAppId::GeminiCli)
    );
    assert_eq!(
        classify_windows_app("windowsterminal", "agy — antigravity-cli"),
        Some(TrackedAppId::AntigravityCli)
    );
    assert_eq!(classify_windows_app("notepad", "notes.txt"), None);

    // Web browsers must never be misclassified via page titles mentioning Antigravity or Claude
    for browser in ["brave", "chrome", "msedge", "firefox"] {
        assert!(is_browser_app(browser));
        assert_eq!(
            classify_windows_app(browser, "antigravity cli, desktop, and ide - github"),
            None
        );
        assert_eq!(classify_windows_app(browser, "claude.ai - chat"), None);
    }

    // Linux window class & title fallback parity
    assert_eq!(
        classify_linux_window_class("claude"),
        Some(TrackedAppId::ClaudeCodeCli)
    );
    assert_eq!(
        classify_linux_window_class("claude-desktop"),
        Some(TrackedAppId::ClaudeCodeCli)
    );
    assert_eq!(
        classify_linux_window_class("antigravity"),
        Some(TrackedAppId::AntigravityDesktop)
    );
    assert_eq!(classify_linux_window_class("brave-browser"), None);
    assert_eq!(
        classify_linux_window_title_fallback(
            "brave-browser",
            "ag-sidekick for antigravity cli, desktop, and ide - brave"
        ),
        None
    );
    assert_eq!(
        classify_linux_window_title_fallback("firefox", "antigravity docs - mozilla firefox"),
        None
    );
    assert_eq!(
        classify_linux_window_title_fallback("electron", "antigravity"),
        Some(TrackedAppId::AntigravityDesktop)
    );
    assert_eq!(
        classify_linux_window_title_fallback("kitty", "agy"),
        Some(TrackedAppId::AntigravityCli)
    );
    assert_eq!(
        classify_linux_window_title_fallback("quota-meme-studio", "antigravity"),
        None
    );
}

#[test]
fn per_session_default_isolates_windows_pending_turns_poll_markers_cursors_and_resets() {
    use quota_core::adapters::ide_ext::IdeExtAdapter;
    use quota_core::adapters::TranscriptAdapter;
    use quota_core::models::HyprlandWindowInfo;
    use quota_core::watcher::resolve_window_for_candidate;

    let data_dir = make_temp_dir("per-session-isolation");
    let mut cfg = load_plugin_config(&data_dir);
    assert_eq!(cfg.quota_scope, QuotaScope::PerSession);
    assert_eq!(cfg.rain_scope, RainScope::CliWindow);

    let brain = data_dir.join("brain");
    let write_step = |conv: &str, step: u64, input: u64, output: u64, done: bool| -> PathBuf {
        let p = brain
            .join(conv)
            .join(".system_generated")
            .join("logs")
            .join("transcript.jsonl");
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        let entry = if done {
            json!({
                "step_index": step,
                "source": "MODEL",
                "status": "DONE",
                "model": "gemini-4-neon",
                "input_tokens": input,
                "output_tokens": output
            })
        } else {
            json!({
                "step_index": step,
                "source": "MODEL",
                "status": "DONE",
                "model": "gemini-4-neon",
                "input_tokens": input,
                "output_tokens": output,
                "tool_calls": [{"name": "read_file"}]
            })
        };
        let mut existing = fs::read_to_string(&p).unwrap_or_default();
        existing.push_str(&format!("{entry}\n"));
        fs::write(&p, existing).unwrap();
        p
    };

    // 1. Two independent CLI sessions each spend $1.50 (pho-viet = $2.20):
    //    In default PerSession mode, NEITHER spawns a bowl (total per session = $1.50 < $2.20),
    //    and Session A polling does NOT throttle Session B!
    let p_a = write_step("win-alpha", 1, 100_000, 80_000, true);
    let p_b = write_step("win-beta", 1, 100_000, 80_000, true);

    let sent: RefCell<Vec<OverlayEvent>> = RefCell::new(Vec::new());
    let sender = |ev: &OverlayEvent| {
        sent.borrow_mut().push(ev.clone());
        true
    };
    let win_a = || {
        Some(HyprlandWindowInfo {
            address: "0xwinA".to_string(),
            app_id: Some(TrackedAppId::AntigravityCli),
            ..Default::default()
        })
    };
    let win_b = || {
        Some(HyprlandWindowInfo {
            address: "0xwinB".to_string(),
            app_id: Some(TrackedAppId::AntigravityCli),
            ..Default::default()
        })
    };

    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some("win-alpha".to_string()),
            transcript_path: Some(p_a.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            overlay_sender: Some(&sender),
            window_resolver: Some(&win_a),
            enforce_poll_interval: true,
            ..Default::default()
        },
    );
    process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some("win-beta".to_string()),
            transcript_path: Some(p_b.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            overlay_sender: Some(&sender),
            window_resolver: Some(&win_b),
            enforce_poll_interval: true,
            ..Default::default()
        },
    );

    // Both fired immediately (Session A did not throttle Session B), and both had spawn_count == 0
    assert_eq!(sent.borrow().len(), 2);
    for ev in sent.borrow().iter() {
        match ev {
            OverlayEvent::TurnDelta {
                spawn_count,
                total_spent_usd,
                ..
            } => {
                assert_eq!(*spawn_count, 0);
                assert_close(*total_spent_usd, 1.5, 1e-6);
            }
            other => panic!("expected TurnDelta, got {other:?}"),
        }
    }

    // 2. Resetting ONLY win-alpha must keep win-beta intact AND recompute global totalSpentUSD ($1.50, not $3.00!)
    let after_reset_a = reset_single_session_state("agy:win-alpha", &data_dir);
    assert_close(after_reset_a.sessions["agy:win-alpha"].total_spent_usd, 0.0, 1e-6);
    assert_close(after_reset_a.sessions["agy:win-beta"].total_spent_usd, 1.5, 1e-6);
    assert_close(after_reset_a.total_spent_usd, 1.5, 1e-6);
    assert_close(after_reset_a.cli_pools["antigravity-cli"].total_spent_usd, 1.5, 1e-6);

    // 3. Interleaved pending_turns with inline_card_enabled = true never bleed across sessions
    cfg.inline_card_enabled = true;
    save_plugin_config(&cfg, &data_dir).unwrap();
    let _ = write_step("win-alpha", 2, 100_000, 0, false); // $0.30 tool step on A
    let _ = write_step("win-beta", 2, 200_000, 0, false); // $0.60 tool step on B
    for (cid, path) in [("win-alpha", &p_a), ("win-beta", &p_b)] {
        process_hook_event(
            &AgyHookPayload {
                hook_event_name: Some("PostInvocation".to_string()),
                conversation_id: Some(cid.to_string()),
                transcript_path: Some(path.to_string_lossy().into_owned()),
                ..Default::default()
            },
            &ProcessHookDeps {
                data_dir: Some(data_dir.clone()),
                skip_overlay_spawn: true,
                skip_quota_fetch: true,
                overlay_sender: Some(&sender),
                ..Default::default()
            },
        );
    }
    let _ = write_step("win-alpha", 3, 100_000, 0, true); // +$0.30 terminal step on A => $0.60 total turn on A
    let out_a = process_hook_event(
        &AgyHookPayload {
            hook_event_name: Some("PostInvocation".to_string()),
            conversation_id: Some("win-alpha".to_string()),
            transcript_path: Some(p_a.to_string_lossy().into_owned()),
            ..Default::default()
        },
        &ProcessHookDeps {
            data_dir: Some(data_dir.clone()),
            skip_overlay_spawn: true,
            skip_quota_fetch: true,
            overlay_sender: Some(&sender),
            ..Default::default()
        },
    );
    let md_a = out_a
        .inject_steps
        .as_ref()
        .and_then(|s| s.first())
        .and_then(|s| s.system_message.metadata.as_ref())
        .and_then(|m| m.user_markdown.as_deref())
        .expect("inline card for win-alpha");
    assert!(md_a.contains("$0.60"), "win-alpha turn card should show $0.60, got: {md_a}");
    let st_after_a = load_plugin_state(&data_dir);
    assert!(st_after_a.pending_turns.contains_key("agy:win-beta"));

    // 4. Watcher window resolution never hijacks another active agy window and matches claude windows by cwd
    let windows = vec![
        HyprlandWindowInfo {
            address: "0xwinA".to_string(),
            app_id: Some(TrackedAppId::AntigravityCli),
            cwd: Some("/repo/a".to_string()),
            ..Default::default()
        },
        HyprlandWindowInfo {
            address: "0xwinB".to_string(),
            app_id: Some(TrackedAppId::AntigravityCli),
            cwd: Some("/repo/b".to_string()),
            ..Default::default()
        },
        HyprlandWindowInfo {
            address: "0xclaude1".to_string(),
            app_id: Some(TrackedAppId::ClaudeCodeCli),
            cwd: Some("/repo/one".to_string()),
            ..Default::default()
        },
        HyprlandWindowInfo {
            address: "0xclaude2".to_string(),
            app_id: Some(TrackedAppId::ClaudeCodeCli),
            cwd: Some("/repo/two".to_string()),
            ..Default::default()
        },
    ];
    // Existing agy:win-beta keeps 0xwinB; an unbound 3rd agy session gets None instead of stealing 0xwinA!
    assert_eq!(
        resolve_window_for_candidate("agy:win-beta", TrackedAppId::AntigravityCli, None, &windows, &st_after_a),
        Some("0xwinB".to_string())
    );
    assert_eq!(
        resolve_window_for_candidate("agy:win-gamma", TrackedAppId::AntigravityCli, None, &windows, &st_after_a),
        None
    );
    // Claude windows match by cwd
    assert_eq!(
        resolve_window_for_candidate("claude:s2", TrackedAppId::ClaudeCodeCli, Some("/repo/two"), &windows, &st_after_a),
        Some("0xclaude2".to_string())
    );

    // 5. Namespaced cursors isolate vscode-ext vs cursor-ext with identical task_id
    let vs_file = data_dir.join("Code/User/globalStorage/saoudrizwan.claude-dev/tasks/task-42/ui_messages.json");
    let cu_file = data_dir.join("Cursor/User/globalStorage/saoudrizwan.claude-dev/tasks/task-42/ui_messages.json");
    fs::create_dir_all(vs_file.parent().unwrap()).unwrap();
    fs::create_dir_all(cu_file.parent().unwrap()).unwrap();
    let msg = json!([{"ts": 1733500000000i64, "say": "api_req_started", "text": "{\"tokensIn\":1000,\"tokensOut\":500,\"model\":\"claude-sonnet-4\"}"}]).to_string();
    fs::write(&vs_file, &msg).unwrap();
    fs::write(&cu_file, &msg).unwrap();
    let adapter = IdeExtAdapter;
    let r1 = adapter.read_turn_deltas(
        &AdapterContext {
            conversation_id: "task-42".to_string(),
            transcript_path: vs_file.to_string_lossy().into_owned(),
            model_name: None,
            include_subagents: false,
            cursor_prefix: Some("vscode-ext".to_string()),
        },
        &BTreeMap::new(),
    );
    assert_eq!(r1.deltas.len(), 1);
    let r2 = adapter.read_turn_deltas(
        &AdapterContext {
            conversation_id: "task-42".to_string(),
            transcript_path: cu_file.to_string_lossy().into_owned(),
            model_name: None,
            include_subagents: false,
            cursor_prefix: Some("cursor-ext".to_string()),
        },
        &r1.updated_cursors,
    );
    assert_eq!(r2.deltas.len(), 1, "cursor-ext must not collide with vscode-ext cursor");

    let _ = fs::remove_dir_all(&data_dir);
}
