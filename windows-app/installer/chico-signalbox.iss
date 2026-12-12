; Setup für die Windows-App (Inno Setup 6). Bauen: windows-app\installer\bauen.ps1
; Ohne Administratorrechte, in den Benutzerordner: so kann sich die App weiter selbst aktualisieren.
; Deinstallieren beendet App, Server und Brücke, entfernt den Autostart und fragt, ob auch die Daten weg sollen (Standard: nein).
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
; Name in der App-Liste ohne Version: die zeigt Windows schon darunter
UninstallDisplayName=Chico Signalbox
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
; Englisch vorausgewählt, Deutsch und Polnisch zur Wahl
LanguageDetectionMethod=none

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
Name: "pl"; MessagesFile: "compiler:Languages\Polish.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#Exe}"; DestDir: "{app}"; DestName: "chico-signalbox.exe"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\vendor\lizenzen\*"; DestDir: "{app}\lizenzen"; Flags: ignoreversion

Source: "deinstallieren.ps1"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Chico Signalbox"; Filename: "{app}\chico-signalbox.exe"
Name: "{autodesktop}\Chico Signalbox"; Filename: "{app}\chico-signalbox.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\chico-signalbox.exe"; Description: "{cm:LaunchProgram,Chico Signalbox}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; vom Selbst-Update übrig gebliebene alte Version
Type: files; Name: "{app}\chico-signalbox.exe.alt"
Type: files; Name: "{app}\chico-signalbox.alt"

[CustomMessages]
de.DatenLoeschen=Auch alle Daten auf diesem PC löschen?%n%nAnmeldung, Einstellungen und der Server auf diesem PC mit allen Projekten. Das lässt sich nicht rückgängig machen.%n%nServer und Brücke werden in jedem Fall beendet.
en.DatenLoeschen=Also delete all data on this PC?%n%nSign-in, settings and the server on this PC with all projects. This cannot be undone.%n%nServer and bridge are stopped either way.
pl.DatenLoeschen=Usunąć też wszystkie dane z tego komputera?%n%nLogowanie, ustawienia i serwer na tym komputerze ze wszystkimi projektami. Tej operacji nie można cofnąć.%n%nSerwer i mostek zostaną zatrzymane w każdym przypadku.

[Code]
var
  DatenWeg: Boolean;

function InitializeUninstall(): Boolean;
begin
  { /DATENWEG: ohne Nachfrage löschen (für stille Deinstallation); sonst ist Nein vorausgewählt }
  DatenWeg := (Pos('/DATENWEG', UpperCase(GetCmdTail)) > 0) or
    (SuppressibleMsgBox(CustomMessage('DatenLoeschen'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES);
  Result := True;
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var
  Ergebnis: Integer;
  Schalter: String;
begin
  if Step <> usUninstall then exit;
  if DatenWeg then Schalter := ' -Daten';
  Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\deinstallieren.ps1') + '"' + Schalter, '', SW_HIDE, ewWaitUntilTerminated, Ergebnis);
end;
