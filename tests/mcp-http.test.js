// MCP übers Internet: ohne Anmeldung nichts, mit Benutzer + Passwort + 2FA ein Token, Code und Erneuerung nur einmal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('MCP: Anmeldung, Token, Werkzeuge', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-mcp-'));
  process.env.KZ_DATA = tmp;
  const { passwortHash, totp } = await import('../server/login.js');
  const geheimnis = 'JBSWY3DPEHPK3PXP';
  fs.writeFileSync(path.join(tmp, 'zugang.json'), JSON.stringify({ version: 1, passwort: passwortHash('nur-ein-testpasswort'), totp: { geheimnis, letzterSchritt: -1 }, sitzungen: [] }));
  const port = 7200 + Math.floor(Math.random() * 600);
  const srv = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: 'ignore',
    env: { ...process.env, KZ_DATA: tmp, KZ_PORT: String(port), KZ_KEIN_SCAN: '1', KZ_CACHE: path.join(tmp, 'c.json'), KZ_HOST: 'kz.test', KZ_MCP_BENUTZER: 'tester', KZ_MCP_TERMINAL: 'an', KZ_MCP_SHELL: JSON.stringify([process.execPath, '-e']), KZ_NTFY: '' } });
  const ruf = (pfad, { method = 'GET', body, kopf = {} } = {}) => new Promise((ok, nein) => {
    const r = http.request({ host: '127.0.0.1', port, path: pfad, method, headers: { host: 'kz.test', ...kopf } }, (res) => {
      let t = '';
      res.on('data', (d) => { t += d; });
      res.on('end', () => ok({ status: res.statusCode, kopf: res.headers, text: t, json: () => JSON.parse(t) }));
    });
    r.on('error', nein);
    r.end(body);
  });
  try {
    for (let i = 0; i < 100; i++) { try { await ruf('/mcp'); break; } catch { await new Promise((w) => setTimeout(w, 100)); } }
    const ohne = await ruf('/mcp', { method: 'POST', body: '{}' });
    assert.equal(ohne.status, 401);
    assert.match(ohne.kopf['www-authenticate'], /oauth-protected-resource/);

    assert.equal((await ruf('/oauth/register', { method: 'POST', body: JSON.stringify({ redirect_uris: ['https://boese.example/cb'] }) })).status, 400);

    const ziel = 'https://claude.ai/api/mcp/auth_callback';
    const verifier = crypto.randomBytes(32).toString('base64url');
    const q = { client_id: 'c1', redirect_uri: ziel, state: 's', response_type: 'code', code_challenge_method: 'S256', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
    const erster = totp(geheimnis, Math.floor(Date.now() / 30000)); // fest, sonst kippt der Test an der 30-s-Grenze
    const code = () => erster;
    const login = (extra) => ruf('/oauth/anmelden', { method: 'POST', body: new URLSearchParams({ ...q, benutzer: 'tester', passwort: 'nur-ein-testpasswort', code: code(), ...extra }).toString() });
    assert.equal((await login({ benutzer: 'fremd' })).status, 403);
    assert.equal((await login({ passwort: 'falsch' })).status, 403);
    const rein = await login({});
    assert.equal(rein.status, 302);
    assert.equal((await login({})).status, 403, 'derselbe 2FA-Code gilt nur einmal');

    const holen = (daten) => ruf('/oauth/token', { method: 'POST', body: new URLSearchParams({ client_id: 'c1', redirect_uri: ziel, ...daten }).toString() });
    const c = new URL(rein.kopf.location).searchParams.get('code');
    const tok = (await holen({ grant_type: 'authorization_code', code: c, code_verifier: verifier })).json();
    assert.ok(tok.access_token);
    assert.equal((await holen({ grant_type: 'authorization_code', code: c, code_verifier: verifier })).status, 400);

    const mcp = (token, method, params) => ruf('/mcp', { method: 'POST', kopf: { authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    const namen = (await mcp(tok.access_token, 'tools/list')).json().result.tools.map((w) => w.name);
    assert.ok(namen.includes('projekte_liste') && !namen.includes('tokencheck'));
    assert.equal((await mcp(tok.access_token, 'tools/call', { name: 'projekte_liste' })).json().result.isError, undefined);
    assert.equal((await mcp(tok.refresh_token, 'tools/list')).status, 401);
    assert.ok(namen.includes('terminal'));
    const shell = (await mcp(tok.access_token, 'tools/call', { name: 'terminal', arguments: { befehl: 'console.log("hallo", process.env.KZ_HOST)' } })).json();
    assert.match(shell.result.content[0].text, /hallo undefined/, 'läuft, ohne Server-Umgebung');

    await new Promise((w) => setTimeout(w, 30000 - (Date.now() % 30000) + 200)); // neuer 2FA-Code
    const zweite = await login({ code: totp(geheimnis, Math.floor(Date.now() / 30000)) });
    assert.equal(zweite.status, 403);
    assert.match(zweite.text, /schon eine Verbindung/);
    assert.equal((await ruf('/api/mcp/zuruecksetzen', { method: 'POST' })).status, 401);

    const neu = (await holen({ grant_type: 'refresh_token', refresh_token: tok.refresh_token })).json();
    assert.ok(neu.access_token);
    assert.equal((await holen({ grant_type: 'refresh_token', refresh_token: tok.refresh_token })).status, 400);
    assert.ok(!fs.readFileSync(path.join(tmp, 'mcp-zugang.json'), 'utf8').includes(neu.access_token), 'nur Hashes auf der Platte');
  } finally {
    srv.kill();
  }
});
