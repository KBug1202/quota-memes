> **This is an AI slop project** — I've included the [prompt](./PROMPT_REBUILD_BY_AI.md) so you can build it yourself. Just leave a ⭐ Star to support me!

<div align="center">

# Quota Memes

**Turn real-time AI coding token spend into real-world items filling up and raining inside every AI CLI & IDE window.**

*100% Local-First for **Windows 11 / 10** and **Linux (Hyprland / Wayland)** — zero web server, zero telemetry, zero code upload.*

[![GitHub Stars](https://img.shields.io/github/stars/KBug16507/quota-memes?style=for-the-badge&logo=github&color=E5B33A)](https://github.com/KBug16507/quota-memes)
[![Platforms](https://img.shields.io/badge/Platforms-Windows%2011%2F10%20%7C%20Linux-1F8260?style=for-the-badge)](#quick-start)
[![Local-First](https://img.shields.io/badge/Privacy-100%25%20Local--First-256FA8?style=for-the-badge)](./PRIVACY.md)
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

> **Requirements:** [Node.js](https://nodejs.org/) `>= 20` & [Python 3](https://www.python.org/).  
> Automatically tracks **Antigravity (`agy`)**, **Claude Code**, **OpenAI Codex**, **Gemini CLI**, and **VS Code / Cursor (`Cline` & `Roo Code`)**.

### Windows 11 / 10 (PowerShell)

```powershell
git clone https://github.com/KBug16507/quota-memes.git
cd quota-memes

# Installs optional Pillow & pywebview (Edge WebView2), registers plugin if `agy` is installed,
# and creates `quota-meme.cmd` in %USERPROFILE%\.local\bin
.\scripts\install-windows.ps1

# Start the overlay & open Settings Studio
quota-meme overlay start
quota-meme studio
```

> If `quota-meme` is not recognized in a new terminal, add `%USERPROFILE%\.local\bin` to your User `PATH` (or run `node .\plugin\bin\quota-meme.mjs overlay start`).

### Linux (Hyprland / Wayland)

1. **Install native GTK3 / Layer-Shell / WebKit2 packages:**
   - **Arch Linux:** `sudo pacman -S gtk3 gtk-layer-shell webkit2gtk-4.1 python-gobject python-cairo pipewire`
   - **Ubuntu / Debian:** `sudo apt install python3-gi python3-cairo gir1.2-gtk-3.0 gir1.2-gtklayershell-0.1 gir1.2-webkit2-4.1 pipewire`
   - **Fedora:** `sudo dnf install python3-gobject python3-cairo gtk3 gtk-layer-shell webkit2gtk4.1 pipewire-utils`

2. **Clone, link CLI, and launch:**

```bash
git clone https://github.com/KBug16507/quota-memes.git
cd quota-memes

# With Antigravity CLI (agy):
agy plugin install ./plugin
ln -sf ~/.gemini/config/plugins/quota-memes/bin/quota-meme.mjs ~/.local/bin/quota-meme

# Or standalone (Claude Code / Codex / Gemini CLI / VS Code / Cursor):
# ln -sf "$PWD/plugin/bin/quota-meme.mjs" ~/.local/bin/quota-meme

# Start the overlay & open Settings Studio
quota-meme overlay start
quota-meme studio
```

### Quick Controls

- **Left-drag** an overlay icon to move it inside its AI window; **right-click** for Quick Settings (volume, sound bundles, items, spam rain, hide icon).
- Run `quota-meme overlay test 5` to preview item rain, or `quota-meme overlay stop` to stop the overlay.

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
