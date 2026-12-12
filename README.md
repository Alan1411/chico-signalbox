# Chico Signalbox

Eine Web-App für Projekte, Aufgaben und einen Eingang, in den du schreibst, was deine KI (Claude Code, Codex, Antigravity) machen soll. Dazu Token-Verbrauch, Statistiken, Fristen, Zwischenablage und auf Wunsch mehr. Alle Daten liegen als lesbares JSON auf deinem eigenen Rechner oder Server. Kein Tracking.

*English: a self-hosted dashboard for projects, tasks and an inbox for your AI agents. Run `node setup.js --sprache en`, then finish the setup (name, password, 2FA, modules) in your browser. The web and Windows apps are available in German, English and Polish.*

## Installieren

Von Chico. Läuft auf Linux (Ubuntu), Windows und macOS. Du brauchst [Node.js](https://nodejs.org) ab 22.5 und Git. Es gibt keine npm-Pakete.

Ubuntu:

```
sudo apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
git clone https://github.com/Alan1411/chico-signalbox
cd chico-signalbox
node setup.js
```

Das Skript kümmert sich nur um das Technische (Port, bei einer Domain auch Dienst, HTTPS und Firewall) und fragt vor jeder Installation. Es zeigt dir am Ende einen Link zur **Ersteinrichtung**. Dort legst du im Browser Name, Passwort, 2FA (QR-Code) und Module fest. Das kannst du jederzeit noch einmal ausführen, deine Daten bleiben.

### Lokal (nur dein Rechner)

```
node setup.js --modus lokal
npm start
```

Dann den Link aus dem Terminal öffnen (`http://localhost:4321/einrichtung.html`). 2FA ist freiwillig, Server-Module sind ausgeblendet.

### Mit eigener Domain (Linux-Server)

Vorher beim Domain-Anbieter einen A-Eintrag auf den Server setzen. Dann auf dem Server:

```
node setup.js --modus domain
```

Das Skript fragt nach Domain und E-Mail, prüft das DNS und richtet auf Wunsch Caddy (HTTPS), die Firewall (ufw, SSH-Port bleibt offen) und einen systemd-Dienst ein. Am Ende zeigt es `https://deine-domain/einrichtung.html?code=…`. Der Code gilt einmal und schützt davor, dass jemand anderes den Server als Erster einrichtet. Mit Domain ist 2FA Pflicht. Der Server selbst hört nur auf `127.0.0.1`, von außen brauchst du die Ports 22, 80 und 443.

### Windows-App

Beim ersten Start fragt die App, wie du die Chico Signalbox benutzen willst:

- **Lokal, auf diesem PC:** Die App installiert den Server selbst (nach `%LOCALAPPDATA%\ChicoSignalbox\server`, fehlt Node.js, lädt sie es), startet ihn und öffnet die Ersteinrichtung im Browser. Du brauchst dafür weder Git noch Terminal.
- **Lokal, auf einem anderen Rechner:** Anleitung in der App.
- **Mit eigener Domain:** Anleitung in der App.

Hast du schon einen Server, gib seine Adresse ein und melde dich mit dem Passwort an.

Setup-Datei bauen (mit [Inno Setup 6](https://jrsoftware.org/isinfo.php)): erst `cargo build --release` in `windows-app`, dann `powershell -ExecutionPolicy Bypass -File windows-app\installer\bauen.ps1`.

## Terminal, Remote-Desktop und Handy-Meldungen

Unter **Einstellungen → Sicherheit** (Web und Windows-App). Terminal und Remote-Desktop sind bei einer neuen Installation aus und gehen nur mit eigener Domain auf einem Linux-Server. Einschalten auf eigenes Risiko. Zum Einrichten: in der Windows-App **Einstellungen → Remote-Desktop einrichten**. „Mein PC“ richtet die App selbst ein (Windows Pro) und zeigt dir einen Befehl für den Server; den Server-Desktop installiert `sudo bash scripts/vps-rdp-einrichten.sh --desktop`. Für Meldungen aufs Handy trägst du dort eine [ntfy](https://ntfy.sh)-Adresse ein und abonnierst denselben Kanal in der ntfy-App.

## Module

Immer dabei: Übersicht, Projekte, Eingang, Einstellungen. Alles andere schaltest du in der Ersteinrichtung oder in `config.json` unter `module` ein oder aus. Danach den Server neu starten.

| Modul | Was es macht | Braucht |
|---|---|---|
| `laeufe`, `tokens`, `statistik` | KI-Läufe, Token-Verbrauch, Statistiken | |
| `bewerbungen`, `fristen` | Bewerbungen, Fristen und Abos | |
| `zwischenablage` | Zwischenablage und Ablage | Windows für den Wächter |
| `anmeldedaten` | verschlüsselte Passwortliste | |
| `chats` | Claude auf dem PC fragen. **Claude arbeitet dabei ohne Rückfragen.** | Claude Code |
| `dateien` | Google Drive, Freigabe-Links | Server, rclone |
| `rdp`, `terminal` | Remote-Desktop, Server-Terminal | Server, guacd, python3 |
| `waechter`, `besucher` | Angriffserkennung, Besucherzahlen | Server |
| `briefing` | Morgen-Meldung aufs Handy | Server |
| `praktikumCheck` | liest Antworten auf Bewerbungen aus Gmail (standardmäßig aus) | Server, App-Passwort |
| `driveSicherung` | tägliche Sicherung deiner Projekte (standardmäßig aus) | Windows |

Chats, Terminal und Remote-Desktop bleiben zusätzlich gesperrt, bis du sie unter Einstellungen → Sicherheit einschaltest.

## config.json

Deine persönlichen Werte (Name, Domain, Pfade, Programme, Module) stehen in `config.json`. Die Datei ist nicht in Git. Ein Beispiel liegt in [config.example.json](config.example.json). Eigene Terminal-Befehle kommen als Liste unter `terminalBefehle` und ersetzen dann die Standardliste.

## Windows-PC mit dem Server verbinden

Am einfachsten: Windows-App starten, anmelden, „Schlüssel erzeugen“ und „Jetzt einrichten“. Die App bringt die Brücke mit und holt Node.js, falls es fehlt. Ohne die App geht es per Skript:

Die PC-Brücke liefert Token-Zahlen und Zwischenablage und öffnet auf Wunsch Ordner und Programme am PC. Einrichten (fragt Adresse und API-Schlüssel, prüft beides, schreibt die `.env`, richtet auf Wunsch Autostart ein und startet die Brücke):

```
node scripts/bruecke-einrichten.js
```

Den Schlüssel legst du im Browser unter Einstellungen → Zugang an. Später starten mit `start.bat`, beenden mit `stop.bat`. Läuft auf dem PC schon etwas auf Port 4321, schlägt das Skript einen anderen vor (`KZ_PORT` in der `.env`).

## Windows-App

Die Windows-App (`windows-app/`, Rust): `cargo build --release`. Beim ersten Start fragt die App nach der Server-Adresse. Entfernen: auf dem Server `signalbox uninstall` (fragt nach, löscht auch die Daten); unter Windows über „Apps“, der Deinstaller fragt, ob die Daten mit weg sollen.

Updates: auf dem Server `signalbox update` (holt den neuen Stand samt Windows-App und startet neu), die App meldet sich dann selbst. Ohne eigenen Linux-Server holt die App sie aus den GitHub-Releases. Veröffentlichen: `node scripts/app-veroeffentlichen.js github "Was ist neu"`. Wer eigene Builds verteilt, erzeugt mit `node scripts/app-veroeffentlichen.js schluessel` einen eigenen Signaturschlüssel.

## Entwickeln

```
npm start
npm test
```

Aufbau, Datenformate und Regeln für KI-Agenten stehen in [CLAUDE.md](CLAUDE.md).

## Lizenz

[MIT](LICENSE), © 2026 Chico. Die Bibliotheken und Schriften unter `vendor/` und `windows-app/assets/` haben ihre eigenen Lizenzen ([vendor/lizenzen](vendor/lizenzen), dazu `vendor/*.LICENSE.txt`).
