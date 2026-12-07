use crate::adapters::{cursor_key_for, read_cursor_steps, TranscriptAdapter};
use crate::models::{AdapterContext, AdapterReadResult, TurnDelta};
use chrono::Utc;
use regex::Regex;
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const MAX_SUBAGENT_DEPTH: usize = 6;

#[derive(Debug, Deserialize)]
struct RawAgyEntry {
    step_index: Option<u64>,
    source: Option<String>,
    status: Option<String>,
    created_at: Option<String>,
    model: Option<String>,
    input_tokens: Option<f64>,
    cache_read_tokens: Option<f64>,
    cache_write_tokens: Option<f64>,
    output_tokens: Option<f64>,
    thinking_tokens: Option<f64>,
    content: Option<String>,
    tool_calls: Option<Vec<Value>>,
}

#[derive(Debug, Clone)]
pub struct DiscoveredSubagent {
    pub conversation_id: String,
    pub transcript_path: String,
}

#[derive(Debug, Clone)]
pub struct ParsedTranscriptFile {
    pub deltas: Vec<TurnDelta>,
    pub new_seen_steps: Vec<u64>,
    pub is_terminal_turn: bool,
    pub latest_model: Option<String>,
    pub subagents: Vec<DiscoveredSubagent>,
}

fn subagent_block_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r#"(?is)Created the following subagent:\s*\{.*?"conversationId"\s*:\s*"([0-9a-f-]{36})".*?\}"#,
        )
        .expect("valid subagent block regex")
    })
}

fn log_uri_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?i)"logAbsoluteUri"\s*:\s*"file://([^"]+)""#).expect("valid log uri regex")
    })
}

fn swarm_added_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?is)"status"\s*:\s*"added"[^}]*"conversation_id"\s*:\s*"([0-9a-f-]{36})""#)
            .expect("valid swarm added regex")
    })
}

fn swarm_ids_array_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?is)"conversation_ids"\s*:\s*\[([^\]]+)\]"#)
            .expect("valid swarm ids array regex")
    })
}

fn uuid_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}").expect("valid uuid regex"))
}

fn conversation_uri_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)conversation://([0-9a-f-]{36})").expect("valid conversation uri regex")
    })
}

fn safe_non_neg(val: Option<f64>) -> u64 {
    match val {
        Some(v) if v.is_finite() && v > 0.0 => v.round() as u64,
        _ => 0,
    }
}

fn derive_conv_and_brain_dir(transcript_path: &str) -> (Option<PathBuf>, Option<PathBuf>) {
    // Expected: <brainDir>/<conversationId>/.system_generated/logs/transcript.jsonl
    let normalized = transcript_path.replace('\\', "/");
    let marker = "/.system_generated/logs/";
    let Some(idx) = normalized.find(marker) else {
        return (None, None);
    };
    let conv_dir = PathBuf::from(&normalized[..idx]);
    let brain_dir = conv_dir.parent().map(|p| p.to_path_buf());
    (Some(conv_dir), brain_dir)
}

fn child_transcript_path(brain_dir: &Path, conv_id: &str) -> String {
    brain_dir
        .join(conv_id)
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl")
        .to_string_lossy()
        .into_owned()
}

/// Discovers direct child conversation IDs from:
/// - `<convDir>/.system_generated/subagents/*.json` (`"conversationId"`)
/// - `<convDir>/.system_generated/swarm/members.json` (`members[*]."conversation_id"`)
pub fn discover_direct_children(conv_dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut push_uuid = |raw: &str| {
        let trimmed = raw.trim();
        if trimmed.len() == 36 && uuid_regex().is_match(trimmed) && seen.insert(trimmed.to_string())
        {
            out.push(trimmed.to_string());
        }
    };

    // (a) <convDir>/.system_generated/subagents/*.json
    let subagents_dir = conv_dir.join(".system_generated").join("subagents");
    if let Ok(entries) = fs::read_dir(&subagents_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&p) {
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    if let Some(id) = val
                        .get("conversationId")
                        .or_else(|| val.get("conversation_id"))
                        .and_then(|v| v.as_str())
                    {
                        push_uuid(id);
                    }
                }
            }
        }
    }

    // (b) <convDir>/.system_generated/swarm/members.json
    let members_path = conv_dir
        .join(".system_generated")
        .join("swarm")
        .join("members.json");
    if let Ok(raw) = fs::read_to_string(&members_path) {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            if let Some(members) = val.get("members") {
                match members {
                    Value::Object(map) => {
                        for member in map.values() {
                            if let Some(id) = member
                                .get("conversation_id")
                                .or_else(|| member.get("conversationId"))
                                .and_then(|v| v.as_str())
                            {
                                push_uuid(id);
                            }
                        }
                    }
                    Value::Array(arr) => {
                        for member in arr {
                            if let Some(id) = member
                                .get("conversation_id")
                                .or_else(|| member.get("conversationId"))
                                .and_then(|v| v.as_str())
                            {
                                push_uuid(id);
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    out
}

fn discover_subagents_in_content(
    content: &str,
    brain_dir: Option<&Path>,
) -> Vec<DiscoveredSubagent> {
    let mut results = Vec::new();

    // 1. Original "Created the following subagent:" block
    if content.contains("Created the following subagent:") {
        for caps in subagent_block_regex().captures_iter(content) {
            let conv_id = caps[1].to_string();
            let block = &caps[0];
            let mut child_path = log_uri_regex()
                .captures(block)
                .map(|c| c[1].to_string())
                .unwrap_or_default();
            // Strip leading '/' on Windows file:///C:/... URIs
            let bytes = child_path.as_bytes();
            if bytes.len() >= 3
                && bytes[0] == b'/'
                && bytes[1].is_ascii_alphabetic()
                && bytes[2] == b':'
            {
                child_path = child_path[1..].to_string();
            }
            if child_path.is_empty() {
                if let Some(bd) = brain_dir {
                    child_path = child_transcript_path(bd, &conv_id);
                }
            }
            if !conv_id.is_empty() && !child_path.is_empty() {
                results.push(DiscoveredSubagent {
                    conversation_id: conv_id,
                    transcript_path: child_path,
                });
            }
        }
    }

    // 2. Swarm "status": "added" ... "conversation_id": "<uuid>" and "conversation_ids": [...]
    if let Some(bd) = brain_dir {
        if content.contains("conversation_id") {
            for caps in swarm_added_regex().captures_iter(content) {
                let conv_id = caps[1].to_string();
                let child_path = child_transcript_path(bd, &conv_id);
                results.push(DiscoveredSubagent {
                    conversation_id: conv_id,
                    transcript_path: child_path,
                });
            }
            for caps in swarm_ids_array_regex().captures_iter(content) {
                let inner = &caps[1];
                for m in uuid_regex().find_iter(inner) {
                    let conv_id = m.as_str().to_string();
                    let child_path = child_transcript_path(bd, &conv_id);
                    results.push(DiscoveredSubagent {
                        conversation_id: conv_id,
                        transcript_path: child_path,
                    });
                }
            }
        }

        // 3. Workflow/agent link: conversation://<uuid>
        if content.contains("conversation://") {
            for caps in conversation_uri_regex().captures_iter(content) {
                let conv_id = caps[1].to_string();
                let child_path = child_transcript_path(bd, &conv_id);
                results.push(DiscoveredSubagent {
                    conversation_id: conv_id,
                    transcript_path: child_path,
                });
            }
        }
    }

    results
}

pub fn parse_antigravity_transcript_file(
    file_path: &str,
    conversation_id: &str,
    seen_steps: &[u64],
    is_subagent: bool,
    fallback_model: &str,
) -> ParsedTranscriptFile {
    let mut seen_set: HashSet<u64> = seen_steps.iter().copied().collect();
    let mut deltas = Vec::new();
    let mut subagents = Vec::new();
    let mut is_terminal_turn = false;
    let mut latest_model: Option<String> = None;

    if file_path.is_empty() || !Path::new(file_path).exists() {
        let mut sorted: Vec<u64> = seen_set.into_iter().collect();
        sorted.sort_unstable();
        return ParsedTranscriptFile {
            deltas,
            new_seen_steps: sorted,
            is_terminal_turn,
            latest_model,
            subagents,
        };
    }

    let (conv_dir, brain_dir) = derive_conv_and_brain_dir(file_path);
    let mut seen_subagent_ids: HashSet<String> = HashSet::new();
    seen_subagent_ids.insert(conversation_id.to_string());

    // Sources (a) & (b): <convDir>/.system_generated/subagents/*.json & swarm/members.json
    if let (Some(cd), Some(bd)) = (conv_dir.as_deref(), brain_dir.as_deref()) {
        for child_id in discover_direct_children(cd) {
            if seen_subagent_ids.insert(child_id.clone()) {
                subagents.push(DiscoveredSubagent {
                    transcript_path: child_transcript_path(bd, &child_id),
                    conversation_id: child_id,
                });
            }
        }
    }

    let Ok(raw_text) = fs::read_to_string(file_path) else {
        let mut sorted: Vec<u64> = seen_set.into_iter().collect();
        sorted.sort_unstable();
        return ParsedTranscriptFile {
            deltas,
            new_seen_steps: sorted,
            is_terminal_turn,
            latest_model,
            subagents,
        };
    };

    for (i, raw_line) in raw_text.lines().enumerate() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let Ok(entry) = serde_json::from_str::<RawAgyEntry>(line) else {
            continue;
        };

        if let Some(content) = &entry.content {
            let found = discover_subagents_in_content(content, brain_dir.as_deref());
            for sub in found {
                if seen_subagent_ids.insert(sub.conversation_id.clone()) {
                    subagents.push(sub);
                }
            }
        }

        let has_token_numbers = entry.input_tokens.is_some()
            || entry.output_tokens.is_some()
            || entry.cache_read_tokens.is_some()
            || entry.cache_write_tokens.is_some();

        if entry.source.as_deref() != Some("MODEL") || !has_token_numbers {
            continue;
        }

        let step_idx = entry.step_index.unwrap_or(i as u64);
        let model = entry
            .model
            .as_deref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or(fallback_model)
            .to_string();
        latest_model = Some(model.clone());

        let has_tool_calls = entry
            .tool_calls
            .as_ref()
            .map(|tc| !tc.is_empty())
            .unwrap_or(false);
        is_terminal_turn = entry.status.as_deref() == Some("DONE") && !has_tool_calls;

        if seen_set.contains(&step_idx) {
            continue;
        }

        let uncached_input_tokens = safe_non_neg(entry.input_tokens);
        let cache_read_tokens = safe_non_neg(entry.cache_read_tokens);
        let cache_write_tokens = safe_non_neg(entry.cache_write_tokens);
        let output_tokens = safe_non_neg(entry.output_tokens);
        let thinking_tokens = safe_non_neg(entry.thinking_tokens);

        let total_tokens = uncached_input_tokens
            + cache_read_tokens
            + cache_write_tokens
            + output_tokens
            + thinking_tokens;

        seen_set.insert(step_idx);
        if total_tokens == 0 {
            continue;
        }

        deltas.push(TurnDelta {
            adapter_id: "antigravity-cli".to_string(),
            conversation_id: conversation_id.to_string(),
            step_index: step_idx,
            model,
            uncached_input_tokens,
            cache_write_tokens,
            cache_read_tokens,
            output_tokens,
            thinking_tokens,
            status: entry.status.unwrap_or_else(|| "DONE".to_string()),
            created_at: entry.created_at.unwrap_or_else(|| Utc::now().to_rfc3339()),
            is_subagent,
        });
    }

    let mut new_seen_steps: Vec<u64> = seen_set.into_iter().collect();
    new_seen_steps.sort_unstable();

    ParsedTranscriptFile {
        deltas,
        new_seen_steps,
        is_terminal_turn,
        latest_model,
        subagents,
    }
}

pub struct AntigravityAdapter;

impl TranscriptAdapter for AntigravityAdapter {
    fn id(&self) -> &'static str {
        "antigravity-cli"
    }

    fn name(&self) -> &'static str {
        "Antigravity CLI (agy)"
    }

    fn can_handle(&self, context: &AdapterContext) -> bool {
        if context.transcript_path.is_empty() {
            return false;
        }
        context.transcript_path.contains("antigravity")
            || context.transcript_path.ends_with("transcript.jsonl")
    }

    fn read_turn_deltas(
        &self,
        context: &AdapterContext,
        cursors: &BTreeMap<String, Vec<u64>>,
    ) -> AdapterReadResult {
        let mut updated_cursors = cursors.clone();
        let mut all_deltas = Vec::new();
        let mut visited: HashSet<String> = HashSet::new();
        let mut discovered_subagent_ids: Vec<String> = Vec::new();
        let mut discovered_set: HashSet<String> = HashSet::new();

        struct QueueItem {
            conversation_id: String,
            transcript_path: String,
            is_subagent: bool,
            depth: usize,
        }

        let main_conv = if context.conversation_id.is_empty() {
            "main".to_string()
        } else {
            context.conversation_id.clone()
        };

        let mut queue = VecDeque::new();
        queue.push_back(QueueItem {
            conversation_id: main_conv,
            transcript_path: context.transcript_path.clone(),
            is_subagent: false,
            depth: 0,
        });

        let mut is_terminal_turn = false;
        let mut latest_main_model: Option<String> = None;
        let fallback_model = context.model_name.as_deref().unwrap_or("unknown-model");

        while let Some(current) = queue.pop_front() {
            if visited.contains(&current.conversation_id) || current.depth > MAX_SUBAGENT_DEPTH {
                continue;
            }
            visited.insert(current.conversation_id.clone());

            let prev_seen = read_cursor_steps(
                &updated_cursors,
                context.cursor_prefix.as_deref(),
                &current.conversation_id,
            );

            let parsed = parse_antigravity_transcript_file(
                &current.transcript_path,
                &current.conversation_id,
                &prev_seen,
                current.is_subagent,
                fallback_model,
            );

            let ckey = cursor_key_for(
                context.cursor_prefix.as_deref(),
                &current.conversation_id,
            );
            updated_cursors.insert(ckey, parsed.new_seen_steps);
            all_deltas.extend(parsed.deltas);

            if !current.is_subagent {
                is_terminal_turn = parsed.is_terminal_turn;
                latest_main_model = parsed.latest_model;
            }

            if context.include_subagents && current.depth < MAX_SUBAGENT_DEPTH {
                for sub in parsed.subagents {
                    if !visited.contains(&sub.conversation_id) {
                        if discovered_set.insert(sub.conversation_id.clone()) {
                            discovered_subagent_ids.push(sub.conversation_id.clone());
                        }
                        queue.push_back(QueueItem {
                            conversation_id: sub.conversation_id,
                            transcript_path: sub.transcript_path,
                            is_subagent: true,
                            depth: current.depth + 1,
                        });
                    }
                }
            }
        }

        AdapterReadResult {
            deltas: all_deltas,
            updated_cursors,
            is_terminal_turn,
            latest_main_model,
            subagent_ids: discovered_subagent_ids,
        }
    }
}
