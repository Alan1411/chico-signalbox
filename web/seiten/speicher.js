// Dialog „Speicher verbinden“ (server/cloud.js): Anbieter wählen, Zugang eintragen, fertig.
import { html, useState } from '/vendor/preact-htm.js';
import { api, toast } from '../util.js';
import { Dialog, Fehler } from '../komponenten.js';
import { Tresor } from '../tresor.js';

export function SpeicherDialog({ cloud, onClose, danach }) {
  return html`<${Dialog} titel="Speicher verbinden" onClose=${onClose}>
    <${Tresor} titel="Speicher" hinweis="Hier trägst du Zugangsdaten für deinen Cloud-Speicher ein."><${Formular} cloud=${cloud} fertig=${() => { danach(); onClose(); }} /></${Tresor}>
  </${Dialog}>`;
}

function Formular({ cloud, fertig }) {
  const [id, setId] = useState(cloud.aktiv?.anbieter || 'drive');
  const [werte, setWerte] = useState({});
  const [frage, setFrage] = useState(null); // { vorgang, text }
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  const a = cloud.anbieter.find((x) => x.id === id);
  const feld = (k) => ({ value: werte[k] || '', onInput: (e) => setWerte({ ...werte, [k]: e.target.value }) });

  const schicken = async (pfad, body, text) => {
    setBusy(true); setFehler('');
    try {
      const r = await api(pfad, { body });
      if (r.frage) { setFrage(r.frage); setCode(''); return; }
      toast(text);
      fertig();
    } catch (e) { setFehler(e.message); setFrage(null); } finally { setBusy(false); }
  };
  const senden = (ev) => {
    ev.preventDefault();
    if (busy) return;
    if (frage) return schicken('/api/cloud/code', { vorgang: frage.vorgang, code }, 'Speicher verbunden');
    return schicken('/api/cloud/verbinden', { anbieter: id, felder: werte }, 'Speicher verbunden');
  };

  return html`<form class="terminal-form" onSubmit=${senden}>
    <label>Anbieter<select value=${id} disabled=${busy || !!frage} onChange=${(e) => { setId(e.target.value); setWerte({}); setFehler(''); }}>
      ${cloud.anbieter.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select></label>
    ${frage ? html`<label>${frage.text}<input autofocus required autocomplete="one-time-code" value=${code} onInput=${(e) => setCode(e.target.value)} /></label>`
      : html`${a.felder.map((f) => html`<label key=${`${id}-${f.id}`}>${f.name}<input type=${f.art} required=${f.pflicht} autocomplete=${f.art === 'password' ? 'new-password' : 'off'} ...${feld(f.id)} /></label>`)}
        ${a.token && html`<p class="muted klein">${cloud.lokal ? 'Feld leer lassen: beim Verbinden öffnet sich der Browser zum Anmelden. Sonst:' : 'So bekommst du den Zugangs-Text:'} Auf deinem PC <a href="https://rclone.org/install/" target="_blank" rel="noopener">rclone</a> installieren, diesen Befehl starten, im Browser anmelden und den Text von { bis } hier einfügen.</p>
          <code>rclone authorize "${a.typ}"</code>
          <label>Zugangs-Text<textarea rows="4" required=${!cloud.lokal} ...${feld('token')}></textarea></label>`}
        ${id === 'icloud' && html`<p class="muted klein">Braucht dein normales Apple-Passwort und den Code auf deinem Apple-Gerät. „Erweiterter Datenschutz“ muss bei Apple aus sein. Nach etwa 30 Tagen musst du neu verbinden.</p>`}`}
    <${Fehler} text=${fehler} />
    <div class="zeile">
      <button type="submit" class="knopf primaer" disabled=${busy}>${busy ? 'Verbindet …' : frage ? 'Code bestätigen' : 'Verbinden'}</button>
      ${cloud.aktiv && !frage && html`<button type="button" class="knopf" disabled=${busy} onClick=${() => confirm(`${cloud.aktiv.name} trennen? Freigabe-Links werden beendet.`) && schicken('/api/cloud/trennen', {}, 'Speicher getrennt')}>Trennen</button>`}
    </div>
    <p class="muted klein">Es ist immer ein Speicher aktiv. Beim Wechseln werden alle Freigabe-Links beendet.</p>
  </form>`;
}
