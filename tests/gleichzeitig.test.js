// Mehrere kz-Prozesse gleichzeitig + Sicherungen: hier steckt das Risiko „App und Claude schreiben gleichzeitig“.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const neuerOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kz-gleich-'));
const kz = (data, ...args) => spawnSync(process.execPath, ['kz.js', ...args], { cwd: ROOT, env: { ...process.env, KZ_DATA: data }, encoding: 'utf8' });
const lesen = (data, n) => JSON.parse(fs.readFileSync(path.join(data, `${n}.json`), 'utf8'));

test('8 Prozesse gleichzeitig verlieren keine Aufgabe', async () => {
  const data = neuerOrdner();
  try {
    assert.equal(kz(data, 'projekt', 'neu', 'Parallel').status, 0);
    const laeufe = Array.from({ length: 8 }, (_, i) => new Promise((ok) => {
      const p = spawn(process.execPath, ['kz.js', 'aufgabe', 'neu', 'parallel', `Aufgabe ${i}`], { cwd: ROOT, env: { ...process.env, KZ_DATA: data } });
      p.on('close', ok);
    }));
    assert.deepEqual(await Promise.all(laeufe), Array(8).fill(0));
    const aufgaben = lesen(data, 'projekte').projekte[0].aufgaben.map((a) => a.text).sort();
    assert.deepEqual(aufgaben, Array.from({ length: 8 }, (_, i) => `Aufgabe ${i}`).sort());
    // 1 × Projekt angelegt + 8 × Aufgabe im Verlauf
    assert.equal(lesen(data, 'verlauf').eintraege.length, 9);
    const rest = fs.readdirSync(data).filter((f) => f.endsWith('.tmp') || f.endsWith('.lock'));
    assert.deepEqual(rest, []);
  } finally { fs.rmSync(data, { recursive: true, force: true }); }
});

test('jede Datei hat version und es bleiben höchstens 20 Sicherungen', () => {
  const data = neuerOrdner();
  try {
    kz(data, 'projekt', 'neu', 'Backup');
    for (let i = 1; i <= 25; i++) assert.equal(kz(data, 'projekt', 'update', 'backup', '--fortschritt', String(i)).status, 0);
    for (const n of ['projekte', 'verlauf']) assert.equal(lesen(data, n).version, 1);
    const sicherungen = fs.readdirSync(path.join(data, 'backup'));
    assert.equal(sicherungen.filter((f) => f.startsWith('projekte.')).length, 20);
    assert.ok(sicherungen.filter((f) => f.startsWith('verlauf.')).length <= 20);
    // die neueste Sicherung ist der Stand vor der letzten Änderung
    const neueste = sicherungen.filter((f) => f.startsWith('projekte.')).sort().at(-1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'backup', neueste), 'utf8')).projekte[0].fortschritt, 24);
  } finally { fs.rmSync(data, { recursive: true, force: true }); }
});

test('kaputte JSON-Datei: Fehler, Datei bleibt unverändert', () => {
  const data = neuerOrdner();
  try {
    fs.writeFileSync(path.join(data, 'projekte.json'), '{ kaputt');
    const r = kz(data, 'projekt', 'neu', 'X');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /kaputt/);
    assert.equal(fs.readFileSync(path.join(data, 'projekte.json'), 'utf8'), '{ kaputt');
  } finally { fs.rmSync(data, { recursive: true, force: true }); }
});

test('falsche Struktur (Liste ist null) gilt als kaputt und wird nicht überschrieben', () => {
  const data = neuerOrdner();
  try {
    fs.writeFileSync(path.join(data, 'projekte.json'), '{"version":1,"projekte":null}');
    const r = kz(data, 'projekt', 'neu', 'X');
    assert.equal(r.status, 1);
    assert.equal(fs.readFileSync(path.join(data, 'projekte.json'), 'utf8'), '{"version":1,"projekte":null}');
  } finally { fs.rmSync(data, { recursive: true, force: true }); }
});
