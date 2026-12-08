---
name: quota-memes
description: Điều chỉnh trực tiếp Xưởng Quy Đổi Token (Quota Memes) bằng ngôn ngữ tự nhiên tiếng Việt hoặc tiếng Anh — đổi vật phẩm icon, chỉnh âm lượng/chất âm/kênh âm thanh, chỉnh độ cao rơi, vị trí icon trên từng cửa sổ CLI/Desktop, xem trạng thái các phiên AI đang chạy hoặc mở Native Studio (Linux/Windows) để import ảnh.
---

# Xưởng Quy Đổi Token (`quota-memes`) — Điều Khiển Bằng Prompt Tự Nhiên

Plugin theo dõi token thực tế độc lập trên **từng cửa sổ AI CLI & Desktop** (`Antigravity CLI/Desktop/IDE`, `Claude Code CLI`, `Codex CLI`, `Gemini CLI`, `VS Code/Cursor Cline & Roo Code`) và hiển thị icon vật phẩm tối giản (làm đầy dần theo token rồi rơi gọn trong khung cửa sổ đó).

Khi người dùng nhắn yêu cầu chỉnh cài đặt bằng tiếng Việt hoặc tiếng Anh (có hoặc không gọi `/quota-memes`), hãy ánh xạ ý định của họ sang một hoặc nhiều lệnh `quota-meme` dưới đây và chạy bằng `run_command`, sau đó xác nhận ngắn gọn bằng đúng ngôn ngữ người dùng đang dùng.

## Bảng Ánh Xạ Ý Định → Lệnh `quota-meme`

### 1. Vật phẩm & Import ảnh (Items & Custom Images)
- Xem danh sách vật phẩm / list items: `quota-meme item list`
- Đổi vật phẩm / switch item (VD: *"đổi sang bát phở / Su-57 / xe tăng T-90M / RAM DDR5 / GTA 6 / Quân Huy / Robux"*): `quota-meme item <id>`
  - IDs mặc định (16 ảnh cắt nền trong suốt): `pho-viet` (mặc định), `mi-hao-hao`, `brass-bullet`, `rtx-5090`, `mercedes-benz`, `su-57`, `t90m-tank`, `ram-ddr5-16gb`, `xbox-5`, `gta-6`, `quan-huy`, `valorant-vp`, `robux`, `primogem`, `vbucks`, `pubg-uc`
- Import ảnh riêng / mở cửa sổ Cài đặt trực quan / open Studio: `quota-meme studio`

### 2. Âm thanh (Audio — Volume, Timbre, Channels, Mute)
- Tắt tiếng / mute: `quota-meme audio mute`
- Bật tiếng / unmute: `quota-meme audio unmute`
- Chỉnh âm lượng / set volume (VD: *"giảm âm lượng 35%"*, *"volume 80%"*): `quota-meme audio volume <0-100>`
- Quản lý **Gói âm thanh cô lập (Sound Bundles)**:
  - Xem danh sách gói: `quota-meme audio bundle list`
  - Chuyển gói (4 gói mẫu thuần chủ đề): `quota-meme audio bundle <water|wood-paper|arcade-8bit|minimal>`
  - Tạo gói mới tùy chỉnh (mặc định nền im lặng): `quota-meme audio bundle create "<Tên gói>" [--fallback silent|water|wood-paper|arcade-8bit|minimal]`
  - Xóa gói tùy chỉnh: `quota-meme audio bundle delete <id>`
  - Gắn file cá nhân cô lập trong gói đang chọn (đủ 4 kênh): `quota-meme audio custom <ui|progress|stamp|bounce> <đường_dẫn_file|clear> [--bundle <id>]`
  - Nghe thử cả gói hoặc 1 kênh: `quota-meme audio test [bundle|ui|progress|stamp|bounce]`

### 3. Hiệu ứng rơi, Vị trí & Hiển thị Icon (Fall Distance, Position, Minimal UI)
- Chỉnh độ cao rơi / fall height (VD: *"rơi 200px rồi mờ dần"*, *"short drop 160px"*): `quota-meme fall <80-1200>`
- Cho rơi chạm đáy cửa sổ CLI / fall to bottom: `quota-meme fall bottom`
- Đặt vị trí mặc định của icon trong mỗi cửa sổ CLI: `quota-meme position <top-right|bottom-right|top-left|bottom-left|reset>`
- Hiện / ẩn huy hiệu số đếm nhỏ (`+3`) cạnh icon: `quota-meme badge <on|off>`
- Bật / tắt thẻ chữ tự chèn trong khung chat CLI: `quota-meme inline <on|off>`
- Đổi ngôn ngữ giao diện (Tiếng Việt / English): `quota-meme lang <vi|en>`
- Luôn hiện icon trên màn hình (kể cả khi 0 token): `quota-meme always-show <on|off>`
- Chỉnh kích thước & độ mờ icon: `quota-meme icon-size <44-112>` · `quota-meme icon-opacity <35-100>`
- Ẩn hoặc hiện lại từng icon riêng lẻ trên 1 cửa sổ: `quota-meme icon <list|hide <key> [label]|show <key|all>>`
- Bật / tắt từng component hiển thị: `quota-meme component <showCountBadge|showHoverRing|showFadedBase|showRainEffect|showQuickPopupAudio|showQuickPopupFall|showQuickPopupItems|showStudioActiveBar|showStudioQuotaCard> <on|off>`
- Chế độ Ngoại tuyến (chặn 100% request đồng bộ bảng giá mạng, chỉ nhập giá tay): `quota-meme offline <on|off>`
- Đổi giao diện Sáng / Tối: `quota-meme theme <light|dark>`
- Bật / tắt chế độ giảm hiệu ứng (`.reduced-fx`): `quota-meme reduced-fx <on|off>`

### 4. Trạng thái, Tổng kết ngày, Gộp Quota CLI, Bảng giá & Overlay
- Xem chi phí & hạn mức thật `agy usage`: `quota-meme status`
- Xem tất cả cửa sổ AI CLI/Desktop đang được theo dõi: `quota-meme apps`
- Xem tổng hợp token & lịch heatmap (Ngày / Tháng [mặc định] / Năm): `quota-meme daily|summary [month [YYYY-MM]|day [YYYY-MM-DD]|year [YYYY]] [--json]`
- Đặt kỳ tổng hợp mặc định (`day` / `month` [chuẩn] / `year`): `quota-meme summary-period <day|month|year>`
- Chọn phạm vi tính token (mặc định tách riêng từng cửa sổ/phiên CLI, hoặc gộp chung theo loại CLI): `quota-meme quota-scope <per-session|per-cli>`
- Chọn phạm vi hiển thị đồ rơi (mặc định chỉ rơi trong cửa sổ CLI riêng, hoặc rơi thẳng lên mọi màn hình đang xem): `quota-meme rain-scope <cli-window|everywhere>`
- Bật/tắt tự reset icon lúc 00:00 (lịch sử ngày/tháng/năm vẫn lưu vĩnh viễn): `quota-meme daily-reset <on|off>`
- Cấu hình nhắc tổng kết cuối ngày (mặc định 22:00): `quota-meme daily-summary <on|off|HH:MM>`
- Đổi tiền tệ hiển thị (`USD` / `VND`): `quota-meme currency <usd|vnd>`
- Tự động cập nhật bảng giá model liên tục: `quota-meme auto-sync <on|off>` · `quota-meme sync-interval <15-10080>`
- Đồng bộ / khóa bảng giá thủ công (`models.dev`, `OpenRouter`, `LiteLLM`): `quota-meme sync [--source auto|models-dev|openrouter|litellm] [--apply]`, `quota-meme lock` / `quota-meme unlock`
- Quy đổi lại toàn bộ chi phí & số món theo bảng giá Input/Cache/Output mới nhất (không mất lịch sử): `quota-meme recalculate [--sync] [--no-transcripts] [--json]`
- Quy đổi lại toàn bộ chi phí token (tách Input / Cache Write / Cache Read / Output & bậc context dài) an toàn không tắt tiến trình đang chạy: `quota-meme recalculate [--sync] [--no-transcripts] [--json]`
- Chỉnh chu kỳ quét token nền (`5–300` giây, mặc định `30s`) & chu kỳ làm mới tab Daily (`15–1440` phút, mặc định `60p`): `quota-meme poll-interval <5-300>` · `quota-meme daily-refresh <15-1440>`
- Đặt lại bộ đếm (1 phiên hoặc toàn bộ): `quota-meme reset [sessionKey|all]`
- Điều khiển Overlay / thử rơi vật phẩm: `quota-meme overlay start|stop|status|test [N]`

## Lưu ý thao tác chuột trực tiếp trên Icon
- **Kéo thả chuột trái** vào icon trên bất kỳ cửa sổ CLI nào để đặt vị trí tùy ý trong cửa sổ đó.
- **Nhấn chuột phải** vào icon để mở menu cài đặt nhanh (Studio, đổi vật phẩm, âm thanh, độ cao rơi, thử rơi, đặt lại cửa sổ đó, tắt Overlay).
