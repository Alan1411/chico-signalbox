"""Wandelt die WOFF2-Schriften der Web-App (vendor/fonts) in statische TTF-Dateien für die Windows-App um.
egui kann weder WOFF2 noch variable Schriften. Darum: entpacken, auf eine feste Stärke festlegen, als TTF speichern.
Brotli (zum Entpacken von WOFF2) kommt von Node, damit nichts nachinstalliert werden muss. Nur die Latin-Dateien:
Deutsch (ä ö ü ß € „ “) liegt komplett im Latin-Bereich. Aufruf:  python windows-app/schriften/umwandeln.py
Benötigt: Python mit fontTools und Node. Die fertigen TTFs liegen in windows-app/assets und sind eingecheckt."""
import pathlib, subprocess, sys, types

node_brotli = 'process.stdout.write(require("zlib").brotliDecompressSync(require("fs").readFileSync(0)))'
adapter = types.ModuleType('brotli')
adapter.decompress = lambda daten: subprocess.run(['node', '-e', node_brotli], input=daten, capture_output=True, check=True).stdout
sys.modules['brotli'] = adapter

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

wurzel = pathlib.Path(__file__).resolve().parents[2]
quelle = wurzel / 'vendor' / 'fonts'
ziel = wurzel / 'windows-app' / 'assets'
ziel.mkdir(exist_ok=True)

# (Quelldatei, Ausgabe, Stärke)
AUFTRAEGE = [
    ('geist-latin-wght-normal.woff2', 'Geist-Regular.ttf', 400),
    ('geist-latin-wght-normal.woff2', 'Geist-SemiBold.ttf', 600),
    ('geist-mono-latin-wght-normal.woff2', 'GeistMono-Regular.ttf', 400),
    ('geist-mono-latin-wght-normal.woff2', 'GeistMono-SemiBold.ttf', 600),
    ('unbounded-latin-wght-normal.woff2', 'Unbounded-Bold.ttf', 700),
    ('doto-latin-wght-normal.woff2', 'Doto-Bold.ttf', 700),
]
# Schriften der Designs (Liste DESIGN_SCHRIFTEN in src/theme.rs und SCHRIFT_LISTE in web/design-modell.js): je normal und fett
for name, datei in [('Inter', 'inter'), ('Manrope', 'manrope'), ('DMSans', 'dm-sans'), ('SpaceGrotesk', 'space-grotesk'), ('Outfit', 'outfit'),
                    ('Playfair', 'playfair-display'), ('Lora', 'lora'), ('Fraunces', 'fraunces'), ('Syne', 'syne'),
                    ('JetBrainsMono', 'jetbrains-mono'), ('Caveat', 'caveat')]:
    AUFTRAEGE += [(f'{datei}-latin-wght-normal.woff2', f'{name}-Regular.ttf', 400), (f'{datei}-latin-wght-normal.woff2', f'{name}-Fett.ttf', 600)]
AUFTRAEGE.append(('bebas-neue-latin-400-normal.woff2', 'BebasNeue-Regular.ttf', None))  # nicht variabel, nur 400
for datei, aus, staerke in AUFTRAEGE:
    font = TTFont(quelle / datei)
    font.flavor = None
    statisch = font if staerke is None else instantiateVariableFont(font, {'wght': staerke}, inplace=False)
    statisch.save(ziel / aus)
    print(f'{aus}: {(ziel / aus).stat().st_size // 1024} KB')
