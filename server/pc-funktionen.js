// Alles, was nur am PC geht (Ordner/VS Code/Terminal/Claude/Obsidian öffnen, Ordner wählen, Git).
// Läuft entweder direkt im lokalen Server oder in der PC-Brücke (scripts/bruecke.js) als Auftrag vom VPS.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { guiStarten } from './gui-start.js';
import { KONFIG } from './konfig.js';

export const ausf = (cmd, args, opt = {}) => new Promise((ok) =>
  execFile(cmd, args, { timeout: 8000, windowsHide: true, maxBuffer: 20 * 1024 * 1024, ...opt }, (e, out, err) => ok({ fehler: e, out: String(out || ''), err: String(err || '') })));

let wtDa;
async function hatWt() {
  if (wtDa === undefined) wtDa = !(await ausf('where', ['wt.exe'])).fehler;
  return wtDa;
}

// Fehler, die beim Aufrufer als 400 mit Text ankommen sollen
const fehler = (text) => Object.assign(new Error(text), { status: 400 });

// Keine Netzwerkpfade (\\Server\Freigabe): cmd sucht Programme zuerst im aktuellen Ordner, ein fremder Ordner mit einer code.cmd oder claude.cmd würde sonst auf deinem PC laufen.
// Der Ordner kommt aus den Projektdaten, die sich auch über die API ändern lassen.
export const lokalerOrdner = (ordner) => {
  if (/^[\\/]{2}/.test(String(ordner ?? ''))) throw fehler('Netzwerkpfade sind nicht erlaubt, bitte einen Ordner auf diesem PC eintragen');
  return ordner;
};

async function oeffnen({ wie, ordner, obsidian, vault }) {
  if (wie === 'obsidian') {
    if (!obsidian) throw fehler('Keine Obsidian-Notiz eingetragen');
    const uri = `obsidian://open?vault=${encodeURIComponent(path.basename(vault))}&file=${encodeURIComponent(obsidian.replace(/\.md$/, ''))}`;
    await guiStarten('rundll32.exe', ['url.dll,FileProtocolHandler', uri]);
    return { ok: true };
  }
  lokalerOrdner(ordner);
  if (!ordner || !fs.existsSync(ordner)) throw fehler(`Ordner nicht gefunden: ${ordner || '(kein Ordner eingetragen)'}`);
  if (wie === 'ordner') await guiStarten('explorer.exe', [ordner]);
  else if (wie === 'vscode') await guiStarten('cmd.exe', ['/c', 'code', '.'], { cwd: ordner, windowsHide: true });
  else if (wie === 'terminal') (await hatWt()) ? await guiStarten('wt.exe', ['-d', ordner]) : await guiStarten('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/k'], { cwd: ordner });
  else if (wie === 'claude') (await hatWt()) ? await guiStarten('wt.exe', ['-d', ordner, 'cmd', '/k', 'claude']) : await guiStarten('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/k', 'claude'], { cwd: ordner });
  else throw fehler('Unbekannte Art');
  return { ok: true };
}

async function ordnerWaehlen() {
  const ps = `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Projektordner wählen'; $d.ShowNewFolderButton = $true; if ($d.ShowDialog($f) -eq 'OK') { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.SelectedPath }`;
  const r = await ausf('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { timeout: 300000, windowsHide: false });
  return { pfad: r.out.trim() || null };
}

// Hello-Claude-Chat (server/chats.js): Claude Code unsichtbar im Ordner Documents\Claude-Chats, ohne Rückfragen (bewusste Wahl:
// alles erlaubt). Der Text geht als eigenes Argument ohne Shell an claude.exe, kann also keine Befehle einschleusen.
async function claudeHintergrund({ text, sitzung }) {
  text = String(text ?? '').trim();
  if (!text) throw fehler('Kein Text');
  if (text.length > 4000) throw fehler('Text zu lang (höchstens 4000 Zeichen)');
  const args = ['-p', text, '--output-format', 'json', '--dangerously-skip-permissions'];
  if (sitzung) {
    if (!/^[0-9a-f-]{36}$/i.test(sitzung)) throw fehler('Ungültige Sitzung');
    args.push('--resume', sitzung);
  }
  const ordner = path.join(os.homedir(), 'Documents', 'Claude-Chats');
  fs.mkdirSync(ordner, { recursive: true });
  const { out, err, code } = await new Promise((ok, nein) => {
    const k = spawn('claude', args, { cwd: ordner, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 29 * 60 * 1000 });
    let out = '', err = '';
    k.stdout.on('data', (d) => { out += d; });
    k.stderr.on('data', (d) => { err += d; });
    k.on('error', nein);
    k.on('close', (code) => ok({ out, err, code }));
  });
  let j;
  try { j = JSON.parse(out); } catch { throw new Error((err || out || `Claude beendet mit Code ${code}`).trim().slice(0, 500)); }
  if (j.is_error) throw new Error(String(j.result || 'Claude meldet einen Fehler').slice(0, 500));
  return { text: String(j.result ?? ''), sitzung: j.session_id || null };
}

// Git-Infos pro Ordner (kurz gecacht)
const gitCache = new Map();
async function git({ ordner }) {
  lokalerOrdner(ordner);
  if (!ordner || !fs.existsSync(path.join(ordner, '.git'))) return { git: null };
  const c = gitCache.get(ordner);
  if (c && Date.now() - c.t < 15000) return { git: c.v };
  const [b, s, l] = await Promise.all([
    ausf('git', ['-C', ordner, 'rev-parse', '--abbrev-ref', 'HEAD']),
    ausf('git', ['-C', ordner, 'status', '--porcelain']),
    ausf('git', ['-C', ordner, 'log', '-5', '--format=%h%x1f%cI%x1f%an%x1f%s']),
  ]);
  const v = {
    branch: b.out.trim() || '–',
    geaendert: s.out.split('\n').filter(Boolean).length,
    commits: l.out.split('\n').filter(Boolean).map((z) => { const [hash, zeit, autor, text] = z.split('\x1f'); return { hash, zeit, autor, text }; }),
    fehler: b.fehler ? b.err.trim() : null,
  };
  gitCache.set(ordner, { t: Date.now(), v });
  return { git: v };
}

async function gitInit({ ordner }) {
  if (!ordner) throw fehler('Für ein Git-Repo braucht es einen Ordner');
  lokalerOrdner(ordner);
  fs.mkdirSync(ordner, { recursive: true });
  if (fs.existsSync(path.join(ordner, '.git'))) return { hinweis: 'Git-Repo gab es schon' };
  const r = await ausf('git', ['init', '-b', 'main', ordner]);
  return { hinweis: r.fehler ? `Git-Fehler: ${r.err}` : 'Git-Repo angelegt (Branch main)' };
}

// Commits pro Tag (letztes Jahr) für jedes Projekt mit Git-Ordner: { projektId: { 'JJJJ-MM-TT': n } }
async function commits({ projekte }) {
  const r = {};
  await Promise.all(projekte.filter((p) => p.ordner && fs.existsSync(path.join(p.ordner, '.git'))).map(async (p) => {
    const g = await ausf('git', ['-C', p.ordner, 'log', '--all', '--since=1 year ago', '--format=%ad', '--date=short'], { timeout: 15000 });
    if (g.fehler) return;
    const tage = {};
    for (const t of g.out.split('\n')) if (t) tage[t] = (tage[t] || 0) + 1;
    r[p.id] = tage;
  }));
  return { commits: r };
}

// Wächter-Alarm als Windows-Benachrichtigung. Die Texte gehen als Base64 hinüber, landen also nie als Befehl.
const MELDUNG = fileURLToPath(new URL('../scripts/windows-meldung.ps1', import.meta.url));
async function windowsMeldung({ titel, text }) {
  if (process.platform !== 'win32') throw fehler('Nur am Windows-PC');
  const b64 = (s) => Buffer.from(String(s || '-').slice(0, 200), 'utf8').toString('base64');
  await guiStarten('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', MELDUNG, b64(titel), b64(text), b64(`${process.env.KZ_SERVER || `http://localhost:${process.env.KZ_PORT || 4321}`}/#/waechter`)], { windowsHide: true });
  return { ok: true };
}

// Letzte Drive-Sicherung (scripts/drive-sicherung.js)
async function sicherungStand() {
  try { return JSON.parse(fs.readFileSync(new URL('../cache/drive-sicherung.json', import.meta.url), 'utf8')); } catch { return {}; }
}

// 3D-Drucker über Moonraker im Heimnetz; von außen nur diese drei Aktionen
const DRUCK_AKTIONEN = { pause: 'pause', weiter: 'resume', abbrechen: 'cancel' };
async function drucker({ aktion } = {}) {
  const basis = process.env.KZ_DRUCKER || 'http://192.168.178.25:7125';
  const hole = async (pfad, opt) => {
    let r;
    try { r = await fetch(basis + pfad, { signal: AbortSignal.timeout(5000), ...opt }); } catch { throw fehler('Drucker nicht erreichbar (ausgeschaltet?)'); }
    if (!r.ok) throw fehler(`Drucker meldet Fehler ${r.status}`);
    return (await r.json()).result;
  };
  if (aktion) {
    if (!Object.hasOwn(DRUCK_AKTIONEN, aktion)) throw fehler('Unbekannte Aktion');
    await hole(`/printer/print/${DRUCK_AKTIONEN[aktion]}`, { method: 'POST' });
  }
  const { status: s } = await hole('/printer/objects/query?print_stats&virtual_sdcard&extruder&heater_bed');
  const anteil = s.virtual_sdcard?.progress || 0, gedruckt = s.print_stats?.print_duration || 0;
  const temp = (t) => (t ? { ist: t.temperature, soll: t.target } : null);
  return {
    zustand: s.print_stats?.state || 'standby', datei: s.print_stats?.filename || '',
    fortschritt: Math.round(anteil * 100), rest: anteil > 0.01 ? Math.round((gedruckt * (1 - anteil)) / anteil) : null,
    duese: temp(s.extruder), bett: temp(s.heater_bed),
  };
}

export const PC_FUNKTIONEN = { drucker, sicherungStand, windowsMeldung, oeffnen, claudeHintergrund, ordnerWaehlen, git, gitInit, commits };
