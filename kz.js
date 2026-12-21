#!/usr/bin/env node
// kz – Daten der Chico Signalbox sicher ändern (für Claude, Codex, Antigravity und dich).
// Schreibt über dieselben Aktionen wie die App: Backup, atomar, Sperre, Verlaufseintrag.
import { ausfuehren } from './server/aktionen.js';
import { lesen, DATA, STANDARD } from './server/store.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { monitorStatus, monitorText, lokalScannen } from './server/laeufe.js';
import { BEWERBUNG_SPALTEN, BEWERBUNG_ZUSATZ } from './web/bewerbungen-modell.js';
import { fristenSortiert, wannText, rhythmusText } from './web/fristen-modell.js';
import { briefingBauen, briefingSenden, heuteBerlin } from './server/briefing.js';
import { zeileLesen } from './server/tokens/claude.js';

const HILFE = `kz – Chico Signalbox von der Kommandozeile

Projekte
  kz projekt liste [--status läuft] [--alle]
  kz projekt zeige <id>
  kz projekt neu "Name" [--ordner <pfad>] [--status idee] [--prioritaet mittel] [--tags a,b]
                        [--beschreibung "..."] [--obsidian "Projekte/Name.md"] [--dateien "Claude/Thema/Ordner"]
  kz projekt update <id> [--status läuft] [--fortschritt 40] [--naechster "..."] [--prioritaet hoch]
                        [--tags a,b] [--beschreibung "..."] [--ordner <pfad>] [--notizen "..."] [--archiviert true]
  kz tokencheck <projekt-id> "Was geändert" [--limit5h 15] [--reset5h <ISO-Zeit>] [--woche 78] [--resetwoche <ISO-Zeit>] [--sitzung <id>]
        Nach jeder Änderung: Tokens der laufenden Claude-Sitzung (aus ~/.claude/projects), API-Kosten nach Listenpreis,
        Zuwachs seit dem letzten Check und die Abo-Limits → Reiter „Tokens“ im Projekt
Aufgaben
  kz aufgabe neu <projekt-id> "Text" [--fuer claude] [--faellig 2026-10-25]
  kz aufgabe fertig <aufgaben-id>
  kz aufgabe offen <aufgaben-id>
  kz aufgabe loeschen <aufgaben-id>
Eingang
  kz eingang liste [--alle]
  kz eingang gelesen <id>
  kz eingang erledigt <id> [--projekt <id>] [--ergebnis "Was ich gemacht habe"]
  kz eingang verschoben <id> --projekt <id> [--ergebnis "..."]
  kz eingang neu "Text" [--art idee|aufgabe|bug|frage] [--wichtigkeit hoch|mittel|niedrig] [--projekt <id>]
Verlauf / Ablage / Handy
  kz verlauf "Text" [--projekt <id>]
  kz melden "Text" [--titel "..."] [--projekt <id>]   Mitteilung ans Handy (ntfy)
  kz ablage neu "Titel" --inhalt "..." [--art snippet|link|prompt|befehl] [--ordner Prompts] [--tags a,b] [--sprache bash]

Bewerbungen
  kz bewerbung liste [--status Offen] [--reiter "Praktikum"|ohne] [--json]
  kz bewerbung neu "Firma" [--bereich IT] [--ansprechpartner "..."] [--strasse "..."] [--ort "..."]
                         [--email "..."] [--gesendet JJJJ-MM-TT] [--status Offen] [--notiz "..."] [--nr 1] [--reiter "Name"]
  kz bewerbung reiter liste | neu "Name" | umbenennen <id|Name> "Neuer Name" | loeschen <id|Name>
        Reiter der Bewerbungen-Seite (Vorgaben: Praktikum, Ausbildung, Minijob). Löschen löscht keine Bewerbungen:
        sie stehen danach unter „Ohne Reiter“.
  kz bewerbung verschieben "<Reiter>"|ohne <bewerbungs-id> [<bewerbungs-id> …]   Bewerbungen in einen Reiter legen
  kz bewerbung update <id> [--firma "..."] [dieselben Felder wie neu]
        weitere Felder: [--art Praktikum|Ausbildung|Minijob|Ferienjob|Sonstiges] [--zeitraum "..."] [--telefon "..."] [--webseite https://…]
                        [--antwort JJJJ-MM-TT] [--termin JJJJ-MM-TT[THH:MM]] [--nachfassen JJJJ-MM-TT] [--favorit true]
        Status: Offen | Rückfrage | Gespräch | Zusage | Absage | Geplant | Zurückgezogen (ein Statuswechsel steht im Verlauf der Bewerbung,
        „Antwort am“ setzt der Server bei Absage/Zusage/Gespräch/Rückfrage selbst, wenn es leer ist)
  kz bewerbung ereignis <id> "Text" [--art Gesendet|Bestätigung|Nachgefragt|Antwort|Gespräch|Status|Notiz] [--datum JJJJ-MM-TT]
        („Nachgefragt“ setzt „Nachfassen am“ auf +14 Tage)
  kz bewerbung ereignis-loeschen <id> <ereignis-id>
  kz bewerbung loeschen <id>

Fristen & Abos (Morgen-Briefing aufs Handy: kz briefing)
  kz frist liste [--alle] [--json]
  kz frist neu "Name" --datum JJJJ-MM-TT [--art Abo|Fahrzeug|Vertrag|Server & Domain|Termin|Sonstiges] [--betrag 13,99]
                      [--monate 0|1|3|6|12|24] [--erinnerung 7] [--notiz "..."]
        monate = Rhythmus in Monaten (0 = einmalig). Wiederkehrende rollen von selbst zum nächsten Termin weiter,
        einmalige bleiben überfällig, bis man sie erledigt. erinnerung = Tage vorher im Briefing (Standard 7).
  kz frist update <id> [--name "..."] [dieselben Felder wie neu]
  kz frist fertig <id>  |  kz frist offen <id>    (nur einmalige)
  kz frist loeschen <id>
  kz briefing [--senden]                Zeigt das heutige Morgen-Briefing; mit --senden geht es auch aufs Handy

Allgemein
  kz monitor status                    Lauf-Monitor (Prozesse und letzte Diagnosen)
  --wer claude|codex|antigravity|ich   wer die Änderung macht (Standard: claude, oder Umgebungsvariable KZ_WER)
  --json                                Ausgabe als JSON
Werte: status = idee | läuft | pausiert | wartet | fertig, prioritaet = hoch | mittel | niedrig, faellig = JJJJ-MM-TT (lokales Datum)`;

function argumente(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      if (v !== undefined) opt[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

const datum = (iso) => (iso ? new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–');
const nimm = (opt, felder) => Object.fromEntries(felder.filter((f) => opt[f] !== undefined).map((f) => [f, opt[f]]));
const PROJEKT_OPT = ['beschreibung', 'status', 'prioritaet', 'fortschritt', 'naechster', 'tags', 'ordner', 'obsidian', 'dateien', 'notizen', 'archiviert', 'name'];

function zeigeProjekt(p) {
  const offen = (p.aufgaben || []).filter((a) => !a.fertig);
  return [
    `${p.name}  [${p.id}]`,
    `  Status: ${p.status} · Fortschritt: ${p.fortschritt} % · Priorität: ${p.prioritaet}${p.archiviert ? ' · archiviert' : ''}`,
    `  Nächster Schritt: ${p.naechster || '–'}`,
    p.ordner ? `  Ordner: ${p.ordner}` : null,
    p.obsidian ? `  Obsidian: ${p.obsidian}` : null,
    p.dateien ? `  Dateien (Drive): ${p.dateien}` : null,
    p.tags?.length ? `  Tags: ${p.tags.join(', ')}` : null,
    `  Aufgaben offen: ${offen.length}/${(p.aufgaben || []).length}`,
    ...offen.map((a) => `    - [${a.id}] ${a.text}${a.wer ? ` (${a.wer})` : ''}${a.faellig ? ` bis ${datum(a.faellig)}` : ''}`),
  ].filter(Boolean).join('\n');
}

export function kz(argv, ausgabe = console.log, werStandard = process.env.KZ_WER) {
  const { pos, opt } = argumente(argv);
  const wer = String(opt.wer || werStandard || 'claude').toLowerCase();
  const [bereich, befehl, a1, a2] = pos;
  const raus = (text, obj) => ausgabe(opt.json ? JSON.stringify(obj, null, 2) : text);

  if (!bereich || bereich === 'hilfe' || opt.help || opt.hilfe) return ausgabe(HILFE);
  if (bereich === 'monitor' && befehl === 'status') {
    const d = monitorStatus();
    return raus(monitorText(d), d);
  }

  if (bereich === 'briefing') {
    const b = opt.senden ? briefingSenden({ test: true }) : briefingBauen();
    if (!b) return raus('Heute steht nichts an.', { text: null });
    return raus(`${b.titel}\n${b.text}${opt.senden ? '\n(aufs Handy geschickt)' : ''}`, b);
  }

  if (bereich === 'frist') {
    if (befehl === 'liste') {
      const r = lesen('fristen');
      if (r.fehler) throw new Error(r.fehler);
      const l = fristenSortiert(r.daten.eintraege, heuteBerlin()).filter((x) => opt.alle || x.s.status !== 'erledigt');
      return raus(l.map(({ e, s }) => `[${e.id}] ${datum(s.datum)} ${wannText(s.tage).padEnd(26)} ${e.name}${e.betrag ? ` · ${e.betrag.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}` : ''}${e.monate ? ` · ${rhythmusText(e.monate)}` : ''}${s.status === 'erledigt' ? ' · erledigt' : ''}`).join('\n') || 'Keine Fristen.', l.map(({ e, s }) => ({ ...e, naechster: s.datum, tage: s.tage, stand: s.status })));
    }
    if (befehl === 'neu' || befehl === 'update') {
      const felder = nimm(opt, ['datum', 'art', 'betrag', 'monate', 'erinnerung', 'notiz']);
      const e = ausfuehren(`frist.${befehl}`, befehl === 'neu' ? { name: a1, ...felder } : { id: a1, ...nimm(opt, ['name']), ...felder }, wer);
      return raus(`Frist ${befehl === 'neu' ? 'angelegt' : 'geändert'}: [${e.id}] ${e.name} (${datum(e.datum)})`, e);
    }
    if (befehl === 'fertig' || befehl === 'offen') {
      const e = ausfuehren('frist.fertig', { id: a1, fertig: befehl === 'fertig' }, wer);
      return raus(`${befehl === 'fertig' ? 'Erledigt' : 'Wieder offen'}: [${e.id}] ${e.name}`, e);
    }
    if (befehl === 'loeschen' || befehl === 'löschen') {
      const e = ausfuehren('frist.loeschen', { id: a1 }, wer);
      return raus(`Frist gelöscht: [${e.id}] ${e.name}`, e);
    }
  }

  if (bereich === 'bewerbung') {
    if (befehl === 'liste') {
      const r = lesen('bewerbungen');
      if (r.fehler) throw new Error(r.fehler);
      const { reiter } = r.daten;
      const name = (e) => reiter.find((x) => x.id === e.reiter)?.name || '';
      const ziel = opt.reiter === undefined ? null : String(opt.reiter).toLowerCase() === 'ohne' ? '' : reiter.find((x) => x.id === opt.reiter || x.name.toLowerCase() === String(opt.reiter).toLowerCase())?.id;
      if (ziel === undefined) throw new Error(`Reiter "${opt.reiter}" nicht gefunden`);
      const l = r.daten.eintraege.filter((e) => (!opt.status || e.status === opt.status) && (ziel === null || (reiter.some((x) => x.id === e.reiter) ? e.reiter : '') === ziel));
      return raus(l.map((e) => `[${e.id}] ${e.nr}. ${e.firma} · ${e.status} · ${datum(e.gesendet)}${name(e) ? ` · ${name(e)}` : ''}`).join('\n') || 'Keine Bewerbungen.', l.map((e) => ({ ...e, reiterName: name(e) })));
    }
    if (befehl === 'reiter') {
      if (a1 === 'liste' || a1 === undefined) {
        const r = lesen('bewerbungen');
        if (r.fehler) throw new Error(r.fehler);
        const n = (id) => r.daten.eintraege.filter((e) => e.reiter === id).length;
        return raus(r.daten.reiter.map((x) => `[${x.id}] ${x.name} (${n(x.id)})`).join('\n') || 'Keine Reiter.', r.daten.reiter.map((x) => ({ ...x, anzahl: n(x.id) })));
      }
      if (a1 === 'neu') { const x = ausfuehren('bewerbung.reiter.neu', { name: a2 }, wer); return raus(`Reiter angelegt: [${x.id}] ${x.name}`, x); }
      if (a1 === 'umbenennen') { const x = ausfuehren('bewerbung.reiter.update', { id: a2, name: pos[4] }, wer); return raus(`Reiter umbenannt: [${x.id}] ${x.name}`, x); }
      if (a1 === 'loeschen' || a1 === 'löschen') { const x = ausfuehren('bewerbung.reiter.loeschen', { id: a2 }, wer); return raus(`Reiter gelöscht: ${x.name} (${x.verschoben} Bewerbungen jetzt ohne Reiter)`, x); }
    }
    if (befehl === 'verschieben') {
      const x = ausfuehren('bewerbung.verschieben', { reiter: String(a1).toLowerCase() === 'ohne' ? '' : a1, ids: pos.slice(3) }, wer);
      return raus(`${x.anzahl} ${x.anzahl === 1 ? 'Bewerbung' : 'Bewerbungen'} nach „${x.name}“ verschoben`, x);
    }
    if (['neu', 'update', 'loeschen'].includes(befehl)) {
      const felder = nimm(opt, [...[...BEWERBUNG_SPALTEN, ...BEWERBUNG_ZUSATZ].map(([k]) => k), 'favorit', 'reiter']);
      if (String(felder.reiter).toLowerCase() === 'ohne') felder.reiter = '';
      const e = ausfuehren(`bewerbung.${befehl}`, { ...felder, ...(befehl === 'neu' ? { firma: a1 } : { id: a1 }) }, wer);
      return raus(`Bewerbung ${befehl}: [${e.id}] ${e.firma}`, e);
    }
    if (befehl === 'ereignis') {
      const e = ausfuehren('bewerbung.ereignis', { ...nimm(opt, ['art', 'datum']), id: a1, text: a2 }, wer);
      return raus(`Ereignis eingetragen: [${e.id}] ${e.firma}`, e);
    }
    if (befehl === 'ereignis-loeschen') {
      const e = ausfuehren('bewerbung.ereignis.loeschen', { id: a1, ereignis: a2 }, wer);
      return raus(`Ereignis gelöscht: [${e.id}] ${e.firma}`, e);
    }
  }
  if (bereich === 'projekt') {
    if (befehl === 'liste') {
      let l = lesen('projekte').daten.projekte.filter((p) => opt.alle || !p.archiviert);
      if (opt.status) l = l.filter((p) => p.status === opt.status);
      return raus(l.map((p) => `${p.id.padEnd(32)} ${p.status.padEnd(9)} ${String(p.fortschritt).padStart(3)} %  ${p.naechster || ''}`).join('\n') || 'Keine Projekte.', l);
    }
    if (befehl === 'zeige') {
      const p = lesen('projekte').daten.projekte.find((x) => x.id === a1 || x.name.toLowerCase() === String(a1).toLowerCase());
      if (!p) throw new Error(`Projekt "${a1}" nicht gefunden`);
      return raus(zeigeProjekt(p), p);
    }
    if (befehl === 'neu') {
      const p = ausfuehren('projekt.neu', { name: a1, ...nimm(opt, PROJEKT_OPT.filter((f) => f !== 'name')) }, wer);
      return raus(`Projekt angelegt: ${p.name} [${p.id}]`, p);
    }
    if (befehl === 'update') {
      const p = ausfuehren('projekt.update', { id: a1, ...nimm(opt, PROJEKT_OPT) }, wer);
      return raus(`Aktualisiert:\n${zeigeProjekt(p)}`, p);
    }
  }

  if (bereich === 'tokencheck') {
    let modelle = opt.modelle;
    if (typeof modelle === 'string') try { modelle = JSON.parse(modelle); } catch { throw new Error('--modelle ist kein JSON'); }
    const c = ausfuehren('projekt.tokencheck', { id: befehl, text: a1, sitzung: opt.sitzung, modelle,
      limit5h: opt.limit5h, reset5h: opt.reset5h, limitWoche: opt.woche, resetWoche: opt.resetwoche }, wer);
    const f = (n) => n.toLocaleString('de-DE');
    return raus(`Token-Check: ${f(c.tokens)} Tokens (+${f(c.plusTokens)}) · API $${c.usd.toFixed(2)} (+$${c.plusUsd.toFixed(2)})`
      + `${c.limit5h != null ? ` · 5h ${c.limit5h} %${c.plus5h != null ? ` (+${c.plus5h})` : ''}` : ''}`
      + `${c.limitWoche != null ? ` · Woche ${c.limitWoche} %${c.plusWoche != null ? ` (+${c.plusWoche})` : ''}` : ''}`
      + `${c.ohnePreis ? `\nAchtung: kein Preis für ${c.ohnePreis.join(', ')} (zählt als $0, in Einstellungen → Preise eintragen)` : ''}`, c);
  }

  if (bereich === 'aufgabe') {
    if (befehl === 'neu') {
      const a = ausfuehren('aufgabe.neu', { projekt: a1, text: a2, wer_macht: opt.fuer, faellig: opt.faellig }, wer);
      return raus(`Aufgabe angelegt: [${a.id}] ${a.text}`, a);
    }
    if (befehl === 'fertig' || befehl === 'offen') {
      const a = ausfuehren('aufgabe.fertig', { id: a1, fertig: befehl === 'fertig' }, wer);
      return raus(`${befehl === 'fertig' ? 'Erledigt' : 'Wieder offen'}: [${a.id}] ${a.text}`, a);
    }
    if (befehl === 'loeschen' || befehl === 'löschen') {
      ausfuehren('aufgabe.loeschen', { id: a1 }, wer);
      return raus(`Aufgabe ${a1} gelöscht`, { ok: true });
    }
  }

  if (bereich === 'eingang') {
    if (befehl === 'liste') {
      const l = lesen('eingang').daten.eintraege.filter((e) => opt.alle || e.status === 'neu' || e.status === 'gelesen');
      return raus(l.map((e) => `[${e.id}] ${e.status.padEnd(10)} ${e.art}/${e.wichtigkeit}${e.projekt ? ` → ${e.projekt}` : ''}  ${datum(e.erstellt)}\n    ${e.text.replace(/\n/g, '\n    ')}${e.anhaenge?.length ? `\n    Anhänge: ${e.anhaenge.map((x) => `data/${x}`).join(', ')}` : ''}`).join('\n') || 'Eingang ist leer.', l);
    }
    if (befehl === 'neu') {
      const e = ausfuehren('eingang.neu', { text: a1, art: opt.art, wichtigkeit: opt.wichtigkeit, projekt: opt.projekt }, wer);
      return raus(`Im Eingang: [${e.id}]`, e);
    }
    if (['gelesen', 'erledigt', 'verschoben'].includes(befehl)) {
      const e = ausfuehren('eingang.update', { id: a1, status: befehl, ergebnis: opt.ergebnis, ...(opt.projekt ? { ergebnisProjekt: opt.projekt } : {}) }, wer);
      return raus(`Eingang [${e.id}] → ${e.status}`, e);
    }
  }

  if (bereich === 'verlauf') {
    const v = ausfuehren('verlauf.neu', { text: befehl, projekt: opt.projekt }, wer);
    return raus(`Verlauf: ${v.text}`, v);
  }

  if (bereich === 'melden') {
    ausfuehren('meldung.neu', { text: befehl, titel: opt.titel, projekt: opt.projekt }, wer);
    return raus(`Ans Handy gemeldet: ${befehl}`, { ok: true });
  }

  if (bereich === 'anhang') {
    const datei = path.resolve(DATA, befehl || '');
    if (!befehl || !datei.startsWith(path.join(DATA, 'anhaenge') + path.sep)) throw new Error('Pfad muss mit anhaenge/ beginnen');
    return raus(datei, { pfad: datei });
  }

  if (bereich === 'ablage' && befehl === 'neu') {
    const s = ausfuehren('ablage.neu', { titel: a1, inhalt: opt.inhalt, art: opt.art, ordner: opt.ordner, tags: opt.tags, sprache: opt.sprache }, wer);
    return raus(`Ablage: [${s.id}] ${s.titel}`, s);
  }

  throw new Error(`Unbekannter Befehl: ${pos.join(' ')}\n\n${HILFE}`);
}

// Tokens einer Claude-Code-Sitzung pro Modell [input, output, cacheWrite, cacheRead] aus den lokalen Logs
// (Haupt-Datei + subagents/, jede Nachricht einmal). Ohne ID: die zuletzt geschriebene Sitzung, also die laufende.
export function sitzungLesen(sitzung, wurzel = path.join(os.homedir(), '.claude', 'projects')) {
  let datei;
  for (const d of fs.readdirSync(wurzel)) for (const f of fs.readdirSync(path.join(wurzel, d)).filter((f) => f.endsWith('.jsonl'))) {
    const p = path.join(wurzel, d, f);
    if (sitzung ? f === `${sitzung}.jsonl` : !datei || fs.statSync(p).mtimeMs > fs.statSync(datei).mtimeMs) datei = p;
  }
  if (!datei) throw new Error(`Keine Claude-Sitzung${sitzung ? ` „${sitzung}“` : ''} gefunden`);
  const id = path.basename(datei, '.jsonl');
  const sub = path.join(path.dirname(datei), id, 'subagents');
  const dateien = [datei, ...(fs.existsSync(sub) ? fs.readdirSync(sub).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(sub, f)) : [])];
  const modelle = {}, gesehen = new Set();
  for (const f of dateien) for (const z of fs.readFileSync(f, 'utf8').split('\n')) {
    const s = zeileLesen(z);
    if (!s || gesehen.has(s[0])) continue;
    gesehen.add(s[0]);
    const m = (modelle[s[2]] ||= [0, 0, 0, 0]);
    for (let i = 0; i < 4; i++) m[i] += s[4 + i];
  }
  return { sitzung: id, modelle, anfrage: anfrageLesen(datei) };
}

// Tokens seit Alans letzter eigener Nachricht (= diese Anfrage), pro Modell [input, output, cacheWrite, cacheRead]
export function anfrageLesen(datei) {
  const zeilen = fs.readFileSync(datei, 'utf8').split('\n');
  let start = 0;
  zeilen.forEach((z, i) => {
    let o; try { o = JSON.parse(z); } catch { return; }
    const c = o?.type === 'user' && !o.isMeta && o.message?.content;
    if (typeof c === 'string' || (Array.isArray(c) && c.some((t) => t.type === 'text') && !c.some((t) => t.type === 'tool_result'))) start = i;
  });
  const modelle = {}, gesehen = new Set();
  for (const z of zeilen.slice(start)) {
    const s = zeileLesen(z);
    if (!s || gesehen.has(s[0])) continue;
    gesehen.add(s[0]);
    const m = (modelle[s[2]] ||= [0, 0, 0, 0]);
    for (let i = 0; i < 4; i++) m[i] += s[4 + i];
  }
  return modelle;
}

// Eine Zeile: was diese Anfrage gekostet hat (Listenpreise aus den Standard-Einstellungen)
export function anfrageText(modelle, preise = STANDARD.einstellungen.preise) {
  const sum = [0, 0, 0, 0];
  let usd = 0;
  for (const [m, z] of Object.entries(modelle)) {
    z.forEach((v, i) => { sum[i] += v; });
    const k = Object.keys(preise).filter((p) => m.startsWith(p)).sort((a, b) => b.length - a.length)[0];
    if (k) usd += (z[0] * preise[k].input + z[1] * preise[k].output + z[2] * preise[k].cacheWrite + z[3] * preise[k].cacheRead) / 1e6;
  }
  const f = (n) => n.toLocaleString('de-DE');
  return `Diese Anfrage: $${usd.toFixed(2)} · ${f(sum[0] + sum[1] + sum[2] + sum[3])} Tokens `
    + `(neu ${f(sum[0])} · Antwort ${f(sum[1])} · Cache geschrieben ${f(sum[2])} · Cache gelesen ${f(sum[3])})`;
}

// Netz-Modus (PC mit Chico Signalbox auf dem VPS): KZ_SERVER + KZ_SCHLUESSEL in .env.
// Der Befehl läuft dann auf dem Server mit demselben kz(). Mit KZ_DATA (z. B. in Tests) bleibt es immer lokal.
async function imNetz(argv) {
  const server = process.env.KZ_SERVER.replace(/\/+$/, '');
  const kopf = { authorization: `Bearer ${process.env.KZ_SCHLUESSEL || ''}` };
  if (argv[0] === 'anhang') {
    // Anhang vom Server holen und lokal ablegen, damit Claude ihn lesen kann
    const r = await fetch(`${server}/${String(argv[1] || '').replace(/^\/+/, '')}`, { headers: kopf });
    if (!r.ok) throw new Error(`Anhang nicht ladbar (HTTP ${r.status})`);
    const ziel = path.join(os.tmpdir(), 'kz-anhaenge', path.basename(argv[1]));
    fs.mkdirSync(path.dirname(ziel), { recursive: true });
    fs.writeFileSync(ziel, Buffer.from(await r.arrayBuffer()));
    return console.log(ziel);
  }
  const r = await fetch(`${server}/api/kz`, { method: 'POST', headers: { ...kopf, 'content-type': 'application/json' }, body: JSON.stringify({ argv, wer: process.env.KZ_WER }) });
  const j = await r.json().catch(() => ({ fehler: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.fehler || `HTTP ${r.status}`);
  console.log(j.ausgabe);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.env.KZ_DATA) try { process.loadEnvFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '.env')); } catch {}
  const argv = process.argv.slice(2);
  let anfrage = '';
  if (argv[0] === 'tokencheck' && !argv.some((a) => a.startsWith('--modelle'))) {
    // Sitzung: --sitzung, sonst die eigene von Claude Code (CLAUDE_CODE_SESSION_ID), sonst die zuletzt geschriebene
    const o = argumente(argv).opt, env = process.env.CLAUDE_CODE_SESSION_ID;
    let s;
    try {
      if (o.sitzung === true) throw new Error('--sitzung braucht eine ID');
      if (typeof o.sitzung === 'string') s = sitzungLesen(o.sitzung);
      else { try { s = env && sitzungLesen(env); } catch {} s ||= sitzungLesen(); }
    } catch (e) { console.error(`Fehler: ${e.message}`); process.exit(1); }
    argv.push('--sitzung', s.sitzung, '--modelle', JSON.stringify(s.modelle));
    anfrage = anfrageText(s.anfrage);
  }
  if (argv[0] === 'monitor' && (!process.env.KZ_SERVER || process.env.KZ_DATA)) await lokalScannen();
  if (process.env.KZ_SERVER && !process.env.KZ_DATA) await imNetz(argv).catch((e) => { console.error(`Fehler: ${e.message}`); process.exit(1); });
  else try { kz(argv); } catch (e) { console.error(`Fehler: ${e.message}`); process.exit(1); }
  if (anfrage) console.log(anfrage);
}
