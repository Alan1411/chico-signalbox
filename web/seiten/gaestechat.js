// Einstellungen: Chat auf der Login-Seite (server/gaeste.js). PIN setzen, mitlesen, antworten, Dateien, aufräumen.
import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { api, toast, datumZeit } from '../util.js';
import { Icon } from '../icons.js';

const EMOJIS = ['👍', '❤', '😂', '🎉'], GB = 1024 ** 3;
const groesse = (n) => (n >= GB ? `${(n / GB).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export function GaesteChat() {
  const [d, setD] = useState(null);
  const [pin, setPin] = useState('');
  const [text, setText] = useState('');
  const [antwort, setAntwort] = useState(null);
  const [hoch, setHoch] = useState('');
  const laden = () => api('/api/gaestechat').then(setD).catch(() => {});
  useEffect(() => { laden(); const t = setInterval(laden, 10000); return () => clearInterval(t); }, []);
  if (!d?.verfuegbar) return null;
  const tun = async (pfad, body, ok) => { try { await api(pfad, { body }); if (ok) toast(ok); } catch (e) { toast(e.message, { fehler: true }); } laden(); };
  const hochladen = async (ziel) => {
    for (const datei of [...ziel.files]) {
      setHoch(`${datei.name} …`);
      try {
        const r = await fetch(`/api/gaestechat/datei?${new URLSearchParams({ datei: datei.name, antwort: antwort?.id || '' })}`, { method: 'POST', body: datei });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fehler || `Fehler ${r.status}`);
      } catch (e) { toast(e.message, { fehler: true }); }
    }
    ziel.value = ''; setHoch(''); setAntwort(null); laden();
  };

  return html`<section class="karte">
    <div class="karte-kopf"><h2>Chat auf der Login-Seite</h2></div>
    <p class="muted klein">Wer die PIN kennt, kann ohne Konto auf der Login-Seite lesen und schreiben. ${d.an ? 'Der Chat ist an.' : 'Der Chat ist aus, bis du eine PIN setzt.'}</p>
    <p class="muted klein">Dateien landen auf deinem Speicher unter Claude/Login-Chat. Gäste bis 5 GB am Tag, du bis 50 GB je Datei.</p>
    <form class="zeile" onSubmit=${(e) => { e.preventDefault(); tun('/api/gaestechat/pin', { pin }, 'PIN gespeichert'); setPin(''); }}>
      <input inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required placeholder="Neue PIN (4 Ziffern)" aria-label="Neue PIN" value=${pin} onInput=${(e) => setPin(e.target.value)} style="width:200px" />
      <button class="knopf klein primaer">PIN setzen</button>
      ${d.an && html`<button type="button" class="knopf klein" onClick=${() => tun('/api/gaestechat/pin', { pin: '' }, 'Chat ausgeschaltet')}>Chat ausschalten</button>`}
    </form>
    ${d.nachrichten.length > 0 && html`<div style="max-height:420px;overflow:auto;margin-top:12px">
      ${d.nachrichten.map((n) => html`<div class="zeile" key=${n.id} style="align-items:flex-start;gap:8px;padding:4px 0">
        <span style="flex:1;overflow-wrap:anywhere"><b>${n.name}</b> <span class="muted klein">${datumZeit(n.zeit)}</span>
          ${n.antwort && html`<span class="muted klein" style="display:block;border-left:2px solid var(--accent);padding-left:8px">${n.antwort.name}: ${n.antwort.text}</span>`}
          ${n.text && html`<span style="display:block;white-space:pre-wrap">${n.text}</span>`}
          ${n.datei && html`<a style="display:block" href=${`/api/gaestechat/datei?id=${n.id}`} download>📎 ${n.datei.name} · ${groesse(n.datei.groesse)}</a>`}
          <span class="zeile" style="gap:4px">${EMOJIS.map((e) => {
            const r = n.reaktionen.find((x) => x.emoji === e);
            return html`<button type="button" class=${`knopf klein${r?.meins ? ' primaer' : ''}`} key=${e} aria-label="Reagieren" onClick=${() => tun('/api/gaestechat/reaktion', { id: n.id, emoji: e })}>${e}${r ? ` ${r.anzahl}` : ''}</button>`;
          })}<button type="button" class="knopf klein" title="Antworten" aria-label="Antworten" onClick=${() => setAntwort(n)}>↩</button></span></span>
        <button class="icon-knopf" title="Löschen" aria-label="Löschen" onClick=${() => tun('/api/gaestechat/loeschen', { id: n.id })}><${Icon} n="loeschen" /></button></div>`)}
    </div>
    <button type="button" class="knopf klein" onClick=${() => confirm('Alle Nachrichten löschen?') && tun('/api/gaestechat/loeschen', { id: 'alle' })}>Alle löschen</button>`}
    ${(d.an || d.nachrichten.length > 0) && html`
      ${antwort && html`<p class="muted klein zeile">↩ ${antwort.name}: ${(antwort.text || antwort.datei?.name || '').slice(0, 80)} <button type="button" class="knopf klein" onClick=${() => setAntwort(null)}>Abbrechen</button></p>`}
      <form class="zeile" style="margin-top:12px" onSubmit=${(e) => { e.preventDefault(); tun('/api/gaestechat/senden', { text, antwort: antwort?.id }); setText(''); setAntwort(null); }}>
        <input required maxlength="500" placeholder="Antworten" aria-label="Antworten" value=${text} onInput=${(e) => setText(e.target.value)} style="flex:1" />
        <button class="knopf klein">Senden</button></form>
      <label class="muted klein zeile" style="margin-top:8px">Datei senden <input type="file" multiple disabled=${!!hoch} onChange=${(e) => hochladen(e.target)} /> ${hoch}</label>`}
  </section>`;
}
