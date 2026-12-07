use crate::adapters::{cursor_key_for, read_cursor_steps, TranscriptAdapter};
use crate::models::{AdapterContext, AdapterReadResult, TurnDelta};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;

#[derive(Debug, Deserialize)]
struct RawClineUiMessage {
    ts: Option<i64>,
    say: Option<String>,
    text: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClineApiReqPayload {
    tokens_in: Option<f64>,
    tokens_out: Option<f64>,
    cache_writes: Option<f64>,
    cache_reads: Option<f64>,
    model: Option<String>,
}

fn safe_non_neg(v: Option<f64>) -> u64 {
    match v {
        Some(n) if n.is_finite() && n > 0.0 => n.round() as u64,
        _ => 0,
    }
}

pub struct IdeExtAdapter;

impl TranscriptAdapter for IdeExtAdapter {
    fn id(&self) -> &'static str {
        "ide-ext"
    }

    fn name(&self) -> &'static str {
        "VS Code / Cursor (Cline & Roo Code)"
    }

    fn can_handle(&self, context: &AdapterContext) -> bool {
        if context.transcript_path.is_empty() {
            return false;
        }
        context.transcript_path.ends_with("ui_messages.json")
            && (context.transcript_path.contains("saoudrizwan.claude-dev")
                || context.transcript_path.contains("rooveterinaryinc.roo-cline"))
    }

    fn read_turn_deltas(
        &self,
        context: &AdapterContext,
        cursors: &BTreeMap<String, Vec<u64>>,
    ) -> AdapterReadResult {
        let conv_id = if context.conversation_id.is_empty() {
            "ide-task".to_string()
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

        let Ok(messages) = serde_json::from_str::<Vec<RawClineUiMessage>>(&raw) else {
            return AdapterReadResult {
                deltas,
                updated_cursors,
                is_terminal_turn: false,
                latest_main_model,
                subagent_ids: Vec::new(),
            };
        };

        for (i, msg) in messages.into_iter().enumerate() {
            if msg.say.as_deref() != Some("api_req_started") {
                continue;
            }
            let Some(text) = msg.text else {
                continue;
            };
            let Ok(payload) = serde_json::from_str::<ClineApiReqPayload>(&text) else {
                continue;
            };

            let uncached_input_tokens = safe_non_neg(payload.tokens_in);
            let output_tokens = safe_non_neg(payload.tokens_out);
            let cache_write_tokens = safe_non_neg(payload.cache_writes);
            let cache_read_tokens = safe_non_neg(payload.cache_reads);

            // CRITICAL: Check zero tokens BEFORE adding to seenSet so in-progress requests are retried
            if uncached_input_tokens + output_tokens + cache_write_tokens + cache_read_tokens == 0 {
                continue;
            }

            let model = payload
                .model
                .as_deref()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .or_else(|| context.model_name.clone())
                .unwrap_or_else(|| "claude-sonnet-4".to_string());
            latest_main_model = Some(model.clone());

            let idx = i as u64;
            if !seen_set.insert(idx) {
                continue;
            }

            let created_at = msg
                .ts
                .and_then(DateTime::from_timestamp_millis)
                .map(|dt| dt.to_rfc3339())
                .unwrap_or_else(|| Utc::now().to_rfc3339());

            deltas.push(TurnDelta {
                adapter_id: "ide-ext".to_string(),
                conversation_id: conv_id.clone(),
                step_index: idx,
                model,
                uncached_input_tokens,
                cache_write_tokens,
                cache_read_tokens,
                output_tokens,
                thinking_tokens: 0,
                status: "DONE".to_string(),
                created_at,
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
