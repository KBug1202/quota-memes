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

pub fn select_adapter(context: &AdapterContext) -> Box<dyn TranscriptAdapter> {
    for adapter in all_adapters() {
        if adapter.can_handle(context) {
            return adapter;
        }
    }
    Box::new(antigravity::AntigravityAdapter)
}
