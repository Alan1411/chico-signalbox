import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { starten } from '../scripts/starten.js';

test('Setup-Ende: startet den Server nur, wenn noch keiner läuft, und öffnet dann den Browser', async () => {
  const port = await new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-start-'));
  fs.mkdirSync(path.join(ordner, 'server'));
  // Attrappe: lauscht einmal und beendet sich nach ein paar Sekunden selbst
  fs.writeFileSync(path.join(ordner, 'server', 'index.js'), `require('fs').appendFileSync('lauf.txt', 'x'); require('net').createServer().listen(${port}, '127.0.0.1'); setTimeout(() => process.exit(0), 3000);`);
  const offen = [];
  assert.equal(await starten(ordner, port, 'http://a', (u) => offen.push(u)), true);
  assert.equal(await starten(ordner, port, 'http://b', (u) => offen.push(u)), true);
  assert.equal(fs.readFileSync(path.join(ordner, 'lauf.txt'), 'utf8'), 'x', 'nur einmal gestartet');
  assert.deepEqual(offen, ['http://a', 'http://b']);
  await new Promise((ok) => setTimeout(ok, 3200));
  fs.rmSync(ordner, { recursive: true, force: true });
});
