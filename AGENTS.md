# Kommandozentrale 2 – Anleitung für Codex (und Codex/Antigravity)

Lokale Web-App vom Nutzer (http://localhost:4321, Start mit `start.bat`). Sie ist das **gemeinsame Gedächtnis** vom Nutzer und den KIs: Projekte, Aufgaben, Eingang, Ablage, Zwischenablage, Verlauf. Alles liegt als lesbares JSON in `data/`. Die App merkt jede Änderung an diesen Dateien sofort und zeigt sie live an (mit Toast „Codex hat … geändert“).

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

Anhänge (Bilder) liegen unter `data/anhaenge/…` (Pfad steht in der Liste) – mit dem Read-Werkzeug ansehen.

## 2. Am Ende jeder Aufgabe: Projekt aktualisieren

Immer, wenn du an einem Projekt gearbeitet hast:
```bash
node kz.js projekt update <id> --status läuft --fortschritt 60 --naechster "Konkreter nächster Schritt"
node kz.js aufgabe fertig <aufgaben-id>          # erledigte Aufgaben abhaken
node kz.js verlauf "Was gemacht wurde, 1 Satz" --projekt <id>
```
- Projekt-ID unbekannt? `node kz.js projekt liste` (oder `--alle` inkl. archivierte).
- Neues Projekt: `node kz.js projekt neu "Name" --ordner "C:\Pfad" --status idee`.

## 3. Regeln

- **Bevorzugt `kz.js` benutzen**, nicht JSON von Hand bearbeiten. kz.js macht Backup, schreibt atomar, sperrt die Datei (App und CLI können gleichzeitig schreiben) und trägt die Änderung in `verlauf.json` ein.
- **Jede Änderung hat ein „wer“**: `Codex` (Standard in kz.js), `codex`, `antigravity` oder `ich`. Codex/Antigravity rufen kz.js mit `--wer codex` bzw. `--wer antigravity` auf (oder Umgebungsvariable `KZ_WER`).
- Wenn du doch von Hand editierst: gültiges JSON, Feld `version` nicht ändern, danach `node kz.js verlauf "…" --wer Codex` eintragen.
- `data/` ist privat und **nicht in Git** (Zwischenablage!). Nie committen, nie irgendwohin hochladen.
- Datumsanzeige deutsch (TT.MM.JJJJ), gespeichert wird ISO-UTC (`2026-10-19T14:03:00.000Z`). Fälligkeitsdaten von Aufgaben sind ein **lokales** Datum `JJJJ-MM-TT`.

`kz.js` komplett: `node kz.js hilfe`. Unter Windows geht auch `kz …` im Repo-Ordner (über `kz.cmd`).

## 4. Dateien in `data/` (je mit Beispiel)

Gemeinsam: jede Datei hat `"version": 1` (für spätere Umbauten). Vor jedem Schreiben landet eine Kopie in `data/backup/<datei>.<zeit>.json` (die letzten 20 pro Datei bleiben). Fehlt eine Datei, nimmt die App Standardwerte. Ist eine kaputt, zeigt die App einen Fehler und überschreibt sie nicht.

### projekte.json
```json
{ "version": 1, "projekte": [ {
  "id": "kommandozentrale-2", "name": "Kommandozentrale 2",
  "beschreibung": "Lokale Web-App …",
  "status": "läuft",              // idee | läuft | pausiert | wartet | fertig
  "prioritaet": "hoch",           // hoch | mittel | niedrig
  "fortschritt": 40,              // 0–100, die eine Wahrheit für den aktuellen Stand
  "naechster": "Tokens-Seite bauen",
  "tags": ["tool", "node"],
  "ordner": "C:\\Users\\Name\\Documents\\GitHub\\kommandozentrale-v2",
  "obsidian": "Projekte/Kommandozentrale 2.md",   // relativ zum Vault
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
  "anhaenge": ["anhaenge/bild-1a2b3c.png"],   // relativ zu data/
  "ergebnis": "Gebaut und getestet",           // was Codex daraus gemacht hat
  "ergebnisProjekt": "kommandozentrale-2",     // Link-Ziel in der App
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
  "id": "v-5e6f7a", "zeit": "…", "wer": "Codex",   // ich | Codex | codex | antigravity
  "text": "Fortschritt → 40 %", "projekt": "kommandozentrale-2",
  "art": "projekt",                                   // projekt | aufgabe | eingang | ablage | notiz | system
  "daten": { "fortschritt": 40 }                      // optional, für Statistiken
} ] }
```

### einstellungen.json
```json
{ "version": 1,
  "pfade": { "projektordner": ["C:\\Users\\Name\\Documents\\GitHub"], "obsidianVault": "C:\\Users\\Name\\Documents\\Obsidian Vault",
             "claudeLogs": "…\\.Codex\\projects", "codexLogs": "…\\.codex\\sessions", "agyLogs": "…\\.gemini\\antigravity-cli" },
  "limits": { "codex": { "tag": null, "woche": 5000000 } },      // Tokens; Warnung bei 80 % (gelb) und 100 % (rot)
  "preise": { "Codex-opus-5-5": { "input": 4.6, "output": 23, "cacheWrite": 5.75, "cacheRead": 0.46 } },  // Euro pro 1 Mio.
  "zwischenablage": { "aktiv": true, "max": 1000, "ausgeschlosseneApps": ["KeePass.exe", "1Password.exe"] },
  "theme": "dunkel",              // dunkel | hell
  "farben": { "Codex": "#e07a5f" }   // überschreibt die KI-Farben aus web/theme.css
}
```

## 5. Woher die Token-Zahlen kommen (geprüft 19.10.2026)

| KI | Ort | Format / Felder | Besonderheit |
|---|---|---|---|
| Codex | `~/.Codex/projects/*/*.jsonl` | Zeilen mit `type: "assistant"` und `message.usage`: `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`; `message.model`, `message.id`, `cwd`, `timestamp` (UTC) | dieselbe `message.id` steht mehrfach drin → nach `message.id` deduplizieren. Modell `<synthetic>` ignorieren. |
| Codex CLI 0.163 | `~/.codex/sessions/JJJJ/MM/TT/rollout-*.jsonl` | `type: "token_usage_record"`, `payload.usage`: `input_tokens` (enthält Cache!), `cached_input_tokens`, `cache_write_input_tokens`, `output_tokens`, `reasoning_output_tokens` (in output enthalten), `total_tokens`; ID = `payload.response_id` | Modell und `cwd` stehen in der jeweils letzten `turn_context`-Zeile (`payload.model`, `payload.cwd`); `session_meta.payload.cwd` als Ersatz. Ältere Dateien ohne `token_usage_record`: `event_msg` mit `payload.type: "token_count"` → `info.last_token_usage`. `rate_limits.primary.used_percent` = Codex-Limit. |
| Antigravity agy 1.4 | `~/.gemini/antigravity-cli/conversations/<id>.db` (SQLite) | **inoffiziell**: Tabelle `steps`, Spalte `metadata` (Protobuf): Feld 9.2 = Input-Tokens, 9.3 = Output-Tokens, Feld 1.1 = Zeit (Unix-Sekunden). Modellname in `gen_metadata.data` Feld 3.28 (z. B. `gemini-3.8-flash-low`). Ordner aus `history.jsonl` (`conversationId` → `workspace`). | Kein offizielles Format, kann sich mit Updates ändern → in der App als „experimentell“ markiert. Die Funktion „cost-accumulator“ ist in agy aus. |
| rtk | `rtk gain -a -f json` | `daily[]`: `date`, `saved_tokens`, `input_tokens`, `output_tokens` | gesparte Tokens, kein Verbrauch |

Der Einleser steht in `server/tokens/`. Cache: `cache/tokens.json` (Größe + Änderungszeit + Leseposition pro Datei, nur neue Zeilen werden gelesen). Löschen ist ungefährlich.

## 6. Aufbau

```
server/   index.js (HTTP + SSE + File-Watcher), store.js (Lesen/Schreiben), aktionen.js (alle Änderungen),
          router.js (Routen-Registry) + system.js, statistik.js, sicherung.js, zwischenablage.js, tokens/
web/      index.html, app.js, theme.css (Farben!), app.css, seiten/*.js     – Preact + htm, ohne Build
vendor/   Preact/htm, Chart.js, marked, highlight.js (offline)
scripts/  zwischenablage.ps1 (Wächter), verknuepfung.ps1 (Icon + Desktop-Verknüpfung), vault-import.js
start.bat / stop.bat  Server + Wächter starten/stoppen (Server-Log in cache/server.log)
tests/    node --test tests/
kz.js     CLI für alle Änderungen
data/     die JSON-Dateien (nicht in Git)
```
Tests: `npm test` (= `node --test "tests/*.test.js"`). Keine npm-Abhängigkeiten – nur Node ≥ 22.5.
