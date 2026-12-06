# Tự Tạo Lại Phiên Bản Của Riêng Bạn Bằng AI (Rebuild Quota Memes With Your Own AI)

> **Nếu dự án này truyền cảm hứng hoặc giúp bạn tự tạo được ứng dụng theo dõi token AI theo phong cách riêng, hãy tặng ⭐ Star cho repo này trên GitHub nhé!**
> Mỗi ⭐ Star của bạn là động lực rất lớn để cộng đồng phát triển thêm nhiều công cụ **100% cục bộ, không telemetry, mã nguồn mở** như thế này.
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
Hãy đóng vai một kiến trúc sư phần mềm desktop & CLI và giúp tôi tự xây dựng lại phiên bản cá nhân của ứng dụng "Xưởng Quy Đổi Token (Quota Memes)" — công cụ theo dõi chi phí token AI theo thời gian thực và quy đổi thành các vật phẩm hiển thị trực tiếp trên từng cửa sổ AI CLI / Desktop.

## Kiến trúc cốt lõi bắt buộc (100% Local-First)
1. **Không host web, không telemetry, không gửi prompt/code ra ngoài:**
   - Toàn bộ log hội thoại AI, cấu hình (`config.json`), thống kê chi phí (`state.json`), ảnh vật phẩm tự nhập (`custom-items.json`) và âm thanh cá nhân (`sounds/<bundleId>/`) lưu tập trung tại 1 thư mục duy nhất: `~/.config/quota-memes/` (Linux/macOS) hoặc `%APPDATA%\quota-memes\` (Windows).
   - Giao tiếp nội bộ giữa CLI, cửa sổ Cài đặt và Overlay chỉ dùng Unix Domain Socket (`$XDG_RUNTIME_DIR/quota-memes.sock`) trên Linux hoặc loopback `127.0.0.1:47891` trên Windows.
2. **Overlay icon độc lập trên từng cửa sổ AI CLI & Desktop:**
   - Hỗ trợ theo dõi song song nhiều cửa sổ AI (`Antigravity CLI/Desktop`, `Claude Code`, `Codex CLI`, `Gemini CLI`, `VS Code / Cursor Cline & Roo Code`).
   - Trên Linux/Hyprland: dùng `GTK3 + Cairo + GtkLayerShell` (không chiếm focus, click-through khi đổ mưa vật phẩm trong đúng khung cửa sổ đó).
   - Trên Windows 10/11: dùng `Win32 API + Tkinter + Pillow` trong suốt borderless.
   - Kéo chuột trái để đặt lại vị trí icon trong từng cửa sổ; chuột phải mở menu cài đặt nhanh (đồng bộ màu Sáng/Tối, có nút **Ẩn icon này** riêng lẻ và **Tắt hết**, nút **Spam** thử mưa).
   - Mặc định chỉ hiện icon trên cửa sổ có tiêu token (kèm tùy chọn **Luôn cho item xuất hiện trên màn hình**).
3. **Quy đổi số lượng `+N` không bao giờ mất khi đổi vật phẩm:**
   - Mọi phép tính số món `+N` và phần trăm làm đầy icon đều quy đổi sống trực tiếp từ tổng tiền thật đã tiêu (`totalSpentUSD / item.priceUSD`).
   - Đổi từ món rẻ sang món đắt rồi đổi ngược lại vẫn giữ nguyên chính xác con số `+N` và tiến độ cũ, không mất một xu.
4. **Kho vật phẩm ảnh THỰC TẾ tách nền (0% AI-generated):**
   - Toàn bộ vật phẩm mặc định dùng ảnh chụp/ảnh sản phẩm thực tế đã tách nền sạch thành PNG trong suốt `256x256` (ví dụ: Bát Phở Việt Nam, Mì Tôm Hảo Hảo, Đạn Đồng 5.56mm, GPU RTX 5090, Xe Hơi Mercedes-Benz, RAM DDR5 16GB, Chiến Đấu Cơ Su-57, Xe Tăng T-90M, GTA 6, Xbox 5, Quân Huy Liên Quân, Valorant RR, Robux, Nguyên Thạch, V-Bucks, PUBG UC).
   - Kèm hộp thoại **Nhập ảnh cá nhân** (từ file máy tính hoặc URL) để người dùng tự thêm món đồ yêu thích.
5. **Hệ thống Gói Âm Thanh cô lập hoàn toàn (Sound Bundles):**
   - 4 gói thuần chủ đề (`water` Nước mặc định, `wood-paper` Gỗ & Giấy, `arcade-8bit`, `minimal` Tối giản) + cho phép tạo/xóa **Gói tự tạo** với bộ chọn fallback kênh trống (`silent` mặc định hoặc kế thừa 1 trong 4 gói mẫu).
   - Cô lập đủ 4 kênh (`ui`, `progress`, `stamp`, `bounce`) theo từng gói; **mặc định TẮT âm tiến độ & chốt rơi (`enableProgressAndStamp: false`)**, nhưng nút **Nghe thử** vẫn phát bình thường.
6. **Cửa sổ Cài đặt Native + Đồng bộ 2 chiều tức thì + Tab Chính sách:**
   - Linux: `GTK3 + WebKit2GTK` nạp UI qua custom URI scheme (`quota-memes://app/studio.html`, 0 HTTP server); Windows: `Edge WebView2 / Tkinter`.
   - Đồng bộ 2 chiều liên tục giữa Cài đặt ↔ Icon ↔ CLI (IPC siêu nhẹ + giám sát thay đổi đĩa).
   - Bảng giá 4 cột (`Input / Cache Write / Cache Read / Output`) đồng bộ thủ công từ nguồn uy tín (`models.dev`, `OpenRouter`, `BerriAI/LiteLLM`) + công tắc **Chế độ Ngoại tuyến** chặn 100% request mạng + tab **Chính sách** giải thích minh bạch quyền hệ thống và dữ liệu cục bộ.
   - Song ngữ Tiếng Việt / English, giao diện Sáng / Tối, nút tắt `X` luôn ghim góc trên bên phải.

## [TÙY CHỌN CỦA TÔI — Hãy sửa theo ý bạn trước khi gửi]
- Hệ điều hành của tôi: [Linux Hyprland / Linux Gnome / Windows 11 / macOS]
- Các AI CLI / IDE tôi đang dùng: [Antigravity CLI, Claude Code, Codex, Cursor, ...]
- Các vật phẩm tôi muốn thêm riêng: [VD: Cà phê sữa đá, iPhone 17 Pro, vé xem phim, ...]
- Phong cách âm thanh ưa thích: [Nước / Gỗ & Giấy / 8-bit / Tối giản / Im lặng]
- Ngôn ngữ ưu tiên: [Tiếng Việt / English]

Hãy lập kế hoạch rõ ràng, tạo cấu trúc dự án gọn gàng, viết unit test đầy đủ và hướng dẫn tôi cách chạy ngay trên máy.
```

---

## 2. Full Self-Rebuild Blueprint Prompt (English)

```text
Act as a desktop & CLI systems architect and help me rebuild my own personalized version of "Quota Memes" — a 100% local-first AI token-to-item desktop overlay & CLI companion that converts live AI token spending into real-world items on each AI CLI/Desktop window.

## Core Architecture Requirements (100% Local-First)
1. **Zero web server, zero telemetry, zero prompt/code uploads:**
   - Store all local data in ONE canonical folder: `~/.config/quota-memes/` (Linux/macOS) or `%APPDATA%\quota-memes\` (Windows) (`config.json`, `state.json`, `custom-items.json`, `sounds/<bundleId>/`).
   - Use local-only IPC: Unix Domain Socket (`$XDG_RUNTIME_DIR/quota-memes.sock`) on Linux or loopback TCP `127.0.0.1:47891` on Windows.
2. **Per-window transparent overlay icons for every AI CLI & Desktop app:**
   - Track multiple AI windows independently (`Antigravity CLI/Desktop`, `Claude Code`, `Codex CLI`, `Gemini CLI`, `VS Code / Cursor Cline & Roo Code`).
   - Linux/Hyprland: `GTK3 + Cairo + GtkLayerShell` (no focus stealing, click-through window-bounded item rain bursts).
   - Windows 10/11: `Win32 API + Tkinter + Pillow` borderless transparent always-on-top icons.
   - Left-drag to reposition each window's icon; right-click for a theme-synced Quick Control popup with **Spam** (test rain), **Hide this icon** (per-window), and **Quit all**.
   - Zero-token gate by default (only show icons on windows that have spent tokens) + optional **Always show item on screen** toggle.
3. **Lossless live `+N` count conversion across item switches:**
   - Derive `+N` badge count and rising fill percentage directly from cumulative `totalSpentUSD / item.priceUSD`.
   - Switching from a cheap item to an expensive item and back NEVER loses a single penny or count.
4. **Real-photo cutout items (0% AI-generated):**
   - Use genuine official/Wikimedia product photos with clean transparent backgrounds (`256x256` RGBA PNGs) plus a custom image importer for local files or URLs.
5. **Strictly isolated 4-channel Sound Bundles:**
   - 4 pure-theme built-ins (`water` default, `wood-paper`, `arcade-8bit`, `minimal`) + user-created Custom Bundles with selectable empty-channel fallback (`silent` by default).
   - 4 isolated channels (`ui`, `progress`, `stamp`, `bounce`); default `enableProgressAndStamp: false` (off by default), while explicit Preview buttons still play when unmuted.
6. **Native Settings Studio + Continuous Bidirectional Sync + Dedicated Policy Tab:**
   - Linux: `GTK3 + WebKit2GTK` via custom URI scheme (`quota-memes://app/studio.html`, zero HTTP server); Windows: `Edge WebView2 / Tkinter`.
   - Instant lean IPC + disk-watch safety net for continuous two-way sync between Settings, Overlay icons, and CLI.
   - 4-column manual token pricing (`Input / Cache Write / Cache Read / Output`), reputable manual-only sync registries (`models.dev`, `OpenRouter`, `BerriAI/LiteLLM`), an **Offline Mode** kill switch blocking 100% of network requests, and a dedicated **Policy** tab explaining local data, network endpoints, and OS permissions.
   - Bilingual VI/EN, Light/Dark themes, pinned top-right Close (`X`) button.

## [MY PERSONAL PREFERENCES — Customize before sending]
- My OS: [Linux Hyprland / Windows 11 / macOS]
- My AI tools: [Antigravity CLI, Claude Code, Codex, Cursor, ...]
- Custom items I want: [e.g., Iced Coffee, RTX 5090, Instant Noodles, ...]
- Preferred audio theme: [Water / Wood & Paper / 8-bit / Minimal / Silent]
- Preferred language: [English / Vietnamese]

Please propose a clean architecture, scaffold the project with full automated tests, and walk me through running it locally.
```

---

## Ủng hộ dự án / Support This Project

Nếu bạn thấy **Xưởng Quy Đổi Token (`quota-memes`)** thú vị hoặc đã dùng prompt trên để tự tạo phiên bản AI cho riêng mình:
- ⭐ **Hãy bấm Star cho repository này trên GitHub!**
- 🍴 Fork và chia sẻ phiên bản sáng tạo của bạn (vật phẩm độc lạ, gói âm thanh tự chế, hỗ trợ thêm OS/AI mới) cùng cộng đồng!
