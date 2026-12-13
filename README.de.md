<div align="center">

# Chico Signalbox

[English](README.md) · **Deutsch** · [Polski](README.pl.md)

### Deine Projekte, deine KI-Aufträge und dein Token-Verbrauch an einem Ort

Eine eigene Tafel, auf die du schreibst, was deine KI (Claude Code, Codex, Antigravity) tun soll, und auf der du siehst, was sie verbraucht hat. Läuft auf deinem Rechner oder Server. Kein Cloud-Konto, kein Tracking.

![Node 22.5+](https://img.shields.io/badge/Node-22.5%2B-339933)
![Plattformen](https://img.shields.io/badge/l%C3%A4uft%20auf-Linux%20%C2%B7%20Windows%20%C2%B7%20macOS-555)
![Windows-App](https://img.shields.io/badge/Windows--App-nativ%20(Rust)-0078D6)
![Lizenz MIT](https://img.shields.io/badge/Lizenz-MIT-green)
[![Unterstütz mich auf Ko-fi](https://img.shields.io/badge/Ko--fi-Unterst%C3%BCtz%20mich-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/signalbox)

<img src="docs/screenshots/overview.png" alt="Übersicht in der Windows-App" width="820" />

</div>

---

## ⚡ Schnellstart

**Windows-App (ohne Terminal):** `chico-signalbox-….exe` (x86_64) aus dem [neuesten Release](https://github.com/Alan1411/chico-signalbox/releases/latest) laden und starten. Beim ersten Start fragt die App, wie du Signalbox nutzen willst. Bei „Lokal, auf diesem PC“ installiert sie den Server selbst (nach `%LOCALAPPDATA%\ChicoSignalbox\server`, lädt Node.js nach, falls es fehlt) und öffnet die Ersteinrichtung im Browser.

**Linux- und macOS-App (neu, wenig getestet):** `chico-signalbox-linux-x86_64.deb` oder `chico-signalbox-macos.dmg` aus dem [neuesten Release](https://github.com/Alan1411/chico-signalbox/releases/latest). Sie verbindet sich mit einem vorhandenen Signalbox-Server. Die PC-Brücke für Token-Zahlen braucht Node.js 22.5 oder neuer. Die macOS-App ist nicht von Apple beglaubigt: unter Systemeinstellungen → Datenschutz & Sicherheit erlauben.

**Oder mit npx** (Windows, Linux, macOS; braucht [Node.js](https://nodejs.org) 22.5 oder neuer und Git):

```
npx chico-signalbox
```

Das lädt Signalbox mit Git nach `~/chico-signalbox` und startet das Setup.

Das Setup startet den Server und öffnet den Browser (`http://localhost:4321/einrichtung.html`). Dort legst du Name, Passwort und Module fest, fertig.

**Das bekommst du**

- 📋 Projekte mit Aufgaben, Notizen und Verlauf, dazu ein Eingang, den deine KI abarbeitet
- 📊 Token-Verbrauch pro Tag, Modell und Projekt mit geschätzten Kosten
- 🏠 Local First: alles liegt als lesbares JSON bei dir
- 🖥️ Web-App und native Windows-App, auf Englisch, Deutsch und Polnisch

---

## ✨ Funktionen

Immer an: Übersicht, Projekte, Eingang, Einstellungen. Alles andere schaltest du in der Ersteinrichtung oder in `config.json` unter `module` ein und aus, danach den Server neu starten.

| Modul | Was es macht | Braucht |
|---|---|---|
| `laeufe`, `tokens`, `statistik` | KI-Läufe, Token-Verbrauch, Statistiken | |
| `bewerbungen`, `fristen` | Bewerbungen, Fristen und Abos | |
| `zwischenablage` | Verlauf der Zwischenablage und Snippets | Windows für den Wächter |
| `anmeldedaten` | verschlüsselte Passwortliste | |
| `chats` | Claude auf deinem PC fragen. **Claude arbeitet ohne Rückfragen.** | Claude Code |
| `dateien` | Google Drive, Freigabe-Links | Server, rclone |
| `rdp`, `terminal` | Remote-Desktop, Server-Terminal | Server, guacd, python3 |
| `waechter`, `besucher` | Angriffserkennung, Besucherzahlen | Server |
| `briefing` | Morgenmeldung aufs Handy | Server |
| `praktikumCheck` | liest Antworten auf Bewerbungen aus Gmail (standardmäßig aus) | Server, App-Passwort |
| `driveSicherung` | tägliche Sicherung deiner Projekte (standardmäßig aus) | Windows |

Chats, Terminal und Remote-Desktop bleiben gesperrt, bis du sie unter **Einstellungen → Sicherheit** einschaltest.

---

## 🖼️ Vorschau

**Tokens**: Summen, Cache-Anteil, geschätzte Kosten und der Verlauf pro Tag

<img src="docs/screenshots/tokens.png" alt="Token-Seite mit Summen und Diagramm pro Tag" width="820" />

---

## 🔌 Unterstützte KI-Tools

| Tool | Gelesen aus | Was gezählt wird |
|---|---|---|
| **Claude Code** | `~/.claude/projects` | Input, Output, Cache, Modell, Projekt |
| **Codex CLI** | `~/.codex/sessions` | dasselbe, dazu das Nutzungslimit |
| **Antigravity** (experimentell) | `~/.gemini/antigravity-cli` | Input, Output, Modell. Inoffizielles Format, kann mit Updates brechen |
| **rtk** | `rtk gain` | gesparte Tokens |

Alte Chats zählen mit, solange ihre Log-Dateien noch da sind. Claude Code löscht alte von selbst (standardmäßig nach etwa 30 Tagen).

---

## 🏗️ So funktioniert es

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

---

## 🛡️ Datenschutz und Sicherheit

| | |
|---|---|
| **Deine Daten bleiben bei dir** | Sie liegen auf deinem Rechner oder Server. Dahinter steht kein Dienst von uns. |
| **Keine Prompts, kein Code** | Für die Token-Zählung gehen nur Zahlen, Zeit, Modell und Name des Projektordners raus. |
| **Zwischenablage** | Mit dem Modul geht Kopiertes an deinen Server. Ausgelassen werden Texte, die wie Passwort oder Schlüssel aussehen, Passwort-Manager und alles, was Windows ausschließt. |
| **Anmeldung** | Passwort, mit eigener Domain ist 2FA Pflicht. Der Server lauscht nur auf `127.0.0.1`. |
| **Anmeldedaten-Tab** | AES-256-GCM-verschlüsselt. Der Schlüssel liegt auf demselben Server: schützt Kopien und Sicherungen, nicht vor vollem Serverzugriff. |
| **Signierte Updates** | Die Windows-App installiert nur Updates mit gültiger Ed25519-Signatur. |

---

## 📦 Auf dem eigenen Server installieren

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

---

## ⚙️ Einstellungen

Deine persönlichen Werte (Name, Domain, Pfade, Programme, Module) stehen in `config.json`, die nicht in Git liegt. Beispiel: [config.example.json](config.example.json). Eigene Terminal-Befehle kommen in `terminalBefehle` und ersetzen die Standardliste.

---

## 🛠️ Entwicklung

```
npm start
npm test
```

Windows-App: `cargo build --release` in `windows-app`. Setup-Datei (braucht [Inno Setup 6](https://jrsoftware.org/isinfo.php)): `powershell -ExecutionPolicy Bypass -File windows-app\installer\bauen.ps1`.

Veröffentlichen: `node scripts/app-veroeffentlichen.js github "Was ist neu"`. Für eigene Builds vorher einen eigenen Signaturschlüssel anlegen: `node scripts/app-veroeffentlichen.js schluessel`.

Aufbau, Datenformate und Regeln für KI-Agenten stehen in [CLAUDE.md](CLAUDE.md).

---

## 🔧 Fehlerbehebung

<details>
<summary><b>Die Token-Seite bleibt leer</b></summary>

Mit eigenem Server kommen die Zahlen von der PC-Brücke. Prüfen, ob sie läuft (Windows-App → Einstellungen), eine Minute warten, „Neu einlesen“. Das Log liegt in `%LOCALAPPDATA%\ChicoSignalbox\bruecke\cache\bruecke.log`.

</details>

<details>
<summary><b>Windows warnt vor der Setup-Datei</b></summary>

Die Setup-Datei ist nicht code-signiert, deshalb warnt SmartScreen.

</details>

<details>
<summary><b>Port 4321 ist belegt</b></summary>

Einen anderen `KZ_PORT` in `.env` eintragen.

</details>

---

## Lizenz

[MIT](LICENSE), © 2026 Chico. Die Bibliotheken und Schriften unter `vendor/` und `windows-app/assets/` haben eigene Lizenzen ([vendor/lizenzen](vendor/lizenzen) und `vendor/*.LICENSE.txt`).
