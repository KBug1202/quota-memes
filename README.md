> **Built by burning AI tokens to track burning AI tokens** — 100% AI-assisted, tested on real Windows & Hyprland setups, with zero hidden magic: I shipped the full [rebuild prompt](./PROMPT_REBUILD_BY_AI.md) and [customization guide](./AI_CUSTOMIZE_PROMPT.md) right in the repo so you can spin up or mod your own edition. Drop a ⭐ Star if it makes watching your wallet drain a little more fun!

<div align="center">

# Quota Memes

**Turn real-time AI coding token spend into real-world items filling up and raining inside every AI CLI & IDE window.**

*Local-First for **Windows 11 / 10** and **Linux (Hyprland / Wayland)** — zero web server, zero telemetry, zero code upload. Public model token prices auto-sync from `models.dev` / `OpenRouter` / `LiteLLM` (toggle **Offline Mode** anytime to block 100% of network requests).*

[![GitHub Stars](https://img.shields.io/github/stars/KBug16507/quota-memes?style=for-the-badge&logo=github&color=E5B33A)](https://github.com/KBug16507/quota-memes)
[![Download Windows Setup](https://img.shields.io/badge/Download-Windows%20Setup%20(.exe)-1F8260?style=for-the-badge&logo=windows)](https://github.com/KBug16507/quota-memes/releases/latest/download/QuotaMemes-Setup-Windows.exe)
[![Download Windows Portable](https://img.shields.io/badge/Download-Windows%20Portable%20(.zip)-256FA8?style=for-the-badge)](https://github.com/KBug16507/quota-memes/releases/latest/download/QuotaMemes-Windows-Portable.zip)
[![License: MIT](https://img.shields.io/badge/License-MIT-241C14?style=for-the-badge)](./LICENSE)

</div>

<p align="center">
  <img src="docs/screenshots/hero-overlay-showcase.png" alt="Quota Memes per-window desktop overlay, click-through item rain, and quick settings popup" width="100%" />
</p>

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <strong>Studio · Light Theme (Items &amp; Live Conversion)</strong><br/><br/>
      <img src="docs/screenshots/studio-items-light.png" alt="Quota Memes Studio Items tab in Light Theme" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>Studio · Dark Theme (Lossless Item Switch)</strong><br/><br/>
      <img src="docs/screenshots/studio-items-dark.png" alt="Quota Memes Studio Items tab in Dark Theme" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <strong>Sound Bundles &amp; 4 Isolated Audio Channels</strong><br/><br/>
      <img src="docs/screenshots/studio-audio.png" alt="Quota Memes Studio Audio tab" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>Display, Rain Physics &amp; Hidden Icons</strong><br/><br/>
      <img src="docs/screenshots/studio-display.png" alt="Quota Memes Studio Display tab" width="100%" />
    </td>
  </tr>
</table>

<p align="center">
  <strong>Multi-Session Tracker, Quota Monitor &amp; Model Pricing</strong><br/><br/>
  <img src="docs/screenshots/studio-sessions-pricing.png" alt="Quota Memes Studio Sessions and Pricing tab" width="82%" />
</p>

---

## Quick Start

> **Pure-Rust Native Runtime** — **zero Node.js**, **zero Python**, **zero `ffmpeg`**, and **zero `powershell.exe`** required at runtime!  
> Automatically tracks **Antigravity (CLI `agy`, Desktop & IDE — including subagents, `/swarm` workers & workflows)**, **Claude Code (including `subagents/`)**, **OpenAI Codex**, **Gemini CLI**, and **VS Code / Cursor (`Cline` & `Roo Code`)**.

### Key Highlights
- **One-Click Windows Experience**: Double-click **`QuotaMemes.exe`** (or install via **`QuotaMemes-Setup-Windows.exe`** — no Admin/UAC needed) to launch the per-window overlay + **Windows System Tray** + Settings Studio with zero terminal windows.
- **Shared Per-CLI Quota Pooling (Default)**: All agents, subagents, `/swarm` workers, and sessions inside the same CLI (`Antigravity CLI`, `Claude Code`, `Codex`, `Gemini CLI`) pool into one unified quota counter on every window of that CLI, with a 1-click switch to inspect per-session details.
- **Separate Input / Cache Write / Cache Read / Output Pricing & Long-Context Tiers**: Accurately prices each token bucket separately across **64+ curated AI models** (Google, Anthropic, OpenAI, DeepSeek, xAI) with long-context threshold tiers (`>100k`, `>200k`, `>272k`), automatic continuous price sync (`models.dev`, `OpenRouter`, `LiteLLM`, default `24h`), official pricing reference links, **Offline Mode** kill switch, and non-destructive **`quota-meme recalculate --sync`** to re-price historical data & hot-reload live overlays without stopping running processes.
- **End-of-Day Summary & GitHub-Style Contribution Heatmap**: Accessible right next to **Items** (with a header shortcut & live today-spend badge), featuring daily, monthly, and yearly heatmaps (defaulting to **Cost / Items**, toggleable to **Tokens**), 4-column token+cost breakdown cards (Input / Cache Read / Cache Write / Output with share %), lossless live conversion into your selected item, streaks, configurable auto-refresh (`15m`–`24h`, default `1h`, plus manual refresh), automatic `22:00` end-of-day notification (with yesterday catch-up), optional `00:00` midnight icon reset (history preserved forever), and terminal `quota-meme daily [today|month|year]`.
- **Fast Bilingual Item Search & Lossless Switching**: Search built-in and custom items in Vietnamese or English (accent-insensitive), import custom images, and switch items anytime without losing accumulated spend.

### Windows 11 / 10 (Recommended for Everyone)

1. Download [**`QuotaMemes-Setup-Windows.exe`**](https://github.com/KBug16507/quota-memes/releases/latest/download/QuotaMemes-Setup-Windows.exe) (installer, no Admin required) or [**`QuotaMemes-Windows-Portable.zip`**](https://github.com/KBug16507/quota-memes/releases/latest/download/QuotaMemes-Windows-Portable.zip) (extract & run) from [**GitHub Releases**](https://github.com/KBug16507/quota-memes/releases/latest).
2. Run the installer — it creates **Desktop** & **Start Menu** shortcuts and optionally starts quietly in your **System Tray** when Windows boots.
3. **Double-click `Quota Memes`** on your Desktop (or click the **System Tray** icon) to open Settings Studio anytime!

*(Or build from source on Windows with [Rust](https://rustup.rs/)):*

```powershell
git clone https://github.com/KBug16507/quota-memes.git
cd quota-memes
.\scripts\install-windows.ps1
```

### Linux (Hyprland / Wayland)

1. **Install native GTK3 / Layer-Shell / WebKit2GTK / ALSA libraries:**
   - **Arch Linux:** `sudo pacman -S rust gtk3 gtk-layer-shell webkit2gtk-4.1 alsa-lib`
   - **Ubuntu / Debian:** `sudo apt install cargo libgtk-3-dev libgtk-layer-shell-dev libwebkit2gtk-4.1-dev libsoup-3.0-dev libasound2-dev`
   - **Fedora:** `sudo dnf install cargo gtk3-devel gtk-layer-shell-devel webkit2gtk4.1-devel libsoup3-devel alsa-lib-devel`

2. **Build and launch:**

```bash
git clone https://github.com/KBug16507/quota-memes.git
cd quota-memes
cargo build --release --workspace
mkdir -p plugin/bin && cp target/release/{QuotaMemes,quota-meme,quota-meme-overlay,quota-meme-studio} plugin/bin/
mkdir -p ~/.local/bin && ln -sf "$PWD/plugin/bin/quota-meme" ~/.local/bin/quota-meme

# Start the overlay & open Settings Studio (or run ./plugin/bin/QuotaMemes)
quota-meme overlay start
quota-meme studio
quota-meme daily month
```

### Quick Controls

- **Left-drag** an overlay icon to move it inside its AI window; **right-click** for Quick Settings (volume, sound bundles, items, spam rain, hide icon).
- Run `quota-meme recalculate --sync` to sync latest model rates and re-convert token spend non-destructively (safe while overlay/watcher daemons are running), `quota-meme overlay test 5` to preview item rain, or `quota-meme overlay stop` to stop the overlay.

---

## Outbound Network Requests

Quota Memes is **local-first**: your prompts, transcripts, and source code never leave your machine (**zero telemetry, zero analytics, zero web server**), while public model pricing is fetched from external registries so token rates stay up to date. Every possible outbound request is listed below:

| Endpoint / Action | Purpose | When It Runs | How to Disable |
| :--- | :--- | :--- | :--- |
| `models.dev/api.json` · `openrouter.ai/api/v1/models` · `BerriAI/litellm` (GitHub) | Fetch latest `$/1M` model token prices | **Auto-syncs every 24h** (configurable `15m`–`24h`) + on newly seen models, or manually via `Sync` / `quota-meme sync` | Turn off auto-sync (`quota-meme auto-sync off`) for manual-only, or enable **Offline Mode** (`quota-meme offline on`) to block 100% |
| Custom image URL (`http(s)://...`) | Load a custom item image | **Manual only** (only when pasting a URL in Import Image) | Pick a local file (0 network requests) |
| Provider pricing docs (`anthropic.com`, `openai.com`, `ai.google.dev`, `deepseek.com`, `docs.x.ai`) | Open official pricing reference | **Manual click only** (opens in browser) | Never opened automatically |
| Local `agy usage --json` *(Antigravity CLI only)* | Read remaining Antigravity quota | On `quota-meme status`, Studio Refresh, or at most once/60s after an `agy` turn | Use `--no-quota` or non-`agy` CLIs (never runs without `agy`) |

See [`PRIVACY.md`](./PRIVACY.md) for full network & OS permission details.

---

## ⭐ Support This Project

If **Quota Memes** makes burning AI coding tokens more fun, please consider giving this repository a **⭐ Star** on GitHub — it really helps!

<p align="center">
  <a href="https://github.com/KBug16507/quota-memes">
    <img src="https://img.shields.io/badge/%E2%AD%90%20Star%20Quota%20Memes%20on%20GitHub-E5B33A?style=for-the-badge&logo=github&logoColor=241C14" alt="Star Quota Memes on GitHub" />
  </a>
</p>

- **Rebuild your own edition with AI:** [`PROMPT_REBUILD_BY_AI.md`](./PROMPT_REBUILD_BY_AI.md) · [`AI_CUSTOMIZE_PROMPT.md`](./AI_CUSTOMIZE_PROMPT.md)
- **Privacy & License:** [`PRIVACY.md`](./PRIVACY.md) · [`LICENSE`](./LICENSE)
