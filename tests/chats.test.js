// Hello-Claude-Chats: Aktionen (neu, weiterschreiben, Antwort, Sperre während Claude antwortet).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-chats-'));
process.env.KZ_DATA = tmp;
const { ausfuehren } = await import('../server/aktionen.js');
const { lesen } = await import('../server/store.js');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('Chat: neu, Antwort mit Sitzung, weiterschreiben, Fehler', () => {
  assert.throws(() => ausfuehren('chat.neu', { text: '  ' }), /Kein Text/);
  assert.throws(() => ausfuehren('chat.neu', { text: 'x'.repeat(4001) }), /zu lang/);
  const c = ausfuehren('chat.neu', { text: 'Hallo Claude' });
  assert.equal(c.status, 'läuft');
  assert.throws(() => ausfuehren('chat.frage', { id: c.id, text: 'noch was' }), /antwortet noch/);

  ausfuehren('chat.antwort', { id: c.id, text: 'Hallo Nutzer', sitzung: '5c431d19-ea49-4ef3-b7a0-d19102376ebd' }, 'claude');
  let d = lesen('chats').daten.eintraege[0];
  assert.equal(d.status, 'fertig');
  assert.equal(d.sitzung, '5c431d19-ea49-4ef3-b7a0-d19102376ebd');
  assert.deepEqual(d.nachrichten.map((n) => n.wer), ['ich', 'claude']);

  ausfuehren('chat.frage', { id: c.id, text: 'Und weiter?' });
  ausfuehren('chat.antwort', { id: c.id, fehler: 'PC nicht verbunden' }, 'claude');
  d = lesen('chats').daten.eintraege[0];
  assert.equal(d.status, 'fehler');
  assert.equal(d.nachrichten.length, 4);
  assert.ok(d.nachrichten[3].fehler);

  ausfuehren('chat.loeschen', { id: c.id });
  assert.equal(lesen('chats').daten.eintraege.length, 0);
});
