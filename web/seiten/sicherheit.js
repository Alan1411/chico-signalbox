// Einstellungen → Sicherheit (server/sicherheit.js): die Schalter für alles, was an Rechner und Geheimnisse geht.
import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { api, toast, useStore } from '../util.js';
import { Fehler } from '../komponenten.js';

const SCHALTER = [
  ['hello', 'Hello Claude und Chats', 'Claude darf am PC alles. Aufträge starten nur nach Anmeldung und deiner Bestätigung.'],
  ['fern', 'Terminal und Remote-Desktop', 'Immer erst nach dem Entsperren mit Passwort und 2FA-Code.'],
  ['dauerhaft', 'Windows-App dauerhaft entsperrt', 'Aus: Auch die App fragt vor Terminal und Remote-Desktop erneut nach Passwort und 2FA-Code.'],
];
const DAUER = [[0, 'nie (nur nach 90 Tagen ohne Nutzung)'], [1, '1 Stunde'], [8, '8 Stunden'], [24, '1 Tag'], [168, '7 Tage']];

export function Sicherheit() {
  // Schalter für ausgeschaltete Module (config.json) gar nicht erst zeigen
  const m = useStore().konfig?.module || {};
  const fern = m.terminal !== false || m.rdp !== false;
  const da = { hello: m.chats !== false, fern, dauerhaft: fern };
  const [s, setS] = useState(null);
  useEffect(() => { api('/api/sicherheit').then(setS).catch((e) => setS({ fehler: e.message })); }, []);
  if (!s) return null;
  if (s.fehler) return html`<${Fehler} text=${s.fehler} />`;
  const setze = (patch) => api('/api/sicherheit', { body: patch }).then((neu) => { setS(neu); toast('Gespeichert'); }).catch((e) => toast(e.message, { fehler: true }));
  return html`<section class="karte"><div class="karte-kopf"><h2>Sicherheit</h2></div>
    <div style="display:grid;gap:14px">
      ${SCHALTER.filter(([k]) => da[k]).map(([k, name, hinweis]) => html`<label class="zeile" style="align-items:flex-start">
        <input type="checkbox" checked=${s[k]} onChange=${(e) => setze({ [k]: e.target.checked })} />
        <span>${name}<br /><span class="muted klein">${hinweis}</span></span></label>`)}
      <label class="feld">Windows-App muss sich neu anmelden nach
        <select value=${s.appStunden} onChange=${(e) => setze({ appStunden: Number(e.target.value) })}>${DAUER.map(([w, n]) => html`<option value=${w} selected=${w === s.appStunden}>${n}</option>`)}</select></label>
    </div></section>`;
}
