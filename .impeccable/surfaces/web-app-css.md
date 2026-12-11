---
version: 1
slug: "web-app-css"
primary_target: "web/app.css"
related_targets: []
---

---
version: 1
slug: "web-app-css"
primary_target: "web/app.css"
related_targets: []
---

# Oberfläche: Kommandozentrale (alle Seiten unter web/)

Modus: Operate. Nutzer: der Nutzer allein, PC und iPhone (375 px). Aufgabe: nachsehen, was offen ist; etwas eintragen; etwas am Server tun. Ersetzt das bisherige Aussehen (Navy-Schiefer, Indigo, runde gleich große Karten, IBM Plex): das alte Design ist Gegenbeispiel, nicht Grundlage. Unverändert bleiben Inhalt, Funktion, Texte, Tastenkürzel, Hell/Dunkel-Wahl, KI-Farben als Einstellung.

Entstehung: ohne Entscheidungsseite, weil der Nutzer nicht erreichbar war (er überließ die Neugestaltung Claude). Ordnung der sieben begründeten Kandidaten nach Treffer: 1 Rack-Frontblende mit Patchfeld, 2 Mischpult-Kanalzüge, 3 Spurplan-Stellwerk, 4 Cockpit-Anzeigetafel mit Schutzkappen, 5 Flugsicherungs-Streifenbrett, 6 Bahnhofs-Abfahrtstafel, 7 Logbuch. Gewürfelt: Nr. 6, Seed 3ec3ea67. Herausforderer: botanische Tafelfolge (abgelehnt, Disziplin übernommen: alle Zeilen auf einer gemeinsamen Grundlinie), Emigre-Bitmap (konkurrenzfähig, übernommen: Punktmatrix-Ziffern nur groß und nur für Zahlen), Zoo-Karte (abgelehnt, übernommen: Schalter, dessen Knopf beim Einschalten an die andere Kante wandert), Orientierungslauf-Karte (konkurrenzfähig, übernommen: eine einzige reservierte Signalfarbe für das Aktive), Doujin-Katalog (abgelehnt, übernommen: Erledigtes wird wie von Hand durchgestrichen), Variable-Schrift-Muster (konkurrenzfähig, übernommen: Unbounded als variable Schrift nur für Titel und Wortmarke).

## Direction contract

THESIS: Die Kommandozentrale ist eine Abfahrtstafel. Jede Seite ist eine Tafel, jede Zeile ein Zug (Aufgabe, Projekt, Eingang, Lauf, Datei) mit Zeit, Gleis (wer/wo), Ziel und Hinweis. Verweigert wird die Kachelwand aus gleich großen runden Karten, die Kennzahlen-Kacheln mit großer Zahl und die Indigo-auf-Navy-Dashboardoptik.

OWN-WORLD: Anthrazit (#131517) als Tafelgrund, ein zweites, dunkleres Anthrazit für Seitenleiste und Kopfband, Haarlinien (#2b3035) statt Schatten, Text in kühlem Hellgrau. Genau eine Signalfarbe, das Orange-Rot der Marke (#ff4a1c): nur für Aktives, Ausgewähltes und die eine Hauptaktion; Bernstein (#ffb224) nur als Warnung und für die Tafelziffern. Geist für alles Lesbare, Geist Mono mit tabellarischen Ziffern für Zeiten, Zahlen und Kennungen, Unbounded nur für Seitentitel und Wortmarke. Ecken 3 px, Zustände als eckige Anzeigezellen, Fortschritt als gerasterte LED-Balken, Zeilen mit Haarlinien statt Karten. Hellmodus: kühles Hellgrau-Aushang mit Anthrazit-Schrift.

STORY: der Nutzer öffnet die Tafel am Abend oder am Handy und sieht in einer Sekunde, was offen ist, was läuft und was „Verspätung“ hat. Er glaubt, dass der Server und seine KIs unter Kontrolle sind, und erledigt den nächsten Schritt direkt dort.

FIRST VIEWPORT: Übersicht, ohne Seitenmenü links (der Nutzer wollte den Aufbau frei neu denken). Oben das Kopfband über die ganze Breite: Wortmarke, Suche, Tafeluhr in Punktmatrix, dann die Hauptaktion in Orange-Rot. Darunter die Gleisleiste: alle 13 Seiten als nummerierte Gleisschilder, die aktive leuchtet orange (Beschriftung ab 1560 px für alle, sonst nur für die aktive). Dann die Tafel mit Seitentitel in Unbounded links und dem Gleisnummern-Schild in Punktmatrix rechts, der Messstreifen statt Kacheln, danach Zeilen mit LED-Balken und Statuszelle. Unten die Zugzielzeile (Server, offene Aufgaben, Tastenkürzel). Am Handy: Dock unten mit vier Seiten und „Mehr“ (Blatt mit allen Gleisen), Verbindungs-LED im Kopfband.

FORM: Bahnhofs-Abfahrtstafel, Position 6 von 7 auf Claudes Liste, Seed 3ec3ea67.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Offen

- Hellmodus ist nur durchgesehen, nicht des Nutzers Standard (der Nutzer entscheidet später, ob Hell gewünscht ist).
- Seiten mit viel eigenem Aufbau (Remote-Desktop-Sitzung, Chart.js-Diagramme) erben Farben und Schrift, keine eigene Neugestaltung.
