use std::fs;
use std::path::{Component, Path, PathBuf};

/// Resolve the static UI asset directory: `<plugin_root>/ui` if it exists as a directory,
/// otherwise fallback to `<plugin_root>/../dist`.
pub fn resolve_ui_dir(plugin_root: &Path) -> PathBuf {
    let ui_dir = plugin_root.join("ui");
    if ui_dir.is_dir() {
        return ui_dir;
    }
    plugin_root
        .parent()
        .map(|parent| parent.join("dist"))
        .unwrap_or_else(|| plugin_root.join("..").join("dist"))
}

/// Return the exact MIME type for a static UI asset path.
pub fn mime_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());

    match ext.as_deref() {
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("html") => "text/html; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("json") => "application/json; charset=utf-8",
        Some("png") => "image/png",
        Some("woff2") => "font/woff2",
        _ => "application/octet-stream",
    }
}

/// Extract the raw path component from a URI or path string before any dot-segment normalization,
/// stripping query parameters and fragments.
fn extract_raw_path(raw_uri: &str) -> &str {
    let without_fragment = raw_uri.split('#').next().unwrap_or(raw_uri);
    let without_query = without_fragment
        .split('?')
        .next()
        .unwrap_or(without_fragment);

    if let Some(scheme_pos) = without_query.find("://") {
        let after_scheme = &without_query[scheme_pos + 3..];
        if let Some(slash_pos) = after_scheme.find('/') {
            &after_scheme[slash_pos..]
        } else {
            ""
        }
    } else {
        without_query
    }
}

/// Decode percent-encoded `%XX` UTF-8 sequences in a URI path.
fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Serve a static asset from `base_dir` for the given `raw_uri`, enforcing strict
/// path-traversal protection (both lexical and canonicalized).
/// Defaults `"/"` or empty paths to `"studio.html"`.
pub fn serve_asset(base_dir: &Path, raw_uri: &str) -> Result<(Vec<u8>, &'static str), (u16, String)> {
    let raw_path = extract_raw_path(raw_uri);
    let decoded = percent_decode(raw_path);

    if decoded.contains('\0') || decoded.contains('\\') {
        return Err((403, "Forbidden path".to_string()));
    }

    let trimmed = decoded.trim_start_matches('/');
    let rel_str = if trimmed.is_empty() {
        "studio.html"
    } else {
        trimmed
    };

    let rel_path = Path::new(rel_str);
    for comp in rel_path.components() {
        match comp {
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err((403, "Forbidden path".to_string()));
            }
            Component::CurDir | Component::Normal(_) => {}
        }
    }

    let canonical_base = base_dir
        .canonicalize()
        .map_err(|_| (404, format!("Asset base directory not found: {}", base_dir.display())))?;

    let candidate = canonical_base.join(rel_path);
    if !candidate.exists() {
        return Err((404, format!("Not found: {rel_str}")));
    }

    let canonical_target = candidate
        .canonicalize()
        .map_err(|_| (404, format!("Not found: {rel_str}")))?;

    if !canonical_target.starts_with(&canonical_base) {
        return Err((403, "Forbidden path".to_string()));
    }

    if !canonical_target.is_file() {
        return Err((404, format!("Not found: {rel_str}")));
    }

    let bytes = fs::read(&canonical_target)
        .map_err(|e| (500, format!("Failed to read asset: {e}")))?;
    let mime = mime_for_path(&canonical_target);

    Ok((bytes, mime))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn make_temp_dir(label: &str) -> PathBuf {
        let id = DIR_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "quota_studio_proto_test_{label}_{}_{}",
            std::process::id(),
            id
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn resolve_ui_dir_prefers_ui_and_falls_back_to_dist() {
        let root = make_temp_dir("resolve_ui");
        let plugin_root = root.join("plugin");
        let dist_dir = root.join("dist");
        fs::create_dir_all(&plugin_root).unwrap();
        fs::create_dir_all(&dist_dir).unwrap();

        // Without plugin/ui, falls back to ../dist
        assert_eq!(resolve_ui_dir(&plugin_root), dist_dir);

        // Once plugin/ui exists, prefers plugin/ui
        let ui_dir = plugin_root.join("ui");
        fs::create_dir_all(&ui_dir).unwrap();
        assert_eq!(resolve_ui_dir(&plugin_root), ui_dir);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mime_for_path_matches_exact_contract() {
        assert_eq!(mime_for_path(Path::new("app.js")), "application/javascript; charset=utf-8");
        assert_eq!(mime_for_path(Path::new("mod.mjs")), "application/javascript; charset=utf-8");
        assert_eq!(mime_for_path(Path::new("style.CSS")), "text/css; charset=utf-8");
        assert_eq!(mime_for_path(Path::new("studio.html")), "text/html; charset=utf-8");
        assert_eq!(mime_for_path(Path::new("icon.svg")), "image/svg+xml");
        assert_eq!(mime_for_path(Path::new("data.json")), "application/json; charset=utf-8");
        assert_eq!(mime_for_path(Path::new("logo.png")), "image/png");
        assert_eq!(mime_for_path(Path::new("font.woff2")), "font/woff2");
        assert_eq!(mime_for_path(Path::new("archive.bin")), "application/octet-stream");
        assert_eq!(mime_for_path(Path::new("no_extension")), "application/octet-stream");
    }

    #[test]
    fn serve_asset_serves_valid_files_and_defaults_to_studio_html() {
        let base = make_temp_dir("valid");
        fs::create_dir_all(base.join("assets")).unwrap();
        fs::write(base.join("studio.html"), b"<html>studio</html>").unwrap();
        fs::write(base.join("assets/main.js"), b"console.log('ok');").unwrap();

        let (body, mime) = serve_asset(&base, "quota-memes://app/").unwrap();
        assert_eq!(body, b"<html>studio</html>");
        assert_eq!(mime, "text/html; charset=utf-8");

        let (body_empty, mime_empty) = serve_asset(&base, "quota-memes://app").unwrap();
        assert_eq!(body_empty, b"<html>studio</html>");
        assert_eq!(mime_empty, "text/html; charset=utf-8");

        let (body_win, mime_win) =
            serve_asset(&base, "https://quota-memes.localhost/assets/main.js?v=42").unwrap();
        assert_eq!(body_win, b"console.log('ok');");
        assert_eq!(mime_win, "application/javascript; charset=utf-8");

        let err = serve_asset(&base, "quota-memes://app/missing.js").unwrap_err();
        assert_eq!(err.0, 404);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn serve_asset_blocks_path_traversal_attacks() {
        let base = make_temp_dir("traversal");
        fs::write(base.join("studio.html"), b"<html>ok</html>").unwrap();

        for attack in [
            "quota-memes://app/../../etc/passwd",
            "https://quota-memes.localhost/../../etc/passwd",
            "quota-memes://app/%2e%2e/%2e%2e/etc/passwd",
            "/../../etc/passwd",
            "quota-memes://app/assets/../../../etc/passwd",
            "quota-memes://app/..\\..\\Windows\\win.ini",
        ] {
            let err = serve_asset(&base, attack).unwrap_err();
            assert_eq!(err.0, 403, "Expected 403 for traversal URI: {attack}");
        }

        let _ = fs::remove_dir_all(&base);
    }
}
