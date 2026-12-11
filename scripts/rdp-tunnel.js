// Lebenszyklus des Windows-SSH-Prozesses, getrennt von den übrigen Brücken-Aufträgen testbar.
import fs from 'node:fs';
import { spawn } from 'node:child_process';

export function rdpTunnelStarten(status, log, { plattform = process.platform, umgebung = process.env, starten = spawn } = {}) {
  const ziel = umgebung.KZ_RDP_TUNNEL, schluessel = umgebung.KZ_RDP_SCHLUESSEL;
  const s = status.rdpTunnel = { aktiv: false, laeuft: false, seit: null, fehler: null, neuerVersuch: null };
  let prozess, timer, beendet = false, warte = 5000;
  const stoppen = () => {
    beendet = true; clearTimeout(timer);
    prozess?.kill(); prozess = null;
    Object.assign(s, { laeuft: false, seit: null, neuerVersuch: null });
  };
  if (plattform !== 'win32' || !ziel) return stoppen;
  try {
    if (!schluessel || !fs.statSync(schluessel).isFile()) throw new Error('Schlüsseldatei fehlt');
    if (ziel.startsWith('-') || /\s/.test(ziel)) throw new Error('Ungültiges SSH-Ziel');
  } catch (e) {
    s.fehler = e.code ? 'Schlüsseldatei fehlt oder ist nicht lesbar' : e.message;
    log(`RDP-Tunnel: ${s.fehler}`); return stoppen;
  }
  s.aktiv = true;
  const args = ['-N', '-T', '-i', schluessel, '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30',
    '-o', 'ServerAliveCountMax=3', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes',
    '-R', '127.0.0.1:13389:127.0.0.1:3389', ziel];
  function verbinden() {
    if (beendet) return;
    s.neuerVersuch = null;
    let seit = null, fertig = false;
    const ende = (fehler) => {
      if (fertig) return;
      fertig = true; prozess = null;
      Object.assign(s, { laeuft: false, seit: null, fehler });
      if (beendet) return;
      if (seit !== null && Date.now() - seit >= 60000) warte = 5000;
      s.neuerVersuch = new Date(Date.now() + warte).toISOString();
      log(`RDP-Tunnel: ${fehler}; neuer Versuch in ${warte / 1000} s`);
      timer = setTimeout(verbinden, warte);
      warte = Math.min(warte * 2, 60000);
    };
    try { prozess = starten('ssh.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { ende(`SSH startet nicht (${e.code || 'Fehler'})`); return; }
    prozess.once('spawn', () => {
      if (beendet || fertig) return;
      seit = Date.now();
      Object.assign(s, { laeuft: true, seit: new Date(seit).toISOString(), fehler: null });
      log('RDP-Tunnel: SSH läuft');
    });
    for (const kanal of [prozess.stdout, prozess.stderr]) kanal.on('data', (c) => {
      const text = c.toString('utf8').trim().slice(0, 4000);
      if (text) log(`RDP-Tunnel: ${text}`);
    });
    prozess.once('error', (e) => ende(`SSH startet nicht (${e.code || 'Fehler'})`));
    prozess.once('close', (code, signal) => ende(`SSH beendet (${signal || code})`));
  }
  verbinden();
  return stoppen;
}
