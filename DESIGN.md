---
name: Kommandozentrale
description: Die Kommandozentrale als Bahnhofs-Abfahrtstafel. Anthrazit, kühles Hellgrau, ein Orange-Rot als einziges Signal.
colors:
  signal-orange: "#ff4a1c"
  signal-orange-hover: "#ff6a3d"
  on-signal: "#170a05"
  focus-glow: "#ff8a62"
  board-anthracite: "#131517"
  board-deep: "#0d0f10"
  panel: "#181b1e"
  panel-raised: "#1f2327"
  hover-fill: "#272c31"
  hairline: "#2a2f34"
  hairline-strong: "#3b4248"
  text: "#e7e9eb"
  text-secondary: "#a4aab0"
  text-tertiary: "#868d94"
  amber-display: "#ffb224"
  ok-green: "#4cc38a"
  danger-rose: "#f2556f"
  paper-grey: "#e9ebee"
  paper-deep: "#dcdfe3"
  paper-panel: "#f6f7f8"
  paper-text: "#15181b"
  signal-orange-paper: "#c93a10"
  ki-claude: "#d2926b"
  ki-codex: "#4fd1b0"
  ki-antigravity: "#5ea8ff"
  ki-ich: "#c79bf0"
  ki-rtk: "#d6c35c"
  status-idee: "#8a9198"
  status-laeuft: "#4cc38a"
  status-pausiert: "#ffb224"
  status-wartet: "#a591f2"
  status-fertig: "#5cb0e6"
typography:
  display:
    fontFamily: "Unbounded, Geist, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  matrix:
    fontFamily: "Doto, Tafel Einheit, Geist Mono, monospace"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "0.03em"
  wordmark:
    fontFamily: "Unbounded, Geist, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.01em"
  plate:
    fontFamily: "Doto, Tafel Einheit, Geist Mono, monospace"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1
  body:
    fontFamily: "Geist, Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  title:
    fontFamily: "Geist, Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.3
  label:
    fontFamily: "Geist Mono, Cascadia Mono, Consolas, monospace"
    fontSize: "11.5px"
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: "0.02em"
rounded:
  xs: "2px"
  sm: "3px"
  md: "4px"
  lg: "6px"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "24px"
  s6: "32px"
components:
  button:
    backgroundColor: "{colors.panel-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: "5px 12px"
    height: "32px"
  button-hover:
    backgroundColor: "{colors.hover-fill}"
  button-primary:
    backgroundColor: "{colors.signal-orange}"
    textColor: "{colors.on-signal}"
    rounded: "{rounded.sm}"
    padding: "5px 12px"
    height: "32px"
  button-primary-hover:
    backgroundColor: "{colors.signal-orange-hover}"
  input:
    backgroundColor: "{colors.board-deep}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: "6px 10px"
    height: "32px"
  card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "16px"
  card-header-band:
    backgroundColor: "{colors.board-deep}"
    height: "42px"
  strip-cell:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    padding: "12px 16px"
  badge:
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.sm}"
    padding: "1px 7px"
    typography: "{typography.label}"
  gleis:
    backgroundColor: "{colors.board-deep}"
    textColor: "{colors.text-secondary}"
    padding: "0 10px"
    height: "44px"
  gleis-active:
    backgroundColor: "{colors.signal-orange}"
    textColor: "{colors.on-signal}"
  gleis-number:
    textColor: "{colors.text-tertiary}"
    rounded: "{rounded.sm}"
    size: "20px"
  platform-plate:
    backgroundColor: "{colors.board-deep}"
    textColor: "{colors.amber-display}"
    rounded: "{rounded.sm}"
    typography: "{typography.plate}"
    padding: "7px 10px 5px"
  header-band:
    backgroundColor: "{colors.board-deep}"
    height: "56px"
    padding: "0 24px"
  status-line:
    backgroundColor: "{colors.board-deep}"
    textColor: "{colors.text-secondary}"
    typography: "{typography.label}"
    height: "28px"
  dock-cell:
    backgroundColor: "{colors.board-deep}"
    textColor: "{colors.text-secondary}"
    height: "56px"
  dock-cell-active:
    backgroundColor: "{colors.signal-orange}"
    textColor: "{colors.on-signal}"
  clock:
    backgroundColor: "{colors.board-anthracite}"
    textColor: "{colors.amber-display}"
    rounded: "{rounded.sm}"
    typography: "{typography.matrix}"
---

# Design System: Kommandozentrale

## Overview

**Creative North Star: "Die Abfahrtstafel"**

Die Kommandozentrale ist ein persönliches Leitstand-Werkzeug und liest sich wie die Anzeige in einer Bahnhofshalle: dunkles Anthrazit, Haarlinien statt Kästen, Zustände als eckige Anzeigezellen, Ziffern in Punktmatrix. Alles ist dicht, tabellarisch und auf schnelles Ablesen gebaut. Es gibt genau ein Signal (Orange-Rot) für Aktives, Ausgewähltes und die Hauptaktion; Bernstein gehört den Tafelziffern (Uhr, Zeiten) und der Warnung.

Der Hellmodus ("hell", `:root[data-theme="hell"]`) ist derselbe Aushang auf kühlem Hellgrau: Anthrazit als Schrift, das Signal-Orange dunkler (Kontrast), alle Status- und KI-Farben auf dunklere Töne gezogen. Dunkel ist der Standard.

Gebaut weicht die Welt in drei Punkten vom Vertrag ab, und der Bau gilt: Projekte ist eine Tafel aus Haarlinien-Zeilen mit festen Spalten (Karten nur noch im Kanban); Uhr und Messstreifen-Zahlen sind Doto-Punktmatrix; Fortschrittsbalken sind neutrale, gerasterte LED-Balken (Farbe lebt nur in Statuszellen); Priorität "mittel" ist neutral.

**Key Characteristics:**
- Flach, tonal geschichtet, Haarlinien tragen die Struktur
- Eckig (3 bis 6px), keine Pillen, keine Verläufe
- Ein Signal-Orange, selten; Bernstein nur für Tafelziffern und Warnung
- Punktmatrix für große Zahlen, Geist Mono für Zustände, Unbounded nur für Titel und Wortmarke
- Eine feste Farbe pro KI, überall gleich

## Colors

Anthrazit-Tafel, kühles Grau, ein heißes Signal; Statusfarben sind Daten, keine Dekoration.

### Primary
- **Signal-Orange** (#ff4a1c, hell #c93a10): Hauptaktion, aktive Auswahl, aktives Gleisschild (gefüllt), aktive Dock-Zelle, Fokus der Eingabefelder, Zähler-Plakette, Textmarkierung (38% Mischung). Hover #ff6a3d; Text darauf #170a05 (hell: weiß). Fokusring #ff8a62.

### Secondary
- **Tafel-Bernstein** (#ffb224, hell #8f5500): Uhr, Zeitspalten in Listen, Warn-Kacheln und Hinweisboxen.

### Neutral
- **Anthrazit** (#131517, hell #e9ebee): Seitengrund.
- **Tiefes Anthrazit** (#0d0f10, hell #dcdfe3): Kopfband, Gleisleiste, Zugzielzeile, Dock, Kartentitelstreifen, Eingabefelder, Kanban-Spalten.
- **Tafelfläche** (#181b1e, hell #f6f7f8): Karten, Messzellen, Dialoge.
- **Erhöhte Fläche** (#1f2327) und **Hover-Fläche** (#272c31): Knöpfe, Hover auf Gleisschild und Statuszelle, "Mehr"-Kacheln.
- **Haarlinie** (#2a2f34) und **Haarlinie stark** (#3b4248): Trennlinien, Eingabe- und Knopfränder.
- **Text** #e7e9eb, **Text 2** #a4aab0, **Text 3** #868d94 (hell #15181b / #444b53 / #5d656e).
- Zustände: OK #4cc38a, Gefahr #f2556f.

### Named Rules
**The One Signal Rule.** Orange-Rot markiert nur Aktives (die eine aktive Seite als gefülltes Gleisschild oder Dock-Zelle), Ausgewähltes, Hauptaktion und Fokus. Links sind Text mit Unterstreichung und zeigen Orange erst beim Hover.
**The Status Cell Rule.** Farbe lebt nur in Statuszellen und Abzeichen (Idee #8a9198, läuft #4cc38a, pausiert #ffb224, wartet #a591f2, fertig #5cb0e6; Priorität nur "hoch" #f2556f, "mittel" und "niedrig" neutral). Fortschrittsbalken bleiben neutral.
**The One Colour Per AI Rule.** Claude #d2926b, Codex #4fd1b0, Antigravity #5ea8ff, der Nutzer #c79bf0, RTK #d6c35c: in Diagrammen, Abzeichen, Verlauf und Toasts identisch, bewusst gedämpft, damit Orange allein Aktives meint.

## Typography

**Display Font:** Unbounded (mit Geist, system-ui)
**Body Font:** Geist (mit Segoe UI Variable Text, Segoe UI)
**Label/Mono Font:** Geist Mono (mit Cascadia Mono, Consolas)
**Matrix Font:** Doto (Ziffern), mit "Tafel Einheit" (Geist Mono, size-adjust 68%) für Buchstaben und Punkt

**Character:** Geist ist ruhiger Fließtext, Geist Mono liefert die Zellen und Zeiten, Unbounded ist die breite Beschriftung der Tafel, Doto die Punktmatrix der Anzeige. Alle Schriften liegen lokal in vendor/fonts. Geist und Geist Mono sind die eigenen Portfolio-Schriften des Nutzers (example.com), bewusst gesetzt.

### Hierarchy
- **Display** (600, 20px, 1.15, -0.01em): Seitentitel in der Titelzeile (mobil 16px); Wortmarke 700 12px (mobil 11.5px). Dialog-Überschriften und Karten bleiben in Geist.
- **Plate** (Doto 700, 24px, 1; mobil 18px): Gleisnummern-Schild rechts in der Titelzeile, Bernstein.
- **Matrix** (700, 26px, 1.15, +0.03em): Zahlen im Messstreifen. Uhr 700 20px, +0.05em, Bernstein. Einheiten ("Mio.", "Tsd.") setzt Tafel Einheit klein dahinter, weil Doto den Punkt wie ein Plus zeichnet.
- **Title** (600, 13px, 1.3): Kartentitel; Dialogtitel 600 14px; Projektname 600 14.5px.
- **Body** (400, 14px, 1.5), tabular-nums global; Nebentext 12 bis 13px in Text 2 oder 3; Detail-Überschriften 14.5 bis 16px, Formularfelder am Handy 16px (verhindert iOS-Zoom).
- **Label** (500, 11.5px, +0.02em, Geist Mono): Abzeichen und Zugzielzeile; Tags, Gleisnummern, Kürzel 11px; Zeiten 500 12px; Code 12.5px.

**Gebaute Größenleiter (px):** 10 (Zähler am Dock), 11, 11.5, 12, 12.5, 13, 14, 14.5, 15, 16, 18, 20, 22, 24, 26. Jede Stufe hat eine feste Rolle oben; neue Größen nur, wenn keine Stufe passt.

### Named Rules
**The Matrix Digits Rule.** Doto gilt nur für Ziffern und Rechenzeichen (Unicode-Range), nur für große Zahlen und die Uhr. Buchstaben nie in Doto.
**The Mono Cell Rule.** Zustände, Zeiten und Zahlenspalten stehen in Geist Mono, rechtsbündig bei Zahlen.

## Layout

Vertikaler Bahnhof ohne Seitenleiste: Spalte über volle Höhe (100dvh) aus Kopfband (56px, 24px Rand), Gleisleiste (44px), scrollendem Inhalt und Zugzielzeile (28px). Das Kopfband trägt Wortmarke, Suchknopf (bis 420px), Doto-Uhr (rechts) und die Hauptaktion. Der Inhalt beginnt mit der Titelzeile: Unbounded-Titel links, Gleisnummern-Schild rechts; Inhalt hat 24px Rand (mobil 12px) und 16px Abstand zwischen Blöcken. Spacing-Skala 4/8/12/16/24/32px.

Die Gleisleiste hat 13 nummerierte Gleisschilder und scrollt waagerecht ohne Leiste. Standard: Nummer und Symbol, nur das aktive Schild zeigt zusätzlich den Namen. Ab 1560px tragen alle Nummer und Name (Symbol nur am aktiven), ab 1900px zusätzlich Symbole; unter 1100px entfallen die Nummernfelder. Strg+1 bis 9 und 0 springen auf Gleis 1 bis 10.

Breakpoints: 1900 und 1560 (Beschriftung der Gleise), 1180 (Projektzeilen stapeln), 1100 (Nummern weg), 900 (Handy-Schale), 600 (eine Spalte, Uhr weg, Titel 16px). Bis 900px ersetzen ein Dock (vier Seiten plus "Mehr", Zellen 56px, Safe-Area-Abstand) die Gleisleiste und eine Verbindungs-LED im Kopfband die Zugzielzeile; "Mehr" öffnet ein Blatt von unten (volle Breite, max. 85vh) mit allen Gleisen als Kacheln (Raster ab 140px, 48px hoch).

Raster mit auto-fit: zwei Spalten ab 420px, drei ab 300px. Der Messstreifen ist eine Leiste aus Zellen (min. 160px) mit 1px-Haarlinien als Fuge. Projekte: Zeilen mit festen Spalten (Name und Status, nächster Schritt, Fortschritt 190px, Priorität und Stand). Kanban: fünf Spalten ab 220px, horizontal scrollbar. Formulare: auto-fit ab 220px. Terminal: Shell plus 360px Befehlsliste, unter 900px untereinander.

## Elevation & Depth

Flach und tonal: Tiefe entsteht durch Flächenstufen (deep, Grund, Karte, erhöht, Hover) und Haarlinien. Nur schwebende Ebenen (Toast, Dialog, Palette) tragen einen weichen Schatten (`0 10px 28px rgba(0,0,0,.5)`, hell `rgba(15,20,25,.18)`) über einem Schleier (rgba(6,7,8,.66)).

### Named Rules
**The Hairline Rule.** Struktur kommt aus 1px-Linien (#2a2f34) und Flächenwechsel, nicht aus Schatten. Karten, Zeilen und Zellen haben keinen.

## Shapes

Eckig und technisch: Radius 3px für Knöpfe, Eingaben, Abzeichen, Gleisnummern, Schilder; 4px für Karten und Tafeln; 6px nur für Dialoge und das obere Blatt von "Mehr"; 2px für Balken, Heatmap-Zellen und Punkte. Gleisschilder selbst sind rechteckig, durch 1px-Haarlinien getrennt. Statuspunkte und KI-Punkte sind kleine Quadrate (6 bis 8px, Radius 1 bis 2px), keine Kreise. Kartentitel liegen in einem bündigen, dunkleren Streifen (42px) mit Haarlinie darunter.

## Components

### Buttons
- **Shape:** 3px, Mindesthöhe 32px, Padding 5px 12px, 1px Rand #3b4248.
- **Default:** erhöhte Fläche #1f2327, Text 500; Hover Hover-Fläche und Rand Text 3.
- **Primary:** Signal-Orange, Text #170a05, 600; Hover #ff6a3d; deaktiviert neutral.
- **Variants:** klein (26px), gefahr (Hover-Rand und Text rot), aktiv (Orange-Rand und -Text), Icon-Knopf 30px ohne Rand, Gruppe mit aktivem Orange-Segment.

### Inputs / Fields
- Tiefes Anthrazit, 1px Rand #3b4248, 3px, 32px hoch. Fokus: Rand Orange plus 1px Orange-Ring. Caret orange. Label 12px in Text 2 über dem Feld.

### Cards / Containers
- Tafelfläche, 1px Haarlinie, 4px, Padding 16px, dunkler Titelstreifen. Keine Schatten.

### Measuring strip
- Zellen mit Haarlinien-Fuge; Titel 12px, Wert in Doto 26px, Unterzeile 12px. Warn-Zelle mit 9% Bernstein-Tönung und Bernstein-Wert, Rot-Zelle mit 10% Rosé.

### Badges
- Eckige Anzeigezelle in Geist Mono 11.5px; Farbe aus `--f`: 45% Rand, 13% Fläche, Text in der Farbe. Variante mit quadratischem Punkt.

### Progress bar
- 10px hoch, 1px Rand, 2px, gerasterte LED-Segmente (4px an, 2px Lücke) in neutralem Text bei 82%.

### Navigation (Gleisleiste)
- Leiste in tiefem Anthrazit, 44px hoch, Schilder durch Haarlinien getrennt, Text 2. Jedes Schild trägt ein Nummernfeld (20px, Geist Mono 11px, 1px Rand, 3px). Hover erhöhte Fläche. Aktiv: gefüllt Signal-Orange, Text #170a05, 600, Nummernfeld mit halbem Rand, Name sichtbar. Zähler als orange Plakette (aktiv invertiert). Beschriftung nach Breite siehe Layout.

### Platform-number plate
- Doto 24px Bernstein in 1px-Rahmen (#3b4248), tiefes Anthrazit, rechts in der Titelzeile; zeigt die Gleisnummer der Seite, dieselbe wie im aktiven Schild.

### Status line (Zugzielzeile)
- 28px, Geist Mono 11.5px, Text 2, Zellen durch Haarlinien getrennt: Server-LED (7px Quadrat, grün, bei Ausfall rot), offene Aufgaben, "neu im Eingang" als Link, rechts Tastenkürzel mit `?`. Anklickbare Zellen erhalten Hover-Fläche.

### Mobile dock and "Mehr" sheet
- Dock am unteren Rand: vier Seiten plus "Mehr", Zellen mindestens 56px, Symbol über Beschriftung (Geist 11px), Haarlinien als Fuge, aktive Zelle gefüllt orange; "Mehr" ist aktiv, wenn die aktuelle Seite nicht im Dock liegt. Das Blatt listet alle Gleise als Kacheln (48px, Nummernfeld 22px, aktive orange). Verbindungs-LED im Kopfband: 8px Quadrat, Radius 2px, grün oder rot.

### Project board
- Hairline-Zeilen auf Tafelfläche, Hover erhöhte Fläche, Fortschritt neutral, Status als Zelle. Kanban-Karten behalten Kartenform und Greif-Cursor.

### Clock
- Bernstein Doto 20px in 1px-Haarlinienrahmen, Grundfarbe Anthrazit, rechts im Kopfband; unter 600px ausgeblendet.

### Table and list
- Tabelle: Kopf 12px Text 2 mit starker Haarlinie und sticky, Zeilen mit Haarlinie, Hover-Fläche. Liste: Zeit links in fester 88px-Spalte, bernsteinfarben, Mono.

### Motion
- 150ms `cubic-bezier(.2,.7,.2,1)` für Farb- und Rand-Wechsel; Toast gleitet 8px ein (180ms); Skeleton-Schimmer. Bei `prefers-reduced-motion` ist alles aus.

## Do's and Don'ts

### Do:
- **Do** Orange (#ff4a1c) nur für Aktives, Auswahl, Hauptaktion und Fokus nutzen.
- **Do** Zahlen groß in Doto, Zustände und Zeiten in Geist Mono setzen.
- **Do** Struktur mit 1px-Haarlinien und Flächenstufen bauen; Zeilen statt Karten, wenn Daten Spalten haben.
- **Do** neue Farben für KI und Status aus den vorhandenen Variablen nehmen und im Hellmodus gegenprüfen.
- **Do** Radien bei 2/3/4/6px halten, Punkte als kleine Quadrate.
- **Do** neue Seiten als nummeriertes Gleis anlegen: Nummernfeld, Schild, Titelzeile mit Gleisnummern-Schild; das aktive Schild ist die einzige gefüllte Orange-Fläche der Leiste.

### Don't:
- **Don't** Fortschritt oder Priorität "mittel" einfärben; Farbe trägt nur die Statuszelle und "hoch".
- **Don't** Doto für Buchstaben oder Fließtext verwenden; Unbounded nur für Titel und Wortmarke.
- **Don't** Schatten, Verläufe oder Pillen-Formen auf Karten, Zeilen und Abzeichen legen.
- **Don't** Links orange einfärben; sie sind unterstrichener Text.
- **Don't** eine Seitenleiste zurückbringen oder zweite Navigation neben Gleisleiste und Dock setzen.
- **Don't** Schriften von außen laden; alles kommt aus vendor/fonts.
