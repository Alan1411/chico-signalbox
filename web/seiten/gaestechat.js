// Einstellungen: Chat auf der Login-Seite (server/gaeste.js). PIN setzen, mitlesen, antworten, aufräumen.
import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { api, toast, datumZeit } from '../util.js';
import { Icon } from '../icons.js';

export function GaesteChat() {
  const [d, setD] = useState(null);
  const [pin, setPin] = useState('');
  const [text, setText] = useState('');
  const laden = () => api('/api/gaestechat').then(setD).catch(() => {});
  useEffect(() => { laden(); const t = setInterval(laden, 10000); return () => clearInterval(t); }, []);
  if (!d?.verfuegbar) return null;
  const tun = async (pfad, body, ok) => { try { await api(pfad, { body }); if (ok) toast(ok); } catch (e) { toast(e.message, { fehler: true }); } laden(); };

  return html`<section class="karte">
    <div class="karte-kopf"><h2>Chat auf der Login-Seite</h2></div>
    <p class="muted klein">Wer die PIN kennt, kann ohne Konto auf der Login-Seite lesen und schreiben. ${d.an ? 'Der Chat ist an.' : 'Der Chat ist aus, bis du eine PIN setzt.'}</p>
    <form class="zeile" onSubmit=${(e) => { e.preventDefault(); tun('/api/gaestechat/pin', { pin }, 'PIN gespeichert'); setPin(''); }}>
      <input inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required placeholder="Neue PIN (4 Ziffern)" aria-label="Neue PIN" value=${pin} onInput=${(e) => setPin(e.target.value)} style="width:200px" />
      <button class="knopf klein primaer">PIN setzen</button>
      ${d.an && html`<button type="button" class="knopf klein" onClick=${() => tun('/api/gaestechat/pin', { pin: '' }, 'Chat ausgeschaltet')}>Chat ausschalten</button>`}
    </form>
    ${d.nachrichten.length > 0 && html`<div style="max-height:320px;overflow:auto;margin-top:12px">
      ${d.nachrichten.map((n) => html`<div class="zeile" key=${n.id} style="align-items:flex-start;gap:8px;padding:4px 0">
        <span style="flex:1;white-space:pre-wrap;overflow-wrap:anywhere"><b>${n.name}</b> <span class="muted klein">${datumZeit(n.zeit)}</span><br />${n.text}</span>
        <button class="icon-knopf" title="Löschen" aria-label="Löschen" onClick=${() => tun('/api/gaestechat/loeschen', { id: n.id })}><${Icon} n="loeschen" /></button></div>`)}
    </div>
    <button type="button" class="knopf klein" onClick=${() => confirm('Alle Nachrichten löschen?') && tun('/api/gaestechat/loeschen', { id: 'alle' })}>Alle löschen</button>`}
    ${(d.an || d.nachrichten.length > 0) && html`<form class="zeile" style="margin-top:12px" onSubmit=${(e) => { e.preventDefault(); tun('/api/gaestechat/senden', { text }); setText(''); }}>
      <input required maxlength="500" placeholder="Antworten" aria-label="Antworten" value=${text} onInput=${(e) => setText(e.target.value)} style="flex:1" />
      <button class="knopf klein">Senden</button></form>`}
  </section>`;
}
