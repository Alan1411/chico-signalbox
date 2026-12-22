// Bewerbungen: oben „Jetzt dran“ (was Aufmerksamkeit braucht), darunter Liste, Pipeline oder Tabelle und rechts die Detailspalte
// mit Kontakt, Fristen, Verlauf und Notiz. Die Regeln (nächster Schritt, Kennzahlen, Mailtext, CSV) stehen in bewerbungen-modell.js.
import { html, useState, useEffect, useMemo } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import { t as uebersetzt, SPRACHE } from '../sprache.js';
import { useStore, aktion, datum, tagKey, toast, kopieren } from '../util.js';
import { Dialog, Fehler, Skeleton, Leer, Bearbeitbar } from '../komponenten.js';
import {
  BEWERBUNG_SPALTEN, BEWERBUNG_ZUSATZ, BEWERBUNG_STATUS as STATUS, BEWERBUNG_ARTEN as ARTEN, BEWERBUNG_EREIGNIS_ARTEN as EREIGNIS_ARTEN,
  ABGESCHLOSSEN, statusRang, tageZwischen, naechsterSchritt, erinnerungen, kennzahlen, nachfrageMail, bewerbungenCsv,
  REITER_ALLE, REITER_OHNE, inReiter, reiterVon, bestaetigt, ohneRueckmeldung, letztesEreignis as letztes,
} from '../bewerbungen-modell.js';

// Farbe trägt nur die Statuszelle; Orange bleibt der Auswahl vorbehalten
const FARBE = { Offen: 'var(--warn)', Rückfrage: 'var(--st-wartet)', Gespräch: 'var(--st-fertig)', Zusage: 'var(--ok)', Absage: 'var(--danger)', Geplant: 'var(--st-idee)', Zurückgezogen: 'var(--st-idee)' };
const HAUPT_STATUS = ['Offen', 'Rückfrage', 'Gespräch', 'Zusage', 'Absage'];
const SORT = [['relevanz', 'Wichtigste zuerst'], ['nr', 'Nr'], ['firma', 'Firma'], ['gesendet', 'Gesendet'], ['status', 'Status']];
const SUCHFELDER = [...BEWERBUNG_SPALTEN, ...BEWERBUNG_ZUSATZ].map(([k]) => k).filter((k) => k !== 'nr');
const WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const EREIGNIS_FARBE = { Gesendet: 'var(--text-3)', Bestätigung: 'var(--st-fertig)', Nachgefragt: 'var(--st-wartet)', Antwort: 'var(--ok)', Gespräch: 'var(--st-fertig)', Status: 'var(--warn)', Notiz: 'var(--text-3)' };

const merke = (k, v) => { try { localStorage.setItem(`kz.${k}`, JSON.stringify(v)); } catch {} };
const hole = (k, d) => { try { return JSON.parse(localStorage.getItem(`kz.${k}`)) ?? d; } catch { return d; } };

// ---------- Anzeige-Helfer ----------
const terminText = (t) => {
  if (!t) return '';
  const [tag, uhr] = String(t).split('T');
  const d = new Date(`${tag}T00:00:00`);
  return Number.isNaN(d.getTime()) ? String(t) : `${uebersetzt(WOCHENTAG[d.getDay()])} ${datum(tag)}${uhr ? `, ${uhr}${SPRACHE === 'de' ? ' Uhr' : ''}` : ''}`;
};
const kurzDatum = (tag) => { const d = datum(tag); return d === '–' ? '' : d.slice(0, 5); };
function vor(tag, heute) {
  const t = tageZwischen(tag, heute);
  if (t == null) return '';
  return t === 0 ? 'heute' : t === 1 ? 'gestern' : t < 0 ? `in ${-t} Tagen` : `vor ${t} Tagen`;
}
const ZEIT_LABEL = { ergebnis: 'Ergebnis', zusage: 'Zusage', unzustellbar: 'Kam nicht an', rueckfrage: 'Rückfrage', nachfassen: 'Nachfassen', planung: 'Geplant' };
function zeitZelle(s) {
  if (s.art === 'termin') { const [tag, uhr] = String(s.datum).split('T'); return `${kurzDatum(tag)}${uhr ? ` ${uhr}` : ''}`; }
  return ZEIT_LABEL[s.art] || '';
}
const erste = (t) => String(t || '').split('\n')[0];
const upd = (e, feld) => (wert) => aktion('bewerbung.update', { id: e.id, [feld]: wert }).catch(() => {});
// Zu einem Reiter wie „Praktikum Schule“ passt die Art „Praktikum“, zu „Ausbildung“ die Art „Ausbildung“ (für neue Bewerbungen)
const artZuReiter = (name) => ARTEN.find((a) => String(name).toLowerCase().includes(a.toLowerCase())) || 'Praktikum';

function sortiere(liste, [k, d]) {
  const nr = (a, b) => a.nr - b.nr;
  const f = {
    relevanz: (a, b) => statusRang(a.status) - statusRang(b.status) || String(a.gesendet || '9').localeCompare(String(b.gesendet || '9')) || nr(a, b),
    nr,
    firma: (a, b) => a.firma.localeCompare(b.firma, 'de'),
    gesendet: (a, b) => String(a.gesendet || '').localeCompare(String(b.gesendet || '')) || nr(a, b),
    status: (a, b) => statusRang(a.status) - statusRang(b.status) || nr(a, b),
  }[k] || nr;
  return [...liste].sort((a, b) => f(a, b) * d);
}
const START_RICHTUNG = { gesendet: -1 };
// Filter der Liste: Aktiv, Alle, ein Status oder eine der Rückmeldungs-Gruppen (quer über die Status)
const RUECKMELDUNG = [['bestaetigt', 'Eingang bestätigt', (e) => !!bestaetigt(e)], ['ohne', 'Keine Rückmeldung', ohneRueckmeldung]];
const passt = (filter) => (filter === 'aktiv' ? (e) => !ABGESCHLOSSEN.includes(e.status) : filter === 'alle' ? () => true
  : RUECKMELDUNG.find(([k]) => k === filter)?.[2] || ((e) => e.status === filter));

function csvLaden(liste) {
  const blob = new Blob(['﻿', bewerbungenCsv(liste)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bewerbungen-${tagKey()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const StatusZelle = ({ s }) => html`<span class="abzeichen punkt" style=${{ '--f': FARBE[s] }}>${s}</span>`;

// ---------- Seite ----------
export function Bewerbungen() {
  const s = useStore();
  const [ansicht, setAnsicht] = useState(hole('bw.ansicht', 'liste'));
  const [filter, setFilter] = useState(hole('bw.filter', 'aktiv'));
  const [art, setArt] = useState('');
  const [suche, setSuche] = useState('');
  const [sort, setSort] = useState(hole('bw.sort', ['relevanz', 1]));
  const [sel, setSel] = useState(null);
  const [edit, setEdit] = useState(null);
  const [alleJetzt, setAlleJetzt] = useState(false);
  const [reiterSel, setReiterSel] = useState(hole('bw.reiter', REITER_ALLE)); // Auswahl: Alle, Ohne Reiter oder die Id eines Reiters
  const [reiterNeu, setReiterNeu] = useState(null); // Text im Feld „neuer Reiter“ (null = Feld zu)
  const [reiterBearb, setReiterBearb] = useState(null); // { id, name } beim Umbenennen
  const [reiterLoesch, setReiterLoesch] = useState(false);
  const [verschiebeZiel, setVerschiebeZiel] = useState('');
  useEffect(() => merke('bw.reiter', reiterSel), [reiterSel]);
  useEffect(() => merke('bw.ansicht', ansicht), [ansicht]);
  useEffect(() => merke('bw.filter', filter), [filter]);
  useEffect(() => merke('bw.sort', sort), [sort]);
  useEffect(() => {
    const f = (ev) => {
      if (ev.key !== 'Escape' || edit || !sel || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
      setSel(null);
    };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [edit, sel]);

  // Wer unten in der Liste oder oben in „Jetzt dran“ klickt, soll die Details gleich sehen
  useEffect(() => {
    const l = sel && document.querySelector('.bw-layout');
    if (l && l.getBoundingClientRect().top > innerHeight * 0.4) l.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [sel]);

  const gesamt = s.bewerbungen?.eintraege || [];
  const reiter = s.bewerbungen?.reiter || [];
  // Ein Reiter, den es nicht mehr gibt (z. B. auf einem anderen Gerät gelöscht), fällt auf „Alle“ zurück
  const auswahl = reiterSel === REITER_ALLE || reiterSel === REITER_OHNE || reiter.some((r) => r.id === reiterSel) ? reiterSel : REITER_ALLE;
  const echterReiter = reiter.find((r) => r.id === auswahl) || null;
  // Der Reiter gilt für die ganze Seite: Jetzt dran, Zähler, Liste, Pipeline, Tabelle und Export zeigen nur seine Bewerbungen
  const alle = useMemo(() => gesamt.filter((e) => inReiter(e, auswahl, reiter)), [gesamt, auswahl, reiter]);
  const heute = tagKey();
  const q = suche.toLocaleLowerCase('de');
  // Suche und Art gelten für Zähler und Liste, der Statusfilter nur für die Liste
  const vorfilter = useMemo(() => alle.filter((e) => (!art || e.art === art)
    && (!q || SUCHFELDER.some((k) => String(e[k] ?? '').toLocaleLowerCase('de').includes(q)) || (e.ereignisse || []).some((x) => x.text.toLocaleLowerCase('de').includes(q)))), [alle, art, q]);
  const zaehler = useMemo(() => Object.fromEntries(STATUS.map((st) => [st, vorfilter.filter((e) => e.status === st).length])), [vorfilter]);
  const aktiv = vorfilter.filter((e) => !ABGESCHLOSSEN.includes(e.status)).length;
  const kz = useMemo(() => kennzahlen(alle), [alle]);
  const jetzt = useMemo(() => erinnerungen(alle, heute), [alle, heute]);
  const jetztGesamt = useMemo(() => erinnerungen(gesamt, heute), [gesamt, heute]); // für die Punkte an den Reitern
  const liste = useMemo(() => sortiere(vorfilter.filter(passt(filter)), sort), [vorfilter, filter, sort]);
  if (!s.geladen) return html`<div class="karte"><${Skeleton} zeilen=${6} /></div>`;

  const gewaehlt = alle.find((e) => e.id === sel) || null;
  const sortKey = (k) => setSort([k, START_RICHTUNG[k] || 1]);
  const kopfSort = (k) => setSort([k, sort[0] === k ? -sort[1] : START_RICHTUNG[k] || 1]);
  const filterKnoepfe = [['aktiv', 'Aktiv', aktiv], ['alle', 'Alle', vorfilter.length], ...STATUS
    .filter((st) => HAUPT_STATUS.includes(st) || zaehler[st] || filter === st).sort((a, b) => (HAUPT_STATUS.includes(a) ? HAUPT_STATUS.indexOf(a) : 9) - (HAUPT_STATUS.includes(b) ? HAUPT_STATUS.indexOf(b) : 9))
    .map((st) => [st, st, zaehler[st]])];
  const grenze = innerWidth <= 900 ? 3 : 5; // am Handy bleibt Platz für die Liste
  const sichtbarJetzt = alleJetzt ? jetzt : jetzt.slice(0, grenze);
  const arten = [...new Set([...ARTEN, ...alle.map((e) => e.art).filter(Boolean)])];
  const oeffne = (e) => setSel(e.id);

  // ---- Reiter ----
  const reiterName = (e) => reiter.find((r) => r.id === e.reiter)?.name || '';
  const tabs = [[REITER_ALLE, 'Alle'], ...reiter.map((r) => [r.id, r.name]), ...(gesamt.some((e) => !reiterVon(e, reiter)) || auswahl === REITER_OHNE ? [[REITER_OHNE, 'Ohne Reiter']] : [])];
  const zaehlReiter = (id) => gesamt.filter((e) => inReiter(e, id, reiter)).length;
  const dringendReiter = (id) => jetztGesamt.filter((x) => x.s.dringend && inReiter(x.e, id, reiter)).length;
  const waehleReiter = (id) => { setReiterSel(id); setReiterBearb(null); setReiterLoesch(false); setVerschiebeZiel(''); setSel(null); };
  const reiterAnlegen = async (ev) => {
    ev.preventDefault();
    const name = (reiterNeu || '').trim();
    if (!name) return;
    try { const r = await aktion('bewerbung.reiter.neu', { name }); setReiterNeu(null); waehleReiter(r.id); } catch {}
  };
  const reiterUmbenennen = async (ev) => {
    ev.preventDefault();
    const name = reiterBearb.name.trim();
    if (!name) return;
    try { await aktion('bewerbung.reiter.update', { id: reiterBearb.id, name }); setReiterBearb(null); } catch {}
  };
  const reiterLoeschen = () => aktion('bewerbung.reiter.loeschen', { id: echterReiter.id })
    .then((r) => { waehleReiter(REITER_ALLE); toast(`Reiter „${r.name}“ gelöscht, ${r.verschoben} ${r.verschoben === 1 ? 'Bewerbung steht' : 'Bewerbungen stehen'} jetzt unter „Ohne Reiter“`); }).catch(() => {});
  const alleVerschieben = () => aktion('bewerbung.verschieben', { ids: alle.map((e) => e.id), reiter: verschiebeZiel })
    .then((r) => { toast(`${r.anzahl} ${r.anzahl === 1 ? 'Bewerbung' : 'Bewerbungen'} nach „${r.name}“ verschoben`); waehleReiter(verschiebeZiel || REITER_ALLE); }).catch(() => {});
  const neueBewerbung = () => setEdit({ status: 'Offen', art: echterReiter ? artZuReiter(echterReiter.name) : 'Praktikum', reiter: echterReiter ? echterReiter.id : '' });

  return html`<${Fehler} text=${s.fehler.bewerbungen} />
    <section class="karte bewerbungen">
      <div class="karte-kopf"><h2>Bewerbungen</h2>
        <span class="rechts">
          <button class="knopf klein" onClick=${() => csvLaden(alle)} disabled=${!alle.length} title=${echterReiter ? `Die Bewerbungen im Reiter „${echterReiter.name}“ als CSV (öffnet in Excel)` : 'Die angezeigten Bewerbungen als CSV (öffnet in Excel)'}><${Icon} n="download" /> Export</button>
          <button class="knopf primaer" disabled=${!!s.fehler.bewerbungen} onClick=${neueBewerbung}><${Icon} n="plus" /> Neue Bewerbung</button>
        </span></div>

      <div class="bw-reiter" role="tablist" aria-label="Reiter">
        ${tabs.map(([id, name]) => html`<button role="tab" key=${id} class=${auswahl === id ? 'aktiv' : ''} aria-selected=${auswahl === id} onClick=${() => waehleReiter(id)}>
          ${name}<span class="anzahl">${zaehlReiter(id)}</span>${dringendReiter(id) > 0 && html`<span class="ki-punkt" style=${{ '--f': 'var(--warn)' }} title=${`${dringendReiter(id)} ${dringendReiter(id) === 1 ? 'Bewerbung braucht' : 'Bewerbungen brauchen'} dich bald`}></span>`}</button>`)}
        ${reiterNeu === null
          ? html`<button class="bw-reiter-neu" onClick=${() => setReiterNeu('')} title="Eigenen Reiter anlegen"><${Icon} n="plus" g=${14} /> Reiter</button>`
          : html`<form class="bw-reiter-form" onSubmit=${reiterAnlegen}>
              <input type="text" autofocus maxlength="60" placeholder="Name des Reiters" value=${reiterNeu} onInput=${(e) => setReiterNeu(e.target.value)} onKeyDown=${(e) => e.key === 'Escape' && setReiterNeu(null)} aria-label="Name des neuen Reiters" />
              <button class="knopf klein primaer" type="submit" disabled=${!reiterNeu.trim()}>Anlegen</button>
              <button class="knopf klein" type="button" onClick=${() => setReiterNeu(null)}>Abbrechen</button></form>`}
      </div>
      ${echterReiter && html`<div class="bw-reiter-leiste">
        ${reiterBearb
          ? html`<form class="bw-reiter-form" onSubmit=${reiterUmbenennen}>
              <input type="text" autofocus maxlength="60" value=${reiterBearb.name} onInput=${(e) => setReiterBearb({ ...reiterBearb, name: e.target.value })} onKeyDown=${(e) => e.key === 'Escape' && setReiterBearb(null)} aria-label="Neuer Name des Reiters" />
              <button class="knopf klein primaer" type="submit" disabled=${!reiterBearb.name.trim()}>Speichern</button>
              <button class="knopf klein" type="button" onClick=${() => setReiterBearb(null)}>Abbrechen</button></form>`
          : html`<span class="muted klein">Reiter „${echterReiter.name}“</span>
              <button class="knopf klein" onClick=${() => setReiterBearb({ id: echterReiter.id, name: echterReiter.name })}><${Icon} n="stift" /> Umbenennen</button>
              ${reiterLoesch
                ? html`<button class="knopf klein gefahr" onClick=${reiterLoeschen}>Reiter wirklich löschen</button>
                    <button class="knopf klein" onClick=${() => setReiterLoesch(false)}>Abbrechen</button>
                    <span class="muted klein">Die ${alle.length} ${alle.length === 1 ? 'Bewerbung bleibt' : 'Bewerbungen bleiben'} erhalten („Ohne Reiter“).</span>`
                : html`<button class="knopf klein gefahr" onClick=${() => setReiterLoesch(true)}><${Icon} n="loeschen" /> Löschen</button>`}`}
      </div>`}
      ${auswahl === REITER_OHNE && alle.length > 0 && html`<div class="bw-reiter-leiste">
        <span class="muted klein">${alle.length === 1 ? 'Diese Bewerbung hat' : `Diese ${alle.length} Bewerbungen haben`} noch keinen Reiter. Alle verschieben nach</span>
        <select value=${verschiebeZiel} onChange=${(e) => setVerschiebeZiel(e.target.value)} aria-label="Ziel-Reiter"><option value="">–</option>${reiter.map((r) => html`<option value=${r.id}>${r.name}</option>`)}</select>
        <button class="knopf klein primaer" disabled=${!verschiebeZiel} onClick=${alleVerschieben}>Verschieben</button>
      </div>`}

      ${jetzt.length > 0 && html`<section class="bw-jetzt" aria-label="Jetzt dran">
        <header><h3>Jetzt dran</h3><span class="bw-anzahl" title=${`${jetzt.length} ${jetzt.length === 1 ? 'Bewerbung braucht' : 'Bewerbungen brauchen'} etwas von dir`}>${jetzt.length}</span>
          ${jetzt.length > grenze && html`<button class="knopf klein" style="margin-left:auto" onClick=${() => setAlleJetzt(!alleJetzt)}>${alleJetzt ? 'Weniger' : `Alle ${jetzt.length}`}</button>`}</header>
        ${sichtbarJetzt.map(({ e, s: st }) => html`<button class="bw-jetzt-zeile" key=${e.id} onClick=${() => oeffne(e)}>
          <span class=${`zeit ${st.dringend ? 'dringend' : ''}`}>${zeitZelle(st)}</span>
          <span class="was"><strong>${e.firma}</strong><span>${st.text}</span></span>
          <${Icon} n="zurueck" g=${14} style="transform:rotate(180deg);color:var(--text-3)" />
        </button>`)}</section>`}

      <div class="bw-leiste">
        <div class="bw-status"><div class="gruppe" role="group" aria-label="Status">
          ${filterKnoepfe.map(([k, name, n]) => html`<button class=${filter === k ? 'aktiv' : ''} aria-pressed=${filter === k} onClick=${() => setFilter(k)}>
            ${FARBE[k] && html`<span class="ki-punkt" style=${{ '--f': FARBE[k] }}></span>`}${name} <span class="anzahl">${n}</span></button>`)}
        </div>
        <div class="gruppe" role="group" aria-label="Rückmeldung der Firma">
          ${RUECKMELDUNG.map(([k, name, f]) => html`<button class=${filter === k ? 'aktiv' : ''} aria-pressed=${filter === k} onClick=${() => setFilter(k)}
            title=${k === 'ohne' ? 'Abgeschickt, offen und noch keine Eingangsbestätigung oder Antwort' : 'Die Firma hat bestätigt, dass die Bewerbung angekommen ist'}>
            ${k === 'bestaetigt' && html`<${Icon} n="check" g=${14} />`}${name} <span class="anzahl">${vorfilter.filter(f).length}</span></button>`)}
        </div></div>
        ${kz.gesamt > 0 && html`<span class="bw-summe">${kz.abgeschickt} abgeschickt · ${kz.bestaetigt} Eingang bestätigt · ${kz.beantwortet} beantwortet${kz.quote != null ? ` (${kz.quote} %)` : ''}${kz.schnittTage != null ? ` · Ø ${kz.schnittTage} ${kz.schnittTage === 1 ? 'Tag' : 'Tage'} bis zur Antwort` : ''}</span>`}
      </div>

      <div class="bw-werkzeuge">
        <div class="gruppe" role="group" aria-label="Ansicht">
          ${[['liste', 'Liste', 'bewerbung'], ['pipeline', 'Pipeline', 'kanban'], ['tabelle', 'Tabelle', 'tabelle']].map(([k, n, ic]) =>
            html`<button class=${ansicht === k ? 'aktiv' : ''} aria-pressed=${ansicht === k} onClick=${() => setAnsicht(k)}><${Icon} n=${ic} /> ${n}</button>`)}
        </div>
        <input type="search" placeholder="Firma, Person, Ort, Notiz …" value=${suche} onInput=${(e) => setSuche(e.target.value)} aria-label="Bewerbungen durchsuchen" />
        <select value=${art} onChange=${(e) => setArt(e.target.value)} aria-label="Art"><option value="">Alle Arten</option>${arten.map((a) => html`<option value=${a}>${a}</option>`)}</select>
        <select value=${sort[0]} onChange=${(e) => sortKey(e.target.value)} aria-label="Sortierung">${SORT.map(([k, n]) => html`<option value=${k}>${n}</option>`)}</select>
        <span class="muted klein" style="margin-left:auto">${ansicht === 'pipeline' ? vorfilter.length : liste.length} von ${alle.length}</span>
      </div>

      <div class=${`bw-layout ${gewaehlt ? 'mit-detail' : ''}`}>
        <div class="bw-haupt">
          ${ansicht === 'liste' && html`<${ListenAnsicht} liste=${liste} alle=${alle} sel=${sel} heute=${heute} oeffne=${oeffne} bearbeite=${setEdit} sort=${sort} kopfSort=${kopfSort} filter=${filter} reiterName=${auswahl === REITER_ALLE ? reiterName : null} />`}
          ${ansicht === 'pipeline' && html`<${Pipeline} liste=${sortiere(vorfilter, ['relevanz', 1])} sel=${sel} heute=${heute} oeffne=${oeffne} />`}
          ${ansicht === 'tabelle' && html`<${TabellenAnsicht} liste=${liste} alle=${alle} filter=${filter} sel=${sel} oeffne=${oeffne} sort=${sort} kopfSort=${kopfSort} />`}
        </div>
        ${gewaehlt && html`<${Detail} key=${gewaehlt.id} e=${gewaehlt} heute=${heute} onClose=${() => setSel(null)} onEdit=${() => setEdit(gewaehlt)} />`}
      </div>
    </section>
    ${edit && html`<${BewerbungEditor} key=${edit.id || 'neu'} eintrag=${edit} onClose=${() => setEdit(null)} onGespeichert=${(e) => { if (!edit.id) setSel(e.id); }} />`}`;
}

// ---------- Liste ----------
function Leere({ alle, filter }) {
  return html`<div class="bw-liste"><${Leer} icon="bewerbung">
    ${alle.length ? (filter === 'aktiv' ? 'Keine aktive Bewerbung passt dazu. Unter „Alle“ stehen auch die abgeschlossenen.' : filter === 'bestaetigt' ? 'Noch keine Firma hat den Eingang bestätigt.' : 'Keine Bewerbung passt zum Filter.') : 'Noch keine Bewerbungen. Lege mit „Neue Bewerbung“ die erste an.'}</${Leer}></div>`;
}

function ListenAnsicht({ liste, alle, sel, heute, oeffne, bearbeite, sort, kopfSort, filter, reiterName }) {
  if (!liste.length) return html`<${Leere} alle=${alle} filter=${filter} />`;
  const kopf = (k, name) => html`<button class="bw-sort" onClick=${() => kopfSort(k)} aria-sort=${sort[0] === k ? (sort[1] === 1 ? 'ascending' : 'descending') : 'none'}>${name}${sort[0] === k ? (sort[1] === 1 ? ' ↑' : ' ↓') : ''}</button>`;
  return html`<div class="bw-liste" role="list">
    <div class="bw-kopf"><span class="bw-nr">${kopf('nr', 'Nr')}</span><span>${kopf('firma', 'Firma')}</span><span>${kopf('status', 'Status')}</span><span>${kopf('gesendet', 'Gesendet')}</span><span>Nächster Schritt</span><span></span></div>
    ${liste.map((e) => {
      const st = naechsterSchritt(e, heute);
      const zuletzt = letztes(e);
      const zeile2 = zuletzt ? `${kurzDatum(zuletzt.datum)} ${zuletzt.text}` : erste(e.notiz);
      return html`<div role="listitem" key=${e.id} class=${`bw-zeile ${sel === e.id ? 'gewaehlt' : ''} ${ABGESCHLOSSEN.includes(e.status) ? 'zu' : ''}`} onClick=${() => oeffne(e)}>
        <span class="bw-nr">${e.nr}</span>
        <span class="bw-name">
          <button class="bw-firma" onClick=${(ev) => { ev.stopPropagation(); oeffne(e); }}>${e.favorit && html`<${Icon} n="stern" g=${13} style="color:var(--warn);fill:currentColor" aria-label="Wunschfirma" />`}<span>${e.firma}</span></button>
          <span class="bw-sub">${[e.ansprechpartner, e.ort, e.art && e.art !== 'Praktikum' ? e.art : '', reiterName?.(e)].filter(Boolean).join(' · ') || e.bereich || ''}</span>
        </span>
        <span class="bw-status-zelle"><${StatusZelle} s=${e.status} />${bestaetigt(e) && html`<small class="bw-eingang" title="Eingang bestätigt"><${Icon} n="check" g=${12} /> Eingang ${kurzDatum(bestaetigt(e))}</small>`}</span>
        <span class="bw-datum">${e.gesendet ? html`${datum(e.gesendet)}<small>${vor(e.gesendet, heute)}</small>` : '–'}</span>
        <span class="bw-schritt">
          ${st ? html`<span class=${`jetzt ${st.dringend ? 'dringend' : ''}`}>${st.art === 'termin' ? `${terminText(e.termin)}` : st.text}</span>` : html`<span class="jetzt">${e.antwort ? `Antwort ${datum(e.antwort)}` : 'Abgeschlossen'}</span>`}
          ${zeile2 && html`<span class="zuletzt" title=${zeile2}>${zeile2}</span>`}
        </span>
        <span class="bw-aktionen">
          ${e.email && html`<a class="icon-knopf" href=${`mailto:${e.email}`} title=${`E-Mail an ${e.email}`} aria-label=${`E-Mail an ${e.firma}`} onClick=${(ev) => ev.stopPropagation()}><${Icon} n="mail" /></a>`}
          <button class="icon-knopf" title="Bearbeiten" aria-label=${`${e.firma} bearbeiten`} onClick=${(ev) => { ev.stopPropagation(); bearbeite(e); }}><${Icon} n="stift" /></button>
        </span>
      </div>`;
    })}</div>`;
}

// ---------- Pipeline ----------
function Pipeline({ liste, sel, heute, oeffne }) {
  const [ueber, setUeber] = useState(null);
  const spalten = STATUS.filter((st) => HAUPT_STATUS.includes(st) || liste.some((e) => e.status === st));
  spalten.sort((a, b) => (HAUPT_STATUS.includes(a) ? HAUPT_STATUS.indexOf(a) : a === 'Geplant' ? -1 : 9) - (HAUPT_STATUS.includes(b) ? HAUPT_STATUS.indexOf(b) : b === 'Geplant' ? -1 : 9));
  const ablegen = (status) => (ev) => {
    ev.preventDefault();
    setUeber(null);
    const e = liste.find((x) => x.id === ev.dataTransfer.getData('text/plain'));
    if (e && e.status !== status) aktion('bewerbung.update', { id: e.id, status }).then(() => toast(`„${e.firma}“ → ${status}`)).catch(() => {});
  };
  return html`<div class="kanban bw-pipeline" style=${{ '--n': spalten.length }}>${spalten.map((st) => {
    const karten = liste.filter((e) => e.status === st);
    return html`<section class=${`spalte ${ueber === st ? 'drueber' : ''}`} aria-label=${st} key=${st}
      onDragOver=${(ev) => { ev.preventDefault(); setUeber(st); }} onDragLeave=${() => setUeber(null)} onDrop=${ablegen(st)}>
      <h3><span class="ki-punkt" style=${{ '--f': FARBE[st] }}></span>${st}<span class="muted" style="margin-left:auto">${karten.length}</span></h3>
      ${karten.map((e) => {
        const s = naechsterSchritt(e, heute);
        return html`<article class=${`projekt-karte bw-karte ${sel === e.id ? 'gewaehlt' : ''}`} key=${e.id} draggable="true" onClick=${() => oeffne(e)}
          onDragStart=${(ev) => ev.dataTransfer.setData('text/plain', e.id)}>
          <h3>${e.favorit && html`<${Icon} n="stern" g=${13} style="color:var(--warn);fill:currentColor;margin-right:4px" />`}${e.firma}</h3>
          <span class="klein muted">${[e.ansprechpartner, e.ort].filter(Boolean).join(' · ') || e.bereich || '–'}</span>
          <span class="klein">${e.gesendet ? `Gesendet ${vor(e.gesendet, heute)}` : 'Noch nicht gesendet'}${bestaetigt(e) ? ` · Eingang bestätigt ${kurzDatum(bestaetigt(e))}` : ''}</span>
          ${s && s.jetzt && html`<span class=${`klein ${s.dringend ? 'bw-dringend' : 'muted'}`}>${s.art === 'termin' ? terminText(e.termin) : s.text}</span>`}
        </article>`;
      })}
      ${karten.length === 0 && html`<div class="klein muted" style="padding:16px 6px;text-align:center">Hierher ziehen</div>`}
    </section>`;
  })}</div>`;
}

// ---------- Tabelle (alle Spalten, wie die alte Excel-Liste) ----------
const TABELLEN_SPALTEN = [...BEWERBUNG_SPALTEN.filter(([k]) => k !== 'notiz'), ['eingang', 'Eingang bestätigt'], ['art', 'Art'], ['telefon', 'Telefon'], ['antwort', 'Antwort am'], ['termin', 'Termin'], ['nachfassen', 'Nachfassen am'], ['notiz', 'Notiz']];
const SORTIERBAR = ['nr', 'firma', 'gesendet', 'status'];
function TabellenAnsicht({ liste, alle, filter, sel, oeffne, sort, kopfSort }) {
  if (!liste.length) return html`<${Leere} alle=${alle} filter=${filter} />`;
  const wert = (e, k) => (k === 'status' ? html`<${StatusZelle} s=${e.status} />` : ['gesendet', 'antwort', 'nachfassen'].includes(k) ? datum(e[k]) : k === 'eingang' ? datum(bestaetigt(e)) : k === 'termin' ? terminText(e.termin) || '–' : k === 'notiz' ? html`<span class="bw-clamp" title=${e.notiz}>${e.notiz || '–'}</span>` : e[k] || '–');
  return html`<div class="bw-tabelle-huelle" role="region" aria-label="Bewerbungstabelle, seitlich scrollbar" tabindex="0">
    <table class="tabelle"><thead><tr>${TABELLEN_SPALTEN.map(([k, n]) => html`<th scope="col" aria-sort=${sort[0] === k ? (sort[1] === 1 ? 'ascending' : 'descending') : 'none'}>
      ${SORTIERBAR.includes(k) ? html`<button class="bw-sort" onClick=${() => kopfSort(k)}>${n}${sort[0] === k ? (sort[1] === 1 ? ' ↑' : ' ↓') : ''}</button>` : n}</th>`)}</tr></thead>
    <tbody>${liste.map((e) => html`<tr key=${e.id} class=${`klickbar ${sel === e.id ? 'gewaehlt' : ''}`} onClick=${() => oeffne(e)}>${TABELLEN_SPALTEN.map(([k]) => html`<td>${wert(e, k)}</td>`)}</tr>`)}</tbody></table></div>`;
}

// ---------- Detail ----------
function Detail({ e, heute, onClose, onEdit }) {
  const reiter = useStore().bewerbungen?.reiter || [];
  const [absender, setAbsender] = useState(hole('bw.absender', ''));
  const [absenderNeu, setAbsenderNeu] = useState('');
  const [loesch, setLoesch] = useState(false);
  const [ev, setEv] = useState({ art: 'Notiz', datum: '', text: '' });
  const [busy, setBusy] = useState(false);
  const st = naechsterSchritt(e, heute);
  const ereignisse = [...(e.ereignisse || [])].sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
  const statusWahl = HAUPT_STATUS.includes(e.status) ? HAUPT_STATUS : [...HAUPT_STATUS, e.status];
  const wert = (v) => (v ? String(v) : '');
  const mail = e.email ? nachfrageMail(e, absender) : null;

  const eintragen = async (daten) => {
    if (busy) return;
    setBusy(true);
    try { await aktion('bewerbung.ereignis', { id: e.id, ...daten }); setEv({ art: 'Notiz', datum: '', text: '' }); } catch {} finally { setBusy(false); }
  };
  const nachfrageSenden = () => {
    if (!absender.trim()) { toast('Trag unten zuerst deinen Namen für die Unterschrift ein', { fehler: true }); return; }
    location.href = `mailto:${e.email}?subject=${encodeURIComponent(mail.betreff)}&body=${encodeURIComponent(mail.text)}`;
  };
  const absenderSpeichern = (evt) => {
    evt.preventDefault();
    const n = absenderNeu.trim();
    if (!n) return;
    merke('bw.absender', n);
    setAbsender(n);
  };

  return html`<aside class="karte bw-detail" aria-label=${`Details zu ${e.firma}`}>
    <div class="bw-detail-kopf">
      <button class="knopf klein bw-zurueck" onClick=${onClose}><${Icon} n="zurueck" /> Liste</button>
      <div style="min-width:0"><h2>${e.firma}</h2>
        <div class="sub">${[`Nr ${e.nr}`, e.art, e.bereich].filter(Boolean).join(' · ')}</div></div>
      <div class="rechts">
        <button class="icon-knopf" aria-pressed=${!!e.favorit} title=${e.favorit ? 'Wunschfirma entfernen' : 'Als Wunschfirma markieren'} aria-label="Wunschfirma"
          style=${{ color: e.favorit ? 'var(--warn)' : undefined }} onClick=${() => aktion('bewerbung.update', { id: e.id, favorit: !e.favorit }).catch(() => {})}><${Icon} n="stern" style=${e.favorit ? 'fill:currentColor' : ''} /></button>
        <button class="icon-knopf" title="Alle Felder bearbeiten" aria-label="Bearbeiten" onClick=${onEdit}><${Icon} n="stift" /></button>
        <button class="icon-knopf bw-schliessen" title="Schließen (Esc)" aria-label="Schließen" onClick=${onClose}><${Icon} n="x" /></button>
      </div>
    </div>
    <div class="bw-detail-rumpf">
      <div class="bw-status-wahl gruppe" role="group" aria-label="Status ändern">
        ${statusWahl.map((x) => html`<button class=${e.status === x ? 'aktiv' : ''} aria-pressed=${e.status === x}
          onClick=${() => e.status !== x && aktion('bewerbung.update', { id: e.id, status: x }).catch(() => {})}>${x}</button>`)}
      </div>

      <dl class="bw-dl bw-reiter-zeile"><dt>Reiter</dt><dd><${Bearbeitbar} wert=${reiterVon(e, reiter)} optionen=${[{ id: '', name: 'Ohne Reiter' }, ...reiter]}
        anzeige=${(v) => reiter.find((r) => r.id === v)?.name || 'Ohne Reiter'} platzhalter="Ohne Reiter"
        onSpeichern=${(w) => aktion('bewerbung.update', { id: e.id, reiter: w }).then(() => toast(`„${e.firma}“ → ${reiter.find((r) => r.id === w)?.name || 'Ohne Reiter'}`)).catch(() => {})} /></dd></dl>

      ${st && st.jetzt && html`<div class="hinweisbox bw-hinweis">
        <strong>${st.art === 'termin' ? terminText(e.termin) : st.text}</strong>
        ${st.art === 'termin' && html`<div class="muted klein">${st.text}</div>`}
        ${st.art === 'planung' && html`<div class="zeile" style="margin-top:8px"><button class="knopf klein primaer" onClick=${() => aktion('bewerbung.update', { id: e.id, status: 'Offen', gesendet: heute }).catch(() => {})}>Als heute abgeschickt eintragen</button></div>`}
        ${st.art === 'nachfassen' && html`<div class="zeile" style="margin-top:8px">
          ${mail && html`<button class="knopf klein primaer" onClick=${nachfrageSenden}><${Icon} n="mail" /> Nachfrage-Mail schreiben</button>
            <button class="knopf klein" onClick=${() => kopieren(`Betreff: ${mail.betreff}\n\n${mail.text}`)} title="Betreff und Text kopieren"><${Icon} n="kopieren" /> Text kopieren</button>`}
          <button class="knopf klein" disabled=${busy} onClick=${() => eintragen({ art: 'Nachgefragt', text: 'Nachgefragt' })} title="Trägt es im Verlauf ein und erinnert in 14 Tagen wieder"><${Icon} n="check" /> Nachgefragt</button></div>
          ${mail && !absender && html`<form class="zeile" style="margin-top:8px" onSubmit=${absenderSpeichern}>
            <input class="wachsen" type="text" placeholder="Dein Name für die Unterschrift der Mail" value=${absenderNeu} onInput=${(x) => setAbsenderNeu(x.target.value)} aria-label="Name für die Unterschrift" />
            <button class="knopf klein" type="submit">Merken</button></form>
            <div class="muted klein">Der Name bleibt nur in diesem Browser gespeichert.</div>`}`}
      </div>`}

      <section class="bw-abschnitt"><h3>Kontakt</h3>
        <dl class="bw-dl">
          <dt>Person</dt><dd>${e.ansprechpartner || html`<span class="muted">–</span>`}</dd>
          <dt>E-Mail</dt><dd>${e.email ? html`<a href=${`mailto:${e.email}`}>${e.email}</a> <button class="icon-knopf" title="Adresse kopieren" aria-label="E-Mail-Adresse kopieren" onClick=${() => kopieren(e.email)}><${Icon} n="kopieren" g=${14} /></button>` : html`<span class="muted">–</span>`}</dd>
          ${e.telefon && html`<dt>Telefon</dt><dd><a href=${`tel:${e.telefon.replace(/[^\d+]/g, '')}`}>${e.telefon}</a></dd>`}
          <dt>Adresse</dt><dd>${e.strasse || e.ort ? html`${[e.strasse, e.ort].filter(Boolean).join(', ')} <a class="icon-knopf" target="_blank" rel="noopener noreferrer" title="Auf der Karte zeigen" aria-label="Adresse auf der Karte zeigen"
            href=${`https://www.openstreetmap.org/search?query=${encodeURIComponent([e.strasse, e.ort].filter(Boolean).join(', '))}`}><${Icon} n="ort" g=${14} /></a>` : html`<span class="muted">–</span>`}</dd>
          ${e.webseite && html`<dt>Webseite</dt><dd><a href=${e.webseite} target="_blank" rel="noopener noreferrer">${e.webseite.replace(/^https?:\/\//i, '').replace(/\/$/, '')} <${Icon} n="extern" g=${12} /></a></dd>`}
        </dl></section>

      <section class="bw-abschnitt"><h3>Fristen</h3>
        <dl class="bw-dl">
          <dt>Gesendet</dt><dd class="mono">${e.gesendet ? html`${datum(e.gesendet)} <span class="muted">${vor(e.gesendet, heute)}</span>` : html`<span class="muted">noch nicht</span>`}</dd>
          <dt>Antwort</dt><dd class="mono"><${Bearbeitbar} typ="date" wert=${wert(e.antwort)} onSpeichern=${upd(e, 'antwort')} anzeige=${datum} platzhalter="eintragen" /></dd>
          <dt>Termin</dt><dd class="mono"><${Bearbeitbar} typ="datetime-local" wert=${wert(e.termin)} onSpeichern=${upd(e, 'termin')} anzeige=${terminText} platzhalter="eintragen" /></dd>
          <dt>Nachfassen</dt><dd class="mono"><${Bearbeitbar} typ="date" wert=${wert(e.nachfassen)} onSpeichern=${upd(e, 'nachfassen')} anzeige=${datum} platzhalter="eintragen" /></dd>
          <dt>Zeitraum</dt><dd><${Bearbeitbar} wert=${wert(e.zeitraum)} onSpeichern=${upd(e, 'zeitraum')} platzhalter="z. B. 22.02.–05.03.2027" /></dd>
        </dl></section>

      <section class="bw-abschnitt"><h3>Verlauf</h3>
        <div class="zeile bw-schnell">
          ${[['Bestätigung', 'Eingangsbestätigung erhalten'], ['Nachgefragt', 'Nachgefragt'], ['Antwort', 'Antwort erhalten']].map(([art, text]) =>
            html`<button class="knopf klein" disabled=${busy} onClick=${() => eintragen({ art, text })}>${text}</button>`)}
        </div>
        <form class="bw-ereignis-form" onSubmit=${(x) => { x.preventDefault(); if (ev.text.trim()) eintragen(ev); }}>
          <select value=${ev.art} onChange=${(x) => setEv({ ...ev, art: x.target.value })} aria-label="Art des Ereignisses">${EREIGNIS_ARTEN.map((a) => html`<option value=${a}>${a}</option>`)}</select>
          <input type="date" value=${ev.datum} onInput=${(x) => setEv({ ...ev, datum: x.target.value })} aria-label="Datum (leer = heute)" title="Datum (leer = heute)" />
          <input type="text" class="bw-ereignis-text" placeholder="Was ist passiert?" value=${ev.text} onInput=${(x) => setEv({ ...ev, text: x.target.value })} aria-label="Text des Ereignisses" />
          <button class="knopf klein primaer" type="submit" disabled=${busy || !ev.text.trim()}>Eintragen</button>
        </form>
        ${ereignisse.length ? html`<ol class="bw-ereignisse">${ereignisse.map((x) => html`<li key=${x.id}>
          <span class="zeit">${datum(x.datum)}</span>
          <span><span class="abzeichen" style=${{ '--f': EREIGNIS_FARBE[x.art] }}>${x.art}</span> ${x.text}</span>
          <button class="icon-knopf x" title="Eintrag löschen" aria-label=${`Eintrag vom ${datum(x.datum)} löschen`} onClick=${() => aktion('bewerbung.ereignis.loeschen', { id: e.id, ereignis: x.id }).catch(() => {})}><${Icon} n="x" g=${14} /></button></li>`)}</ol>`
          : html`<p class="muted klein" style="margin:8px 0 0">Noch nichts eingetragen. Statuswechsel und „Nachgefragt“ landen hier automatisch.</p>`}
      </section>

      <section class="bw-abschnitt bw-notiz"><h3>Notiz</h3>
        <${Bearbeitbar} mehrzeilig wert=${e.notiz} onSpeichern=${upd(e, 'notiz')} platzhalter="Notiz schreiben …" /></section>

      <div class="zeile bw-fuss">
        <span class="muted klein">Angelegt ${datum(e.erstellt)}</span>
        ${loesch ? html`<button class="knopf klein gefahr" style="margin-left:auto" onClick=${() => aktion('bewerbung.loeschen', { id: e.id }).then(onClose).catch(() => {})}>Wirklich löschen</button>
          <button class="knopf klein" onClick=${() => setLoesch(false)}>Abbrechen</button>`
          : html`<button class="knopf klein gefahr" style="margin-left:auto" onClick=${() => setLoesch(true)}><${Icon} n="loeschen" /> Löschen</button>`}
      </div>
    </div></aside>`;
}

// ---------- Formular ----------
function BewerbungEditor({ eintrag, onClose, onGespeichert }) {
  const reiter = useStore().bewerbungen?.reiter || [];
  const [werte, setWerte] = useState({ ...Object.fromEntries([...BEWERBUNG_SPALTEN, ...BEWERBUNG_ZUSATZ].map(([k]) => [k, ''])), favorit: false, ...eintrag, reiter: reiterVon(eintrag, reiter) });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  // Funktionsform, damit gleichzeitig gefüllte Felder (Browser-Autofill) sich nicht gegenseitig überschreiben
  const set = (k) => (e) => { const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value; setWerte((w) => ({ ...w, [k]: v })); };
  const speichern = async (ev) => {
    ev.preventDefault();
    if (busy) return;
    setBusy(true); setFehler('');
    try {
      const daten = { ...werte };
      delete daten.ereignisse;
      if (!daten.nr) delete daten.nr;
      const e = await aktion(eintrag.id ? 'bewerbung.update' : 'bewerbung.neu', daten);
      onGespeichert?.(e);
      onClose();
    } catch (e) { setFehler(e.message); } finally { setBusy(false); }
  };
  const feld = (k, name, typ = 'text', extra = {}) => html`<label class="feld">${name}<input type=${typ} value=${werte[k]} onInput=${set(k)} ...${extra} /></label>`;
  return html`<${Dialog} titel=${eintrag.id ? 'Bewerbung bearbeiten' : 'Neue Bewerbung'} breit=${true} onClose=${() => !busy && onClose()}>
    <form class="bw-form" onSubmit=${speichern}>
      <fieldset><legend>Bewerbung</legend><div class="formular">
        <label class="feld">Firma (Pflichtfeld)<input type="text" required autofocus value=${werte.firma} onInput=${set('firma')} /></label>
        <label class="feld">Reiter<select value=${werte.reiter} onChange=${set('reiter')}><option value="">Ohne Reiter</option>${reiter.map((r) => html`<option value=${r.id}>${r.name}</option>`)}</select></label>
        <label class="feld">Art<select value=${werte.art} onChange=${set('art')}><option value="">–</option>${ARTEN.map((a) => html`<option value=${a}>${a}</option>`)}</select></label>
        ${feld('bereich', 'Bereich')}
        ${feld('zeitraum', 'Zeitraum')}
        <label class="feld">Status<select value=${werte.status} onChange=${set('status')}>${STATUS.map((v) => html`<option value=${v}>${v}</option>`)}</select></label>
        <label class="feld zeile" style="flex-direction:row;align-items:center;gap:8px;align-self:end;min-height:32px"><input type="checkbox" style="width:16px;min-height:0;accent-color:var(--accent)" checked=${werte.favorit} onChange=${set('favorit')} /> Wunschfirma</label>
      </div></fieldset>
      <fieldset><legend>Kontakt</legend><div class="formular">
        ${feld('ansprechpartner', 'Ansprechpartner')}
        ${feld('email', 'E-Mail', 'email')}
        ${feld('telefon', 'Telefon', 'tel')}
        ${feld('webseite', 'Webseite oder Stellenanzeige', 'url', { placeholder: 'https://' })}
        ${feld('strasse', 'Straße')}
        ${feld('ort', 'PLZ / Ort')}
      </div></fieldset>
      <fieldset><legend>Fristen</legend><div class="formular">
        ${feld('gesendet', 'Gesendet am', 'date')}
        ${feld('antwort', 'Antwort am', 'date')}
        ${feld('termin', 'Termin', 'datetime-local')}
        ${feld('nachfassen', 'Nachfassen am', 'date')}
      </div></fieldset>
      <fieldset><legend>Notiz</legend>
        <textarea rows="4" value=${werte.notiz} onInput=${set('notiz')} aria-label="Notiz" /></fieldset>
      ${eintrag.id && html`<p class="muted klein" style="margin:0">Nr ${werte.nr}${' '}· Antworten, Statuswechsel und Nachfragen stehen im Verlauf der Detailspalte.</p>`}
      <${Fehler} text=${fehler} />
      <div class="zeile"><button type="submit" class="knopf primaer" disabled=${busy}>${busy ? 'Speichert …' : 'Speichern'}</button>
        <button type="button" class="knopf" disabled=${busy} onClick=${onClose}>Abbrechen</button></div>
    </form></${Dialog}>`;
}
