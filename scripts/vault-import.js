// Einmaliger Import: Projektnotizen aus Obsidian (Projekte/) → data/projekte.json.
// Bereits vorhandene Projekte (gleiche ID) werden übersprungen, das Skript kann also mehrfach laufen.
// Aufruf: node scripts/vault-import.js
import fs from 'node:fs';
import path from 'node:path';
import { DATA, aendern, lesen, id } from '../server/store.js';
import { pfad } from '../server/konfig.js';

const VAULT = lesen('einstellungen').daten.pfade.obsidianVault;
// Die eigene Projektliste liegt in data/vault-import.json (nicht in Git). Felder je Eintrag: id, name, status, prioritaet,
// fortschritt, beschreibung, naechster, tags, ordner ("~/…" oder "{vault}"), obsidian, notizen[], erledigt[], aufgaben[[text, wer]]
const LISTE = path.join(DATA, 'vault-import.json');
if (!fs.existsSync(LISTE)) { console.log(`Nichts zu importieren: ${LISTE} gibt es nicht.`); process.exit(0); }
const PROJEKTE = JSON.parse(fs.readFileSync(LISTE, 'utf8'));
for (const p of PROJEKTE) if (p.ordner) p.ordner = p.ordner === '{vault}' ? VAULT : pfad(p.ordner);

function mtime(rel) {
  try { return fs.statSync(path.join(VAULT, rel)).mtime.toISOString(); } catch { return new Date().toISOString(); }
}

const neu = [];
const verlauf = [];
aendern('projekte', (d) => {
  for (const q of PROJEKTE) {
    if (d.projekte.some((p) => p.id === q.id)) continue;
    const zeiten = (q.notizen || [q.obsidian?.replace(/^Projekte\//, '').replace(/\.md$/, '')]).filter(Boolean).map((n) => mtime(`Projekte/${n}.md`)).sort();
    const zuletzt = zeiten.at(-1) || new Date().toISOString();
    const notizen = q.notizen ? `Zusammengefasst aus diesen Obsidian-Notizen:\n${q.notizen.map((n) => `- [[${n}]]`).join('\n')}` : '';
    const aufgaben = [
      ...(q.erledigt || []).map((t) => ({ id: id('a'), text: t, fertig: true, erledigt: zuletzt, faellig: null, wer: 'claude', erstellt: zuletzt, aktualisiert: zuletzt })),
      ...(q.aufgaben || []).map(([t, w]) => ({ id: id('a'), text: t, fertig: false, erledigt: null, faellig: null, wer: w, erstellt: zuletzt, aktualisiert: zuletzt })),
    ];
    const p = {
      id: q.id, name: q.name, beschreibung: q.beschreibung, status: q.status, prioritaet: q.prioritaet, fortschritt: q.fortschritt,
      naechster: q.naechster, tags: q.tags, ordner: q.ordner || null, obsidian: q.obsidian || null, archiviert: false,
      erstellt: zeiten[0] || zuletzt, aktualisiert: zuletzt, notizen, aufgaben,
    };
    d.projekte.push(p);
    neu.push(p);
    verlauf.push({ id: id('v'), zeit: zuletzt, wer: 'claude', text: `Aus Obsidian übernommen: Status ${p.status}, ${p.fortschritt} %`, projekt: p.id, art: 'projekt', daten: { status: p.status, fortschritt: p.fortschritt } });
  }
});
if (verlauf.length) aendern('verlauf', (v) => { v.eintraege.push(...verlauf); v.eintraege.sort((a, b) => a.zeit.localeCompare(b.zeit)); });
console.log(`${neu.length} Projekte übernommen${neu.length ? ': ' + neu.map((p) => p.name).join(', ') : ''}.`);
