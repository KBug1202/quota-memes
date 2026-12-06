# Xưởng Quy Đổi Token (`quota-memes`)

> **Ứng dụng Desktop Overlay & AI CLI Plugin 100% cục bộ** — biến chi phí token AI theo thời gian thực trên **từng cửa sổ CLI / IDE** thành những vật phẩm thực tế làm đầy dần và đổ mưa vui mắt ngay trong khung cửa sổ đó.
>
> **100% Local-First AI Token-to-Item Desktop Overlay & CLI Plugin** for **Linux (Hyprland / Wayland)** and **Windows 10/11** — zero web server, zero telemetry, zero prompt/code upload.

---

## ⭐ Ủng Hộ Dự Án / Support With a Star

Nếu **Xưởng Quy Đổi Token** khiến việc đốt token code cùng AI của bạn thú vị hơn — hoặc bạn dùng prompt đi kèm để tự tạo phiên bản AI cho riêng mình — **hãy tặng một ⭐ Star cho repository này trên GitHub!**

- 👉 **Tự tạo lại phiên bản của riêng bạn bằng AI:** **[PROMPT_REBUILD_BY_AI.md](./PROMPT_REBUILD_BY_AI.md)**
- 👉 **Prompt tùy biến nhanh bằng AI:** **[AI_CUSTOMIZE_PROMPT.md](./AI_CUSTOMIZE_PROMPT.md)**
- 👉 **Chính sách Quyền riêng tư & Minh bạch Mạng:** **[PRIVACY.md](./PRIVACY.md)**

---

## Tính Năng Nổi Bật (Key Features)

- **Theo dõi độc lập từng cửa sổ AI CLI & Desktop:** Hỗ trợ `Antigravity CLI / Desktop`, `Claude Code CLI`, `Codex CLI`, `Gemini CLI`, `VS Code / Cursor (Cline & Roo Code)`. Mỗi cửa sổ có icon riêng, bộ đếm riêng và hiệu ứng mưa rơi click-through gói gọn trong khung cửa sổ đó.
- **16 vật phẩm ảnh thực tế tách nền (256×256 RGBA PNG):** Gồm **Bát Phở Việt Nam**, **Mì Tôm Hảo Hảo**, **Đạn Đồng 5.56mm**, **GPU RTX 5090**, **Xe Hơi Mercedes-Benz**, **Chiến Đấu Cơ Su-57**, **Xe Tăng Nga T-90M**, **RAM DDR5 16GB**, **Xbox 5**, **GTA 6**, **Quân Huy Liên Quân**, **Valorant RR**, **Robux**, **Nguyên Thạch Genshin**, **V-Bucks**, **PUBG UC** — kèm hộp thoại nhập ảnh cá nhân.
- **Quy đổi `+N` không bao giờ mất khi đổi vật phẩm:** Mọi số đếm `+N` và `%` làm đầy được tính sống trực tiếp từ tổng tiền thực đã tiêu (`totalSpentUSD / giá vật phẩm`), chuyển qua lại giữa các món không mất một xu.
- **Ẩn riêng từng icon:** Chuột phải lên bất kỳ icon nào → **Ẩn icon này** (hoặc bật/tắt từng phiên trong Cài đặt) mà không tắt toàn bộ Overlay.
- **Gói Âm Thanh cô lập hoàn toàn (Sound Bundles):** 4 gói thuần chủ đề (`water`, `wood-paper`, `arcade-8bit`, `minimal`) + tạo/xóa Gói tự tạo với 4 kênh tách biệt (`ui`, `progress`, `stamp`, `bounce`), mặc định tắt âm tiến độ & chốt rơi.
- **Đồng bộ 2 chiều liên tục & Cài đặt Native:** Cửa sổ Cài đặt Native (`GTK3 + WebKit2GTK` trên Linux, `Edge WebView2 / Tkinter` trên Windows), song ngữ **Tiếng Việt / English**, **Sáng / Tối**, bảng giá 4 cột đồng bộ từ nguồn uy tín (`models.dev`, `OpenRouter`, `BerriAI/LiteLLM`) + công tắc **Chế độ Ngoại tuyến** + tab **Chính sách** đầy đủ.

---

## Cài Đặt & Chạy Nhanh (Quick Start)

### Linux (Arch / Hyprland / Wayland)
```bash
git clone <YOUR_GITHUB_REPO_URL> quota_memes
cd quota_memes

# Cài đặt plugin cho Antigravity CLI (agy)
agy plugin install ./plugin
ln -sf ~/.gemini/config/plugins/quota-memes/bin/quota-meme.mjs ~/.local/bin/quota-meme

# Khởi chạy Overlay & mở cửa sổ Cài đặt
quota-meme overlay start
quota-meme studio
```

### Windows 10 / 11 (PowerShell)
```powershell
git clone <YOUR_GITHUB_REPO_URL> quota_memes
cd quota_memes
.\scripts\install-windows.ps1
```

### Phát Triển & Kiểm Thử (Development)
```bash
npm install
npm run verify
python3 -m py_compile plugin/native/*.py
python3 plugin/native/audio_foley.py --self-test
```

---

## Các Lệnh CLI Thường Dùng
```bash
quota-meme status                  # Xem chi phí, +N món & hạn mức
quota-meme studio                  # Mở cửa sổ Cài đặt Native
quota-meme item list               # Liệt kê 16 vật phẩm mặc định
quota-meme item mi-hao-hao         # Đổi vật phẩm nhanh
quota-meme overlay test 5          # Spam 5 vật phẩm rơi thử
quota-meme icon list               # Xem các icon đang ẩn riêng lẻ
quota-meme audio bundle list       # Xem các gói âm thanh
quota-meme offline on              # Bật Chế độ Ngoại tuyến (0 request mạng)
```

---

## Giấy Phép (License)
Phát hành theo giấy phép **MIT** — xem chi tiết tại [LICENSE](./LICENSE).
