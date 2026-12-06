#Requires -Version 5.1
<#
.SYNOPSIS
  Packages Quota Memes for 1-click Windows distribution.
.DESCRIPTION
  Copies compiled Rust release binaries into plugin\bin\ and built Studio UI into
  plugin\ui\, creates dist-windows\QuotaMemes-Windows-Portable.zip (including a
  1-click Create-Desktop-Shortcut.vbs helper), and compiles
  dist-windows\QuotaMemes-Setup-Windows.exe when Inno Setup (ISCC.exe) is present.
#>

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$ReleaseDir = Join-Path $RepoRoot "target\release"
$PluginDir = Join-Path $RepoRoot "plugin"
$PluginBinDir = Join-Path $PluginDir "bin"
$PluginUiDir = Join-Path $PluginDir "ui"
$AssetsDir = Join-Path $RepoRoot "assets"
$DistWinDir = Join-Path $RepoRoot "dist-windows"
$StageDir = Join-Path $DistWinDir "portable-stage"
$PortableZip = Join-Path $DistWinDir "QuotaMemes-Windows-Portable.zip"
$IssPath = Join-Path $RepoRoot "packaging\windows\QuotaMemes.iss"

$Binaries = @(
  "QuotaMemes.exe",
  "quota-meme.exe",
  "quota-meme-overlay.exe",
  "quota-meme-studio.exe"
)

New-Item -ItemType Directory -Force -Path $PluginBinDir | Out-Null
foreach ($Bin in $Binaries) {
  $SrcBin = Join-Path $ReleaseDir $Bin
  $DestBin = Join-Path $PluginBinDir $Bin
  if (Test-Path $SrcBin) {
    Copy-Item -Path $SrcBin -Destination $DestBin -Force
  } elseif (-not (Test-Path $DestBin)) {
    throw "Missing compiled binary: $SrcBin (run 'cargo build --release --workspace' first)"
  }
}

$StudioHtml = Join-Path $PluginUiDir "studio.html"
$DistStudioHtml = Join-Path $RepoRoot "dist\studio.html"
if (Test-Path $DistStudioHtml) {
  if (Test-Path $PluginUiDir) {
    Remove-Item -Path $PluginUiDir -Recurse -Force
  }
  Copy-Item -Path (Join-Path $RepoRoot "dist") -Destination $PluginUiDir -Recurse -Force
} elseif (-not (Test-Path $StudioHtml)) {
  throw "Missing Studio UI: run 'npm run build' first."
}

New-Item -ItemType Directory -Force -Path $DistWinDir | Out-Null
if (Test-Path $StageDir) {
  Remove-Item -Path $StageDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path (Join-Path $StageDir "bin") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $StageDir "assets") | Out-Null

# Root launcher + bin/ directory + ui/ + assets/icon.ico
Copy-Item -Path (Join-Path $PluginBinDir "QuotaMemes.exe") -Destination (Join-Path $StageDir "QuotaMemes.exe") -Force
foreach ($Bin in $Binaries) {
  Copy-Item -Path (Join-Path $PluginBinDir $Bin) -Destination (Join-Path $StageDir "bin\$Bin") -Force
}
Copy-Item -Path $PluginUiDir -Destination (Join-Path $StageDir "ui") -Recurse -Force
$IconSrc = Join-Path $AssetsDir "icon.ico"
if (Test-Path $IconSrc) {
  Copy-Item -Path $IconSrc -Destination (Join-Path $StageDir "assets\icon.ico") -Force
}

$VbsHelper = @'
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
targetExe = fso.BuildPath(baseDir, "QuotaMemes.exe")
iconFile = fso.BuildPath(baseDir, "assets\icon.ico")
desktopPath = shell.SpecialFolders("Desktop")
shortcutPath = fso.BuildPath(desktopPath, "Quota Memes.lnk")

Set lnk = shell.CreateShortcut(shortcutPath)
lnk.TargetPath = targetExe
lnk.WorkingDirectory = baseDir
If fso.FileExists(iconFile) Then
  lnk.IconLocation = iconFile
End If
lnk.Description = "Quota Memes - AI Token Overlay & Studio"
lnk.Save

MsgBox "Desktop shortcut created: " & shortcutPath, vbInformation, "Quota Memes"
'@
Set-Content -Path (Join-Path $StageDir "Create-Desktop-Shortcut.vbs") -Value $VbsHelper -Encoding ASCII

if (Test-Path $PortableZip) {
  Remove-Item -Path $PortableZip -Force
}
Write-Host "[package-windows] Creating $PortableZip..." -ForegroundColor Cyan
Compress-Archive -Path (Join-Path $StageDir "*") -DestinationPath $PortableZip -CompressionLevel Optimal
Remove-Item -Path $StageDir -Recurse -Force

# Compile Inno Setup installer if ISCC.exe is available
$Iscc = $null
$IsccCmd = Get-Command iscc -ErrorAction SilentlyContinue
if ($IsccCmd) {
  $Iscc = $IsccCmd.Source
} else {
  $Candidates = @(
    (Join-Path ${env:ProgramFiles(x86)} "Inno Setup 6\ISCC.exe"),
    (Join-Path $env:ProgramFiles "Inno Setup 6\ISCC.exe"),
    (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe")
  )
  foreach ($Candidate in $Candidates) {
    if ($Candidate -and (Test-Path $Candidate)) {
      $Iscc = $Candidate
      break
    }
  }
}

if ($Iscc) {
  Write-Host "[package-windows] Compiling Inno Setup installer via $Iscc..." -ForegroundColor Cyan
  & $Iscc $IssPath
  if ($LASTEXITCODE -ne 0) {
    throw "ISCC failed with exit code $LASTEXITCODE"
  }
  Write-Host "[package-windows] Built dist-windows\QuotaMemes-Setup-Windows.exe" -ForegroundColor Green
} else {
  Write-Host "[package-windows] Inno Setup (ISCC.exe) not found; skipped .exe installer build." -ForegroundColor Yellow
}

Write-Host "[package-windows] Done! Output directory: $DistWinDir" -ForegroundColor Green
