# Chính Sách Quyền Riêng Tư & Kết Nối Mạng / Privacy & Network Policy

**Ứng dụng / Application:** Xưởng Quy Đổi Token (`quota-memes`)  
**Kiến trúc / Architecture:** 100% cục bộ (Local-first, zero web host, zero telemetry)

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
   - **Khi nào chạy:** Chỉ chạy khi người dùng chủ động bấm nút **Đồng bộ** trong Cài đặt hoặc chạy lệnh `quota-meme sync`. Không bao giờ tự động chạy ngầm.
   - **Cách tắt hoàn toàn:** Bật công tắc **Chế độ Ngoại tuyến — Tắt cập nhật giá từ server** (`offlineManualPricing: true` hoặc `quota-meme offline on`). Khi bật, ứng dụng **chặn 100% request tới cả 3 nguồn trên** và chỉ dùng bảng giá snapshot cục bộ hoặc giá bạn tự nhập tay (đủ 4 cột `Input / Cache Write / Cache Read / Output`).
2. **Tải ảnh vật phẩm từ URL (`https://...`)**
   - **Khi nào chạy:** Chỉ chạy khi bạn tự dán một đường dẫn URL ảnh trong hộp thoại **Nhập ảnh**. Nếu bạn chọn file ảnh từ máy tính, không có request mạng nào được tạo ra.
3. **Mở liên kết tài liệu bảng giá chính thức**
   - Chỉ mở trình duyệt khi bạn bấm vào liên kết tham khảo giá của nhà cung cấp (`anthropic.com`, `openai.com`, `ai.google.dev`, `deepseek.com`).
4. **Đọc hạn mức `agy usage --json`**
   - Gọi lệnh CLI `agy` đã cài sẵn trên máy của bạn để hiển thị thanh phần trăm hạn mức còn lại.

### 3. Quyền hệ thống & Lý do cần thiết
- **Đọc tọa độ khung cửa sổ (`hyprctl` trên Linux / `EnumWindows` trên Windows):** Chỉ để xác định vị trí và kích thước cửa sổ AI đang mở nhằm gắn icon vào đúng góc. **Tuyệt đối không chụp màn hình, không đọc bàn phím (không keylogger).**
- **Phát âm thanh (`pw-play`/`paplay` hoặc `winsound`):** Chỉ để phát hiệu ứng âm thanh khi tiến độ tăng hoặc vật phẩm rơi. **Tuyệt đối không truy cập hay ghi âm microphone.**
- **Ẩn từng icon độc lập:** Bạn có thể ẩn riêng icon trên bất kỳ cửa sổ nào bằng chuột phải -> **Ẩn icon này** (hoặc trong Cài đặt / `quota-meme icon hide`) mà không ảnh hưởng đến các cửa sổ khác.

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
   - **Trigger:** Manual only (clicking **Sync** in Settings or running `quota-meme sync`). Never runs silently in the background.
   - **How to disable completely:** Enable **Offline Mode — Disable server price updates** (`offlineManualPricing: true` or `quota-meme offline on`). All 3 endpoints are 100% blocked and only built-in snapshot or your manual 4-column token prices (`Input / Cache Write / Cache Read / Output`) are used.
2. **Custom Image Import by URL (`https://...`)**
   - **Trigger:** Only when you manually paste an image URL in Import Image. Local file uploads make zero network requests.
3. **External Pricing Documentation Links**
   - Opened in your default browser only on explicit click.
4. **Local `agy usage --json` Quota Check**
   - Invokes your locally installed `agy` CLI to display remaining quota buckets.

### 3. System Permissions Explained
- **Window geometry queries (`hyprctl` on Linux / `EnumWindows` on Windows):** Used strictly to anchor each icon to the corner of its AI window. **Never captures screenshots and never logs keystrokes.**
- **Audio playback (`pw-play`/`paplay` or `winsound`):** Used strictly for progress and item-drop sound effects. **Never accesses or records your microphone.**
- **Per-icon visibility control:** Right-click any icon and click **Hide this icon** (or use Settings / `quota-meme icon hide`) to turn off only that window's icon while keeping all other windows active.
