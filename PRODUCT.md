# Product

<!-- impeccable:product-schema 1 -->

<!-- Entstanden am 23.11.2026 ohne Interview: der Nutzer war nicht erreichbar (er sagte „ich gehe jetzt weg“ und überließ die Neugestaltung Claude). Alles hier stammt aus CLAUDE.md, README, dem Code und des Nutzers Obsidian-Vault. Als [Annahme] markierte Zeilen sind nicht bestätigt. -->

## Platform

web

## Users

Eine einzelne Person, die die App für sich selbst betreibt. Antworten und Oberflächen zeigen den nächsten Schritt zuerst, mit wenig Ablenkung.

## Product Purpose

Die Kommandozentrale ist das gemeinsame Gedächtnis vom Nutzer und seinen KI-Helfern und seine Schaltzentrale für den eigenen Server. Sie zeigt Projekte und Aufgaben, den Eingang (Aufträge an die KIs, auch mit Foto), Ablage und Zwischenablage, den Token-Verbrauch aller KIs, Statistiken, Google Drive, Remote-Desktop auf PC und VPS, Lauf-Monitor, Bewerbungen, Anmeldedaten und ein Terminal auf dem Server. Erfolg: der Nutzer sieht in Sekunden, was offen ist und wie es dem Server geht, und erledigt Kleinkram ohne Umwege. Läuft öffentlich unter https://kz.example.com (Passwort + 2FA) und lokal am PC.

## Positioning

Kein Team-Tool, sondern des Nutzers persönliche Leitstelle mit KIs als Mitarbeitern: Eine Änderung durch Claude, Codex oder Antigravity erscheint live mit Toast „Claude hat … geändert“, jede Änderung hat ein „wer“, alles liegt als lesbares JSON.

## Operating Context

Dunkler Raum am Abend oder Handy unterwegs [Annahme]. Preact + htm ohne Build, `web/` ist ohne Login abrufbar (nichts Serverspezifisches dorthin), Schriften und Bibliotheken müssen lokal unter `vendor/` liegen (Content-Security-Policy `default-src 'self'`, keine Google Fonts). Live-Updates per SSE. Tastenkürzel: Strg+K Suche, Strg+1…0 Seitenwechsel.

## Capabilities and Constraints

13 Seiten: Übersicht, Projekte (+Detail), Eingang, Tokens, Statistiken, Zwischenablage & Ablage, Dateien, Remote-Desktop, Einstellungen, Läufe, Bewerbungen, Anmeldedaten, Terminal. Hell- und Dunkelmodus (`theme: dunkel|hell`, bisher mit Dunkel als Standard). KI-Farben (Claude, Codex, Antigravity, der Nutzer) sind in Diagrammen, Abzeichen und Verlauf überall gleich und per Einstellung überschreibbar (`farben`). Terminal und Remote-Desktop nehmen alle Tasten, die App-Kürzel pausieren dort. Keine npm-Abhängigkeiten, keine Build-Schritte.

## Brand Commitments

Die Marke: Anthrazit, kühles Hellgrau und ein Orange-Rot als Signalfarbe; Schriften Unbounded (variabel), Geist und Geist Mono, lokal als woff2; HUD-Ecken, Boot-Zeilen wie im Terminal, Filmkorn. der Nutzer mag das Portfolio-Aussehen [Annahme aus seinen Wünschen vom 30.09.2026: „clean, viele Animationen“]. Er findet das jetzige Design der Kommandozentrale „nicht so schön“ und will ausdrücklich **kein Standard-KI-Design**.

## Evidence on Hand

Echte Daten in `data/` (Projekte, Aufgaben, Eingang, Verlauf, Tokens), 91 Tests, laufende Instanz auf dem VPS. Keine Kundenaussagen, keine Zahlen für Werbung nötig.

## Product Principles

1. Der nächste Schritt zuerst: was offen ist, steht oben, Nebensächliches tritt zurück.
2. Eine Oberfläche, die des Nutzers Marke trägt und nicht aussieht wie jedes Dashboard.
3. Geheimnisse und Serverdetails nie in öffentliche Dateien (`web/`).
4. Am Handy genauso benutzbar wie am PC.
5. Aktionen mit Folgen (Server stoppen, löschen) sehen anders aus als Nachschlagen.

## Accessibility & Inclusion

Kontrast mindestens WCAG AA, sichtbarer Tastaturfokus, `prefers-reduced-motion` respektieren, Trefferflächen auf dem Handy mindestens 44 px. Ruhige Oberfläche wegen ADHS: wenig gleichzeitige Bewegung, keine blinkenden Elemente ohne Zustandsbedeutung.
