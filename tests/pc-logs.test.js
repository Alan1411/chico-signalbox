import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pcPfade } from '../server/tokens/index.js';
import { rtkLesen } from '../server/tokens/rtk.js';

test('Brücke: Standard-Ordner eines anderen Rechners werden durch die eigenen ersetzt', () => {
  const eigener = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-logs-'));
  const p = pcPfade({ claudeLogs: '/home/anderer/.claude/projects', codexLogs: eigener, agyLogs: path.join(eigener, 'gibtsnicht') });
  assert.equal(p.claudeLogs, path.join(os.homedir(), '.claude', 'projects'));
  assert.equal(p.codexLogs, eigener);
  assert.equal(p.agyLogs, path.join(eigener, 'gibtsnicht'));
  fs.rmSync(eigener, { recursive: true });
});

test('rtk: ein sofort geworfener Startfehler wird zur Meldung', async () => {
  const r = await rtkLesen(() => { throw Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' }); });
  assert.equal(r.ok, false);
  assert.equal(r.fehler, 'rtk-Fehler: spawn UNKNOWN');
});
