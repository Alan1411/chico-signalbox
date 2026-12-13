import { test } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const installer = path.resolve('npx/install.js');

test('npx: lädt per Git, reicht Optionen an setup.js weiter und lässt fremde Ordner in Ruhe', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-npx-'));
  const quelle = path.join(tmp, 'quelle');
  fs.mkdirSync(quelle);
  fs.writeFileSync(path.join(quelle, 'setup.js'), "require('fs').appendFileSync('lauf.txt', process.argv.slice(2).join(' ') + ';')");
  const git = (...a) => spawnSync('git', ['-C', quelle, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a]);
  git('init'); git('add', '.'); git('commit', '-m', 'x');
  const lauf = (...a) => spawnSync(process.execPath, [installer, ...a], { env: { ...process.env, KZ_REPO: quelle }, encoding: 'utf8' });

  const ziel = path.join(tmp, 'ziel');
  assert.equal(lauf(ziel, '--modus', 'lokal').status, 0);
  assert.equal(lauf(ziel).status, 0); // zweiter Lauf: nur das Setup
  assert.equal(fs.readFileSync(path.join(ziel, 'lauf.txt'), 'utf8'), '--modus lokal;;');

  const fremd = path.join(tmp, 'fremd');
  fs.mkdirSync(fremd);
  fs.writeFileSync(path.join(fremd, 'wichtig.txt'), 'x');
  assert.equal(lauf(fremd).status, 1);
  assert.deepEqual(fs.readdirSync(fremd), ['wichtig.txt']);
  fs.rmSync(tmp, { recursive: true, force: true });
});
