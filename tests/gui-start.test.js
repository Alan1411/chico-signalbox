import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guiStarten } from '../server/gui-start.js';
import { PC_FUNKTIONEN } from '../server/pc-funktionen.js';

function attrappe(t, { sitzung = 0, angemeldet = true, fehler, antwort = { ok: true } } = {}) {
  const cacheOrdner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-gui-'));
  t.after(() => fs.rmSync(cacheOrdner, { recursive: true, force: true }));
  const aufrufe = [], skripte = [];
  return { aufrufe, skripte, cacheOrdner, plattform: 'win32', umgebung: {}, warten: async () => {},
    starten: (...a) => { aufrufe.push(a); return { on() { return this; }, unref() {} }; },
    ausfuehren: async (cmd, args) => {
      aufrufe.push([cmd, args]);
      if (cmd === 'powershell.exe') return JSON.stringify({ sitzung, angemeldet });
      if (args[0] === fehler) throw new Error('Prozessfehler');
      if (args[0] === '/create') {
        assert.ok(args[args.indexOf('/tr') + 1].length <= 261);
        assert.ok(args.includes('/it'));
        assert.equal(args[args.indexOf('/rl') + 1], 'limited');
      }
      if (args[0] === '/run') {
        const datei = path.join(cacheOrdner, fs.readdirSync(cacheOrdner).find((s) => s.endsWith('.ps1')));
        skripte.push(fs.readFileSync(datei, 'utf8'));
        if (antwort) fs.writeFileSync(`${datei}.json`, '\ufeff' + JSON.stringify(antwort));
      }
      return '';
    },
  };
}

test('GUI: normale Sitzung und andere Plattformen starten direkt wie bisher', async (t) => {
  for (const plattform of ['win32', 'linux']) {
    const fake = attrappe(t, { sitzung: 1 });
    await guiStarten('cmd.exe', ['/c', 'code', '.'], { cwd: 'C:\\Projekt', windowsHide: true },
      { ...fake, plattform, umgebung: { SESSIONNAME: 'Console' } });
    assert.deepEqual(fake.aufrufe.at(-1), ['cmd.exe', ['/c', 'code', '.'],
      { detached: true, stdio: 'ignore', windowsHide: true, cwd: 'C:\\Projekt' }]);
    assert.ok(!fake.aufrufe.some(([cmd]) => cmd === 'schtasks.exe'));
  }
});

test('GUI: Sitzung 0 und fehlendes SESSIONNAME nutzen interaktive Einmal-Aufgabe', async (t) => {
  for (const sitzung of [0, 1]) {
    const fake = attrappe(t, { sitzung });
    await guiStarten('explorer.exe', ["C:\\Mein Ordner\\O'Brien & 100% $x\\"], {}, fake);
    assert.deepEqual(fake.aufrufe.filter(([cmd]) => cmd === 'schtasks.exe').map(([, args]) => args[0]), ['/create', '/run', '/delete']);
    assert.match(fake.skripte[0], /O''Brien & 100% \$x/);
    assert.match(fake.skripte[0], /Start-Process -FilePath 'explorer.exe'/);
    assert.deepEqual(fs.readdirSync(fake.cacheOrdner), []);
  }
});

test('GUI: URI, Arbeitsordner, Terminal und Claude bleiben korrekt zitierte Daten', async (t) => {
  for (const [cmd, args, opt] of [
    ['rundll32.exe', ['url.dll,FileProtocolHandler', 'obsidian://open?vault=Mein%20Vault&file=Notiz'], {}],
    ['cmd.exe', ['/c', 'code', '.'], { cwd: "C:\\O'Brien & %PATH%", windowsHide: true }],
    ['wt.exe', ['-d', 'C:\\Mein Ordner', 'cmd', '/k', 'claude'], {}],
    ['cmd.exe', ['/c', 'start', '', 'cmd.exe', '/k', 'claude'], { cwd: 'C:\\Mein Ordner' }],
  ]) {
    const fake = attrappe(t);
    await guiStarten(cmd, args, opt, fake);
    const script = fake.skripte[0];
    assert.ok(script.includes(`-FilePath '${cmd}'`));
    if (opt.cwd) assert.ok(script.includes(`-WorkingDirectory '${opt.cwd.replaceAll("'", "''")}'`));
    if (opt.windowsHide) assert.match(script, /-WindowStyle Hidden/);
    for (const arg of args) if (arg) assert.ok(script.includes(arg.replaceAll("'", "''")));
  }
});

test('GUI: ohne angemeldeten Benutzer keine Aufgabe und klare Fehlermeldung', async (t) => {
  const fake = attrappe(t, { angemeldet: false });
  await assert.rejects(guiStarten('explorer.exe', ['C:\\'], {}, fake), /Niemand am PC angemeldet/);
  assert.equal(fake.aufrufe.length, 1);
});

test('GUI: Scheduler-, Start- und Zeitfehler werden gemeldet und aufgeräumt', async (t) => {
  for (const option of [{ fehler: '/create' }, { fehler: '/run' }, { antwort: { fehler: 'Programm fehlt' } }, { antwort: null }]) {
    const fake = attrappe(t, option);
    await assert.rejects(guiStarten('explorer.exe', ['C:\\'], {}, fake), /Prozessfehler|Programm fehlt|nicht bestätigt/);
    assert.deepEqual(fs.readdirSync(fake.cacheOrdner), []);
    if (option.fehler !== '/create') assert.equal(fake.aufrufe.at(-1)[1][0], '/delete');
  }
});

test('GUI: überlanger Task-Befehl wird vor dem Anlegen abgewiesen', async (t) => {
  const fake = attrappe(t);
  await assert.rejects(guiStarten('explorer.exe', ['C:\\'], {}, { ...fake, cacheOrdner: path.join(fake.cacheOrdner, 'x'.repeat(150)) }), /Cache-Pfad zu lang/);
  assert.ok(!fake.aufrufe.some(([cmd]) => cmd === 'schtasks.exe'));
});

test('Öffnen: ungültige Aufträge werden vor jedem GUI-Start abgewiesen', async () => {
  await assert.rejects(PC_FUNKTIONEN.oeffnen({ wie: 'quatsch', ordner: process.cwd() }), /Unbekannte Art/);
  await assert.rejects(PC_FUNKTIONEN.oeffnen({ wie: 'ordner', ordner: 'gibt-es-nicht' }), /Ordner nicht gefunden/);
  await assert.rejects(PC_FUNKTIONEN.oeffnen({ wie: 'obsidian' }), /Keine Obsidian-Notiz/);
});
