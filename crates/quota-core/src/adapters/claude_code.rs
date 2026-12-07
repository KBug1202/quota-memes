use crate::adapters::{cursor_key_for, read_cursor_steps, TranscriptAdapter};
use crate::models::{AdapterContext, AdapterReadResult, TurnDelta};
use chrono::Utc;
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;

#[derive(Debug, Deserialize)]
struct ClaudeCodeUsage {
    input_tokens: Option<f64>,
    cache_creation_input_tokens: Option<f64>,
    cache_read_input_tokens: Option<f64>,
    output_tokens: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct ClaudeCodeMessage {
    model: Option<String>,
    stop_reason: Option<String>,
    usage: Option<ClaudeCodeUsage>,
}

#[derive(Debug, Deserialize)]
struct RawClaudeCodeLine {
    timestamp: Option<String>,
    #[serde(rename = "isSidechain")]
    is_sidechain: Option<bool>,
    message: Option<ClaudeCodeMessage>,
}

fn safe_non_neg(val: Option<f64>) -> u64 {
    match val {
        Some(v) if v.is_finite() && v > 0.0 => v.round() as u64,
        _ => 0,
    }
}

pub struct ClaudeCodeAdapter;

impl TranscriptAdapter for ClaudeCodeAdapter {
    fn id(&self) -> &'static str {
        "claude-code-cli"
    }

    fn name(&self) -> &'static str {
        "Claude Code CLI"
    }

    fn can_handle(&self, context: &AdapterContext) -> bool {
        if context.transcript_path.is_empty() {
            return false;
        }
        context.transcript_path.contains(".claude") && context.transcript_path.ends_with(".jsonl")
    }

    fn read_turn_deltas(
        &self,
        context: &AdapterContext,
        cursors: &BTreeMap<String, Vec<u64>>,
    ) -> AdapterReadResult {
        let conv_id = if context.conversation_id.is_empty() {
            "claude-main".to_string()
        } else {
            context.conversation_id.clone()
        };
        let mut updated_cursors = cursors.clone();
        let mut seen_set: HashSet<u64> =
            read_cursor_steps(&updated_cursors, context.cursor_prefix.as_deref(), &conv_id)
                .into_iter()
                .collect();
        let mut deltas = Vec::new();
        let mut is_terminal_turn = false;
        let mut latest_main_model: Option<String> = None;

        if context.transcript_path.is_empty() || !Path::new(&context.transcript_path).exists() {
            return AdapterReadResult {
                deltas,
                updated_cursors,
                is_terminal_turn,
                latest_main_model,
                subagent_ids: Vec::new(),
            };
        }

        let Ok(raw) = fs::read_to_string(&context.transcript_path) else {
            return AdapterReadResult {
                deltas,
                updated_cursors,
                is_terminal_turn,
                latest_main_model,
                subagent_ids: Vec::new(),
            };
        };

        for (i, raw_line) in raw.lines().enumerate() {
            let line = raw_line.trim();
            if line.is_empty() {
                continue;
            }
            let Ok(parsed) = serde_json::from_str::<RawClaudeCodeLine>(line) else {
                continue;
            };
            let Some(msg) = parsed.message else {
                continue;
            };
            let Some(usage) = msg.usage else {
                continue;
            };

            let model = msg
                .model
                .or_else(|| context.model_name.clone())
                .unwrap_or_else(|| "claude-sonnet-4".to_string());
            latest_main_model = Some(model.clone());
            is_terminal_turn = msg.stop_reason.as_deref() == Some("end_turn");

            let idx = i as u64;
            if !seen_set.insert(idx) {
                continue;
            }

            let uncached_input_tokens = safe_non_neg(usage.input_tokens);
            let cache_write_tokens = safe_non_neg(usage.cache_creation_input_tokens);
            let cache_read_tokens = safe_non_neg(usage.cache_read_input_tokens);
            let output_tokens = safe_non_neg(usage.output_tokens);

            if uncached_input_tokens + cache_write_tokens + cache_read_tokens + output_tokens == 0 {
                continue;
            }

            deltas.push(TurnDelta {
                adapter_id: "claude-code-cli".to_string(),
                conversation_id: conv_id.clone(),
                step_index: idx,
                model,
                uncached_input_tokens,
                cache_write_tokens,
                cache_read_tokens,
                output_tokens,
                thinking_tokens: 0,
                status: "DONE".to_string(),
                created_at: parsed.timestamp.unwrap_or_else(|| Utc::now().to_rfc3339()),
                is_subagent: parsed.is_sidechain.unwrap_or(false),
            });
        }

        let mut sorted: Vec<u64> = seen_set.into_iter().collect();
        sorted.sort_unstable();
        let ckey = cursor_key_for(context.cursor_prefix.as_deref(), &conv_id);
        updated_cursors.insert(ckey, sorted);

        AdapterReadResult {
            deltas,
            updated_cursors,
            is_terminal_turn,
            latest_main_model,
            subagent_ids: Vec::new(),
        }
    }
}
