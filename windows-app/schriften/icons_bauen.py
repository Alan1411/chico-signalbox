# Macht aus den Lucide-Symbolen in web/icons.js Linienzüge für die Windows-App (src/icons.rs), damit beide dieselben Icons zeigen.
# Aufruf im Ordner windows-app: python schriften/icons_bauen.py
# Versteht rect, circle, polyline, line und path (M L H V C S Q A Z, groß und klein). Kurven werden in kurze Strecken zerlegt.
import math, re, pathlib

WURZEL = pathlib.Path(__file__).resolve().parent.parent
NAMEN = ['uebersicht', 'projekte', 'eingang', 'laeufe', 'tokens', 'statistik', 'bewerbung', 'kalender', 'dateien', 'zwischenablage',
         'schloss', 'desktop', 'terminal', 'chat', 'waechter', 'besucher', 'server', 'drucker', 'converter', 'einstellungen']

quelle = (WURZEL.parent / 'web' / 'icons.js').read_text(encoding='utf-8')
P = dict(re.findall(r"^\s+(\w+): '(.*)',?$", quelle, re.M))

def zahl(s): return [float(x) for x in re.findall(r'-?\d*\.?\d+(?:e-?\d+)?', s)]
def attr(tag, n, std=0.0):
    m = re.search(r'\b' + n + r'="([^"]*)"', tag)
    return float(m.group(1)) if m else std

def bogen(p0, rx, ry, phi, gross, sweep, p1, teile):
    # SVG-Bogen (Endpunkt-Form) in Punkte zerlegen
    if rx == 0 or ry == 0: return [p1]
    phi = math.radians(phi); c, s = math.cos(phi), math.sin(phi)
    dx, dy = (p0[0] - p1[0]) / 2, (p0[1] - p1[1]) / 2
    x1, y1 = c * dx + s * dy, -s * dx + c * dy
    rx, ry = abs(rx), abs(ry)
    l = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry)
    if l > 1: rx, ry = rx * math.sqrt(l), ry * math.sqrt(l)
    z = max(0.0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1))
    k = math.sqrt(z) * (-1 if gross == sweep else 1)
    cx1, cy1 = k * rx * y1 / ry, -k * ry * x1 / rx
    cx, cy = c * cx1 - s * cy1 + (p0[0] + p1[0]) / 2, s * cx1 + c * cy1 + (p0[1] + p1[1]) / 2
    def w(ux, uy, vx, vy):
        a = math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a
    t1 = w(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
    dt = w((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
    if not sweep and dt > 0: dt -= 2 * math.pi
    if sweep and dt < 0: dt += 2 * math.pi
    n = max(2, int(abs(dt) / (math.pi / 12)))
    out = []
    for i in range(1, n + 1):
        t = t1 + dt * i / n
        out.append((cx + rx * math.cos(t) * c - ry * math.sin(t) * s, cy + rx * math.cos(t) * s + ry * math.sin(t) * c))
    return out

def kurve(p0, a, b, p1, n=8):
    return [((1-t)**3*p0[0] + 3*(1-t)**2*t*a[0] + 3*(1-t)*t*t*b[0] + t**3*p1[0], (1-t)**3*p0[1] + 3*(1-t)**2*t*a[1] + 3*(1-t)*t*t*b[1] + t**3*p1[1]) for t in (i / n for i in range(1, n + 1))]

def pfad(d):
    zuege, zug, pos, start, letzte_k = [], [], (0.0, 0.0), (0.0, 0.0), None
    for cmd, rest in re.findall(r'([MmLlHhVvCcSsQqAaZz])([^MmLlHhVvCcSsQqAaZz]*)', d):
        z = zahl(rest); rel = cmd.islower(); C = cmd.upper()
        def p(x, y): return (pos[0] + x, pos[1] + y) if rel else (x, y)
        if C == 'Z':
            if zug: zug.append(start)
            pos = start; continue
        if C == 'A':
            # Bogenflags müssen mit Leerzeichen getrennt sein (so in web/icons.js); zusammengezogene Flags versteht das Skript nicht
            for i in range(0, len(z) - 6, 7):
                rx, ry, phi, g, sw, x, y = z[i:i + 7]
                ziel = p(x, y); zug += bogen(pos, rx, ry, phi, int(g), int(sw), ziel, 0); pos = ziel
            continue
        schritt = {'M': 2, 'L': 2, 'H': 1, 'V': 1, 'C': 6, 'S': 4, 'Q': 4}[C]
        for i in range(0, len(z), schritt):
            w = z[i:i + schritt]
            if C == 'M' and i == 0:
                if len(zug) > 1: zuege.append(zug)
                pos = p(*w); start = pos; zug = [pos]; continue
            if C in 'ML': ziel = p(*w); zug.append(ziel)
            elif C == 'H': ziel = (pos[0] + w[0] if rel else w[0], pos[1]); zug.append(ziel)
            elif C == 'V': ziel = (pos[0], pos[1] + w[0] if rel else w[0]); zug.append(ziel)
            elif C == 'C': a, b, ziel = p(w[0], w[1]), p(w[2], w[3]), p(w[4], w[5]); zug += kurve(pos, a, b, ziel); letzte_k = b
            elif C == 'S':
                a = (2 * pos[0] - letzte_k[0], 2 * pos[1] - letzte_k[1]) if letzte_k else pos
                b, ziel = p(w[0], w[1]), p(w[2], w[3]); zug += kurve(pos, a, b, ziel); letzte_k = b
            elif C == 'Q':
                q, ziel = p(w[0], w[1]), p(w[2], w[3])
                zug += kurve(pos, (pos[0] + 2 / 3 * (q[0] - pos[0]), pos[1] + 2 / 3 * (q[1] - pos[1])), (ziel[0] + 2 / 3 * (q[0] - ziel[0]), ziel[1] + 2 / 3 * (q[1] - ziel[1])), ziel)
            pos = ziel
            if C not in 'CS': letzte_k = None
    if len(zug) > 1: zuege.append(zug)
    return zuege

def rechteck(x, y, b, h, r):
    if r <= 0: return [[(x, y), (x + b, y), (x + b, y + h), (x, y + h), (x, y)]]
    r = min(r, b / 2, h / 2)
    return pfad(f'M{x+r} {y}H{x+b-r}A{r} {r} 0 0 1 {x+b} {y+r}V{y+h-r}A{r} {r} 0 0 1 {x+b-r} {y+h}H{x+r}A{r} {r} 0 0 1 {x} {y+h-r}V{y+r}A{r} {r} 0 0 1 {x+r} {y}Z')

def kreis(cx, cy, r):
    n = 24 if r > 2 else 10
    return [[(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n + 1)]]

def symbol(svg):
    zuege = []
    for tag in re.findall(r'<[^>]+>', svg):
        art = re.match(r'<(\w+)', tag).group(1)
        if art == 'path': zuege += pfad(re.search(r'd="([^"]*)"', tag).group(1))
        elif art == 'rect': zuege += rechteck(attr(tag, 'x'), attr(tag, 'y'), attr(tag, 'width'), attr(tag, 'height'), attr(tag, 'rx'))
        elif art == 'circle': zuege += kreis(attr(tag, 'cx'), attr(tag, 'cy'), attr(tag, 'r'))
        elif art == 'line': zuege.append([(attr(tag, 'x1'), attr(tag, 'y1')), (attr(tag, 'x2'), attr(tag, 'y2'))])
        elif art == 'polyline':
            z = zahl(re.search(r'points="([^"]*)"', tag).group(1)); zuege.append(list(zip(z[0::2], z[1::2])))
    return zuege

aus = ['// Erzeugt von schriften/icons_bauen.py aus web/icons.js (Lucide-Stil, 24 × 24). Nicht von Hand ändern.',
       '#[rustfmt::skip]', 'pub const ICONS: &[(&str, &[&[[f32; 2]]])] = &[']
for n in NAMEN:
    zuege = symbol(P[n])
    teile = ', '.join('&[' + ', '.join(f'[{x:.2f}, {y:.2f}]' for x, y in z) + ']' for z in zuege)
    aus.append(f'    ("{n}", &[{teile}]),')
aus.append('];\n')
(WURZEL / 'src' / 'icons.rs').write_text('\n'.join(aus), encoding='utf-8', newline='\n')
print('geschrieben:', len(NAMEN), 'Symbole')
