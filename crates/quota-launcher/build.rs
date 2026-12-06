fn main() {
    #[cfg(target_os = "windows")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let icon_path = std::path::Path::new("../../assets/icon.ico");
        println!("cargo:rerun-if-changed={}", icon_path.display());

        let mut res = winresource::WindowsResource::new();
        if icon_path.is_file() {
            res.set_icon("../../assets/icon.ico");
        }
        res.set("FileDescription", "Quota Memes — AI Token Overlay");
        res.set("ProductName", "Quota Memes");
        if let Err(err) = res.compile() {
            println!("cargo:warning=winresource compile failed: {}", err);
        }
    }
}
