import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sichern } from '../scripts/drive-sicherung.js';

const datei = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kz-sich-')), 'lauf.json');
const sitzung = (ergebnis) => ({ sichtbar: () => false, direkt: () => assert.fail('nicht in Sitzung 0 sichern'), datei, takt: 10, frist: 2000,
  starten: async (_cmd, args) => { setTimeout(() => fs.writeFileSync(args[1], JSON.stringify(ergebnis)), 30); } });

test('Laufwerk sichtbar: direkt sichern, nichts starten', async () => {
  const r = await sichern(() => {}, { sichtbar: () => true, direkt: async () => 'direkt', starten: () => assert.fail('kein Start') });
  assert.equal(r, 'direkt');
});

test('Laufwerk unsichtbar: Ergebnis aus der Windows-Sitzung, Fehler stehen im Protokoll', async () => {
  const log = [];
  const r = await sichern((t) => log.push(t), sitzung({ projekte: 2, bundles: 1, fehler: ['kaputt'], sekunden: 1 }));
  assert.equal(r.projekte, 2);
  assert.deepEqual(log, ['Sicherung: kaputt']);
  assert.ok(!fs.existsSync(datei));
});

test('Abbruch oder keine Rückmeldung wird zum Fehler', async () => {
  await assert.rejects(sichern(() => {}, sitzung({ abbruch: 'Y:\\ ist nicht da' })), /nicht da/);
  await assert.rejects(sichern(() => {}, { ...sitzung({}), starten: async () => {}, frist: 50 }), /nicht zurückgemeldet/);
});
