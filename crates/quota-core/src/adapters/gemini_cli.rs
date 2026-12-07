use crate::adapters::{cursor_key_for, read_cursor_steps, TranscriptAdapter};
use crate::models::{AdapterContext, AdapterReadResult, TurnDelta};
use chrono::Utc;
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;

#[derive(Debug, Deserialize)]
struct GeminiCliTokens {
    input: Option<f64>,
    output: Option<f64>,
    cached: Option<f64>,
    thoughts: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct GeminiCliMessage {
    timestamp: Option<String>,
    model: Option<String>,
    tokens: Option<GeminiCliTokens>,
}

#[derive(Debug, Deserialize)]
struct RawGeminiCliChat {
    messages: Option<Vec<GeminiCliMessage>>,
}

fn safe_non_neg(v: Option<f64>) -> u64 {
    match v {
        Some(n) if n.is_finite() && n > 0.0 => n.round() as u64,
        _ => 0,
    }
}

pub struct GeminiCliAdapter;

impl TranscriptAdapter for GeminiCliAdapter {
    fn id(&self) -> &'static str {
        "gemini-cli"
    }

    fn name(&self) -> &'static str {
        "Gemini CLI"
    }

    fn can_handle(&self, context: &AdapterContext) -> bool {
        if context.transcript_path.is_empty() {
            return false;
        }
        let normalized = context.transcript_path.replace('\\', "/");
        normalized.contains(".gemini/tmp") && normalized.ends_with(".json")
    }

    fn read_turn_deltas(
        &self,
        context: &AdapterContext,
        cursors: &BTreeMap<String, Vec<u64>>,
    ) -> AdapterReadResult {
        let conv_id = if context.conversation_id.is_empty() {
            "gemini-cli-main".to_string()
        } else {
            context.conversation_id.clone()
        };
        let mut updated_cursors = cursors.clone();
        let mut seen_set: HashSet<u64> =
            read_cursor_steps(&updated_cursors, context.cursor_prefix.as_deref(), &conv_id)
                .into_iter()
                .collect();
        let mut deltas = Vec::new();
        let mut latest_main_model: Option<String> = None;

        if context.transcript_path.is_empty() || !Path::new(&context.transcript_path).exists() {
            return AdapterReadResult {
                deltas,
                updated_cursors,
                is_terminal_turn: false,
                latest_main_model,
                subagent_ids: Vec::new(),
            };
        }

        let Ok(raw) = fs::read_to_string(&context.transcript_path) else {
            return AdapterReadResult {
                deltas,
                updated_cursors,
                is_terminal_turn: false,
                latest_main_model,
                subagent_ids: Vec::new(),
            };
        };

        let Ok(chat) = serde_json::from_str::<RawGeminiCliChat>(&raw) else {
            return AdapterReadResult {
                deltas,
                updated_cursors,
                is_terminal_turn: false,
                latest_main_model,
                subagent_ids: Vec::new(),
            };
        };

        let messages = chat.messages.unwrap_or_default();
        for (i, msg) in messages.into_iter().enumerate() {
            let Some(tokens) = msg.tokens else {
                continue;
            };
            let model = msg
                .model
                .as_deref()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .or_else(|| context.model_name.clone())
                .unwrap_or_else(|| "gemini-2.5-pro".to_string());
            latest_main_model = Some(model.clone());

            let idx = i as u64;
            if !seen_set.insert(idx) {
                continue;
            }

            let total_in = safe_non_neg(tokens.input);
            let cached = safe_non_neg(tokens.cached);
            let uncached_input_tokens = total_in.saturating_sub(cached);
            let output_tokens = safe_non_neg(tokens.output);
            let thinking_tokens = safe_non_neg(tokens.thoughts);

            if uncached_input_tokens + cached + output_tokens + thinking_tokens == 0 {
                continue;
            }

            deltas.push(TurnDelta {
                adapter_id: "gemini-cli".to_string(),
                conversation_id: conv_id.clone(),
                step_index: idx,
                model,
                uncached_input_tokens,
                cache_write_tokens: 0,
                cache_read_tokens: cached,
                output_tokens,
                thinking_tokens,
                status: "DONE".to_string(),
                created_at: msg.timestamp.unwrap_or_else(|| Utc::now().to_rfc3339()),
                is_subagent: false,
            });
        }

        let mut sorted: Vec<u64> = seen_set.into_iter().collect();
        sorted.sort_unstable();
        let ckey = cursor_key_for(context.cursor_prefix.as_deref(), &conv_id);
        updated_cursors.insert(ckey, sorted);

        let is_terminal_turn = !deltas.is_empty();
        AdapterReadResult {
            deltas,
            updated_cursors,
            is_terminal_turn,
            latest_main_model,
            subagent_ids: Vec::new(),
        }
    }
}
