// Seite „Drucker“: Stand des 3D-Druckers (Klipper/Moonraker), geholt über die PC-Brücke
import { html, useEffect, useState } from '/vendor/preact-htm.js';
import { api, toast } from '../util.js';
import { Fehler, Skeleton, Balken } from '../komponenten.js';
import { Tresor } from '../tresor.js';

const ZUSTAND = { standby: 'Bereit', printing: 'Druckt', paused: 'Pausiert', complete: 'Fertig', cancelled: 'Abgebrochen', error: 'Fehler' };
const dauer = (s) => (s == null ? '–' : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
const grad = (t) => (t ? `${Math.round(t.ist)} / ${Math.round(t.soll)} °C` : '–');

export function Drucker() {
  const [d, setD] = useState(null);
  const [fehler, setFehler] = useState('');
  const laden = () => api('/api/drucker').then((r) => { setD(r); setFehler(''); }).catch((e) => setFehler(e.message));
  useEffect(() => { laden(); const t = setInterval(laden, 5000); return () => clearInterval(t); }, []);
  if (!d) return fehler ? html`<${Fehler} text=${fehler} />` : html`<${Skeleton} zeilen=${5} />`;
  const laeuft = d.zustand === 'printing' || d.zustand === 'paused';
  return html`<${Fehler} text=${fehler} />
    <section class="karte"><div class="karte-kopf"><h2>${ZUSTAND[d.zustand] || d.zustand}</h2><span class="rechts muted">${d.datei || 'kein Auftrag'}</span></div>
      ${laeuft && html`<${Balken} wert=${d.fortschritt} />`}
      <table class="tabelle"><tbody>
        <tr><td>Fortschritt</td><td class="num">${laeuft ? `${d.fortschritt} %` : '–'}</td></tr>
        <tr><td>Restzeit</td><td class="num">${laeuft ? dauer(d.rest) : '–'}</td></tr>
        <tr><td>Düse</td><td class="num">${grad(d.duese)}</td></tr>
        <tr><td>Bett</td><td class="num">${grad(d.bett)}</td></tr>
      </tbody></table>
    </section>
    ${laeuft && html`<section class="karte"><div class="karte-kopf"><h2>Steuern</h2></div>
      <${Tresor} titel="Drucker steuern" hinweis="Pause und Abbruch wirken sofort am Drucker."><${Steuern} zustand=${d.zustand} nachher=${laden} /></${Tresor}>
    </section>`}`;
}

function Steuern({ zustand, nachher }) {
  const sende = (aktion) => {
    if (aktion === 'abbrechen' && !confirm('Druck wirklich abbrechen? Das lässt sich nicht rückgängig machen.')) return;
    api('/api/drucker', { body: { aktion } }).then(nachher).catch((e) => toast(e.message, { fehler: true }));
  };
  return html`<div class="zeile">
    ${zustand === 'printing' ? html`<button class="knopf primaer" onClick=${() => sende('pause')}>Pause</button>` : html`<button class="knopf primaer" onClick=${() => sende('weiter')}>Fortsetzen</button>`}
    <button class="knopf" onClick=${() => sende('abbrechen')}>Abbrechen</button></div>`;
}
