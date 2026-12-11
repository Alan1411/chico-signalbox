#!/usr/bin/env node
// VPS-Claude: arbeitet neue Eingangs-Punkte auf dem VPS ab (Dienst vps-claude, siehe scripts/vps-claude.service).
// Wann, steht in den Einstellungen („vpsClaude“): aus | pcAus (nur wenn die PC-Brücke nicht verbunden ist) | immer.
// Er darf nur kz.js benutzen, im Repo lesen und im Obsidian-Vault schreiben. Code am PC fasst er nicht an.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lesen } from '../server/store.js';
import { ausfuehren } from '../server/aktionen.js';
import { fehlerErkennen, schwaerzen } from '../server/laeufe-scan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VAULT = process.env.KZ_VAULT || '';
const MODELL = process.env.KZ_VPS_MODELL || 'sonnet';
const WARTEN_MS = 60 * 1000; // Man kann den Punkt noch kurz ändern oder ein Bild anhängen
const ZEITLIMIT_MS = 15 * 60 * 1000;
const MAX_VERSUCHE = 3;
const log = (t) => console.log(`${new Date().toLocaleString('de-DE')}  ${t}`);

// Merkt sich Versuche und den laufenden Punkt auch über einen Neustart hinweg
const STAND = path.join(ROOT, 'cache', 'vps-claude.json');
const LAEUFE = path.join(ROOT, 'cache', 'vps-laeufe.json');
function laufSchreiben(lauf) {
  let liste = [];
  try { liste = JSON.parse(fs.readFileSync(LAEUFE, 'utf8')); } catch {}
  liste = [lauf, ...liste.filter(x => x.id !== lauf.id)].slice(0, 30);
  fs.mkdirSync(path.dirname(LAEUFE), { recursive: true });
  fs.writeFileSync(LAEUFE + '.tmp', JSON.stringify(liste), { mode: 0o600 });
  fs.renameSync(LAEUFE + '.tmp', LAEUFE);
}
function standLesen() { try { return JSON.parse(fs.readFileSync(STAND, 'utf8')); } catch { return { versuche: {}, naechster: {}, laufend: null }; } }
function standSchreiben(s) { fs.mkdirSync(path.dirname(STAND), { recursive: true }); fs.writeFileSync(STAND, JSON.stringify(s)); }
const status = (id) => lesen('eingang').daten.eintraege.find((x) => x.id === id)?.status;

function pcVerbunden() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'cache', 'bruecke.json'), 'utf8')).verbunden === true; } catch { return false; }
}

function auftrag(e) {
  return `Du bist der VPS-Claude der Kommandozentrale und läufst auf dem Server deines Auftraggebers, ohne Zugriff auf dessen PC.
Lies zuerst CLAUDE.md in diesem Ordner. Arbeite dann genau diesen einen Eingangs-Punkt ab:

ID: ${e.id}
Art: ${e.art} · Wichtigkeit: ${e.wichtigkeit}${e.projekt ? ` · Projekt: ${e.projekt}` : ''}
Text:
${e.text}
${e.anhaenge?.length ? `Anhänge (mit Read ansehen): ${e.anhaenge.map((a) => path.join(ROOT, 'data', a)).join(', ')}` : ''}

Was du darfst: node kz.js … (Projekte, Aufgaben, Verlauf, Ablage, Eingang), Dateien in diesem Ordner lesen,
Notizen im Obsidian-Vault ${VAULT || '(nicht eingestellt)'} lesen und anlegen/ergänzen (dort zuerst suchen, vorhandene Notizen ergänzen).
Was du nicht kannst: Code-Projekte auf dem PC ändern. Braucht der Punkt das, lege eine Aufgabe im passenden Projekt an
(node kz.js aufgabe neu <projekt-id> "…" --fuer claude) und schließe den Punkt mit "verschoben" ab.
Fragen beantwortest du im Ergebnis. Schreib alles auf Deutsch, kurz und klar.

Am Ende MUSS der Punkt abgeschlossen sein:
node kz.js eingang erledigt ${e.id} --ergebnis "…"   oder   node kz.js eingang verschoben ${e.id} --projekt <id> --ergebnis "…"`;
}

function claude(e) {
  return new Promise((ok) => {
    // Lesen nur im Repo und im Vault, schreiben nur im Vault (Pfadregeln: // = absoluter Pfad;
    // Read gilt auch für Glob/Grep, Edit auch für Write)
    const v = VAULT ? `/${VAULT.replace(/\/+$/, '')}/**` : null;
    const rechte = ['Bash(node kz.js:*)', 'Read(./**)', ...(v ? [`Read(${v})`, `Edit(${v})`] : [])];
    const args = ['-p', auftrag(e), '--model', MODELL, '--allowedTools', ...rechte];
    if (VAULT) args.push('--add-dir', VAULT);
    const p = spawn('claude', args, { cwd: ROOT, env: { ...process.env, KZ_WER: 'claude' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const lauf = { id: `v-${Date.now()}-${e.id}`, name: 'VPS-Claude', art: 'auftrag', pid: p.pid || null,
      start: new Date().toISOString(), ende: null, status: 'läuft', zeilen: [] };
    laufSchreiben(lauf);
    let aus = '';
    const aufnehmen = c => {
      aus = (aus + c).slice(-32768);
      const f = fehlerErkennen(aus, lesen('einstellungen').daten.laeufe?.muster);
      if (f) { lauf.fehler = f; lauf.zeilen = [`${f.kategorie}: ${f.zeile}`]; laufSchreiben(lauf); }
    };
    p.stdout.on('data', aufnehmen);
    p.stderr.on('data', aufnehmen);
    const t = setTimeout(() => p.kill('SIGTERM'), ZEITLIMIT_MS);
    let fertig = false;
    const abschliessen = (code, text = aus) => {
      if (fertig) return;
      fertig = true;
      clearTimeout(t);
      Object.assign(lauf, { ende: new Date().toISOString(), status: code === 0 ? 'fertig' : 'fehlgeschlagen' });
      if (code !== 0 && !lauf.fehler) lauf.fehler = { kategorie: 'Prozess', zeile: `Exitcode ${code ?? 'Signal / Zeitlimit'}` };
      laufSchreiben(lauf);
      ok({ code, aus: text });
    };
    p.on('error', () => abschliessen(-1, 'Claude konnte nicht gestartet werden'));
    p.on('close', code => abschliessen(code));
  });
}

// nicht abgeschlossen → wieder freigeben (später neuer Versuch), nach MAX_VERSUCHE bleibt er liegen
function nichtGeschafft(s, id, grund) {
  const n = s.versuche[id] || 0;
  if (n < MAX_VERSUCHE) {
    s.naechster[id] = Date.now() + n * 5 * 60 * 1000;
    ausfuehren('eingang.update', { id, status: 'neu' }, 'claude');
  } else ausfuehren('verlauf.neu', { text: `VPS-Claude hat Eingang ${id} nach ${n} Versuchen aufgegeben: ${grund}` }, 'claude');
}

async function runde() {
  const modus = lesen('einstellungen').daten.vpsClaude || 'pcAus';
  if (modus === 'aus' || (modus === 'pcAus' && pcVerbunden())) return;
  const s = standLesen();
  const e = lesen('eingang').daten.eintraege.find((x) => x.status === 'neu' && (s.versuche[x.id] || 0) < MAX_VERSUCHE
    && Date.now() > (s.naechster[x.id] || 0) && Date.now() - Date.parse(x.erstellt) > WARTEN_MS);
  if (!e) return;
  s.versuche[e.id] = (s.versuche[e.id] || 0) + 1;
  s.laufend = e.id;
  standSchreiben(s);
  ausfuehren('eingang.update', { id: e.id, status: 'gelesen' }, 'claude'); // zeigt dir (und PC-Sessions), dass sich jemand kümmert
  log(`Bearbeite ${e.id} (Versuch ${s.versuche[e.id]})`);
  const r = await claude(e);
  const st = status(e.id);
  log(`Fertig ${e.id} (Code ${r.code}, Status ${st})`);
  if (st === 'gelesen') nichtGeschafft(s, e.id, `Code ${r.code}; Diagnose im Lauf-Monitor`);
  s.laufend = null;
  standSchreiben(s);
}

// Absturz oder Neustart mitten in einem Punkt: wieder freigeben
const start = standLesen();
if (start.laufend && status(start.laufend) === 'gelesen') { nichtGeschafft(start, start.laufend, 'Dienst wurde neu gestartet'); start.laufend = null; standSchreiben(start); }

log(`VPS-Claude läuft (Modell ${MODELL}).`);
for (;;) {
  try { await runde(); } catch (err) { log(`Fehler: ${schwaerzen(err.message)}`); }
  await new Promise((r) => setTimeout(r, 30000));
}
