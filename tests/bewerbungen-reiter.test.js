// Reiter der Bewerbungen-Seite: Vorgaben, eigene anlegen, umbenennen, löschen, Bewerbungen zuordnen und verschieben.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REITER_ALLE, REITER_OHNE, REITER_MAX, reiterVon, inReiter } from '../web/bewerbungen-modell.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-reiter-'));
process.env.KZ_DATA = tmp;
const { ausfuehren } = await import('../server/aktionen.js');
const { lesen } = await import('../server/store.js');
const { kz } = await import('../kz.js');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const cli = (...args) => { let out; kz(['bewerbung', ...args, '--wer', 'codex', '--json'], (s) => { out = s; }); return JSON.parse(out); };
const datei = () => fs.readFileSync(path.join(tmp, 'bewerbungen.json'), 'utf8');
const VORGABEN = ['Praktikum', 'Ausbildung', 'Minijob'];

test('Vorgaben: vier Reiter mit festen Ids, auch für eine alte Datei ohne Reiter', () => {
  assert.deepEqual(lesen('bewerbungen').daten.reiter.map((r) => r.name), VORGABEN);
  assert.deepEqual(lesen('bewerbungen').daten.reiter.map((r) => r.id), ['r-praktikum', 'r-ausbildung', 'r-minijob']);
  fs.writeFileSync(path.join(tmp, 'bewerbungen.json'), JSON.stringify({ version: 1, eintraege: [{ id: 'b-alt', nr: 1, firma: 'Alte Firma', status: 'Offen' }] }));
  const d = lesen('bewerbungen').daten;
  assert.deepEqual(d.reiter.map((r) => r.name), VORGABEN); // fehlendes Feld kommt aus dem Standard
  assert.equal(reiterVon(d.eintraege[0], d.reiter), ''); // alte Bewerbung: ohne Reiter
  fs.rmSync(path.join(tmp, 'bewerbungen.json'));
});

test('Modell: Auswahl Alle, Ohne Reiter und ein Reiter; gelöschter Reiter zählt als ohne', () => {
  const reiter = [{ id: 'r-a', name: 'A' }];
  const mit = { reiter: 'r-a' }, ohne = {}, tot = { reiter: 'r-weg' };
  assert.deepEqual([mit, ohne, tot].map((e) => inReiter(e, REITER_ALLE, reiter)), [true, true, true]);
  assert.deepEqual([mit, ohne, tot].map((e) => inReiter(e, REITER_OHNE, reiter)), [false, true, true]);
  assert.deepEqual([mit, ohne, tot].map((e) => inReiter(e, 'r-a', reiter)), [true, false, false]);
});

test('Bewerbung mit Reiter anlegen (per Name oder Id) und umhängen; Unbekanntes ändert nichts', () => {
  const a = cli('neu', 'Firma A', '--reiter', 'praktikum'); // Groß-/Kleinschreibung egal
  assert.equal(a.reiter, 'r-praktikum');
  assert.equal(cli('neu', 'Firma B', '--reiter', 'r-ausbildung').reiter, 'r-ausbildung');
  assert.equal(cli('neu', 'Firma C').reiter, ''); // ohne Angabe: ohne Reiter
  assert.equal(cli('update', a.id, '--reiter', 'Minijob').reiter, 'r-minijob');
  assert.equal(cli('update', a.id, '--notiz', 'nur Notiz').reiter, 'r-minijob'); // andere Änderungen lassen den Reiter in Ruhe
  assert.equal(cli('update', a.id, '--reiter', 'ohne').reiter, '');
  const vorher = datei();
  assert.throws(() => cli('update', a.id, '--reiter', 'Gibt es nicht'), /nicht gefunden/);
  assert.throws(() => cli('neu', 'Firma D', '--reiter', 'Gibt es nicht'), /nicht gefunden/);
  assert.equal(datei(), vorher);
});

test('Liste nach Reiter filtern (Name, Id, ohne)', () => {
  const namen = (...args) => cli('liste', ...args).map((e) => e.firma).sort();
  cli('update', cli('liste').find((e) => e.firma === 'Firma A').id, '--reiter', 'Praktikum');
  assert.deepEqual(namen('--reiter', 'Praktikum'), ['Firma A']);
  assert.deepEqual(namen('--reiter', 'r-ausbildung'), ['Firma B']);
  assert.deepEqual(namen('--reiter', 'ohne'), ['Firma C']);
  assert.deepEqual(namen(), ['Firma A', 'Firma B', 'Firma C']);
  assert.equal(cli('liste', '--reiter', 'Ausbildung')[0].reiterName, 'Ausbildung');
  assert.throws(() => cli('liste', '--reiter', 'Gibt es nicht'), /nicht gefunden/);
});

test('Eigene Reiter: anlegen, doppelt und leer abgelehnt, Höchstzahl, umbenennen', () => {
  const neu = cli('reiter', 'neu', 'Ferienjob Sommer');
  assert.match(neu.id, /^r-/);
  assert.equal(lesen('bewerbungen').daten.reiter.at(-1).name, 'Ferienjob Sommer');
  assert.throws(() => cli('reiter', 'neu', 'ferienjob sommer'), /gibt es schon/); // Groß-/Kleinschreibung egal
  assert.throws(() => cli('reiter', 'neu', '  '), /Name des Reiters fehlt/);
  assert.throws(() => cli('reiter', 'neu', 'x'.repeat(61)), /zu lang/);
  assert.equal(cli('reiter', 'umbenennen', neu.id, 'Ferienjob 2027').name, 'Ferienjob 2027');
  assert.equal(cli('reiter', 'umbenennen', 'Ferienjob 2027', 'Ferienjob 2027').name, 'Ferienjob 2027'); // gleicher Name: kein Streit mit sich selbst
  assert.throws(() => cli('reiter', 'umbenennen', neu.id, 'Minijob'), /gibt es schon/);
  assert.deepEqual(cli('reiter', 'liste').map((r) => r.name), [...VORGABEN, 'Ferienjob 2027']);
  const vorher = datei();
  for (let i = lesen('bewerbungen').daten.reiter.length; i < REITER_MAX; i++) ausfuehren('bewerbung.reiter.neu', { name: `Reiter ${i}` }, 'ich');
  assert.throws(() => ausfuehren('bewerbung.reiter.neu', { name: 'Einer zu viel' }, 'ich'), /Höchstens/);
  assert.equal(lesen('bewerbungen').daten.reiter.length, REITER_MAX);
  assert.notEqual(datei(), vorher);
});

test('Verschieben: mehrere auf einmal, alles oder nichts; Reiter löschen behält die Bewerbungen', () => {
  const alle = cli('liste');
  const [a, b, c] = ['Firma A', 'Firma B', 'Firma C'].map((n) => alle.find((e) => e.firma === n).id);
  const r = cli('verschieben', 'Minijob', a, b, c);
  assert.equal(r.anzahl, 3);
  assert.deepEqual(cli('liste', '--reiter', 'Minijob').map((e) => e.firma).sort(), ['Firma A', 'Firma B', 'Firma C']);
  const vorher = datei();
  assert.throws(() => cli('verschieben', 'Minijob', a, 'b-gibtsnicht'), /gibt es nicht/); // alles oder nichts
  assert.throws(() => cli('verschieben', 'Gibt es nicht', a), /nicht gefunden/);
  assert.throws(() => cli('verschieben', 'Minijob'), /Keine Bewerbungen/);
  assert.equal(datei(), vorher);
  assert.equal(cli('verschieben', 'ohne', c).reiter, '');
  // Löschen: der Reiter ist weg, die Bewerbungen bleiben und stehen unter „ohne Reiter“
  const weg = cli('reiter', 'loeschen', 'Minijob');
  assert.equal(weg.verschoben, 2);
  assert.ok(!lesen('bewerbungen').daten.reiter.some((x) => x.name === 'Minijob'));
  assert.deepEqual(cli('liste', '--reiter', 'ohne').map((e) => e.firma).sort(), ['Firma A', 'Firma B', 'Firma C']);
  assert.equal(cli('liste').length, 3);
  assert.throws(() => cli('reiter', 'loeschen', 'Minijob'), /nicht gefunden/);
  assert.ok(lesen('verlauf').daten.eintraege.some((e) => e.wer === 'codex' && e.text.includes('Reiter „Minijob“ gelöscht')));
});
