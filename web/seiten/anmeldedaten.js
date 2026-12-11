import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import { api, toast, kopieren } from '../util.js';
import { Dialog, Fehler, Skeleton } from '../komponenten.js';
import { Icon } from '../icons.js';
import { Tresor } from '../tresor.js';

const PASSWORT_SICHTBAR_MS = 15000;
const holePasswort = async (id) => (await api('/api/anmeldedaten/passwort', { body: { id } })).passwort;
const istLink = (u) => /^https?:\/\//i.test(u || '');

// Hier liegen die Passwörter: erst nach dem Entsperren (Passwort + 2FA, tresor.js)
export function Anmeldedaten() {
  return html`<${Tresor} titel="Anmeldedaten" hinweis="Hier liegen deine gespeicherten Passwörter."><${AnmeldedatenInhalt} /></${Tresor}>`;
}

function AnmeldedatenInhalt() {
  const [liste, setListe] = useState(null);
  const [fehler, setFehler] = useState('');
  const [suche, setSuche] = useState('');
  const [edit, setEdit] = useState(null);
  const laden = () => api('/api/anmeldedaten').then((r) => { setListe(r.eintraege); setFehler(''); }).catch((e) => { setFehler(e.message); setListe((l) => l || []); });
  useEffect(() => { laden(); }, []);
  if (!liste) return html`<${Skeleton} zeilen=${6} />`;
  const q = suche.toLocaleLowerCase('de');
  const sichtbar = liste.filter((e) => [e.dienst, e.url, e.benutzer, e.notiz].some((t) => String(t).toLocaleLowerCase('de').includes(q)))
    .sort((a, b) => a.dienst.localeCompare(b.dienst, 'de'));
  return html`<${Fehler} text=${fehler} />
    <section class="karte anmeldedaten">
      <div class="karte-kopf"><h2>Anmeldedaten (${sichtbar.length}/${liste.length})</h2>
        <button class="knopf primaer" onClick=${() => setEdit({})}><${Icon} n="plus" /> Neuer Eintrag</button></div>
      <p class="muted">Passwörter liegen verschlüsselt auf dem Server und sind nur hier im Browser und in der App sichtbar. Claude, Codex und Antigravity kommen nicht heran.</p>
      <label class="anmeldedaten-suche">Suche<input type="search" value=${suche} onInput=${(e) => setSuche(e.target.value)} /></label>
      <div class="anmeldedaten-liste">${sichtbar.map((e) => html`<${Eintrag} key=${e.id} e=${e} onEdit=${() => setEdit(e)} />`)}</div>
      ${!sichtbar.length && html`<p class="muted">${liste.length ? 'Nichts gefunden.' : 'Noch keine Anmeldedaten. Lege den ersten Eintrag an.'}</p>`}
    </section>
    ${edit && html`<${Editor} key=${edit.id || 'neu'} eintrag=${edit} onClose=${() => setEdit(null)} onFertig=${() => { setEdit(null); laden(); }} />`}`;
}

function Eintrag({ e, onEdit }) {
  const [klar, setKlar] = useState(null);
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);
  const fehlerToast = (x) => toast(x.message, { fehler: true });
  const zeigen = async () => {
    clearTimeout(timer.current);
    if (klar !== null) return setKlar(null);
    try {
      setKlar(await holePasswort(e.id));
      timer.current = setTimeout(() => setKlar(null), PASSWORT_SICHTBAR_MS);
    } catch (x) { fehlerToast(x); }
  };
  const kopierePasswort = async () => { try { await kopieren(await holePasswort(e.id)); } catch (x) { fehlerToast(x); } };
  return html`<article class="anmeldung">
    <header><h3>${istLink(e.url) ? html`<a href=${e.url} target="_blank" rel="noopener noreferrer">${e.dienst}</a>` : e.dienst}</h3>
      <button class="knopf klein" aria-label=${`${e.dienst} bearbeiten`} onClick=${onEdit}>Bearbeiten</button></header>
    ${e.url && !istLink(e.url) && html`<div class="muted">${e.url}</div>`}
    <dl>
      <dt>Benutzername</dt>
      <dd><span class="wert">${e.benutzer || '–'}</span>
        ${e.benutzer && html`<button class="knopf klein" onClick=${() => kopieren(e.benutzer)}><${Icon} n="kopieren" /> Kopieren</button>`}</dd>
      <dt>Passwort</dt>
      <dd><span class="wert mono" aria-live="polite">${!e.hatPasswort ? '–' : klar !== null ? klar : '••••••••'}</span>
        ${e.hatPasswort && html`<button class="knopf klein" aria-pressed=${klar !== null} onClick=${zeigen}>${klar !== null ? 'Verbergen' : 'Anzeigen'}</button>
          <button class="knopf klein" onClick=${kopierePasswort}><${Icon} n="kopieren" /> Kopieren</button>`}</dd>
    </dl>
    ${e.notiz && html`<p class="notiz">${e.notiz}</p>`}
  </article>`;
}

function Editor({ eintrag, onClose, onFertig }) {
  const [w, setW] = useState({ dienst: eintrag.dienst || '', url: eintrag.url || '', benutzer: eintrag.benutzer || '', passwort: '', notiz: eintrag.notiz || '' });
  const [zeigen, setZeigen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  const set = (k) => (ev) => setW({ ...w, [k]: ev.target.value });
  const los = async (fn) => {
    if (busy) return;
    setBusy(true); setFehler('');
    try { await fn(); onFertig(); } catch (x) { setFehler(x.message); setBusy(false); }
  };
  const speichern = (ev) => { ev.preventDefault(); los(() => api('/api/anmeldedaten/speichern', { body: { ...w, id: eintrag.id } })); };
  const loeschen = () => confirm(`Anmeldedaten für „${eintrag.dienst}“ löschen?\n\nDas lässt sich nicht rückgängig machen.`) && los(() => api('/api/anmeldedaten/loeschen', { body: { id: eintrag.id } }));
  return html`<${Dialog} titel=${eintrag.id ? 'Anmeldedaten bearbeiten' : 'Neue Anmeldedaten'} onClose=${() => !busy && onClose()}>
    <form class="anmeldedaten-form" onSubmit=${speichern} autocomplete="off">
      <label>Dienst (Pflichtfeld)<input autofocus required maxlength="200" value=${w.dienst} onInput=${set('dienst')} /></label>
      <label>Link<input type="url" placeholder="https://…" maxlength="500" value=${w.url} onInput=${set('url')} /></label>
      <label>Benutzername oder E-Mail<input autocomplete="off" maxlength="300" value=${w.benutzer} onInput=${set('benutzer')} /></label>
      <label>Passwort${eintrag.hatPasswort ? ' (leer lassen = unverändert)' : ''}
        <span class="zeile"><input class="wachsen mono" type=${zeigen ? 'text' : 'password'} autocomplete="new-password" maxlength="1000" value=${w.passwort} onInput=${set('passwort')} />
          <button type="button" class="knopf" aria-pressed=${zeigen} onClick=${() => setZeigen(!zeigen)}>${zeigen ? 'Verbergen' : 'Anzeigen'}</button></span></label>
      <label>Notiz<textarea rows="4" maxlength="20000" value=${w.notiz} onInput=${set('notiz')} /></label>
      <${Fehler} text=${fehler} />
      <div class="zeile"><button type="submit" class="knopf primaer" disabled=${busy}>${busy ? 'Speichert …' : 'Speichern'}</button>
        <button type="button" class="knopf" disabled=${busy} onClick=${onClose}>Abbrechen</button>
        ${eintrag.id && html`<button type="button" class="knopf gefahr" style="margin-left:auto" disabled=${busy} onClick=${loeschen}>Löschen</button>`}</div>
    </form></${Dialog}>`;
}
