import { LOCALE } from '../sprache.js';
// Fristen & Abos: was bald abläuft, was überfällig ist und was die Abos im Monat kosten. Die Regeln (wer wann dran ist,
// Fixkosten) stehen in fristen-modell.js. Dieselben Fristen kommen morgens als Briefing aufs Handy (server/briefing.js).
import { html, useState, useMemo } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import { useStore, aktion, datum, tagKey } from '../util.js';
import { Dialog, Fehler, Skeleton, Leer } from '../komponenten.js';
import { FRIST_ARTEN, FRIST_RHYTHMEN, ERINNERUNG_STANDARD, fristenSortiert, fixkosten, wannText, rhythmusText } from '../fristen-modell.js';

const eur = (n) => n.toLocaleString(LOCALE, { style: 'currency', currency: 'EUR' });
const WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
// „Do 26.11.“, mit Jahr erst, wenn es nicht das laufende ist
const tagUndDatum = (iso) => `${WOCHENTAG[new Date(`${iso}T00:00:00`).getDay()]} ${iso.slice(0, 4) === tagKey().slice(0, 4) ? datum(iso).slice(0, 6) : datum(iso)}`;
const GRUPPEN = [
  ['ueberfaellig', 'Überfällig', 'var(--danger)'],
  ['bald', 'Bald fällig', 'var(--warn)'],
  ['spaeter', 'Später', 'var(--text-3)'],
  ['erledigt', 'Erledigt', 'var(--ok)'],
];

export function Fristen() {
  const s = useStore();
  const [edit, setEdit] = useState(null);
  const [loesch, setLoesch] = useState(null);
  const alle = s.fristen?.eintraege || [];
  const heute = tagKey();
  const sortiert = useMemo(() => fristenSortiert(alle, heute), [alle, heute]);
  const kosten = useMemo(() => fixkosten(alle), [alle]);
  if (!s.geladen) return html`<div class="karte"><${Skeleton} zeilen=${6} /></div>`;

  const naechste = sortiert.find((x) => x.s.status === 'bald' || x.s.status === 'spaeter');
  const fertig = (e, f) => aktion('frist.fertig', { id: e.id, fertig: f }).catch(() => {});

  return html`<${Fehler} text=${s.fehler.fristen} />
    <section class="karte fristen">
      <div class="karte-kopf"><h2>Fristen & Abos</h2>
        <span class="rechts"><button class="knopf primaer" disabled=${!!s.fehler.fristen} onClick=${() => setEdit({ monate: 0, art: '' })}><${Icon} n="plus" /> Neue Frist</button></span></div>

      ${alle.length > 0 && html`<div class="fr-kopfzeile">
        ${naechste && html`<span class="muted">Als Nächstes: <b>${naechste.e.name}</b> ${wannText(naechste.s.tage)}</span>`}
        ${kosten.anzahl > 0 && html`<span class="muted fr-kosten">Fixkosten <b class="num">${eur(kosten.proMonat)}</b> im Monat · <span class="num">${eur(kosten.proJahr)}</span> im Jahr (${kosten.anzahl} wiederkehrende mit Betrag)</span>`}
      </div>`}

      ${alle.length === 0 && html`<${Leer} icon="kalender">Noch keine Fristen. Trag ein, was abläuft oder fällig wird: Abos, TÜV, Versicherung, Domain, Abgaben.
        <br />Sie stehen dann hier und kommen vorher morgens als Briefing aufs Handy.</${Leer}>`}

      ${GRUPPEN.map(([key, name, farbe]) => {
        const zeilen = sortiert.filter((x) => x.s.status === key);
        if (!zeilen.length) return null;
        return html`<div class="fr-gruppe" key=${key}>
          <h3><span class="abzeichen punkt" style=${{ '--f': farbe }}>${name}</span><span class="muted klein">${zeilen.length}</span></h3>
          <div class="tabelle-huelle"><table class="tabelle fr-tabelle"><tbody>
            ${zeilen.map(({ e, s: st }) => html`<tr key=${e.id} class=${`fr-${st.status}`}>
              <td class="fr-datum" title=${datum(st.datum)}>${tagUndDatum(st.datum)}</td>
              <td><div class="fr-name">${e.name}</div>${e.notiz && html`<div class="muted klein">${e.notiz}</div>`}</td>
              <td>${e.art && html`<span class="abzeichen">${e.art}</span>`}</td>
              <td class="fr-wann">${st.status === 'erledigt' ? html`erledigt${e.erledigt ? ` am ${datum(e.erledigt)}` : ''}` : wannText(st.tage)}</td>
              <td class="num">${e.betrag != null ? eur(e.betrag) : ''}${e.monate ? html`<div class="muted klein">${rhythmusText(e.monate)}</div>` : ''}</td>
              <td class="fr-aktionen">
                ${!e.monate && (e.fertig
                  ? html`<button class="icon-knopf" title="Wieder öffnen" aria-label=${`${e.name} wieder öffnen`} onClick=${() => fertig(e, false)}><${Icon} n="zurueck" /></button>`
                  : html`<button class="icon-knopf" title="Erledigt" aria-label=${`${e.name} erledigt`} onClick=${() => fertig(e, true)}><${Icon} n="check" /></button>`)}
                <button class="icon-knopf" title="Bearbeiten" aria-label=${`${e.name} bearbeiten`} onClick=${() => setEdit(e)}><${Icon} n="stift" /></button>
                ${loesch === e.id
                  ? html`<button class="knopf klein gefahr" onClick=${() => aktion('frist.loeschen', { id: e.id }).then(() => setLoesch(null)).catch(() => {})}>Wirklich löschen</button>
                      <button class="knopf klein" onClick=${() => setLoesch(null)}>Abbrechen</button>`
                  : html`<button class="icon-knopf" title="Löschen" aria-label=${`${e.name} löschen`} onClick=${() => setLoesch(e.id)}><${Icon} n="loeschen" /></button>`}
              </td></tr>`)}
          </tbody></table></div></div>`;
      })}

      ${alle.length > 0 && html`<p class="muted klein" style="margin:var(--s4) 0 0">Wiederkehrende Fristen (Rhythmus gesetzt) rollen von selbst zum nächsten Termin weiter. Einmalige bleiben überfällig, bis du sie erledigst.</p>`}
    </section>
    ${edit && html`<${FristEditor} eintrag=${edit} onClose=${() => setEdit(null)} />`}`;
}

function FristEditor({ eintrag, onClose }) {
  const neu = !eintrag.id;
  const [w, setW] = useState({ name: '', datum: '', art: '', monate: 0, betrag: '', erinnerung: '', notiz: '', ...eintrag, betrag: eintrag.betrag == null ? '' : String(eintrag.betrag).replace('.', ','), erinnerung: eintrag.erinnerung ?? '' });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  const set = (k) => (e) => { const v = e.target.value; setW((x) => ({ ...x, [k]: v })); };
  const speichern = async (ev) => {
    ev.preventDefault();
    if (busy) return;
    setBusy(true); setFehler('');
    try {
      const daten = { name: w.name, datum: w.datum, art: w.art, monate: Number(w.monate), betrag: w.betrag, erinnerung: w.erinnerung, notiz: w.notiz };
      await aktion(neu ? 'frist.neu' : 'frist.update', neu ? daten : { id: eintrag.id, ...daten });
      onClose();
    } catch (e) { setFehler(e.message); } finally { setBusy(false); }
  };
  return html`<${Dialog} titel=${neu ? 'Neue Frist' : 'Frist bearbeiten'} onClose=${() => !busy && onClose()}>
    <form class="fr-form" onSubmit=${speichern}>
      <div class="formular">
        <label class="feld breit">Name (Pflichtfeld)<input type="text" required autofocus placeholder="z. B. Streaming-Abo, TÜV, Domain" value=${w.name} onInput=${set('name')} /></label>
        <label class="feld">${Number(w.monate) ? 'Nächster Termin' : 'Datum'} (Pflichtfeld)<input type="date" required value=${w.datum} onInput=${set('datum')} /></label>
        <label class="feld">Rhythmus<select value=${w.monate} onChange=${set('monate')}>${FRIST_RHYTHMEN.map(([m, n]) => html`<option value=${m}>${n}</option>`)}</select></label>
        <label class="feld">Art<select value=${w.art} onChange=${set('art')}><option value="">–</option>${FRIST_ARTEN.map((a) => html`<option value=${a}>${a}</option>`)}</select></label>
        <label class="feld">Betrag pro Zahlung in €<input type="text" inputmode="decimal" placeholder="z. B. 13,99" value=${w.betrag} onInput=${set('betrag')} /></label>
        <label class="feld">Erinnerung, Tage vorher<input type="number" min="0" max="365" placeholder=${String(ERINNERUNG_STANDARD)} value=${w.erinnerung} onInput=${set('erinnerung')} /></label>
        <label class="feld breit">Notiz<textarea rows="3" value=${w.notiz} onInput=${set('notiz')} /></label>
      </div>
      <p class="muted klein" style="margin:var(--s2) 0 0">${Number(w.monate) ? 'Rollt nach dem Termin von selbst zum nächsten weiter (immer vom eingetragenen Tag aus gerechnet).' : 'Bleibt überfällig, bis du sie erledigst.'}</p>
      <${Fehler} text=${fehler} />
      <div class="zeile" style="margin-top:var(--s3)"><button type="submit" class="knopf primaer" disabled=${busy}>${busy ? 'Speichert …' : 'Speichern'}</button>
        <button type="button" class="knopf" disabled=${busy} onClick=${onClose}>Abbrechen</button></div>
    </form></${Dialog}>`;
}
