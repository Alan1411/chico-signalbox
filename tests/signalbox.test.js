import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { befehlAnlegen, serverProzesse } from '../scripts/signalbox.js';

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
