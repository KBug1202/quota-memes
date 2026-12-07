use crate::models::{HyprMonitor, HyprlandWindowInfo};

#[cfg(target_os = "linux")]
mod platform {
    use crate::models::{HyprMonitor, HyprlandWindowInfo, TrackedAppId};
    use regex::Regex;
    use serde::Deserialize;
    use std::collections::{HashMap, HashSet, VecDeque};
    use std::fs;
    use std::process::{Command, Stdio};
    use std::sync::OnceLock;

    #[derive(Debug, Deserialize)]
    struct RawHyprWorkspace {
        id: Option<i64>,
    }

    #[derive(Debug, Deserialize)]
    struct RawHyprClient {
        address: Option<String>,
        pid: Option<i64>,
        workspace: Option<RawHyprWorkspace>,
        monitor: Option<i64>,
        at: Option<[i32; 2]>,
        size: Option<[i32; 2]>,
        class: Option<String>,
        title: Option<String>,
        mapped: Option<bool>,
        hidden: Option<bool>,
    }

    #[derive(Debug, Deserialize)]
    struct RawHyprMonitor {
        id: Option<i64>,
        name: Option<String>,
        width: Option<i32>,
        height: Option<i32>,
        x: Option<i32>,
        y: Option<i32>,
        scale: Option<f64>,
        #[serde(rename = "activeWorkspace")]
        active_workspace: Option<RawHyprWorkspace>,
        focused: Option<bool>,
    }

    pub fn walk_ancestor_pids(start_pid: u32) -> Vec<u32> {
        let mut pids = Vec::new();
        let mut visited = HashSet::new();
        let mut current = start_pid;

        while current > 1 && !visited.contains(&current) && pids.len() < 32 {
            visited.insert(current);
            pids.push(current);
            let Ok(stat) = fs::read_to_string(format!("/proc/{}/stat", current)) else {
                break;
            };
            let Some(close_paren) = stat.rfind(')') else {
                break;
            };
            let rest = stat.get(close_paren + 2..).unwrap_or("");
            let mut fields = rest.split_whitespace();
            let _state = fields.next();
            let Some(ppid_str) = fields.next() else {
                break;
            };
            let Ok(ppid) = ppid_str.parse::<u32>() else {
                break;
            };
            if ppid <= 1 {
                break;
            }
            current = ppid;
        }
        pids
    }

    fn get_hyprland_clients() -> Vec<RawHyprClient> {
        let Ok(out) = Command::new("hyprctl")
            .args(["clients", "-j"])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
        else {
            return Vec::new();
        };
        if !out.status.success() {
            return Vec::new();
        }
        serde_json::from_slice::<Vec<RawHyprClient>>(&out.stdout).unwrap_or_default()
    }

    pub fn get_hyprland_monitors() -> Vec<HyprMonitor> {
        let Ok(out) = Command::new("hyprctl")
            .args(["monitors", "-j"])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
        else {
            return Vec::new();
        };
        if !out.status.success() {
            return Vec::new();
        }
        let raw = serde_json::from_slice::<Vec<RawHyprMonitor>>(&out.stdout).unwrap_or_default();
        raw.into_iter()
            .map(|m| HyprMonitor {
                id: m.id.unwrap_or(0),
                name: m.name.unwrap_or_default(),
                width: m.width.unwrap_or(0),
                height: m.height.unwrap_or(0),
                x: m.x.unwrap_or(0),
                y: m.y.unwrap_or(0),
                scale: m.scale.unwrap_or(1.0),
                active_workspace_id: m.active_workspace.and_then(|w| w.id).unwrap_or(0),
                focused: m.focused.unwrap_or(false),
            })
            .collect()
    }

    fn to_window_info(
        raw: &RawHyprClient,
        app_id: Option<TrackedAppId>,
        cwd: Option<String>,
    ) -> Option<HyprlandWindowInfo> {
        let address = raw.address.clone()?;
        let pid = raw.pid.filter(|&p| p >= 0)? as u32;
        let [x, y] = raw.at.unwrap_or([0, 0]);
        let [width, height] = raw.size.unwrap_or([0, 0]);
        Some(HyprlandWindowInfo {
            address,
            pid,
            workspace_id: raw.workspace.as_ref().and_then(|w| w.id).unwrap_or(0),
            monitor_id: raw.monitor.unwrap_or(0),
            x,
            y,
            width,
            height,
            class_name: raw.class.clone().unwrap_or_default(),
            title: raw.title.clone().unwrap_or_default(),
            app_id,
            cwd,
        })
    }

    pub fn resolve_hyprland_window_for_pid(start_pid: u32) -> Option<HyprlandWindowInfo> {
        let ancestors: HashSet<u32> = walk_ancestor_pids(start_pid).into_iter().collect();
        if ancestors.is_empty() {
            return None;
        }
        let clients = get_hyprland_clients();
        for c in &clients {
            if let Some(pid) = c.pid.filter(|&p| p >= 0).map(|p| p as u32) {
                if ancestors.contains(&pid) {
                    return to_window_info(c, None, None);
                }
            }
        }
        None
    }

    fn read_proc_children_map() -> (HashMap<u32, Vec<u32>>, HashMap<u32, String>) {
        let mut children_by_ppid: HashMap<u32, Vec<u32>> = HashMap::new();
        let mut comm_by_pid: HashMap<u32, String> = HashMap::new();

        let Ok(entries) = fs::read_dir("/proc") else {
            return (children_by_ppid, comm_by_pid);
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name_str) = name.to_str() else {
                continue;
            };
            let Ok(pid) = name_str.parse::<u32>() else {
                continue;
            };
            let Ok(stat) = fs::read_to_string(format!("/proc/{}/stat", pid)) else {
                continue;
            };
            let (Some(open_p), Some(close_p)) = (stat.find('('), stat.rfind(')')) else {
                continue;
            };
            if close_p <= open_p {
                continue;
            }
            let comm = stat[open_p + 1..close_p].to_lowercase();
            let rest = stat.get(close_p + 2..).unwrap_or("");
            let mut fields = rest.split_whitespace();
            let _state = fields.next();
            comm_by_pid.insert(pid, comm);
            if let Some(ppid) = fields.next().and_then(|s| s.parse::<u32>().ok()) {
                children_by_ppid.entry(ppid).or_default().push(pid);
            }
        }
        (children_by_ppid, comm_by_pid)
    }

    fn detect_app_from_tree(
        root_pid: u32,
        class_name: &str,
        title: &str,
        children_by_ppid: &HashMap<u32, Vec<u32>>,
        comm_by_pid: &HashMap<u32, String>,
    ) -> Option<(TrackedAppId, u32)> {
        static RE_CLAUDE: OnceLock<Regex> = OnceLock::new();
        static RE_CODEX: OnceLock<Regex> = OnceLock::new();
        static RE_GEMINI: OnceLock<Regex> = OnceLock::new();

        let cls = class_name.to_lowercase();
        let ttl = title.to_lowercase();

        if cls.contains("quota-meme") || cls == "quotamemes" || super::is_browser_app(&cls) {
            return None;
        }
        if let Some(app_id) = super::classify_linux_window_class(&cls) {
            return Some((app_id, root_pid));
        }

        let mut queue = VecDeque::new();
        let mut seen = HashSet::new();
        queue.push_back(root_pid);
        seen.insert(root_pid);

        while let Some(pid) = queue.pop_front() {
            let comm = comm_by_pid.get(&pid).map(|s| s.as_str()).unwrap_or("");
            if comm == "agy" || comm.starts_with("antigravity") {
                return Some((TrackedAppId::AntigravityCli, pid));
            }
            if comm == "claude" {
                return Some((TrackedAppId::ClaudeCodeCli, pid));
            }
            if comm == "codex" {
                return Some((TrackedAppId::CodexCli, pid));
            }
            if comm == "gemini" {
                return Some((TrackedAppId::GeminiCli, pid));
            }

            if matches!(comm, "node" | "bun" | "python3") {
                if let Ok(raw) = fs::read(format!("/proc/{}/cmdline", pid)) {
                    let cmdline = String::from_utf8_lossy(&raw)
                        .replace('\0', " ")
                        .to_lowercase();
                    let re_claude = RE_CLAUDE.get_or_init(|| Regex::new(r"\bclaude\b").unwrap());
                    let re_codex = RE_CODEX.get_or_init(|| Regex::new(r"\bcodex\b").unwrap());
                    let re_gemini = RE_GEMINI.get_or_init(|| Regex::new(r"\bgemini\b").unwrap());
                    if re_claude.is_match(&cmdline) && !cmdline.contains("quota-meme") {
                        return Some((TrackedAppId::ClaudeCodeCli, pid));
                    }
                    if re_codex.is_match(&cmdline) {
                        return Some((TrackedAppId::CodexCli, pid));
                    }
                    if re_gemini.is_match(&cmdline) && !cmdline.contains("antigravity") {
                        return Some((TrackedAppId::GeminiCli, pid));
                    }
                }
            }

            if let Some(children) = children_by_ppid.get(&pid) {
                for &child in children {
                    if seen.insert(child) {
                        queue.push_back(child);
                    }
                }
            }
        }

        super::classify_linux_window_title_fallback(&cls, &ttl).map(|app_id| (app_id, root_pid))
    }

    fn read_proc_cwd(pid: u32) -> Option<String> {
        fs::read_link(format!("/proc/{pid}/cwd"))
            .ok()
            .map(|p| p.to_string_lossy().into_owned())
            .filter(|s| !s.is_empty())
    }

    pub fn scan_active_ai_windows() -> Vec<HyprlandWindowInfo> {
        let clients = get_hyprland_clients();
        if clients.is_empty() {
            return Vec::new();
        }
        let (children_by_ppid, comm_by_pid) = read_proc_children_map();
        let mut out = Vec::new();
        for c in &clients {
            if c.hidden == Some(true) || c.mapped == Some(false) {
                continue;
            }
            let Some(pid) = c.pid.filter(|&p| p >= 0).map(|p| p as u32) else {
                continue;
            };
            let detected = detect_app_from_tree(
                pid,
                c.class.as_deref().unwrap_or(""),
                c.title.as_deref().unwrap_or(""),
                &children_by_ppid,
                &comm_by_pid,
            );
            if let Some((app_id, matched_pid)) = detected {
                let cwd = read_proc_cwd(matched_pid);
                if let Some(info) = to_window_info(c, Some(app_id), cwd) {
                    out.push(info);
                }
            }
        }
        out
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use crate::models::{HyprMonitor, HyprlandWindowInfo, TrackedAppId};
    use std::path::Path;
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT, TRUE};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowRect, GetWindowTextLengthW, GetWindowTextW,
        GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    };

    pub fn walk_ancestor_pids(start_pid: u32) -> Vec<u32> {
        vec![start_pid]
    }

    pub fn get_hyprland_monitors() -> Vec<HyprMonitor> {
        Vec::new()
    }

    pub fn resolve_hyprland_window_for_pid(_start_pid: u32) -> Option<HyprlandWindowInfo> {
        None
    }

    fn process_name_for_pid(pid: u32) -> Option<String> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 1024];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut size,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            if !ok || size == 0 {
                return None;
            }
            let full = String::from_utf16_lossy(&buf[..size as usize]);
            Path::new(&full)
                .file_stem()
                .and_then(|s| s.to_str())
                .map(|s| s.to_lowercase())
        }
    }

    unsafe extern "system" fn enum_window_proc(hwnd: HWND, lparam: LPARAM) -> windows::core::BOOL {
        let out = &mut *(lparam.0 as *mut Vec<HyprlandWindowInfo>);
        if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return TRUE;
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return TRUE;
        }
        let mut title_buf = vec![0u16; (len + 1) as usize];
        let written = GetWindowTextW(hwnd, &mut title_buf);
        let title = String::from_utf16_lossy(&title_buf[..written as usize]);

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return TRUE;
        }
        let pname = process_name_for_pid(pid).unwrap_or_default();
        let ltitle = title.to_lowercase();

        let app_id = super::classify_windows_app(&pname, &ltitle);

        let Some(app_id) = app_id else {
            return TRUE;
        };

        let mut rect = RECT::default();
        let _ = GetWindowRect(hwnd, &mut rect);
        let width = (rect.right - rect.left).max(1);
        let height = (rect.bottom - rect.top).max(1);

        out.push(HyprlandWindowInfo {
            address: format!("win:{}", hwnd.0 as usize),
            pid,
            workspace_id: 1,
            monitor_id: 0,
            x: rect.left,
            y: rect.top,
            width,
            height,
            class_name: pname,
            title,
            app_id: Some(app_id),
            cwd: None,
        });
        TRUE
    }

    pub fn scan_active_ai_windows() -> Vec<HyprlandWindowInfo> {
        let mut results: Vec<HyprlandWindowInfo> = Vec::new();
        unsafe {
            let ptr = &mut results as *mut Vec<HyprlandWindowInfo>;
            let _ = EnumWindows(Some(enum_window_proc), LPARAM(ptr as isize));
        }
        results
    }
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
mod platform {
    use crate::models::{HyprMonitor, HyprlandWindowInfo};

    pub fn walk_ancestor_pids(start_pid: u32) -> Vec<u32> {
        vec![start_pid]
    }

    pub fn get_hyprland_monitors() -> Vec<HyprMonitor> {
        Vec::new()
    }

    pub fn resolve_hyprland_window_for_pid(_start_pid: u32) -> Option<HyprlandWindowInfo> {
        None
    }

    pub fn scan_active_ai_windows() -> Vec<HyprlandWindowInfo> {
        Vec::new()
    }
}

pub fn walk_ancestor_pids(start_pid: u32) -> Vec<u32> {
    platform::walk_ancestor_pids(start_pid)
}

pub fn get_hyprland_monitors() -> Vec<HyprMonitor> {
    platform::get_hyprland_monitors()
}

pub fn resolve_hyprland_window_for_pid(start_pid: u32) -> Option<HyprlandWindowInfo> {
    platform::resolve_hyprland_window_for_pid(start_pid)
}

pub fn scan_active_ai_windows() -> Vec<HyprlandWindowInfo> {
    platform::scan_active_ai_windows()
}

/// Returns true when a lowercase window class or executable stem belongs to a web browser.
pub fn is_browser_app(name_lower: &str) -> bool {
    let name = name_lower.trim();
    if name.is_empty() {
        return false;
    }
    name.contains("brave")
        || name.contains("chrome")
        || name.contains("chromium")
        || name.contains("firefox")
        || name.contains("librewolf")
        || name.contains("waterfox")
        || name.contains("floorp")
        || name == "zen"
        || name.starts_with("zen-")
        || name.contains("zen-browser")
        || name.contains("msedge")
        || name.contains("microsoft-edge")
        || name == "edge"
        || name == "opera"
        || name.starts_with("opera-")
        || name.starts_with("opera_")
        || name.contains("vivaldi")
        || name == "arc"
        || name == "safari"
        || name == "qutebrowser"
        || name.contains("thorium")
        || name.contains("tor-browser")
        || name.contains("torbrowser")
        || name == "epiphany"
}

/// Cross-platform classifier for Linux Hyprland window class (lowercase).
pub fn classify_linux_window_class(class_name_lower: &str) -> Option<crate::models::TrackedAppId> {
    use crate::models::TrackedAppId;

    let cls = class_name_lower.trim();
    if cls.contains("quota-meme") || cls == "quotamemes" || is_browser_app(cls) {
        return None;
    }
    if cls.contains("antigravity") {
        return Some(TrackedAppId::AntigravityDesktop);
    }
    if cls == "cursor" || cls.contains("cursor") {
        return Some(TrackedAppId::CursorExt);
    }
    if cls == "code" || cls == "code-oss" || cls.contains("visual studio code") {
        return Some(TrackedAppId::VscodeExt);
    }
    if cls == "claude" || cls == "claude-desktop" || cls.contains("claude") {
        return Some(TrackedAppId::ClaudeCodeCli);
    }
    None
}

/// Cross-platform classifier for Linux Hyprland title fallback (both lowercase).
pub fn classify_linux_window_title_fallback(
    class_name_lower: &str,
    title_lower: &str,
) -> Option<crate::models::TrackedAppId> {
    use crate::models::TrackedAppId;

    let cls = class_name_lower.trim();
    let ttl = title_lower.trim();
    if cls.contains("quota-meme") || cls == "quotamemes" || is_browser_app(cls) {
        return None;
    }
    if ttl == "agy" || ttl.starts_with("agy ") {
        return Some(TrackedAppId::AntigravityCli);
    }
    if ttl.contains("antigravity") {
        return Some(TrackedAppId::AntigravityDesktop);
    }
    None
}

/// Cross-platform classifier for Windows process name + window title (both lowercase).
pub fn classify_windows_app(
    process_name_lower: &str,
    title_lower: &str,
) -> Option<crate::models::TrackedAppId> {
    use crate::models::TrackedAppId;

    let pname = process_name_lower.trim();
    let ltitle = title_lower.trim();

    if pname.contains("quota-meme") || pname == "quotamemes" || ltitle.contains("quota memes") {
        return None;
    }
    if is_browser_app(pname) {
        return None;
    }
    if pname.contains("antigravity") {
        return Some(TrackedAppId::AntigravityDesktop);
    }
    if pname.contains("cursor") {
        return Some(TrackedAppId::CursorExt);
    }
    if pname == "codex" || pname.contains("codex") {
        return Some(TrackedAppId::CodexCli);
    }
    if matches!(
        pname,
        "code" | "code - insiders" | "code-insiders" | "codium" | "vscodium"
    ) {
        return Some(TrackedAppId::VscodeExt);
    }
    if pname == "claude" || pname.contains("claude") {
        return Some(TrackedAppId::ClaudeCodeCli);
    }
    if pname == "gemini" || pname.contains("gemini") {
        return Some(TrackedAppId::GeminiCli);
    }
    if matches!(
        pname,
        "windowsterminal" | "wt" | "pwsh" | "powershell" | "cmd" | "alacritty" | "wezterm-gui" | "mintty"
    ) {
        if ltitle.contains("claude") {
            return Some(TrackedAppId::ClaudeCodeCli);
        }
        if ltitle.contains("codex") {
            return Some(TrackedAppId::CodexCli);
        }
        if ltitle.contains("gemini") && !ltitle.contains("antigravity") {
            return Some(TrackedAppId::GeminiCli);
        }
        return Some(TrackedAppId::AntigravityCli);
    }
    if ltitle.contains("antigravity") {
        return Some(TrackedAppId::AntigravityDesktop);
    }
    None
}
