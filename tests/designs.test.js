// Design-Dateien: Prüfung, Ableiten, doppelte Namen und Ids, kaputte Dateien, mitgelieferte Designs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { designPruefen, designsEinordnen, mischen, farbenAbleiten, MAX_BYTES, MAX_DATEIEN, SCHRIFT_LISTE } from '../web/design-modell.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'designs');
const eingebaut = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')));
const minimal = (extra = {}) => ({ format: 1, id: 'mein-design', name: { de: 'Mein Design' }, farben: { bg: '#101010', card: '#181818', text: '#eeeeee', accent: '#ff0066' }, ...extra });
const bestandVon = () => eingebaut.map((d) => ({ ...designPruefen(d).design, eingebaut: true }));

test('alle mitgelieferten Designs sind gültig, haben eindeutige Ids und decken Glut und Werkstatt ab', () => {
  const ids = eingebaut.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('glut') && ids.includes('werkstatt'));
  for (const roh of eingebaut) {
    const r = designPruefen(roh);
    assert.ok(r.ok, `${roh.id}: ${r.fehler}`);
    assert.equal(r.design.id, roh.id);
    assert.ok(fs.statSync(path.join(DIR, `${roh.id}.json`)).size < MAX_BYTES);
  }
});

test('Mindestangaben genügen, der Rest wird abgeleitet', () => {
  const r = designPruefen(minimal());
  assert.ok(r.ok, r.fehler);
  const d = r.design;
  assert.equal(d.farben.bg2, '#101010');
  assert.equal(d.farben.card2, mischen('#181818', '#eeeeee', 6));
  assert.equal(d.farben.onAccent, '#ffffff');
  assert.equal(d.effekt.art, 'keiner');
  assert.equal(d.titel.groesseApp, d.titel.groesse - 2);
  assert.equal(farbenAbleiten({ bg: '#000000', card: '#111111', text: '#ffffff', accent: '#ffee00' }, false).onAccent, '#000000');
  assert.equal(mischen('#000000', '#ffffff', 50), '#808080');
});

test('kaputte Angaben werden mit klarem Grund abgelehnt', () => {
  const fehlerFarbe = (bg) => minimal({ farben: { bg, card: '#181818', text: '#eeeeee', accent: '#ff0066' } });
  const faelle = [
    [null, /JSON-Objekt/], [[], /JSON-Objekt/], ['text', /JSON-Objekt/],
    [minimal({ format: 2 }), /format/],
    [minimal({ id: 'Gross' }), /id:/], [minimal({ id: '../x' }), /id:/], [minimal({ id: 'tafel' }), /reserviert/],
    [minimal({ name: undefined }), /name/], [minimal({ name: { de: '<b>x</b>' } }), /name\.de/], [minimal({ name: { xx: 'Nur Klingonisch' } }), /mindestens ein Text/],
    [minimal({ farben: { bg: '#101010' } }), /farben\.card: fehlt/],
    [fehlerFarbe('red'), /farben\.bg/], [fehlerFarbe('url(http://x)'), /farben\.bg/], [fehlerFarbe('#fff'), /farben\.bg/],
    [minimal({ effekt: { art: 'laser' } }), /effekt\.art/], [minimal({ effekt: { glas: 99 } }), /effekt\.glas/],
    [minimal({ titel: { schrift: 'comic-sans' } }), /titel\.schrift/], [minimal({ titel: { groesse: '30' } }), /titel\.groesse/],
    [minimal({ pillen: 'ja' }), /pillen/], [minimal({ bewegung: { kurve: 'x' } }), /bewegung\.kurve/],
  ];
  for (const [roh, muster] of faelle) {
    const r = designPruefen(roh);
    assert.equal(r.ok, false, JSON.stringify(roh));
    assert.match(r.fehler.join(' | '), muster);
  }
});

test('Schriften: Fließtext und Titel aus der Liste, ohne Angabe Geist, fremde abgelehnt', () => {
  assert.equal(designPruefen(minimal()).design.schrift, 'geist');
  const d = designPruefen(minimal({ schrift: 'lora', titel: { schrift: 'bebas' } })).design;
  assert.deepEqual([d.schrift, d.titel.schrift], ['lora', 'bebas']);
  assert.match(designPruefen(minimal({ schrift: 'comic-sans' })).fehler.join(' '), /schrift/);
  assert.match(designPruefen(minimal({ schrift: '"x"; } body { color: red' })).fehler.join(' '), /schrift/);
  // jede Schrift der Liste hat eine Webschrift (schriften.css) oder ist Georgia bzw. eine der alten
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../web/schriften.css'), 'utf8');
  for (const [id, name] of SCHRIFT_LISTE) assert.ok(['geist', 'georgia', 'unbounded', 'geist-mono'].includes(id) || css.includes(`font-family: "${name}"`), `${name} fehlt in schriften.css`);
});

test('unbekannte Felder (auch Code oder Pfade) kommen nicht ins Ergebnis', () => {
  const r = designPruefen(minimal({ skript: 'alert(1)', hintergrund: 'C:\\Windows\\x.png', effekt: { art: 'glut', datei: '../../x', url: 'http://boese' } }));
  assert.ok(r.ok);
  assert.ok(!/alert|Windows|boese|\.\.\//.test(JSON.stringify(r.design)));
});

test('Einordnen: übernommen, umbenannt (Id und Name), gleiche Datei, kaputt', () => {
  const bestand = bestandVon();
  const eigen = (id, name, extra) => ({ name: `${id}.json`, roh: minimal({ id, name: { de: name }, ...extra }) });
  const { neu, bericht } = designsEinordnen([
    eigen('neon', 'Neon'),
    eigen('glut', 'Meine Glut'), // Id eines eingebauten
    eigen('nebel', 'Werkstatt'), // Name eines eingebauten
    { name: 'kaputt.json', roh: { fehler: 'Kein gültiges JSON' } },
    { name: 'leer.json', roh: {} },
  ], bestand);
  assert.equal(neu.length, 3);
  assert.deepEqual(bericht.map((b) => b.art), ['uebernommen', 'umbenannt', 'umbenannt', 'uebersprungen', 'uebersprungen']);
  assert.equal(neu[1].id, 'glut-2');
  assert.match(bericht[1].text, /eingebauten Design/);
  assert.equal(neu[2].name.de, 'Werkstatt (2)');
  assert.equal(bestand.find((d) => d.id === 'glut').name.de, 'Glut');

  const bestand2 = [...bestand, ...neu.map((d) => ({ ...d, eingebaut: false }))];
  const z = designsEinordnen([eigen('neon', 'Neon'), eigen('neon', 'Neon Blau', { farben: { bg: '#000011', card: '#111122', text: '#ffffff', accent: '#00aaff' } })], bestand2);
  assert.deepEqual(z.bericht.map((b) => b.art), ['uebersprungen', 'umbenannt']);
  assert.match(z.bericht[0].text, /schon da/);
  assert.equal(z.neu[0].id, 'neon-2');
});

test('Namen gelten ohne Rücksicht auf Groß-/Kleinschreibung, Ids werden im selben Import nicht doppelt vergeben', () => {
  const { neu } = designsEinordnen([
    { name: 'a.json', roh: minimal({ id: 'blau', name: { de: 'GLUT' } }) },
    { name: 'b.json', roh: minimal({ id: 'blau', name: { de: 'Anders' }, pillen: true }) },
  ], bestandVon());
  assert.equal(neu[0].name.de, 'GLUT (2)');
  assert.deepEqual(neu.map((d) => d.id), ['blau', 'blau-2']);
});

test('Grenze: zu viele Dateien auf einmal', () => {
  const viele = Array.from({ length: MAX_DATEIEN + 3 }, (_, i) => ({ name: `d${i}.json`, roh: minimal({ id: `d-${i}`, name: { de: `Design ${i}` } }) }));
  const { neu, bericht } = designsEinordnen(viele, []);
  assert.equal(neu.length, MAX_DATEIEN);
  assert.equal(bericht.filter((b) => b.art === 'uebersprungen').length, 3);
});

// Server: eingebaute Liste ohne Anmeldung, Import speichert in data/designs, doppelte und kaputte Dateien werden gemeldet
test('Server: Designs importieren, einordnen, löschen', async () => {
  const { spawn } = await import('node:child_process');
  const os = await import('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-designs-'));
  const port = 7800 + Math.floor(Math.random() * 150);
  const root = path.join(DIR, '..');
  const srv = spawn(process.execPath, ['server/index.js'], { cwd: root, stdio: 'ignore',
    env: { ...process.env, KZ_DATA: path.join(tmp, 'data'), KZ_PORT: String(port), KZ_KEIN_SCAN: '1', KZ_CACHE: path.join(tmp, 'c.json'), KZ_HOST: '' } });
  const url = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(url + '/'); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
    const liste = await (await fetch(url + '/designs/index.json')).json();
    assert.ok(liste.designs.some((d) => d.id === 'glut') && liste.designs.some((d) => d.id === 'werkstatt'));
    const post = (p, b) => fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
    const gut = JSON.stringify(minimal({ id: 'neon', name: { de: 'Neon' } }));
    const r = await post('/api/designs/import', { dateien: [
      { name: 'neon.json', text: gut }, { name: 'nochmal.json', text: gut },
      { name: 'glut2.json', text: JSON.stringify(minimal({ id: 'glut', name: { de: 'Eigene Glut' } })) },
      { name: 'kaputt.json', text: '{ nicht json' }, { name: 'riesig.json', zuGross: true },
    ] });
    assert.deepEqual(r.bericht.map((b) => b.art), ['uebernommen', 'uebersprungen', 'umbenannt', 'uebersprungen', 'uebersprungen']);
    assert.deepEqual(r.eigene.map((d) => d.id).sort(), ['glut-2', 'neon']);
    assert.ok(fs.existsSync(path.join(tmp, 'data', 'designs', 'neon.json')));
    assert.equal((await post('/api/designs/loeschen', { id: 'glut' })).fehler?.length > 0, true); // eingebaute bleiben
    assert.equal((await post('/api/designs/loeschen', { id: '../x' })).fehler, 'Ungültige Id');
    assert.deepEqual((await post('/api/designs/loeschen', { id: 'neon' })).eigene.map((d) => d.id), ['glut-2']);
  } finally { srv.kill(); await new Promise((r) => setTimeout(r, 200)); fs.rmSync(tmp, { recursive: true, force: true }); }
});
