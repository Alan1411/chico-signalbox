import { html, useEffect, useState } from '/vendor/preact-htm.js';
import { api, datumZeit, toast } from '../util.js';

// Was der Wächter (server/waechter.js) erkannt hat. Er sperrt nichts, er zeigt nur.
const ERNST = new Set(['code', 'sperre', 'portscan', 'verzeichnis', 'scanner', 'sqli', 'xss', 'traversal', 'befehl']);

export function Waechter() {
  const [d, setD] = useState(null), [fehler, setFehler] = useState(''), [sicher, setSicher] = useState(false);
  const laden = () => api('/api/waechter').then((x) => { setD(x); setFehler(''); }).catch((e) => setFehler(e.message));
  const zuruecksetzen = async () => {
    setSicher(false);
    try { await api('/api/waechter/reset', { body: {} }); toast('Wächter zurückgesetzt'); } catch (e) { toast(e.message, { fehler: true }); }
    laden();
  };
  useEffect(() => {
    laden();
    const t = setInterval(laden, 15000);
    return () => clearInterval(t);
  }, []);
  return html`<section class="laeufe-seite">
    <p>Falsche Anmeldungen, Scanner, Scraping und Portscans. Neue Funde kommen aufs Handy und als Windows-Benachrichtigung, Portscans stehen nur in der Liste.</p>
    ${d?.eintraege.length > 0 && html`<p>${sicher
      ? html`<button class="knopf gefahr" onClick=${zuruecksetzen}>Wirklich alle Funde löschen</button> <button class="knopf" onClick=${() => setSicher(false)}>Nein</button>`
      : html`<button class="knopf" onClick=${() => setSicher(true)}>Zurücksetzen</button>`}</p>`}
    ${fehler && html`<p role="alert" class="lauf-fehler">Nicht geladen: ${fehler}</p>`}
    ${!d && !fehler && html`<p role="status">Wird geladen …</p>`}
    ${d && !d.portscan && html`<p class="lauf-fehler">Portscan-Erkennung liefert noch keine Daten (gleich nach dem Neustart normal; sonst scripts/vps-waechter-einrichten.sh mit sudo auf dem VPS starten).</p>`}
    ${d && !d.eintraege.length && html`<p>Nichts Auffälliges erfasst.</p>`}
    <div class="lauf-liste">${d?.eintraege.map((e) => html`<article class=${`lauf-karte ${ERNST.has(e.art) ? 'hat-fehler' : ''}`} key=${e.id}>
      <div class="lauf-titel"><h2>${d.arten[e.art] || e.art} <small>IP ${e.ip}</small></h2><strong>${e.n}×</strong></div>
      <p>${datumZeit(e.zeit)}${e.zuletzt !== e.zeit ? ` bis ${datumZeit(e.zuletzt)}` : ''}</p>
      <p class="lauf-datei">${e.detail}</p>
    </article>`)}</div>
  </section>`;
}
