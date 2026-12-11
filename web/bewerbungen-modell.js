// Felder, Statuswerte und Regeln der Bewerbungen. Gemeinsam für den Server (Prüfung), die Web-Seite und die Tests.
// BEWERBUNG_SPALTEN sind die zehn Spalten der alten Praktikumsbewerbungen.xlsx (der Import hängt daran), alles Neue steht in BEWERBUNG_ZUSATZ.
export const BEWERBUNG_SPALTEN = [
  ['nr', 'Nr'], ['firma', 'Firma'], ['bereich', 'Bereich'],
  ['ansprechpartner', 'Ansprechpartner'], ['strasse', 'Straße'], ['ort', 'PLZ / Ort'],
  ['email', 'E-Mail'], ['gesendet', 'Gesendet am'], ['status', 'Status'], ['notiz', 'Notiz'],
];
export const BEWERBUNG_ZUSATZ = [
  ['art', 'Art'], ['zeitraum', 'Zeitraum'], ['telefon', 'Telefon'], ['webseite', 'Webseite'],
  ['antwort', 'Antwort am'], ['termin', 'Termin'], ['nachfassen', 'Nachfassen am'],
];
export const BEWERBUNG_STATUS = ['Offen', 'Absage', 'Zusage', 'Gespräch', 'Rückfrage', 'Geplant', 'Zurückgezogen'];
export const BEWERBUNG_ARTEN = ['Praktikum', 'Ausbildung', 'Minijob', 'Ferienjob', 'Sonstiges'];
export const BEWERBUNG_EREIGNIS_ARTEN = ['Gesendet', 'Bestätigung', 'Nachgefragt', 'Antwort', 'Gespräch', 'Status', 'Notiz'];
export const ABGESCHLOSSEN = ['Absage', 'Zurückgezogen'];
export const NACHFASS_TAGE = 14; // so lange ohne Antwort, dann erinnert die Seite ans Nachfassen

// ---------- Reiter ----------
// Die Bewerbungen-Seite hat Reiter (Praktikum, Ausbildung, … und eigene). Jede Bewerbung hat `reiter` = Id des Reiters oder ''.
export const REITER_ALLE = '*'; // Auswahl „Alle“: alles, auch ohne Reiter
export const REITER_OHNE = '-'; // Auswahl „Ohne Reiter“
export const REITER_MAX = 20;
/** Id des Reiters einer Bewerbung; '' = ohne Reiter (auch wenn der Reiter inzwischen gelöscht wurde). */
export const reiterVon = (e, reiter) => (reiter.some((r) => r.id === e.reiter) ? e.reiter : '');
/** Gehört die Bewerbung zur Auswahl (REITER_ALLE, REITER_OHNE oder eine Reiter-Id)? */
export const inReiter = (e, auswahl, reiter) => auswahl === REITER_ALLE || reiterVon(e, reiter) === (auswahl === REITER_OHNE ? '' : auswahl);

// ---------- Datum (nur JJJJ-MM-TT, ohne Zeitzone) ----------
const MS_TAG = 86400000;
const tagNr = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / MS_TAG : null;
};
/** Ganze Tage von `von` bis `bis` (negativ, wenn `bis` früher liegt); null bei fehlendem Datum. */
export function tageZwischen(von, bis) {
  const a = tagNr(von), b = tagNr(bis);
  return a == null || b == null ? null : b - a;
}
export function istDatum(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v; // 30.02. fällt durch
}
/** Termin: JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM */
export const istTermin = (v) => {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(v);
  return !!m && istDatum(m[1]) && (m[2] === undefined || (+m[2] < 24 && +m[3] < 60));
};
const deutsch = (iso) => (tagNr(iso) == null ? '' : iso.slice(0, 10).split('-').reverse().join('.'));

// ---------- Ist die Bewerbung angekommen? ----------
/** Neuestes Ereignis (nach Datum, am selben Tag das zuletzt eingetragene) oder undefined. */
export const letztesEreignis = (e) => [...(e.ereignisse || [])].sort((a, b) => String(a.datum).localeCompare(String(b.datum))).at(-1);
/** Datum der ersten Eingangsbestätigung (Ereignis „Bestätigung“, auch vom Praktikum-Check) oder '' (keine). */
export const bestaetigt = (e) => (e.ereignisse || []).filter((x) => x.art === 'Bestätigung').map((x) => String(x.datum || '')).sort()[0] ?? '';
const RUECKMELDUNG = ['Bestätigung', 'Antwort', 'Gespräch'];
/** Abgeschickt, offen und noch gar nichts gehört (keine Bestätigung, keine Antwort). */
export const ohneRueckmeldung = (e) => e.status === 'Offen' && !!e.gesendet && !e.antwort && !(e.ereignisse || []).some((x) => RUECKMELDUNG.includes(x.art));
/** Der Praktikum-Check trägt eine zurückgekommene Mail als Notiz „Mail unzustellbar: …“ ein; gilt, bis etwas Neueres im Verlauf steht. */
export const unzustellbar = (e) => { const l = letztesEreignis(e); return l?.art === 'Notiz' && /^Mail unzustellbar/.test(l.text || ''); };

// ---------- Was als Nächstes zu tun ist ----------
const STATUS_RANG = { Gespräch: 0, Zusage: 1, Rückfrage: 2, Offen: 3, Geplant: 4, Absage: 5, Zurückgezogen: 6 };
export const statusRang = (s) => STATUS_RANG[s] ?? 7;

/**
 * Der nächste Schritt zu einer Bewerbung oder null (abgeschlossen).
 * art: termin | ergebnis | zusage | unzustellbar | rueckfrage | nachfassen | planung | warten.
 * rang (klein = wichtig) ordnet die Liste „Jetzt dran“, `jetzt` sagt, ob die Bewerbung dort erscheinen soll.
 */
export function naechsterSchritt(e, heute) {
  if (ABGESCHLOSSEN.includes(e.status)) return null;
  const termin = e.termin ? String(e.termin).slice(0, 10) : '';
  if (termin) {
    const d = tageZwischen(heute, termin);
    if (d >= 0) return { art: 'termin', rang: 0, jetzt: true, dringend: d <= 2, datum: e.termin, text: `${d === 0 ? 'Heute' : d === 1 ? 'Morgen' : `In ${d} Tagen`}: Termin${e.status === 'Gespräch' ? ' (Gespräch)' : ''}` };
    if (e.status === 'Gespräch') return { art: 'ergebnis', rang: 1, jetzt: true, dringend: true, datum: termin, text: `Termin war vor ${-d} Tagen: Ergebnis eintragen` };
  }
  if (e.status === 'Zusage') return { art: 'zusage', rang: 2, jetzt: true, dringend: true, text: 'Zusage da: antworten und Einzelheiten klären' };
  if (e.status === 'Geplant') return { art: 'planung', rang: 5, jetzt: true, text: 'Noch nicht abgeschickt' };
  if (unzustellbar(e)) return { art: 'unzustellbar', rang: 2, jetzt: true, dringend: true, text: 'Mail kam nicht an: Adresse prüfen und neu schicken' };
  if (e.nachfassen) {
    const d = tageZwischen(heute, e.nachfassen);
    if (d != null && d <= 0) return { art: 'nachfassen', rang: 3, jetzt: true, dringend: true, datum: e.nachfassen, text: d === 0 ? 'Heute nachfassen' : `Nachfassen überfällig (${-d} ${-d === 1 ? 'Tag' : 'Tage'})` };
    if (d != null) return { art: 'warten', rang: 6, jetzt: false, datum: e.nachfassen, text: `Nachfassen am ${deutsch(e.nachfassen)}` };
  }
  if (e.status === 'Rückfrage') return { art: 'rueckfrage', rang: 2, jetzt: true, dringend: true, text: 'Rückfrage der Firma beantworten' };
  const t = tageZwischen(e.gesendet, heute);
  if (t == null) return { art: 'warten', rang: 6, jetzt: false, text: 'Wartet auf Antwort' };
  if (t >= NACHFASS_TAGE) return { art: 'nachfassen', rang: 4, jetzt: true, datum: e.gesendet, text: `${t} Tage ohne Antwort: nachfassen` };
  return { art: 'warten', rang: 6, jetzt: false, text: `Wartet auf Antwort (${t} ${t === 1 ? 'Tag' : 'Tage'})` };
}

/** Alle Bewerbungen, die jetzt etwas brauchen, mit dem wichtigsten zuerst (Termine nach Datum, Nachfassen: am längsten wartend zuerst). */
export function erinnerungen(liste, heute) {
  return liste
    .map((e) => ({ e, s: naechsterSchritt(e, heute) }))
    .filter((x) => x.s?.jetzt)
    .sort((a, b) => a.s.rang - b.s.rang || String(a.s.datum || '').localeCompare(String(b.s.datum || '')) || a.e.nr - b.e.nr);
}

/** Kennzahlen: Anzahl je Status, wie viele schon geantwortet oder den Eingang bestätigt haben, durchschnittliche Wartezeit (nur wo beides eingetragen ist). */
export function kennzahlen(liste) {
  const nachStatus = Object.fromEntries(BEWERBUNG_STATUS.map((s) => [s, 0]));
  for (const e of liste) nachStatus[e.status] = (nachStatus[e.status] || 0) + 1;
  const abgeschickt = liste.filter((e) => e.status !== 'Geplant').length;
  const beantwortet = liste.filter((e) => !['Offen', 'Geplant'].includes(e.status)).length;
  const wartezeiten = liste.map((e) => tageZwischen(e.gesendet, e.antwort)).filter((t) => t != null && t >= 0);
  return {
    gesamt: liste.length, nachStatus, abgeschickt, beantwortet, bestaetigt: liste.filter(bestaetigt).length,
    quote: abgeschickt ? Math.round((beantwortet / abgeschickt) * 100) : null,
    schnittTage: wartezeiten.length ? Math.round(wartezeiten.reduce((a, b) => a + b, 0) / wartezeiten.length) : null,
  };
}

// ---------- Nachfrage-Mail ----------
export function anrede(ansprechpartner) {
  const m = /^(Frau|Herr)\s+(.+)$/i.exec(String(ansprechpartner || '').trim());
  if (!m) return 'Guten Tag';
  return `Guten Tag ${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${m[2].trim().split(/\s+/).at(-1)}`;
}
const FUER = { Praktikum: ' für ein Praktikum', Ausbildung: ' für einen Ausbildungsplatz', Minijob: ' für den Minijob', Ferienjob: ' für den Ferienjob' };
/** Betreff und Text der Nachfrage. `absender` ist der Name unter der Mail (steht nicht im Code, die Seite fragt einmal danach). */
export function nachfrageMail(e, absender) {
  const wann = e.gesendet ? `am ${deutsch(e.gesendet)}` : 'vor einiger Zeit';
  const was = `meine Bewerbung${FUER[e.art] || ''}${e.zeitraum ? ` im Zeitraum ${e.zeitraum}` : ''}`;
  return {
    betreff: e.gesendet ? `Nachfrage zu meiner Bewerbung vom ${deutsch(e.gesendet)}` : 'Nachfrage zu meiner Bewerbung',
    text: `${anrede(e.ansprechpartner)},\n\n${wann} habe ich Ihnen ${was} geschickt. Ich wollte kurz nachfragen, ob sie angekommen ist und ob es schon einen Stand gibt.\n\nIch freue mich über eine kurze Rückmeldung.\n\nMit freundlichen Grüßen\n${absender || ''}`.trimEnd(),
  };
}

// ---------- Export ----------
const CSV_FELDER = [...BEWERBUNG_SPALTEN, ...BEWERBUNG_ZUSATZ];
/** Semikolon-getrennt (Excel in Deutschland). Zellen mit Anführungszeichen, Semikolon oder Zeilenumbruch werden eingeklammert. */
export function bewerbungenCsv(liste) {
  const zelle = (v) => {
    let s = String(v ?? '');
    // Excel soll nichts als Formel auswerten (Telefonnummern wie „+49 541 …“ bleiben unverändert)
    if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s()/.-]*$/.test(s))) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const kopf = [...CSV_FELDER.map(([, n]) => n), 'Wunschfirma', 'Eingang bestätigt'];
  return [kopf, ...liste.map((e) => [...CSV_FELDER.map(([k]) => e[k]), e.favorit ? 'ja' : '', bestaetigt(e)])].map((z) => z.map(zelle).join(';')).join('\r\n');
}
