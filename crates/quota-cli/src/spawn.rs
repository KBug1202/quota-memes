use quota_core::ipc::is_overlay_running;
use quota_core::storage::{get_data_dir, resolve_plugin_root};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Returns the platform-appropriate executable name (adds `.exe` on Windows).
pub fn exe_name(base: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        format!("{base}.exe")
    }
    #[cfg(not(target_os = "windows"))]
    {
        base.to_string()
    }
}

/// Resolves a sibling binary next to the current `quota-meme` executable.
pub fn sibling_binary_path(base: &str) -> Option<PathBuf> {
    let cur = std::env::current_exe().ok()?;
    let dir = cur.parent()?;
    Some(dir.join(exe_name(base)))
}

/// Spawns a detached child process with null stdio and `CREATE_NO_WINDOW` on Windows.
pub fn spawn_detached(bin: &Path, args: &[&str], data_dir: &Path, plugin_root: Option<&Path>) -> std::io::Result<()> {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .env("QUOTA_MEMES_HOME", data_dir);

    if let Some(root) = plugin_root {
        cmd.env("QUOTA_MEMES_PLUGIN_ROOT", root);
    }

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd.spawn().map(|_| ())
}

/// Hook overlay launcher callback: spawns sibling `quota-meme-overlay[.exe]` if overlay is not running.
pub fn launch_overlay_if_needed(plugin_root: Option<&Path>) {
    if is_overlay_running(None) {
        return;
    }
    let Some(overlay_bin) = sibling_binary_path("quota-meme-overlay") else {
        return;
    };
    if !overlay_bin.is_file() {
        return;
    }
    let data_dir = get_data_dir();
    let resolved_root = plugin_root
        .map(Path::to_path_buf)
        .or_else(resolve_plugin_root);
    let _ = spawn_detached(&overlay_bin, &[], &data_dir, resolved_root.as_deref());
}

/// Hook background quota refresher callback: spawns detached `quota-meme status --refresh-quota --json`.
pub fn spawn_background_quota_refresh(data_dir: &Path, plugin_root: Option<&Path>) {
    let bin = std::env::current_exe()
        .ok()
        .or_else(|| sibling_binary_path("quota-meme"));
    let Some(cli_bin) = bin else {
        return;
    };
    if !cli_bin.is_file() {
        return;
    }
    let _ = spawn_detached(
        &cli_bin,
        &["status", "--refresh-quota", "--json"],
        data_dir,
        plugin_root,
    );
}
