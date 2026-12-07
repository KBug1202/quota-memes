# Tự Tạo Lại Phiên Bản Của Riêng Bạn Bằng AI (Rebuild Quota Memes With Your Own AI)

> **Nếu dự án này truyền cảm hứng hoặc giúp bạn tự tạo được ứng dụng theo dõi token AI theo phong cách riêng, hãy tặng ⭐ Star cho repo này trên GitHub nhé!**
> Mỗi ⭐ Star của bạn là động lực rất lớn để cộng đồng phát triển thêm nhiều công cụ **local-first, không telemetry, mã nguồn mở** như thế này.
>
> **If this project or blueprint prompt helps you build your own local-first AI token companion, please leave a ⭐ Star on this GitHub repository!** Every Star helps more developers discover transparent, privacy-first open-source tooling.

---

## Cách dùng (How to Use)
1. Sao chép toàn bộ khối prompt (**Tiếng Việt** hoặc **English**) bên dưới.
2. Điền sở thích cá nhân ở mục **[TÙY CHỌN CỦA TÔI / MY PERSONAL PREFERENCES]** (hệ điều hành, món đồ bạn thích, gói âm thanh, AI CLI/IDE bạn đang dùng).
3. Dán vào **bất kỳ AI coding agent nào** (`Antigravity CLI`, `Claude Code`, `Codex CLI`, `Gemini CLI`, `Cursor`, `ChatGPT`, ...) để AI tự dựng lại toàn bộ ứng dụng dành riêng cho máy của bạn!

---

## 1. Prompt Bản Thiết Kế Đầy Đủ (Tiếng Việt)

```text
Hãy đóng vai một kiến trúc sư hệ thống Rust & Desktop/CLI và giúp tôi tự xây dựng lại phiên bản cá nhân của ứng dụng "Xưởng Quy Đổi Token (Quota Memes)" — công cụ theo dõi chi phí token AI theo thời gian thực và quy đổi thành các vật phẩm hiển thị trực tiếp trên từng cửa sổ AI CLI / Desktop.

## Kiến trúc cốt lõi bắt buộc (Pure-Rust Runtime + React Studio UI)
1. **Rust Cargo Workspace (0 Node.js, 0 Python, 0 ffmpeg, 0 powershell.exe lúc chạy):**
   - Tổ chức thành 6 crates → 4 binary native nhẹ:
     - `quota-core` (lib): schema JSON (`camelCase`), toán học quy đổi không mất mát theo 4 cột giá (`Input / Cache Write / Cache Read / Output` + bậc giá context dài), 5 AI adapters, đồng bộ bảng giá, quy trình `recalculate` không phá hủy, sổ lịch sử ngày (`daily-history.json`), IPC cục bộ, `watcher` theo chu kỳ cấu hình, đọc cửa sổ native (`/proc` + `hyprctl` trên Linux; Win32 `EnumWindows` trên Windows).
     - `quota-audio` (lib): tổng hợp DSP Foley 22050 Hz in-memory bằng `rodio` + decode MP3/OGG/FLAC bằng `symphonia` + `hound` (không cần `ffmpeg`, đa âm thực sự).
     - `quota-cli` (`quota-meme`): toàn bộ lệnh CLI, `hook` (~5ms cold-start, không link GUI), `watch`, `daily`, `recalculate`, `replay`.
     - `quota-overlay` (`quota-meme-overlay`): overlay trong suốt trên từng cửa sổ AI — Linux dùng GTK3 + Cairo + `libgtk-layer-shell` FFI + Hyprland `.socket2.sock`; Windows dùng Win32 `UpdateLayeredWindow` per-pixel alpha + `tiny-skia` + **System Tray (`Shell_NotifyIconW`)** + tùy chọn chạy cùng Windows.
     - `quota-studio` (`quota-meme-studio`): cửa sổ Cài đặt native dùng `tao` + `wry` + `rfd` nạp React 19 + Tailwind v4 UI qua custom URI `quota-memes://` (0 web server).
     - `quota-launcher` (`QuotaMemes.exe` / `QuotaMemes`): trình mở GUI không cửa sổ đen (`windows_subsystem = "windows"`), nhúng icon `.ico` — double-click là chạy overlay + mở ngay Studio (có `--overlay-only` khi khởi động cùng Windows), đóng gói kèm bộ cài Inno Setup (không cần quyền Admin) & bản Portable `.zip`.
2. **Local-First, Zero Telemetry, Minh bạch Kết nối Mạng:**
   - Hội thoại, prompt và mã nguồn luôn ở cục bộ trên máy (0 telemetry, 0 web server). Toàn bộ dữ liệu (`config.json`, `state.json`, `daily-history.json`, `custom-items.json`, `sounds/<bundleId>/`) lưu tập trung tại `~/.config/quota-memes/` (Linux/macOS) hoặc `%APPDATA%\quota-memes\` (Windows).
   - Giao tiếp nội bộ chỉ dùng Unix Domain Socket (`$XDG_RUNTIME_DIR/quota-memes.sock`) trên Linux hoặc loopback `127.0.0.1:47891` trên Windows.
   - **Tự động cập nhật giá model liên tục (`autoPricingSync: true`):** tách bạch 4 mức giá `Input / Cache Write / Cache Read / Output` kèm bậc giá context dài (`>100k / >200k / >272k`), tự đồng bộ bảng giá công khai từ `models.dev`, `OpenRouter`, `BerriAI/LiteLLM` theo chu kỳ cấu hình (`15p / 1h / 6h / 12h / 24h`, mặc định `24h`) và hỗ trợ `quota-meme recalculate --sync` quy đổi lại an toàn không tắt tiến trình — đồng thời hỗ trợ **Chế độ Ngoại tuyến** chặn 100% request mạng và không bao giờ ghi đè giá nhập tay.
3. **Đếm đủ 100% token Agents/Swarm + Gộp chung Quota theo CLI (`quotaScope = "per-cli"`):**
   - Hỗ trợ đầy đủ `Antigravity CLI/Desktop` (bao gồm subagents qua `.system_generated/subagents/*.json`, `/swarm` workers qua `swarm/members.json` + regex `conversation_id`, workflow links `conversation://`), `Claude Code` (bao gồm `subagents/agent-*.jsonl`), `Codex CLI`, `Gemini CLI`, `VS Code / Cursor (Cline & Roo Code)`.
   - Khóa `.state.lock` chống xung đột giữa `hook` và `watch`, không bao giờ đếm trùng.
   - Mặc định gộp chung quota của mọi agent/subagent/swarm/cửa sổ thuộc cùng 1 CLI vào 1 quỹ chung (`cliPools[appId]`) hiển thị đồng bộ trên overlay, kèm công tắc chuyển xem chi tiết từng phiên (`per-session`) trong Studio & CLI (`quota-meme quota-scope`).
4. **Tổng kết cuối ngày + Lịch Heatmap kiểu GitHub (Ngày / Tháng / Năm):**
   - Lưu vĩnh viễn lịch sử từng ngày trong `daily-history.json` (tách biệt khỏi `state.json`).
   - Công tắc **Tự reset bộ đếm icon lúc 00:00** (`dailyResetOverlayAtMidnight: true` mặc định) để mỗi sáng icon bắt đầu lại từ 0 mà không mất lịch sử.
   - Đủ 3 kênh: tab **Tổng kết & Lịch** trong Studio với **GitHub-style Contribution Heatmap** (Năm 53 tuần / Tháng / Ngày, 5 cấp đậm nhạt gạt giữa **Token** và **Chi phí/Vật phẩm**, chuỗi streak, quy đổi sống ra số thập phân & nguyên như `3.42 Bát Phở · +3 món`), lệnh CLI `quota-meme daily [today|yesterday|YYYY-MM-DD|month|year] [--json]` (kèm heatmap Unicode trên terminal), và tự thông báo tổng kết 1 lần/ngày lúc `22:00` (kèm tổng kết bù hôm qua nếu tắt máy sớm) qua LayerShell Toast / Windows Tray Balloon.
5. **Quy đổi sống `+N` không mất mát + 16 vật phẩm ảnh thực tế tách nền + Gói âm thanh cô lập:**
   - Mọi số lượng `+N`, số thập phân và phần trăm làm đầy đều tính sống trực tiếp từ `totalSpentUSD / item.priceUSD`.
   - 16 ảnh thực tế tách nền PNG `256x256` + hộp thoại **Nhập ảnh cá nhân** (file/URL/dán clipboard).
   - 4 gói âm thanh thuần chủ đề (`water` mặc định, `wood-paper`, `arcade-8bit`, `minimal`) + gói tùy chỉnh (fallback `silent` mặc định), cô lập đủ 4 kênh (`ui`, `progress`, `stamp`, `bounce`).
6. **Cài đặt Native gọn gàng, song ngữ VI/EN, Sáng/Tối:**
   - Tab Chính sách gọn, trung thực (bỏ tuyên bố "100% local" khi có auto-sync giá, chỉ giữ công tắc Ngoại tuyến, bảng kết nối mạng và tóm gọn 2 ý Quyền hệ thống: tọa độ cửa sổ & phát âm thanh).

## [TÙY CHỌN CỦA TÔI — Hãy sửa theo ý bạn trước khi gửi]
- Hệ điều hành của tôi: [Linux Hyprland / Windows 11 / macOS]
- Các AI CLI / IDE tôi đang dùng: [Antigravity CLI, Claude Code, Codex, Cursor, ...]
- Các vật phẩm tôi muốn thêm riêng: [VD: Cà phê sữa đá, iPhone 17 Pro, vé xem phim, ...]
- Phong cách âm thanh ưa thích: [Nước / Gỗ & Giấy / 8-bit / Tối giản / Im lặng]
- Ngôn ngữ ưu tiên: [Tiếng Việt / English]

Hãy lập kế hoạch rõ ràng, tạo cấu trúc Cargo workspace + React Studio gọn gàng, viết unit & integration tests đầy đủ và hướng dẫn tôi cách chạy ngay trên máy.
```

---

## 2. Full Self-Rebuild Blueprint Prompt (English)

```text
Act as a Rust systems & desktop/CLI architect and help me rebuild my own personalized version of "Quota Memes" — a local-first AI token-to-item desktop overlay & CLI companion that converts live AI token spending into real-world items on every AI CLI/Desktop window.

## Core Architecture Requirements (Pure-Rust Runtime + React Studio UI)
1. **Rust Cargo Workspace (Zero Node.js, Zero Python, Zero ffmpeg, Zero powershell.exe at runtime):**
   - 6 crates → 4 focused native binaries:
     - `quota-core` (lib): camelCase JSON schemas, lossless item conversion math with separate 4-bucket pricing (`Input / Cache Write / Cache Read / Output` + long-context tiers), 5 AI transcript adapters, pricing sync, non-destructive `recalculate`, daily ledger (`daily-history.json`), local IPC, configurable-interval `watcher`, native window matching (`/proc` + `hyprctl` on Linux; Win32 `EnumWindows` on Windows).
     - `quota-audio` (lib): pure-Rust 22050 Hz Foley DSP synthesizer + in-memory polyphonic playback (`rodio`) + ffmpeg-free transcoding (`symphonia` + `hound`).
     - `quota-cli` (`quota-meme`): full CLI, ~5ms cold-start `hook` (no GUI libs linked), `watch`, `daily`, `recalculate`, `replay`.
     - `quota-overlay` (`quota-meme-overlay`): transparent per-window overlay — Linux GTK3 + Cairo + `libgtk-layer-shell` FFI + Hyprland `.socket2.sock`; Windows Win32 `UpdateLayeredWindow` per-pixel alpha + `tiny-skia` + **Windows System Tray (`Shell_NotifyIconW`)** + Launch at Startup toggle.
     - `quota-studio` (`quota-meme-studio`): native Settings window via `tao` + `wry` + `rfd` serving React 19 + Tailwind v4 UI over custom `quota-memes://` protocol (zero web server).
     - `quota-launcher` (`QuotaMemes.exe` / `QuotaMemes`): zero-console GUI launcher (`windows_subsystem = "windows"`) with embedded `.ico` — double-clicking starts overlay + opens Studio immediately (`--overlay-only` for Windows Startup), packaged with a no-admin Inno Setup installer & Portable ZIP.
2. **Local-First, Zero Telemetry, Transparent Network Requests:**
   - Transcripts, prompts, and source code never leave your machine (zero telemetry, zero web server). Store all data (`config.json`, `state.json`, `daily-history.json`, `custom-items.json`, `sounds/<bundleId>/`) in `~/.config/quota-memes/` (Linux/macOS) or `%APPDATA%\quota-memes\` (Windows), with local IPC over Unix socket or loopback `127.0.0.1:47891`.
   - **Continuous Auto-Updating Model Pricing (`autoPricingSync: true`):** separates `Input / Cache Write / Cache Read / Output` rates plus long-context tiers (`>100k / >200k / >272k`), periodically syncs public model rates from `models.dev`, `OpenRouter`, and `BerriAI/LiteLLM` (`15m–24h`, default `24h`), supports non-destructive `quota-meme recalculate --sync` without restarting running daemons, preserves manual overrides, and provides an **Offline Mode** kill switch blocking 100% of pricing requests.
3. **Full Agents/Swarm Token Tracking + Shared Per-CLI Quota Pooling (`quotaScope = "per-cli"`):**
   - Tracks `Antigravity CLI/Desktop` (including subagents via `.system_generated/subagents/*.json`, `/swarm` workers via `swarm/members.json` + `conversation_id` regex, and `conversation://` links), `Claude Code` (including `subagents/agent-*.jsonl`), `Codex CLI`, `Gemini CLI`, and `VS Code / Cursor (Cline & Roo Code)`.
   - Uses `.state.lock` to prevent `hook`/`watch` races with zero double-counting.
   - Pools all agents, subagents, swarm workers, and windows of the same CLI into one unified `cliPools[appId]` quota by default on every overlay icon, with a quick switch to inspect per-session details (`per-session`).
4. **End-of-Day Summary + GitHub-Style Contribution Heatmap (Day / Month / Year):**
   - Permanently records daily usage in `daily-history.json` with an optional **Midnight Overlay Auto-Reset (00:00)** toggle (`dailyResetOverlayAtMidnight: true` default, never loses history).
   - 3 channels: Studio **Daily & Heatmap** tab featuring a GitHub-style calendar heatmap (53-week Year / Month / Day, 5 intensity levels toggleable between **Tokens** and **Cost/Items**, streaks, lossless live item conversion like `3.42 Pho Bowls · +3`), CLI `quota-meme daily [today|yesterday|YYYY-MM-DD|month|year] [--json]` with terminal Unicode heatmap, and automatic once-per-day notification at `22:00` (with yesterday catch-up) via LayerShell Toast / Windows Tray Balloon.
5. **Lossless Live `+N` Conversion + 16 Real-Photo Cutouts + Isolated Sound Bundles:**
   - Always derive `+N`, exact decimals, and fill percentage directly from `totalSpentUSD / item.priceUSD`.
   - 16 real-photo transparent `256x256` PNGs + custom image importer (file/URL/clipboard).
   - 4 cohesive built-in sound bundles (`water` default, `wood-paper`, `arcade-8bit`, `minimal`) + custom bundles (`silent` default fallback), strictly isolated across 4 channels (`ui`, `progress`, `stamp`, `bounce`).
6. **Clean Bilingual Native Studio (VI/EN, Light/Dark):**
   - Concise, honest Policy tab (explicitly notes auto-pricing sync instead of claiming 100% offline, single Offline Mode switch, network table, and 2 concise System Permissions points: window geometry & audio playback).

## [MY PERSONAL PREFERENCES — Customize before sending]
- My OS: [Linux Hyprland / Windows 11 / macOS]
- My AI tools: [Antigravity CLI, Claude Code, Codex, Cursor, ...]
- Custom items I want: [e.g., Iced Coffee, RTX 5090, Instant Noodles, ...]
- Preferred audio theme: [Water / Wood & Paper / 8-bit / Minimal / Silent]
- Preferred language: [English / Vietnamese]

Please propose a clean Cargo workspace + React Studio architecture, write full unit & integration tests, and walk me through building and running it locally.
```

---

## Ủng hộ dự án / Support This Project

Nếu bạn thấy **Xưởng Quy Đổi Token (`quota-memes`)** thú vị hoặc đã dùng prompt trên để tự tạo phiên bản AI cho riêng mình:
- ⭐ **Hãy bấm Star cho repository này trên GitHub!**
- 🍴 Fork và chia sẻ phiên bản sáng tạo của bạn (vật phẩm độc lạ, gói âm thanh tự chế, hỗ trợ thêm OS/AI mới) cùng cộng đồng!
