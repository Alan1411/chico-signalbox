// Alle Änderungen an den Daten laufen hier durch: von der Web-App (POST /api/aktion)
// und von kz.js (Claude & Co.). So landet jede Änderung gleich im Verlauf.
import crypto from 'node:crypto';
import { aendern, lesen, protokoll, id, jetzt } from './store.js';
import { melden, werName } from './meldungen.js';
import { BEWERBUNG_SPALTEN, BEWERBUNG_ZUSATZ, BEWERBUNG_STATUS, BEWERBUNG_ARTEN, BEWERBUNG_EREIGNIS_ARTEN, REITER_MAX, istDatum, istTermin } from '../web/bewerbungen-modell.js';
import { FRIST_ARTEN, FRIST_MONATE } from '../web/fristen-modell.js';

export const STATUS = ['idee', 'läuft', 'pausiert', 'wartet', 'fertig'];
export const PRIO = ['hoch', 'mittel', 'niedrig'];
export const WER = ['ich', 'claude', 'codex', 'antigravity'];
export const ART = ['idee', 'aufgabe', 'bug', 'frage'];
export const EINGANG_STATUS = ['neu', 'gelesen', 'erledigt', 'verschoben'];

const norm = (s) => String(s ?? '').normalize('NFC').trim();
function wahl(wert, liste, feld) {
  let w = norm(wert).toLowerCase();
  if (w === 'laeuft' || w === 'lauft') w = 'läuft';
  if (!liste.includes(w)) throw new Error(`${feld} muss eins von ${liste.join(', ')} sein (war: ${wert})`);
  return w;
}
export function slug(name) {
  return norm(name).toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'projekt';
}
function tags(t) {
  if (t == null) return [];
  return (Array.isArray(t) ? t : String(t).split(',')).map((x) => norm(x).toLowerCase()).filter(Boolean);
}
// Anhänge liegen direkt in data/anhaenge (oder data/anhaenge/zw): sonst könnte ein Eintrag auf beliebige Dateien zeigen
function anhangPfad(p) {
  const s = String(p ?? '');
  if (!/^anhaenge\/(zw\/)?[^/\\\x00-\x1f]+$/.test(s) || /\/\.\.?$/.test(s)) throw new Error(`Ungültiger Anhang: ${s}`);
  return s;
}
function finde(liste, wert, was) {
  const x = liste.find((e) => e.id === wert);
  if (!x) throw new Error(`${was} "${wert}" nicht gefunden`);
  return x;
}
function findeProjekt(daten, wert) {
  const w = norm(wert);
  const p = daten.projekte.find((x) => x.id === w) || daten.projekte.find((x) => x.name.toLowerCase() === w.toLowerCase());
  if (!p) throw new Error(`Projekt "${wert}" nicht gefunden`);
  return p;
}
function findeAufgabe(daten, aid) {
  for (const p of daten.projekte) {
    const a = (p.aufgaben || []).find((x) => x.id === aid);
    if (a) return { p, a };
  }
  throw new Error(`Aufgabe "${aid}" nicht gefunden`);
}

// Projektfelder, die man direkt setzen darf, mit Prüfung
const PROJEKT_FELDER = {
  name: norm,
  beschreibung: norm,
  status: (v) => wahl(v, STATUS, 'status'),
  prioritaet: (v) => wahl(v, PRIO, 'prioritaet'),
  fortschritt: (v) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('fortschritt muss 0–100 sein');
    return n;
  },
  naechster: norm,
  tags,
  ordner: (v) => (norm(v) || null),
  obsidian: (v) => (norm(v) || null),
  // Drive-Ordner mit den Dateien zum Herunterladen (z. B. „Claude/3D-Druck/Halterung“), relativ zum Drive
  dateien: (v) => {
    const t = String(norm(v) || '').replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
    if (t.some((x) => x === '..' || /[\x00-\x1f]/.test(x))) throw new Error('dateien: ungültiger Pfad');
    return t.join('/') || null;
  },
  notizen: (v) => String(v ?? ''),
  archiviert: (v) => v === true || v === 'true',
};

const heuteBerlin = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }); // JJJJ-MM-TT
const DATUMSFELDER = { gesendet: 'Gesendet am', antwort: 'Antwort am', nachfassen: 'Nachfassen am' };
const ANTWORT_STATUS = ['Absage', 'Zusage', 'Gespräch', 'Rückfrage'];

function bewerbungFelder(x) {
  const felder = {};
  for (const [k] of [...BEWERBUNG_SPALTEN, ...BEWERBUNG_ZUSATZ]) {
    if (x[k] === undefined) continue;
    const v = norm(x[k]);
    if (k === 'nr') {
      if (!/^\d+$/.test(v) || !Number.isSafeInteger(Number(v)) || Number(v) < 1) throw new Error('Nr muss eine positive ganze Zahl sein');
      felder[k] = Number(v);
    } else {
      if (k === 'firma' && !v) throw new Error('Firma fehlt');
      if (k === 'status' && !BEWERBUNG_STATUS.includes(v)) throw new Error('Ungültiger Bewerbungsstatus');
      if (k === 'art' && v && !BEWERBUNG_ARTEN.includes(v)) throw new Error(`Art muss eins von ${BEWERBUNG_ARTEN.join(', ')} sein`);
      if (DATUMSFELDER[k] && v && !istDatum(v)) throw new Error(`${DATUMSFELDER[k]} muss ein gültiges Datum JJJJ-MM-TT sein`);
      if (k === 'termin' && v && !istTermin(v)) throw new Error('Termin muss JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM sein');
      if (k === 'webseite' && v && !/^https?:\/\/\S+$/i.test(v)) throw new Error('Webseite muss mit http:// oder https:// beginnen');
      if (v.length > (k === 'notiz' ? 20000 : 1000)) throw new Error(`${k} ist zu lang`);
      felder[k] = v;
    }
  }
  if (x.favorit !== undefined) felder.favorit = x.favorit === true || x.favorit === 'true';
  return felder;
}
const leereBewerbung = () => ({ ...Object.fromEntries([...BEWERBUNG_SPALTEN, ...BEWERBUNG_ZUSATZ].map(([k]) => [k, ''])), favorit: false, reiter: '', ereignisse: [] });

// Reiter der Bewerbungen: per Id oder Name (Groß-/Kleinschreibung egal) finden; '' oder leer = ohne Reiter
function findeReiter(d, wert) {
  const w = norm(wert);
  const r = d.reiter.find((x) => x.id === w) || d.reiter.find((x) => x.name.toLowerCase() === w.toLowerCase());
  if (!r) throw new Error(`Reiter "${wert}" nicht gefunden`);
  return r;
}
const reiterId = (d, wert) => (wert == null || norm(wert) === '' ? '' : findeReiter(d, wert).id);
function reiterName(d, wert, eigeneId = null) {
  const n = norm(wert);
  if (!n) throw new Error('Name des Reiters fehlt');
  if (n.length > 60) throw new Error('Name des Reiters ist zu lang (höchstens 60 Zeichen)');
  if (d.reiter.some((q) => q.id !== eigeneId && q.name.toLowerCase() === n.toLowerCase())) throw new Error(`Einen Reiter „${n}“ gibt es schon`);
  return n;
}
function ereignisText(x) {
  const text = norm(x.text);
  if (!text) throw new Error('Text fehlt');
  if (text.length > 1000) throw new Error('Text ist zu lang');
  return text;
}
const neuesEreignis = (art, text, datum = heuteBerlin()) => ({ id: id('x'), datum, art, text });

// Felder einer Frist prüfen (nur die, die mitgeschickt wurden)
function fristFelder(x) {
  const f = {};
  if (x.name !== undefined) {
    f.name = norm(x.name);
    if (!f.name) throw new Error('Name fehlt');
    if (f.name.length > 200) throw new Error('Name ist zu lang');
  }
  if (x.datum !== undefined) {
    f.datum = norm(x.datum);
    if (!istDatum(f.datum)) throw new Error('Datum muss ein gültiges Datum JJJJ-MM-TT sein');
  }
  if (x.art !== undefined) {
    f.art = norm(x.art);
    if (f.art && !FRIST_ARTEN.includes(f.art)) throw new Error(`Art muss eins von ${FRIST_ARTEN.join(', ')} sein`);
  }
  if (x.betrag !== undefined) {
    const s = norm(x.betrag).replace(',', '.');
    f.betrag = s === '' ? null : Number(s);
    if (f.betrag !== null && (!Number.isFinite(f.betrag) || f.betrag < 0 || f.betrag > 1e6)) throw new Error('Betrag muss eine Zahl von 0 bis 1.000.000 sein');
    if (f.betrag !== null) f.betrag = Math.round(f.betrag * 100) / 100;
  }
  if (x.monate !== undefined) {
    f.monate = Number(x.monate === '' ? 0 : x.monate);
    if (!FRIST_MONATE.includes(f.monate)) throw new Error(`monate muss eins von ${FRIST_MONATE.join(', ')} sein (0 = einmalig)`);
  }
  if (x.erinnerung !== undefined) {
    const s = norm(x.erinnerung);
    f.erinnerung = s === '' ? null : Number(s);
    if (f.erinnerung !== null && (!Number.isInteger(f.erinnerung) || f.erinnerung < 0 || f.erinnerung > 365)) throw new Error('erinnerung muss eine ganze Zahl von 0 bis 365 sein (Tage vorher)');
  }
  if (x.notiz !== undefined) {
    f.notiz = String(x.notiz ?? '').trim();
    if (f.notiz.length > 2000) throw new Error('Notiz ist zu lang');
  }
  return f;
}

const CHAT_MAX = 4000;
const chatText = (t) => {
  t = norm(t);
  if (!t) throw new Error('Kein Text');
  if (t.length > CHAT_MAX) throw new Error(`Text zu lang (höchstens ${CHAT_MAX} Zeichen)`);
  return t;
};

const aktionen = {
  // Hello-Claude-Chats (server/chats.js startet Claude, die Antwort kommt mit chat.antwort zurück)
  'chat.neu'(x, wer) {
    const text = chatText(x.text);
    return aendern('chats', (d) => {
      const e = { id: id('c'), titel: text.slice(0, 80), sitzung: null, status: 'läuft', nachrichten: [{ wer, text, zeit: jetzt() }], erstellt: jetzt(), aktualisiert: jetzt() };
      d.eintraege.unshift(e);
      d.eintraege = d.eintraege.slice(0, 200);
      return e;
    });
  },
  'chat.frage'(x, wer) {
    const text = chatText(x.text);
    return aendern('chats', (d) => {
      const e = finde(d.eintraege, x.id, 'Chat');
      if (e.status === 'läuft') throw new Error('Claude antwortet noch');
      e.nachrichten.push({ wer, text, zeit: jetzt() });
      Object.assign(e, { status: 'läuft', aktualisiert: jetzt() });
      return e;
    });
  },
  'chat.antwort'(x) {
    return aendern('chats', (d) => {
      const e = finde(d.eintraege, x.id, 'Chat');
      if (x.fehler) e.nachrichten.push({ wer: 'claude', text: `Fehler: ${String(x.fehler).slice(0, 500)}`, zeit: jetzt(), fehler: true });
      else e.nachrichten.push({ wer: 'claude', text: String(x.text ?? ''), zeit: jetzt() });
      if (x.sitzung) e.sitzung = String(x.sitzung);
      Object.assign(e, { status: x.fehler ? 'fehler' : 'fertig', aktualisiert: jetzt() });
      return e;
    });
  },
  'chat.loeschen'(x) {
    return aendern('chats', (d) => {
      const e = finde(d.eintraege, x.id, 'Chat');
      d.eintraege = d.eintraege.filter((a) => a.id !== e.id);
      return e;
    });
  },
  'frist.neu'(x, wer) {
    const felder = fristFelder(x);
    if (!felder.name) throw new Error('Name fehlt');
    if (!felder.datum) throw new Error('Datum fehlt');
    const e = aendern('fristen', (d) => {
      const neu = { art: '', betrag: null, monate: 0, erinnerung: null, notiz: '', ...felder, id: id('f'), fertig: false, erledigt: null, erstellt: jetzt(), aktualisiert: jetzt() };
      d.eintraege.push(neu);
      return neu;
    });
    protokoll({ wer, text: `Frist „${e.name}“ angelegt (${e.datum})`, art: 'notiz' });
    return e;
  },
  'frist.update'(x, wer) {
    const felder = fristFelder(x);
    const e = aendern('fristen', (d) => {
      const e = finde(d.eintraege, x.id, 'Frist');
      Object.assign(e, felder, { aktualisiert: jetzt() });
      // Neues Datum bei einer erledigten einmaligen Frist heißt: es geht von vorn los
      if (felder.datum && e.fertig) { e.fertig = false; e.erledigt = null; }
      return e;
    });
    protokoll({ wer, text: `Frist „${e.name}“ geändert`, art: 'notiz' });
    return e;
  },
  'frist.fertig'(x, wer) {
    const fertig = x.fertig !== false && x.fertig !== 'false';
    const e = aendern('fristen', (d) => {
      const e = finde(d.eintraege, x.id, 'Frist');
      if (Number(e.monate) > 0) throw new Error('Wiederkehrende Fristen rollen von selbst zum nächsten Termin weiter. Zum Beenden löschen oder das Datum ändern.');
      e.fertig = fertig;
      e.erledigt = fertig ? heuteBerlin() : null;
      e.aktualisiert = jetzt();
      return e;
    });
    protokoll({ wer, text: `Frist „${e.name}“ ${fertig ? 'erledigt' : 'wieder offen'}`, art: 'notiz' });
    return e;
  },
  'frist.loeschen'(x, wer) {
    const e = aendern('fristen', (d) => {
      const e = finde(d.eintraege, x.id, 'Frist');
      d.eintraege = d.eintraege.filter((a) => a.id !== e.id);
      return e;
    });
    protokoll({ wer, text: `Frist „${e.name}“ gelöscht`, art: 'notiz' });
    return e;
  },
  'bewerbung.neu'(x, wer) {
    const felder = bewerbungFelder(x);
    if (!felder.firma) throw new Error('Firma fehlt');
    const e = aendern('bewerbungen', (d) => {
      const nr = felder.nr ?? Math.max(0, ...d.eintraege.map((e) => e.nr)) + 1;
      if (d.eintraege.some((e) => e.nr === nr)) throw new Error('Nr bereits vergeben');
      const neu = { ...leereBewerbung(), status: 'Offen', ...felder, reiter: reiterId(d, x.reiter), nr, id: id('b'), erstellt: jetzt(), aktualisiert: jetzt() };
      if (neu.gesendet) neu.ereignisse.push(neuesEreignis('Gesendet', 'Bewerbung abgeschickt', neu.gesendet));
      d.eintraege.push(neu);
      return neu;
    });
    protokoll({ wer, text: `Bewerbung bei „${e.firma}“ angelegt`, art: 'notiz' });
    return e;
  },
  'bewerbung.update'(x, wer) {
    const felder = bewerbungFelder(x);
    const e = aendern('bewerbungen', (d) => {
      const e = finde(d.eintraege, x.id, 'Bewerbung');
      if (felder.nr && d.eintraege.some((a) => a.id !== e.id && a.nr === felder.nr)) throw new Error('Nr bereits vergeben');
      const alt = e.status;
      const warGesendet = !!e.gesendet;
      e.ereignisse ||= [];
      Object.assign(e, felder, { aktualisiert: jetzt() });
      if (x.reiter !== undefined) e.reiter = reiterId(d, x.reiter);
      if (felder.gesendet && !warGesendet) e.ereignisse.push(neuesEreignis('Gesendet', 'Bewerbung abgeschickt', felder.gesendet)); // erstes Sendedatum
      if (felder.status && felder.status !== alt) {
        // Statuswechsel steht im Verlauf der Bewerbung; „Antwort am“ trägt der Server ein, wenn niemand es angibt
        e.ereignisse.push(neuesEreignis('Status', `${alt} → ${e.status}`));
        if (ANTWORT_STATUS.includes(e.status) && !e.antwort && x.antwort === undefined) e.antwort = heuteBerlin();
      }
      return e;
    });
    protokoll({ wer, text: `Bewerbung bei „${e.firma}“ aktualisiert (${e.status})`, art: 'notiz' });
    return e;
  },
  'bewerbung.ereignis'(x, wer) {
    const text = ereignisText(x);
    const art = x.art === undefined || x.art === '' ? 'Notiz' : x.art;
    if (!BEWERBUNG_EREIGNIS_ARTEN.includes(art)) throw new Error(`Art muss eins von ${BEWERBUNG_EREIGNIS_ARTEN.join(', ')} sein`);
    const datum = x.datum === undefined || x.datum === '' ? heuteBerlin() : norm(x.datum);
    if (!istDatum(datum)) throw new Error('Datum muss JJJJ-MM-TT sein');
    const e = aendern('bewerbungen', (d) => {
      const e = finde(d.eintraege, x.id, 'Bewerbung');
      (e.ereignisse ||= []).push(neuesEreignis(art, text, datum));
      // „Nachgefragt“ setzt die nächste Erinnerung: in 14 Tagen wieder nachfassen (außer es ist schon etwas Späteres eingetragen)
      if (art === 'Nachgefragt') {
        const naechste = new Date(`${datum}T00:00:00Z`);
        naechste.setUTCDate(naechste.getUTCDate() + 14);
        const iso = naechste.toISOString().slice(0, 10);
        if (!e.nachfassen || e.nachfassen < iso) e.nachfassen = iso;
      }
      e.aktualisiert = jetzt();
      return e;
    });
    protokoll({ wer, text: `Bewerbung bei „${e.firma}“: ${art} – ${text}`, art: 'notiz' });
    return e;
  },
  'bewerbung.ereignis.loeschen'(x, wer) {
    const e = aendern('bewerbungen', (d) => {
      const e = finde(d.eintraege, x.id, 'Bewerbung');
      const vorher = (e.ereignisse ||= []).length;
      e.ereignisse = e.ereignisse.filter((a) => a.id !== x.ereignis);
      if (e.ereignisse.length === vorher) throw new Error(`Ereignis "${x.ereignis}" nicht gefunden`);
      e.aktualisiert = jetzt();
      return e;
    });
    protokoll({ wer, text: `Bewerbung bei „${e.firma}“: Ereignis gelöscht`, art: 'notiz' });
    return e;
  },
  'bewerbung.reiter.neu'(x, wer) {
    const r = aendern('bewerbungen', (d) => {
      if (d.reiter.length >= REITER_MAX) throw new Error(`Höchstens ${REITER_MAX} Reiter`);
      const neu = { id: id('r'), name: reiterName(d, x.name) };
      d.reiter.push(neu);
      return neu;
    });
    protokoll({ wer, text: `Bewerbungs-Reiter „${r.name}“ angelegt`, art: 'notiz' });
    return r;
  },
  'bewerbung.reiter.update'(x, wer) {
    const r = aendern('bewerbungen', (d) => {
      const r = findeReiter(d, x.id);
      r.name = reiterName(d, x.name, r.id);
      return r;
    });
    protokoll({ wer, text: `Bewerbungs-Reiter in „${r.name}“ umbenannt`, art: 'notiz' });
    return r;
  },
  // Löscht nur den Reiter: seine Bewerbungen bleiben erhalten und stehen danach unter „Ohne Reiter“
  'bewerbung.reiter.loeschen'(x, wer) {
    const r = aendern('bewerbungen', (d) => {
      const r = findeReiter(d, x.id);
      d.reiter = d.reiter.filter((q) => q.id !== r.id);
      let verschoben = 0;
      for (const e of d.eintraege) if (e.reiter === r.id) { e.reiter = ''; verschoben++; }
      return { ...r, verschoben };
    });
    protokoll({ wer, text: `Bewerbungs-Reiter „${r.name}“ gelöscht (${r.verschoben} Bewerbungen ohne Reiter)`, art: 'notiz' });
    return r;
  },
  // Mehrere Bewerbungen in einen Reiter legen (reiter leer = ohne Reiter)
  'bewerbung.verschieben'(x, wer) {
    const ids = [...new Set((Array.isArray(x.ids) ? x.ids : []).map(String))];
    if (!ids.length) throw new Error('Keine Bewerbungen angegeben');
    const r = aendern('bewerbungen', (d) => {
      const ziel = reiterId(d, x.reiter);
      const treffer = d.eintraege.filter((e) => ids.includes(e.id));
      if (treffer.length !== ids.length) throw new Error('Mindestens eine der Bewerbungen gibt es nicht');
      for (const e of treffer) { e.reiter = ziel; e.aktualisiert = jetzt(); }
      return { anzahl: treffer.length, reiter: ziel, name: ziel ? findeReiter(d, ziel).name : 'Ohne Reiter' };
    });
    protokoll({ wer, text: `${r.anzahl} ${r.anzahl === 1 ? 'Bewerbung' : 'Bewerbungen'} nach „${r.name}“ verschoben`, art: 'notiz' });
    return r;
  },
  'bewerbung.loeschen'(x, wer) {
    const e = aendern('bewerbungen', (d) => {
      const e = finde(d.eintraege, x.id, 'Bewerbung');
      d.eintraege = d.eintraege.filter((a) => a.id !== e.id);
      return e;
    });
    protokoll({ wer, text: `Bewerbung bei „${e.firma}“ gelöscht`, art: 'notiz' });
    return e;
  },
  'projekt.neu'(x, wer) {
    const name = norm(x.name);
    if (!name) throw new Error('Name fehlt');
    const p = aendern('projekte', (d) => {
      let pid = slug(name);
      while (d.projekte.some((q) => q.id === pid)) pid += '-2';
      const neu = {
        id: pid, name, beschreibung: '', status: 'idee', prioritaet: 'mittel', fortschritt: 0, naechster: '',
        tags: [], ordner: null, obsidian: null, archiviert: false, erstellt: jetzt(), aktualisiert: jetzt(), notizen: '', aufgaben: [],
      };
      for (const [k, f] of Object.entries(PROJEKT_FELDER)) if (x[k] !== undefined && k !== 'name') neu[k] = f(x[k]);
      d.projekte.push(neu);
      return neu;
    });
    protokoll({ wer, text: `Projekt „${p.name}“ angelegt`, projekt: p.id, art: 'projekt', daten: { status: p.status, fortschritt: p.fortschritt } });
    return p;
  },

  'projekt.update'(x, wer) {
    const geaendert = [];
    const p = aendern('projekte', (d) => {
      const p = findeProjekt(d, x.id);
      for (const [k, f] of Object.entries(PROJEKT_FELDER)) {
        if (x[k] === undefined) continue;
        const v = f(x[k]);
        if (JSON.stringify(p[k]) !== JSON.stringify(v)) { p[k] = v; geaendert.push(k); }
      }
      if (geaendert.length) p.aktualisiert = jetzt();
      return p;
    });
    if (geaendert.length) {
      const teile = geaendert.map((k) => k === 'status' ? `Status → ${p.status}` : k === 'fortschritt' ? `Fortschritt → ${p.fortschritt} %`
        : k === 'naechster' ? `Nächster Schritt: ${p.naechster}` : k === 'notizen' ? 'Notizen geändert' : `${k} geändert`);
      const daten = {};
      if (geaendert.includes('status')) daten.status = p.status;
      if (geaendert.includes('fortschritt')) daten.fortschritt = p.fortschritt;
      protokoll({ wer, text: teile.join(', '), projekt: p.id, art: 'projekt', daten: Object.keys(daten).length ? daten : null });
    }
    return p;
  },

  // Token-Check nach einer Änderung: Tokens der KI-Sitzung (pro Modell), API-Kosten nach Listenpreis,
  // Zuwachs seit dem letzten Check derselben Sitzung (projektübergreifend) und die Abo-Limits (5 h / Woche).
  'projekt.tokencheck'(x, wer) {
    const modelle = x.modelle && typeof x.modelle === 'object' ? x.modelle : {};
    const e = lesen('einstellungen').daten;
    const usd = (m, [i, o, cw, cr]) => {
      const k = Object.keys(e.preise || {}).filter((p) => m.startsWith(p)).sort((a, b) => b.length - a.length)[0];
      if (!k) return 0;
      const p = e.preise[k];
      const betrag = (i * (p.input || 0) + o * (p.output || 0) + cw * (p.cacheWrite || 0) + cr * (p.cacheRead || 0)) / 1e6;
      return p.waehrung === 'EUR' ? betrag / (e.usdZuEur || 1) : betrag;
    };
    let tokens = 0, kosten = 0;
    const ohnePreis = [];
    for (const [m, w] of Object.entries(modelle)) {
      const z = [0, 1, 2, 3].map((i) => Math.max(0, Number(w?.[i]) || 0));
      tokens += z[0] + z[1] + z[2] + z[3];
      const k = usd(m, z);
      if (k === 0 && z.some(Boolean) && !Object.keys(e.preise || {}).some((p) => m.startsWith(p))) ohnePreis.push(m);
      kosten += k;
    }
    const prozent = (v) => {
      if (v === undefined || v === '' || v === null) return null;
      if (typeof v === 'boolean' || !Number.isFinite(Number(v))) throw new Error('Limit muss eine Zahl von 0 bis 100 sein');
      return Math.min(100, Math.max(0, Number(v)));
    };
    const zeit = (v) => (v && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
    const { p, c } = aendern('projekte', (d) => {
      const p = findeProjekt(d, x.id);
      const sitzung = norm(x.sitzung) || null;
      const vorher = sitzung && d.projekte.flatMap((q) => q.tokenchecks || []).filter((c) => c.sitzung === sitzung)
        .sort((a, b) => a.zeit.localeCompare(b.zeit)).at(-1);
      const c = {
        id: id('tc'), zeit: jetzt(), wer, text: norm(x.text), sitzung, tokens, usd: Math.round(kosten * 1e4) / 1e4,
        plusTokens: tokens - (vorher?.tokens || 0), plusUsd: Math.round((kosten - (vorher?.usd || 0)) * 1e4) / 1e4,
        limit5h: prozent(x.limit5h), reset5h: zeit(x.reset5h), limitWoche: prozent(x.limitWoche), resetWoche: zeit(x.resetWoche),
        ...(ohnePreis.length ? { ohnePreis } : {}),
      };
      // Verbrauch seit dem letzten Check mit Limit (kontoweit, also über alle Projekte). Neuer Reset = neues Fenster ab 0.
      const alle = d.projekte.flatMap((q) => q.tokenchecks || []).sort((a, b) => a.zeit.localeCompare(b.zeit));
      for (const [feld, reset, plus] of [['limit5h', 'reset5h', 'plus5h'], ['limitWoche', 'resetWoche', 'plusWoche']]) {
        if (c[feld] == null) { c[plus] = null; continue; }
        const v = alle.filter((q) => q[feld] != null).at(-1);
        if (!v) { c[plus] = null; continue; }
        const gleich = v[reset] && c[reset] ? v[reset] === c[reset] : c[feld] >= v[feld];
        c[plus] = gleich ? Math.max(0, c[feld] - v[feld]) : c[feld];
      }
      (p.tokenchecks ||= []).push(c);
      if (p.tokenchecks.length > 200) p.tokenchecks.splice(0, p.tokenchecks.length - 200);
      p.aktualisiert = jetzt();
      return { p, c };
    });
    const f = (n) => n.toLocaleString('de-DE');
    const pl = (v) => (v != null ? ` (+${v})` : '');
    const lim = [c.limit5h != null && `5h ${c.limit5h} %${pl(c.plus5h)}`, c.limitWoche != null && `Woche ${c.limitWoche} %${pl(c.plusWoche)}`].filter(Boolean).join(', ');
    protokoll({ wer, projekt: p.id, art: 'tokens', daten: { tokencheck: c.id },
      text: `${c.text ? `${c.text} | ` : ''}${f(c.tokens)} Tokens (+${f(c.plusTokens)}), API $${c.usd.toFixed(2)} (+$${c.plusUsd.toFixed(2)})${lim ? ` | ${lim}` : ''}` });
    // Wochenlimit bei 80 und 95 % aufs Handy, je Fenster einmal
    const stufe = c.limitWoche >= 95 ? 95 : c.limitWoche >= 80 ? 80 : 0;
    if (stufe) melden({ titel: `Claude-Wochenlimit ${stufe} %`, text: `Stand ${c.limitWoche} %`, art: 'limit', schluessel: `claudewoche|${String(c.resetWoche).slice(0, 10)}|${stufe}` });
    return c;
  },

  'projekt.loeschen'(x, wer) {
    const p = aendern('projekte', (d) => {
      const p = findeProjekt(d, x.id);
      d.projekte = d.projekte.filter((q) => q !== p);
      return p;
    });
    protokoll({ wer, text: `Projekt „${p.name}“ gelöscht`, projekt: p.id, art: 'projekt' });
    return { ok: true };
  },

  'aufgabe.neu'(x, wer) {
    const text = norm(x.text);
    if (!text) throw new Error('Text fehlt');
    const { p, a } = aendern('projekte', (d) => {
      const p = findeProjekt(d, x.projekt);
      const a = { id: id('a'), text, fertig: false, erledigt: null, faellig: x.faellig || null,
        wer: x.wer_macht ? wahl(x.wer_macht, WER, 'wer') : null, erstellt: jetzt(), aktualisiert: jetzt() };
      (p.aufgaben ||= []).push(a);
      p.aktualisiert = jetzt();
      return { p, a };
    });
    protokoll({ wer, text: `Aufgabe: ${a.text}`, projekt: p.id, art: 'aufgabe' });
    return a;
  },

  'aufgabe.update'(x, wer) {
    const { p, a, fertigNeu } = aendern('projekte', (d) => {
      const { p, a } = findeAufgabe(d, x.id);
      let fertigNeu = null;
      if (x.text !== undefined) a.text = norm(x.text);
      if (x.faellig !== undefined) a.faellig = x.faellig || null;
      if (x.wer_macht !== undefined) a.wer = x.wer_macht ? wahl(x.wer_macht, WER, 'wer') : null;
      if (x.fertig !== undefined && Boolean(x.fertig) !== a.fertig) {
        a.fertig = Boolean(x.fertig);
        a.erledigt = a.fertig ? jetzt() : null;
        fertigNeu = a.fertig;
      }
      a.aktualisiert = p.aktualisiert = jetzt();
      return { p, a, fertigNeu };
    });
    if (fertigNeu !== null) protokoll({ wer, text: `${fertigNeu ? 'Erledigt' : 'Wieder offen'}: ${a.text}`, projekt: p.id, art: 'aufgabe', daten: fertigNeu ? { erledigt: true } : null });
    return a;
  },

  'aufgabe.fertig'(x, wer) { return aktionen['aufgabe.update']({ id: x.id, fertig: x.fertig ?? true }, wer); },

  'aufgabe.loeschen'(x, wer) {
    const { p, a } = aendern('projekte', (d) => {
      const r = findeAufgabe(d, x.id);
      r.p.aufgaben = r.p.aufgaben.filter((q) => q !== r.a);
      return r;
    });
    protokoll({ wer, text: `Aufgabe gelöscht: ${a.text}`, projekt: p.id, art: 'aufgabe' });
    return { ok: true };
  },

  'aufgabe.sortieren'(x) {
    return aendern('projekte', (d) => {
      const p = findeProjekt(d, x.projekt);
      const pos = new Map(x.ids.map((v, i) => [v, i]));
      p.aufgaben.sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
      return { ok: true };
    });
  },

  'eingang.neu'(x, wer) {
    const text = String(x.text ?? '').trim();
    const anhaenge = (x.anhaenge || []).map(anhangPfad);
    if (!text && !anhaenge.length) throw new Error('Text fehlt');
    const e = aendern('eingang', (d) => {
      const e = {
        id: id('e'), text, erstellt: jetzt(), wer,
        art: x.art ? wahl(x.art, ART, 'art') : 'aufgabe',
        wichtigkeit: x.wichtigkeit ? wahl(x.wichtigkeit, PRIO, 'wichtigkeit') : 'mittel',
        projekt: x.projekt || null, status: 'neu', anhaenge,
        ergebnis: null, ergebnisProjekt: null, bearbeitet: null,
      };
      d.eintraege.push(e);
      return e;
    });
    protokoll({ wer, text: `Neu im Eingang: ${text.slice(0, 80)}`, projekt: e.projekt, art: 'eingang' });
    return e;
  },

  'eingang.update'(x, wer) {
    let alterStatus;
    const e = aendern('eingang', (d) => {
      const e = finde(d.eintraege, x.id, 'Eingangs-Punkt');
      alterStatus = e.status;
      if (x.status !== undefined) e.status = wahl(x.status, EINGANG_STATUS, 'status');
      if (x.ergebnis !== undefined) e.ergebnis = norm(x.ergebnis) || null;
      if (x.projekt !== undefined) e.projekt = x.projekt || null;
      if (x.ergebnisProjekt !== undefined) e.ergebnisProjekt = x.ergebnisProjekt || null;
      if (x.text !== undefined) e.text = String(x.text);
      if (x.art !== undefined) e.art = wahl(x.art, ART, 'art');
      if (x.wichtigkeit !== undefined) e.wichtigkeit = wahl(x.wichtigkeit, PRIO, 'wichtigkeit');
      e.bearbeitet = jetzt();
      return e;
    });
    if (e.status !== alterStatus && e.status !== 'gelesen')
      protokoll({ wer, text: `Eingang ${e.status}: ${e.text.slice(0, 60)}${e.ergebnis ? ` → ${e.ergebnis}` : ''}`, projekt: e.ergebnisProjekt || e.projekt, art: 'eingang' });
    // Meldung aufs Handy: eine KI hat seinen Eingangs-Punkt abgeschlossen
    if (e.status !== alterStatus && ['erledigt', 'verschoben'].includes(e.status) && wer !== 'ich')
      melden({ titel: `${werName(wer)}: ${e.status === 'erledigt' ? 'Eingang erledigt' : 'Als Aufgabe übernommen'}`, text: `${e.text.slice(0, 70)}${e.ergebnis ? ` → ${e.ergebnis}` : ''}`, art: 'eingang' });
    return e;
  },

  // kz melden: eine KI braucht dich (Frage, kommt nicht weiter, wichtiges Ergebnis)
  'meldung.neu'(x, wer) {
    const text = norm(x.text);
    if (!text) throw new Error('Text fehlt');
    const m = melden({ titel: norm(x.titel) || `${werName(wer)} braucht dich`, text, art: 'frage' });
    protokoll({ wer, text: `Meldung ans Handy: ${text.slice(0, 80)}`, projekt: x.projekt || null, art: 'system' });
    return m;
  },

  'eingang.loeschen'(x) {
    return aendern('eingang', (d) => { d.eintraege = d.eintraege.filter((e) => e.id !== x.id); return { ok: true }; });
  },

  'ablage.neu'(x, wer) {
    const s = aendern('ablage', (d) => {
      const s = {
        id: id('s'), titel: norm(x.titel) || norm(x.inhalt).split('\n')[0].slice(0, 60) || 'Ohne Titel',
        art: x.art || 'snippet', inhalt: String(x.inhalt ?? ''), sprache: x.sprache || null,
        ordner: x.ordner || null, tags: tags(x.tags), erstellt: jetzt(), aktualisiert: jetzt(),
      };
      if (s.ordner && !d.ordner.includes(s.ordner)) d.ordner.push(s.ordner);
      d.eintraege.push(s);
      return s;
    });
    protokoll({ wer, text: `Ablage: ${s.titel}`, art: 'ablage' });
    return s;
  },

  'ablage.update'(x) {
    return aendern('ablage', (d) => {
      const s = finde(d.eintraege, x.id, 'Ablage-Eintrag');
      for (const k of ['titel', 'art', 'inhalt', 'sprache', 'ordner']) if (x[k] !== undefined) s[k] = x[k];
      if (x.tags !== undefined) s.tags = tags(x.tags);
      if (s.ordner && !d.ordner.includes(s.ordner)) d.ordner.push(s.ordner);
      s.aktualisiert = jetzt();
      return s;
    });
  },

  'ablage.loeschen'(x) {
    return aendern('ablage', (d) => { d.eintraege = d.eintraege.filter((e) => e.id !== x.id); return { ok: true }; });
  },

  'ablage.ordner'(x) {
    // Ordner anlegen / umbenennen / löschen (Einträge wandern mit bzw. werden ordnerlos)
    return aendern('ablage', (d) => {
      if (x.alt && x.neu) {
        d.ordner = d.ordner.map((o) => (o === x.alt ? x.neu : o));
        for (const s of d.eintraege) if (s.ordner === x.alt) s.ordner = x.neu;
      } else if (x.neu && !d.ordner.includes(x.neu)) d.ordner.push(x.neu);
      else if (x.loeschen) {
        d.ordner = d.ordner.filter((o) => o !== x.loeschen);
        for (const s of d.eintraege) if (s.ordner === x.loeschen) s.ordner = null;
      }
      return { ok: true };
    });
  },

  'zwischenablage.neu'(x) {
    const ein = lesen('einstellungen').daten.zwischenablage;
    if (!ein.aktiv) return { ignoriert: 'pausiert' };
    const app = norm(x.app);
    if (app && ein.ausgeschlosseneApps.some((a) => a.toLowerCase() === app.toLowerCase())) return { ignoriert: 'app ausgeschlossen' };
    const art = x.bild ? 'bild' : /^https?:\/\/\S+$/.test(norm(x.inhalt)) ? 'link' : 'text';
    if (art !== 'bild') {
      if (!norm(x.inhalt)) return { ignoriert: 'leer' };
      if (siehtGeheimAus(x.inhalt)) return { ignoriert: 'sieht nach Geheimnis aus' };
    }
    const hash = crypto.createHash('sha256').update(x.bild ? x.hash || x.bild : String(x.inhalt)).digest('hex');
    return aendern('zwischenablage', (d) => {
      const alt = d.eintraege.find((e) => e.hash === hash);
      if (alt) {
        alt.anzahl = (alt.anzahl || 1) + 1;
        alt.zuletzt = jetzt();
        if (app) alt.app = app;
        d.eintraege = [alt, ...d.eintraege.filter((e) => e !== alt)];
        return alt;
      }
      const e = { id: id('z'), art, inhalt: art === 'bild' ? null : String(x.inhalt), bild: x.bild || null, hash, app: app || null,
        erstellt: jetzt(), zuletzt: jetzt(), anzahl: 1, gepinnt: false };
      d.eintraege.unshift(e);
      // Höchstgrenze: gepinnte bleiben immer
      let frei = 0;
      d.eintraege = d.eintraege.filter((q) => q.gepinnt || ++frei <= (ein.max || 1000));
      return e;
    });
  },

  'zwischenablage.update'(x) {
    return aendern('zwischenablage', (d) => {
      const e = finde(d.eintraege, x.id, 'Eintrag');
      if (x.gepinnt !== undefined) e.gepinnt = Boolean(x.gepinnt);
      return e;
    });
  },

  'zwischenablage.loeschen'(x) {
    return aendern('zwischenablage', (d) => {
      d.eintraege = x.alle ? d.eintraege.filter((e) => e.gepinnt) : d.eintraege.filter((e) => e.id !== x.id);
      return { ok: true };
    });
  },

  'einstellungen.update'(x) {
    return aendern('einstellungen', (d) => {
      for (const [k, v] of Object.entries(x.patch || {})) {
        if (k === 'version') continue;
        // preise/farben komplett ersetzen (sonst ließe sich nichts löschen), andere Objekte zusammenführen
        const mischen = !['preise', 'farben'].includes(k) && v && typeof v === 'object' && !Array.isArray(v) && d[k] && typeof d[k] === 'object';
        d[k] = mischen ? { ...d[k], ...v } : v;
      }
      return d;
    });
  },

  'verlauf.neu'(x, wer) {
    if (!norm(x.text)) throw new Error('Text fehlt');
    return protokoll({ wer, text: norm(x.text), projekt: x.projekt || null, art: x.art || 'notiz' });
  },
};

// Passwörter, Tokens, API-Keys nicht in die Zwischenablage-Historie
export function siehtGeheimAus(text) {
  const t = String(text).trim();
  if (/(sk-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[abpr]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.)/.test(t)) return true;
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) return true;
  if (/\b(password|passwort|kennwort|api[_-]?key|secret|token)\s*[:=]\s*\S{6,}/i.test(t)) return true;
  // einzelnes Wort ohne Leerzeichen, 12–128 Zeichen, mit Groß-, Kleinbuchstaben, Ziffern und Sonderzeichen → wie ein Passwort
  if (!/\s/.test(t) && t.length >= 12 && t.length <= 128 && !/^https?:/.test(t) && !/[\\/]/.test(t)
    && /[a-z]/.test(t) && /[A-Z]/.test(t) && /\d/.test(t) && /[^A-Za-z0-9]/.test(t)) return true;
  // lange zufällige Zeichenkette (hohe Entropie) → Token
  if (!/\s/.test(t) && t.length >= 32 && /^[A-Za-z0-9_\-+/=.]+$/.test(t) && /\d/.test(t) && /[a-zA-Z]/.test(t) && !/^https?:/.test(t)) return true;
  return false;
}

export function ausfuehren(typ, daten = {}, wer = 'ich') {
  const f = aktionen[typ];
  if (!f) throw new Error(`Unbekannte Aktion: ${typ}`);
  return f(daten, WER.includes(wer) ? wer : 'ich');
}
