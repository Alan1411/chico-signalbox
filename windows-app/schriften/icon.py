"""Zeichnet das Icon der Windows-App: ein orangefarbenes Gleisschild mit einem K in Punktmatrix (wie die Tafel in der App).
Ohne Zusatzpakete (nur Python-Standardbibliothek). Aufruf:  python windows-app/schriften/icon.py
Schreibt windows-app/assets/icon.png (256 px, für das Fenster) und icon.ico (16 bis 256 px, für die exe)."""
import pathlib, struct, zlib

ORANGE, DUNKEL = (255, 74, 28), (23, 10, 5)
K = ["X...X", "X..X.", "X.X..", "XX...", "X.X..", "X..X.", "X...X"]
GROSS = 1024  # in dieser Auflösung zeichnen, dann auf die Zielgröße mitteln (glatte Kanten)


def zeichnen():
    rand, radius = 0, 190
    zelle = 100
    breite, hoehe = 5 * zelle, 7 * zelle
    x0, y0 = (GROSS - breite) // 2, (GROSS - hoehe) // 2
    punkte = [(x0 + c * zelle + zelle / 2, y0 + r * zelle + zelle / 2) for r, zeile in enumerate(K) for c, z in enumerate(zeile) if z == "X"]
    pr2 = (zelle * 0.40) ** 2
    px = bytearray(GROSS * GROSS * 4)
    for y in range(GROSS):
        for x in range(GROSS):
            # abgerundetes Quadrat
            dx = max(rand + radius - x, x - (GROSS - 1 - rand - radius), 0)
            dy = max(rand + radius - y, y - (GROSS - 1 - rand - radius), 0)
            if dx * dx + dy * dy > radius * radius:
                continue
            farbe = ORANGE
            gx, gy = (x - x0) // zelle, (y - y0) // zelle
            if 0 <= gx < 5 and 0 <= gy < 7 and K[gy][gx] == "X":
                cx, cy = x0 + gx * zelle + zelle / 2, y0 + gy * zelle + zelle / 2
                if (x - cx) ** 2 + (y - cy) ** 2 <= pr2:
                    farbe = DUNKEL
            i = (y * GROSS + x) * 4
            px[i:i + 4] = bytes((*farbe, 255))
    return px


def verkleinern(px, von, nach):
    f = von // nach
    aus = bytearray(nach * nach * 4)
    for y in range(nach):
        for x in range(nach):
            r = g = b = a = 0
            for yy in range(f):
                for xx in range(f):
                    i = ((y * f + yy) * von + x * f + xx) * 4
                    al = px[i + 3]
                    r += px[i] * al; g += px[i + 1] * al; b += px[i + 2] * al; a += al
            n = f * f
            o = (y * nach + x) * 4
            if a:
                aus[o:o + 4] = bytes((r // a, g // a, b // a, a // n))
    return aus


def png(px, n):
    roh = b"".join(b"\x00" + bytes(px[y * n * 4:(y + 1) * n * 4]) for y in range(n))
    def chunk(typ, daten):
        c = struct.pack(">I", len(daten)) + typ + daten
        return c + struct.pack(">I", zlib.crc32(typ + daten))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(roh, 9)) + chunk(b"IEND", b"")


gross = zeichnen()
groessen = {256: verkleinern(gross, GROSS, 256)}
for n in (64, 32, 16):
    groessen[n] = verkleinern(groessen[256], 256, n) if 256 % n == 0 else None
ziel = pathlib.Path(__file__).resolve().parents[1] / "assets"
(ziel / "icon.png").write_bytes(png(groessen[256], 256))
bilder = [(n, png(groessen[n], n)) for n in (256, 64, 32, 16)]
kopf = struct.pack("<HHH", 0, 1, len(bilder))
offset = 6 + 16 * len(bilder)
eintraege, daten = b"", b""
for n, b in bilder:
    eintraege += struct.pack("<BBBBHHII", 0 if n == 256 else n, 0 if n == 256 else n, 0, 0, 1, 32, len(b), offset + len(daten))
    daten += b
(ziel / "icon.ico").write_bytes(kopf + eintraege + daten)
print("icon.png und icon.ico geschrieben:", ", ".join(f"{n}px" for n, _ in bilder))
