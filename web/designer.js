// Designer: Design zusammenklicken, in der echten Signalbox ansehen (iframe /?vorschau=1 mit Beispieldaten), als Datei oder auf dem Server speichern.
// Prüfung und Ableitung der Farben kommen aus design-modell.js, damit die Datei beim Einfügen sicher durchgeht.
import { designPruefen, farbenAbleiten, FARBEN, SCHRIFT_LISTE, helligkeit } from './design-modell.js';

const $ = (id) => document.getElementById(id);
const BASIS = ['bg', 'card', 'text', 'accent'];
const EXTRA = [['bg2', 'Leiste'], ['card2', 'Fläche 2'], ['hover', 'Hover'], ['border', 'Rand'], ['border2', 'Rand stark'], ['text2', 'Schrift 2'], ['text3', 'Schrift 3'], ['accent2', 'Signal hell'], ['onAccent', 'Schrift auf Signal']];
const angefasst = new Set(); // feinere Farben, die du selbst gewählt hast (der Rest wird abgeleitet)
const rahmen = $('rahmen'), vorschau = $('vorschau');
const GERAETE = { desktop: [1440, 900], handy: [390, 844] };
let geraet = 'desktop';

// Feinere Farben und Schriftlisten einmal aufbauen (Schriften nach Gruppe, jede Option in ihrer eigenen Schrift)
$('extra').innerHTML = EXTRA.map(([k, n]) => `<div class="reihe"><span>${n}</span><label class="farbe"><code></code><input type="color" id="c-${k}" data-extra="${k}" value="#000000" aria-label="${n}"></label></div>`).join('');
const gruppen = [...new Set(SCHRIFT_LISTE.map((s) => s[2]))];
const schriftOptionen = gruppen.map((g) => `<optgroup label="${g}">${SCHRIFT_LISTE.filter((s) => s[2] === g).map(([id, name, , css]) => `<option value="${id}" style='font-family:${css}'>${name}</option>`).join('')}</optgroup>`).join('');
$('schrift').innerHTML = schriftOptionen;
$('text-schrift').innerHTML = schriftOptionen;
$('schrift').value = 'geist';
$('text-schrift').value = 'geist';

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
    schrift: $('text-schrift').value,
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
  $('text-schrift').value = d.schrift || 'geist';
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

// Datei mit allen Feldern schreiben (eine Datei ist dann auch ohne Ableitung eindeutig)
const vollstaendig = (d) => { const { autor, ...rest } = d; return autor ? { ...rest, autor } : rest; };
let gueltig = null; // letztes gültiges Design, geht an die Vorschau

function senden() {
  if (gueltig) vorschau.contentWindow?.postMessage({ kzDesign: gueltig }, location.origin);
}

function aktualisieren() {
  const roh = lesen();
  const r = designPruefen(roh);
  const voll = farbenAbleiten(roh.farben, roh.hell);
  for (const [k] of EXTRA) if (!angefasst.has(k)) { const el = $(`c-${k}`); if (el) el.value = voll[k]; }
  for (const el of document.querySelectorAll('.farbe')) el.querySelector('code').textContent = el.querySelector('input').value;
  for (const el of document.querySelectorAll('.wert')) {
    const w = Number($(el.dataset.fuer).value);
    el.textContent = el.dataset.fuer === 'abstand' ? (w / 100).toFixed(2) : `${w}${el.dataset.einheit || ''}`;
  }
  const probleme = [];
  if (kontrast(voll.text, voll.bg) < 4.5) probleme.push('Schrift und Hintergrund haben wenig Kontrast (unter 4,5:1). Das ist schwer lesbar.');
  if (kontrast(voll.onAccent, voll.accent) < 3) probleme.push('Die Schrift auf der Signalfarbe ist schlecht zu lesen.');
  if (roh.hell !== helligkeit(voll.bg) > 128) probleme.push(roh.hell ? '„Helles Design“ ist an, der Hintergrund ist aber dunkel.' : 'Der Hintergrund ist hell, „Helles Design“ ist aber aus.');
  $('probleme').innerHTML = probleme.map((p) => `<li>${p}</li>`).join('');
  $('farb-punkt').classList.toggle('an', probleme.length > 0);
  const meldung = $('meldung');
  if (r.ok) {
    meldung.className = ''; meldung.textContent = '';
    $('roh').value = JSON.stringify(vollstaendig(r.design), null, 2) + '\n';
    gueltig = r.design;
    senden();
  } else { meldung.className = 'fehler'; meldung.textContent = r.fehler[0]; $('roh').value = ''; }
  return r;
}

// Vorschau: in voller Gerätegröße rechnen und auf die freie Fläche verkleinern, damit sie aussieht wie im echten Fenster
function einpassen() {
  const [w, h] = GERAETE[geraet];
  const s = Math.min((rahmen.clientWidth - 32) / w, (rahmen.clientHeight - 32) / h, 1);
  vorschau.style.width = `${w}px`;
  vorschau.style.height = `${h}px`;
  vorschau.style.transform = `scale(${s})`;
  vorschau.style.left = `${Math.max(16, (rahmen.clientWidth - w * s) / 2)}px`;
}
new ResizeObserver(einpassen).observe(rahmen);

function druecken(selektor, knopf) {
  for (const b of document.querySelectorAll(selektor)) b.setAttribute('aria-pressed', String(b === knopf));
}
for (const b of document.querySelectorAll('[data-seite]')) b.addEventListener('click', () => {
  druecken('[data-seite]', b);
  vorschau.contentWindow.location.hash = `#${b.dataset.seite}`;
});
for (const b of document.querySelectorAll('[data-geraet]')) b.addEventListener('click', () => {
  druecken('[data-geraet]', b);
  geraet = b.dataset.geraet;
  einpassen();
});
// Die Vorschau meldet sich, sobald sie bereit ist (auch nach einem Neuladen), dann bekommt sie das aktuelle Design
addEventListener('message', (e) => {
  if (e.origin === location.origin && e.source === vorschau.contentWindow && e.data?.kzVorschauBereit) senden();
});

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
  if (e.target.id === 'vorlage') return;
  if (e.target.dataset?.extra) angefasst.add(e.target.dataset.extra);
  if (e.target.id === 'id') idVonHand = true;
  if (e.target.id === 'name' && !idVonHand) $('id').value = slug($('name').value) || 'mein-design';
  aktualisieren();
});
$('ableiten').addEventListener('click', () => { angefasst.clear(); aktualisieren(); });

function melden(text, art = 'ok') { $('meldung').className = art; $('meldung').textContent = text; }

$('laden').addEventListener('click', () => {
  const r = aktualisieren();
  if (!r.ok) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([$('roh').value], { type: 'application/json' }));
  a.download = `${r.design.id}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  melden(`Gespeichert als ${r.design.id}.json`);
});

$('server').addEventListener('click', async () => {
  const r = aktualisieren();
  if (!r.ok) return;
  try {
    const res = await fetch('/api/designs/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dateien: [{ name: `${r.design.id}.json`, text: $('roh').value }] }) });
    if (res.status === 401) return melden('Nicht angemeldet. Speichere die Datei und füge sie in der Signalbox ein.', 'fehler');
    const j = await res.json();
    if (!res.ok || j.fehler) throw new Error(j.fehler || `HTTP ${res.status}`);
    const b = j.bericht[0];
    melden(`${b.art === 'uebernommen' ? 'Auf dem Server gespeichert' : b.art === 'umbenannt' ? 'Gespeichert, umbenannt' : 'Übersprungen'}: ${b.text}`, b.art === 'uebersprungen' ? 'fehler' : 'ok');
  } catch (x) { melden(`Das ging nicht: ${x.message}`, 'fehler'); }
});

aktualisieren();
einpassen();
