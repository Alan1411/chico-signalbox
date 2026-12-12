; Setup für die Windows-App (Inno Setup 6). Bauen: windows-app\installer\bauen.ps1
; Ohne Administratorrechte, in den Benutzerordner: so kann sich die App weiter selbst aktualisieren.
; Deinstallieren entfernt nur die App. Server, Brücke und Daten unter %LOCALAPPDATA%\ChicoSignalbox bleiben.
#ifndef Version
  #define Version "0.0.0"
#endif
#ifndef Exe
  #define Exe "D:\rust-build\public\release\chico-signalbox.exe"
#endif

[Setup]
AppId={{6E1B0C7A-3A55-4F0E-9B1D-2C7F4A8E5D31}
AppName=Chico Signalbox
AppVersion={#Version}
AppPublisher=Chico
DefaultDirName={localappdata}\Programs\Chico Signalbox
DefaultGroupName=Chico Signalbox
DisableProgramGroupPage=yes
DisableDirPage=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
LicenseFile=..\..\LICENSE
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\chico-signalbox.exe
OutputBaseFilename=Chico-Signalbox-Setup-{#Version}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "pl"; MessagesFile: "compiler:Languages\Polish.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#Exe}"; DestDir: "{app}"; DestName: "chico-signalbox.exe"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\vendor\lizenzen\*"; DestDir: "{app}\lizenzen"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Chico Signalbox"; Filename: "{app}\chico-signalbox.exe"
Name: "{autodesktop}\Chico Signalbox"; Filename: "{app}\chico-signalbox.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\chico-signalbox.exe"; Description: "{cm:LaunchProgram,Chico Signalbox}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; vom Selbst-Update übrig gebliebene alte Version
Type: files; Name: "{app}\chico-signalbox.exe.alt"
Type: files; Name: "{app}\chico-signalbox.alt"
