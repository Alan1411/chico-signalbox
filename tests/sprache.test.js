// Übersetzung der Oberfläche: web/sprache.js (echter Übersetzer, Browser nur als Attrappe), web/sprachen.json und
// das Zusammenlegen benachbarter Texte in vendor/preact-htm.js (sonst passt kein Eintrag mit {}).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const WEB = path.join(import.meta.dirname, '..', 'web');
const woerter = JSON.parse(fs.readFileSync(path.join(WEB, 'sprachen.json'), 'utf8'));

let sprache = 'en';
globalThis.localStorage = { getItem: () => sprache };
globalThis.document = { documentElement: { nodeType: 0 } };
globalThis.window = { confirm() {}, prompt() {}, alert() {} };
globalThis.MutationObserver = class { observe() {} };
const echtesFetch = globalThis.fetch;
globalThis.fetch = async () => ({ json: async () => woerter });
const { t } = await import('../web/sprache.js');
sprache = 'pl';
const { t: tPl } = await import('../web/sprache.js?pl');
sprache = 'de';
const { t: tDe } = await import('../web/sprache.js?de');
globalThis.fetch = echtesFetch;
const { html } = await import('../vendor/preact-htm.js');

const zahlPlatz = (s) => s.split('{}').length - 1;

test('sprachen.json: jeder Eintrag hat zwei Übersetzungen mit gleich vielen {}', () => {
  for (const [k, v] of Object.entries(woerter)) {
    assert.equal(v.length, 2, k);
    for (const x of v) {
      assert.ok(typeof x === 'string' && x.trim(), `${k}: leer`);
      assert.equal(zahlPlatz(x), zahlPlatz(k), k);
    }
  }
});

test('html: benachbarte Texte werden ein Textstück, Elemente bleiben an ihrem Platz', () => {
  const kinder = (v) => [v.props.children].flat();
  const texte = (v) => kinder(v).filter((x) => x != null);
  assert.deepEqual(texte(html`<b>Wichtigkeit: ${'hoch'}</b>`), ['Wichtigkeit: hoch']);
  assert.deepEqual(texte(html`<b>${3} von ${12} Dateien</b>`), ['3 von 12 Dateien']);
  const mitKind = texte(html`<p>vor <i>x</i> nach ${7}</p>`);
  assert.equal(mitKind.length, 3);
  assert.equal(mitKind[0], 'vor ');
  assert.equal(mitKind[1].type, 'i');
  assert.equal(mitKind[2], ' nach 7');
  // gleicher Platz, egal ob ein Text da ist: sonst verlöre Preact beim Umschalten den Zustand der Nachbarn
  const platz = (an) => kinder(html`<p>a ${an && 'b'}<i>x</i></p>`).findIndex((x) => x?.type === 'i');
  assert.equal(platz(true), platz(false));
});

test('Englisch: die gemeldeten Lücken sind übersetzt', () => {
  for (const [de, en] of [
    ['7 abgeschickt · 3 Eingang bestätigt · 2 beantwortet (29 %) · Ø 13 Tage bis zur Antwort', '7 sent · 3 receipt confirmed · 2 answered (29 %) · avg 13 days to a reply'],
    ['7 abgeschickt · 3 Eingang bestätigt · 2 beantwortet (29 %)', '7 sent · 3 receipt confirmed · 2 answered (29 %)'],
    ['Gesendet vor 16 Tagen · Eingang bestätigt 07.12.', 'Sent 16 days ago · receipt confirmed 07.12.'],
    ['Startseite anpassen', 'Customize home page'],
    ['Cache gelesen', 'Cache read'],
    ['12 % aller Tokens', '12 % of all tokens'],
    ['KI', 'AI'],
    ['Designs einfügen', 'Add designs'],
    ['Designer öffnen', 'Open designer'],
    ['7 offene Aufgaben', `7 ${t('offene Aufgaben')}`],
  ]) assert.equal(t(de), en);
  for (const s of ['Fr', 'So', 'Mo', 'Wichtigkeit: hoch', 'Zertifikat bis 04.03.2027', 'Stand 12:30', 'Ø $0.42 pro Anfrage'])
    assert.notEqual(t(s), s, s);
  // „Links“ ist sonst die Richtung; der Knopf für Freigabe-Links steht deshalb als data-roh in web/seiten/dateien.js
  assert.equal(t('Links'), 'Left');
});

test('Eigene Inhalte, Leerraum und Deutsch bleiben, wie sie sind', () => {
  assert.equal(t('  KI \n'), '  AI \n');
  for (const s of ['Weather Station', '192.168.0.1', '12:30', '', '   ', 'a · b']) assert.equal(t(s), s);
  assert.equal(tDe('Startseite anpassen'), 'Startseite anpassen');
  assert.equal(tPl('Startseite anpassen'), 'Dostosuj stronę główną');
});
