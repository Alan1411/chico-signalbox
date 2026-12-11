import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { route } from './router.js';
import { ROOT, lesen } from './store.js';
import { OEFFENTLICH } from './login.js';
import { melden } from './meldungen.js';
import { sammeln, schwaerzen } from './laeufe-scan.js';

const CACHE = process.env.KZ_LAEUFE_CACHE || path.join(ROOT, 'cache', 'laeufe.json');
let pc = null, eigen = { stand: null, laeufe: [], hinweise: [] }, scan;
try {
  const d = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  pc = { ...paketPruefen(d), empfangen: Number.isFinite(Date.parse(d.empfangen)) ? d.empfangen : d.stand };
} catch {}

export function paketPruefen(d) {
  if (!d || !Array.isArray(d.laeufe) || d.laeufe.length > 100 || !Number.isFinite(Date.parse(d.stand))) throw new Error('Kein Lauf-Paket');
  const text = (s, max = 300) => schwaerzen(typeof s === 'string' ? s : '').slice(0, max);
  return { stand: new Date(d.stand).toISOString(), hinweise: (Array.isArray(d.hinweise) ? d.hinweise : []).slice(0, 20).map(s => text(s)),
    laeufe: d.laeufe.map(x => {
      if (!x || !/^[\w-]{1,100}$/.test(x.id) || !['läuft', 'fertig', 'fehlgeschlagen', 'unbekannt'].includes(x.status) || !['prozess', 'log', 'auftrag'].includes(x.art)
        || !Number.isFinite(Date.parse(x.start)) || (x.ende && !Number.isFinite(Date.parse(x.ende)))) throw new Error('Ungültiger Lauf');
      return { id: x.id, name: text(x.name, 60), art: x.art, pid: Number.isInteger(x.pid) ? x.pid : null, start: new Date(x.start).toISOString(),
        ende: x.ende ? new Date(x.ende).toISOString() : null, status: x.status, kommando: text(x.kommando), datei: text(x.datei), hinweis: text(x.hinweis),
        zeilen: (Array.isArray(x.zeilen) ? x.zeilen : []).slice(-8).map(s => text(s)),
        fehler: x.fehler ? { kategorie: text(x.fehler.kategorie, 60), zeile: text(x.fehler.zeile) } : null };
    }) };
}

function fehlerMelden(paket, quelle) {
  for (const l of paket.laeufe) if (l.fehler) {
    // Nur Diagnose/Kategorie auf den öffentlichen ntfy-Kanal, keine Kommandos oder Log-Inhalte.
    const schluessel = crypto.createHash('sha256').update(`${quelle}|${l.id}|${l.fehler.kategorie}|${l.fehler.zeile}`).digest('hex');
    melden({ titel: `Lauf-Fehler (${quelle}): ${l.name}`, text: `${l.fehler.kategorie}. Details in der Kommandozentrale unter Läufe.`, schluessel: `lauf|${schluessel}` });
  }
}

export async function lokalScannen() {
  if (scan) return scan;
  scan = (async () => {
    const ein = lesen('einstellungen').daten.laeufe || {};
    eigen = await sammeln(OEFFENTLICH ? { ...ein, ordner: ['~/.claude/projects'] } : ein, eigen.laeufe);
    if (OEFFENTLICH) {
      try {
        const auftraege = JSON.parse(fs.readFileSync(path.join(ROOT, 'cache', 'vps-laeufe.json'), 'utf8'));
        for (const l of paketPruefen({ stand: eigen.stand, laeufe: auftraege }).laeufe) {
          if (l.status === 'läuft') { try { process.kill(l.pid, 0); } catch { l.status = 'unbekannt'; l.hinweis = 'Dienst neu gestartet oder Prozess beendet; Exitcode unbekannt.'; } }
          eigen.laeufe.push(l);
        }
      } catch (e) { if (e.code !== 'ENOENT') eigen.hinweise.push('VPS-Auftragsstatus nicht lesbar.'); }
    }
    fehlerMelden(eigen, OEFFENTLICH ? 'VPS' : 'PC');
  })().finally(() => { scan = null; });
  return scan;
}

export function monitorStatus() {
  const quelle = (p, name) => ({ quelle: name, stand: p?.stand || null, empfangen: p?.empfangen || null,
    veraltet: !p?.stand || Date.now() - Date.parse(p.stand) > 60000 || Date.now() - Date.parse(p.empfangen || p.stand) > 60000,
    hinweise: p?.hinweise || ['Noch keine Daten; PC-Brücke neu starten.'] });
  const quellen = OEFFENTLICH ? [quelle(pc, 'PC'), quelle(eigen, 'VPS')] : [quelle(eigen, 'PC')];
  return { quellen, laeufe: [...(OEFFENTLICH ? (pc?.laeufe || []).map(l => ({ ...l, quelle: 'PC' })) : []),
    ...eigen.laeufe.map(l => ({ ...l, quelle: OEFFENTLICH ? 'VPS' : 'PC' }))].map(l => ({ ...l,
      veraltet: quellen.find(q => q.quelle === l.quelle).veraltet,
      laufzeit: Math.max(0, Math.floor((Date.parse(l.ende || quellen.find(q => q.quelle === l.quelle).stand) - Date.parse(l.start)) / 1000)) }))
      .sort((a, b) => Number(!!b.fehler) - Number(!!a.fehler) || Date.parse(b.start) - Date.parse(a.start)) };
}

export function monitorText(d) {
  return [...d.quellen.map(q => `${q.quelle}: ${q.veraltet ? 'Daten veraltet / fehlen' : 'aktuell'} · Stand ${q.stand ? new Date(q.stand).toLocaleString('de-DE') : '–'}${q.hinweise.length ? '\n  ' + q.hinweise.join('\n  ') : ''}`),
    ...d.laeufe.map(l => `${l.name} (${l.quelle}, ${l.art}${l.pid ? ', PID ' + l.pid : ''}): ${l.veraltet ? 'Stand veraltet, zuletzt ' : ''}${l.status}\n  Start: ${new Date(l.start).toLocaleString('de-DE')} · Laufzeit: ${l.laufzeit} s${l.fehler ? '\n  ' + l.fehler.kategorie + ': ' + l.fehler.zeile : ''}${l.hinweis ? '\n  ' + l.hinweis : ''}${l.zeilen.length ? '\n  ' + l.zeilen.join('\n  ') : ''}`),
    ...(!d.laeufe.length ? ['Keine Läufe erfasst.'] : [])].join('\n');
}

route('GET', '/api/laeufe', async ({ json }) => {
  if (!eigen.stand) await lokalScannen();
  return json(200, monitorStatus());
});
route('POST', '/api/bruecke/laeufe', async ({ req, body, json }) => {
  if (OEFFENTLICH && req.sitzung?.art !== 'schluessel') return json(403, { fehler: 'Nur mit API-Schlüssel' });
  let paket;
  try { paket = paketPruefen(await body(512 * 1024)); } catch { return json(400, { fehler: 'Ungültiges Lauf-Paket' }); }
  pc = { ...paket, empfangen: new Date().toISOString() };
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE + '.tmp', JSON.stringify(pc), { mode: 0o600 });
  fs.renameSync(CACHE + '.tmp', CACHE);
  fehlerMelden(pc, 'PC');
  return json(200, { ok: true });
});

// Läuft im bestehenden Server, kein eigener Dienst. CLI und Tests starten keine Hintergrundarbeit.
export function monitorStarten() {
  const runde = () => lokalScannen().catch(() => { eigen.hinweise = ['Lauf-Scan fehlgeschlagen.']; eigen.stand = null; });
  runde();
  setInterval(runde, 15000).unref();
}
