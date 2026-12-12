import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { befehlAnlegen, entfernen, hilfe, info, pruefungen, serverProzesse } from '../scripts/signalbox.js';

test('signalbox findet nur den Server des eigenen Ordners und legt den Befehl an', () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-cli-'));
  const [meiner, fremder, proc] = ['meiner', 'fremder', 'proc'].map((n) => path.join(basis, n));
  fs.mkdirSync(meiner); fs.mkdirSync(fremder);
  for (const [pid, cwd, args] of [['11', meiner, ['node', 'server/index.js']], ['12', fremder, ['node', 'server/index.js']], ['13', meiner, ['bash']]]) {
    fs.mkdirSync(path.join(proc, pid), { recursive: true });
    fs.symlinkSync(cwd, path.join(proc, pid, 'cwd'), 'junction');
    fs.writeFileSync(path.join(proc, pid, 'cmdline'), args.join('\0') + '\0');
  }
  assert.deepEqual(serverProzesse(proc, meiner), [11]);
  assert.match(fs.readFileSync(befehlAnlegen(basis), 'utf8'), /^#!\/bin\/sh\nexec ".+signalbox\.js" "\$@"\n$/);
  fs.rmSync(basis, { recursive: true, force: true });
});

test('uninstall löscht nur den eigenen Ordner und nur den eigenen Befehl', () => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-weg-'));
  const [app, heim, anderes] = ['app', 'heim', 'anderes'].map((n) => path.join(basis, n));
  fs.mkdirSync(path.join(app, 'server'), { recursive: true }); fs.mkdirSync(anderes); fs.mkdirSync(heim);
  assert.throws(() => entfernen(anderes, heim));
  fs.writeFileSync(path.join(app, 'setup.js'), ''); fs.writeFileSync(path.join(app, 'server', 'index.js'), '');
  const befehl = befehlAnlegen(heim); // zeigt auf eine andere Installation: muss bleiben
  entfernen(app, heim);
  assert.ok(!fs.existsSync(app) && fs.existsSync(befehl) && fs.existsSync(anderes));
  fs.rmSync(basis, { recursive: true, force: true });
});

test('help, info und health', async () => {
  for (const b of ['help', 'info', 'health', 'update', 'restart', 'stop', 'logs', 'uninstall']) assert.match(hilfe(), new RegExp(`signalbox ${b} `));
  assert.match(info(), /Version +\d+\.\d+\.\d+/);
  process.env.KZ_PORT = '1'; // dort läuft nichts
  const liste = await pruefungen();
  delete process.env.KZ_PORT;
  assert.ok(liste.some(([art, text]) => art === 'fehler' && text.includes('signalbox restart')));
});
