// Meldungen fürs Handy: Eingang erledigt, kz melden, Token-Limits (einmal pro Stufe), höchstens 200.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-meldungen-'));
process.env.KZ_DATA = data;
const { ausfuehren } = await import('../server/aktionen.js');
const { melden, limitsPruefen } = await import('../server/meldungen.js');
const zugriff = await import('../server/meldungen.js'); // zugriffMelden
const meldungen = () => JSON.parse(fs.readFileSync(path.join(data, 'meldungen.json'), 'utf8')).eintraege;
const leeren = () => fs.rmSync(path.join(data, 'meldungen.json'), { force: true });

test('Eingang von einer KI erledigt → Meldung, von dir selbst → keine', () => {
  leeren();
  const e = ausfuehren('eingang.neu', { text: 'Baue etwas Schönes' }, 'ich');
  ausfuehren('eingang.update', { id: e.id, status: 'gelesen' }, 'claude');
  assert.equal(fs.existsSync(path.join(data, 'meldungen.json')), false);
  ausfuehren('eingang.update', { id: e.id, status: 'erledigt', ergebnis: 'Gebaut' }, 'claude');
  const [m] = meldungen();
  assert.equal(m.titel, 'Claude: Eingang erledigt');
  assert.equal(m.text, 'Baue etwas Schönes → Gebaut');
  const e2 = ausfuehren('eingang.neu', { text: 'Selbst gemacht' }, 'ich');
  ausfuehren('eingang.update', { id: e2.id, status: 'erledigt' }, 'ich');
  assert.equal(meldungen().length, 1);
});

test('kz melden schreibt eine Meldung mit Titel', () => {
  leeren();
  const r = spawnSync(process.execPath, ['kz.js', 'melden', 'Brauche deine Entscheidung', '--wer', 'codex'], { cwd: ROOT, env: { ...process.env, KZ_DATA: data }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [m] = meldungen();
  assert.equal(m.titel, 'Codex braucht dich');
  assert.equal(m.text, 'Brauche deine Entscheidung');
});

test('Token-Limits: 80 % und 100 % je einmal, Codex-Limit laut Codex', () => {
  leeren();
  ausfuehren('einstellungen.update', { patch: { limits: { claude: { tag: 1000, woche: null } } } }, 'ich');
  const zeit = new Date(2026, 9, 23, 12);
  const zeile = (n) => ['2026-10-23', 12, 'claude', 'm', 'p', n, 0, 0, 0, 1];
  limitsPruefen({ zeilen: [zeile(500)] }, zeit);
  assert.equal(fs.existsSync(path.join(data, 'meldungen.json')), false);
  limitsPruefen({ zeilen: [zeile(850)] }, zeit);
  limitsPruefen({ zeilen: [zeile(900)] }, zeit); // dieselbe Stufe nicht noch einmal
  assert.deepEqual(meldungen().map((m) => m.titel), ['Claude: Tageslimit 80 %']);
  limitsPruefen({ zeilen: [zeile(1200)], quellen: { codex: { limit: { prozent: 85, reset: 1 } } } }, zeit);
  assert.deepEqual(meldungen().map((m) => m.titel), ['Claude: Tageslimit 80 %', 'Claude: Tageslimit 100 %', 'Codex-Limit 80 %']);
  assert.match(meldungen()[1].text, /1\.200 von 1\.000 Tokens/);
});

test('höchstens 200 Meldungen, die neuesten bleiben', () => {
  leeren();
  for (let i = 0; i < 205; i++) melden({ titel: `M${i}` });
  const l = meldungen();
  assert.equal(l.length, 200);
  assert.equal(l[0].titel, 'M5');
  assert.equal(l.at(-1).titel, 'M204');
});

test('Zugriffs-Alarm: nur mit Anmeldung, mit Pause, Text nennt Gerät und IP, nie mehr', () => {
  const { zugriffMelden } = zugriff;
  leeren();
  // lokal am PC (keine Sitzung): kein Alarm
  assert.equal(zugriffMelden({}, 'Remote-Desktop geöffnet', { ip: '1.2.3.4' }), null);
  assert.equal(fs.existsSync(path.join(data, 'meldungen.json')), false);
  const req = { sitzung: { id: 's-1', name: 'Windows-App (PC-Test)' } };
  assert.ok(zugriffMelden(req, 'Remote-Desktop geöffnet', { schluessel: 'rdp|s-1|pc', pause: 60e3, zusatz: 'Mein PC', ip: '203.0.113.7' }));
  // gleicher Schlüssel innerhalb der Pause: nichts; anderer Schlüssel: Meldung; ohne Pause: immer
  assert.equal(zugriffMelden(req, 'Remote-Desktop geöffnet', { schluessel: 'rdp|s-1|pc', pause: 60e3, ip: '203.0.113.7' }), null);
  assert.ok(zugriffMelden(req, 'Remote-Desktop geöffnet', { schluessel: 'rdp|s-1|vps', pause: 60e3, zusatz: 'Server-Desktop', ip: '203.0.113.7' }));
  assert.ok(zugriffMelden(req, 'Anmeldedaten gelöscht', { ip: '203.0.113.7' }));
  assert.ok(zugriffMelden(req, 'Anmeldedaten gelöscht', { ip: '203.0.113.7' }));
  assert.deepEqual(meldungen().map((m) => [m.titel, m.text, m.art]), [
    ['Remote-Desktop geöffnet', 'Mein PC · Windows-App (PC-Test) · IP 203.0.113.7', 'info'],
    ['Remote-Desktop geöffnet', 'Server-Desktop · Windows-App (PC-Test) · IP 203.0.113.7', 'info'],
    ['Anmeldedaten gelöscht', 'Windows-App (PC-Test) · IP 203.0.113.7', 'info'],
    ['Anmeldedaten gelöscht', 'Windows-App (PC-Test) · IP 203.0.113.7', 'info'],
  ]);
  // Sitzung ohne Namen: „Browser“; ohne IP bleibt der Rest sauber
  assert.equal(zugriffMelden({ sitzung: { id: 's-2' } }, 'Anmeldedaten geöffnet').text, 'Browser');
});

test.after(() => fs.rmSync(data, { recursive: true, force: true }));
