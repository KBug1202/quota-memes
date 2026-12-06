#Requires -Version 5.1
<#
.SYNOPSIS
  Windows 10/11 installer for Quota Memes (Xưởng Quy Đổi Token).
.DESCRIPTION
  Verifies Node.js (>=20) and Python 3, installs optional Pillow & pywebview for
  crisp Win32 alpha icons and Edge WebView2 Settings window, installs the
  Antigravity CLI plugin, and creates a `quota-meme.cmd` shim in %USERPROFILE%\.local\bin.
#>

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$PluginDir = Join-Path $RepoRoot "plugin"

Write-Host "[quota-memes] Checking Node.js and Python 3..." -ForegroundColor Cyan
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js (>= 20) is required. Install from https://nodejs.org/"
}
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
  throw "Python 3 is required. Install from https://www.python.org/"
}

Write-Host "[quota-memes] Installing optional Windows UI packages (pillow, pywebview)..." -ForegroundColor Cyan
python -m pip install --user --quiet pillow pywebview 2>$null
if ($LASTEXITCODE -ne 0) {
  Write-Host "[quota-memes] Optional pip install skipped; built-in tkinter fallback remains available." -ForegroundColor Yellow
}

if (-not (Test-Path (Join-Path $PluginDir "bin\quota-meme.mjs"))) {
  Write-Host "[quota-memes] Building plugin bundle..." -ForegroundColor Cyan
  Push-Location $RepoRoot
  npm run build
  npm run build:plugin
  Pop-Location
}

$LocalBin = Join-Path $env:USERPROFILE ".local\bin"
New-Item -ItemType Directory -Force -Path $LocalBin | Out-Null

if (Get-Command agy -ErrorAction SilentlyContinue) {
  Write-Host "[quota-memes] Installing Antigravity CLI plugin..." -ForegroundColor Cyan
  agy plugin uninstall quota-memes 2>$null | Out-Null
  agy plugin install $PluginDir
  $InstalledCli = Join-Path $env:USERPROFILE ".gemini\config\plugins\quota-memes\bin\quota-meme.mjs"
} else {
  $InstalledCli = Join-Path $PluginDir "bin\quota-meme.mjs"
}

$CmdShim = Join-Path $LocalBin "quota-meme.cmd"
@"
@echo off
node "$InstalledCli" %*
"@ | Set-Content -Path $CmdShim -Encoding ASCII

if ($env:PATH -notlike "*$LocalBin*") {
  Write-Host "[quota-memes] Tip: add $LocalBin to your User PATH to run 'quota-meme' anywhere." -ForegroundColor Yellow
}

Write-Host "[quota-memes] Verifying installation..." -ForegroundColor Cyan
& $CmdShim status --no-quota
Write-Host "[quota-memes] Done! Run 'quota-meme overlay start' and 'quota-meme studio'." -ForegroundColor Green
