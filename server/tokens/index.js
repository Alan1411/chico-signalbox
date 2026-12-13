// Token-Verbrauch aller KIs: jede Quelle einzeln einlesen (Fehler bleiben bei ihrer Quelle),
// Cache pro Datei in cache/tokens.json, Ergebnis als kompakte Zeilen pro Tag/Stunde/KI/Modell/Projekt.
// Auf dem VPS (KZ_HOST) kommen die PC-Zahlen von der PC-Brücke (cache/tokens-pc.json), dazu die eigenen
// Claude/Codex-Logs des VPS (VPS-Claude).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { route, bus, rechnerId } from '../router.js';
import { ROOT, lesen } from '../store.js';
import { OEFFENTLICH } from '../login.js';
import { limitsPruefen } from '../meldungen.js';

const limitsMelden = () => { try { limitsPruefen(antwort()); } catch (e) { console.error('Limit-Prüfung:', e.message); } };
import * as claude from './claude.js';
import * as codex from './codex.js';
import * as agy from './antigravity.js';
import { rtkLesen } from './rtk.js';

const CACHE = process.env.KZ_CACHE ? path.resolve(process.env.KZ_CACHE) : path.join(ROOT, 'cache', 'tokens.json');
const CACHE_VERSION = 3;
let cache = { version: CACHE_VERSION, claude: {}, codex: {}, antigravity: {} };
try {
  const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  if (c.version === CACHE_VERSION) cache = c;
} catch {}

let quellen = {};
let rtk = { ok: false, fehler: 'noch nicht gelesen', tage: [] };
let rtkZeit = 0;
let letzterScan = 0;
let laeuft = null;
let ergebnis = null;
let ergebnisSchluessel = '';

async function quelleLesen(name, wurzel, finden, lesenFn, extra) {
  const q = { ok: false, fehler: null, dateien: 0, datensaetze: 0, pfad: wurzel };
  if (!wurzel || !fs.existsSync(wurzel)) { q.fehler = `Ordner nicht gefunden: ${wurzel || '(nicht eingestellt)'}`; cache[name] = {}; return q; }
  const neu = {};
  const fehler = [];
  for (const d of finden(wurzel)) {
    try { neu[d] = await lesenFn(d, cache[name][d], extra); } catch (e) { fehler.push(`${path.basename(d)}: ${e.message}`); if (cache[name][d]) neu[d] = cache[name][d]; }
  }
  cache[name] = neu;
  q.dateien = Object.keys(neu).length;
  q.datensaetze = Object.values(neu).reduce((n, c) => n + Object.keys(c.saetze).length, 0);
  q.ok = true;
  if (fehler.length) q.fehler = `${fehler.length} Datei(en) nicht lesbar: ${fehler.slice(0, 3).join('; ')}`;
  if (q.dateien === 0) q.fehler = 'Keine Logdateien gefunden';
  return q;
}

// Auf dem VPS gelten die Pfade aus den Einstellungen (PC-Pfade) nicht, dort zählen die eigenen Logs
const vpsPfade = () => ({ claudeLogs: path.join(os.homedir(), '.claude', 'projects'), codexLogs: path.join(os.homedir(), '.codex', 'sessions'), agyLogs: null });

export async function scannen(pfade = OEFFENTLICH ? vpsPfade() : lesen('einstellungen').daten.pfade) {
  if (laeuft) return laeuft;
  laeuft = (async () => {
    const start = Date.now();
    const q = {};
    q.claude = await quelleLesen('claude', pfade.claudeLogs, claude.dateienFinden, claude.dateiLesen).catch((e) => ({ ok: false, fehler: e.message }));
    q.codex = await quelleLesen('codex', pfade.codexLogs, codex.dateienFinden, codex.dateiLesen).catch((e) => ({ ok: false, fehler: e.message }));
    // aktuellstes Codex-Limit (aus rate_limits)
    const limits = Object.values(cache.codex).map((c) => c.limit).filter(Boolean).sort((a, b) => String(a.zeit).localeCompare(String(b.zeit)));
    if (q.codex) q.codex.limit = limits.at(-1) || null;
    q.antigravity = await quelleLesen('antigravity', pfade.agyLogs, agy.dateienFinden, agy.dateiLesen, agy.ordnerKarte(pfade.agyLogs))
      .catch((e) => ({ ok: false, fehler: e.message }));
    q.antigravity.experimentell = true;
    if (!OEFFENTLICH && Date.now() - rtkZeit > 10 * 60 * 1000) { rtk = await rtkLesen(); rtkZeit = Date.now(); }
    q.rtk = { ok: rtk.ok, fehler: rtk.fehler, gesamt: rtk.gesamt };
    quellen = q;
    letzterScan = Date.now();
    q.dauerMs = Date.now() - start;
    try {
      fs.mkdirSync(path.dirname(CACHE), { recursive: true });
      fs.writeFileSync(CACHE + '.tmp', JSON.stringify(cache));
      fs.renameSync(CACHE + '.tmp', CACHE);
    } catch {}
  })().finally(() => { laeuft = null; });
  return laeuft;
}

const norm = (p) => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

// Ordner einer Session → Projekt-ID (längster passender Projektordner), sonst „~Ordnername“
export function projektZuordner(projekte) {
  const liste = projekte.filter((p) => p.ordner).map((p) => [norm(p.ordner), p.id]).sort((a, b) => b[0].length - a[0].length);
  const memo = new Map();
  return (cwd) => {
    if (memo.has(cwd)) return memo.get(cwd);
    const n = norm(cwd);
    let id = liste.find(([o]) => n === o || n.startsWith(o + '\\'))?.[1];
    if (!id) id = !n || n.includes('scratch-workspaces') || n.includes('\\temp\\') ? '~ohne' : `~${path.win32.basename(cwd)}`;
    memo.set(cwd, id);
    return id;
  };
}

const p2 = (n) => String(n).padStart(2, '0');
// Zeilen: [tag, stunde, ki, modell, projekt, input, output, cacheWrite, cacheRead, anfragen]
export function zusammenfassen(c, projekte) {
  const projekt = projektZuordner(projekte);
  const zeilen = new Map();
  const sitzungen = {};
  for (const ki of ['claude', 'codex', 'antigravity']) {
    const gesehen = new Set();
    for (const [datei, d] of Object.entries(c[ki] || {}).sort(([a], [b]) => a.localeCompare(b))) {
      for (const s of Object.values(d.saetze)) {
        if (gesehen.has(s[0])) continue; // gleiche Nachricht in mehreren Dateien (fortgesetzte Sessions)
        gesehen.add(s[0]);
        const z = new Date(s[1]);
        const tag = `${z.getFullYear()}-${p2(z.getMonth() + 1)}-${p2(z.getDate())}`;
        const pr = projekt(s[3]);
        const k = `${tag}|${z.getHours()}|${ki}|${s[2]}|${pr}`;
        let r = zeilen.get(k);
        if (!r) zeilen.set(k, (r = [tag, z.getHours(), ki, s[2], pr, 0, 0, 0, 0, 0]));
        r[5] += s[4]; r[6] += s[5]; r[7] += s[6]; r[8] += s[7]; r[9] += 1;
        ((sitzungen[tag] ||= {})[datei] = 1);
      }
    }
  }
  return { zeilen: [...zeilen.values()], sitzungen: Object.fromEntries(Object.entries(sitzungen).map(([t, m]) => [t, Object.keys(m).length])) };
}

// ändert sich, sobald eine Logdatei wächst/ersetzt wird oder rtk neue Werte hat
const signatur = () => JSON.stringify([['claude', 'codex', 'antigravity'].map((k) => Object.entries(cache[k] || {}).map(([d, c]) => `${d}:${c.size}:${c.mtime}`)), rtk.gesamt]);

function eigeneAntwort(projekte) {
  const schluessel = `${letzterScan}|${projekte.map((p) => `${p.id}=${p.ordner}`).join(';')}`;
  if (schluessel !== ergebnisSchluessel) {
    const z = zusammenfassen(cache, projekte);
    ergebnis = { stand: new Date(letzterScan).toISOString(), quellen, zeilen: z.zeilen, sitzungen: z.sitzungen, rtk: rtk.tage };
    ergebnisSchluessel = schluessel;
  }
  return ergebnis;
}

// Die Einstellungen kommen vom Server: läuft der woanders (Linux), stehen dort seine Ordner, die es am PC nicht gibt
// Ersetzt wird nur der Standard-Ordner eines anderen Rechners; selbst eingestellte Ordner bleiben (mit Fehlermeldung)
export function pcPfade(pfade = {}) {
  const standard = { claudeLogs: '.claude/projects', codexLogs: '.codex/sessions', agyLogs: '.gemini/antigravity-cli' };
  return Object.fromEntries(Object.entries(standard).map(([k, ende]) => {
    const p = pfade[k];
    const fremd = p && !fs.existsSync(p) && p.replace(/\\/g, '/').replace(/\/+$/, '').endsWith(`/${ende}`);
    return [k, fremd ? path.join(os.homedir(), ...ende.split('/')) : p];
  }));
}

// Paket, das die PC-Brücke hochlädt (Projekt-Zuordnung mit den Projekten vom VPS)
export async function pcPaket(pfade, projekte) {
  await scannen(pcPfade(pfade));
  ergebnisSchluessel = '';
  return eigeneAntwort(projekte);
}

const PC_DATEI = path.join(path.dirname(CACHE), 'tokens-pc.json');
// Ein Paket je Rechner; die Anzeige zählt alle zusammen. Alte Datei (ein Paket) wird als „~alt“ übernommen (so heißt kein Rechner)
let rechner = {};
try { const d = JSON.parse(fs.readFileSync(PC_DATEI, 'utf8')); rechner = d.rechner || { '~alt': d }; } catch {}

export function zusammen(pakete) {
  if (!pakete.length) return null;
  const nach = [...pakete].sort((a, b) => String(a.empfangen).localeCompare(String(b.empfangen)));
  const quellen = {}, sitzungen = {}, rtk = {};
  for (const p of nach) {
    for (const [n, q] of Object.entries(p.quellen || {})) if (!quellen[n]?.ok || q?.ok) quellen[n] = q;
    for (const [t, n] of Object.entries(p.sitzungen || {})) sitzungen[t] = (sitzungen[t] || 0) + n;
    for (const d of p.rtk || []) {
      const r = (rtk[d.tag] ||= { tag: d.tag, gespart: 0, befehle: 0 });
      r.gespart += d.gespart || 0; r.befehle += d.befehle || 0;
    }
  }
  return {
    stand: nach.map((p) => p.stand).filter(Boolean).sort().at(-1), empfangen: nach.at(-1).empfangen,
    quellen, sitzungen, zeilen: nach.flatMap((p) => p.zeilen), rtk: Object.values(rtk).sort((a, b) => a.tag.localeCompare(b.tag)),
  };
}

function antwort() {
  const pc = zusammen(Object.values(rechner));
  const eigen = eigeneAntwort(lesen('projekte').daten.projekte);
  if (!OEFFENTLICH) return eigen;
  const ohnePc = { ok: false, fehler: 'Noch keine Daten vom PC (PC-Brücke starten)' };
  const sitzungen = { ...(pc?.sitzungen || {}) };
  for (const [t, n] of Object.entries(eigen.sitzungen)) sitzungen[t] = (sitzungen[t] || 0) + n;
  return {
    stand: pc?.stand || eigen.stand,
    pcEmpfangen: pc?.empfangen || null,
    quellen: { claude: ohnePc, codex: ohnePc, antigravity: ohnePc, rtk: ohnePc, ...pc?.quellen, vps: eigen.quellen.claude },
    zeilen: [...(pc?.zeilen || []), ...eigen.zeilen],
    sitzungen,
    rtk: pc?.rtk || [],
  };
}

route('POST', '/api/bruecke/tokens', async ({ req, body, json }) => {
  if (OEFFENTLICH && req.sitzung?.art !== 'schluessel') return json(403, { fehler: 'Nur mit API-Schlüssel' });
  const d = await body();
  if (!Array.isArray(d.zeilen) || typeof d.quellen !== 'object') return json(400, { fehler: 'Kein Token-Paket' });
  // derselbe Rechner schickte vorher ohne Namen (ältere Brücke): sonst würde er doppelt gezählt
  if (d.geraet) delete rechner[req.sitzung?.id];
  delete rechner['~alt'];
  rechner[rechnerId(req, d.geraet)] = { stand: d.stand, quellen: d.quellen, zeilen: d.zeilen, sitzungen: d.sitzungen || {}, rtk: d.rtk || [], empfangen: new Date().toISOString() };
  fs.mkdirSync(path.dirname(PC_DATEI), { recursive: true });
  fs.writeFileSync(PC_DATEI + '.tmp', JSON.stringify({ rechner }));
  fs.renameSync(PC_DATEI + '.tmp', PC_DATEI);
  bus.dispatchEvent(new Event('tokens'));
  limitsMelden();
  return json(200, { ok: true, zeilen: d.zeilen.length });
});

route('GET', '/api/tokens', async ({ url, json }) => {
  if (!letzterScan || url.searchParams.has('neu')) await scannen();
  else if (Date.now() - letzterScan > 30000) scannen().then(() => bus.dispatchEvent(new Event('tokens')));
  return json(200, antwort());
});

// Beim Start einlesen und dann jede Minute auf neue Daten prüfen
if (!process.env.KZ_KEIN_SCAN) {
  scannen().catch((e) => console.error('Token-Scan:', e));
  setInterval(async () => {
    const vorher = signatur();
    await scannen().catch(() => {});
    if (signatur() !== vorher) { bus.dispatchEvent(new Event('tokens')); limitsMelden(); }
  }, 60000).unref();
}
