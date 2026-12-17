// Gemeinsamer, begrenzter Sammler für PC-Brücke und VPS. Keine Gesprächsinhalte aus JSONL übertragen.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
export const MUSTER = [
  ...['permission denied', 'EACCES', 'not permitted', '\\b403\\b', 'unauthorized'].map(regex => ({ regex, kategorie: 'Berechtigung' })),
  ...['not authenticated', 'error getting token source'].map(regex => ({ regex, kategorie: 'Anmeldung' })),
];
export const ORDNER = ['~/.codex/sessions', '~/.gemini/antigravity-cli', '~/.claude/projects'];
const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 24);

export function schwaerzen(wert) {
  return String(wert ?? '')
    .replace(/-----BEGIN [\s\S]*?PRIVATE KEY-----[\s\S]*?(?:-----END [\s\S]*?PRIVATE KEY-----|$)/gi, '[SCHLÜSSEL]')
    .replace(/\b(?:Bearer|Basic)\s+[^\s"',;]+/gi, '[ANMELDUNG]')
    .replace(/((?:["']?)(?:[\w-]*(?:token|secret|password|passwort|schluessel|api[_-]?key|authorization|cookie)[\w-]*)(?:["']?)\s*(?:[:=]|\s)\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}]+)/gi, '$1[GEHEIM]')
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_|ntfy_)[a-z\d_-]{8,}\b/gi, '[TOKEN]')
    .replace(/\beyJ[a-z\d_-]+\.[a-z\d_-]+\.[a-z\d_-]+\b/gi, '[TOKEN]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[URL]')
    .replace(/[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d.-]+\.[a-z]{2,}/gi, '[KONTO]')
    .replace(/\b[a-z\d_+\/-]{32,}={0,2}\b/gi, '[SCHLÜSSEL]');
}

// Nur den geprüften Treffer übertragen: beliebige Ausgaben können Passwörter ohne Label enthalten.
export function fehlerErkennen(text, muster = MUSTER) {
  for (const m of Array.isArray(muster) ? muster.slice(0, 50) : MUSTER) {
    // Konfigurierbare Muster bleiben linear: Literale, Leerraum und Wortgrenzen, keine ReDoS-Ausdrücke.
    if (typeof m.regex !== 'string' || m.regex.length > 120 || /[()[\]{}*+?|^$]/.test(m.regex.replace(/\\b/g, ''))) continue;
    try {
      const treffer = new RegExp(m.regex, 'i').exec(String(text).slice(0, 4096));
      if (treffer) return { kategorie: schwaerzen(m.kategorie || 'Fehler').slice(0, 60), zeile: schwaerzen(treffer[0]).slice(0, 160) };
    } catch {}
  }
  return null;
}

export function prozessKi(name, kommando = '') {
  if (/--(?:type(?:=|\s)|eval\b|listen\b)/i.test(String(kommando || ''))) return null;
  const basis = path.basename(String(name)).replace(/\.exe$/i, '').toLowerCase();
  if (['codex', 'agy', 'claude'].includes(basis)) return basis;
  // Node-Wrapper nur über den Einstiegspunkt erkennen, niemals über einen Prompt oder ein Shell-Skript.
  if (basis !== 'node') return null;
  return /(?:^|[\\/])(codex|agy|claude)(?:\.js|\.mjs)?["']?(?:\s|$)/i.exec(String(kommando || '').split(/\s+--/)[0])?.[1]?.toLowerCase() || null;
}

export async function prozesseLesen() {
  if (process.platform === 'win32') {
    const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; @(Get-CimInstance Win32_Process -Filter \"Name='codex.exe' OR Name='agy.exe' OR Name='claude.exe' OR Name='node.exe'\" | Select-Object Name,ProcessId,CommandLine,@{n='Start';e={if ($_.CreationDate) {$_.CreationDate.ToUniversalTime().ToString('o')}}}) | ConvertTo-Json -Compress"], { windowsHide: true, timeout: 10000, maxBuffer: 4 * 1024 * 1024 });
    return JSON.parse(stdout.replace(/^\uFEFF/, '') || '[]');
  }
  const { stdout } = await exec('ps', ['-eo', 'pid=,lstart=,comm=,args='], { timeout: 5000, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } });
  return stdout.split('\n').flatMap(l => {
    const m = /^\s*(\d+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d{4})\s+(\S+)\s+(.*)$/.exec(l);
    return m ? [{ ProcessId: +m[1], Start: new Date(m[2]).toISOString(), Name: m[3], CommandLine: m[4] }] : [];
  });
}

export function prozessZeilen(prozesse) {
  return (Array.isArray(prozesse) ? prozesse : [prozesse]).flatMap(p => {
    const ki = prozessKi(p.Name, p.CommandLine);
    if (!ki || !Number.isInteger(p.ProcessId) || !Number.isFinite(Date.parse(p.Start))) return [];
    // Prompts und freie Argumente niemals übertragen; Flags/Namen reichen zur Orientierung.
    const kommando = `${ki} ${(String(p.CommandLine || '').match(/--[a-z][a-z-]*/gi) || []).filter(x => !/token|key|secret|password/i.test(x)).slice(0, 12).join(' ')}`.trim();
    return [{ id: `p-${ki}-${p.ProcessId}-${hash(p.Start)}`, name: ki === 'agy' ? 'Antigravity' : ki === 'codex' ? 'Codex' : 'Claude',
      art: 'prozess', pid: p.ProcessId, start: p.Start, ende: null, status: 'läuft', kommando, zeilen: [] }];
  });
}

async function letzteDateien(ordner) {
  const gefunden = [];
  let budget = 12000;
  async function suche(p, tiefe = 0) {
    if (tiefe > 8 || budget <= 0) return;
    let eintraege;
    try { eintraege = await fs.readdir(p, { withFileTypes: true }); } catch (e) { if (tiefe === 0) throw e; return; }
    for (const e of eintraege) {
      if (--budget <= 0) break;
      const f = path.join(p, e.name);
      if (e.isDirectory() && !['node_modules', '.git'].includes(e.name)) await suche(f, tiefe + 1);
      else if (e.isFile() && /\.(jsonl|log)$/i.test(e.name) && !/auth|credential|secret/i.test(e.name)) {
        try { const s = await fs.stat(f); gefunden.push({ pfad: f, zeit: s.mtimeMs, start: s.birthtimeMs || s.mtimeMs }); } catch {}
      }
    }
  }
  await suche(ordner);
  return gefunden.sort((a, b) => b.zeit - a.zeit).slice(0, 6);
}

export async function logLesen(datei, muster = MUSTER) {
  const h = await fs.open(datei, 'r');
  try {
    const stat = await h.stat(), laenge = Math.min(stat.size, 32768), buf = Buffer.alloc(laenge);
    await h.read(buf, 0, laenge, stat.size - laenge);
    let zeilen = buf.toString('utf8').split(/\r?\n/);
    if (stat.size > laenge) zeilen.shift();
    let fehler = null;
    const aus = [];
    for (const zeile of zeilen.slice(-100)) {
      let text = zeile;
      if (/\.jsonl$/i.test(datei)) {
        let j;
        try { j = JSON.parse(zeile); } catch { continue; }
        // Freie Nutzer-/Assistententexte und Tool-Aufrufe sind keine Fehlerbelege.
        if (j.type === 'error' || j.level === 'error') text = typeof j.message === 'string' ? j.message : JSON.stringify(j.error || '');
        else if (j.type === 'response_item' && j.payload?.type === 'function_call_output') text = String(j.payload.output || '');
        else if (j.type === 'user' && Array.isArray(j.message?.content)) text = j.message.content.filter(c => c.type === 'tool_result' && c.is_error).map(c => typeof c.content === 'string' ? c.content : '').join('\n');
        else continue;
      }
      const f = fehlerErkennen(text, muster);
      if (f) { fehler = f; aus.push(`${f.kategorie}: ${f.zeile}`); }
      else if (/\b(?:error|failed|exception|fehler)\b/i.test(text)) { fehler ||= { kategorie: 'Fehler', zeile: 'Fehlermeldung im Log (Inhalt lokal prüfen)' }; aus.push(fehler.zeile); }
      else if (zeile.trim()) aus.push('Logzeile vorhanden (Inhalt bleibt lokal)');
    }
    return { fehler, zeilen: aus.slice(-8) };
  } finally { await h.close(); }
}

export async function sammeln(ein = {}, vorher = [], prozessLeser = prozesseLesen) {
  const stand = new Date().toISOString(), hinweise = [], laeufe = [];
  let prozesseOk = false;
  try { laeufe.push(...prozessZeilen(await prozessLeser())); prozesseOk = true; }
  catch { hinweise.push('Prozessliste nicht lesbar; Prozessstatus bleibt unbekannt.'); }
  for (const alt of vorher.filter(x => x.art === 'prozess')) {
    if (!laeufe.some(x => x.id === alt.id)) laeufe.push(alt.status === 'läuft'
      ? { ...alt, status: prozesseOk ? 'fertig' : 'unbekannt', ende: prozesseOk ? stand : null, hinweis: 'Prozess nicht mehr nachweisbar; Exitcode unbekannt.' }
      : alt);
  }
  for (const o of (Array.isArray(ein.ordner) ? ein.ordner : ORDNER).slice(0, 12)) {
    if (typeof o !== 'string') continue;
    const ordner = o.replace(/^~(?=[\\/]|$)/, os.homedir());
    try {
      for (const f of await letzteDateien(ordner)) {
        const log = await logLesen(f.pfad, ein.muster || MUSTER);
        if (!log.zeilen.length) continue;
        const name = /antigravity|gemini|agy/i.test(f.pfad) ? 'Antigravity' : /codex/i.test(f.pfad) ? 'Codex' : /claude/i.test(f.pfad) ? 'Claude' : 'KI-Log';
        laeufe.push({ id: `l-${hash(f.pfad)}`, name, art: 'log', start: new Date(f.start).toISOString(), ende: new Date(f.zeit).toISOString(),
          status: log.fehler ? 'fehlgeschlagen' : 'unbekannt', datei: schwaerzen(path.basename(f.pfad)), ...log,
          hinweis: 'Log-Beobachtung; keinem Prozess sicher zugeordnet. Fehler kann inzwischen behoben sein.' });
      }
    } catch { hinweise.push(`Logordner ${schwaerzen(o)} nicht lesbar.`); }
  }
  return { stand, hinweise, laeufe: laeufe.slice(0, 100) };
}
