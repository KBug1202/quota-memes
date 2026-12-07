pub mod antigravity;
pub mod claude_code;
pub mod codex;
pub mod gemini_cli;
pub mod ide_ext;

use crate::models::{AdapterContext, AdapterReadResult};
use std::collections::BTreeMap;

pub trait TranscriptAdapter: Send + Sync {
    fn id(&self) -> &'static str;
    fn name(&self) -> &'static str;
    fn can_handle(&self, context: &AdapterContext) -> bool;
    fn read_turn_deltas(
        &self,
        context: &AdapterContext,
        cursors: &BTreeMap<String, Vec<u64>>,
    ) -> AdapterReadResult;
}

pub fn all_adapters() -> Vec<Box<dyn TranscriptAdapter>> {
    vec![
        Box::new(antigravity::AntigravityAdapter),
        Box::new(claude_code::ClaudeCodeAdapter),
        Box::new(codex::CodexAdapter),
        Box::new(gemini_cli::GeminiCliAdapter),
        Box::new(ide_ext::IdeExtAdapter),
    ]
}

pub fn cursor_key_for(prefix: Option<&str>, conv_id: &str) -> String {
    match prefix.map(str::trim).filter(|p| !p.is_empty()) {
        Some(p) => format!("{p}:{conv_id}"),
        None => conv_id.to_string(),
    }
}

/// Reads previously seen step indices from the namespaced cursor key first,
/// falling back to the legacy bare `conv_id` key so upgrades never double-count history.
pub fn read_cursor_steps(
    cursors: &BTreeMap<String, Vec<u64>>,
    prefix: Option<&str>,
    conv_id: &str,
) -> Vec<u64> {
    let key = cursor_key_for(prefix, conv_id);
    if let Some(steps) = cursors.get(&key) {
        return steps.clone();
    }
    if key != conv_id {
        if let Some(legacy) = cursors.get(conv_id) {
            return legacy.clone();
        }
    }
    Vec::new()
}

pub fn select_adapter(context: &AdapterContext) -> Box<dyn TranscriptAdapter> {
    for adapter in all_adapters() {
        if adapter.can_handle(context) {
            return adapter;
        }
    }
    Box::new(antigravity::AntigravityAdapter)
}
