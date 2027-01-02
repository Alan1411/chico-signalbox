<div align="center">

<img src="docs/screenshots/banner.jpg" alt="Chico Signalbox als Leuchtschild mit Schnee, darunter die Übersicht der App" width="100%" />

[Website](https://chico-signalbox.cc) · [English](README.md) · **Deutsch** · [Polski](README.pl.md)

![Node 22.5+](https://img.shields.io/badge/Node-22.5%2B-339933)
![Plattformen](https://img.shields.io/badge/l%C3%A4uft%20auf-Linux%20%C2%B7%20Windows%20%C2%B7%20macOS-555)
![Windows-App](https://img.shields.io/badge/Windows--App-nativ%20(Rust)-0078D6)
![Lizenz MIT](https://img.shields.io/badge/Lizenz-MIT-green)
[![Unterstütz mich auf Ko-fi](https://img.shields.io/badge/Ko--fi-Unterst%C3%BCtz%20mich-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/signalbox)

</div>

Chico Signalbox ist eine selbst gehostete Tafel für die Arbeit mit Coding-KIs. Du schreibst auf, was Claude Code, Codex oder Antigravity tun sollen, behältst deine Projekte im Blick und siehst, wie viele Tokens sie verbraucht haben. Sie läuft auf deinem eigenen Rechner oder Server, ohne Cloud-Konto und ohne Tracking.

https://github.com/user-attachments/assets/ac50123f-d5af-441d-82f4-0ba80915f00a

[Video in voller Qualität (19 MB)](https://github.com/Alan1411/chico-signalbox/releases/download/v0.3.41/chico-signalbox-video.mp4)

## Was sie kann

Alle Daten in den Bildern sind erfunden. Die Bilder zeigen die englische Oberfläche.

### Übersicht

Eine Seite für den Tag, am Computer ganz ohne Scrollen. Oben tippst du eine neue Aufgabe ein. Darunter steht jede Lampe für gleich viele Tokens: Die Farbe ist das KI-Tool, die Gruppe das Projekt. Dann kommen der nächste Schritt jedes Projekts, deine Arbeitszeiten und die letzten Änderungen. Du kannst alles ausblenden und umsortieren.

<img src="docs/screenshots/overview.webp" alt="Übersicht mit Feld für eine neue Aufgabe, Token-Lampen je Projekt, nächsten Schritten, Arbeitszeiten und letzten Änderungen" width="100%" />

### Eingang

Schreib eine Aufgabe, Idee, einen Fehler oder eine Frage auf. Deine KI holt sie ab, markiert sie als gelesen und notiert, was sie gemacht hat.

<img src="docs/screenshots/inbox.webp" alt="Eingang mit Feld für neue Aufgaben und einer Liste mit Ergebnissen" width="100%" />

### Projekte

Status, Fortschritt und nächster Schritt für jedes Projekt, als Karten, Tabelle oder Kanban, mit Aufgaben, Notizen und Verlauf.

<img src="docs/screenshots/projects.webp" alt="Projekte mit Status, nächstem Schritt und Fortschritt" width="100%" />

### Tokens

Verbrauch pro Tag, Modell und Projekt, mit Cache-Anteil und geschätzten Kosten.

<img src="docs/screenshots/tokens.webp" alt="Token-Verbrauch pro Tag für Claude, Codex und Antigravity" width="100%" />

### Statistiken

Commits, erledigte Aufgaben und KI-Sitzungen pro Tag, Aufgaben pro Woche und Fortschritt im Verlauf.

<img src="docs/screenshots/statistics.webp" alt="Statistiken mit der Aktivität im Jahr" width="100%" />

### Bewerbungen und Fristen

Zwei Module zum Zuschalten: Bewerbungen verfolgen, außerdem Abos und Termine, die auslaufen.

<p>
<img src="docs/screenshots/applications.webp" alt="Bewerbungen mit Status und nächstem Schritt" width="49%" />
<img src="docs/screenshots/deadlines.webp" alt="Fristen und Abos mit Preisen" width="49%" />
</p>

<details>
<summary><b>Alle Module</b></summary>

Immer an: Übersicht, Projekte, Eingang, Einstellungen. Alles andere schaltest du in der Ersteinrichtung oder in `config.json` unter `module` ein und aus, danach den Server neu starten.

| Modul | Was es macht | Braucht |
|---|---|---|
| `laeufe`, `tokens`, `statistik` | KI-Läufe, Token-Verbrauch, Statistiken | |
| `bewerbungen`, `fristen` | Bewerbungen, Fristen und Abos | |
| `zwischenablage` | Verlauf der Zwischenablage und Snippets | Windows für den Wächter |
| `anmeldedaten` | verschlüsselte Passwortliste | |
| `chats` | Claude auf deinem PC fragen. **Claude arbeitet ohne Rückfragen.** | Claude Code |
| `dateien` | Dateien aus Google Drive, iCloud, OneDrive, Dropbox, Nextcloud, SFTP, SMB, S3 und mehr („Speicher verbinden“ auf der Seite Dateien), Freigabe-Links | rclone |
| `rdp`, `terminal` | Remote-Desktop, Server-Terminal | Server, guacd, python3 |
| `waechter`, `besucher` | Angriffserkennung, Besucherzahlen | Server |
| `briefing` | Morgenmeldung aufs Handy | Server |
| `praktikumCheck` | liest Antworten auf Bewerbungen aus Gmail (standardmäßig aus) | Server, App-Passwort |
| `driveSicherung` | tägliche Sicherung deiner Projekte (standardmäßig aus) | Windows |
| `server` | Serverstatus, Website-Wächter, Kalender-Abo, MCP-Verbindung für Claude (standardmäßig aus) | Server |
| `converter` | Bilder, PDF, Audio, Video und Office-Dateien auf dem eigenen Server umwandeln, ohne fremden Dienst | ffmpeg, LibreOffice, poppler |

Chats, Terminal und Remote-Desktop bleiben gesperrt, bis du sie unter **Einstellungen → Sicherheit** einschaltest.

</details>

## Designs

Zehn Designs, alle mit runden Feldern und Lampen statt Strichen. Die Web-App und die Apps für Windows, Linux und macOS sehen gleich aus. Die Navigation sitzt, wo du willst, und auf Wunsch schneit es. Im Designer kannst du dir auch eine eigene Design-Datei bauen. Die Bilder hier zeigen „Werkstatt“, das Standard-Design, mit eingeschaltetem Schnee.

<img src="docs/screenshots/designs.webp" alt="Dieselbe Seite in allen zehn Designs, je ein Streifen" width="100%" />

<details>
<summary><b>Alle zehn Designs einzeln</b></summary>

Werkstatt, Winter, Glut, Papier, Studio, Nachtzug, Fusion, Abfahrtstafel, Galerie, Sog

<p>
<img src="docs/screenshots/design-werkstatt.webp" alt="Werkstatt" width="49%" />
<img src="docs/screenshots/design-winter.webp" alt="Winter" width="49%" />
<img src="docs/screenshots/design-glut.webp" alt="Glut" width="49%" />
<img src="docs/screenshots/design-papier.webp" alt="Papier" width="49%" />
<img src="docs/screenshots/design-studio.webp" alt="Studio" width="49%" />
<img src="docs/screenshots/design-nachtzug.webp" alt="Nachtzug" width="49%" />
<img src="docs/screenshots/design-fusion.webp" alt="Fusion" width="49%" />
<img src="docs/screenshots/design-tafel.webp" alt="Abfahrtstafel" width="49%" />
<img src="docs/screenshots/design-galerie.webp" alt="Galerie" width="49%" />
<img src="docs/screenshots/design-sog.webp" alt="Sog" width="49%" />
</p>

</details>

## Installieren

| System | Das lädst du | Dann |
|---|---|---|
| Windows | `chico-signalbox-….exe` aus dem [neuesten Release](https://github.com/Alan1411/chico-signalbox/releases/latest) | Starten. Die App fragt, wie du Signalbox nutzen willst. |
| Linux | `chico-signalbox-linux-x86_64.deb` (oder `.tar.gz`) aus dem [neuesten Release](https://github.com/Alan1411/chico-signalbox/releases/latest) | Adresse deines Signalbox-Servers eingeben. |
| macOS | `chico-signalbox-macos.dmg` aus dem [neuesten Release](https://github.com/Alan1411/chico-signalbox/releases/latest) | Server-Adresse eingeben. Die App unter Systemeinstellungen → Datenschutz & Sicherheit erlauben. |
| Server und Web-App, jedes System | `npx chico-signalbox` | Das Setup öffnet sich im Browser. |

- Unter Windows wählst du „Lokal, auf diesem PC“, dann installiert die App den Server selbst (nach `%LOCALAPPDATA%\ChicoSignalbox\server` und lädt Node.js nach, falls es fehlt). Ein Terminal brauchst du nicht.
- Die Apps für Linux und macOS sind neu und wenig getestet. Sie verbinden sich mit einem vorhandenen Server. Für Token-Zahlen brauchen sie Node.js 22.5 oder neuer. Die macOS-App ist nicht von Apple beglaubigt.
- Für `npx` brauchst du [Node.js](https://nodejs.org) 22.5 oder neuer und Git. Signalbox landet in `~/chico-signalbox`, dann öffnet sich `http://localhost:4321/einrichtung.html`. Dort legst du Name, Passwort und Module fest. Für den Betrieb mit eigener Domain siehe [Auf dem eigenen Server installieren](#auf-dem-eigenen-server-installieren).
- Die macOS-App hat außerdem ein Menü in der Menüleiste mit offenen Aufgaben, Eingang, Durchsichtigkeit, dunklem Design und Signalfarbe.

## Chat auf der Login-Seite

Einstellungen → „Chat auf der Login-Seite“: Leg eine 4-stellige PIN fest. Wer sie kennt, kann dort ohne Konto Nachrichten lesen und schreiben. Ohne PIN ist der Chat aus. Falsche PINs sind begrenzt (5 pro Adresse in 15 Minuten, 30 am Tag insgesamt), Nachrichten auch.

## Cloud-Speicher

Öffne die Seite Dateien und klick auf „Speicher verbinden“. Für Google Drive, OneDrive und Dropbox auf einem Server fügst du den Text ein, den `rclone authorize "drive"` (oder `onedrive`, `dropbox`) auf deinem eigenen PC ausgibt. Es ist immer ein Speicher aktiv. iCloud ist experimentell: Es braucht dein Apple-Passwort und den 2FA-Code, der erweiterte Datenschutz muss aus sein, und etwa alle 30 Tage musst du neu verbinden.

## Unterstützte KI-Tools

| Tool | Gelesen aus | Was gezählt wird |
|---|---|---|
| Claude Code | `~/.claude/projects` | Input, Output, Cache, Modell, Projekt |
| Codex CLI | `~/.codex/sessions` | dasselbe, dazu das Nutzungslimit |
| Antigravity (experimentell) | `~/.gemini/antigravity-cli` | Input, Output, Modell. Inoffizielles Format, kann mit Updates brechen |
| rtk | `rtk gain` | gesparte Tokens |

Alte Chats zählen mit, solange ihre Log-Dateien noch da sind. Claude Code löscht alte von selbst (standardmäßig nach etwa 30 Tagen).

## So funktioniert es

```mermaid
flowchart LR
    A["KI-Tools auf deinem PC<br/>Claude Code · Codex · Antigravity"] --> B[PC-Brücke]
    B -->|Zahlen, Zwischenablage| C[(Signalbox-Server<br/>JSON-Dateien)]
    C --> D[Web-App]
    C --> E[Windows-App]
    C -.->|optional| F[Handy-Meldungen über ntfy]
```

1. Deine KI-Tools schreiben ihre Log-Dateien wie immer. In sie wird nichts eingebaut.
2. Die Brücke liest sie und schickt die Zahlen an deinen Server.
3. Web- und Windows-App zeigen dieselben Daten, live.

Bei einer lokalen Installation liest der Server die Logs direkt.

## Datenschutz und Sicherheit

| | |
|---|---|
| Deine Daten bleiben bei dir | Sie liegen auf deinem Rechner oder Server. Dahinter steht kein Dienst von uns. |
| Keine Prompts, kein Code | Für die Token-Zählung gehen nur Zahlen, Zeit, Modell und Name des Projektordners raus. |
| Zwischenablage | Mit dem Modul geht Kopiertes an deinen Server. Ausgelassen werden Texte, die wie Passwort oder Schlüssel aussehen, Passwort-Manager und alles, was Windows ausschließt. |
| Anmeldung | Passwort, mit eigener Domain ist 2FA Pflicht. Der Server lauscht nur auf `127.0.0.1`. |
| Anmeldedaten-Tab | AES-256-GCM-verschlüsselt. Der Schlüssel liegt auf demselben Server: schützt Kopien und Sicherungen, nicht vor vollem Serverzugriff. |
| Signierte Updates | Die Windows-App installiert nur Updates mit gültiger Ed25519-Signatur. |

## Auf dem eigenen Server installieren

Zuerst einen A-Record deiner Domain auf den Server zeigen lassen. Unter Ubuntu:

```
sudo apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
npx chico-signalbox --modus domain
```

Das Skript fragt nach Domain und E-Mail, prüft DNS und richtet auf Wunsch Caddy (HTTPS), die Firewall (ufw, der SSH-Port bleibt offen) und einen systemd-Dienst ein. Vor jeder Installation fragt es. Am Ende zeigt es `https://deine-domain/einrichtung.html?code=…`. Der Code gilt einmal und verhindert, dass jemand anderes deinen Server zuerst einrichtet. Von außen brauchst du die Ports 22, 80 und 443.

### Windows-App verbinden

Server-Adresse eingeben und anmelden. Hat der PC noch keine Brücke, richtet die App sie selbst ein, mit Autostart.

Ohne App geht es mit dem Skript (fragt nach Adresse und API-Schlüssel aus **Einstellungen → Zugang**):

```
node scripts/bruecke-einrichten.js
```

Später mit `start.bat` starten, mit `stop.bat` beenden. Ist Port 4321 belegt, schlägt das Skript einen anderen vor (`KZ_PORT` in `.env`).

### Aktualisieren und entfernen

| Befehl auf dem Server | Macht |
|---|---|
| `signalbox help` / `info` | Befehle anzeigen, Installation anzeigen |
| `signalbox health` | Gesundheitsprüfung |
| `signalbox update` | neue Version samt Windows-App, dann Neustart |
| `signalbox restart` / `stop` / `logs` | Dienst steuern |
| `signalbox uninstall` | alles entfernen (fragt vorher, **löscht auch die Daten**) |

Ohne eigenen Linux-Server holt die Windows-App Updates aus den GitHub-Releases. Unter Windows entfernst du sie unter „Apps“; die Deinstallation fragt, ob die Daten mit weg sollen.

### Terminal, Remote-Desktop und Meldungen

Beide sind bei einer neuen Installation aus und gehen nur mit eigener Domain auf einem Linux-Server. Einschalten auf eigene Gefahr unter **Einstellungen → Sicherheit**. In der Windows-App richtet **Einstellungen → Remote-Desktop einrichten** „Mein PC“ ein (Windows Pro) und zeigt den Befehl für den Server; `sudo bash scripts/vps-rdp-einrichten.sh --desktop` installiert einen Server-Desktop. Für Handy-Meldungen eine [ntfy](https://ntfy.sh)-Adresse eintragen und denselben Kanal in der ntfy-App abonnieren.

## Einstellungen

Deine persönlichen Werte (Name, Domain, Pfade, Programme, Module) stehen in `config.json`, die nicht in Git liegt. Beispiel: [config.example.json](config.example.json). Eigene Terminal-Befehle kommen in `terminalBefehle` und ersetzen die Standardliste.

## Entwicklung

```
npm start
npm test
```

Windows-App: `cargo build --release` in `windows-app`. Setup-Datei (braucht [Inno Setup 6](https://jrsoftware.org/isinfo.php)): `powershell -ExecutionPolicy Bypass -File windows-app\installer\bauen.ps1`.

Veröffentlichen: `node scripts/app-veroeffentlichen.js github "Was ist neu"`. Für eigene Builds vorher einen eigenen Signaturschlüssel anlegen: `node scripts/app-veroeffentlichen.js schluessel`.

Aufbau, Datenformate und Regeln für KI-Agenten stehen in [CLAUDE.md](CLAUDE.md).

## Fehlerbehebung

<details>
<summary><b>Etwas geht nicht, wo sind die Logs?</b></summary>

Signalbox schreibt ab der Installation immer mit, was passiert (geöffnete Seiten, Anfragen mit Dauer, Verbindungen, Updates, Fehler, Abstürze), nur auf deinen eigenen Rechnern. Windows-, Linux- und Mac-App: **Einstellungen → Fehler-Logs → Logs speichern** legt eine Datei mit den Logs von App, PC-Brücke und Server in die Downloads. Web: **Einstellungen → Fehler-Logs**. Unter Windows geht auch `signalbox logs` in jedem Terminal, die Datei öffnet sich von selbst (Linux: `chico-signalbox logs`). Auf dem Server: `signalbox logs`.

Passwörter, Tokens und Mailadressen werden entfernt. Dateinamen können vorkommen: kurz durchsehen, bevor du die Datei an ein [Issue](https://github.com/Alan1411/chico-signalbox/issues) hängst.

</details>

<details>
<summary><b>Die Token-Seite bleibt leer</b></summary>

Mit eigenem Server kommen die Zahlen von der PC-Brücke. Prüfen, ob sie läuft (Windows-App → Einstellungen), eine Minute warten, „Neu einlesen“. Das Log liegt in `%LOCALAPPDATA%\ChicoSignalbox\bruecke\cache\bruecke.log`.

</details>

<details>
<summary><b>Windows warnt vor der App</b></summary>

App und Setup-Datei sind nicht code-signiert, deshalb warnt SmartScreen.

</details>

<details>
<summary><b>Port 4321 ist belegt</b></summary>

Einen anderen `KZ_PORT` in `.env` eintragen.

</details>

## Lizenz

[MIT](LICENSE), © 2026 Chico. Die Bibliotheken und Schriften unter `vendor/` und `windows-app/assets/` haben eigene Lizenzen ([vendor/lizenzen](vendor/lizenzen) und `vendor/*.LICENSE.txt`).

<p align="center">
<b>⭐ Wenn dir Signalbox Zeit spart, <a href="https://github.com/Alan1411/chico-signalbox">gib dem Projekt auf GitHub einen Stern</a>. So finden es auch andere.</b>
</p>

<p align="center">
<a href="https://ko-fi.com/signalbox"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support me on Ko-fi" /></a>
</p>
