// WebSocket-Tunnel zum lokalen guacd, ohne Java-Server oder zusätzliche Pakete.
import net from 'node:net';
import crypto from 'node:crypto';
import { route, bus } from './router.js';
import { protokoll } from './store.js';
import { darfWebSocket, verlaengern, braucheEntsperrt } from './tresor.js';
import { erlaubt } from './sicherheit.js';
import { zugriffMelden } from './meldungen.js';
import { clientIp } from './login.js';

const MAX = 1024 * 1024;
const GUACD = new URL(`tcp://${process.env.KZ_GUACD || '127.0.0.1:4822'}`);
const GUACD_ZIEL = { host: GUACD.hostname.replace(/^\[|\]$/g, ''), port: Number(GUACD.port || 4822) };
const offen = new Set();

export const anweisung = (...teile) => teile.map((x) => { x = String(x); return `${[...x].length}.${x}`; }).join(',') + ';';

// Zustandsautomat: auch UTF-8, Längen und Trennzeichen dürfen über TCP-Stücke verteilt sein.
export function anweisungen(empfangen) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let laenge = '', rest = null, wert = '', teile = [], roh = '', groesse = 0;
  return (daten) => {
    const text = typeof daten === 'string' ? daten : decoder.decode(daten, { stream: true });
    for (const c of text) {
      if (++groesse > MAX) throw new Error('Guacamole-Anweisung zu groß');
      roh += c;
      if (rest === null) {
        if (/^[0-9]$/.test(c) && laenge.length < 7) laenge += c;
        else if (c === '.' && laenge && Number(laenge) <= MAX) { rest = Number(laenge); laenge = ''; }
        else throw new Error('Ungültige Guacamole-Länge');
      } else if (rest > 0) { wert += c; rest--; }
      else {
        if (c !== ',' && c !== ';') throw new Error('Ungültiges Guacamole-Trennzeichen');
        teile.push(wert); wert = ''; rest = null;
        if (teile.length > 256) throw new Error('Zu viele Guacamole-Parameter');
        if (c === ';') {
          const fertig = teile, nachricht = roh;
          teile = []; roh = ''; groesse = 0;
          empfangen(fertig, nachricht);
        }
      }
    }
  };
}

export function frame(daten, opcode = 1) {
  const inhalt = Buffer.isBuffer(daten) ? daten : Buffer.from(daten);
  const kopf = Buffer.alloc(inhalt.length < 126 ? 2 : inhalt.length < 65536 ? 4 : 10);
  kopf[0] = 0x80 | opcode;
  if (kopf.length === 2) kopf[1] = inhalt.length;
  else if (kopf.length === 4) { kopf[1] = 126; kopf.writeUInt16BE(inhalt.length, 2); }
  else { kopf[1] = 127; kopf.writeBigUInt64BE(BigInt(inhalt.length), 2); }
  return Buffer.concat([kopf, inhalt]);
}

// Client-Frames müssen maskiert sein; Kontrollframes dürfen eine Text-Nachricht unterbrechen.
export function frames(text, ping, schliessen) {
  let puffer = Buffer.alloc(0), fragmente = [], groesse = 0, fragmentiert = false;
  return (daten) => {
    puffer = Buffer.concat([puffer, daten]);
    while (puffer.length >= 2) {
      const fin = !!(puffer[0] & 0x80), op = puffer[0] & 15, kurz = puffer[1] & 127;
      if (puffer[0] & 0x70 || !(puffer[1] & 0x80) || ![0, 1, 8, 9, 10].includes(op)) throw new Error('Ungültiger WebSocket-Frame');
      let n = kurz, offset = 2;
      if (kurz === 126) {
        if (puffer.length < 4) return;
        n = puffer.readUInt16BE(2); offset = 4;
        if (n < 126) throw new Error('Ungültige WebSocket-Länge');
      } else if (kurz === 127) {
        if (puffer.length < 10) return;
        const gross = puffer.readBigUInt64BE(2);
        if (gross < 65536n || gross > BigInt(MAX)) throw new Error('WebSocket-Frame zu groß');
        n = Number(gross); offset = 10;
      }
      if (n > MAX || (op >= 8 && (!fin || n > 125))) throw new Error('Ungültige WebSocket-Länge');
      if (puffer.length < offset + 4 + n) return;
      const maske = puffer.subarray(offset, offset + 4);
      const inhalt = Buffer.from(puffer.subarray(offset + 4, offset + 4 + n));
      puffer = puffer.subarray(offset + 4 + n);
      for (let i = 0; i < n; i++) inhalt[i] ^= maske[i % 4];
      if (op === 8) {
        if (n === 1) throw new Error('Ungültiger Close-Frame');
        if (n >= 2) {
          const code = inhalt.readUInt16BE(0);
          if (!((code >= 1000 && code <= 1014 && ![1004, 1005, 1006].includes(code)) || (code >= 3000 && code <= 4999))) throw new Error('Ungültiger Close-Code');
          new TextDecoder('utf-8', { fatal: true }).decode(inhalt.subarray(2));
        }
        schliessen(inhalt); return;
      }
      if (op === 9) { ping(inhalt); continue; }
      if (op === 10) continue;
      if ((op === 0) !== fragmentiert) throw new Error('Ungültige Fragmentierung');
      groesse += n;
      if (groesse > MAX || fragmente.length >= 1024) throw new Error('WebSocket-Nachricht zu groß');
      fragmente.push(inhalt); fragmentiert = !fin;
      if (fin) {
        const nachricht = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(fragmente));
        fragmente = []; groesse = 0;
        text(nachricht);
      }
    }
  };
}

export function ablehnen(socket, code) {
  socket.on('error', () => {});
  socket.end(`HTTP/1.1 ${code} ${ { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 503: 'Service Unavailable' }[code]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  setTimeout(() => socket.destroy(), 1000).unref();
}

const begrenzen = (wert, standard, min, max) => {
  const n = Number(wert);
  return wert === null || !Number.isFinite(n) ? standard : Math.max(min, Math.min(max, Math.round(n)));
};

export function tunnel(req, socket, head, url) {
  // Remote-Desktop steuert den PC und den Server: nur entsperrt (Passwort + 2FA) und nie mit API-Schlüsseln
  if (!erlaubt('fern') || !darfWebSocket(req)) return ablehnen(socket, 403);
  const ziel = url.searchParams.get('ziel');
  if (!['pc', 'vps'].includes(ziel)) return ablehnen(socket, 400);
  const key = req.headers['sec-websocket-key'];
  if (req.method !== 'GET' || req.headers.upgrade?.toLowerCase() !== 'websocket' ||
      !req.headers.connection?.toLowerCase().split(/\s*,\s*/).includes('upgrade') ||
      req.headers['sec-websocket-version'] !== '13' || !/^[A-Za-z0-9+/]{22}==$/.test(key || '')) return ablehnen(socket, 400);
  if (offen.size >= 4) return ablehnen(socket, 503);
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  const sub = req.headers['sec-websocket-protocol']?.split(/\s*,\s*/).includes('guacamole');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n${sub ? 'Sec-WebSocket-Protocol: guacamole\r\n' : ''}\r\n`);
  socket.setNoDelay(true);
  const guacd = net.createConnection(GUACD_ZIEL);
  const name = ziel === 'pc' ? 'Mein PC' : 'Server-Desktop';
  let phase = 'args', beendet = false;
  const eintrag = { sid: req.sitzung?.id, schliessen: (grund) => fehler(grund || 'Anmeldung widerrufen', 0x301) };
  offen.add(eintrag);
  // Handy-Alarm schon beim Öffnen des Tunnels (nicht erst nach dem Handshake): wer es versucht, wird gemeldet, mit Gerät und IP
  zugriffMelden(req, 'Remote-Desktop geöffnet', { schluessel: `rdp|${req.sitzung?.id}|${ziel}`, pause: 60e3, zusatz: name, ip: clientIp(req) });
  const timer = setTimeout(() => fehler('Zeitüberschreitung beim Remote-Desktop-Verbindungsaufbau', 0x202), 15000);
  const senden = (s) => {
    if (beendet) return;
    if (socket.writableLength > 4 * MAX) return fehler('Der Browser empfängt zu langsam', 0x308);
    if (!socket.write(frame(s))) guacd.pause();
  };
  function ende(close = Buffer.from([3, 232])) {
    if (beendet) return;
    beendet = true; clearTimeout(timer); offen.delete(eintrag);
    guacd.destroy();
    if (!socket.destroyed) { socket.end(frame(close, 8)); setTimeout(() => socket.destroy(), 1000).unref(); }
  }
  function fehler(text, code = 0x204, closeCode = 1000) {
    if (beendet) return;
    socket.write(frame(anweisung('error', text, code)));
    const close = Buffer.alloc(2); close.writeUInt16BE(closeCode);
    ende(close);
  }
  const nichtErreichbar = () => fehler(ziel === 'pc' ? 'Der PC ist nicht erreichbar (PC-Brücke/RDP aus?)' : 'Der Server-Desktop ist nicht erreichbar (xrdp aus?)');
  const breite = begrenzen(url.searchParams.get('breite'), 1280, 320, 3840);
  const hoehe = begrenzen(url.searchParams.get('hoehe'), 720, 240, 2160);
  const dpi = begrenzen(url.searchParams.get('dpi'), 96, 72, 300);
  const werte = {
    hostname: '127.0.0.1', port: ziel === 'pc' ? '13389' : '3389', security: 'any', 'ignore-cert': 'true',
    'resize-method': 'display-update', 'enable-wallpaper': 'false', 'enable-font-smoothing': 'true',
    'server-layout': 'de-de-qwertz', width: breite, height: hoehe, dpi,
  };
  const vomGuacd = anweisungen(([op, ...args], roh) => {
    if (beendet) return;
    if (op === 'error') return nichtErreichbar(); // keine möglicherweise sensiblen Backend-Texte protokollieren
    if (phase === 'args') {
      if (op !== 'args') throw new Error('args erwartet');
      guacd.write(anweisung('size', breite, hoehe, dpi) + anweisung('audio') + anweisung('video') +
        anweisung('image', 'image/png', 'image/jpeg', 'image/webp') + anweisung('timezone', 'Europe/Berlin') +
        anweisung('connect', ...args.map((n, i) => i === 0 && /^VERSION_\d+_\d+_\d+$/.test(n) ? 'VERSION_1_5_0' : (Object.hasOwn(werte, n) ? werte[n] : ''))));
      phase = 'ready'; return;
    }
    if (phase === 'ready') {
      if (op !== 'ready') throw new Error('ready erwartet');
      phase = 'offen'; clearTimeout(timer);
      senden(anweisung('', crypto.randomUUID()));
      protokoll({ wer: 'ich', text: `Remote-Desktop geöffnet: ${name}`, art: 'system' });
      return;
    }
    senden(roh);
    if (op === 'disconnect') ende();
  });
  const vomBrowser = anweisungen(([op, ...args], roh) => {
    if (beendet) return;
    if (op === '') { if (args[0] === 'ping' && phase === 'offen') senden(roh); return; }
    if (phase !== 'offen') throw new Error('Tunnel noch nicht bereit');
    // Nur echte Eingaben halten die Entsperrung wach (Maus, Tasten, Zwischenablage), nicht die automatischen „sync“-Bestätigungen
    if (eintrag.sid && ['mouse', 'key', 'touch', 'clipboard', 'size', 'argv'].includes(op)) verlaengern(eintrag.sid);
    if (guacd.writableLength > 4 * MAX) throw new Error('guacd empfängt zu langsam');
    if (!guacd.write(roh)) socket.pause();
  });
  const lesen = frames(vomBrowser, (inhalt) => {
    if (beendet) return;
    if (socket.writableLength > 4 * MAX) return fehler('Der Browser empfängt zu langsam', 0x308);
    socket.write(frame(inhalt, 10));
  }, ende);
  const clientLesen = (c) => {
    try { if (!beendet) lesen(c); }
    catch (e) { fehler('Ungültige Tunnel-Nachricht', 0x300, e.code === 'ERR_ENCODING_INVALID_ENCODED_DATA' ? 1007 : /zu groß/.test(e.message) ? 1009 : 1002); }
  };
  socket.on('data', clientLesen);
  socket.on('drain', () => { if (!beendet) guacd.resume(); });
  socket.on('error', () => ende());
  socket.on('end', () => ende());
  socket.on('close', () => ende());
  guacd.on('connect', () => guacd.write(anweisung('select', 'rdp')));
  guacd.on('drain', () => { if (!beendet) socket.resume(); });
  guacd.on('data', (c) => { try { vomGuacd(c); } catch { fehler('Ungültige Antwort von guacd', 0x200); } });
  guacd.on('error', () => fehler('guacd ist nicht erreichbar', 0x204));
  guacd.on('end', () => { if (!beendet) nichtErreichbar(); });
  guacd.on('close', () => { if (!beendet) nichtErreichbar(); });
  if (head.length) clientLesen(head);
}

bus.addEventListener('widerrufen', (e) => { for (const t of offen) if (t.sid && e.ids?.includes(t.sid)) t.schliessen(); });
// Sperre, Leerlauf oder Abmeldung schließen auch offene Remote-Desktops sofort
bus.addEventListener('gesperrt', (e) => { for (const t of [...offen]) if (t.sid && e.ids?.includes(t.sid)) t.schliessen(e.grund); });

function erreichbar(ziel) {
  return new Promise((ok) => {
    const socket = net.createConnection(ziel);
    const fertig = (wert) => { socket.destroy(); ok(wert); };
    socket.setTimeout(1000, () => fertig(false));
    socket.once('connect', () => fertig(true));
    socket.once('error', () => fertig(false));
  });
}
route('GET', '/api/rdp/status', async ({ req, json }) => {
  if (!erlaubt('fern')) return json(404, { fehler: 'Terminal und Remote-Desktop sind ausgeschaltet. Einschalten unter Einstellungen → Sicherheit.' });
  if (braucheEntsperrt(req, json, { verlaengern: false })) return; // das Abfragen alle paar Sekunden hält die Entsperrung nicht wach
  const [guacd, vps, pc] = await Promise.all([erreichbar(GUACD_ZIEL), erreichbar({ host: '127.0.0.1', port: 3389 }), erreichbar({ host: '127.0.0.1', port: 13389 })]);
  json(200, { guacd, vps, pc });
});
