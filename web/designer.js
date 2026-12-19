// Designer: Design zusammenklicken, Vorschau, als Datei speichern (designs/-Format, siehe designs/README.md).
// Prüfung und Ableitung der Farben kommen aus design-modell.js, damit die Datei beim Einfügen sicher durchgeht.
import { designPruefen, farbenAbleiten, FARBEN, KURVE_CSS, SCHRIFT_CSS, helligkeit } from './design-modell.js';

const $ = (id) => document.getElementById(id);
const BASIS = ['bg', 'card', 'text', 'accent'];
const EXTRA = [['bg2', 'Leiste'], ['card2', 'Fläche 2'], ['hover', 'Hover'], ['border', 'Rand'], ['border2', 'Rand stark'], ['text2', 'Schrift 2'], ['text3', 'Schrift 3'], ['accent2', 'Signal hell'], ['onAccent', 'Schrift auf Signal']];
const angefasst = new Set(); // feinere Farben, die du selbst gewählt hast (der Rest wird abgeleitet)

// Feinere Farben einmal aufbauen
$('extra').innerHTML = EXTRA.map(([k, n]) => `<label>${n} <input type="color" id="c-${k}" data-extra="${k}" value="#000000"></label>`).join('');

const slug = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
let idVonHand = false;

function lesen() {
  const farben = {};
  for (const k of BASIS) farben[k] = $(`c-${k}`).value;
  for (const k of angefasst) farben[k] = $(`c-${k}`).value;
  const o = {
    format: 1,
    id: $('id').value.trim(),
    name: { de: $('name').value.trim() },
    hell: $('hell').checked,
    farben,
    titel: { schrift: $('schrift').value, groesse: Number($('groesse').value), gewicht: Number($('gewicht').value), abstand: Number($('abstand').value) / 100, grossbuchstaben: $('gross').checked, kursiv: $('kursiv').checked },
    ecken: { klein: Number($('e-klein').value), normal: Number($('e-normal').value), gross: Number($('e-gross').value) },
    pillen: $('pillen').checked,
    bewegung: { dauer: Number($('dauer').value), kurve: $('kurve').value },
    effekt: { art: $('effekt').value, glas: Number($('glas').value), schnee: $('schnee').checked },
  };
  const autor = $('autor').value.trim();
  if (autor) o.autor = autor;
  return o;
}

function schreiben(d) {
  $('name').value = d.name.de || Object.values(d.name)[0] || '';
  $('id').value = d.id;
  $('autor').value = d.autor || '';
  $('hell').checked = d.hell;
  angefasst.clear();
  for (const k of FARBEN) { const el = $(`c-${k}`); if (el) el.value = d.farben[k]; }
  for (const [k] of EXTRA) angefasst.add(k); // eine Vorlage bringt alle Farben mit
  $('schrift').value = d.titel.schrift; $('groesse').value = d.titel.groesse; $('gewicht').value = d.titel.gewicht;
  $('abstand').value = Math.round(d.titel.abstand * 100); $('gross').checked = d.titel.grossbuchstaben; $('kursiv').checked = d.titel.kursiv;
  $('e-klein').value = d.ecken.klein; $('e-normal').value = d.ecken.normal; $('e-gross').value = d.ecken.gross; $('pillen').checked = d.pillen;
  $('dauer').value = d.bewegung.dauer; $('kurve').value = d.bewegung.kurve;
  $('effekt').value = d.effekt.art; $('glas').value = d.effekt.glas; $('schnee').checked = d.effekt.schnee;
}

function kontrast(a, b) {
  const l = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const [x, y] = [l(a), l(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function aktualisieren() {
  const roh = lesen();
  const r = designPruefen(roh);
  const meldung = $('meldung');
  const probleme = [];
  // vollständige Farben für die Vorschau (auch wenn die Eingabe gerade ungültig ist)
  const voll = farbenAbleiten(roh.farben, roh.hell);
  for (const [k] of EXTRA) if (!angefasst.has(k)) { const el = $(`c-${k}`); if (el) el.value = voll[k]; }
  const f = { ...voll };
  const v = $('vorschau').style;
  const setz = (k, w) => v.setProperty(`--v-${k}`, w);
  [['bg', f.bg], ['card', f.card], ['card-2', f.card2], ['hover', f.hover], ['border', f.border], ['border-2', f.border2], ['text', f.text], ['text-2', f.text2], ['text-3', f.text3], ['accent', f.accent], ['accent-2', f.accent2], ['on-accent', f.onAccent],
    ['r-sm', `${roh.ecken.klein}px`], ['r', `${roh.ecken.normal}px`], ['r-lg', `${roh.ecken.gross}px`], ['knopf', roh.pillen ? '999px' : `${roh.ecken.klein}px`],
    ['display', SCHRIFT_CSS[roh.titel.schrift] || '"Unbounded", "Geist", system-ui, sans-serif'], ['titel-groesse', `${roh.titel.groesse}px`], ['titel-gewicht', String(roh.titel.gewicht)],
    ['titel-abstand', `${roh.titel.abstand}em`], ['titel-stil', roh.titel.kursiv ? 'italic' : 'normal'], ['titel-gross', roh.titel.grossbuchstaben ? 'uppercase' : 'none'],
  ].forEach(([k, w]) => setz(k, w));
  v.transition = `all ${roh.bewegung.dauer}ms ${KURVE_CSS[roh.bewegung.kurve]}`;
  if (kontrast(f.text, f.bg) < 4.5) probleme.push('Schrift und Hintergrund haben wenig Kontrast (unter 4,5:1). Das ist schwer lesbar.');
  if (kontrast(f.onAccent, f.accent) < 3) probleme.push('Die Schrift auf der Signalfarbe ist schlecht zu lesen.');
  if (roh.hell !== helligkeit(f.bg) > 128) probleme.push(roh.hell ? 'Du hast „Helles Design“ gewählt, der Hintergrund ist aber dunkel.' : 'Der Hintergrund ist hell, „Helles Design“ ist aber nicht gewählt.');
  $('probleme').innerHTML = probleme.map((p) => `<li>${p}</li>`).join('');
  if (r.ok) { meldung.className = 'ok'; meldung.textContent = 'Das Design ist gültig.'; $('roh').value = JSON.stringify(vollstaendig(r.design), null, 2) + '\n'; }
  else { meldung.className = 'fehler'; meldung.textContent = r.fehler[0]; $('roh').value = ''; }
  return r;
}

// Datei mit allen Feldern schreiben (eine Datei ist dann auch ohne Ableitung eindeutig)
const vollstaendig = (d) => { const { autor, ...rest } = d; return autor ? { ...rest, autor } : rest; };

// Vorlagen aus den eingebauten Designs
let vorlagen = [];
fetch('/designs/index.json').then((r) => r.json()).then((j) => {
  vorlagen = j.designs || [];
  $('vorlage').innerHTML += vorlagen.map((d) => `<option value="${d.id}">${d.name.de || d.id}</option>`).join('');
}).catch(() => {});

$('vorlage').addEventListener('change', (e) => {
  const d = vorlagen.find((x) => x.id === e.target.value);
  if (!d) return;
  schreiben(d);
  $('name').value = `${d.name.de} 2`;
  $('autor').value = '';
  $('id').value = slug(`${d.id}-2`);
  idVonHand = false;
  aktualisieren();
});

document.addEventListener('input', (e) => {
  if (e.target.dataset?.extra) angefasst.add(e.target.dataset.extra);
  if (e.target.id === 'id') idVonHand = true;
  if (e.target.id === 'name' && !idVonHand) $('id').value = slug($('name').value) || 'mein-design';
  aktualisieren();
});
$('ableiten').addEventListener('click', () => { angefasst.clear(); aktualisieren(); });

$('laden').addEventListener('click', () => {
  const r = aktualisieren();
  if (!r.ok) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([$('roh').value], { type: 'application/json' }));
  a.download = `${r.design.id}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  $('meldung').textContent = `Gespeichert als ${r.design.id}.json. Jetzt in der Signalbox mit „Designs einfügen“ laden.`;
});

$('server').addEventListener('click', async () => {
  const r = aktualisieren();
  if (!r.ok) return;
  try {
    const res = await fetch('/api/designs/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dateien: [{ name: `${r.design.id}.json`, text: $('roh').value }] }) });
    if (res.status === 401) { $('meldung').className = 'fehler'; $('meldung').textContent = 'Du bist nicht angemeldet. Speichere die Datei und füge sie in der Signalbox ein.'; return; }
    const j = await res.json();
    if (!res.ok || j.fehler) throw new Error(j.fehler || `HTTP ${res.status}`);
    const b = j.bericht[0];
    $('meldung').className = b.art === 'uebersprungen' ? 'fehler' : 'ok';
    $('meldung').textContent = `${b.art === 'uebernommen' ? 'Auf dem Server gespeichert' : b.art === 'umbenannt' ? 'Gespeichert, umbenannt' : 'Übersprungen'}: ${b.text}`;
  } catch (x) { $('meldung').className = 'fehler'; $('meldung').textContent = `Das ging nicht: ${x.message}`; }
});

aktualisieren();
