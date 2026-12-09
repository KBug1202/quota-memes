# Changelog

All notable changes to **Quota Memes (Xưởng Quy Đổi Token)** are documented in this file.

## [1.2.0] - 2026-12-09

### Added
- **Studio Close Confirmation Dialog (`studioCloseBehavior`):** Closing Studio (via OS `X`, header `×`, or `Esc`) while Overlay is running now asks whether to **Close Studio only (keep Overlay running)** or **Quit everything (Studio + Overlay)**, with a **Remember my choice** option configurable in the Display tab (`ask` | `studio` | `all`).
- **New CLI Commands:** Added `quota-meme close-behavior [ask|studio|all]` and `quota-meme quit` (alias `exit`) to cleanly stop both Overlay and Studio cross-platform.
- **Day / Month (Default) / Year Token Aggregation & Heatmap:** Added multi-period aggregation across Day, Month (default), and Year views in both Studio UI (`DailyHeatmapPanel`) and CLI (`quota-meme daily|summary [month|day|year]`), including 4-bucket cost splits, per-CLI/per-model breakdowns, and lossless item conversions.
- **Per-Session Quota & 2D Rain Scope Isolation:** Isolated quota tracking and physics item rain per active session/window across both Windows (Win32) and Linux (Wayland/Hyprland) overlays.
- **2026 Item Pricing & Valorant VP:** Updated default item prices to 2026 real-world values, switched Valorant Rank Rating (`valorant-rr`) to Valorant Points (`valorant-vp`), and aligned real-world gaming item pricing.

### Fixed
- **Window Matcher Precision (Linux & Browsers):** Excluded web browsers from generic title fallback matching and added detection for the Linux Claude Desktop window class.

### Changed
- **English-Only Terminal CLI:** All `quota-meme` terminal output, help, usage, and error messages now default to English, while Studio & Overlay UI continue to support Vietnamese and English (`quota-meme lang <vi|en>`).
- **Documentation & Screenshots:** Updated `README.md` positioning callout, CLI quick controls, and refreshed the live overlay screenshot (`docs/screenshots/agy-cli-live-overlay.png`).

## [1.1.0] - 2026-12-07

### Added
- **Separate 4-Bucket Token Pricing & Long-Context Tiers:** Track and display independent USD/VND costs for **Uncached Input**, **Cache Write**, **Cache Read**, and **Output / Thinking** tokens (`inputCostUSD`, `cacheWriteCostUSD`, `cacheReadCostUSD`, `outputCostUSD`) across Rust core, CLI, Studio RPC, and Studio UI, including context-tiered pricing thresholds (`>100k`, `>200k`, `>272k`).
- **64+ Linked Official AI Models:** Expanded curated pricing snapshot across Google, Anthropic, OpenAI, DeepSeek, and xAI, upgraded live registry sync (`models.dev`, `OpenRouter`, `LiteLLM`) to parse long-context tiers and sanitize stale non-Anthropic cache-write rates, added clickable official pricing documentation links, and improved dot/dash canonical version matching (e.g., `claude-opus-4-6` → `claude-opus-4.6`).
- **Non-Destructive Cost Re-Conversion (`recalculate`):** Added `quota-meme recalculate [--sync] [--no-transcripts] [--json]` and Studio RPC `recalculateCosts` + UI buttons to re-price `state.json` and `daily-history.json` while preserving cursors and hot-updating live overlays over IPC without stopping running daemons.
- **Studio Daily & Pricing UX Upgrades:** Promoted **Daily** heatmap next to **Items** with default `Cost / Items` metric, 4-column token+cost breakdown cards with share percentages, live token-to-item conversion preview strip, bilingual accent-insensitive item search, and configurable polling/refresh intervals (`tokenPollIntervalSeconds` default `30s`, `dailyRefreshIntervalMinutes` default `60m`, `pricingSyncIntervalMinutes` default `24h`).

### Fixed
- **Multi-Model Daily Attribution:** Replaced single-model daily recording with per-delta batch attribution so mixed-model and subagent turns are attributed accurately to each model.
- **Aggregated Context-Tier Guard:** Prevented fallback aggregated multi-turn cost calculations from falsely triggering single-turn long-context pricing tiers.
- **Watcher CPU & Daily Scroll Stability:** Fixed watcher polling CPU spin loop and eliminated Daily tab scroll jumps on background state updates.
- **Windows CI & Loopback IPC Reliability:** Hardened `atomic_write_json` temp-file uniqueness & Windows rename retries, added graceful TCP write shutdown in loopback IPC, normalized `file:///C:/...` subagent URIs, and eliminated unused workspace dependency warnings (`notify`).

## [1.0.0] - 2026-12-06

### Added
- Pure-Rust 6-crate workspace (`QuotaMemes`, `quota-meme`, `quota-meme-overlay`, `quota-meme-studio`) with zero runtime Node.js, Python, `ffmpeg`, or `powershell.exe` dependencies.
- Multi-CLI/IDE tracking for Antigravity (CLI, Desktop, IDE, subagents, `/swarm`, workflows), Claude Code, OpenAI Codex, Gemini CLI, and VS Code/Cursor (`Cline` & `Roo Code`).
- Shared per-CLI quota pooling (`per-cli` / `per-session`), 16 real-photo cutout items + custom image import, 4 isolated Foley sound bundles, GitHub-style Daily/Month/Year heatmaps, Linux Hyprland/Wayland Layer-Shell overlay, and Windows Win32 per-pixel alpha overlay + System Tray + Inno Setup installer & Portable ZIP.
