#Requires -Version 5.1
<#
.SYNOPSIS
  Windows 10/11 installer for Quota Memes (Xưởng Quy Đổi Token).
.DESCRIPTION
  Verifies the Rust toolchain (cargo), builds the workspace release binaries
  (QuotaMemes.exe, quota-meme.exe, quota-meme-overlay.exe, quota-meme-studio.exe),
  copies them into plugin\bin\, builds the Studio UI if plugin\ui\studio.html is
  missing, registers the Antigravity CLI plugin when `agy` is installed, creates
  a `quota-meme.cmd` shim in %USERPROFILE%\.local\bin, and creates clickable
  Desktop and Start Menu shortcuts (`Quota Memes.lnk`).
#>

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$PluginDir = Join-Path $RepoRoot "plugin"
$PluginBinDir = Join-Path $PluginDir "bin"
$PluginUiDir = Join-Path $PluginDir "ui"
$IconPath = Join-Path $RepoRoot "assets\icon.ico"

Write-Host "[quota-memes] Checking Rust toolchain (cargo)..." -ForegroundColor Cyan
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
  throw "Rust toolchain (cargo) is required. Install from https://rustup.rs/"
}

Write-Host "[quota-memes] Building Rust workspace release binaries..." -ForegroundColor Cyan
Push-Location $RepoRoot
try {
  cargo build --release --workspace
  if ($LASTEXITCODE -ne 0) {
    throw "cargo build --release --workspace failed with exit code $LASTEXITCODE"
  }

  New-Item -ItemType Directory -Force -Path $PluginBinDir | Out-Null
  $ReleaseDir = Join-Path $RepoRoot "target\release"
  foreach ($Bin in @("QuotaMemes.exe", "quota-meme.exe", "quota-meme-overlay.exe", "quota-meme-studio.exe")) {
    $SrcBin = Join-Path $ReleaseDir $Bin
    if (-not (Test-Path $SrcBin)) {
      throw "Expected compiled binary not found: $SrcBin"
    }
    Copy-Item -Path $SrcBin -Destination (Join-Path $PluginBinDir $Bin) -Force
  }

  $StudioHtml = Join-Path $PluginUiDir "studio.html"
  if (-not (Test-Path $StudioHtml)) {
    Write-Host "[quota-memes] plugin\ui\studio.html missing; building frontend UI..." -ForegroundColor Cyan
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
      throw "Node.js / npm is required to build plugin\ui\studio.html. Install from https://nodejs.org/"
    }
    npm run build
    if ($LASTEXITCODE -ne 0) {
      throw "npm run build failed with exit code $LASTEXITCODE"
    }
    if (Test-Path $PluginUiDir) {
      Remove-Item -Path $PluginUiDir -Recurse -Force
    }
    Copy-Item -Path (Join-Path $RepoRoot "dist") -Destination $PluginUiDir -Recurse -Force
  }
} finally {
  Pop-Location
}

$LocalBin = Join-Path $env:USERPROFILE ".local\bin"
New-Item -ItemType Directory -Force -Path $LocalBin | Out-Null

if (Get-Command agy -ErrorAction SilentlyContinue) {
  Write-Host "[quota-memes] Installing Antigravity CLI plugin..." -ForegroundColor Cyan
  # Windows PowerShell 5.1 turns redirected native stderr into a terminating error under "Stop"
  $ErrorActionPreference = "Continue"
  agy plugin uninstall quota-memes 2>$null | Out-Null
  $ErrorActionPreference = "Stop"
  agy plugin install $PluginDir
  $InstalledBin = Join-Path $env:USERPROFILE ".gemini\config\plugins\quota-memes\bin"
} else {
  $InstalledBin = $PluginBinDir
}

$CmdShim = Join-Path $LocalBin "quota-meme.cmd"
# Keep the shim ASCII-safe when the Windows user name has accents (ASCII would write "?")
$ShimBin = $InstalledBin.Replace($env:USERPROFILE, "%USERPROFILE%")
@"
@echo off
"$ShimBin\quota-meme.exe" %*
"@ | Set-Content -Path $CmdShim -Encoding OEM

# Create clickable Desktop & Start Menu shortcuts pointing to QuotaMemes.exe
try {
  $WshShell = New-Object -ComObject WScript.Shell
  $LauncherExe = Join-Path $InstalledBin "QuotaMemes.exe"
  $ShortcutTargets = @(
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Quota Memes.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Programs")) "Quota Memes.lnk")
  )
  foreach ($LnkPath in $ShortcutTargets) {
    $Shortcut = $WshShell.CreateShortcut($LnkPath)
    $Shortcut.TargetPath = $LauncherExe
    $Shortcut.WorkingDirectory = $InstalledBin
    $Shortcut.Description = "Quota Memes - AI Token Overlay & Studio"
    if (Test-Path $IconPath) {
      $Shortcut.IconLocation = $IconPath
    }
    $Shortcut.Save()
  }
  Write-Host "[quota-memes] Created Desktop and Start Menu shortcuts (Quota Memes)." -ForegroundColor Green
} catch {
  Write-Host "[quota-memes] Warning: could not create shortcuts: $_" -ForegroundColor Yellow
}

if ($env:PATH -notlike "*$LocalBin*") {
  Write-Host "[quota-memes] Tip: add $LocalBin to your User PATH to run 'quota-meme' anywhere." -ForegroundColor Yellow
}

Write-Host "[quota-memes] Verifying installation..." -ForegroundColor Cyan
& $CmdShim status --no-quota
Write-Host "[quota-memes] Done! Double-click 'Quota Memes' on your Desktop or run 'quota-meme studio'." -ForegroundColor Green
