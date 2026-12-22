import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('Token-Check pro Projekt', { concurrency: false }, () => {
  let tmp, data, kz, sitzungLesen, lesen;
  const aus = [];

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-tokencheck-'));
    data = path.join(tmp, 'data');
    fs.mkdirSync(data, { recursive: true });
    const vorher = process.env.KZ_DATA;
    process.env.KZ_DATA = data;
    try {
      ({ kz, sitzungLesen } = await import('../kz.js'));
      ({ lesen } = await import('../server/store.js'));
    } finally {
      if (vorher === undefined) delete process.env.KZ_DATA; else process.env.KZ_DATA = vorher;
    }
    kz(['projekt', 'neu', 'Deko'], () => {});
  });
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  test('rechnet API-Kosten mit Listenpreis und Zuwachs pro Sitzung', () => {
    // Opus 5.5: 1 Mio. Cache lesen = 0,20 $, 100k Output = 2 $ → 2,20 $
    kz(['tokencheck', 'deko', 'Erster', '--sitzung', 's1', '--modelle', JSON.stringify({ 'claude-opus-5-5': [0, 100000, 0, 1000000] }),
      '--limit5h', '15', '--woche', '78', '--reset5h', '2026-12-20T22:50:00Z', '--json'], (t) => aus.push(JSON.parse(t)));
    assert.equal(aus[0].usd, 2.2);
    assert.equal(aus[0].plusUsd, 2.2);
    assert.equal(aus[0].limit5h, 15);
    assert.equal(aus[0].limitWoche, 78);
    assert.equal(aus[0].reset5h, '2026-12-20T22:50:00.000Z');
    // gleiche Sitzung, mehr Tokens: nur der Zuwachs zählt als „+“
    kz(['tokencheck', 'deko', 'Zweiter', '--sitzung', 's1', '--modelle', JSON.stringify({ 'claude-opus-5-5': [0, 100000, 0, 2000000] }), '--json'], (t) => aus.push(JSON.parse(t)));
    assert.equal(aus[1].usd, 2.4);
    assert.equal(aus[1].plusUsd, 0.2);
    assert.equal(aus[1].plusTokens, 1000000);
    assert.equal(aus[1].limit5h, null);
    const p = lesen('projekte').daten.projekte.find((x) => x.id === 'deko');
    assert.equal(p.tokenchecks.length, 2);
    assert.ok(lesen('verlauf').daten.eintraege.some((v) => v.art === 'tokens' && v.projekt === 'deko'));
  });

  test('zeigt, wie viel Prozent seit dem letzten Check verbraucht wurden', () => {
    const lauf = (...a) => { let c; kz(['tokencheck', 'deko', 'x', '--modelle', '{}', '--json', ...a], (t) => { c = JSON.parse(t); }); return c; };
    // vorher (Test 1): 5h 15 % mit Reset 22:50, Woche 78 %
    const a = lauf('--limit5h', '18', '--reset5h', '2026-12-20T22:50:00Z', '--woche', '80');
    assert.equal(a.plus5h, 3);
    assert.equal(a.plusWoche, 2);
    const b = lauf('--limit5h', '4', '--reset5h', '2026-12-21T03:50:00Z');   // neues 5-Stunden-Fenster
    assert.equal(b.plus5h, 4);
    assert.equal(b.plusWoche, null);
  });

  test('Limit ohne Zahl ist ein Fehler, Modell ohne Preis wird gemeldet', () => {
    assert.throws(() => kz(['tokencheck', 'deko', 'x', '--modelle', '{}', '--limit5h'], () => {}), /Zahl von 0 bis 100/);
    let c;
    kz(['tokencheck', 'deko', 'x', '--sitzung', 's2', '--modelle', JSON.stringify({ 'gpt-9': [1, 1, 0, 0] }), '--json'], (t) => { c = JSON.parse(t); });
    assert.deepEqual(c.ohnePreis, ['gpt-9']);
    assert.equal(c.usd, 0);
  });

  test('unbekanntes Projekt ist ein Fehler', () => {
    assert.throws(() => kz(['tokencheck', 'gibts-nicht', 'x', '--modelle', '{}'], () => {}), /nicht gefunden/);
  });

  test('sitzungLesen zählt Haupt-Datei und Subagenten, jede Nachricht einmal', () => {
    const w = path.join(tmp, 'projects', 'ordner');
    fs.mkdirSync(path.join(w, 'abc', 'subagents'), { recursive: true });
    const zeile = (id, model, u) => JSON.stringify({ type: 'assistant', timestamp: '2026-12-20T10:00:00Z', cwd: 'C:\\x', message: { id, model, usage: u } });
    const u = { input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 3, cache_read_input_tokens: 4 };
    fs.writeFileSync(path.join(w, 'abc.jsonl'), [zeile('m1', 'claude-opus-5-5', u), zeile('m1', 'claude-opus-5-5', u), 'kaputt'].join('\n'));
    fs.writeFileSync(path.join(w, 'abc', 'subagents', 'a.jsonl'), zeile('m2', 'claude-haiku-5-5', u));
    const s = sitzungLesen(undefined, path.join(tmp, 'projects'));
    assert.equal(s.sitzung, 'abc');
    assert.deepEqual(s.modelle, { 'claude-opus-5-5': [1, 2, 3, 4], 'claude-haiku-5-5': [1, 2, 3, 4] });
  });

  test('anfrageLesen zählt nur ab Alans letzter eigener Nachricht, Tool-Ergebnisse zählen nicht als Anfrage', async () => {
    const { anfrageLesen, anfrageText } = await import('../kz.js');
    const a = (id, out) => JSON.stringify({ type: 'assistant', timestamp: '2026-12-21T18:00:00Z', message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 0, output_tokens: out, cache_creation_input_tokens: 0, cache_read_input_tokens: 1000000 } } });
    const u = (content, isMeta) => JSON.stringify({ type: 'user', isMeta, message: { content } });
    const f = path.join(tmp, 'anfrage.jsonl');
    fs.writeFileSync(f, [u('erste Frage'), a('m1', 500), u('zweite Frage'), a('m2', 100),
      u([{ type: 'tool_result', content: 'x' }]), u('Hinweis', true), a('m3', 100)].join('\n'));
    assert.deepEqual(anfrageLesen(f), { 'claude-opus-5-5': [0, 200, 0, 2000000] });
    // 2 Mio. Cache gelesen × $0,20 + 200 Antwort × $20 pro Mio. = $0,40
    assert.match(anfrageText(anfrageLesen(f)), /^Diese Anfrage: \$0\.40 /);
  });

  test('alte Einstellungen bekommen die neuen Standardpreise, eigene Modelle bleiben', () => {
    fs.writeFileSync(path.join(data, 'einstellungen.json'), JSON.stringify({ version: 1,
      preise: { 'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 4, cacheRead: 0.2, waehrung: 'USD' }, 'gpt-6': { input: 1, output: 2, cacheWrite: 0, cacheRead: 0, waehrung: 'USD' } } }));
    const e = lesen('einstellungen').daten;
    assert.equal(e.preise['claude-sonnet-5-5'].cacheRead, 0.1);
    assert.equal(e.preise['claude-fable-5-2'].output, 40);
    assert.equal(e.preise['gpt-6'].input, 1);
  });
});
