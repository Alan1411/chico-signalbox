import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn, execFile } from 'node:child_process';

const cache = fileURLToPath(new URL('../cache/', import.meta.url));
const psText = (s) => `'${String(s).replaceAll("'", "''")}'`;
const argument = (s) => `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1')}"`;
const ausf = (cmd, args) => new Promise((ok, nein) => execFile(cmd, args,
  { windowsHide: true, timeout: 4000 }, (e, out, err) => e ? nein(new Error(String(err || e.message).trim())) : ok(String(out).trim())));

// Dieselbe Funktion für alle Öffnen-Knöpfe; Prozessaufrufe sind im Test austauschbar.
export async function guiStarten(cmd, args, opt = {}, {
  plattform = process.platform, umgebung = process.env, starten = spawn, ausfuehren = ausf,
  cacheOrdner = cache, warten = (ms) => new Promise((ok) => setTimeout(ok, ms)),
} = {}) {
  if (plattform === 'win32') {
    const probe = await ausfuehren('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$ErrorActionPreference = "Stop"; $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value; ' +
      '$angemeldet = @(Get-CimInstance Win32_Process -Filter "Name=\'explorer.exe\'" | Where-Object { $_.SessionId -ne 0 } | ' +
      'Where-Object { (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid).Sid -eq $sid }).Count -gt 0; ' +
      '@{ sitzung = (Get-Process -Id $PID).SessionId; angemeldet = $angemeldet } | ConvertTo-Json -Compress']);
    const { sitzung, angemeldet } = JSON.parse(probe);
    if (!umgebung.SESSIONNAME || sitzung === 0) {
      if (!angemeldet) throw Object.assign(new Error('Niemand am PC angemeldet'), { status: 400 });
      const name = `KZ Oeffnen ${crypto.randomUUID()}`;
      fs.mkdirSync(cacheOrdner, { recursive: true });
      const datei = path.join(cacheOrdner, `${name}.ps1`);
      const antwort = `${datei}.json`;
      const befehl = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${datei}"`;
      if (befehl.length > 261) throw new Error('Cache-Pfad zu lang für interaktives Öffnen (maximal 261 Zeichen)');
      // PowerShell-Literale statt cmd-Interpolation: auch &, %, $ und Apostrophe bleiben Daten.
      const skript = `$ErrorActionPreference = 'Stop'\ntry {\nStart-Process -FilePath ${psText(cmd)}` +
        (args.length ? ` -ArgumentList ${psText(args.map(argument).join(' '))}` : '') +
        (opt.cwd ? ` -WorkingDirectory ${psText(opt.cwd)}` : '') +
        (opt.windowsHide ? ' -WindowStyle Hidden' : '') +
        `\n$r = @{ ok = $true }\n} catch { $r = @{ fehler = $_.Exception.Message } }\n` +
        `$r | ConvertTo-Json -Compress | Set-Content -LiteralPath ${psText(antwort + '.tmp')} -Encoding UTF8\n` +
        `Move-Item -LiteralPath ${psText(antwort + '.tmp')} -Destination ${psText(antwort)}\n`;
      fs.writeFileSync(datei, '\ufeff' + skript, { flag: 'wx' });
      let angelegt = false;
      try {
        await ausfuehren('schtasks.exe', ['/create', '/tn', name, '/tr', befehl, '/sc', 'once', '/st', '00:00', '/it', '/f', '/rl', 'limited']);
        angelegt = true;
        await ausfuehren('schtasks.exe', ['/run', '/tn', name]);
        for (let i = 0; i < 50; i++) {
          await warten(100);
          if (!fs.existsSync(antwort)) continue;
          const r = JSON.parse(fs.readFileSync(antwort, 'utf8').replace(/^\ufeff/, ''));
          if (r.fehler) throw new Error(r.fehler);
          return;
        }
        throw new Error('Interaktiver Start nicht bestätigt – ist noch jemand am PC angemeldet?');
      } finally {
        try {
          if (angelegt) await ausfuehren('schtasks.exe', ['/delete', '/tn', name, '/f']);
        } finally {
          fs.rmSync(datei, { force: true });
          fs.rmSync(antwort, { force: true });
          fs.rmSync(antwort + '.tmp', { force: true });
        }
      }
    }
  }
  starten(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false, ...opt }).on('error', () => {}).unref();
}
