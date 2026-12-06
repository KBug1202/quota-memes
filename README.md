<div align="center">

# Quota Memes (`quota-memes`)

**Turn real-time AI coding token spend into real-world items filling up and raining inside every AI CLI and IDE window.**

*100% Local-First Desktop Overlay & AI CLI Plugin for **Linux (Hyprland / Wayland)** and **Windows 10/11** — zero web server, zero telemetry, zero prompt/code upload.*

[![License: MIT](https://img.shields.io/badge/License-MIT-E5B33A?style=for-the-badge)](./LICENSE)
[![Platforms](https://img.shields.io/badge/Platforms-Linux%20Wayland%20%7C%20Windows%2010%2F11-1F8260?style=for-the-badge)](#installation--quick-start)
[![Local-First](https://img.shields.io/badge/Privacy-100%25%20Local--First-256FA8?style=for-the-badge)](./PRIVACY.md)
[![Runtime](https://img.shields.io/badge/Runtime-Node.js%20%E2%89%A520%20%7C%20Python%203-241C14?style=for-the-badge)](#prerequisites)
[![Tests](https://img.shields.io/badge/Tests-62%20Vitest%20%2B%20Audio%20Self--Test-1F8260?style=for-the-badge)](#development--verification)

[Key Features](#key-features) · [Interface Showcase](#interface--visual-showcase) · [Item Catalog](#built-in-item-catalog-16-real-photo-cutout-pngs) · [Supported AI Tools](#supported-ai-clis-desktop-apps--ides) · [Installation](#installation--quick-start) · [CLI Reference](#cli-command-reference) · [Architecture](#architecture--repository-layout) · [Privacy](#privacy--network-transparency)

</div>

---

<p align="center">
  <img src="docs/screenshots/hero-overlay-showcase.png" alt="Quota Memes per-window desktop overlay showing independent AI CLI and IDE windows, click-through item rain, rising fill icons, and right-click quick controls" width="100%" />
</p>

<p align="center">
  <em>Independent transparent overlays pinned to each AI window: bottom-to-top rising fill, click-through window-bounded item rain bursts, gold <code>+N</code> badges, and a theme-synced right-click Quick Settings popup.</em>
</p>

> **Support this project with a Star!**  
> If **Quota Memes** makes burning AI coding tokens more fun — or if you use the bundled blueprints to build your own personalized edition — please leave a **Star** on GitHub!
>
> - **Rebuild your own edition with AI:** [`PROMPT_REBUILD_BY_AI.md`](./PROMPT_REBUILD_BY_AI.md)
> - **Instant AI customization prompt:** [`AI_CUSTOMIZE_PROMPT.md`](./AI_CUSTOMIZE_PROMPT.md)
> - **Full Privacy & Network Policy:** [`PRIVACY.md`](./PRIVACY.md)

---

## Key Features

- **Per-Window Independent AI Tracking:** Simultaneously monitors `Antigravity CLI`, `Antigravity Desktop / IDE`, `Claude Code CLI`, `OpenAI Codex CLI`, `Gemini CLI`, and `VS Code / Cursor` (`Cline` & `Roo Code`). Each window maintains its own spend bucket, rising fill icon, `+N` counter, and click-through rain burst bounded strictly to that window's frame.
- **Native Zero-Focus-Stealing Overlays:**
  - **Linux (Hyprland / Wayland):** Pure `GTK3 + Cairo + GtkLayerShell` (`KeyboardMode.NONE`) — zero focus stealing, zero WebKit overhead on overlay icons, and temporary click-through rain windows that auto-destroy once particles settle.
  - **Windows 10 / 11:** Native `Win32 API (EnumWindows, WS_EX_TRANSPARENT | WS_EX_LAYERED) + Tkinter + Pillow` transparent always-on-top icons and window-bounded rain bursts.
- **Lossless Live `+N` Conversion:** Both the `+N` item count and rising fill percentage are computed live from cumulative `totalSpentUSD / item.priceUSD`. Switch freely between a `$0.20` Instant Noodle pack and a `$35,000,000` Su-57 Stealth Fighter without losing a single cent.
- **16 Real-Photo Cutout PNGs + Custom Importer:** Crisp `256×256` RGBA transparent product cutouts (0% AI-generated) across Food, Tech & Military, Gaming & Currencies, and Lifestyle — plus `+ Import Image` for local files or URLs.
- **Strictly Isolated 4-Channel Sound Bundles:** 4 pure-theme synthesized sound profiles (`Water`, `Wood & Paper`, `Arcade 8-bit`, `Minimal`) powered by a zero-dependency Python PCM Foley synthesizer (`audio_foley.py`), plus unlimited Custom Sound Bundles with independent `ui`, `progress`, `stamp`, and `bounce` WAV slots. Progress & drop chimes default to off (`enableProgressAndStamp: false`) for distraction-free coding.
- **Per-Icon Visibility & Drag Positioning:** Left-drag any overlay icon anywhere inside its window to save a per-window relative anchor. Right-click any icon to open Quick Settings — including **Hide this icon** to silence a single window without stopping the rest of the overlay.
- **Continuous Bidirectional Sync:** Instant local-only IPC (Unix Domain Socket on Linux / loopback `127.0.0.1:47891` on Windows) paired with a disk-watch safety net keeps Native Studio, every overlay icon, and CLI commands synchronized in real time.
- **100% Local-First & Privacy-Transparent:** Native Settings Studio loads via an in-process custom URI scheme (`quota-memes://app/studio.html` on Linux GTK WebKit2, or `pywebview` Edge WebView2 / `tkinter` on Windows) with **zero HTTP server**, **zero telemetry**, **zero prompt/code uploads**, manual-only pricing sync from reputable registries (`models.dev`, `OpenRouter`, `BerriAI/LiteLLM`), and a one-click **Offline Mode** kill switch.

---

## Interface & Visual Showcase

### Native Settings Studio — Light & Dark Themes (Lossless Live Conversion)

Switch seamlessly between **Light** and **Dark** themes, **English (`EN`)** and **Vietnamese (`VI`)**, and **USD / VND** currency display. Notice how the exact same **`$11.88`** session spend converts losslessly from **`+5` Vietnamese Pho Bowls** (`$2.20`) on the left to **`+59` Hao Hao Instant Noodles** (`$0.20`) on the right — with zero progress lost.

<table>
  <tr>
    <td width="50%" align="center">
      <strong>Light Theme · Vietnamese Pho Bowl (<code>+5</code> from <code>$11.88</code>)</strong><br/><br/>
      <img src="docs/screenshots/studio-items-light.png" alt="Quota Memes Native Studio Items tab in Light Theme showing 16 real-photo cutout items and +5 Vietnamese Pho Bowls" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>Dark Theme · Hao Hao Instant Noodles (<code>+59</code> from <code>$11.88</code>)</strong><br/><br/>
      <img src="docs/screenshots/studio-items-dark.png" alt="Quota Memes Native Studio Items tab in Dark Theme showing lossless live conversion to +59 Hao Hao Instant Noodles" width="100%" />
    </td>
  </tr>
</table>

### Isolated 4-Channel Sound Bundles (`Audio` Tab)

Choose from 4 cohesive built-in synthesized packs (`Water`, `Wood & Paper`, `Arcade 8-bit`, `Minimal`) or create unlimited **Custom Sound Bundles** (such as `Lofi Rain` below). Every bundle isolates all 4 channels (`UI tactile click`, `Progress fill`, `Item drop chime`, `Floor bounce`) with configurable empty-channel fallback (`Silent` or any built-in style) and instant per-channel preview.

<p align="center">
  <img src="docs/screenshots/studio-audio.png" alt="Quota Memes Audio tab showing Sound Bundles, Master Volume slider, custom Lofi Rain bundle, and 4 isolated audio channels" width="88%" />
</p>

### Display, Rain Physics & Hidden Icons (`Display` Tab)

Configure theme, display language, UI text scale (`90% / 100% / 110%`), reduced motion effects, **Always show item on screen** (override the default zero-token gate), **Max fall height** (`80–1200px` mid-air fade or `0` for full window-bottom bounce), `+N` counter badge, subagent token inclusion, CLI inline summary cards, and restore any individually hidden window icons.

<p align="center">
  <img src="docs/screenshots/studio-display.png" alt="Quota Memes Display tab showing Appearance & Language, Icon & Rain Behavior, fall height slider, and Individually Hidden Icons" width="88%" />
</p>

### Multi-Session Tracker, Quota Monitor & 4-Column Pricing (`Sessions & Pricing` Tab)

Inspect every active AI window independently (model, token count, live `+N` count, spend, and a per-session Hide/Show eye toggle), monitor local `agy usage` quota buckets, and tune **4-column model pricing** (`Input`, `Cache Write`, `Cache Read`, `Output` per 1M tokens). Sync manually from reputable registries (`models.dev` → `OpenRouter` → `BerriAI/LiteLLM`), lock rates, add custom local models, or flip **Offline Mode** to block 100% of network requests.

<p align="center">
  <img src="docs/screenshots/studio-sessions-pricing.png" alt="Quota Memes Sessions and Pricing tab in Dark Theme showing 4 active AI sessions, Antigravity CLI Quota buckets, and 4-column model pricing editor" width="88%" />
</p>

### Built-In Privacy & Network Transparency (`Policy` Tab)

Every local data path, outbound network endpoint, trigger condition, and OS permission is documented right inside the Settings window — with quick privacy kill switches at the top.

<p align="center">
  <img src="docs/screenshots/studio-policy.png" alt="Quota Memes Policy tab showing 100% Local-First trust badges, quick privacy controls, system permissions explained, and outbound network transparency table" width="88%" />
</p>

---

## Built-In Item Catalog (16 Real-Photo Cutout PNGs)

All 16 built-in items ship as clean `256×256` transparent RGBA cutouts under [`public/items/`](./public/items/). You can also click **`+ Import Image`** in Studio to add custom PNG/JPG/WebP items from disk or URL.

| Preview | Item ID | Name | Category | Default Price (USD) |
| :---: | :--- | :--- | :--- | ---: |
| <img src="public/items/pho-viet.png" alt="Vietnamese Pho Bowl" width="40" /> | `pho-viet` *(default)* | Vietnamese Pho Bowl | Food | `$2.20` |
| <img src="public/items/mi-hao-hao.png" alt="Hao Hao Instant Noodles" width="40" /> | `mi-hao-hao` | Hao Hao Instant Noodles | Food | `$0.20` |
| <img src="public/items/brass-bullet.png" alt="5.56mm Brass Bullet" width="40" /> | `brass-bullet` | 5.56mm Brass Bullet | Tech & Military | `$0.40` |
| <img src="public/items/ram-ddr5-16gb.png" alt="16GB DDR5 RAM" width="40" /> | `ram-ddr5-16gb` | 16GB DDR5 RAM | Tech & Military | `$55.00` |
| <img src="public/items/xbox-5.png" alt="Xbox 5 Console" width="40" /> | `xbox-5` | Xbox 5 Console | Tech & Military | `$599.99` |
| <img src="public/items/rtx-5090.png" alt="NVIDIA RTX 5090 GPU" width="40" /> | `rtx-5090` | NVIDIA RTX 5090 GPU | Tech & Military | `$1,999.00` |
| <img src="public/items/t90m-tank.png" alt="Russian T-90M Tank" width="40" /> | `t90m-tank` | Russian T-90M Tank | Tech & Military | `$4,500,000.00` |
| <img src="public/items/su-57.png" alt="Su-57 Stealth Fighter" width="40" /> | `su-57` | Su-57 Stealth Fighter | Tech & Military | `$35,000,000.00` |
| <img src="public/items/mercedes-benz.png" alt="Mercedes-Benz Car" width="40" /> | `mercedes-benz` | Mercedes-Benz Car | Lifestyle | `$65,000.00` |
| <img src="public/items/quan-huy.png" alt="AoV Vouchers" width="40" /> | `quan-huy` | AoV Vouchers (Quan Huy) | Gaming & Currency | `$0.40` |
| <img src="public/items/vbucks.png" alt="Fortnite V-Bucks" width="40" /> | `vbucks` | Fortnite V-Bucks | Gaming & Currency | `$0.90` |
| <img src="public/items/robux.png" alt="Roblox Robux" width="40" /> | `robux` | Roblox Robux | Gaming & Currency | `$0.99` |
| <img src="public/items/primogem.png" alt="Genshin Primogem" width="40" /> | `primogem` | Genshin Primogem | Gaming & Currency | `$0.99` |
| <img src="public/items/pubg-uc.png" alt="PUBG Mobile UC" width="40" /> | `pubg-uc` | PUBG Mobile UC | Gaming & Currency | `$0.99` |
| <img src="public/items/valorant-rr.png" alt="Valorant RR" width="40" /> | `valorant-rr` | Valorant RR | Gaming & Currency | `$1.00` |
| <img src="public/items/gta-6.png" alt="GTA 6 Game" width="40" /> | `gta-6` | GTA 6 Game | Gaming & Currency | `$79.99` |

---

## Supported AI CLIs, Desktop Apps & IDEs

Quota Memes reads **only token counts and model IDs** from local session logs — prompt content and source code are never transmitted.

| AI Tool | Integration | Local Log / Transcript Source |
| :--- | :--- | :--- |
| **Antigravity CLI (`agy`)** | Native plugin hooks (`SessionStart`, `PostInvocation`, `Stop`) | Active session `transcript.jsonl` |
| **Antigravity Desktop / IDE** | Multi-app background watcher | `~/.gemini/antigravity*/brain/**/transcript.jsonl` |
| **Claude Code CLI** | Multi-app background watcher | `~/.claude/projects/**/*.jsonl` |
| **OpenAI Codex CLI** | Multi-app background watcher | `~/.codex/sessions/**/*.jsonl` |
| **Gemini CLI** | Multi-app background watcher | `~/.gemini/tmp/**/chats/*.json` |
| **VS Code & Cursor (`Cline` / `Roo Code`)** | Multi-app background watcher | `globalStorage/{saoudrizwan.claude-dev,rooveterinaryinc.roo-cline}/tasks/*/ui_messages.json` |

---

## Installation & Quick Start

### Prerequisites

- **All Platforms:** [Node.js](https://nodejs.org/) `>= 20` and [Python 3](https://www.python.org/)
- **Linux (Arch / Hyprland / Wayland):** `gtk3`, `gtk-layer-shell`, `webkit2gtk-4.1`, `python-gobject`, `python-cairo`, plus `pipewire` (`pw-play`) or `pulseaudio` (`paplay`) for audio playback
- **Windows 10 / 11:** Built-in `tkinter` + `winsound` work out of the box; `scripts/install-windows.ps1` automatically installs optional `pillow` (crisp RGBA alpha icons) and `pywebview` (Edge WebView2 Settings Studio)

### Linux (Arch / Hyprland / Wayland)

```bash
git clone https://github.com/KBug16507/quota-memes.git
cd quota-memes

# Install the Antigravity CLI (agy) plugin
agy plugin install ./plugin
ln -sf ~/.gemini/config/plugins/quota-memes/bin/quota-meme.mjs ~/.local/bin/quota-meme

# Start the per-window overlay & open Native Settings Studio
quota-meme overlay start
quota-meme studio
```

### Windows 10 / 11 (PowerShell)

```powershell
git clone https://github.com/KBug16507/quota-memes.git
cd quota-memes
.\scripts\install-windows.ps1
```

The Windows installer verifies Node.js & Python 3, installs optional `pillow` & `pywebview`, registers the Antigravity plugin if `agy` is present, and creates a `quota-meme.cmd` shim in `%USERPROFILE%\.local\bin`.

### Direct Mouse Controls on Overlay Icons

- **Left-drag** any overlay icon to reposition it anywhere inside its AI window (saved automatically per window).
- **Right-click** any overlay icon to open the theme-synced **Quick Settings Popup** — adjust volume, switch Sound Bundles, change fall height, swap items, trigger **Spam** rain, open **Studio**, **Hide this icon** (for that window only), or **Quit all**.

---

## CLI Command Reference

Every CLI command syncs live in both directions across all visible overlay icons and the Native Settings Studio.

```bash
# Status & Session Monitoring
quota-meme status [--json] [--no-quota] [--refresh-quota]
quota-meme apps [--json]                             # List tracked AI CLI/Desktop windows
quota-meme reset [sessionKey | all]                  # Reset one session or all sessions

# Conversion Items
quota-meme item list                                 # List all 16 built-in + custom items
quota-meme item mi-hao-hao                           # Switch active conversion item

# Isolated Sound Bundles & Audio
quota-meme audio bundle list                         # List built-in & custom sound bundles
quota-meme audio bundle <water|wood-paper|arcade-8bit|minimal|<id>>
quota-meme audio bundle create "Lofi Rain" [--fallback silent|water|wood-paper|arcade-8bit|minimal]
quota-meme audio bundle delete <id>
quota-meme audio custom <ui|progress|stamp|bounce> <file_path|clear> [--bundle <id>]
quota-meme audio volume <0-100>                      # Set master volume
quota-meme audio mute | unmute                       # Mute or unmute all audio
quota-meme audio ui|progress|bounce <on|off>         # Toggle individual channels
quota-meme audio test [bundle|ui|progress|stamp|bounce]

# Overlay, Display & Per-Icon Control
quota-meme overlay start | stop | status | test [N]  # Control overlay or spam N falling items
quota-meme studio                                    # Open Native Settings Studio
quota-meme fall <80-1200 | bottom>                   # Mid-air fade height or window bottom bounce
quota-meme position <top-right|bottom-right|top-left|bottom-left|reset>
quota-meme icon-size <44-112>                        # Overlay icon size (px)
quota-meme icon-opacity <35-100>                     # Overlay icon opacity (%)
quota-meme icon list | hide <key> [label] | show <key|all>
quota-meme always-show <on|off>                      # Show icons even at 0 tokens
quota-meme badge | inline | reduced-fx <on|off>      # Toggle display flags
quota-meme theme <light|dark>                        # Switch Light / Dark theme
quota-meme lang <en|vi>                              # Switch English / Vietnamese
quota-meme currency <usd|vnd>                        # Switch USD / VND display
quota-meme component <showCountBadge|showHoverRing|showFadedBase|showRainEffect|showQuickPopupAudio|showQuickPopupFall|showQuickPopupItems|showStudioActiveBar|showStudioQuotaCard> <on|off>

# Pricing Registries & Offline Mode
quota-meme sync [--source auto|models-dev|openrouter|litellm] [--apply]
quota-meme lock | unlock                             # Lock or unlock model rates
quota-meme offline <on|off>                          # Block 100% of pricing network requests
```

> **Natural-Language Control:** The bundled Antigravity skill (`plugin/skills/quota-memes/SKILL.md`) lets you configure Quota Memes in plain English or Vietnamese directly inside your AI chat (e.g., *"Switch to RTX 5090, set fall height to 220px, and turn on Offline Mode"*).

---

## Architecture & Repository Layout

```mermaid
flowchart LR
    CLI["AI CLIs & IDEs (Antigravity, Claude, Codex, Gemini, Cline/Roo)"] --> Hooks["Hook Entry & Multi-App Watcher (Node.js)"]
    Hooks --> Engine["Pricing & Lossless Accumulator Engine"]
    Engine --> Store["Canonical Local Data Dir (~/.config/quota-memes or %APPDATA%\\quota-memes)"]
    Store <--> IPC["Local-Only IPC (Unix Socket / 127.0.0.1:47891)"]
    IPC <--> Overlay["Native Per-Window Overlay (GTK3+Cairo / Win32+Tkinter)"]
    IPC <--> Studio["Native Settings Studio (WebKit2GTK / Edge WebView2)"]
    Overlay --> Audio["Python PCM Foley Audio (audio_foley.py)"]
    Studio --> Audio
```

```text
quota_memes/
├── docs/screenshots/          # High-DPI UI showcase screenshots used in this README
├── public/items/              # 16 real-photo transparent 256x256 RGBA PNG cutouts
├── plugin/                    # Ready-to-install Antigravity CLI plugin bundle
│   ├── bin/                   # Bundled Node ESM entrypoints (hook.mjs, quota-meme.mjs)
│   ├── native/                # Cross-platform native Python runtime
│   │   ├── overlay.py         # Linux Wayland/Hyprland GTK3 + Cairo + GtkLayerShell overlay
│   │   ├── overlay_win.py     # Windows 10/11 Win32 + Tkinter + Pillow overlay
│   │   ├── studio.py          # Linux GTK3 + WebKit2GTK native Studio (zero HTTP server)
│   │   ├── studio_win.py      # Windows pywebview Edge WebView2 / Tkinter Studio
│   │   ├── audio_foley.py     # Zero-dependency PCM Foley synthesizer & isolated bundle player
│   │   ├── ipc_transport.py   # Unix Domain Socket (Linux) / loopback TCP (Windows) IPC
│   │   └── i18n_native.py     # Bilingual EN/VI native strings
│   ├── skills/quota-memes/    # Natural-language AI control skill
│   └── ui/                    # Prebuilt Studio assets + cutout PNGs loaded in-process
├── scripts/                   # Plugin bundler, anti-pattern auditor, Windows PowerShell installer
└── src/                       # TypeScript + React 19 source code & 62 Vitest unit/UI tests
    ├── cli/                   # CLI command router & Antigravity hook entrypoint
    ├── components/            # Warm Paper/Ink UI primitives & Item Catalog / Custom Importer
    ├── data/                  # Default 16-item catalog, price dictionary & 2026 pricing snapshot
    ├── engine/                # Accumulator, pricing math, 3-registry sync, sound bundles & CLI adapters
    ├── i18n/                  # Full English / Vietnamese translations
    └── studio/                # Native Settings Studio React app & JS <-> Native bridge
```

---

## Privacy & Network Transparency

Quota Memes is engineered **100% Local-First**: zero telemetry, zero analytics, zero public HTTP servers, and zero prompt or source-code uploads. All settings, session stats, custom images, and personal audio files live inside a single user-owned directory (`~/.config/quota-memes/` on Linux or `%APPDATA%\quota-memes\` on Windows).

| Outbound Request / Action | Purpose | Trigger | How to Disable |
| :--- | :--- | :--- | :--- |
| `models.dev/api.json` · `openrouter.ai/api/v1/models` · `BerriAI/litellm` | Fetch latest `$/1M` token pricing rates | Manual only (`Sync` button or `quota-meme sync`) | Enable **Offline Mode** (`quota-meme offline on`) to block 100% of requests |
| Custom Image URL (`https://...`) | Download a custom item image | Only when you paste a URL in **Import Image** | Pick a local image file (zero network calls) |
| Provider Pricing Docs | Open official pricing reference in your browser | Explicit click only | Never opened automatically |
| Local `agy usage --json` | Read remaining Antigravity quota buckets | Local CLI invocation only | Hide quota card anytime in Settings |

**OS Permissions:** Window geometry queries (`hyprctl` on Linux / `EnumWindows` on Windows) are used strictly to anchor each icon to its AI window — **never** screenshots and **never** keylogging. Audio playback (`pw-play`/`paplay`/`aplay` or `winsound`) plays SFX only — **never** microphone access. See [`PRIVACY.md`](./PRIVACY.md) for the complete policy.

---

## Customize or Rebuild With Your Own AI

Want to tailor Quota Memes to your personal workflow or have an AI coding agent rebuild a custom edition from scratch?

- **[`PROMPT_REBUILD_BY_AI.md`](./PROMPT_REBUILD_BY_AI.md):** Complete English & Vietnamese architectural blueprint prompt you can paste into Antigravity CLI, Claude Code, Codex, Gemini CLI, Cursor, or ChatGPT to generate your own personalized version.
- **[`AI_CUSTOMIZE_PROMPT.md`](./AI_CUSTOMIZE_PROMPT.md):** Ready-to-copy customization prompt documenting all CLI commands and live-sync hooks so any AI assistant can reconfigure items, audio bundles, overlays, and themes for you.

---

## Development & Verification

```bash
# Install dependencies
npm install

# Run full verification pipeline:
# TypeScript typecheck -> 62 Vitest tests -> anti-pattern audit -> Vite build -> plugin bundle
npm run verify

# Verify Python native modules & zero-dependency Foley audio synthesizer
python3 -m py_compile plugin/native/*.py
python3 plugin/native/audio_foley.py --self-test
```

---

## License

Released under the **MIT License** — see [`LICENSE`](./LICENSE) for details.
