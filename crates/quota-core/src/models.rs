use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::collections::BTreeMap;

pub const DEFAULT_VND_RATE: f64 = 26_050.0;
pub const MIN_ITEM_PRICE_USD: f64 = 0.01;
pub const MAX_BOUNCE_VOICES_PER_SEC: usize = 8;

// ----------------------------------------------------------------------------
// Pricing, Currency & Multi-Registry Sync
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum ProviderName {
    Anthropic,
    OpenAI,
    Google,
    DeepSeek,
    #[serde(rename = "xAI")]
    Xai,
    #[default]
    Custom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum PriceSource {
    #[serde(rename = "models-dev")]
    ModelsDev,
    #[serde(rename = "openrouter")]
    OpenRouter,
    #[serde(rename = "litellm-live")]
    LiteLlmLive,
    #[serde(rename = "litellm-snapshot")]
    #[default]
    LiteLlmSnapshot,
    #[serde(rename = "custom")]
    Custom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum PricingRegistryId {
    #[serde(rename = "auto")]
    #[default]
    Auto,
    #[serde(rename = "models-dev")]
    ModelsDev,
    #[serde(rename = "openrouter")]
    OpenRouter,
    #[serde(rename = "litellm")]
    LiteLlm,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum CurrencyCode {
    #[default]
    USD,
    VND,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct TokenUsageInput {
    pub uncached_input_tokens: f64,
    pub cache_write_tokens: f64,
    pub cache_read_tokens: f64,
    pub output_tokens: f64,
    pub thinking_tokens: f64,
    pub agentic_turns: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ContextPricingTier {
    pub threshold_tokens: u64,
    pub price_in: f64,
    pub price_cache_write: f64,
    pub price_cache_read: f64,
    pub price_out: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelPricing {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub open_router_id: Option<String>,
    pub name: String,
    pub provider: ProviderName,
    pub price_in: f64,
    pub price_cache_write: f64,
    pub price_cache_read: f64,
    pub price_out: f64,
    pub context_window: u64,
    pub source: PriceSource,
    pub updated_at: String,
    pub official_pricing_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_custom_override: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_tier: Option<ContextPricingTier>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelRateOverride {
    pub price_in: f64,
    pub price_cache_write: f64,
    pub price_cache_read: f64,
    pub price_out: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CostReceipt {
    #[serde(rename = "uncachedInputUSD")]
    pub uncached_input_usd: f64,
    #[serde(rename = "cacheWriteUSD")]
    pub cache_write_usd: f64,
    #[serde(rename = "cacheReadUSD")]
    pub cache_read_usd: f64,
    #[serde(rename = "outputAndThinkingUSD")]
    pub output_and_thinking_usd: f64,
    #[serde(rename = "turnCostUSD")]
    pub turn_cost_usd: f64,
    pub agentic_turns: f64,
    #[serde(rename = "totalPromptCostUSD")]
    pub total_prompt_cost_usd: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PriceRates {
    pub price_in: f64,
    pub price_cache_write: f64,
    pub price_cache_read: f64,
    pub price_out: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PriceDiff {
    pub model_id: String,
    pub model_name: String,
    pub old_pricing: PriceRates,
    pub new_pricing: PriceRates,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum PricingSyncStatus {
    #[serde(rename = "synced")]
    Synced,
    #[serde(rename = "offline-fallback")]
    OfflineFallback,
    #[serde(rename = "locked")]
    Locked,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PricingSyncResult {
    pub status: PricingSyncStatus,
    pub models: Vec<ModelPricing>,
    pub diffs: Vec<PriceDiff>,
    #[serde(default)]
    pub added_models: Vec<ModelPricing>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_used: Option<PriceSource>,
    pub synced_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
}

// ----------------------------------------------------------------------------
// Catalog Items & 3-Tier Autofill
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ItemCategory {
    Tech,
    Gaming,
    Lifestyle,
    Food,
    #[default]
    Custom,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CatalogItem {
    pub id: String,
    pub name: String,
    #[serde(rename = "priceUSD")]
    pub price_usd: f64,
    pub category: ItemCategory,
    pub is_custom: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub svg_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stamp_data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum PriceChipSource {
    #[serde(rename = "regex")]
    Regex,
    #[serde(rename = "dictionary")]
    Dictionary,
    #[serde(rename = "multi-number")]
    MultiNumber,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceChipSuggestion {
    pub label: String,
    #[serde(rename = "priceUSD")]
    pub price_usd: f64,
    pub source: PriceChipSource,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_match: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutofillResult {
    pub suggested_name: String,
    #[serde(rename = "primaryPriceUSD")]
    pub primary_price_usd: Option<f64>,
    pub chips: Vec<PriceChipSuggestion>,
}

// ----------------------------------------------------------------------------
// Accumulation & Live Metrics
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AccumulationResult {
    pub total: f64,
    pub spawn_count: u64,
    pub next_remainder: f64,
    pub fill_ratio: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct LiveItemMetrics {
    pub count: u64,
    #[serde(rename = "remainderUSD")]
    pub remainder_usd: f64,
    pub fill_ratio: f64,
}

// ----------------------------------------------------------------------------
// Model Mapping
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum ModelMatchType {
    #[serde(rename = "custom-override")]
    CustomOverride,
    #[serde(rename = "exact")]
    Exact,
    #[serde(rename = "family-mapped")]
    FamilyMapped,
    #[serde(rename = "fallback")]
    #[default]
    Fallback,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelPricingResolution {
    pub pricing: ModelPricing,
    pub raw_model_id: String,
    pub match_type: ModelMatchType,
    pub matched_model_id: String,
    pub provenance_label: String,
}

// ----------------------------------------------------------------------------
// Audio, Language, Theme, UiScale & Component Visibility
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, Default)]
pub enum AudioTimbre {
    #[serde(rename = "water")]
    #[default]
    Water,
    #[serde(rename = "wood-paper")]
    WoodPaper,
    #[serde(rename = "arcade-8bit")]
    Arcade8Bit,
    #[serde(rename = "minimal")]
    Minimal,
}

impl AudioTimbre {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Water => "water",
            Self::WoodPaper => "wood-paper",
            Self::Arcade8Bit => "arcade-8bit",
            Self::Minimal => "minimal",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "water" => Some(Self::Water),
            "wood-paper" => Some(Self::WoodPaper),
            "arcade-8bit" => Some(Self::Arcade8Bit),
            "minimal" => Some(Self::Minimal),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SoundChannel {
    Ui,
    Progress,
    Stamp,
    Bounce,
}

impl SoundChannel {
    pub const ALL: [SoundChannel; 4] = [
        SoundChannel::Ui,
        SoundChannel::Progress,
        SoundChannel::Stamp,
        SoundChannel::Bounce,
    ];
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum SoundBundleFallback {
    #[serde(rename = "silent")]
    #[default]
    Silent,
    #[serde(rename = "water")]
    Water,
    #[serde(rename = "wood-paper")]
    WoodPaper,
    #[serde(rename = "arcade-8bit")]
    Arcade8Bit,
    #[serde(rename = "minimal")]
    Minimal,
}

impl From<AudioTimbre> for SoundBundleFallback {
    fn from(t: AudioTimbre) -> Self {
        match t {
            AudioTimbre::Water => Self::Water,
            AudioTimbre::WoodPaper => Self::WoodPaper,
            AudioTimbre::Arcade8Bit => Self::Arcade8Bit,
            AudioTimbre::Minimal => Self::Minimal,
        }
    }
}

impl SoundBundleFallback {
    pub fn to_timbre(self) -> Option<AudioTimbre> {
        match self {
            Self::Silent => None,
            Self::Water => Some(AudioTimbre::Water),
            Self::WoodPaper => Some(AudioTimbre::WoodPaper),
            Self::Arcade8Bit => Some(AudioTimbre::Arcade8Bit),
            Self::Minimal => Some(AudioTimbre::Minimal),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SoundBundle {
    pub id: String,
    pub name: String,
    pub is_custom: bool,
    pub base_style: SoundBundleFallback,
    pub custom_files: BTreeMap<SoundChannel, String>,
    pub custom_file_names: BTreeMap<SoundChannel, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum LanguageCode {
    #[default]
    Vi,
    En,
}

impl LanguageCode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Vi => "vi",
            Self::En => "en",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    Light,
    Dark,
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub enum UiScale {
    Small,   // 0.9
    #[default]
    Default, // 1.0
    Large,   // 1.1
}

impl UiScale {
    pub fn as_f64(self) -> f64 {
        match self {
            Self::Small => 0.9,
            Self::Default => 1.0,
            Self::Large => 1.1,
        }
    }

    pub fn from_f64(v: f64) -> Self {
        if (v - 0.9).abs() < 0.05 {
            Self::Small
        } else if (v - 1.1).abs() < 0.05 {
            Self::Large
        } else {
            Self::Default
        }
    }
}

impl Serialize for UiScale {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Small => serializer.serialize_f64(0.9),
            Self::Default => serializer.serialize_f64(1.0),
            Self::Large => serializer.serialize_f64(1.1),
        }
    }
}

impl<'de> Deserialize<'de> for UiScale {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let v = f64::deserialize(deserializer)?;
        Ok(Self::from_f64(v))
    }
}

fn default_true() -> bool {
    true
}
fn default_icon_size_px() -> u32 {
    64
}
fn default_icon_opacity() -> u32 {
    100
}
fn default_master_volume() -> u32 {
    70
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ComponentVisibilityConfig {
    #[serde(default = "default_true")]
    pub show_count_badge: bool,
    #[serde(default = "default_true")]
    pub show_hover_ring: bool,
    #[serde(default = "default_true")]
    pub show_faded_base: bool,
    #[serde(default = "default_true")]
    pub show_rain_effect: bool,
    #[serde(default = "default_true")]
    pub show_quick_popup_audio: bool,
    #[serde(default = "default_true")]
    pub show_quick_popup_fall: bool,
    #[serde(default = "default_true")]
    pub show_quick_popup_items: bool,
    #[serde(default = "default_true")]
    pub show_studio_active_bar: bool,
    #[serde(default = "default_true")]
    pub show_studio_quota_card: bool,
    #[serde(default = "default_icon_size_px")]
    pub icon_size_px: u32,
    #[serde(default = "default_icon_opacity")]
    pub icon_opacity: u32,
}

impl Default for ComponentVisibilityConfig {
    fn default() -> Self {
        Self {
            show_count_badge: true,
            show_hover_ring: true,
            show_faded_base: true,
            show_rain_effect: true,
            show_quick_popup_audio: true,
            show_quick_popup_fall: true,
            show_quick_popup_items: true,
            show_studio_active_bar: true,
            show_studio_quota_card: true,
            icon_size_px: 64,
            icon_opacity: 100,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AudioSettings {
    pub muted: bool,
    #[serde(default = "default_master_volume")]
    pub master_volume: u32,
    #[serde(default = "default_true")]
    pub enable_ui_tactile: bool,
    pub enable_progress_and_stamp: bool,
    #[serde(default = "default_true")]
    pub enable_rain_bounce: bool,
    pub timbre: AudioTimbre,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_bundle_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sound_bundles: Option<BTreeMap<String, SoundBundle>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_sounds: Option<BTreeMap<SoundChannel, String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_sound_names: Option<BTreeMap<SoundChannel, String>>,
}

impl Default for AudioSettings {
    fn default() -> Self {
        Self {
            muted: false,
            master_volume: 70,
            enable_ui_tactile: true,
            enable_progress_and_stamp: false,
            enable_rain_bounce: true,
            timbre: AudioTimbre::Water,
            active_bundle_id: None,
            sound_bundles: None,
            custom_sounds: None,
            custom_sound_names: None,
        }
    }
}

// ----------------------------------------------------------------------------
// Tracked Apps, Windows & Anchors
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum TrackedAppId {
    #[serde(rename = "antigravity-cli")]
    AntigravityCli,
    #[serde(rename = "antigravity-desktop")]
    AntigravityDesktop,
    #[serde(rename = "claude-code-cli")]
    ClaudeCodeCli,
    #[serde(rename = "codex-cli")]
    CodexCli,
    #[serde(rename = "gemini-cli")]
    GeminiCli,
    #[serde(rename = "vscode-ext")]
    VscodeExt,
    #[serde(rename = "cursor-ext")]
    CursorExt,
    #[serde(rename = "unknown")]
    #[default]
    Unknown,
}

impl TrackedAppId {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::AntigravityCli => "antigravity-cli",
            Self::AntigravityDesktop => "antigravity-desktop",
            Self::ClaudeCodeCli => "claude-code-cli",
            Self::CodexCli => "codex-cli",
            Self::GeminiCli => "gemini-cli",
            Self::VscodeExt => "vscode-ext",
            Self::CursorExt => "cursor-ext",
            Self::Unknown => "unknown",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RelativeAnchor {
    pub rel_x: f64,
    pub rel_y: f64,
}

impl Default for RelativeAnchor {
    fn default() -> Self {
        Self {
            rel_x: 0.93,
            rel_y: 0.88,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct HyprlandWindowInfo {
    pub address: String,
    pub pid: u32,
    pub workspace_id: i64,
    pub monitor_id: i64,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub class_name: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app_id: Option<TrackedAppId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct HyprMonitor {
    pub id: i64,
    pub name: String,
    pub width: i32,
    pub height: i32,
    pub x: i32,
    pub y: i32,
    pub scale: f64,
    pub active_workspace_id: i64,
    pub focused: bool,
}

// ----------------------------------------------------------------------------
// Adapters & Usage Quota
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct TurnDelta {
    pub adapter_id: String,
    pub conversation_id: String,
    pub step_index: u64,
    pub model: String,
    pub uncached_input_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    pub status: String,
    pub created_at: String,
    pub is_subagent: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct AdapterContext {
    pub conversation_id: String,
    pub transcript_path: String,
    pub model_name: Option<String>,
    pub include_subagents: bool,
    pub cursor_prefix: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct AdapterReadResult {
    pub deltas: Vec<TurnDelta>,
    pub updated_cursors: BTreeMap<String, Vec<u64>>,
    pub is_terminal_turn: bool,
    pub latest_main_model: Option<String>,
    pub subagent_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct QuotaBucketSnapshot {
    pub id: String,
    pub group_name: String,
    pub name: String,
    pub window: String,
    pub remaining_fraction: f64,
    pub reset_time: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct UsageQuotaSnapshot {
    pub fetched_at: String,
    pub buckets: Vec<QuotaBucketSnapshot>,
}

// ----------------------------------------------------------------------------
// PluginConfig & PluginState (Persisted JSON Schemas)
// ----------------------------------------------------------------------------

fn default_selected_item_id() -> String {
    "pho-viet".to_string()
}
fn default_vnd_rate() -> f64 {
    DEFAULT_VND_RATE
}
fn default_bundle_threshold() -> u32 {
    10
}
fn default_pricing_sync_interval() -> u64 {
    1440
}
fn default_daily_refresh_interval() -> u64 {
    60
}
fn default_token_poll_interval() -> u64 {
    30
}
fn default_daily_summary_hour() -> u8 {
    22
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum QuotaScope {
    #[serde(rename = "per-cli")]
    PerCli,
    #[serde(rename = "per-session")]
    #[default]
    PerSession,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum RainScope {
    #[serde(rename = "cli-window")]
    #[default]
    CliWindow,
    #[serde(rename = "everywhere")]
    Everywhere,
}

impl RainScope {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::CliWindow => "cli-window",
            Self::Everywhere => "everywhere",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum SummaryPeriod {
    Day,
    #[default]
    Month,
    Year,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum StudioCloseBehavior {
    #[default]
    #[serde(rename = "ask")]
    Ask,
    #[serde(rename = "studio")]
    CloseStudioOnly,
    #[serde(rename = "all")]
    QuitAll,
}

impl StudioCloseBehavior {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Ask => "ask",
            Self::CloseStudioOnly => "studio",
            Self::QuitAll => "all",
        }
    }
}

impl SummaryPeriod {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Day => "day",
            Self::Month => "month",
            Self::Year => "year",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PluginConfig {
    #[serde(default = "default_selected_item_id")]
    pub selected_item_id: String,
    pub currency: CurrencyCode,
    #[serde(default = "default_vnd_rate")]
    pub vnd_rate: f64,
    #[serde(default = "default_bundle_threshold")]
    pub bundle_threshold: u32,
    pub audio: AudioSettings,
    pub theme: ThemeMode,
    pub language: LanguageCode,
    pub ui_scale: UiScale,
    pub reduced_fx: bool,
    pub pricing_locked: bool,
    pub offline_manual_pricing: bool,
    #[serde(default = "default_true")]
    pub auto_pricing_sync: bool,
    #[serde(default = "default_pricing_sync_interval")]
    pub pricing_sync_interval_minutes: u64,
    pub pricing_source_id: PricingRegistryId,
    pub pricing_models: Vec<ModelPricing>,
    pub last_pricing_sync_at: String,
    pub last_pricing_source: PriceSource,
    pub model_overrides: BTreeMap<String, ModelRateOverride>,
    #[serde(default = "default_true")]
    pub overlay_auto_start: bool,
    pub always_show_icon: bool,
    pub inline_card_enabled: bool,
    #[serde(default = "default_true")]
    pub include_subagents: bool,
    #[serde(default = "default_true")]
    pub show_count_badge: bool,
    pub fall_distance_px: u32,
    pub default_icon_anchor: RelativeAnchor,
    pub window_icon_offsets: BTreeMap<String, RelativeAnchor>,
    pub hidden_icons: BTreeMap<String, String>,
    pub components: ComponentVisibilityConfig,
    pub quota_scope: QuotaScope,
    pub rain_scope: RainScope,
    pub summary_period: SummaryPeriod,
    pub studio_close_behavior: StudioCloseBehavior,
    #[serde(default = "default_true")]
    pub daily_reset_overlay_at_midnight: bool,
    #[serde(default = "default_true")]
    pub daily_summary_enabled: bool,
    #[serde(default = "default_daily_summary_hour")]
    pub daily_summary_hour: u8,
    pub daily_summary_minute: u8,
    #[serde(default = "default_daily_refresh_interval")]
    pub daily_refresh_interval_minutes: u64,
    #[serde(default = "default_token_poll_interval")]
    pub token_poll_interval_seconds: u64,
}

impl Default for PluginConfig {
    fn default() -> Self {
        crate::storage::create_default_plugin_config()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SessionBucket {
    pub session_key: String,
    pub app_id: TrackedAppId,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window_address: Option<String>,
    #[serde(rename = "accumulatedUSD")]
    pub accumulated_usd: f64,
    pub session_count: u64,
    #[serde(rename = "totalSpentUSD")]
    pub total_spent_usd: f64,
    #[serde(rename = "inputCostUSD", default)]
    pub input_cost_usd: f64,
    #[serde(rename = "cacheWriteCostUSD", default)]
    pub cache_write_cost_usd: f64,
    #[serde(rename = "cacheReadCostUSD", default)]
    pub cache_read_cost_usd: f64,
    #[serde(rename = "outputCostUSD", default)]
    pub output_cost_usd: f64,
    pub total_input_tokens: u64,
    pub total_cache_write_tokens: u64,
    pub total_cache_read_tokens: u64,
    pub total_output_tokens: u64,
    pub total_thinking_tokens: u64,
    pub last_model: String,
    pub provenance_label: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RecordedTurn {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app_id: Option<TrackedAppId>,
    pub timestamp: String,
    pub conversation_id: String,
    pub model: String,
    pub matched_model_id: String,
    pub match_type: ModelMatchType,
    pub provenance_label: String,
    pub uncached_input_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    #[serde(rename = "inputCostUSD", default)]
    pub input_cost_usd: f64,
    #[serde(rename = "cacheWriteCostUSD", default)]
    pub cache_write_cost_usd: f64,
    #[serde(rename = "cacheReadCostUSD", default)]
    pub cache_read_cost_usd: f64,
    #[serde(rename = "outputCostUSD", default)]
    pub output_cost_usd: f64,
    #[serde(rename = "costUSD")]
    pub cost_usd: f64,
    pub is_subagent: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PendingTurnState {
    pub conversation_id: String,
    pub uncached_input_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    #[serde(rename = "inputCostUSD", default)]
    pub input_cost_usd: f64,
    #[serde(rename = "cacheWriteCostUSD", default)]
    pub cache_write_cost_usd: f64,
    #[serde(rename = "cacheReadCostUSD", default)]
    pub cache_read_cost_usd: f64,
    #[serde(rename = "outputCostUSD", default)]
    pub output_cost_usd: f64,
    #[serde(rename = "costUSD")]
    pub cost_usd: f64,
    pub subagent_step_count: u64,
    pub model: String,
    pub provenance_label: String,
    pub spawned_in_turn: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PluginState {
    #[serde(rename = "accumulatedUSD")]
    pub accumulated_usd: f64,
    pub session_count: u64,
    #[serde(rename = "totalSpentUSD")]
    pub total_spent_usd: f64,
    #[serde(rename = "totalInputCostUSD", default)]
    pub total_input_cost_usd: f64,
    #[serde(rename = "totalCacheWriteCostUSD", default)]
    pub total_cache_write_cost_usd: f64,
    #[serde(rename = "totalCacheReadCostUSD", default)]
    pub total_cache_read_cost_usd: f64,
    #[serde(rename = "totalOutputCostUSD", default)]
    pub total_output_cost_usd: f64,
    pub total_input_tokens: u64,
    pub total_cache_write_tokens: u64,
    pub total_cache_read_tokens: u64,
    pub total_output_tokens: u64,
    pub total_thinking_tokens: u64,
    pub cursors: BTreeMap<String, Vec<u64>>,
    pub pending_turn: Option<PendingTurnState>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub pending_turns: BTreeMap<String, PendingTurnState>,
    pub recent_turns: Vec<RecordedTurn>,
    pub sessions: BTreeMap<String, SessionBucket>,
    pub cli_pools: BTreeMap<String, SessionBucket>,
    pub active_date: String,
    pub window_to_session: BTreeMap<String, String>,
    pub last_quota_snapshot: Option<UsageQuotaSnapshot>,
    pub updated_at: String,
}

// ----------------------------------------------------------------------------
// Daily Usage Ledger & End-of-Day Summary
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct DailyBreakdownEntry {
    #[serde(rename = "totalSpentUSD")]
    pub total_spent_usd: f64,
    #[serde(rename = "inputCostUSD", default)]
    pub input_cost_usd: f64,
    #[serde(rename = "cacheWriteCostUSD", default)]
    pub cache_write_cost_usd: f64,
    #[serde(rename = "cacheReadCostUSD", default)]
    pub cache_read_cost_usd: f64,
    #[serde(rename = "outputCostUSD", default)]
    pub output_cost_usd: f64,
    pub total_tokens: u64,
    #[serde(default)]
    pub input_tokens: u64,
    #[serde(default)]
    pub cache_write_tokens: u64,
    #[serde(default)]
    pub cache_read_tokens: u64,
    #[serde(default)]
    pub output_tokens: u64,
    #[serde(default)]
    pub thinking_tokens: u64,
    pub turn_count: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct DailyUsageRecord {
    pub date: String,
    #[serde(rename = "totalSpentUSD")]
    pub total_spent_usd: f64,
    #[serde(rename = "inputCostUSD", default)]
    pub input_cost_usd: f64,
    #[serde(rename = "cacheWriteCostUSD", default)]
    pub cache_write_cost_usd: f64,
    #[serde(rename = "cacheReadCostUSD", default)]
    pub cache_read_cost_usd: f64,
    #[serde(rename = "outputCostUSD", default)]
    pub output_cost_usd: f64,
    pub total_tokens: u64,
    pub input_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    pub turn_count: u64,
    pub by_app: BTreeMap<String, DailyBreakdownEntry>,
    pub by_model: BTreeMap<String, DailyBreakdownEntry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct MonthlySummaryRow {
    pub month: String,
    #[serde(rename = "totalSpentUSD")]
    pub total_spent_usd: f64,
    pub total_tokens: u64,
    pub input_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    pub turn_count: u64,
    pub active_days: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct DailyHistoryFile {
    pub days: BTreeMap<String, DailyUsageRecord>,
    pub last_active_date: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_notified_date: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct DailyConversionMetrics {
    pub exact_units: f64,
    pub whole_count: u64,
    #[serde(rename = "remainderUSD")]
    pub remainder_usd: f64,
    pub fill_ratio: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct DailySummaryPayload {
    pub date: String,
    pub is_catchup: bool,
    #[serde(rename = "totalSpentUSD")]
    pub total_spent_usd: f64,
    pub total_tokens: u64,
    pub turn_count: u64,
    pub exact_units: f64,
    pub whole_count: u64,
    pub item: CatalogItem,
    pub top_apps: Vec<(String, f64, u64)>,
    pub top_models: Vec<(String, f64, u64)>,
}

// ----------------------------------------------------------------------------
// IPC Overlay Events & Hook Payloads
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OverlayConfigSlice {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selected_item_id: Option<String>,
    pub currency: CurrencyCode,
    #[serde(default = "default_vnd_rate")]
    pub vnd_rate: f64,
    pub theme: ThemeMode,
    pub language: LanguageCode,
    pub ui_scale: UiScale,
    pub reduced_fx: bool,
    pub audio: AudioSettings,
    pub always_show_icon: bool,
    pub offline_manual_pricing: bool,
    #[serde(default = "default_true")]
    pub auto_pricing_sync: bool,
    #[serde(default = "default_pricing_sync_interval")]
    pub pricing_sync_interval_minutes: u64,
    #[serde(default = "default_true")]
    pub show_count_badge: bool,
    pub fall_distance_px: u32,
    pub default_icon_anchor: RelativeAnchor,
    pub window_icon_offsets: BTreeMap<String, RelativeAnchor>,
    pub hidden_icons: BTreeMap<String, String>,
    pub components: ComponentVisibilityConfig,
    pub quota_scope: QuotaScope,
    pub rain_scope: RainScope,
    #[serde(default = "default_true")]
    pub daily_reset_overlay_at_midnight: bool,
}

impl Default for OverlayConfigSlice {
    fn default() -> Self {
        Self {
            selected_item_id: Some("pho-viet".to_string()),
            currency: CurrencyCode::USD,
            vnd_rate: DEFAULT_VND_RATE,
            theme: ThemeMode::Light,
            language: LanguageCode::Vi,
            ui_scale: UiScale::Default,
            reduced_fx: false,
            audio: AudioSettings::default(),
            always_show_icon: false,
            offline_manual_pricing: false,
            auto_pricing_sync: true,
            pricing_sync_interval_minutes: 1440,
            show_count_badge: true,
            fall_distance_px: 0,
            default_icon_anchor: RelativeAnchor::default(),
            window_icon_offsets: BTreeMap::new(),
            hidden_icons: BTreeMap::new(),
            components: ComponentVisibilityConfig::default(),
            quota_scope: QuotaScope::PerSession,
            rain_scope: RainScope::CliWindow,
            daily_reset_overlay_at_midnight: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum OverlayEvent {
    #[serde(rename = "turn_delta", rename_all = "camelCase")]
    TurnDelta {
        timestamp: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        session_key: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        app_id: Option<TrackedAppId>,
        #[serde(skip_serializing_if = "Option::is_none")]
        window_address: Option<String>,
        #[serde(rename = "deltaCostUSD")]
        delta_cost_usd: f64,
        delta_tokens: u64,
        model: String,
        provenance_label: String,
        spawn_count: u64,
        #[serde(rename = "accumulatedUSD")]
        accumulated_usd: f64,
        session_count: u64,
        #[serde(rename = "totalSpentUSD")]
        total_spent_usd: f64,
        fill_ratio: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        session_bucket: Option<SessionBucket>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        cli_pool_bucket: Option<SessionBucket>,
        item: CatalogItem,
        quota: Option<UsageQuotaSnapshot>,
        config: OverlayConfigSlice,
    },
    #[serde(rename = "session_bound", rename_all = "camelCase")]
    SessionBound {
        session_key: String,
        app_id: TrackedAppId,
        window_address: String,
        session: SessionBucket,
        item: CatalogItem,
    },
    #[serde(rename = "config_updated", rename_all = "camelCase")]
    ConfigUpdated {
        config: serde_json::Value,
        item: CatalogItem,
        #[serde(skip_serializing_if = "Option::is_none")]
        custom_items: Option<Vec<CatalogItem>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        state: Option<PluginState>,
    },
    #[serde(rename = "state_reset", rename_all = "camelCase")]
    StateReset {
        #[serde(skip_serializing_if = "Option::is_none")]
        session_key: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        window_address: Option<String>,
        item: CatalogItem,
        state: PluginState,
    },
    #[serde(rename = "test_rain", rename_all = "camelCase")]
    TestRain {
        spawn_count: u64,
        #[serde(skip_serializing_if = "Option::is_none")]
        session_key: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        window_address: Option<String>,
        item: CatalogItem,
        config: OverlayConfigSlice,
    },
    #[serde(rename = "daily_summary", rename_all = "camelCase")]
    DailySummary {
        summary: DailySummaryPayload,
    },
    #[serde(rename = "ping")]
    Ping,
    #[serde(rename = "quit")]
    Quit,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AgyHookPayload {
    pub conversation_id: Option<String>,
    pub transcript_path: Option<String>,
    pub artifact_directory_path: Option<String>,
    pub workspace_paths: Option<Vec<String>>,
    pub model_name: Option<String>,
    pub last_user_input: Option<String>,
    pub hook_event_name: Option<String>,
    pub cwd: Option<String>,
    pub termination_reason: Option<String>,
    pub fully_idle: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct HookSystemMessageMetadata {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_markdown: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HookSystemMessageInner {
    pub system_message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metadata: Option<HookSystemMessageMetadata>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HookInjectStep {
    pub system_message: HookSystemMessageInner,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HookOutputPayload {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inject_steps: Option<Vec<HookInjectStep>>,
}
