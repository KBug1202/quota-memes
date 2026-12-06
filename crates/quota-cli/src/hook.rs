use crate::commands;
use crate::spawn::{launch_overlay_if_needed, spawn_background_quota_refresh};
use quota_core::hook_processor::{process_hook_event, ProcessHookDeps};
use quota_core::models::AgyHookPayload;
use quota_core::storage::{get_data_dir, resolve_plugin_root};
use std::io::{self, IsTerminal, Read, Write};
use std::path::{Path, PathBuf};

fn write_empty_json() {
    let mut out = io::stdout().lock();
    let _ = writeln!(out, "{{}}");
}

/// Fail-open hook entrypoint matching `src/cli/hookEntry.ts`.
/// Always prints valid JSON (`{}` on any error) and exits 0.
pub fn handle_hook() -> i32 {
    let run = std::panic::catch_unwind(|| {
        let stdin = io::stdin();
        if stdin.is_terminal() {
            write_empty_json();
            return;
        }

        let mut raw = String::new();
        if stdin.lock().read_to_string(&mut raw).is_err() {
            write_empty_json();
            return;
        }

        let trimmed = raw.trim();
        if trimmed.is_empty() {
            write_empty_json();
            return;
        }

        let Ok(payload) = serde_json::from_str::<AgyHookPayload>(trimmed) else {
            write_empty_json();
            return;
        };

        let data_dir = get_data_dir();
        let plugin_root = resolve_plugin_root();
        let deps = ProcessHookDeps {
            data_dir: Some(data_dir),
            plugin_root,
            overlay_launcher: Some(&launch_overlay_if_needed),
            quota_refresher: Some(&spawn_background_quota_refresh),
            enforce_poll_interval: true,
            ..Default::default()
        };

        let result = process_hook_event(&payload, &deps);
        match serde_json::to_string(&result) {
            Ok(json) => {
                let mut out = io::stdout().lock();
                let _ = writeln!(out, "{json}");
            }
            Err(_) => write_empty_json(),
        }
    });

    if run.is_err() {
        write_empty_json();
    }
    0
}

fn absolutize_path(p: &Path) -> PathBuf {
    if let Ok(canon) = std::fs::canonicalize(p) {
        return canon;
    }
    if p.is_absolute() {
        p.to_path_buf()
    } else if let Ok(cwd) = std::env::current_dir() {
        cwd.join(p)
    } else {
        p.to_path_buf()
    }
}

pub fn handle_replay(args: &[String]) -> i32 {
    let Some(raw_path) = args.first().map(String::as_str) else {
        eprintln!("Vui lòng truyền đường dẫn file transcript.jsonl hợp lệ.");
        return 1;
    };

    let path = Path::new(raw_path);
    if !path.exists() {
        eprintln!("Vui lòng truyền đường dẫn file transcript.jsonl hợp lệ.");
        return 1;
    }

    let abs_path = absolutize_path(path);
    let conv_id = abs_path
        .parent()
        .and_then(Path::parent)
        .and_then(Path::parent)
        .and_then(Path::file_name)
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("replay")
        .to_string();

    let payload = AgyHookPayload {
        hook_event_name: Some("PostInvocation".to_string()),
        conversation_id: Some(conv_id),
        transcript_path: Some(abs_path.to_string_lossy().into_owned()),
        ..Default::default()
    };

    let data_dir = get_data_dir();
    let plugin_root = resolve_plugin_root();
    let deps = ProcessHookDeps {
        data_dir: Some(data_dir),
        plugin_root,
        overlay_launcher: Some(&launch_overlay_if_needed),
        quota_refresher: Some(&spawn_background_quota_refresh),
        ..Default::default()
    };

    let res = process_hook_event(&payload, &deps);
    let md = res
        .inject_steps
        .as_ref()
        .and_then(|steps| steps.first())
        .and_then(|step| step.system_message.metadata.as_ref())
        .and_then(|meta| meta.user_markdown.as_deref());

    if let Some(markdown) = md {
        println!("{markdown}");
        0
    } else {
        commands::handle_status(&[])
    }
}
