// Startseite selbst zusammenstellen (web/startseite-modell.js); dieselben Fälle prüft windows-app/src/seiten/uebersicht.rs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startseite, STANDARD, KACHELN, ausgeblendet, verschieben, ausblenden, einblenden } from '../web/startseite-modell.js';

test('ohne Einstellung gilt der Standard, Kaputtes auch', () => {
  assert.deepEqual(startseite(undefined), STANDARD);
  assert.deepEqual(startseite('kaputt'), STANDARD);
  assert.deepEqual(startseite({ anders: 1 }), STANDARD);
});

test('nur bekannte Ids, jede einmal, Karten nicht bei den Kacheln', () => {
  const s = startseite({ kacheln: ['x', 'eingang', 'eingang', 'gerade'], links: ['gerade'], rechts: ['gerade', 'aenderungen'] });
  assert.deepEqual(s, { kacheln: ['eingang'], links: ['gerade'], rechts: ['aenderungen'] });
  assert.deepEqual(startseite({ kacheln: [] }), { kacheln: [], links: [], rechts: [] }); // alles aus bleibt aus
});

test('nur Projekte, keine Tokens: ausblenden, verschieben, wieder einblenden', () => {
  let s = { ...structuredClone(STANDARD), kacheln: KACHELN.map((k) => k[0]) };
  for (const id of ['tokens-heute', 'tokens-woche', 'rtk', 'tokens7']) s = ausblenden(s, id);
  assert.deepEqual(s.kacheln, ['aufgaben', 'projekte', 'eingang']);
  assert.deepEqual(ausgeblendet(s), ['tokens-heute', 'tokens-woche', 'rtk', 'tokens7']);
  s = verschieben(s, 'projekte', -1);
  assert.deepEqual(s.kacheln, ['projekte', 'aufgaben', 'eingang']);
  assert.deepEqual(verschieben(s, 'projekte', -1).kacheln, s.kacheln); // am Rand bleibt alles
  // „Gerade dran“ tauscht über die Spaltengrenze mit der nächsten Karte darunter, nie mit einer breiten
  s = verschieben(s, 'gerade', 1);
  assert.deepEqual([s.links, s.rechts], [['eingabe', 'stunden'], ['gerade', 'aenderungen']]);
  assert.deepEqual(verschieben(s, 'stunden', -1), s);
  s = einblenden(ausblenden(s, 'aenderungen'), 'tokens7'); // Karten landen in der kürzeren Spalte
  assert.deepEqual(s.rechts, ['gerade', 'tokens7']);
  s = einblenden(s, 'rtk');
  assert.equal(s.kacheln.at(-1), 'rtk');
  assert.deepEqual(startseite(s), s); // was gespeichert wird, liest sich unverändert zurück
  assert.equal(STANDARD.links.length, 3); // die Vorgabe bleibt unberührt
});
