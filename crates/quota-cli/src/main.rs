mod audio;
mod commands;
mod daily_cmd;
mod hook;
mod spawn;

use quota_core::storage::{get_data_dir, load_plugin_config};
use std::process::ExitCode;

fn run() -> i32 {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(cmd) = args.first().map(String::as_str) else {
        let data_dir = get_data_dir();
        commands::print_help(load_plugin_config(&data_dir).language);
        return 0;
    };
    let rest = &args[1..];

    match cmd {
        "help" | "-h" | "--help" => {
            let data_dir = get_data_dir();
            commands::print_help(load_plugin_config(&data_dir).language);
            0
        }
        "hook" => hook::handle_hook(),
        "status" => commands::handle_status(rest),
        "apps" => commands::handle_apps(rest),
        "daily" | "summary" => daily_cmd::handle_daily(rest),
        "summary-period" => daily_cmd::handle_summary_period(rest),
        "quota-scope" => daily_cmd::handle_quota_scope(rest),
        "rain-scope" => daily_cmd::handle_rain_scope(rest),
        "daily-reset" => daily_cmd::handle_daily_reset(rest),
        "daily-summary" => daily_cmd::handle_daily_summary(rest),
        "item" => commands::handle_item(rest),
        "audio" => audio::handle_audio(rest),
        "mute" | "unmute" => audio::handle_audio(&[cmd.to_string()]),
        "fall" => commands::handle_fall(rest),
        "position" => commands::handle_position(rest),
        "inline" | "badge" | "reduced-fx" | "always-show" | "offline" | "auto-sync" => {
            commands::handle_toggle_flag(cmd, rest)
        }
        "sync-interval" => commands::handle_sync_interval(rest),
        "lang" | "language" => commands::handle_lang(rest),
        "icon" => commands::handle_icon(rest),
        "icon-size" => commands::handle_icon_size(rest),
        "icon-opacity" => commands::handle_icon_opacity(rest),
        "component" => commands::handle_component(rest),
        "theme" => commands::handle_theme(rest),
        "currency" => commands::handle_currency(rest),
        "lock" => commands::handle_lock(true),
        "unlock" => commands::handle_lock(false),
        "sync" => commands::handle_sync(rest),
        "recalculate" | "reconvert" | "reprice" => commands::handle_recalculate(rest),
        "reset" => commands::handle_reset(rest),
        "overlay" => commands::handle_overlay(rest),
        "studio" => commands::handle_studio(),
        "watch" => commands::handle_watch(),
        "replay" => hook::handle_replay(rest),
        _ => {
            eprintln!("Không nhận diện được lệnh \"{cmd}\". Chạy \"quota-meme --help\".");
            1
        }
    }
}

fn main() -> ExitCode {
    let code = run();
    if code == 0 {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(code as u8)
    }
}
