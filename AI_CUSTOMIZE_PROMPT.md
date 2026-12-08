# Prompt Mẫu Cho AI — Tùy Biến Xưởng Quy Đổi Token (`quota-memes`)

Sao chép một trong hai mẫu prompt dưới đây (Tiếng Việt hoặc English) và dán vào **bất kỳ trợ lý AI nào** (`Antigravity CLI`, `Claude Code`, `Codex CLI`, `Gemini CLI`, `ChatGPT`, ...) để yêu cầu AI tự động tùy biến giao diện, âm thanh, vật phẩm, component hoặc bảng giá theo ý bạn.

> Muốn tự xây dựng lại hoàn toàn phiên bản của riêng bạn từ đầu bằng AI? Xem thêm **[PROMPT_REBUILD_BY_AI.md](./PROMPT_REBUILD_BY_AI.md)** — và đừng quên tặng **⭐ Star** cho repo này trên GitHub nếu bạn thấy hữu ích nhé!

---

## Mẫu Tiếng Việt

```text
Bạn hãy giúp tôi tùy chỉnh ứng dụng "Xưởng Quy Đổi Token (Quota Memes)" — plugin theo dõi token AI & overlay vật phẩm trên từng cửa sổ CLI/Desktop (chạy trên cả Linux/Hyprland và Windows).

Thông tin hệ thống:
- Thư mục dữ liệu duy nhất: ~/.config/quota-memes/ (Linux) hoặc %APPDATA%\quota-memes\ (Windows)
- Tệp cấu hình: config.json | Lịch sử ngày: daily-history.json | Vật phẩm tự nhập: custom-items.json
- Âm thanh cá nhân cô lập theo từng gói: sounds/<bundleId>/{ui,progress,stamp,bounce}.wav
- Mọi thay đổi qua lệnh CLI `quota-meme` sẽ tự động đồng bộ tức thì 2 chiều lên TẤT CẢ icon và cửa sổ Cài đặt.

Các lệnh điều khiển có sẵn:
1. Vật phẩm (16 ảnh cắt nền thực tế mặc định, quy đổi +N không mất khi đổi món):
   quota-meme item <pho-viet|mi-hao-hao|brass-bullet|rtx-5090|mercedes-benz|su-57|t90m-tank|ram-ddr5-16gb|xbox-5|gta-6|quan-huy|valorant-vp|robux|primogem|vbucks|pubg-uc>
2. Âm thanh (Sound Bundles cô lập hoàn toàn, mặc định là gói Nước 'water', mặc định tắt âm tiến độ & chốt rơi):
   quota-meme audio volume <0-100>
   quota-meme audio progress <on|off>
   quota-meme audio bundle list | <water|wood-paper|arcade-8bit|minimal>
   quota-meme audio bundle create "<Tên gói>" [--fallback silent|water|wood-paper|arcade-8bit|minimal]
   quota-meme audio bundle delete <id>
   quota-meme audio mute | unmute
   quota-meme audio custom <ui|progress|stamp|bounce> <đường_dẫn_file|clear> [--bundle <id>]
   quota-meme audio test [bundle|ui|progress|stamp|bounce]
3. Hiển thị, ngôn ngữ, ẩn riêng từng icon & luôn hiện icon:
   quota-meme theme <light|dark>
   quota-meme lang <vi|en>
   quota-meme currency <usd|vnd>
   quota-meme always-show <on|off>
   quota-meme fall <80-500|bottom>
   quota-meme icon-size <44-112>
   quota-meme icon-opacity <35-100>
   quota-meme icon <list|hide <key> [nhãn]|show <key|all>>
4. Bật/tắt từng component tổng thể:
   quota-meme component <showCountBadge|showHoverRing|showFadedBase|showRainEffect|showQuickPopupAudio|showQuickPopupFall|showQuickPopupItems|showStudioActiveBar|showStudioQuotaCard> <on|off>
5. Tổng hợp token theo Ngày / Tháng (chuẩn: từng tháng) / Năm, gộp quota CLI & tự động cập nhật giá:
   quota-meme daily|summary [month [YYYY-MM]|day [YYYY-MM-DD]|year [YYYY]] [--json]
   quota-meme summary-period <day|month|year>
   quota-meme quota-scope <per-cli|per-session>
   quota-meme daily-reset <on|off>
   quota-meme daily-summary <on|off|HH:MM>
   quota-meme auto-sync <on|off>
   quota-meme sync-interval <15-10080>
   quota-meme recalculate [--sync] [--no-transcripts] [--json]
   quota-meme offline <on|off>
6. Mở Cài đặt trực quan:
   quota-meme studio

Yêu cầu tùy chỉnh của tôi:
[Hãy ghi rõ yêu cầu của bạn tại đây — ví dụ: đổi sang Mì Tôm Hảo Hảo, tăng kích thước icon lên 80px, bật luôn hiện icon, dùng gói âm thanh Nước 50%]
```

---

## English Template

```text
Please help me customize "Quota Memes" — an AI token-to-item desktop overlay & CLI plugin (supporting Linux/Hyprland and Windows).

System details:
- Single canonical data dir: ~/.config/quota-memes/ (Linux) or %APPDATA%\quota-memes\ (Windows)
- Files: config.json | daily-history.json | custom-items.json | sounds/<bundleId>/{ui,progress,stamp,bounce}.wav
- Every `quota-meme` CLI command syncs live in both directions across ALL visible overlay icons and Settings.

Available CLI commands:
1. Switch item (16 real-photo cutout PNGs, lossless +N conversion across switches):
   quota-meme item <pho-viet|mi-hao-hao|brass-bullet|rtx-5090|mercedes-benz|su-57|t90m-tank|ram-ddr5-16gb|xbox-5|gta-6|quan-huy|valorant-vp|robux|primogem|vbucks|pubg-uc>
2. Audio (Strictly isolated Sound Bundles, default 'water', progress/stamp off by default):
   quota-meme audio volume <0-100>
   quota-meme audio progress <on|off>
   quota-meme audio bundle list | <water|wood-paper|arcade-8bit|minimal>
   quota-meme audio bundle create "<Name>" [--fallback silent|water|wood-paper|arcade-8bit|minimal]
   quota-meme audio bundle delete <id>
   quota-meme audio mute | unmute
   quota-meme audio custom <ui|progress|stamp|bounce> <file_path|clear> [--bundle <id>]
   quota-meme audio test [bundle|ui|progress|stamp|bounce]
3. Display, language, per-icon hide & always-show icon:
   quota-meme theme <light|dark>
   quota-meme lang <vi|en>
   quota-meme currency <usd|vnd>
   quota-meme always-show <on|off>
   quota-meme fall <80-500|bottom>
   quota-meme icon-size <44-112>
   quota-meme icon-opacity <35-100>
   quota-meme icon <list|hide <key> [label]|show <key|all>>
4. Toggle any UI/overlay component live:
   quota-meme component <showCountBadge|showHoverRing|showFadedBase|showRainEffect|showQuickPopupAudio|showQuickPopupFall|showQuickPopupItems|showStudioActiveBar|showStudioQuotaCard> <on|off>
5. Token summary by Day / Month (default: monthly) / Year, shared CLI quota & auto-updating model pricing:
   quota-meme daily|summary [month [YYYY-MM]|day [YYYY-MM-DD]|year [YYYY]] [--json]
   quota-meme summary-period <day|month|year>
   quota-meme quota-scope <per-cli|per-session>
   quota-meme daily-reset <on|off>
   quota-meme daily-summary <on|off|HH:MM>
   quota-meme auto-sync <on|off>
   quota-meme sync-interval <15-10080>
   quota-meme recalculate [--sync] [--no-transcripts] [--json]
   quota-meme offline <on|off>
6. Open native Settings window:
   quota-meme studio

My customization request:
[Describe what you want to change here]
```
