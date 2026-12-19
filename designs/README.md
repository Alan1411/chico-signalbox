# Designs

Jedes Design ist eine Datei `<id>.json`. Die Dateien hier sind die eingebauten Designs. Eigene Designs legst du nicht hier ab, sondern fügst sie über **Einstellungen → Darstellung → Designs einfügen** ein (Web und Windows-App). Der Server prüft die Dateien und speichert sie in `data/designs/`. Danach gelten sie auf allen Geräten.

Eine Design-Datei enthält nur Werte. Es steht kein Code darin, kein Dateipfad und keine Internetadresse. Unbekannte Felder werden ignoriert.

## Mindestens

```json
{
  "format": 1,
  "id": "mein-design",
  "name": { "de": "Mein Design", "en": "My design" },
  "farben": { "bg": "#101010", "card": "#181818", "text": "#eeeeee", "accent": "#ff0066" }
}
```

Die übrigen Farben leitet der Server aus diesen vier ab. Wer mehr Kontrolle will, gibt alle 13 an.

## Alle Felder

| Feld | Werte |
|---|---|
| `format` | `1` |
| `id` | a–z, 0–9, Bindestrich, 2 bis 32 Zeichen. `tafel` ist reserviert |
| `name`, `stichwort` | Text je Sprache (`de`, `en`, `pl`), Name bis 40, Stichwort bis 60 Zeichen |
| `autor` | Text bis 60 Zeichen (freiwillig) |
| `hell` | `true` für ein helles Design |
| `farben` | `bg`, `bg2`, `card`, `card2`, `hover`, `border`, `border2`, `text`, `text2`, `text3`, `accent`, `accent2`, `onAccent`, jeweils `#rrggbb`. Pflicht sind `bg`, `card`, `text`, `accent` |
| `schrift` | Schrift für den Fließtext, Standard `geist`. Erlaubt sind dieselben Ids wie bei `titel.schrift` |
| `titel` | `schrift`: `geist`, `inter`, `manrope`, `dm-sans`, `outfit`, `space-grotesk` (ohne Serifen), `georgia`, `playfair`, `lora`, `fraunces` (mit Serifen), `unbounded`, `syne`, `bebas` (auffällig), `caveat` (Handschrift), `geist-mono`, `jetbrains-mono` (Schreibmaschine). Dazu `groesse` 18–44, `groesseApp` 16–40 (freiwillig), `gewicht` 300–800, `abstand` −0,06–0,1 em, `grossbuchstaben`, `kursiv` (in der Windows-App nur bei Georgia echt kursiv) |
| `ecken` | `klein` 0–16, `normal` 0–16, `gross` 0–24 (Pixel) |
| `pillen` | `true` macht Knöpfe ganz rund |
| `bewegung` | `dauer` 100–1000 ms, `kurve` (`standard`, `sanft`, `expo`, `papier`) |
| `effekt` | `art` (`keiner`, `koernung`, `glut`, `sterne`, `raster`, `winter`, `fusion`), `glas` 0–70, `schnee` |

Dateien dürfen höchstens 16 KB groß sein, pro Import höchstens 50. Wer eine Id oder einen Namen benutzt, den es schon gibt, bekommt eine Nummer angehängt (`glut-2`, „Glut (2)“). Eingebaute Designs werden nie überschrieben.

Die Regeln stehen in `web/design-modell.js` (Web und Server) und `windows-app/src/design_datei.rs` (App). Beide haben dieselben Testfälle (`tests/designs.test.js`, `cargo test design`).
