#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use quota_core::ipc::is_overlay_running;
use quota_core::storage::resolve_plugin_root;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;

const OVERLAY_BIN: &str = "quota-meme-overlay";
const STUDIO_BIN: &str = "quota-meme-studio";
const READINESS_POLL_ATTEMPTS: usize = 6;
const READINESS_POLL_INTERVAL: Duration = Duration::from_millis(100);

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LaunchMode {
    Default,
    OverlayOnly,
    StudioOnly,
}

fn parse_launch_mode<I, S>(args: I) -> LaunchMode
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut mode = LaunchMode::Default;
    for arg in args {
        match arg.as_ref() {
            "--overlay-only" => mode = LaunchMode::OverlayOnly,
            "--studio-only" => mode = LaunchMode::StudioOnly,
            _ => {}
        }
    }
    mode
}

fn binary_filename(base_name: &str) -> String {
    format!("{}{}", base_name, std::env::consts::EXE_SUFFIX)
}

fn resolve_sibling_binary_in(
    exe_dir: Option<&Path>,
    plugin_root: Option<&Path>,
    base_name: &str,
) -> Option<PathBuf> {
    let filename = binary_filename(base_name);

    if let Some(dir) = exe_dir {
        let candidate = dir.join(&filename);
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    if let Some(root) = plugin_root {
        let candidate = root.join("bin").join(&filename);
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    None
}

fn resolve_sibling_binary(base_name: &str) -> Option<PathBuf> {
    let current_exe = std::env::current_exe().ok();
    let exe_dir = current_exe.as_deref().and_then(Path::parent);
    let plugin_root = resolve_plugin_root();
    resolve_sibling_binary_in(exe_dir, plugin_root.as_deref(), base_name)
}

fn spawn_detached(bin: &Path) -> std::io::Result<()> {
    let mut cmd = Command::new(bin);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let _child = cmd.spawn()?;
    Ok(())
}

fn wait_for_overlay_ready() {
    for _ in 0..READINESS_POLL_ATTEMPTS {
        thread::sleep(READINESS_POLL_INTERVAL);
        if is_overlay_running(None) {
            break;
        }
    }
}

fn main() {
    let mode = parse_launch_mode(std::env::args().skip(1));

    if mode != LaunchMode::StudioOnly && !is_overlay_running(None) {
        if let Some(overlay_bin) = resolve_sibling_binary(OVERLAY_BIN) {
            if spawn_detached(&overlay_bin).is_ok() {
                wait_for_overlay_ready();
            }
        }
    }

    if mode != LaunchMode::OverlayOnly {
        if let Some(studio_bin) = resolve_sibling_binary(STUDIO_BIN) {
            let _ = spawn_detached(&studio_bin);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "quota-launcher-test-{}-{}-{}",
            label,
            std::process::id(),
            nanos
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    #[test]
    fn parse_launch_mode_default_when_empty() {
        let args: [&str; 0] = [];
        assert_eq!(parse_launch_mode(args), LaunchMode::Default);
    }

    #[test]
    fn parse_launch_mode_overlay_only() {
        assert_eq!(
            parse_launch_mode(["--overlay-only"]),
            LaunchMode::OverlayOnly
        );
    }

    #[test]
    fn parse_launch_mode_studio_only() {
        assert_eq!(parse_launch_mode(["--studio-only"]), LaunchMode::StudioOnly);
    }

    #[test]
    fn parse_launch_mode_ignores_unknown_flags() {
        assert_eq!(
            parse_launch_mode(["--unknown", "foo"]),
            LaunchMode::Default
        );
        assert_eq!(
            parse_launch_mode(["--unknown", "--overlay-only", "--extra"]),
            LaunchMode::OverlayOnly
        );
    }

    #[test]
    fn parse_launch_mode_last_flag_wins() {
        assert_eq!(
            parse_launch_mode(["--overlay-only", "--studio-only"]),
            LaunchMode::StudioOnly
        );
        assert_eq!(
            parse_launch_mode(["--studio-only", "--overlay-only"]),
            LaunchMode::OverlayOnly
        );
    }

    #[test]
    fn resolve_prefers_exe_dir_over_plugin_root_bin() {
        let root = make_temp_dir("prefer-exe");
        let exe_dir = root.join("exe");
        let plugin_root = root.join("plugin");
        let plugin_bin = plugin_root.join("bin");
        fs::create_dir_all(&exe_dir).unwrap();
        fs::create_dir_all(&plugin_bin).unwrap();

        let filename = binary_filename(OVERLAY_BIN);
        let exe_candidate = exe_dir.join(&filename);
        let fallback_candidate = plugin_bin.join(&filename);
        fs::write(&exe_candidate, b"exe").unwrap();
        fs::write(&fallback_candidate, b"fallback").unwrap();

        let resolved =
            resolve_sibling_binary_in(Some(&exe_dir), Some(&plugin_root), OVERLAY_BIN);
        assert_eq!(resolved, Some(exe_candidate));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn resolve_falls_back_to_plugin_root_bin() {
        let root = make_temp_dir("fallback-bin");
        let exe_dir = root.join("exe");
        let plugin_root = root.join("plugin");
        let plugin_bin = plugin_root.join("bin");
        fs::create_dir_all(&exe_dir).unwrap();
        fs::create_dir_all(&plugin_bin).unwrap();

        let filename = binary_filename(STUDIO_BIN);
        let fallback_candidate = plugin_bin.join(&filename);
        fs::write(&fallback_candidate, b"fallback").unwrap();

        let resolved =
            resolve_sibling_binary_in(Some(&exe_dir), Some(&plugin_root), STUDIO_BIN);
        assert_eq!(resolved, Some(fallback_candidate));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn resolve_returns_none_when_missing_or_directory() {
        let root = make_temp_dir("missing-or-dir");
        let exe_dir = root.join("exe");
        let plugin_root = root.join("plugin");
        fs::create_dir_all(&exe_dir).unwrap();
        fs::create_dir_all(&plugin_root).unwrap();

        // A directory with the binary name should not match as a file.
        let dir_named_like_bin = exe_dir.join(binary_filename(OVERLAY_BIN));
        fs::create_dir_all(&dir_named_like_bin).unwrap();

        let resolved =
            resolve_sibling_binary_in(Some(&exe_dir), Some(&plugin_root), OVERLAY_BIN);
        assert_eq!(resolved, None);

        let _ = fs::remove_dir_all(&root);
    }
}
