import { describe, test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function envZurueck(name, wert) {
  if (wert === undefined) delete process.env[name];
  else process.env[name] = wert;
}

describe('kz', { concurrency: false }, () => {
  let tmp;
  let data;
  let kz;
  const vorherWer = process.env.KZ_WER;

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-cli-test-'));
    data = path.join(tmp, 'data');

    // store.js legt DATA beim Import fest.
    const vorherData = process.env.KZ_DATA;
    process.env.KZ_DATA = data;
    try {
      ({ kz } = await import('../kz.js'));
    } finally {
      envZurueck('KZ_DATA', vorherData);
    }
  });

  beforeEach(() => {
    fs.rmSync(data, { recursive: true, force: true });
    fs.mkdirSync(data, { recursive: true });
    delete process.env.KZ_WER;
  });

  after(() => {
    envZurueck('KZ_WER', vorherWer);
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  function text(...argv) {
    const ausgaben = [];
    kz(argv, (s) => ausgaben.push(s));
    assert.equal(ausgaben.length, 1);
    assert.equal(typeof ausgaben[0], 'string');
    return ausgaben[0];
  }

  function json(...argv) {
    // Am Ende, damit der Argumentparser keinen Positionswert verschluckt.
    return JSON.parse(text(...argv, '--json'));
  }

  function lesen(name) {
    return JSON.parse(
      fs.readFileSync(path.join(data, `${name}.json`), 'utf8'),
    );
  }

  function projekt(name = 'Testprojekt', ...optionen) {
    return json('projekt', 'neu', name, ...optionen);
  }

  test('zeigt Hilfe ohne Daten anzulegen', () => {
    for (const argv of [
      [],
      ['hilfe'],
      ['--help'],
      ['--hilfe'],
    ]) {
      assert.match(text(...argv), /Kommandozentrale von der Kommandozeile/);
    }
    assert.deepEqual(fs.readdirSync(data), []);
  });

  test('zeigt leere Listen als Text und JSON', () => {
    assert.equal(text('projekt', 'liste'), 'Keine Projekte.');
    assert.deepEqual(json('projekt', 'liste'), []);
    assert.equal(text('eingang', 'liste'), 'Eingang ist leer.');
    assert.deepEqual(json('eingang', 'liste'), []);
  });

  test('legt Projekte mit normalisierten Feldern und eindeutigen IDs an', () => {
    const p = projekt(
      '  Grüße & Spaß  ',
      '--beschreibung', '  Beschreibung  ',
      '--status=laeuft',
      '--prioritaet', 'HOCH',
      '--tags', ' Node, CLI , ',
      '--ordner', String.raw`C:\Meine Projekte\Kommandozentrale`,
      '--obsidian', 'Projekte/Kommandozentrale.md',
    );

    assert.equal(p.id, 'gruesse-spass');
    assert.equal(p.name, 'Grüße & Spaß');
    assert.equal(p.beschreibung, 'Beschreibung');
    assert.equal(p.status, 'läuft');
    assert.equal(p.prioritaet, 'hoch');
    assert.equal(p.fortschritt, 0);
    assert.equal(p.archiviert, false);
    assert.deepEqual(p.tags, ['node', 'cli']);
    assert.deepEqual(p.aufgaben, []);
    assert.equal(p.ordner, String.raw`C:\Meine Projekte\Kommandozentrale`);
    assert.equal(p.obsidian, 'Projekte/Kommandozentrale.md');
    assert.ok(Number.isFinite(Date.parse(p.erstellt)));
    assert.ok(Number.isFinite(Date.parse(p.aktualisiert)));

    const zweites = projekt('Grüße & Spaß');
    assert.equal(zweites.id, 'gruesse-spass-2');
    assert.equal(lesen('projekte').projekte.length, 2);

    const verlauf = lesen('verlauf').eintraege;
    assert.equal(verlauf[0].wer, 'claude');
    assert.equal(verlauf[0].projekt, p.id);
    assert.equal(verlauf[0].art, 'projekt');
  });

  test('aktualisiert Projekte nach Name und verarbeitet Gleichheitszeichen', () => {
    const p = projekt();
    const notizen = 'Zeile 1\nZeile 2 = unverändert';

    const neu = json(
      'projekt', 'update', p.name.toUpperCase(),
      '--name', 'Neuer Name',
      '--status', 'wartet',
      '--fortschritt', '40.6',
      '--naechster=API=a=b',
      '--notizen', notizen,
      '--archiviert', 'true',
      '--wer', 'CODEX',
    );

    assert.equal(neu.id, p.id);
    assert.equal(neu.name, 'Neuer Name');
    assert.equal(neu.status, 'wartet');
    assert.equal(neu.fortschritt, 41);
    assert.equal(neu.naechster, 'API=a=b');
    assert.equal(neu.notizen, notizen);
    assert.equal(neu.archiviert, true);

    const gespeichert = lesen('projekte').projekte[0];
    assert.deepEqual(gespeichert, neu);

    const eintrag = lesen('verlauf').eintraege.at(-1);
    assert.equal(eintrag.wer, 'codex');
    assert.deepEqual(eintrag.daten, { status: 'wartet', fortschritt: 41 });

    const anzahl = lesen('verlauf').eintraege.length;
    json('projekt', 'update', p.id, '--status', 'wartet');
    assert.equal(lesen('verlauf').eintraege.length, anzahl);

    json('projekt', 'update', p.id, '--archiviert=false');
    assert.equal(lesen('projekte').projekte[0].archiviert, false);

    const backups = fs.readdirSync(path.join(data, 'backup'));
    assert.ok(backups.some((name) => name.startsWith('projekte.')));
    assert.ok(
      fs.readdirSync(data).every(
        (name) => !name.endsWith('.tmp') && !name.endsWith('.lock'),
      ),
    );
  });

  test('filtert archivierte Projekte und Status und zeigt nach ID oder Name', () => {
    const aktiv = projekt('Aktives Projekt', '--status', 'läuft');
    const archiv = projekt('Archiv', '--status', 'fertig');
    json('projekt', 'update', archiv.id, '--archiviert=true');

    assert.deepEqual(
      json('projekt', 'liste').map((p) => p.id),
      [aktiv.id],
    );
    assert.equal(json('projekt', 'liste', '--alle').length, 2);
    assert.deepEqual(json('projekt', 'liste', '--status', 'fertig'), []);
    assert.deepEqual(
      json('projekt', 'liste', '--status', 'fertig', '--alle')
        .map((p) => p.id),
      [archiv.id],
    );

    assert.equal(json('projekt', 'zeige', aktiv.id).id, aktiv.id);
    assert.equal(
      json('projekt', 'zeige', 'AKTIVES PROJEKT').id,
      aktiv.id,
    );
    assert.match(text('projekt', 'zeige', aktiv.id), /Aufgaben offen: 0\/0/);
    assert.match(text('projekt', 'zeige', archiv.id), /archiviert/);
  });

  test('legt Aufgaben an, erledigt, öffnet und löscht sie', () => {
    const p = projekt();
    const a = json(
      'aufgabe', 'neu', p.id, '  Tests schreiben  ',
      '--fuer', 'codex',
      '--faellig', '2026-10-25',
    );

    assert.match(a.id, /^a-[0-9a-f]{6}$/);
    assert.equal(a.text, 'Tests schreiben');
    assert.equal(a.wer, 'codex');
    assert.equal(a.faellig, '2026-10-25');
    assert.equal(a.fertig, false);
    assert.equal(a.erledigt, null);

    const anzeige = text('projekt', 'zeige', p.id);
    assert.match(anzeige, /Aufgaben offen: 1\/1/);
    assert.ok(anzeige.includes(a.id));
    assert.ok(anzeige.includes('(codex)'));

    const fertig = json('aufgabe', 'fertig', a.id);
    assert.equal(fertig.fertig, true);
    assert.ok(Number.isFinite(Date.parse(fertig.erledigt)));

    const anzahl = lesen('verlauf').eintraege.length;
    json('aufgabe', 'fertig', a.id);
    assert.equal(lesen('verlauf').eintraege.length, anzahl);
    assert.match(text('projekt', 'zeige', p.id), /Aufgaben offen: 0\/1/);

    const offen = json('aufgabe', 'offen', a.id);
    assert.equal(offen.fertig, false);
    assert.equal(offen.erledigt, null);

    assert.deepEqual(json('aufgabe', 'loeschen', a.id), { ok: true });
    assert.deepEqual(lesen('projekte').projekte[0].aufgaben, []);

    const zweite = json('aufgabe', 'neu', p.id, 'Zweite Aufgabe');
    assert.deepEqual(json('aufgabe', 'löschen', zweite.id), { ok: true });
  });

  test('verarbeitet Eingang einschließlich Ergebnis und Projektzuordnung', () => {
    const p = projekt();
    const e = json(
      'eingang', 'neu', '  Bitte prüfen\nZweite Zeile  ',
      '--art', 'bug',
      '--wichtigkeit', 'hoch',
      '--projekt', p.id,
      '--wer', 'ich',
    );

    assert.equal(e.text, 'Bitte prüfen\nZweite Zeile');
    assert.equal(e.status, 'neu');
    assert.equal(e.art, 'bug');
    assert.equal(e.wichtigkeit, 'hoch');
    assert.equal(e.projekt, p.id);
    assert.equal(e.wer, 'ich');

    const anzahl = lesen('verlauf').eintraege.length;
    const gelesen = json('eingang', 'gelesen', e.id);
    assert.equal(gelesen.status, 'gelesen');
    assert.ok(Number.isFinite(Date.parse(gelesen.bearbeitet)));
    assert.equal(lesen('verlauf').eintraege.length, anzahl);
    assert.equal(json('eingang', 'liste').length, 1);

    const erledigt = json(
      'eingang', 'erledigt', e.id,
      '--projekt', p.id,
      '--ergebnis', '  Geprüft und behoben  ',
    );
    assert.equal(erledigt.status, 'erledigt');
    assert.equal(erledigt.ergebnis, 'Geprüft und behoben');
    assert.equal(erledigt.ergebnisProjekt, p.id);
    assert.deepEqual(json('eingang', 'liste'), []);
    assert.equal(json('eingang', 'liste', '--alle').length, 1);
    assert.equal(lesen('verlauf').eintraege.at(-1).projekt, p.id);

    const zweiter = json('eingang', 'neu', 'Als Aufgabe übernehmen');
    const verschoben = json(
      'eingang', 'verschoben', zweiter.id,
      '--projekt', p.id,
      '--ergebnis', 'Aufgabe angelegt',
    );
    assert.equal(verschoben.status, 'verschoben');
    assert.equal(verschoben.ergebnisProjekt, p.id);
  });

  test('legt Ablage und manuelle Verlaufseinträge an', () => {
    const p = projekt();
    const inhalt = 'echo "Hallo"\nA=B=C';
    const s = json(
      'ablage', 'neu', '  Mein Befehl  ',
      '--inhalt', inhalt,
      '--art', 'befehl',
      '--ordner', 'Eigene Befehle',
      '--tags', 'CLI, Windows',
      '--sprache', 'powershell',
    );

    assert.equal(s.titel, 'Mein Befehl');
    assert.equal(s.inhalt, inhalt);
    assert.equal(s.art, 'befehl');
    assert.equal(s.sprache, 'powershell');
    assert.deepEqual(s.tags, ['cli', 'windows']);
    assert.ok(lesen('ablage').ordner.includes('Eigene Befehle'));
    assert.deepEqual(lesen('ablage').eintraege[0], s);

    const v = json(
      'verlauf', '  Tests vorbereitet  ',
      '--projekt', p.id,
      '--wer', 'antigravity',
    );
    assert.equal(v.text, 'Tests vorbereitet');
    assert.equal(v.projekt, p.id);
    assert.equal(v.wer, 'antigravity');
    assert.equal(v.art, 'notiz');
  });

  test('beachtet KZ_WER und den Vorrang von --wer', () => {
    process.env.KZ_WER = 'CODEX';
    projekt('Aus Umgebung');
    assert.equal(lesen('verlauf').eintraege.at(-1).wer, 'codex');

    projekt('Explizit', '--wer', 'ANTIGRAVITY');
    assert.equal(lesen('verlauf').eintraege.at(-1).wer, 'antigravity');
  });

  test('meldet ungültige Befehle, Werte und fehlende Einträge', () => {
    assert.throws(() => text('unbekannt'), /Unbekannter Befehl/);
    assert.throws(() => text('projekt', 'neu'), /Name fehlt/);
    assert.throws(
      () => text('projekt', 'zeige', 'fehlt'),
      /nicht gefunden/,
    );

    const p = projekt();
    for (const [feld, wert, fehler] of [
      ['status', 'kaputt', /status muss/],
      ['prioritaet', 'extrem', /prioritaet muss/],
      ['fortschritt', '-1', /fortschritt muss/],
      ['fortschritt', '101', /fortschritt muss/],
      ['fortschritt', 'NaN', /fortschritt muss/],
    ]) {
      const vorher = fs.readFileSync(path.join(data, 'projekte.json'), 'utf8');
      const anzahl = lesen('verlauf').eintraege.length;
      assert.throws(
        () => text('projekt', 'update', p.id, `--${feld}`, wert),
        fehler,
      );
      assert.equal(
        fs.readFileSync(path.join(data, 'projekte.json'), 'utf8'),
        vorher,
      );
      assert.equal(lesen('verlauf').eintraege.length, anzahl);
    }

    assert.throws(
      () => text('aufgabe', 'neu', p.id, ' '),
      /Text fehlt/,
    );
    assert.throws(
      () => text('aufgabe', 'fertig', 'a-fehlt'),
      /nicht gefunden/,
    );
    assert.throws(() => text('eingang', 'neu', ' '), /Text fehlt/);
    assert.throws(
      () => text('eingang', 'neu', 'Text', '--art', 'unbekannt'),
      /art muss/,
    );
  });

  test('überschreibt beschädigte Projektdateien nicht', () => {
    const datei = path.join(data, 'projekte.json');
    const kaputt = '{"version":1,"projekte":';
    fs.writeFileSync(datei, kaputt, 'utf8');

    assert.throws(() => projekt(), /projekte\.json ist kaputt/);
    assert.equal(fs.readFileSync(datei, 'utf8'), kaputt);
    assert.equal(fs.existsSync(path.join(data, '.projekte.lock')), false);
    assert.equal(fs.existsSync(path.join(data, 'verlauf.json')), false);
  });
});
