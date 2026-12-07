use crate::adapters::{cursor_key_for, read_cursor_steps, TranscriptAdapter};
use crate::models::{AdapterContext, AdapterReadResult, TurnDelta};
use chrono::Utc;
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;

#[derive(Debug, Deserialize)]
struct CodexTokenUsage {
    input_tokens: Option<f64>,
    cached_input_tokens: Option<f64>,
    output_tokens: Option<f64>,
    reasoning_output_tokens: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct CodexPayloadInfo {
    last_token_usage: Option<CodexTokenUsage>,
}

#[derive(Debug, Deserialize)]
struct CodexPayload {
    #[serde(rename = "type")]
    kind: Option<String>,
    model: Option<String>,
    info: Option<CodexPayloadInfo>,
    usage: Option<CodexTokenUsage>,
}

#[derive(Debug, Deserialize)]
struct RawCodexLine {
    timestamp: Option<String>,
    payload: Option<CodexPayload>,
    model: Option<String>,
}

fn safe_non_neg(v: Option<f64>) -> u64 {
    match v {
        Some(n) if n.is_finite() && n > 0.0 => n.round() as u64,
        _ => 0,
    }
}

pub struct CodexAdapter;

impl TranscriptAdapter for CodexAdapter {
    fn id(&self) -> &'static str {
        "codex-cli"
    }

    fn name(&self) -> &'static str {
        "OpenAI Codex CLI"
    }

    fn can_handle(&self, context: &AdapterContext) -> bool {
        if context.transcript_path.is_empty() {
            return false;
        }
        context.transcript_path.contains(".codex") && context.transcript_path.ends_with(".jsonl")
    }

    fn read_turn_deltas(
        &self,
        context: &AdapterContext,
        cursors: &BTreeMap<String, Vec<u64>>,
    ) -> AdapterReadResult {
        let conv_id = if context.conversation_id.is_empty() {
            "codex-main".to_string()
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

        let mut current_model = context
            .model_name
            .clone()
            .unwrap_or_else(|| "gpt-4.1".to_string());

        for (i, raw_line) in raw.lines().enumerate() {
            let line = raw_line.trim();
            if line.is_empty() {
                continue;
            }
            let Ok(parsed) = serde_json::from_str::<RawCodexLine>(line) else {
                continue;
            };

            if let Some(m) = parsed
                .payload
                .as_ref()
                .and_then(|p| p.model.as_deref())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
            {
                current_model = m.to_string();
                latest_main_model = Some(current_model.clone());
            } else if let Some(m) = parsed
                .model
                .as_deref()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
            {
                current_model = m.to_string();
                latest_main_model = Some(current_model.clone());
            }

            let usage = parsed.payload.and_then(|p| {
                if p.kind.as_deref() == Some("token_count") {
                    p.info.and_then(|info| info.last_token_usage).or(p.usage)
                } else {
                    p.usage
                }
            });

            let Some(usage) = usage else {
                continue;
            };
            latest_main_model = Some(current_model.clone());

            let idx = i as u64;
            if !seen_set.insert(idx) {
                continue;
            }

            let total_in = safe_non_neg(usage.input_tokens);
            let cached_in = safe_non_neg(usage.cached_input_tokens);
            let uncached_input_tokens = total_in.saturating_sub(cached_in);
            let output_tokens = safe_non_neg(usage.output_tokens);
            let thinking_tokens = safe_non_neg(usage.reasoning_output_tokens);

            if uncached_input_tokens + cached_in + output_tokens + thinking_tokens == 0 {
                continue;
            }

            deltas.push(TurnDelta {
                adapter_id: "codex-cli".to_string(),
                conversation_id: conv_id.clone(),
                step_index: idx,
                model: current_model.clone(),
                uncached_input_tokens,
                cache_write_tokens: 0,
                cache_read_tokens: cached_in,
                output_tokens,
                thinking_tokens,
                status: "DONE".to_string(),
                created_at: parsed.timestamp.unwrap_or_else(|| Utc::now().to_rfc3339()),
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
