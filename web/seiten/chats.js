// Chats: Hello-Claude-Gespräche. Claude Code läuft unsichtbar am PC (server/chats.js), Frage und Antwort stehen hier.
// Neu starten oben im Feld, unten im Chat weiterschreiben. Der Sprachbefehl am iPhone öffnet #/chats/hallo/<Text> (oder #/chats/weiter/<Text>):
// ausgeführt wird erst nach Anmeldung und einem Klick auf „Ausführen“.
import { html, useState, useEffect } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import { useStore, api, aktion, ladeDatei, toast, datumZeit, relativ, Markdown } from '../util.js';
import { Leer, Fehler, Skeleton } from '../komponenten.js';

const STATUS = {
  'läuft': { name: 'Claude denkt nach …', f: 'var(--warn)' },
  fertig: { name: 'Fertig', f: 'var(--ok)' },
  fehler: { name: 'Fehler', f: 'var(--danger)' },
};

function Eingabe({ platzhalter, knopf, onSenden, gesperrt }) {
  const [text, setText] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const senden = async () => {
    if (!text.trim() || laeuft || gesperrt) return;
    setLaeuft(true);
    try { await onSenden(text.trim()); setText(''); } catch (e) { toast(e.message, { fehler: true }); }
    setLaeuft(false);
  };
  return html`<div>
    <textarea rows="2" value=${text} placeholder=${platzhalter} aria-label=${platzhalter} disabled=${gesperrt}
      onInput=${(e) => setText(e.target.value)}
      onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); senden(); } }} />
    <div class="zeile" style="margin-top:8px"><button class="knopf primaer" style="margin-left:auto" onClick=${senden} disabled=${!text.trim() || laeuft || gesperrt}><${Icon} n="senden" /> ${knopf}</button></div>
  </div>`;
}

// Auftrag aus der Adresse (vom Kurzbefehl); er wird nie von selbst ausgeführt
function ausAdresse() {
  const m = /^#\/chats\/(hallo|weiter)\/(.+)$/.exec(location.hash);
  if (!m) return null;
  try { return { weiter: m[1] === 'weiter', text: decodeURIComponent(m[2].replace(/\+/g, ' ')) }; } catch { return null; }
}

export function Chats() {
  const s = useStore();
  const [offen, setOffen] = useState(null);
  const [auftrag, setAuftrag] = useState(ausAdresse);
  useEffect(() => { const f = () => setAuftrag(ausAdresse()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  if (!s.geladen) return html`<div class="karte"><${Skeleton} zeilen=${6} /></div>`;
  const alle = s.chats?.eintraege || [];
  const chat = alle.find((c) => c.id === offen) || alle[0];
  const neu = async (text) => { const c = await api('/api/chat/neu', { body: { text } }); await ladeDatei('chats'); setOffen(c.id); };
  const weiter = async (text) => { await api('/api/chat/weiter', { body: { id: chat.id, text } }); await ladeDatei('chats'); };

  const verwerfen = () => { history.replaceState(null, '', '#/chats'); setAuftrag(null); };
  const ausfuehren = async () => {
    const { text, weiter: imAlten } = auftrag;
    verwerfen();
    try { await (imAlten && chat ? weiter(text) : neu(text)); } catch (e) { toast(e.message, { fehler: true }); }
  };

  return html`<${Fehler} text=${s.fehler.chats} />
    ${auftrag && html`<section class="karte"><div class="karte-kopf"><h2>Soll Claude das am PC ausführen?</h2></div>
      <div class="chat-text" data-roh>${auftrag.text}</div>
      <div class="zeile" style="margin-top:10px"><button class="knopf" style="margin-left:auto" onClick=${verwerfen}>Verwerfen</button>
        <button class="knopf primaer" onClick=${ausfuehren}><${Icon} n="senden" /> Ausführen</button></div></section>`}
    <section class="karte"><${Eingabe} platzhalter="Neuer Chat: Was soll Claude am PC machen? Enter schickt ab." knopf="Neuer Chat" onSenden=${neu} /></section>
    ${alle.length === 0 ? html`<section class="karte"><${Leer} icon="chat">Noch keine Chats. Sag am iPhone „Hello Claude“ oder schreib oben rein.
      <br />Claude läuft dann unsichtbar an deinem PC und die Antwort erscheint hier.</${Leer}></section>`
    : html`<div class="chat-raster">
      <section class="karte chat-liste">
        <div class="karte-kopf"><h2>Chats</h2><span class="rechts muted klein">${alle.length}</span></div>
        ${alle.map((c) => html`<button key=${c.id} class=${`chat-zeile ${c.id === chat.id ? 'aktiv' : ''}`} onClick=${() => setOffen(c.id)}>
          <span class="abzeichen punkt" style=${{ '--f': (STATUS[c.status] || STATUS.fertig).f }}></span>
          <span class="chat-titel">${c.titel}</span>
          <span class="muted klein" title=${datumZeit(c.aktualisiert)}>${relativ(c.aktualisiert)}</span></button>`)}
      </section>
      <section class="karte chat-verlauf">
        <div class="karte-kopf"><h2 class="chat-titel">${chat.titel}</h2>
          <span class="rechts zeile"><span class="abzeichen punkt" style=${{ '--f': (STATUS[chat.status] || STATUS.fertig).f }}>${(STATUS[chat.status] || STATUS.fertig).name}</span>
          <button class="icon-knopf" title="Chat löschen" aria-label="Chat löschen" onClick=${() => confirm('Diesen Chat löschen?') && aktion('chat.loeschen', { id: chat.id })}><${Icon} n="loeschen" /></button></span></div>
        ${chat.nachrichten.map((n, i) => html`<div key=${i} class=${`chat-nachricht ${n.wer === 'ich' ? 'von-ich' : 'von-claude'} ${n.fehler ? 'fehler' : ''}`}>
          <div class="muted klein">${n.wer === 'ich' ? 'Du' : 'Claude'} · ${datumZeit(n.zeit)}</div>
          ${n.wer === 'ich' ? html`<div class="chat-text">${n.text}</div>` : html`<${Markdown} text=${n.text} />`}
        </div>`)}
        ${chat.status === 'läuft' && html`<div class="chat-nachricht von-claude"><${Skeleton} zeilen=${2} /></div>`}
        <${Eingabe} key=${chat.id} platzhalter=${chat.status === 'läuft' ? 'Claude antwortet noch …' : 'Weiterschreiben …'} knopf="Senden" onSenden=${weiter} gesperrt=${chat.status === 'läuft'} />
      </section>
    </div>`}`;
}
