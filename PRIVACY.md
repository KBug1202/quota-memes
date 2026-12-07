# Chính Sách Quyền Riêng Tư & Kết Nối Mạng / Privacy & Network Policy

**Ứng dụng / Application:** Xưởng Quy Đổi Token (`quota-memes`)  
**Kiến trúc / Architecture:** Local-first (Zero web host, zero telemetry; auto model pricing sync with 100% Offline Mode kill switch)

---

## Tiếng Việt

### 1. Dữ liệu KHÔNG BAO GIỜ rời khỏi máy của bạn
- Toàn bộ lịch sử hội thoại AI (`transcript.jsonl`, log Claude Code, Codex, Gemini CLI, Cline/Roo Code), prompt, mã nguồn và tệp cấu hình (`~/.config/quota-memes/` hoặc `%APPDATA%\quota-memes\`) **chỉ được đọc và lưu trữ cục bộ trên máy bạn**.
- Ứng dụng **không thu thập telemetry**, **không gắn analytics**, **không mở cổng HTTP công khai**. Giao tiếp nội bộ giữa CLI và Overlay chỉ dùng Unix Domain Socket (Linux) hoặc TCP nội bộ `127.0.0.1` (Windows).

### 2. Các kết nối mạng có thể phát sinh (Minh bạch tuyệt đối)
1. **Đồng bộ bảng giá token từ nguồn uy tín (tùy chọn nguồn):**
   - `GET https://models.dev/api.json` (nguồn chính — bảng giá chuẩn hãng cho AI CLI, do OpenCode/Anomaly duy trì)
   - `GET https://openrouter.ai/api/v1/models` (giá thị trường real-time 460+ model)
   - `GET https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json` (kho giá cộng đồng BerriAI/LiteLLM)
   - **Khi nào chạy:** Tự động đồng bộ định kỳ theo chu kỳ bạn chọn (`15p / 1h / 6h / 12h / 24h`, mặc định `24h`) khi **Tự động cập nhật giá model** (`autoPricingSync: true`) đang bật và cả **Chế độ Ngoại tuyến** lẫn **Khóa bảng giá** đều đang tắt; hoặc khi người dùng chủ động bấm nút **Đồng bộ** trong Cài đặt / chạy `quota-meme sync`.
   - **Cách tắt hoàn toàn:** Tắt **Tự động cập nhật giá model** nếu chỉ muốn đồng bộ thủ công, hoặc bật công tắc **Chế độ Ngoại tuyến — Tắt cập nhật giá từ server** (`offlineManualPricing: true` hoặc `quota-meme offline on`). Khi bật Ngoại tuyến, ứng dụng **chặn 100% request tới cả 3 nguồn trên** và chỉ dùng bảng giá snapshot cục bộ hoặc giá bạn tự nhập tay (đủ 4 cột `Input / Cache Write / Cache Read / Output`).
2. **Tải ảnh vật phẩm từ URL (`https://...`)**
   - **Khi nào chạy:** Chỉ chạy khi bạn tự dán một đường dẫn URL ảnh trong hộp thoại **Nhập ảnh**. Nếu bạn chọn file ảnh từ máy tính, không có request mạng nào được tạo ra.
3. **Mở liên kết tài liệu bảng giá chính thức**
   - Chỉ mở trình duyệt khi bạn bấm vào liên kết tham khảo giá của nhà cung cấp (`anthropic.com`, `openai.com`, `ai.google.dev`, `deepseek.com`, `docs.x.ai`).
4. **Đọc hạn mức `agy usage --json`**
   - Gọi lệnh CLI `agy` đã cài sẵn trên máy của bạn để hiển thị thanh phần trăm hạn mức còn lại.

### 3. Quyền hệ thống
- **Tọa độ khung cửa sổ (`hyprctl` trên Linux / `EnumWindows` trên Windows):** Chỉ để gắn icon vào góc cửa sổ AI — **không chụp màn hình, không keylogger**.
- **Phát âm thanh (Rust `rodio` / CPAL):** Chỉ để phát hiệu ứng âm thanh — **không truy cập microphone**.

---

## English

### 1. Data That NEVER Leaves Your Machine
- All AI session transcripts, prompts, source code, and local settings (`~/.config/quota-memes/` on Linux or `%APPDATA%\quota-memes\` on Windows) stay strictly on your local machine.
- **Zero telemetry**, **zero analytics**, **zero public HTTP servers**. IPC between CLI and Overlay uses local Unix Domain Sockets (Linux) or loopback-only `127.0.0.1` (Windows).

### 2. Outbound Network Requests (Full Transparency)
1. **Reputable Model Pricing Sync (user-selectable registry):**
   - `GET https://models.dev/api.json` (primary — official direct provider pricing curated for coding CLIs)
   - `GET https://openrouter.ai/api/v1/models` (live market pricing across 460+ models)
   - `GET https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json` (BerriAI/LiteLLM official open-source registry)
   - **Trigger:** Automatically syncs on your chosen interval (`15m / 1h / 6h / 12h / 24h`, default `24h`) when **Auto-update model prices** (`autoPricingSync: true`) is ON and both **Offline Mode** and **Pricing Lock** are OFF; or manually when clicking **Sync** in Settings / running `quota-meme sync`.
   - **How to disable completely:** Turn off **Auto-update model prices** for manual-only sync, or enable **Offline Mode — Disable server price updates** (`offlineManualPricing: true` or `quota-meme offline on`). When Offline Mode is active, all 3 endpoints are **100% blocked** and only the built-in snapshot or your manual 4-column token prices (`Input / Cache Write / Cache Read / Output`) are used.
2. **Custom Image Import by URL (`https://...`)**
   - **Trigger:** Only when you manually paste an image URL in Import Image. Local file uploads make zero network requests.
3. **External Pricing Documentation Links**
   - Opened in your default browser only on explicit click (`anthropic.com`, `openai.com`, `ai.google.dev`, `deepseek.com`, `docs.x.ai`).
4. **Local `agy usage --json` Quota Check**
   - Invokes your locally installed `agy` CLI to display remaining quota buckets.

### 3. System Permissions
- **Window geometry (`hyprctl` on Linux / `EnumWindows` on Windows):** Anchors icons to AI window corners only — **no screenshots, no keylogging**.
- **Audio playback (Rust `rodio` / CPAL):** Plays sound effects only — **never accesses your microphone**.
