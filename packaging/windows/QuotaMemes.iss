; Quota Memes (Xưởng Quy Đổi Token) — Inno Setup 6 Installer Script
; Per-user install (no Admin / UAC prompt required).

#define MyAppName "Quota Memes"
#define MyAppVersion "1.1.0"
#define MyAppPublisher "Quota Memes"
#define MyAppExeName "QuotaMemes.exe"

[Setup]
AppId={{8D4F6A2E-5C31-4B9E-A1D2-9F0E3B4C7A11}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\QuotaMemes
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=..\..\dist-windows
OutputBaseFilename=QuotaMemes-Setup-Windows
SetupIconFile=..\..\assets\icon.ico
UninstallDisplayIcon={app}\bin\{#MyAppExeName}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &Desktop shortcut"; GroupDescription: "Additional shortcuts:"
Name: "startup"; Description: "Start Quota Memes overlay automatically with &Windows"; GroupDescription: "Startup:"

[Files]
Source: "..\..\plugin\bin\QuotaMemes.exe"; DestDir: "{app}\bin"; Flags: ignoreversion
Source: "..\..\plugin\bin\quota-meme.exe"; DestDir: "{app}\bin"; Flags: ignoreversion
Source: "..\..\plugin\bin\quota-meme-overlay.exe"; DestDir: "{app}\bin"; Flags: ignoreversion
Source: "..\..\plugin\bin\quota-meme-studio.exe"; DestDir: "{app}\bin"; Flags: ignoreversion
Source: "..\..\plugin\ui\*"; DestDir: "{app}\ui"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\assets\icon.ico"; DestDir: "{app}\assets"; Flags: ignoreversion

[Icons]
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\bin\{#MyAppExeName}"; WorkingDir: "{app}\bin"; IconFilename: "{app}\assets\icon.ico"; Tasks: desktopicon
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\bin\{#MyAppExeName}"; WorkingDir: "{app}\bin"; IconFilename: "{app}\assets\icon.ico"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "QuotaMemes"; ValueData: """{app}\bin\{#MyAppExeName}"" --overlay-only"; Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "{app}\bin\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Flags: nowait postinstall skipifsilent
