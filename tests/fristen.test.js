// Fristen & Abos (Rechenregeln, Aktionen, kz-Befehl) und das Morgen-Briefing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plusMonate, naechsterTermin, fristStand, fristenSortiert, fixkosten, wannText, rhythmusText } from '../web/fristen-modell.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-fristen-'));
process.env.KZ_DATA = tmp;
const { ausfuehren } = await import('../server/aktionen.js');
const { lesen, DATEIEN } = await import('../server/store.js');
const { kz } = await import('../kz.js');
const { briefingBauen, briefingSenden, briefingPruefen } = await import('../server/briefing.js');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const cli = (...args) => { let out; kz(['frist', ...args, '--wer', 'codex', '--json'], (s) => { out = s; }); return JSON.parse(out); };
const text = (s) => s.replace(/ /g, ' ');

test('Rechnen mit Monaten: Tag bleibt, Monatsende wird gekürzt, Schaltjahr und Jahreswechsel', () => {
  assert.equal(plusMonate('2027-01-31', 1), '2027-02-28');
  assert.equal(plusMonate('2028-01-31', 1), '2028-02-29');
  assert.equal(plusMonate('2026-11-15', 2), '2027-01-15');
  assert.equal(plusMonate('2026-12-31', 24), '2028-12-31');
  assert.equal(plusMonate('2026-03-31', 12), '2027-03-31');
});

test('Nächster Termin: wiederkehrende rollen von selbst, immer vom Ursprungsdatum aus', () => {
  const abo = { datum: '2026-01-31', monate: 1 };
  assert.equal(naechsterTermin(abo, '2026-01-31'), '2026-01-31'); // heute zählt noch
  assert.equal(naechsterTermin(abo, '2026-02-01'), '2026-02-28');
  assert.equal(naechsterTermin(abo, '2026-03-01'), '2026-03-31'); // nicht 28.03.: der 31. bleibt der Anker
  assert.equal(naechsterTermin({ datum: '2024-05-13', monate: 24 }, '2026-11-25'), '2028-05-13');
  assert.equal(naechsterTermin({ datum: '2026-01-01', monate: 0 }, '2026-11-25'), '2026-01-01'); // einmalig bleibt stehen
  assert.equal(naechsterTermin({ datum: '2026-12-24', monate: 1 }, '2026-11-25'), '2026-12-24'); // Zukunft bleibt
});

test('Stand: überfällig, bald, später, erledigt; Vorlauf einstellbar; wiederkehrende nie überfällig', () => {
  const heute = '2026-12-10';
  assert.deepEqual(fristStand({ datum: '2026-12-08' }, heute), { datum: '2026-12-08', tage: -2, status: 'ueberfaellig' });
  assert.equal(fristStand({ datum: '2026-12-10' }, heute).status, 'bald'); // heute
  assert.equal(fristStand({ datum: '2026-12-17' }, heute).status, 'bald'); // genau 7 Tage (Standard)
  assert.equal(fristStand({ datum: '2026-12-18' }, heute).status, 'spaeter');
  assert.equal(fristStand({ datum: '2026-12-18', erinnerung: 10 }, heute).status, 'bald');
  assert.equal(fristStand({ datum: '2026-12-11', erinnerung: 0 }, heute).status, 'spaeter');
  assert.equal(fristStand({ datum: '2026-12-08', fertig: true }, heute).status, 'erledigt');
  assert.equal(fristStand({ datum: '2026-11-01', monate: 1 }, heute).status, 'spaeter'); // nächster Termin 01.01.
  assert.equal(fristStand({ datum: '2026-11-12', monate: 1 }, heute).datum, '2026-12-12');
});

test('Sortierung, Fixkosten, Texte', () => {
  const heute = '2026-12-10';
  const liste = [
    { name: 'Später', datum: '2027-06-01' }, { name: 'Erledigt', datum: '2026-12-01', fertig: true },
    { name: 'Bald', datum: '2026-12-12' }, { name: 'Alt', datum: '2026-12-01' },
  ];
  assert.deepEqual(fristenSortiert(liste, heute).map((x) => x.e.name), ['Alt', 'Bald', 'Später', 'Erledigt']);
  const k = fixkosten([
    { monate: 1, betrag: 10 }, { monate: 12, betrag: 120 }, { monate: 3, betrag: 30 },
    { monate: 0, betrag: 99 }, { monate: 1 }, { monate: 1, betrag: 50, fertig: true },
  ]);
  assert.equal(k.proMonat, 30); // 10 + 120/12 + 30/3
  assert.equal(k.proJahr, 360);
  assert.equal(k.anzahl, 3);
  assert.deepEqual([0, 1, 2, 5, -1, -3].map(wannText), ['heute', 'morgen', 'in 2 Tagen', 'in 5 Tagen', 'seit 1 Tag überfällig', 'seit 3 Tagen überfällig']);
  assert.equal(rhythmusText(12), 'Jährlich');
  assert.equal(rhythmusText(undefined), 'Einmalig');
});

test('kz frist: Standard, neu, liste, update, fertig, löschen mit Verlauf und Backup', () => {
  assert.ok(DATEIEN.includes('fristen'));
  assert.deepEqual(lesen('fristen').daten, { version: 1, eintraege: [] });
  assert.deepEqual(cli('liste'), []);
  const a = cli('neu', 'Musterabo', '--datum', '2027-05-13', '--art', 'Abo', '--betrag', '4,99', '--monate', '24', '--erinnerung', '14', '--notiz', '2 Jahre');
  assert.equal(a.name, 'Musterabo');
  assert.equal(a.betrag, 4.99); // Komma geht
  assert.equal(a.monate, 24);
  assert.equal(a.erinnerung, 14);
  assert.equal(a.fertig, false);
  const b = cli('neu', 'TÜV', '--datum', '2026-12-01', '--art', 'Fahrzeug');
  assert.equal(b.monate, 0);
  assert.equal(b.betrag, null);
  assert.equal(cli('liste').length, 2);
  const u = cli('update', b.id, '--datum', '2028-12-01', '--notiz', 'Beta RR 125');
  assert.equal(u.datum, '2028-12-01');
  assert.equal(u.notiz, 'Beta RR 125');
  assert.equal(cli('fertig', b.id).fertig, true);
  assert.equal(cli('liste').length, 1); // erledigte stehen nur mit --alle drin
  assert.equal(cli('liste', '--alle').length, 2);
  assert.equal(cli('update', b.id, '--datum', '2030-12-01').fertig, false); // neues Datum = von vorn
  assert.equal(cli('fertig', b.id).erledigt, new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }));
  assert.equal(cli('offen', b.id).fertig, false);
  assert.throws(() => cli('fertig', a.id), /rollen von selbst/); // Abos werden nicht „erledigt“
  const v = lesen('verlauf').daten.eintraege;
  assert.ok(v.some((e) => e.wer === 'codex' && e.text.includes('Musterabo')));
  assert.ok(fs.readdirSync(path.join(tmp, 'backup')).some((f) => f.startsWith('fristen.')));
  cli('loeschen', a.id);
  cli('loeschen', b.id);
  assert.deepEqual(cli('liste'), []);
  assert.throws(() => cli('update', a.id, '--name', 'x'), /nicht gefunden/);
});

test('Ungültige Angaben verändern die Datei nicht', () => {
  const a = cli('neu', 'Prüfung', '--datum', '2026-12-31');
  const datei = () => fs.readFileSync(path.join(tmp, 'fristen.json'), 'utf8');
  const vorher = datei();
  for (const felder of [{ name: '' }, { datum: '2026-02-30' }, { datum: '31.12.2026' }, { art: 'Quatsch' }, { betrag: 'viel' }, { betrag: -1 }, { monate: 5 }, { erinnerung: 400 }, { erinnerung: 1.5 }]) {
    assert.throws(() => ausfuehren('frist.update', { id: a.id, ...felder }, 'codex'), undefined, JSON.stringify(felder));
    assert.equal(datei(), vorher);
  }
  assert.throws(() => cli('neu', 'Ohne Datum'), /Datum fehlt/);
  assert.throws(() => cli('neu', '', '--datum', '2026-12-31'), /Name fehlt/);
  const e = ausfuehren('frist.update', { id: a.id, erstellt: 'gefälscht', fertig: true, id2: 'x' }, 'codex');
  assert.equal(e.erstellt, a.erstellt); // Systemfelder lassen sich nicht überschreiben
  assert.equal(e.fertig, false);
  cli('loeschen', a.id);
});

// ---------- Morgen-Briefing ----------
const meldungen = () => (fs.existsSync(path.join(tmp, 'meldungen.json')) ? JSON.parse(fs.readFileSync(path.join(tmp, 'meldungen.json'), 'utf8')).eintraege : []);
const leeren = () => { for (const n of ['fristen', 'bewerbungen', 'projekte', 'eingang', 'meldungen']) fs.rmSync(path.join(tmp, `${n}.json`), { force: true }); };

test('Briefing: nichts los → kein Briefing; sonst Termine, Fristen, Aufgaben, Bewerbungen, Eingang', () => {
  leeren();
  assert.equal(briefingBauen('2026-12-10'), null);
  ausfuehren('bewerbung.neu', { firma: 'Muster Werkstatt', status: 'Gespräch', termin: '2026-12-10T10:00' }, 'ich');
  ausfuehren('bewerbung.neu', { firma: 'Nachfass KG', status: 'Offen', gesendet: '2026-11-20', nachfassen: '2026-12-09' }, 'ich');
  ausfuehren('bewerbung.neu', { firma: 'Weit weg', status: 'Gespräch', termin: '2026-12-20T09:00' }, 'ich'); // übermorgen oder später: nicht im Briefing
  ausfuehren('frist.neu', { name: 'Musterabo', datum: '2026-12-13', betrag: 13.99, monate: 1 }, 'ich');
  ausfuehren('frist.neu', { name: 'TÜV', datum: '2026-12-08' }, 'ich');
  ausfuehren('frist.neu', { name: 'Domain', datum: '2027-03-01', monate: 12 }, 'ich'); // noch weit weg
  const p = ausfuehren('projekt.neu', { name: 'Testprojekt' }, 'claude');
  ausfuehren('aufgabe.neu', { projekt: p.id, text: 'Terminal bauen', faellig: '2026-12-09' }, 'claude');
  ausfuehren('aufgabe.neu', { projekt: p.id, text: 'Später', faellig: '2026-12-30' }, 'claude');
  ausfuehren('eingang.neu', { text: 'Eine Idee' }, 'ich');
  const b = briefingBauen('2026-12-10');
  assert.match(b.titel, /^Briefing .*10\.12\./);
  assert.deepEqual(text(b.text).split('\n'), [
    'Termine: Heute 10:00: Muster Werkstatt (Gespräch)',
    'Fristen: TÜV 08.12. (seit 2 Tagen überfällig), Musterabo 13.12. (in 3 Tagen, 13,99 €)',
    'Aufgaben: Terminal bauen (Testprojekt, seit 09.12.)',
    'Bewerbungen: Nachfass KG (nachfassen)',
    '1 neu im Eingang',
  ]);
  // am Tag davor sind die Termine „morgen“, die Fristen noch nicht überfällig
  assert.match(briefingBauen('2026-12-09').text, /Morgen 10:00: Muster Werkstatt/);
});

test('Briefing senden: einmal pro Tag, Testversion immer, Text bis 600 Zeichen', () => {
  leeren();
  assert.equal(briefingSenden({ heute: '2026-12-10' }), null); // nichts los
  assert.equal(meldungen().length, 0);
  assert.equal(briefingSenden({ heute: '2026-12-10', test: true }).text, 'Heute steht nichts an.');
  for (let i = 0; i < 12; i++) ausfuehren('frist.neu', { name: `Lange Frist Nummer ${i} mit langem Namen`, datum: '2026-12-11', betrag: 100 + i }, 'ich');
  const r = briefingSenden({ heute: '2026-12-10' });
  assert.equal(r.gesendet, true);
  assert.equal(briefingSenden({ heute: '2026-12-10' }).gesendet, false); // für heute schon geschickt
  assert.equal(briefingSenden({ heute: '2026-12-11' }).gesendet, true);
  const ms = meldungen();
  assert.equal(ms.length, 3); // Test + zwei Tage
  assert.ok(ms.every((m) => m.text.length <= 600));
  assert.match(ms.at(-1).text, /weitere/); // zu viele Fristen: „+7 weitere“ statt endloser Zeile
});

test('Briefing zur eingestellten Uhrzeit: Fenster, einmal pro Tag, aus', () => {
  leeren();
  ausfuehren('frist.neu', { name: 'Heute fällig', datum: '2026-12-10' }, 'ich');
  const zu = (iso) => new Date(iso); // Dezember: Berlin = UTC + 1
  assert.equal(briefingPruefen(zu('2026-12-10T05:00:00Z')), null); // 06:00, vor 07:30
  assert.equal(meldungen().length, 0);
  const r = briefingPruefen(zu('2026-12-10T06:45:00Z')); // 07:45
  assert.equal(r.gesendet, true);
  assert.equal(briefingPruefen(zu('2026-12-10T07:00:00Z')), null); // gleicher Tag: nichts mehr
  assert.equal(meldungen().length, 1);
  // Uhrzeit ändern, anderer Tag, Server war lange aus (mehr als 6 Stunden nach der Zeit): kein „Morgen“-Briefing mehr
  ausfuehren('einstellungen.update', { patch: { briefing: { uhrzeit: '06:00' } } }, 'ich');
  assert.equal(briefingPruefen(zu('2026-12-11T12:00:00Z')), null); // 13:00 Berlin, 7 Stunden nach 06:00
  assert.equal(briefingPruefen(zu('2026-12-12T05:30:00Z')).gesendet, true); // 06:30, Fenster offen
  // ausgeschaltet
  ausfuehren('einstellungen.update', { patch: { briefing: { aktiv: false } } }, 'ich');
  assert.equal(briefingPruefen(zu('2026-12-13T06:30:00Z')), null);
  assert.deepEqual(lesen('einstellungen').daten.briefing, { aktiv: false, uhrzeit: '06:00' });
});
