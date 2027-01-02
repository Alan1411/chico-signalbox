# Chico Signalbox – Anleitung für Claude (und Codex/Antigravity)

> Persönliche Werte (Name, Domain, Server, Pfade, Programme, Module) stehen in `config.json` (nicht in Git, siehe `config.example.json` und `server/konfig.js`). Einrichten mit `node setup.js`. Domains, Pfade und Namen unten sind Beispiele. Im Code heißt „der Mensch“ intern `ich` (Feld `wer`).

Web-App vom Nutzer. Sie ist das **gemeinsame Gedächtnis** vom Nutzer und den KIs: Projekte, Aufgaben, Eingang, Ablage, Zwischenablage, Verlauf. Alles liegt als lesbares JSON in `data/`. Die App merkt jede Änderung an diesen Dateien sofort und zeigt sie live an (mit Toast „Claude hat … geändert“).

**Wo die Daten liegen:** Der Hauptserver läuft auf dem VPS (`https://kz.example.com`, mit Login). Dort ist `data/`. Am PC läuft nur die **PC-Brücke** (`scripts/bruecke.js`). Steht in `.env` am PC `KZ_SERVER` + `KZ_SCHLUESSEL`, schickt `node kz.js …` jeden Befehl an den VPS. Du benutzt es genauso wie bisher. Das lokale `data/` am PC ist dann nur noch eine alte Kopie: nicht von Hand bearbeiten. Ohne `.env` (oder mit `KZ_DATA`) arbeitet `kz.js` lokal wie früher.

## Wächter (Angriffserkennung)
- `server/waechter.js` (nur mit `KZ_HOST`) erkennt: falsches Passwort, richtiges Passwort mit falschem 2FA-Code, IP-Sperre (Login und Entsperren), Scanner-/Scraper-User-Agents, Schwachstellen-Pfade (`/.env`, `wp-login` …), SQL-Injection, XSS, Path Traversal, Befehls-/Code-Einschleusung (Log4Shell u. a.) in Adresse und Kopfzeilen (nicht im Anfrage-Body), TRACE/CONNECT & Co., Verzeichnis-Scans (12+ unbekannte Pfade/Minute), Massenabruf (200+/Minute) und Portscans. Angemeldete Anfragen zählen nicht. Er sperrt nichts. Portscans melden sich nicht (seit 04.12.2026), sie stehen nur in der Liste. „Zurücksetzen“ (Web und Windows-App, `POST /api/waechter/reset`, nie mit API-Schlüssel, meldet sich aufs Handy) leert die Liste, nicht die Login-Sperre. Langsames Scraping mit normalem Browser-User-Agent erkennt er nicht.
- Daten in `data/angriffe.json` (nicht in `DATEIEN`), Seite `web/seiten/waechter.js`, Windows-App ab 0.3.8 `windows-app/src/seiten/waechter.rs` (Gleis 15, Einstellungen jetzt 16). Meldung über `melden` (App + ntfy) und als Windows-Benachrichtigung (PC-Funktion `windowsMeldung` → `scripts/windows-meldung.ps1`, braucht Neustart der PC-Brücke).
- Portscans: einmal `sudo bash ~/chico-signalbox/scripts/vps-waechter-einrichten.sh` auf dem VPS (Dienst `kz-scanlog`: `tcpdump` liest SYN-Pakete mit → `/run/kz-scan.log`; iptables-LOG geht nicht, der VPS ist ein LXC-Container). Tests: `tests/waechter.test.js`.

## Besucher (wer die Seiten öffnet, seit 05.12.2026)
- `server/besucher.js` (nur mit `KZ_HOST`) nimmt Caddys Zugriffsprotokoll per UDP auf `127.0.0.1:4323` an und zählt Seitenaufrufe von example.com und kz.example.com (keine Dateien, kein `/api`, keine Geheim-Links). Daten `data/besucher.json` (30 Tage, höchstens 20 000, nicht in `DATEIEN`, in keiner Sicherung). `GET /api/besucher` nie mit API-Schlüssel. Seite `web/seiten/besucher.js`, Windows-App ab 0.3.14 `windows-app/src/seiten/besucher.rs` (Gleis 16, Einstellungen jetzt 17); die iPhone-App hat sie nicht.
- Weltkarte (`web/welt.json`, Natural Earth 110m, auch in der Windows-App einkompiliert). Städte: `city.csv.gz` wird zu `ort4.bin`/`ort6.bin`/`orte.json` (`ortBauen`), nachgeschlagen wird auf der Platte. Bewusst kein Skript auf den Webseiten: Bildschirm, Grafikkarte, Verweildauer o. Ä. bräuchten eine Einwilligung (der Nutzer wollte kein Banner).
- Länder und Anbieter: DB-IP Lite in `data/geoip/` (`scripts/geoip-laden.sh` auf dem VPS, Namensnennung steht auf der Seite). Caddy einrichten: einmal `sudo sh ~/chico-signalbox/scripts/vps-besucher-einrichten.sh`. Die Datenschutzseite auf example.com muss dazu passen. Tests: `tests/besucher.test.js`.

## 1. Beim Start jeder Session: zuerst den Eingang abarbeiten

```bash
node kz.js eingang liste
```

Für jeden Punkt mit Status `neu`:
1. `node kz.js eingang gelesen <id>` – zeigt der Nutzer, dass du ihn gesehen hast.
2. Erledigen (oder in ein Projekt überführen: `kz aufgabe neu <projekt-id> "..."`).
3. Abschließen mit einem kurzen Satz, was du gemacht hast:
   - `node kz.js eingang erledigt <id> --projekt <projekt-id> --ergebnis "Was ich gemacht habe"`
   - oder `node kz.js eingang verschoben <id> --projekt <projekt-id> --ergebnis "Als Aufgabe in X angelegt"`

Anhänge (Fotos, Videos, PDFs, beliebige Dateien, seit 25.11.2026 im Original) stehen in der Liste als `data/anhaenge/…` (neue heißen `datei-<id>-<Originalname>`). `node kz.js anhang anhaenge/<datei>` gibt den Pfad einer lesbaren Datei aus (im Netz-Modus wird sie vorher vom VPS geholt). Die dann mit dem Read-Werkzeug ansehen (Bilder und PDFs gehen, bei Videos und Unbekanntem nur Name und Größe nennen).

## 2. Am Ende jeder Aufgabe: Projekt aktualisieren

Immer, wenn du an einem Projekt gearbeitet hast:
```bash
node kz.js projekt update <id> --status läuft --fortschritt 60 --naechster "Konkreter nächster Schritt"
node kz.js aufgabe fertig <aufgaben-id>          # erledigte Aufgaben abhaken
node kz.js verlauf "Was gemacht wurde, 1 Satz" --projekt <id>
```
- Projekt-ID unbekannt? `node kz.js projekt liste` (oder `--alle` inkl. archivierte).
- Neues Projekt: `node kz.js projekt neu "Name" --ordner "C:\Pfad" --status idee`.

## 2b. der Nutzer aufs Handy melden

`node kz.js melden "Kurzer Text" [--titel "…"] [--projekt <id>]` schickt eine Mitteilung ans Handy (App oder ntfy).
Nur, wenn der Nutzer es wirklich jetzt wissen muss: du brauchst eine Entscheidung oder kommst nicht weiter, oder eine lange Aufgabe ist fertig und er ist wahrscheinlich nicht am PC. Nicht für Zwischenstände.
Automatisch gemeldet werden schon: Eingang erledigt/übernommen (von einer KI), Token-Limit 80/100 %, PC-Brücke über 10 Minuten weg, das Morgen-Briefing (siehe 2j). Die Meldungen stehen in `data/meldungen.json`.

## 2c. Google Drive (Dateimanager und Sicherung)

- Seite „Dateien“ (Web) und Tab „Dateien“ (App) zeigen des Nutzers Google Drive. Der VPS greift selbst darauf zu, über rclone (Remote `gdrive:`, `~/.config/rclone/rclone.conf`, eingerichtet mit `scripts/drive-einrichten.ps1`). Schnittstelle in `server/dateien.js`. Löschen landet im Drive-Papierkorb.
- Am PC ist dasselbe Drive als Laufwerk eingebunden. Was du für den Nutzer erstellst, speicherst du nach `<Drive>\Claude\<Thema>\`.
- Die PC-Brücke sichert jeden Tag die Ordner aus `config.json` → `sicherung.ordner` (ohne node_modules, Unity-`Library` usw.) und den Obsidian-Vault nach `sicherung.ziel`, Git-Repos zusätzlich als Bundle in `<Ziel>\Git-Bundles` (`scripts/drive-sicherung.js`). Ein Cloud-Laufwerk ist oft ein Laufwerk aus der Windows-Anmeldung (RaiDrive); sieht die Brücke es nicht (Sitzung 0), läuft die Sicherung als eigener Prozess in seiner Sitzung (`sichern`, Ergebnis über `cache/drive-sicherung-lauf.json`). Stand in `cache/drive-sicherung.json`. Zugangsdaten (`.env`, Schlüssel, `zugang.json`, `rclone.conf`) und das alte lokale `data/` der Chico Signalbox kommen nie mit in die Cloud.

## 2d. Anmeldedaten (Tab „Anmeldedaten“, seit 23.11.2026)

- Seite `#/anmeldedaten`: Dienst, Link, Benutzername, Passwort, Notiz. Code in `server/anmeldedaten.js`, Seite `web/seiten/anmeldedaten.js`.
- **Für KIs gesperrt.** Es gibt bewusst keinen `kz.js`-Befehl, und die Routen `/api/anmeldedaten*` antworten API-Schlüsseln (PC-Brücke, `kz.js`) mit 403. Nur Browser-/App-Anmeldung kommt durch. Nie nach Passwörtern aus diesem Tab suchen, sie lesen oder in `data/` danach greifen.
- Die Datei `data/anmeldedaten.json` steht nicht in `DATEIEN`, also nie in `/api/alles`, `/api/daten` oder Live-Updates. Passwörter sind AES-256-GCM-verschlüsselt (Schlüssel `data/tresor.key`, wird beim ersten Speichern angelegt). Beides und die Kopien in `data/backup/anmeldedaten.*` kommen in keine Sicherung (zip). Schlüssel weg = Passwörter unlesbar.
- **Handy-Alarm (seit 25.11.2026):** Öffnen der Liste (höchstens alle 10 Minuten je Sitzung), Passwort-Abruf (je Eintrag höchstens alle 2 Minuten) und Löschen melden sich über `zugriffMelden` (`server/meldungen.js`) aufs Handy (ntfy): Titel plus „Gerät · IP“, nie Dienst, Benutzer oder Passwort (die Meldung geht an einen externen Dienst). Ein Passwort-Abruf steht zusätzlich mit Dienstnamen im Verlauf. Nur im Internet-Betrieb (mit Sitzung), lokal am PC kein Alarm. Dasselbe beim Remote-Desktop („Remote-Desktop geöffnet“, Ziel, Gerät, IP, höchstens einmal pro Minute je Ziel) und beim Terminal (schon vorher).
- Der Verlauf nennt nur den Dienstnamen. Ein kopiertes Passwort aus dem Tab wird vom Zwischenablage-Wächter nicht gespeichert (`istGespeichertesPasswort`).
- Der Schlüssel liegt auf demselben Server wie die Daten: das schützt vor Sicherungen, Kopien und Dateilesern, nicht vor jemandem mit vollem Serverzugriff.

## 2e. Terminal (Tab „Terminal“, seit 23.11.2026)

- Seite `#/terminal`: echte Shell auf dem VPS im Browser (xterm.js in `vendor/`, ohne Build), rechts die Befehlsliste (`server/terminal-befehle.js`, kommt erst nach dem Entsperren über `/api/terminal/befehle`; eigene Befehle in `data/terminalbefehle.json`). Code: `server/terminal.js`, PTY-Helfer `scripts/terminal-pty.py` (nur Python-Standardbibliothek, braucht `python3` auf dem Server), WebSocket `/api/terminal/ws`.
- **Nur auf dem Server** (`KZ_HOST` gesetzt) und nur unter Linux. Ausschalten: `KZ_TERMINAL=aus` in der VPS-`.env`. Am PC (ohne `KZ_HOST`) gibt es kein Terminal.
- **Für KIs gesperrt**, wie bei den Anmeldedaten: API-Schlüssel (PC-Brücke, `kz.js`) bekommen überall 403. Nie versuchen, das Terminal zu öffnen oder die Befehlsliste zu ändern.
- Schutz in Schichten: Login (Passwort + 2FA) → Browser-/App-Sitzung → **Entsperren** (gemeinsam für alle geschützten Bereiche, siehe 2g) → WebSocket prüft Host, Origin, Sitzung, Entsperrung. Abmeldung, Widerruf, „Sperren“ oder Leerlauf (Eingabe im Terminal verlängert) schließen offene Terminals. Höchstens 2 gleichzeitig.
- Die Shell läuft als derselbe Benutzer wie der Server (kein root) mit schlanker Umgebung: keine Geheimnisse aus `.env` (nur HOME, USER, PATH, LANG, TERM, XDG_RUNTIME_DIR und DBUS_SESSION_BUS_ADDRESS, damit `systemctl --user` geht). Sie liegt im systemd-Dienst `chico-signalbox`: Neustart oder Hochladen beendet offene Terminals und alles, was darin lief.
- Beim Öffnen: Verlauf-Eintrag und Handy-Mitteilung (ntfy). Eingaben und Ausgaben werden nie gespeichert. Befehle in der Liste sind eine Zeile ohne Steuerzeichen; ein Klick fügt nur ein, Enter führt aus. Die Standardliste (`server/terminal-befehle.js`, bewusst nicht unter `web/`, weil `web/` ohne Login abrufbar ist und die Liste den Server beschreibt; Gruppen u. a. Offene Ports und Sicherheit; eigene in config.json → terminalBefehle) erklärt jeden Befehl; alles, was etwas verändert (stoppen, starten, neu starten, `sudo reboot`), trägt die Markierung „Ändert etwas“ und `tests/terminal.test.js` prüft das. Nichts Löschendes und kein Ausschalten des ganzen Servers in der Standardliste.
- **Einfügen und Kopieren (Web, seit 26.11.2026):** xterm.js schickt bei Strg+V von sich aus ^V an die Shell und bricht dabei das Einfügen des Browsers ab (einfügen ging nur mit Strg+Umschalt+V). `web/seiten/terminal.js` setzt deshalb `attachCustomKeyEventHandler`: Strg+V gehört dem Browser (der fügt ein, xterm schickt den Text), Strg+C kopiert, wenn etwas markiert ist, sonst bleibt es ^C (Abbrechen), wie im Windows Terminal. Geprüft mit künstlichen Tastenereignissen samt `keyCode` (ohne `keyCode` sieht man den Fehler nicht, die Tastenautomatik des Browser-Fensters setzt ihn nicht). Die Windows-App hat ihr eigenes Terminal (`windows-app/src/terminal.rs`), dort hängt das Einfügen an der Zwischenablage (siehe 2h, Bauen).
- Tests: `tests/terminal.test.js` ersetzt die Shell per `KZ_TERMINAL_BEFEHL` (JSON-Liste, nur für Tests) durch `tests/fixtures/terminal-attrappe.js`; der echte PTY-Helfer wird nur unter Linux getestet.

## 2f. Aussehen (seit 23.11.2026)

- Die Oberfläche ist eine **Abfahrtstafel**: Anthrazit, kühles Hellgrau, ein einziges Signal-Orange (`--accent`, nur für Aktives, Ausgewähltes und die Hauptaktion), Bernstein (`--warn`) für Warnungen und die Tafeluhr. Alle Farben, Schriften und Abstände stehen als Variablen in `web/theme.css`, die Bausteine in `web/app.css`. Neue Seiten benutzen die vorhandenen Klassen (`karte`, `kacheln`, `tabelle`, `abzeichen`, `balken`, `knopf`) und keine eigenen Farben.
- **Aufbau** (`web/app.js`, Layout-Block oben in `web/app.css`): kein Seitenmenü links. Oben das Kopfband (Marke, Suche, Uhr, „Neues Projekt“), darunter die **Gleisleiste** (jede Seite ein Gleisschild mit Nummer 1 bis 13 in der Reihenfolge von `SEITEN`, die aktive leuchtet orange, Beschriftung bei ≥ 1700 px für alle, darunter nur für die aktive; **Reihenfolge nach Gebrauch seit 25.11.2026**: Arbeit 1 Übersicht, 2 Projekte, 3 Eingang, 4 Läufe; KI-Zahlen 5 Tokens, 6 Statistiken; Alltag 7 Bewerbungen, 8 Fristen & Abos, 9 Dateien, 10 Zwischenablage & Ablage; Server und Zugang 11 Anmeldedaten, 12 Remote-Desktop, 13 Terminal; **14 Einstellungen sitzt als Zahnrad ganz rechts** (ohne Nummer und Namen auf dem Schild, `Strg+,`). Strg+1 bis 9 und 0 springen zu Seite 1 bis 10. Die Windows-App hat dieselbe Reihenfolge, Nummern an festen Stellen stehen als `S_EINGANG`, `S_RDP`, `S_TERMINAL`, `S_EINSTELLUNGEN` in `windows-app/src/main.rs` und ein Test prüft sie. Wer eine Seite verschiebt, ändert `SEITEN` in `web/app.js`, `SEITEN` und die Konstanten in `main.rs` und `zeige` in `seiten/mod.rs`), dann die Tafel mit Seitentitel und Gleisnummer rechts, unten die Zugzielzeile (Server, offene Aufgaben, Tastenkürzel). Am Handy (≤ 900 px) gibt es statt Gleisleiste und Zugzielzeile ein Dock unten (Übersicht, Projekte, Eingang, Tokens, „Mehr“ öffnet alle Gleise). Neue Seite = Eintrag in `SEITEN` (optional `kurz` für einen kurzen Namen), sonst nichts.
- Schriften liegen lokal in `vendor/fonts/` (Geist, Geist Mono für Zahlen und Kennungen, Unbounded nur für Seitentitel und Wortmarke, Doto für Uhr, Gleisnummer und Kennzahlen), dieselben Dateien wie auf example.com. Keine Google Fonts (CSP).
- Kein Standard-KI-Look (der Nutzer will das ausdrücklich nicht): keine violetten Verläufe, keine großen runden Karten-Raster, keine Glas- oder Leuchteffekte, keine Kennzahlen-Kacheln mit großer Zahl als Seitenaufbau. Zustände sind eckige Anzeigezellen, Fortschritt ein gerasterter LED-Balken, Zeilen sind durch Haarlinien getrennt.
- Die Designentscheidung steht in `PRODUCT.md` und `.impeccable/surfaces/web-app-css.md` (Impeccable-Skill). Änderungen am Look über `/impeccable` und dort prüfen.
- **Designs (seit 16.12.2026, Einstellung `look`):** Neben der Abfahrtstafel (`tafel`) gibt es ganze Designs, gewählt über Kacheln in Einstellungen → Darstellung (Web und Windows-App, gilt für beide): `werkstatt` (Standard ohne Wahl; basement.studio, Schwarz, Pillen, Filmkorn), `sog` (lenis.dev, Pink, Großbuchstaben), `glut` (shadergradient.co, bewegter Shader-Verlauf), `nachtzug` (threlte.xyz, Sternfeld), `studio` (unicorn.studio, Dither-Raster, Eckmarken), `galerie` (godly.design/animos, Georgia, runde Karten), `papier` (hell, Georgia kursiv, Linkblau). Ein Design ersetzt Farbschema, Signalfarbe, Schriftart, Hintergrund und eigene Farben (die gelten nur für `tafel`). **Eigene Farben je Design (seit 16.12.2026):** Einstellung `lookFarben` = `{ <design>: { akzent, schrift } }` (#rrggbb, leer = Original), in Einstellungen → Darstellung bei jedem Design außer `tafel` (Original, Vorschläge, Farbwähler). Der bewegte Hintergrund dreht seinen Farbton mit (Web: `--farbton` + `hue-rotate` auf `.look-grund`, App: dieselbe Matrix in `hintergrund.wgsl`, `theme::farbdrehung`). Web: Liste `LOOKS` in `web/design.js`, Farben und Regeln in `web/theme.css` (`:root[data-look=…]`), bewegte Hintergründe in `web/look-effekte.js` (WebGL/Canvas, ~30 fps, Pause im Hintergrund-Tab, steht still bei „Bewegung reduzieren“), Seitenwechsel blendet weich ein. Windows-App: `LOOKS` in `src/theme.rs` (dieselben Farben), Hintergründe als Mesh in `src/effekte.rs`. **Seit 19.12.2026 stehen die Designs als Dateien in `designs/<id>.json`** (Format und Regeln: `designs/README.md`, Prüfung `web/design-modell.js` für Web und Server, `windows-app/src/design_datei.rs` für die App; nur die Abfahrtstafel `tafel` bleibt im Code). Die eingebauten Designs sind in die App einkompiliert (`include_str!` in `theme.rs`) und kommen im Web über `GET /designs/index.json` (ohne Login, Anmeldeseite). **Eigene Designs** fügt man über „Designs einfügen“ ein (Web: Dateien wählen, App: Ordner wählen, beide `POST /api/designs/import`): der Server prüft jede Datei (JSON, Pflichtfelder, `#rrggbb`, Grenzen, höchstens 16 KB, 50 je Import), benennt doppelte Ids und Namen um (`glut-2`, „Glut (2)“, auch gegen eingebaute), überspringt kaputte und gleiche Dateien, speichert nach `data/designs/<id>.json` (Dateiname immer aus der geprüften Id, nie aus dem Upload) und liefert einen Bericht. `GET /api/designs` liefert die eigenen, `POST /api/designs/loeschen` entfernt eines. Server: `server/designs.js`; Web: `looksLaden` in `web/design.js` (Zwischenspeicher `kz-looks`), Farben und Ecken als CSS-Variablen aus der Datei, allgemeine Regeln mit `data-datei`, `data-pillen`, `data-effekt` in `theme.css`; App: `theme::looks()` / `eigene_setzen`. Effekte (`keiner`, `koernung`, `glut`, `sterne`, `raster`, `winter`, `fusion`) sind Code in beiden Apps, eine Datei wählt nur einen aus. **Designer** (`web/designer.html` + `designer.js`, ohne Login erreichbar, Link in Einstellungen → Darstellung): Farben, Schrift, Ecken, Effekt wählen, Vorschau, dann Datei speichern oder bei Anmeldung „Direkt auf den Server“; prüft mit `design-modell.js`, warnt bei schwachem Kontrast. Tests: `tests/designs.test.js`, `cargo test design`. Neues eingebautes Design = Datei in `designs/` plus Name in `EINGEBAUTE` (`theme.rs`) und `REIHE` (`server/designs.js`).
- **Mehr Designs, Navigation, Schnee, Bewegung (16.12.2026):** dazu `winter` (Nordlicht, Schnee immer an) und `fusion` (alle Vorbilder kombiniert: Verlauf, Raster, Sterne, Korn, Großbuchstaben, Pillen, Eckmarken, Glas). Unter den Kacheln steht ein Stichwort, keine Domain (Wunsch des Nutzers). Einstellung `navigation` (`oben` Standard, `links`/`rechts` = Seitenleiste mit Kategorien Arbeit, KI-Zahlen, Alltag, Server & Zugang und vollen Namen, `unten`); Web über `data-nav` und `gruppe` in `SEITEN`, App in `main.rs` (`gruppe_von`, `theme::leisten_eintrag`). Am Handy bleibt das Dock. Einstellung `schnee` (Schneefall über allem, Web `schneeStarten` in `look-effekte.js`, App `effekte::schnee`). Bewegung in allen Designs: aktives Gleis füllt sich von links, LED-Balken und Säulen wachsen beim Seitenwechsel gestaffelt hoch (Web Chart.js-Animation in `komponenten.js`, App `theme::wachstum`).
- **Windows-App wie das Web (16.12.2026):** Glut, Studio-Raster, Winter und Fusion laufen in der App als echte Shader auf der Grafikkarte (`windows-app/src/hintergrund.wgsl`, dieselben Formeln wie `web/look-effekte.js`, über `egui_wgpu::Callback` in `effekte.rs`; ohne Grafikkarte bleibt das alte Mesh). Wie im Web halbe Auflösung, aber fließend gerechnet (nur das Raster in harten Blöcken), sonst wirkt es pixelig. Karten und Leisten decken wie im Web `100 − Durchsicht` % (größerer Wert von Design und Einstellung); Weichzeichnen dahinter kann egui nicht. Die Seitenleiste hat die Lucide-Icons aus `web/icons.js`: `python windows-app/schriften/icons_bauen.py` erzeugt daraus `src/icons.rs` (Reihenfolge = `SEITEN`, ein Test prüft das; neue Seite = Name in `NAMEN` im Skript ergänzen).
- In der Seitenleiste klappt jede Kategorie für sich auf und zu, alle dürfen gleichzeitig offen sein. Ein Seitenwechsel öffnet die passende Kategorie, zugeklappte zeigen ihre Zähler, das Zahnrad bleibt unten fest. Nur wenn nicht alles passt, erscheint am Außenrand (links) eine schmale Scrollpille (Web `.gleis-kategorien`, App `theme::rollpille`).
- **Übersicht ohne Scrollen (16.12.2026):** Web (`.ue*` in `app.css`, `data-seite` an `.inhalt`) und App (`seiten/uebersicht.rs`, außerhalb der ScrollArea ab 560 px Höhe) passen die Übersicht ins Fenster; „Gerade dran“ und „Letzte Änderungen“ zeigen nur so viele Zeilen, wie Platz ist.
- **Signallampen (01.01.2027, Wunsch des Nutzers, gilt in allen Designs):** `web/lampen.css` liegt als letzte Schicht über `theme.css` und `app.css`: runde, randlose Felder, Pillen, runde Punkte, keine Striche. Farben, Schriften und Hintergründe kommen weiter aus dem Design. Übersicht (`web/seiten/uebersicht.js`): Eingabezeile, Tokens als Lampenfeld (eine Lampe = gleich viele Tokens, Farbe = KI, Gruppe = Projekt), darunter „Gerade dran“ (zehn Lampen je Projekt), „Wann gearbeitet wurde“ (Stundenraster) und „Letzte Änderungen“. **Sie muss am PC ohne Scrollen ins Fenster passen** (ab 1001 × 600 px, Maße rechnen mit `dvh`, Listen zeigen nur ganze Zeilen). Die Windows-App hat denselben Stil seit 0.3.41 (`r_klein`/`r_karte`, `zehn_lampen`, `lampe_aus` in `theme.rs`, Übersicht in `seiten/uebersicht.rs`; unter 760 px Breite stehen die unteren Karten untereinander und die Seite scrollt).
- **Startseite anpassen (19.12.2026, Web geändert 01.01.2027):** Knopf auf der Übersicht (Web): Kacheln und Karten aus- und einblenden, verschieben. Einstellung `startseite = { kacheln, links, rechts }` (Listen von Ids; was fehlt, ist ausgeblendet; ohne Einstellung der Standard, im Web ohne Kacheln). Im Web stehen die breiten Karten (`BREIT`) oben, die übrigen nebeneinander; die Spalten nutzt nur die Windows-App.  Regeln in `web/startseite-modell.js` (Tests `tests/startseite.test.js`), Windows-App: `startseite` in `seiten/uebersicht.rs`, bearbeitet wird nur im Web. Neuer Baustein = Id in beiden Listen plus Darstellung in `uebersicht.js`/`uebersicht.rs`.
- **Schriften in Designs (19.12.2026):** 16 Schriften (`SCHRIFT_LISTE` in `web/design-modell.js`, Webschriften in `web/schriften.css` + `vendor/fonts/`, App `DESIGN_SCHRIFTEN` in `theme.rs` mit TTFs aus `schriften/umwandeln.py`; Georgia kommt aus Windows). Design-Feld `schrift` = Fließtext, `titel.schrift` = Überschriften. Neue Schrift = Eintrag in beiden Listen, woff2 + @font-face, TTF Regular/Fett; ein Rust-Test prüft, dass beide Listen gleich sind.
- **Designer mit echter Vorschau (19.12.2026):** `web/designer.html` zeigt die ganze Signalbox im iframe (`/?vorschau=1`): erfundene Daten aus `web/vorschau-daten.js`, keine Serveraufrufe (`VORSCHAU` in `util.js`, Aktionen zeigen „Nur Vorschau“, nur Einstellungen gelten im Speicher der Seite). Das Design kommt per `postMessage({ kzDesign })` (Herkunft geprüft, `designPruefen`). `web/` ist öffentlich: in die Vorschau-Daten nur Erfundenes.

## 2g. Entsperren für sensible Bereiche (gemeinsam, seit 23.11.2026)

Wie `sudo`: Einmal Login-Passwort + frischer 2FA-Code, dann sind **alle** geschützten Bereiche für diese Sitzung offen, bis 15 Minuten lang nichts Echtes passiert (`KZ_ENTSPERREN_IDLE_MS`, der alte Name `KZ_TERMINAL_IDLE_MS` wird noch gelesen). Ein gestohlenes Cookie reicht also nicht. Kein zweites Geheimnis: es zählt das Login-Passwort.

- **Geschützt:** Terminal, Remote-Desktop (Tunnel und `/api/rdp/status`), Anmeldedaten, Einstellungen → Zugang (`/api/zugang*`: Schlüssel anlegen, Geräte abmelden/widerrufen) und Sicherungen (`/api/sichern`, `/api/sicherungen`, `/api/sicherung/*`, `/api/sicherung-hochladen`, `/api/wiederherstellen`). API-Schlüssel (PC-Brücke, `kz.js`) bekommen hier immer 403; ein neu angelegter Schlüssel kann also nicht an Zugang oder Sicherungen heran (sonst wäre er eine Hintertür).
- **Bewusst nicht geschützt:** Dateien (Drive) und „am PC öffnen“, weil die Apps sie nutzen und sonst kaputtgehen (`oeffnen`/`git` lehnen deshalb Netzwerkpfade `\\…` ab, `lokalerOrdner` in `server/pc-funktionen.js`); Zwischenablage-Verlauf, Projekte, Aufgaben, Eingang, Bewerbungen und normale Einstellungen. Wer hier etwas Neues mit Rechten über den Server oder die Zugangsdaten baut, schützt es mit `braucheEntsperrt(req, json)` (und im Browser mit `<Tresor>`).
- **Code:** `server/tresor.js` (Zustand, `braucheEntsperrt`, `darfWebSocket`, `sperren` löst das Bus-Ereignis `gesperrt` aus, auf das Terminal und RDP ihre offenen Verbindungen schließen), `server/entsperren.js` (Routen `GET /api/entsperren/status`, `POST /api/entsperren`, `POST /api/sperren`, Aufräum-Takt für Leerlauf und entfernte Sitzungen), Browser: `web/tresor.js` (`useTresor`, `<Tresor>`-Rahmen mit Passwort-/2FA-Formular, `jetztSperren`). Der Fuß zeigt „Entsperrt · jetzt sperren“, solange offen ist.
- **Dauerhaft für die Windows-App (seit 25.11.2026):** Im Browser bleibt es bei der Frist. Eine **App-Sitzung** (`art: 'app'`, so meldet sich die Windows-App an) kann dagegen **dauerhaft** entsperrt werden: entweder gleich beim Anmelden (`POST /api/login` mit `dauerhaft: true`, Passwort + 2FA prüft der Login ohnehin) oder einmal im Entsperren-Formular der App (`POST /api/entsperren` mit `dauerhaft: true`). Das Merkmal steht als `dauerhaft: true` an der Sitzung in `zugang.json` und überlebt Neustarts (`server/entsperren.js` lädt es beim Start); `tresor.js` kennt dafür die Menge `dauerhaft` (`istDauerhaft`, `dauerhaftEntsperren`). Es endet mit „jetzt sperren“ (`POST /api/sperren` nimmt es zurück, danach wieder Passwort + 2FA), beim Abmelden/Widerrufen des Geräts (die Aufsicht schließt dann offene Terminals) und wenn die App-Sitzung abläuft (90 Tage ohne Nutzung). Browser-Sitzungen und API-Schlüssel bekommen es nie (der Server ignoriert `dauerhaft` dort; ein von Hand gesetztes Merkmal an einer Nicht-App-Sitzung gilt nach dem Neustart nicht). `GET /api/entsperren/status` liefert `dauerhaft`, `GET /api/zugang` je Sitzung (Zugang zeigt „dauerhaft entsperrt“). **Sicherheit:** Das Token der App liegt zwar mit DPAPI verschlüsselt, aber jedes Programm unter des Nutzers Windows-Konto kann es lesen (auch KI-Werkzeuge am PC). Wer es hat, kommt ohne Passwort an Terminal, Remote-Desktop und Anmeldedaten. Darum ist es nur für die Windows-App gedacht und mit „jetzt sperren“ oder Abmelden sofort zu beenden.
- Falsche Eingaben antworten mit 403 (401 würde die Oberfläche zum Login zurückwerfen). Jeder 2FA-Code gilt nur einmal, dieselbe IP-Sperre wie beim Login. Statusabfragen verlängern die Zeit nicht, nur echte Aktionen (Eingabe im Terminal, Maus/Tastatur im Remote-Desktop, Aufrufe der geschützten Routen). Ohne `KZ_HOST` (PC-Betrieb) ist alles offen.
- Tests: `tests/tresor.test.js` (Matrix über alle geschützten Routen, Entsperren pro Sitzung, Wiederholung eines Codes, Leerlauf, Sperren, lokaler Betrieb).

## 2h. Windows-App (native, Rust, seit 24.11.2026)

Eine eigene Windows-App ohne eingebetteten Browser: `windows-app/` (Rust + egui/eframe, wgpu). Sie spricht dieselbe Schnittstelle wie die Web-App und sieht aus wie die Abfahrtstafel (Farben, Schriften und Bausteine in `src/theme.rs`, Schriften als TTF in `assets/`, erzeugt aus `vendor/fonts` mit `schriften/umwandeln.py`; Icon mit `schriften/icon.py`).

- **Seiten (seit 0.2.0 alle 13, Reihenfolge seit 25.11.2026 wie in der Web-App, siehe 2f):** 1 Übersicht, 2 Projekte (Karten, Tabelle, Kanban, Detail mit Aufgaben/Notizen/Verlauf/Tokens, „Neues Projekt“), 3 Eingang, 4 Läufe, 5 Tokens (`diagramm.rs` zeichnet Säulen, Balken, Heatmaps und Stufenlinien selbst), 6 Statistiken, 10 Zwischenablage & Ablage, 9 Dateien (Google Drive: Ordner, Herunterladen nach Downloads, Hochladen per Dialog oder Ziehen, Umbenennen, Löschen), 12 Remote-Desktop (`rdp.rs` + `guacamole.rs`: Guacamole-Protokoll über WebSocket, nur Text-Zwischenablage), 14 Einstellungen als Zahnrad ganz rechts (inkl. Zugang und Sicherungen hinter dem Entsperren), 8 Fristen & Abos (siehe 2j; Regeln in `src/fristen_modell.rs`, mit denselben Testfällen wie `web/fristen-modell.js`), 7 Bewerbungen (seit 0.3.0 wie die Web-Seite: „Jetzt dran“, Statusleiste, Liste und Pipeline, Detailspalte mit Kontakt, Fristen, Verlauf, Notiz, Nachfrage-Mail per `mailto:`; Regeln in `src/bewerbungen_modell.rs`, dort mit denselben Fällen getestet wie `web/bewerbungen-modell.js`; der Name unter der Mail steht in `%APPDATA%\ChicoSignalbox\absender.txt`; ohne Drag and Drop und ohne CSV-Export), 11 Anmeldedaten, 13 Terminal (`terminal.rs`: WebSocket, `vt100`-Emulation, Befehlsliste). Terminal, Remote-Desktop, Anmeldedaten, Zugang und Sicherungen sind hinter dem Entsperren (`tresor::gate`). **Strg+K** öffnet die Suche (Seiten, Projekte, Aktionen). Es fehlen: Bilder (Anhänge, Zwischenablage), Datei-Zwischenablage im Remote-Desktop, Preise pro Modell, KI-Farben und die Karte „Morgen-Briefing“ in den Einstellungen (An/Aus und Uhrzeit gehen nur in der Web-App oder mit `kz`). Neue Seite = Datei in `src/seiten/`, Eintrag in `seiten/mod.rs` (`zeige`, `Zustand`); Daten kommen schreibgeschützt über den `Kontext`, Änderungen über `k.aktion(…)`; der Oberflächen-Thread blockiert nie (`k.aufruf`/`hintergrund`).
- **Anmeldung:** App-Sitzung (`POST /api/login` mit `art: "app"`, Bearer-Token). Das Token liegt mit DPAPI verschlüsselt in `%APPDATA%\ChicoSignalbox\sitzung.bin` (nur dieses Windows-Konto kann es lesen), die Server-Adresse daneben. Das Entsperren (2g) ist als `tresor::gate` eingebaut und gilt in der App **dauerhaft** (seit 0.3.1): Login und Entsperren-Formular schicken `dauerhaft: true`, die Fußzeile zeigt „Dauerhaft entsperrt · jetzt sperren“, „Sperren“ nimmt es zurück.
- **Fenster und Titelleiste (seit 26.11.2026):** Die App hat keine Windows-Titelleiste mehr, sondern eine eigene Leiste (`App::titelleiste` in `main.rs`, Knöpfe `theme::fensterknopf`): orangenes K, Name, Suche, „Neues Projekt“, Uhr und rechts Minimieren, Maximieren, Schließen. Sie steht auch auf dem Anmeldebildschirm. Der freie Teil der Leiste zieht das Fenster (`ViewportCommand::StartDrag`), ein Doppelklick maximiert und stellt wieder her. Damit alles andere von Windows bleibt (Rand zum Vergrößern, Einrasten am Bildschirmrand, Win+Pfeil, Maximieren ohne die Taskleiste zu überdecken, Schatten und runde Ecken), behält das Fenster seinen normalen Rahmen und `src/fenster.rs` blendet nur dessen Titelleiste aus (Unterklasse des Fensters: `WM_NCCALCSIZE` gibt der App das ganze Fenster, maximiert wird der überstehende Rahmen abgeschnitten; `WM_NCHITTEST` sagt Windows, wo die Ränder zum Vergrößern sind). **Nicht** `with_decorations(false)` nehmen: so ein Fenster ohne Titelleiste maximiert über die Taskleiste und rastet nicht ein. Schlägt `titelleiste_ausblenden` fehl, bleibt die Windows-Titelleiste stehen und die App zeichnet keine eigenen Fensterknöpfe. Die Startgröße ist um den Rahmen kleiner angegeben (1344 × 821 ergibt 1360 × 860). Geprüft mit den Windows-Schnittstellen (Stil, `WM_NCHITTEST` an Rand und Ecken, Maximieren und Wiederherstellen gegen den Arbeitsbereich) und mit echten Mausereignissen (Ziehen, Doppelklick).
- **Bauen:** `cargo build --release` in `windows-app/` (Rust über winget, MSVC-Build-Tools plus Windows SDK nötig). Auf diesem PC ist C: fast voll, deshalb liegt die Build-Ausgabe über `~/.cargo/config.toml` (`target-dir`) auf `D:\rust-build\target`. Aus Git Bash baut es nicht (GNU-`link` verdeckt den MSVC-Linker): PowerShell benutzen. Tests: `cargo test`. **Zwischenablage:** `eframe` braucht in `Cargo.toml` das Feature `clipboard` (steht seit 26.11.2026 drin). Ohne läuft Kopieren und Einfügen nur innerhalb der App: Strg+V im Terminal brachte nichts, was aus einem anderen Programm kam, und „Link kopieren“ erreichte Windows nie. Beim `default-features = false` also nicht wieder weglassen; der Handtest `cargo test klemmbrett -- --ignored` prüft beides (er fasst die Zwischenablage an und legt den alten Inhalt zurück).
- **Testmodus (nur Debug-Builds, nie in der ausgelieferten App):** `KZ_APP_SERVER` und `KZ_APP_TOKEN` ersetzen die gespeicherte Anmeldung; `KZ_APP_FOTO=<Vorsilbe> KZ_APP_SEITEN=1,2,p:<projekt-id>` öffnet die Seiten nacheinander, speichert je ein PNG und beendet sich; `KZ_APP_AUTOUPDATE=1` installiert ein gefundenes Update sofort; Protokoll in `%TEMP%\kz-app-dev.log`; `KZ_APP_ANSICHT=tabelle|kanban`, `KZ_APP_PALETTE=<Text>` (Suche offen), `KZ_APP_TERMINAL_EINGABE` (wird im Terminal getippt, `\r` = Enter, `\e` = Escape), `KZ_APP_RDP_ZIEL=pc|vps` und `KZ_APP_RDP_ANMELDUNG=benutzer:passwort`, `KZ_APP_BW=pipeline,alle,editor,sel:<Teil der Firma>,scroll:kontakt|verlauf,reiter:<Id oder ->` (Bewerbungen: Ansicht, Auswahl, Formular, Scrollziel in der Detailspalte, gewählter Reiter). **Seitenliste in `foto.ps1` in Anführungszeichen übergeben** (`-Seiten '7,7'`): ohne sie macht PowerShell aus einer reinen Zahlenliste ein Array, und es entsteht nur ein Foto der Übersicht. So wurde die Oberfläche gegen einen lokalen Testserver (`KZ_HOST=kz.test`, Wegwerf-Zugang) geprüft: `windows-app/dev/testserver.mjs <Ordner> [Port]` legt Beispieldaten und einen entsperrten Zugang an (Token `apptoken-test`), `dev/foto.ps1 -Seiten 1,2,p:<id> -Ausgabe <Vorsilbe>` baut und fotografiert, `dev/guacd-attrappe.mjs` ersetzt guacd (Server dann mit `KZ_GUACD=127.0.0.1:4822` starten) und zeichnet einen Test-Desktop. Das Foto entsteht schon etwa eine Sekunde nach dem Seitenwechsel: für Seiten, die erst laden (Dateien, Terminal), dieselbe Seite mehrfach angeben (`9,9,9`) und das letzte Foto ansehen.
- **Speicher beim Bauen:** Auf des Nutzers PC ist der virtuelle Speicher knapp (C: fast voll, die Auslagerungsdatei kann nicht wachsen). Ein voller Debug-Build brach schon mit `rustc-LLVM ERROR: out of memory` ab. Darum hat nur das eigene Paket `debug = "line-tables-only"` (`[profile.dev.package.chico-signalbox]` in `Cargo.toml`); die Bibliotheken bleiben unverändert und werden nicht neu gebaut. Hilft das nicht, vorher große Programme schließen oder `debug = false` setzen.
- **Update-Server:** `server/app-update.js` liefert `GET /api/app/neueste` (Beschreibung `latest.json`) und `GET /api/app/datei/<exe>` aus `app-updates/` (`KZ_APP_UPDATES`). Ohne Login erreichbar, ohne Upload-Weg; die Dateien kommen per `scp`. Seit 0.3.12 meldet der Server eine neue `latest.json` sofort (SSE-Ereignis `update`, `server/app-update.js`); zusätzlich prüft die App beim Start, nach einem Verbindungsabbruch und alle 2 Minuten; dann kommt ein Popup („Jetzt installieren“ / „Später“, `App::update_popup`), die Taskleiste blinkt, und unten steht „Update … installieren“. **Sicherheit:** jede Datei ist mit Ed25519 signiert (Nachricht `kommandozentrale-app <version> <sha256>`), der öffentliche Schlüssel (`windows-app/update-schluessel.txt`) ist einkompiliert; ein gekaperter Server kann keine App unterschieben, und alte Versionen lassen sich nicht als neu zurückspielen. Der private Schlüssel liegt nur auf des Nutzers PC (`~/.kz-update/privat.pem`, per `node scripts/app-veroeffentlichen.js schluessel` angelegt): **nicht ins Repo, nicht in die Cloud; geht er verloren, muss die App einmal von Hand neu installiert werden.**
- **Update veröffentlichen:** Version in `windows-app/Cargo.toml` erhöhen, dann `node scripts/app-veroeffentlichen.js "Was ist neu"` (baut, signiert, legt exe und `latest.json` auf den VPS, erst die Datei, dann die Beschreibung; behält die letzten 3). Zusätzlich landet die neueste exe mit `installieren.ps1` in den Ordner aus `appAblage` (für andere PCs). Erstinstallation: `scripts/app-installieren.ps1` (kopiert nach `%LOCALAPPDATA%\ChicoSignalbox`, Verknüpfung „Chico Signalbox (App)“ auf Desktop und im Startmenü). Selbst-Update: neue exe laden, prüfen, laufende exe in `.alt` umbenennen, neue an ihren Platz, starten; die `.alt` löscht der nächste Start.
- Tests: `tests/app-update.test.js` (Update-Server, Signatur-Nachricht) und die Rust-Tests in `windows-app/src` (u. a. dieselbe Node-Signatur wird in Rust geprüft).

## 2i. Teilen ohne Kompression (seit 25.11.2026)

des Nutzers Wunsch: Dateien und Fotos ohne WhatsApp-Kompression weitergeben und zwischen den eigenen Geräten schicken. Zwei Teile:

- **Freigabe-Links** (`server/teilen.js`, öffentliche Seite `web/teilen.html` + `web/teilen.js`). Eine Datei oder ein Ordner aus dem Google Drive bekommt einen Link `https://kz.example.com/t/<Token>`; wer ihn hat, lädt jede Datei im **Original** herunter, ohne Anmeldung (bei Ordnern alle Dateien, auch aus Unterordnern, einzeln; kein ZIP). Der Link läuft ab (1, 7 oder 30 Tage, höchstens 90) und lässt sich jederzeit zurückziehen; abgelaufene bleiben noch eine Woche in der Liste. Ein Server-Aufruf holt die Datei bei jedem Download per rclone aus dem Drive (nichts wird auf dem VPS gespeichert).
  - **API (nur mit Anmeldung):** `GET /api/freigaben`, `POST /api/freigaben` (`pfad`, `tage`), `POST /api/freigaben/loeschen` (`id`). **API-Schlüssel (PC-Brücke, `kz.js`, KIs) bekommen 403**: KIs veröffentlichen nichts. Bewusst nicht hinter dem Entsperren (wie Dateien, wegen der iPhone-App). Dafür meldet jedes Anlegen aufs Handy („Freigabe-Link angelegt“, Dateiname, Gerät, IP, nie der Token) und steht im Verlauf (ohne Token).
  - **Öffentlich:** nur `/t/<Token>` (Seite), `/t/<Token>/info` (Liste), `/t/<Token>/d?datei=<rel>` (Download; `&ansehen=1` zeigt harmlose Typen im Browser). Token = 256 Bit Zufall; pro IP höchstens 30 Fehlversuche in 10 Minuten (dann 429), höchstens 6 gleichzeitige Downloads. Ordner-Downloads nehmen nur Pfade unterhalb des geteilten Ordners (`relPfad` verbietet `..`), alles andere (HTML, SVG, Skripte) kommt nur als Download in der Sandbox. Header `noindex`, `no-referrer`.
  - **Daten:** `data/freigaben.json` (Token im Klartext, damit der Nutzer den Link wieder kopieren kann). Nicht in `DATEIEN`, also nie in `/api/alles` oder Live-Updates, und in keiner Sicherung (`sicherung.js` schließt `freigaben.*` aus). Aufräumen: Einträge, die länger als 30 Tage abgelaufen sind, fallen beim nächsten Anlegen raus.
  - **Oberfläche:** Web, Seite Dateien: Link-Symbol bei jeder Datei/jedem Ordner (Dialog mit Gültigkeit), „Senden“ (Dateien/Fotos wählen, unverändert nach `Geteilt/<Titel> <Datum> <Uhrzeit>` hochladen, Link erzeugen), „Links (n)“ (kopieren, zurückziehen) – Code `web/seiten/freigaben.js`. Windows-App: „Teilen“ je Zeile (kopiert den Link sofort), „Senden“, „Links“. iPhone-App: Wischen/Gedrückthalten „Link“ bei einer Datei, im Plus-Menü „Fotos per Link senden (Original)“; Zurückziehen geht dort nicht (Web oder Windows-App).
  - Tests: `tests/teilen.test.js` (echter Server, lokaler Ordner als Drive).
- **Eingang in Originalqualität:** Anhänge sind jetzt beliebige Dateien in Originalgröße (HEIC, Videos, PDFs, …), bis 250 MB je Datei (`POST /api/anhang/roh?name=…`, Rohdaten im Body, gespeichert als `data/anhaenge/datei-<id>-<Name>`, Name bereinigt; größere Sachen gehören ins Drive). Die alten Wege (`POST /api/anhang` mit Data-URL, Zwischenablage-Wächter) bleiben. `eingang.neu` nimmt nur Pfade direkt unter `anhaenge/` (oder `anhaenge/zw/`). Aus `/anhaenge/…` zeigt der Browser nur echte Bilder (png, jpg, gif, webp) inline; alles andere kommt als Download mit `nosniff` und Sandbox (sonst wäre ein hochgeladenes HTML ein Angriff auf die Oberfläche). Die iPhone-App verkleinert nichts mehr (vorher JPEG 70 %, 1600 px); die Windows-App hat „Datei anhängen“ und speichert Anhänge nach Downloads, öffnet sie aber nie von selbst.

## 2j. Fristen & Abos und Morgen-Briefing (seit 25.11.2026)

des Nutzers Wunsch: nicht mehr vergessen, was abläuft oder fällig wird, und morgens einmal aufs Handy bekommen, was heute ansteht.

- **Fristen & Abos** (Seite `#/fristen`, Gleis 8; Daten `data/fristen.json`, in `DATEIEN`, also live und in der Sicherung). Eine Frist hat `name`, `datum` (JJJJ-MM-TT), `art` (Abo, Fahrzeug, Vertrag, Server & Domain, Termin, Sonstiges), `betrag` (€ pro Zahlung), `monate` (Rhythmus: 0 = einmalig, 1, 3, 6, 12, 24), `erinnerung` (Tage vorher, leer = 7), `notiz`, `fertig`/`erledigt`. **Regeln** in `web/fristen-modell.js` (gemeinsam für Server, Web und Tests; die Windows-App rechnet dasselbe in `windows-app/src/fristen_modell.rs`): *Wiederkehrende* (monate > 0) rollen von selbst zum nächsten Termin weiter (immer vom Ursprungsdatum aus: 31.01. → 28.02. → 31.03.), sind also nie überfällig und lassen sich nicht „erledigen“ (Server lehnt es ab; zum Beenden löschen). *Einmalige* bleiben überfällig, bis man sie erledigt; ein neues Datum öffnet eine erledigte wieder. Gruppen: Überfällig, Bald fällig (≤ Erinnerung), Später, Erledigt. Oben die **Fixkosten** (Summe Betrag/Rhythmus der wiederkehrenden, pro Monat und Jahr).
  - Aktionen (`server/aktionen.js`): `frist.neu` (name, datum Pflicht), `frist.update`, `frist.fertig` (`fertig` true/false), `frist.loeschen`; Prüfung in `fristFelder` (Datum echt, Betrag ≥ 0 mit Komma erlaubt, monate aus der Liste, erinnerung 0–365). CLI: `kz frist liste|neu|update|fertig|offen|loeschen` (Optionen in `kz hilfe`), `kz frist liste --json` liefert zusätzlich `naechster`, `tage`, `stand`.
  - Oberfläche: Web `web/seiten/fristen.js` (am Handy wird jede Zeile eine kleine Karte), Windows-App `src/seiten/fristen.rs`. Die iPhone-App hat die Seite nicht; das Briefing kommt dort als normale Mitteilung. Die Daten stehen auch in `/api/alles`, die iPhone-App ignoriert das unbekannte Feld.
- **Morgen-Briefing** (`server/briefing.js`): jeden Morgen eine Meldung (`melden`, also Handy-App und ntfy) mit **Termine** (Bewerbungsgespräche heute und morgen), **Fristen** (überfällig und innerhalb des Vorlaufs, mit Betrag), **Aufgaben** (heute oder früher fällig, ohne archivierte Projekte), **Bewerbungen** (nachfassen, Ergebnis eintragen, Zusage, Rückfrage) und **Eingang** (Anzahl neu). Nur Zeilen, zu denen es etwas gibt; ist nichts los, kommt nichts. Text bis 600 Zeichen (`melden({ max })`, sonst 300), pro Abschnitt gekürzt auf „… +n weitere“.
  - Einstellungen `einstellungen.briefing = { aktiv: true, uhrzeit: '07:30' }` (Europe/Berlin). Pro Tag höchstens eins: `melden` merkt sich den Schlüssel `briefing|<Datum>` in `meldungen.json` (überlebt Neustarts). Verpasst der Server die Uhrzeit (Neustart, Ausfall), kommt es noch bis 6 Stunden danach, danach nicht mehr.
  - Der Zeitgeber (jede Minute) läuft **nur auf dem Internet-Server** (`KZ_HOST` gesetzt, nicht mit `KZ_KEIN_SCAN`): am PC liegt nur eine alte Kopie der Daten, die würde falsche Briefings schicken.
  - Ausprobieren: Web, Einstellungen, Karte „Morgen-Briefing“ → „Jetzt als Test schicken“ (`POST /api/briefing/jetzt`, schickt auch dann, wenn nichts ansteht, und zeigt den Text); oder `kz briefing` (nur anzeigen) und `kz briefing --senden`.
  - Tests: `tests/fristen.test.js` (Rechenregeln, Aktionen und CLI, Briefing-Text, einmal pro Tag, Fenster, Aus) und die Rust-Tests in `windows-app/src/fristen_modell.rs`.

## 2k. Sprachbefehl „Hello Claude“ und Seite „Chats“ (seit 29.11.2026)

- Ein Kurzbefehl (z. B. iOS-Sprachsteuerung, „Hello Claude“) startet einen Kurzbefehl: Text diktieren → URL codieren → `GET https://kz.example.com/h/<KZ_HELLO>?text=…`.
- `server/index.js` prüft den Geheim-Link (`KZ_HELLO` in der VPS-`.env`, mindestens 32 Zeichen, sonst gibt es ihn nicht; neuer Wert = alter Link tot). Mit `&weiter=1` (zweiter Kurzbefehl „Claude weiter“) geht es im zuletzt benutzten Chat weiter statt in einem neuen. Das iPhone ruft ihn manchmal doppelt auf: gleicher Text binnen 30 s startet nur einen Chat.
- **Hintergrund-Chats** (`server/chats.js`, Daten `data/chats.json` in `DATEIEN`, Aktionen `chat.neu|frage|antwort|loeschen`): Der Server legt den Chat an und schickt `claudeHintergrund` an die PC-Brücke (bis 30 Minuten). Die Brücke startet unsichtbar `claude -p <Text> --output-format json --dangerously-skip-permissions [--resume <Sitzung>]` im Ordner `Documents\Claude-Chats` (Text als eigenes Argument ohne Shell). **Alles erlaubt ist des Nutzers ausdrückliche Wahl**: wer den Link hat, kann den PC über Claude steuern, deshalb meldet jede Antwort „Claude hat geantwortet“ aufs Handy (ohne Inhalt, ntfy ist extern). Ein Server-Neustart lässt laufende Chats mit Fehler enden.
- Seite `#/chats` (Gleis 14 vor dem Zahnrad; Web `web/seiten/chats.js`, Windows-App ab 0.3.6 `windows-app/src/seiten/chats.rs` mit `S_EINSTELLUNGEN = 15`, Antworten dort als reiner Text): neuer Chat oben, Liste links, Verlauf rechts (Antworten als Markdown), unten weiterschreiben (`POST /api/chat/neu`, `POST /api/chat/weiter`). Tests: `tests/chats.test.js`.

## 2m. Praktikum-Antwort-Check (VPS, seit 26.11.2026)

Ersetzt die lokale geplante Claude-Aufgabe `praktikum-antworten-check` (lief nur bei eingeschaltetem PC). Läuft auf dem VPS als **eigener systemd-User-Timer**, nicht im Server: `scripts/praktikum-check.timer` (jeden Morgen 07:00 Europe/Berlin, `Persistent=true` holt verpasste Läufe nach) startet `scripts/praktikum-check.service` → `node scripts/praktikum-check.js`.

- **Ablauf:** Gmail (`GMAIL_BENUTZER` + `GMAIL_APP_PASSWORT` in `~/.config/chico-signalbox/gmail.env` auf dem VPS, chmod 600, **nicht** in der `.env`, weil VPS-Claude die lesen darf und ein App-Passwort auch Mails senden kann; das Google-App-Passwort legt nur der Nutzer an und trägt es selbst ein) per IMAP durchsuchen, **nur lesend** (`scripts/gmail-lesen.py`, Python-Standardbibliothek, EXAMINE + BODY.PEEK): `-in:sent newer_than:7d` von den Domains aller Bewerbungen mit E-Mail (E-Mail-Domain + Webseite), Bounces (mailer-daemon/postmaster) und Betreff „Bewerbung“ mit „Praktikum“, „Ausbildung“ oder „Fachinformatiker“ (Bewerbungsportale mit fremder Domain). Zuordnung über die Absender-Domain (Subdomains und .de/.com über die Webseite), Bounces über die Adresse im Text. Steht eine Firma mehrmals drin (Praktikum und Ausbildung, seit 29.11.2026 bei mehrere Firmen), entscheidet der Betreff, dann der eigene Text („Ausbildung/Fachinformatiker“ → Eintrag mit Art Ausbildung, „Praktik…“ → die anderen, alte Einträge ohne Art sind Praktika); sonst die zuletzt abgeschickte, noch nicht abgesagte. Mails ohne „Bewerb…/Praktik…/Ausbild…“ (Newsletter) werden übersprungen.
- **Einordnung per Schlüsselwort** (`einordnen`, nur der eigene Text der Antwort, das mitzitierte Original fliegt raus): Absage, Zusage, Gespräch, Rückfrage setzen den Status (`bewerbung.update`) plus Ereignis mit Betreff; Eingangsbestätigung/Abwesenheit, unzustellbar und unklare Fälle (widersprüchliche Wörter) nur als Ereignis. Push (`melden`, Titel „Praktikum-Check“) jeden Morgen, auch „Keine neuen Antworten. n offen.“; unklare Fälle mit Betreff und „bitte ansehen“. Antwortet nie selbst. Eingangsbestätigungen landen als Ereignis „Bestätigung“ und erscheinen damit im Filter „Eingang bestätigt“ der Bewerbungen-Seite; eine Notiz „Mail unzustellbar: …“ setzt dort „Mail kam nicht an“ in „Jetzt dran“ (siehe bewerbungen.json, Rückmeldung). „Gerne können Sie … ein Praktikum … absolvieren“ zählt seit 01.12.2026 als Zusage.
- **Stand:** `data/praktikum-check.json` (Message-IDs verarbeiteter Mails, 30 Tage). Fehler (z. B. falsches App-Passwort) kommen einmal pro Tag als Meldung.
- **Einrichten/Testen auf dem VPS:** Dateien nach `~/chico-signalbox/scripts/`, Units nach `~/.config/systemd/user/`, `systemctl --user daemon-reload && systemctl --user enable --now praktikum-check.timer`. Testlauf: `systemctl --user start praktikum-check`, Ausgabe `journalctl --user -u praktikum-check -n 20`, nächster Lauf `systemctl --user list-timers`.
- Tests: `tests/praktikum-check.test.js` (Einordnung, Zuordnung, ganzer Lauf mit Attrappe statt Gmail).

## 2n. Sicherheits-Schalter (seit 08.12.2026, gilt vor 2e, 2g und 2k)

- `server/sicherheit.js`, Daten `data/sicherheit.json`, Oberfläche Web → Einstellungen → Sicherheit (hinter dem Entsperren). Neue Installation: alles aus, Windows-App muss sich nach 1 Tag neu anmelden. Bestehende Installation (beim ersten Start schon Sitzungen): alles an, kein zusätzlicher Ablauf. API-Schlüssel können nichts ändern.
- Schalter: `hello` (Chats), `fern` (Terminal, Remote-Desktop), `dauerhaft` (App darf dauerhaft entsperrt sein), `appStunden` (0, 1, 8, 24, 168).
- **Den Geheim-Link `/h/<KZ_HELLO>` gibt es nicht mehr** (ersetzt 2k). Der Kurzbefehl öffnet `https://<Server>/#/chats/hallo/<Text>` (bzw. `/weiter/`); ausgeführt wird erst nach Anmeldung und Klick auf „Ausführen“. `KZ_HELLO` in der VPS-`.env` kann weg.
- Tests: `tests/sicherheit.test.js`.

## 3. Regeln

- **Bevorzugt `kz.js` benutzen**, nicht JSON von Hand bearbeiten. kz.js macht Backup, schreibt atomar, sperrt die Datei (App und CLI können gleichzeitig schreiben) und trägt die Änderung in `verlauf.json` ein.
- **Jede Änderung hat ein „wer“**: `claude` (Standard in kz.js), `codex`, `antigravity` oder `ich`. Codex/Antigravity rufen kz.js mit `--wer codex` bzw. `--wer antigravity` auf (oder Umgebungsvariable `KZ_WER`).
- Wenn du doch von Hand editierst: gültiges JSON, Feld `version` nicht ändern, danach `node kz.js verlauf "…" --wer claude` eintragen.
- `data/` ist privat und **nicht in Git** (Zwischenablage!). Nie committen, nie irgendwohin hochladen. Das gilt auch für `.env` (API-Schlüssel) und `data/zugang.json` (Passwort-Hash, 2FA).
- Datumsanzeige deutsch (TT.MM.JJJJ), gespeichert wird ISO-UTC (`2026-10-19T14:03:00.000Z`). Fälligkeitsdaten von Aufgaben sind ein **lokales** Datum `JJJJ-MM-TT`.

`kz.js` komplett: `node kz.js hilfe`. Unter Windows geht auch `kz …` im Repo-Ordner (über `kz.cmd`).

## 4. Dateien in `data/` (je mit Beispiel)

Gemeinsam: jede Datei hat `"version": 1` (für spätere Umbauten). Vor jedem Schreiben landet eine Kopie in `data/backup/<datei>.<zeit>.json` (die letzten 20 pro Datei bleiben). Fehlt eine Datei, nimmt die App Standardwerte. Ist eine kaputt, zeigt die App einen Fehler und überschreibt sie nicht.

### projekte.json
```json
{ "version": 1, "projekte": [ {
  "id": "chico-signalbox-2", "name": "Chico Signalbox",
  "beschreibung": "Lokale Web-App …",
  "status": "läuft",              // idee | läuft | pausiert | wartet | fertig
  "prioritaet": "hoch",           // hoch | mittel | niedrig
  "fortschritt": 40,              // 0–100, die eine Wahrheit für den aktuellen Stand
  "naechster": "Tokens-Seite bauen",
  "tags": ["tool", "node"],
  "ordner": "C:\\Users\\Name\\Documents\\GitHub\\chico-signalbox",
  "obsidian": "Projekte/Chico Signalbox.md",   // relativ zum Vault
  "dateien": "Claude/3D-Druck/Halterung",   // Drive-Ordner; Reiter „Dateien“ im Projekt (Web, Windows-App ab 0.3.15) zeigt ihn mit Download. Druckfertiges immer dort ablegen und eintragen (kz projekt update <id> --dateien "…")
  "archiviert": false,
  "erstellt": "2026-10-19T10:00:00.000Z", "aktualisiert": "2026-10-19T12:00:00.000Z",
  "notizen": "Freitext in **Markdown**",
  "aufgaben": [ { "id": "a-7f3k2q", "text": "Tests schreiben", "fertig": false, "erledigt": null,
                  "faellig": "2026-10-25", "wer": "codex", "erstellt": "…", "aktualisiert": "…" } ]
} ] }
```
Der Projekt-Verlauf steht **nicht** hier, sondern in `verlauf.json` (Feld `projekt`). Reihenfolge der Aufgaben = Reihenfolge im Array.

### eingang.json
```json
{ "version": 1, "eintraege": [ {
  "id": "e-x81kd2", "text": "Bau mir …", "erstellt": "…", "wer": "ich",
  "art": "aufgabe",               // idee | aufgabe | bug | frage
  "wichtigkeit": "mittel",        // hoch | mittel | niedrig
  "projekt": null,                // optional vorgegebenes Projekt
  "status": "neu",                // neu | gelesen | erledigt | verschoben
  "anhaenge": ["anhaenge/datei-1a2b3c-IMG_1234.HEIC"],   // relativ zu data/, nur direkt in anhaenge/ (oder anhaenge/zw/), sonst lehnt eingang.neu ab
  "ergebnis": "Gebaut und getestet",           // was Claude daraus gemacht hat
  "ergebnisProjekt": "chico-signalbox-2",     // Link-Ziel in der App
  "bearbeitet": "…"
} ] }
```

### ablage.json
```json
{ "version": 1, "ordner": ["Prompts", "Befehle"], "eintraege": [ {
  "id": "s-91ab2c", "titel": "Git-Log hübsch", "art": "befehl",   // snippet | link | prompt | befehl
  "inhalt": "git log --oneline --graph", "sprache": "bash",
  "ordner": "Befehle", "tags": ["git"], "erstellt": "…", "aktualisiert": "…"
} ] }
```

### zwischenablage.json
Wird vom Wächter (`scripts/zwischenablage.ps1`) gefüllt. Neueste zuerst, höchstens `einstellungen.zwischenablage.max` ungepinnte Einträge, gepinnte bleiben immer.
```json
{ "version": 1, "eintraege": [ {
  "id": "z-0c1d2e", "art": "text",  // text | link | bild
  "inhalt": "kopierter Text", "bild": null,   // bei Bildern: "anhaenge/zw/bild-….png"
  "hash": "sha256…", "app": "Code.exe",
  "erstellt": "…", "zuletzt": "…", "anzahl": 2, "gepinnt": false
} ] }
```
Nicht gespeichert werden: Texte, die wie Passwort/Token/API-Key aussehen, alles aus ausgeschlossenen Apps (Passwort-Manager) und alles, was Windows als „nicht in den Verlauf“ markiert.

### verlauf.json
Nur anhängen. Neueste zuletzt. Mehr als 5.000 Einträge → ältere wandern nach `verlauf-archiv.json`.
```json
{ "version": 1, "eintraege": [ {
  "id": "v-5e6f7a", "zeit": "…", "wer": "claude",   // ich | claude | codex | antigravity
  "text": "Fortschritt → 40 %", "projekt": "chico-signalbox-2",
  "art": "projekt",                                   // projekt | aufgabe | eingang | ablage | notiz | system
  "daten": { "fortschritt": 40 }                      // optional, für Statistiken
} ] }
```

### einstellungen.json
```json
{ "version": 1,
  "pfade": { "projektordner": ["C:\\Users\\Name\\Documents\\GitHub"], "obsidianVault": "C:\\Users\\Name\\Documents\\Obsidian Vault",
             "claudeLogs": "…\\.claude\\projects", "codexLogs": "…\\.codex\\sessions", "agyLogs": "…\\.gemini\\antigravity-cli" },
  "limits": { "codex": { "tag": null, "woche": 5000000 } },      // Tokens; Warnung bei 80 % (gelb) und 100 % (rot)
  "preise": { "claude-opus-5-5": { "input": 4.6, "output": 23, "cacheWrite": 5.75, "cacheRead": 0.46 } },  // Euro pro 1 Mio.
  "zwischenablage": { "aktiv": true, "max": 1000, "ausgeschlosseneApps": ["KeePass.exe", "1Password.exe"] },
  "theme": "dunkel",              // dunkel | hell
  "farben": { "claude": "#e07a5f" },  // überschreibt die KI-Farben aus web/theme.css
  "briefing": { "aktiv": true, "uhrzeit": "07:30" }   // Morgen-Briefing aufs Handy (Europe/Berlin), siehe 2j
}
```

### fristen.json (seit 25.11.2026)
```json
{ "version": 1, "eintraege": [ {
  "id": "f-3dc827", "name": "Musterabo", "art": "Abo",     // Abo | Fahrzeug | Vertrag | Server & Domain | Termin | Sonstiges | ""
  "datum": "2027-05-13",           // JJJJ-MM-TT; bei wiederkehrenden der Ursprungstermin (angezeigt wird der nächste ab heute)
  "betrag": 4.99,                  // € pro Zahlung oder null
  "monate": 24,                    // Rhythmus: 0 einmalig, 1, 3, 6, 12, 24
  "erinnerung": 14,                // Tage vorher im Briefing und unter „Bald fällig“, null = 7
  "notiz": "", "fertig": false, "erledigt": null,   // erledigt = Datum (nur einmalige)
  "erstellt": "…", "aktualisiert": "…" } ] }
```

### bewerbungen.json (erweitert 25.11.2026)
Eine Bewerbung pro Eintrag. Felder, Statuswerte und alle Regeln stehen in `web/bewerbungen-modell.js` (gemeinsam für Server, Web-Seite und Tests); `BEWERBUNG_SPALTEN` sind die zehn Spalten der alten `Praktikumsbewerbungen.xlsx` (der Import hängt daran), alles Neue steht in `BEWERBUNG_ZUSATZ`.
```json
{ "version": 1,
  "reiter": [ { "id": "r-praktikum", "name": "Praktikum" } ],   // Reiter der Seite; Vorgaben: Praktikum, Ausbildung, Minijob (Ids r-praktikum, r-ausbildung, r-minijob; eigene Vorgaben in config.json), eigene bekommen r-<zufall>
  "eintraege": [ {
  "id": "b-1b7417", "nr": 1, "firma": "Beispiel AG", "bereich": "IT", "ansprechpartner": "Frau Erika Beispiel",
  "reiter": "r-praktikum",                  // Id eines Reiters oder "" (ohne Reiter)
  "strasse": "…", "ort": "30159 Hannover", "email": "…", "gesendet": "2026-10-02", "notiz": "…",
  "status": "Offen",     // Offen | Rückfrage | Gespräch | Zusage | Absage | Geplant (noch nicht abgeschickt) | Zurückgezogen
  "art": "Praktikum",    // Praktikum | Ausbildung | Minijob | Ferienjob | Sonstiges | ""
  "zeitraum": "22.02.–05.03.2027", "telefon": "…", "webseite": "https://…",
  "antwort": "2026-10-07",             // Datum der Antwort (JJJJ-MM-TT)
  "termin": "2026-11-28T10:00",        // Gespräch o. Ä., JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM (lokale Zeit)
  "nachfassen": "2026-12-09",          // Erinnerung zum Nachfassen
  "favorit": false,                    // Wunschfirma
  "ereignisse": [ { "id": "x-315e33", "datum": "2026-10-03", "art": "Bestätigung", "text": "…" } ],   // Gesendet | Bestätigung | Nachgefragt | Antwort | Gespräch | Status | Notiz
  "erstellt": "…", "aktualisiert": "…" } ] }
```
- **Alte Einträge ohne die neuen Felder sind gültig** (fehlend = leer, `ereignisse` fehlt = keine, `reiter` fehlt = ohne Reiter); der erste `bewerbung.update` legt sie an. Ältere Einträge stehen unter „Ohne Reiter“.
- **Reiter (seit 26.11.2026):** Die Seite hat Reiter (Praktikum, Ausbildung, Minijob und beliebig viele eigene, höchstens 20, Namen eindeutig ohne Rücksicht auf Groß-/Kleinschreibung, höchstens 60 Zeichen). Eine Bewerbung gehört zu höchstens einem Reiter (`reiter` = Id). **Der gewählte Reiter gilt für die ganze Seite**: „Jetzt dran“, Zähler, Liste, Pipeline, Tabelle und CSV-Export zeigen nur seine Bewerbungen; „Alle“ zeigt alles (dort steht der Reiter in der Zeile), „Ohne Reiter“ erscheint nur, wenn es solche gibt, und bietet „Alle verschieben nach …“. Ein gelöschter Reiter lässt seine Bewerbungen stehen (sie werden „ohne Reiter“, `reiterVon`/`reiter_von` behandeln auch Reste auf gelöschte Ids so). Neue Bewerbungen landen im gewählten Reiter, die Art passt dazu (`artZuReiter`). Punkt am Reiter = dort wartet etwas Dringendes. Das Morgen-Briefing (2j) schaut über alle Reiter. Regeln in `web/bewerbungen-modell.js` (`REITER_ALLE` `*`, `REITER_OHNE` `-`, `reiterVon`, `inReiter`), Windows-App `bewerbungen_modell.rs` (mit denselben Testfällen). Die Auswahl merkt sich der Browser (`localStorage` `kz.bw.reiter`).
  - Aktionen: `bewerbung.reiter.neu` (`name`), `bewerbung.reiter.update` (`id`, `name`), `bewerbung.reiter.loeschen` (`id`; löscht keine Bewerbungen), `bewerbung.verschieben` (`ids`, `reiter` leer = ohne; alles oder nichts); `bewerbung.neu|update` nehmen `reiter` als Id oder Name. CLI: `kz bewerbung reiter liste|neu|umbenennen|loeschen`, `kz bewerbung verschieben "<Reiter>"|ohne <id> …`, `kz bewerbung neu|update … --reiter "Name"|ohne`, `kz bewerbung liste --reiter "Name"|ohne`.
- **Server-Regeln** (`server/aktionen.js`): Ein Statuswechsel trägt das Ereignis „Offen → Absage“ ein. Wechselt der Status auf Absage/Zusage/Gespräch/Rückfrage und `antwort` ist leer und wurde nicht mitgeschickt, setzt der Server „heute“ (Europa/Berlin). Das erste `gesendet` trägt „Bewerbung abgeschickt“ ein. Ein Ereignis der Art „Nachgefragt“ setzt `nachfassen` auf +14 Tage (nie nach vorn). Aktionen: `bewerbung.neu|update|loeschen` und `bewerbung.ereignis` (`id`, `text`, optional `art`, `datum`) / `bewerbung.ereignis.loeschen` (`id`, `ereignis`). CLI: `kz bewerbung neu|update|loeschen|ereignis|ereignis-loeschen`, Optionen in `node kz.js hilfe`.
- **Web-Seite** (`web/seiten/bewerbungen.js`): oben „Jetzt dran“ (Termine, Ergebnis eintragen, Zusage, Rückfrage, Nachfassen nach 14 Tagen ohne Antwort, noch nicht Abgeschicktes; Regeln in `naechsterSchritt` und `erinnerungen`), Statusleiste mit Zählern (Standard „Aktiv“ = ohne Absagen und Zurückgezogene) und Kennzahlen, Ansichten Liste, Pipeline (Drag and Drop ändert den Status) und Tabelle, rechts die Detailspalte (Status per Klick, Kontakt, Fristen zum Anklicken und Ändern, Verlauf mit Schnelleinträgen, Notiz, Nachfrage-Mail per `mailto:`, Export als CSV). Der Name unter der Nachfrage-Mail steht **nicht** im Code (`web/` ist öffentlich), die Seite fragt einmal danach und merkt ihn nur im Browser (`localStorage`). Die Windows-App zeigt dasselbe seit 0.3.0 (ohne Drag and Drop und CSV-Export); die iPhone-App zeigt noch das alte Layout der zehn Spalten, neue Werte (Status Geplant/Zurückgezogen, Zusatzfelder) stören sie nicht.
- **Rückmeldung (seit 01.12.2026, des Nutzers Wunsch „Tab für Eingangsbestätigung“):** Neben den Statusknöpfen stehen „✓ Eingang bestätigt“ (jede Bewerbung mit einem Ereignis „Bestätigung“, quer über alle Status) und „Keine Rückmeldung“ (Offen, abgeschickt, keine Bestätigung, keine Antwort). Bewusst kein eigener Status: Nachfassen, Briefing, Kennzahlen und die iPhone-App bleiben unberührt. Die Liste zeigt „✓ Eingang TT.MM.“ unter dem Status, Pipeline-Karte, Tabelle, Kennzahlen-Zeile und CSV haben es auch. Ist das neueste Ereignis die Notiz „Mail unzustellbar: …“ (schreibt der Praktikum-Check, 2m), steht „Mail kam nicht an“ in „Jetzt dran“ und im Briefing, bis etwas Neueres im Verlauf steht. Regeln `bestaetigt`, `ohneRueckmeldung`, `unzustellbar`, `letztesEreignis` in `web/bewerbungen-modell.js`, in Rust dieselben in `bewerbungen_modell.rs` mit denselben Testfällen. 
- Tests: `tests/bewerbungen.test.js` (Aktionen, Prüfungen, alte Einträge, Modellregeln, Rückmeldung, Mailtext, CSV) und `tests/bewerbungen-reiter.test.js` (Reiter: Vorgaben, anlegen, umbenennen, löschen, verschieben, Filter).

## 5. Woher die Token-Zahlen kommen (geprüft 19.10.2026)

| KI | Ort | Format / Felder | Besonderheit |
|---|---|---|---|
| Claude Code | `~/.claude/projects/*/*.jsonl` | Zeilen mit `type: "assistant"` und `message.usage`: `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`; `message.model`, `message.id`, `cwd`, `timestamp` (UTC) | dieselbe `message.id` steht mehrfach drin → nach `message.id` deduplizieren. Modell `<synthetic>` ignorieren. |
| Codex CLI 0.163 | `~/.codex/sessions/JJJJ/MM/TT/rollout-*.jsonl` | `type: "token_usage_record"`, `payload.usage`: `input_tokens` (enthält Cache!), `cached_input_tokens`, `cache_write_input_tokens`, `output_tokens`, `reasoning_output_tokens` (in output enthalten), `total_tokens`; ID = `payload.response_id` | Modell und `cwd` stehen in der jeweils letzten `turn_context`-Zeile (`payload.model`, `payload.cwd`); `session_meta.payload.cwd` als Ersatz. Ältere Dateien ohne `token_usage_record`: `event_msg` mit `payload.type: "token_count"` → `info.last_token_usage`. `rate_limits.primary.used_percent` = Codex-Limit. |
| Antigravity agy 1.4 | `~/.gemini/antigravity-cli/conversations/<id>.db` (SQLite) | **inoffiziell**: Tabelle `steps`, Spalte `metadata` (Protobuf): Feld 9.2 = Input-Tokens, 9.3 = Output-Tokens, Feld 1.1 = Zeit (Unix-Sekunden). Modellname in `gen_metadata.data` Feld 3.28 (z. B. `gemini-3.8-flash-low`). Ordner aus `history.jsonl` (`conversationId` → `workspace`). | Kein offizielles Format, kann sich mit Updates ändern → in der App als „experimentell“ markiert. Die Funktion „cost-accumulator“ ist in agy aus. |
| rtk | `rtk gain -a -f json` | `daily[]`: `date`, `saved_tokens`, `input_tokens`, `output_tokens` | gesparte Tokens, kein Verbrauch |

Der Einleser steht in `server/tokens/`. Cache: `cache/tokens.json` (Größe + Änderungszeit + Leseposition pro Datei, nur neue Zeilen werden gelesen). Löschen ist ungefährlich.

## 6. Aufbau

```
server/   index.js (HTTP + SSE + File-Watcher), store.js (Lesen/Schreiben), aktionen.js (alle Änderungen),
          router.js (Routen-Registry) + system.js, statistik.js, sicherung.js, zwischenablage.js, tokens/
          login.js (Passwort + 2FA, Sitzungen, API-Schlüssel – nur mit KZ_HOST aktiv)
          pc.js (Aufträge an die PC-Brücke) + pc-funktionen.js (was nur am PC geht: öffnen, Git, Ordner wählen)
          rdp.js (WebSocket/Guacamole-Tunnel, guacd-Handshake, RDP-Status)
          anmeldedaten.js (Tab Anmeldedaten, verschlüsselt) + terminal.js (Server-Terminal, Befehlsliste)
          teilen.js (Freigabe-Links, öffentliche Seite web/teilen.html)
          briefing.js (Morgen-Briefing aufs Handy, Regeln für Fristen in web/fristen-modell.js)
          tresor.js + entsperren.js (gemeinsames Entsperren für Terminal, Remote-Desktop, Anmeldedaten, Zugang, Sicherungen)
web/      index.html, app.js, theme.css (Farben!), app.css, seiten/*.js, login.html     – Preact + htm, ohne Build
vendor/   Preact/htm, Chart.js, marked, highlight.js, guacamole-common-js 1.5.0 (offline)
scripts/  bruecke.js (PC-Brücke), login-einrichten.js (Passwort + 2FA festlegen, startet der Nutzer selbst),
          vps-claude.js (arbeitet den Eingang auf dem VPS ab), zwischenablage.ps1 (Wächter),
          verknuepfung.ps1 (Icon + Desktop-Verknüpfung), vault-import.js
          rdp-tunnel.js (Windows-SSH-Prozess der PC-Brücke, Wiederverbindung und Status)
windows-app/  native Windows-App (Rust + egui), siehe 2h; server/app-update.js ist ihr Update-Server
start.bat / stop.bat  PC-Brücke + Wächter starten/stoppen (Log in cache/bruecke.log)
tests/    node --test
kz.js     CLI für alle Änderungen
data/     die JSON-Dateien (nicht in Git)
```

Umgebungsvariablen: `KZ_HOST` (Internet-Betrieb mit Login, z. B. `kz.example.com`), `KZ_PORT` (4321), `KZ_DATA`, `KZ_VAULT` (Obsidian-Vault auf dem VPS), `KZ_SERVER` + `KZ_SCHLUESSEL` (PC: Brücke und kz.js im Netz-Modus).
Tests: `npm test` (= `node --test "tests/*.test.js"`). Keine npm-Abhängigkeiten – nur Node ≥ 22.5.

## 7. Remote-Desktop

Die Web-Seite `#/rdp` verbindet „Mein PC“ oder „VPS-Desktop“ über `server/rdp.js` mit guacd. Der Node-Server spricht das Guacamole-Protokoll selbst; ein Java-Webserver ist nicht nötig. `GET /api/rdp/status` prüft die drei TCP-Ports jeweils mit einer Sekunde Zeitlimit. Ein offener Port bestätigt noch keine erfolgreiche RDP-Anmeldung.

- guacd: `KZ_GUACD`, Standard `127.0.0.1:4822`; Version 1.5 oder neuer für den Anmeldedialog.
- VPS: xrdp auf `127.0.0.1:3389`, Desktop beispielsweise XFCE.
- PC: Reverse-SSH-Weiterleitung auf dem VPS `127.0.0.1:13389` → am PC `127.0.0.1:3389`.
- Windows-Brücke: `KZ_RDP_TUNNEL` (SSH-Ziel) und `KZ_RDP_SCHLUESSEL` (vorhandene private Schlüsseldatei) aktivieren den Tunnel. `ssh.exe` muss im PATH sein. Wiederverbindung nach 5, 10, 20, 40, höchstens 60 Sekunden; nach einer stabilen Minute wieder ab 5 Sekunden. `/status` enthält `rdpTunnel`, Ausgaben stehen im Brücken-Log. `laeuft` bedeutet, dass der SSH-Prozess läuft; die VPS-Portprüfung zeigt die Erreichbarkeit. `stop.bat` beendet den Prozessbaum einschließlich SSH.

Der WebSocket-Endpunkt `/api/rdp/tunnel` prüft Host und Origin; mit `KZ_HOST` zusätzlich Cookie/Bearer über `anmeldung()`. Nur `ziel=pc|vps` ist erlaubt. Maximal vier Tunnel, 15 Sekunden für den guacd-Handshake. Größe: 320–3840 × 240–2160, DPI 72–300. Einzelne WebSocket-Nachrichten sind auf 1 MiB begrenzt; Guacamole-Anweisungen auf 1.048.576 Codepoints. Langsame Empfänger bremsen die Gegenstelle.

Benutzername, Passwort und optionale Domäne kommen erst auf `required` in den Browserdialog und werden als `argv`-Streams übertragen. Keine Zugangsdaten in URL, Konfiguration, Verlauf oder Browser-Speicher. Der Verlauf enthält nur Ziel und Zeitpunkt des geöffneten Tunnels. Die Zwischenablage überträgt Text bis 100.000 Zeichen, keine Dateien oder Bilder. Audio/Video werden nicht ausgehandelt. Tastenkürzel der Chico Signalbox pausieren bei Desktop-Fokus; `Strg+Alt+Umschalt` bringt den Fokus zur Verbindungsleiste zurück.

Tests: `node --test`, insbesondere `tests/rdp.test.js` (falscher guacd + echter Serverprozess + Node-WebSocket) und `tests/rdp-tunnel.test.js` (SSH-Lebenszyklus mit Prozessattrappe). Kein installierter guacd oder echter SSH-Schlüssel nötig. Einrichtung von guacd/xrdp, SSH-Schlüssel/authorized_keys, Windows-RDP und iPhone-WebView erfolgt getrennt.

## 8. Server, Kalender-Abo, MCP (seit 21.12.2026)

- Server-Seite in `server/extras.js`; Web `web/seiten/server.js` (Ampel, Websites, Kalender-Abo), Windows-App `src/seiten/server.rs`. Tests: `tests/extras.test.js`.
- **Kalender-Abo:** `/kalender/<Token>.ics` ohne Login (Gespräche, Fristen, Aufgaben mit Datum). Standardmäßig aus; Ein/Aus nur hinter dem Entsperren, nie mit API-Schlüssel. Token in `data/kalender.json` (in keiner Sicherung).
- **Websites-Wächter:** `data/websites.json`, alle 10 Minuten auf dem Server, nur https und öffentliche Adressen.
- **Claude-Limit-Prognose:** `web/prognose.js` aus den Token-Checks, Meldung bei 80/95 % Wochenlimit.
- **MCP übers Internet** (`server/mcp.js`, `/mcp`): an mit `KZ_MCP_BENUTZER`, eine Verbindung. `KZ_MCP_TERMINAL=an` gibt Claude dort dauerhaft eine Shell (Wunsch des Nutzers, Ausnahme zu 2e); Zeile entfernen und Dienst neu starten schaltet sie ab.
- **MCP:** `scripts/mcp-server.js` (stdio, ruft kz.js auf). Anmelden: `claude mcp add --scope user signalbox -- node <Repo>/scripts/mcp-server.js`

## Update-Check (seit 22.12.2026)
- `scripts/update-check.js` meldet alle 2 Tage verfügbare Updates aufs Handy, installiert nichts. Server: `update-check.timer` (apt, Node, rclone). PC: Windows-Aufgabe „Signalbox Update-Check“ (winget), Kopie des Skripts im Brücken-Ordner. Docker-Images und Spiele-Server-Inhalte werden nicht geprüft.

## Fehler-Logs (seit 02.01.2027)
- Immer an, kein Schalter. Server und PC-Brücke: `cache/logs/server.log` bzw. `bruecke.log` (`server/fehlerlog.js`; mit `KZ_DATA` in `data/logs/`, in keiner Sicherung). Windows-, Linux- und Mac-App: `logs/app.log` im Ordner der App (`%LOCALAPPDATA%\ChicoSignalbox`, sonst `~/.local/share/ChicoSignalbox`; `windows-app/src/fehlerlog.rs`). Je Datei höchstens 2 × 5 MB, dann wird `<name>.alt.log` überschrieben.
- Drin steht der ganze Ablauf (seit 0.3.46): Start mit Systeminfos, geöffnete Seiten (App), jede Anfrage eine Zeile (Nummer, Methode, Weg, Status, Dauer, Größe, wer; App und Server tragen dieselbe Nummer, `x-request-id`), Verbindungen, Updates, Datenänderungen, Aufträge der PC-Brücke, „Ende“ (fehlt es, war es ein Absturz oder hart beendet). Format seit 0.3.47: `Zeit Stufe Programm[Prozess] Teil Text`, Stufen DEBUG/INFO/WARN/ERROR/FATAL. Fremde ohne Anmeldung höchstens 60 Zeilen je Minute, IP-Adressen nie, der Herzschlag der Brücke auch nicht. Dazu alles von der Konsole, Abstürze mit Aufrufstapel, fehlgeschlagene Anfragen (Methode, Weg, Status, Grund), Fehler der Web-Oberfläche (`POST /api/fehlerlog`), Fehlermeldungen der App. **Nie** Anfrage-Parameter, Inhalte, Terminal-Eingaben oder Zugangsdaten; `saeubern` entfernt Tokens, Passwörter, Mailadressen und den Benutzerordner. Wer etwas Neues mitschreibt, hält sich daran.
- Abrufen: Web und App → Einstellungen → Fehler-Logs (eine Textdatei), auf dem Server `signalbox logs`. Am Windows-PC öffnet `signalbox logs` in jedem Terminal die gesammelte Datei (die App legt dafür `signalbox.cmd` in `%LOCALAPPDATA%\Microsoft\WindowsApps` an, `signalbox` allein startet sie); unter Linux `chico-signalbox logs`. `GET /api/fehlerlog` nur entsperrt, nie mit API-Schlüssel. Nichts wird von selbst verschickt. Tests: `tests/fehlerlog.test.js`, `cargo test fehlerlog`.
