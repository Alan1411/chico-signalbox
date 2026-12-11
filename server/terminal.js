// Terminal für den Server (Tab „Terminal“): echte Shell im Browser über WebSocket, dazu Befehlsliste.
// Sicherheit (mehrere Schichten, jede für sich nötig):
//  1. nur im Internet-Betrieb mit Login (KZ_HOST) und nur auf Linux; KZ_TERMINAL=aus schaltet es ab
//  2. nur Browser-/App-Anmeldung, nie API-Schlüssel (PC-Brücke, kz.js, KIs)
//  3. zusätzlich „Entsperren“ mit Login-Passwort + frischem 2FA-Code (entsperren.js, Zustand in tresor.js, gilt auch für Remote-Desktop,
//     Anmeldedaten, Zugang und Sicherungen); ein gestohlenes Cookie allein reicht nicht. Nur im Arbeitsspeicher, bis zu 15 Minuten ohne Eingabe.
//  4. WebSocket prüft Host und Origin (index.js), Sitzung, Entsperrung; höchstens 2 Terminals; schließt bei Abmeldung, Sperre und Inaktivität
//  5. die Shell läuft als derselbe Benutzer wie der Server (kein root) mit schlanker Umgebung, ohne die Geheimnisse aus .env
//  6. Verlauf + Handy-Mitteilung beim Öffnen; Eingaben und Ausgaben werden nie gespeichert
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { route, bus } from './router.js';
import { ROOT, aendern, lesen, protokoll, id, jetzt } from './store.js';
import { OEFFENTLICH, clientIp } from './login.js';
import { frame, frames, ablehnen } from './rdp.js';
import { melden } from './meldungen.js';
import { TERMINAL_BEFEHLE } from './terminal-befehle.js';
import { IDLE, istEntsperrt, verlaengern, braucheEntsperrt, darfWebSocket } from './tresor.js';
import { erlaubt } from './sicherheit.js';

const MAX_TERMINALS = 2;
const MAX_EINGABE = 16384; // Zeichen pro Nachricht; der Browser zerlegt Eingefügtes
const HELFER = path.join(ROOT, 'scripts', 'terminal-pty.py');
const TEST_BEFEHL = process.env.KZ_TERMINAL_BEFEHL ? JSON.parse(process.env.KZ_TERMINAL_BEFEHL) : null; // nur für Tests: Ersatz für den PTY-Helfer
const offen = new Set();

// --- Protokoll zum PTY-Helfer (scripts/terminal-pty.py): [typ:1][länge:2 BE][daten] ---
export const eingabeFrame = (text) => { const d = Buffer.from(text); return Buffer.concat([Buffer.from([0, d.length >> 8, d.length & 255]), d]); };
export const groessenFrame = (spalten, zeilen) => Buffer.from([1, 0, 4, spalten >> 8, spalten & 255, zeilen >> 8, zeilen & 255]);

let pythonDa = null;
function pruefen() {
  if (process.env.KZ_TERMINAL === 'aus') return 'Das Terminal ist auf diesem Server ausgeschaltet (KZ_TERMINAL=aus).';
  if (!OEFFENTLICH) return 'Das Terminal gibt es nur auf dem Server mit eigener Domain und Login.';
  if (!erlaubt('fern')) return 'Terminal und Remote-Desktop sind ausgeschaltet. Einschalten unter Einstellungen → Sicherheit.';
  if (!TEST_BEFEHL) {
    if (process.platform !== 'linux') return 'Das Terminal läuft nur auf einem Linux-Server.';
    pythonDa ??= !spawnSync('python3', ['--version'], { stdio: 'ignore' }).error;
    if (!pythonDa) return 'python3 fehlt auf dem Server (wird für das Terminal gebraucht).';
  }
  return null;
}

const ohneSchluessel = (req) => req.sitzung && req.sitzung.art !== 'schluessel';

// true = Anfrage ist schon beantwortet (abgewiesen)
function abweisen(req, json) {
  const grund = pruefen();
  if (grund) { json(404, { fehler: grund }); return true; }
  return braucheEntsperrt(req, json);
}

// Sperre, Abmeldung oder Widerruf schließen offene Terminals sofort
const schliessen = (ids, grund) => { for (const t of [...offen]) if (ids?.includes(t.sid)) t.beenden(grund); };
bus.addEventListener('gesperrt', (e) => schliessen(e.ids, e.grund));
bus.addEventListener('widerrufen', (e) => schliessen(e.ids, 'Anmeldung widerrufen'));

// Ob es das Terminal hier gibt (Entsperren und Sperren machen entsperren.js und die Oberfläche gemeinsam für alle Bereiche)
route('GET', '/api/terminal/status', ({ req, json }) => {
  const grund = pruefen();
  if (grund) return json(200, { verfuegbar: false, grund });
  if (!ohneSchluessel(req)) return json(403, { fehler: 'Das Terminal gibt es nur mit Browser- oder App-Anmeldung, nicht mit API-Schlüsseln.' });
  return json(200, { verfuegbar: true, leerlaufMin: Math.round(IDLE / 60000) });
});

// --- eigene Befehle (rechte Spalte) ---
// Nur eine Zeile ohne Steuerzeichen: Beim Klick wird der Befehl nur eingefügt, nie ausgeführt, und ein Zeilenumbruch würde ihn sofort starten.
const GRENZE = { titel: 80, befehl: 1000, gruppe: 40, notiz: 300 };
function befehlFelder(x) {
  const f = {};
  for (const k of Object.keys(GRENZE)) {
    if (x[k] === undefined) continue;
    const roh = String(x[k]).normalize('NFC');
    // vor dem Kürzen prüfen: sonst würde ein angehängtes \r oder \n unbemerkt wegfallen
    if (/[\u0000-\u001f\u007f]/.test(roh)) throw new Error(`${k}: nur eine Zeile ohne Steuerzeichen (mehrere Befehle mit && oder ; verbinden)`);
    const v = roh.trim();
    if (v.length > GRENZE[k]) throw new Error(`${k} ist zu lang`);
    f[k] = v;
  }
  return f;
}
function befehlListe() {
  const r = lesen('terminalbefehle');
  if (r.fehler) throw new Error(r.fehler);
  return r.daten.eintraege;
}
export function befehlSpeichern(x) {
  const f = befehlFelder(x);
  if ((!x.id || f.titel !== undefined) && !f.titel) throw new Error('Titel fehlt');
  if ((!x.id || f.befehl !== undefined) && !f.befehl) throw new Error('Befehl fehlt');
  const { e, neu } = aendern('terminalbefehle', (d) => {
    const neu = !x.id;
    const e = neu ? { id: id('c'), titel: '', befehl: '', gruppe: 'Eigene', notiz: '', erstellt: jetzt(), aktualisiert: jetzt() }
      : d.eintraege.find((q) => q.id === x.id);
    if (!e) throw Object.assign(new Error(`Befehl "${x.id}" nicht gefunden`), { status: 404 });
    Object.assign(e, f, { gruppe: f.gruppe === '' ? 'Eigene' : (f.gruppe ?? e.gruppe), aktualisiert: jetzt() });
    if (neu) d.eintraege.push(e);
    return { e, neu };
  });
  protokoll({ wer: 'ich', text: `Terminal-Befehl „${e.titel}“ ${neu ? 'angelegt' : 'geändert'}`, art: 'notiz' });
  return e;
}
export function befehlLoeschen(wert) {
  const e = aendern('terminalbefehle', (d) => {
    const e = d.eintraege.find((q) => q.id === wert);
    if (!e) throw Object.assign(new Error(`Befehl "${wert}" nicht gefunden`), { status: 404 });
    d.eintraege = d.eintraege.filter((q) => q !== e);
    return e;
  });
  protokoll({ wer: 'ich', text: `Terminal-Befehl „${e.titel}“ gelöscht`, art: 'notiz' });
  return { ok: true };
}
route('GET', '/api/terminal/befehle', ({ req, json }) => abweisen(req, json) || json(200, { standard: TERMINAL_BEFEHLE, eintraege: befehlListe() }));
route('POST', '/api/terminal/befehle/speichern', async ({ req, body, json }) => abweisen(req, json) || json(200, befehlSpeichern(await body(1e5))));
route('POST', '/api/terminal/befehle/loeschen', async ({ req, body, json }) => abweisen(req, json) || json(200, befehlLoeschen((await body(1e4)).id)));

// --- die Shell ---
function umgebung(shell) {
  const home = process.env.HOME || os.homedir();
  const user = process.env.USER || os.userInfo().username;
  const e = { HOME: home, USER: user, LOGNAME: user, SHELL: shell, PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', LANG: process.env.LANG || 'C.UTF-8', TERM: 'xterm-256color' };
  // damit „systemctl --user“ und „journalctl --user“ im Terminal funktionieren
  for (const k of ['XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS']) if (process.env[k]) e[k] = process.env[k];
  if (!e.XDG_RUNTIME_DIR && process.getuid) { const d = `/run/user/${process.getuid()}`; if (fs.existsSync(d)) e.XDG_RUNTIME_DIR = d; }
  return e;
}
const begrenzen = (wert, standard, min, max) => {
  const n = Number(wert);
  return wert === null || !Number.isFinite(n) ? standard : Math.max(min, Math.min(max, Math.round(n)));
};

export function terminalWs(req, socket, head, url) {
  if (pruefen()) return ablehnen(socket, 404);
  if (!darfWebSocket(req)) return ablehnen(socket, 403);
  const key = req.headers['sec-websocket-key'];
  if (req.method !== 'GET' || req.headers.upgrade?.toLowerCase() !== 'websocket' ||
      !req.headers.connection?.toLowerCase().split(/\s*,\s*/).includes('upgrade') ||
      req.headers['sec-websocket-version'] !== '13' || !/^[A-Za-z0-9+/]{22}==$/.test(key || '')) return ablehnen(socket, 400);
  if (offen.size >= MAX_TERMINALS) return ablehnen(socket, 503);
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);

  const sid = req.sitzung.id;
  const ip = clientIp(req);
  const spalten = begrenzen(url.searchParams.get('c'), 80, 20, 500);
  const zeilen = begrenzen(url.searchParams.get('z'), 24, 5, 200);
  const shell = fs.existsSync(process.env.SHELL || '') ? process.env.SHELL : '/bin/bash';
  const [exe, ...args] = TEST_BEFEHL || ['python3', HELFER, shell, String(spalten), String(zeilen)];
  const kind = spawn(exe, args, { env: umgebung(shell), cwd: process.env.HOME || os.homedir(), stdio: ['pipe', 'pipe', 'pipe'] });
  const start = Date.now();
  let beendet = false, fehlertext = '';
  const eintrag = { sid, beenden: (grund) => ende(grund) };
  offen.add(eintrag);
  protokoll({ wer: 'ich', text: `Terminal geöffnet (${ip})`, art: 'system' });
  melden({ titel: 'Terminal auf dem Server geöffnet', text: `${req.sitzung.name || 'Browser'} · IP ${ip}`, art: 'info' });

  function ende(grund = 'Verbindung beendet') {
    if (beendet) return;
    beendet = true; offen.delete(eintrag);
    kind.kill('SIGTERM'); // Helfer hängt die Shell auf; Notbremse, falls er hängt
    setTimeout(() => kind.kill('SIGKILL'), 3000).unref();
    if (!socket.destroyed) {
      const close = Buffer.alloc(2); close.writeUInt16BE(1000);
      socket.write(frame(JSON.stringify({ t: 'ende', grund }), 1));
      socket.end(frame(close, 8));
      setTimeout(() => socket.destroy(), 1000).unref();
    }
    protokoll({ wer: 'ich', text: `Terminal geschlossen nach ${Math.max(1, Math.round((Date.now() - start) / 60000))} Min. (${grund})`, art: 'system' });
  }

  kind.stdout.on('data', (d) => {
    if (beendet) return;
    if (!socket.write(frame(d, 2))) kind.stdout.pause();
  });
  socket.on('drain', () => { if (!beendet) kind.stdout.resume(); });
  kind.stderr.on('data', (d) => { if (fehlertext.length < 2000) fehlertext += d; });
  kind.on('error', (e) => { fehlertext += e.message; ende('Terminal konnte nicht gestartet werden'); });
  kind.on('close', (code) => {
    if (fehlertext.trim()) console.error(`Terminal-Helfer: ${fehlertext.trim().slice(0, 500)}`);
    ende(code ? `Terminal-Prozess endete mit Code ${code}` : 'Shell beendet');
  });
  kind.stdin.on('error', () => {});

  const lesenVomBrowser = frames((text) => {
    if (beendet) return;
    let m;
    try { m = JSON.parse(text); } catch { throw new Error('Ungültige Terminal-Nachricht'); }
    if (m.t === 'e' && typeof m.d === 'string' && m.d.length <= MAX_EINGABE) {
      if (!istEntsperrt(sid)) return ende('Wegen Inaktivität gesperrt');
      verlaengern(sid); // nur Eingaben halten das Terminal wach
      if (kind.stdin.writableLength > 4 * 1024 * 1024) return ende('Die Shell nimmt Eingaben zu langsam an');
      kind.stdin.write(eingabeFrame(m.d));
    } else if (m.t === 'g') {
      kind.stdin.write(groessenFrame(begrenzen(m.c, 80, 20, 500), begrenzen(m.z, 24, 5, 200)));
    } else if (m.t !== 'p') throw new Error('Ungültige Terminal-Nachricht'); // 'p' = Lebenszeichen
  }, (inhalt) => { if (!beendet && !socket.destroyed) socket.write(frame(inhalt, 10)); }, () => ende('Verbindung geschlossen'));
  const vomClient = (c) => {
    try { if (!beendet) lesenVomBrowser(c); } catch { ende('Ungültige Nachricht'); }
  };
  socket.on('data', vomClient);
  socket.on('error', () => ende());
  socket.on('end', () => ende());
  socket.on('close', () => ende());
  if (head.length) vomClient(head);
}
