// Seite „Server“: Ampel, Websites-Wächter und das Kalender-Abo fürs iPhone
import { html, useEffect, useState } from '/vendor/preact-htm.js';
import { api, toast, kopieren } from '../util.js';
import { Fehler, Skeleton } from '../komponenten.js';
import { Tresor } from '../tresor.js';

const gb = (n) => `${(n / 1e9).toFixed(1).replace('.', ',')} GB`;
const wann = (ms) => (ms ? new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : 'noch nie');
const Zelle = ({ gut }) => html`<span class="abzeichen" style=${gut ? '' : 'color:var(--warn)'}>${gut ? 'OK' : 'Prüfen'}</span>`;

export function ServerSeite() {
  const [s, setS] = useState(null);
  const [w, setW] = useState(null);
  const [fehler, setFehler] = useState('');
  const [neu, setNeu] = useState('');
  const zeigeFehler = (e) => setFehler(e.message);
  useEffect(() => {
    const laden = () => {
      api('/api/server-status').then(setS).catch(zeigeFehler);
      api('/api/websites').then(setW).catch(zeigeFehler);
    };
    laden();
    const t = setInterval(laden, 30000);
    return () => clearInterval(t);
  }, []);
  const sende = (body) => api('/api/websites', { body }).then((r) => { setW(r); setNeu(''); setFehler(''); }).catch(zeigeFehler);
  if (!s || !w) return html`<${Fehler} text=${fehler} /><${Skeleton} zeilen=${6} />`;
  const drive = s.drive?.tag ? Date.parse(s.drive.tag) : null; // letzter vollständig erfolgreicher Tag
  const zeilen = [
    ['Speicherplatz', `${gb(s.platte.frei)} von ${gb(s.platte.gesamt)} frei`, s.platte.frei > s.platte.gesamt * 0.1],
    ['Arbeitsspeicher', `${gb(s.ram.frei)} von ${gb(s.ram.gesamt)} frei`, s.ram.frei > s.ram.gesamt * 0.1],
    ['Laufzeit', `${Math.floor(s.laufzeit / 86400)} Tage ${Math.floor(s.laufzeit / 3600) % 24} Std`, true],
    ['PC-Brücke', s.bruecke ? 'verbunden' : 'nicht verbunden (PC aus?)', s.bruecke],
    ['Server-Sicherung', wann(s.sicherung), s.sicherung && Date.now() - s.sicherung < 7 * 864e5],
    ['Drive-Sicherung vom PC', s.drive ? (drive ? new Date(drive).toLocaleDateString('de-DE') : 'noch nie') : 'PC nicht erreichbar', drive && Date.now() - drive < 3 * 864e5],
  ];
  return html`<${Fehler} text=${fehler} />
    <section class="karte"><div class="karte-kopf"><h2>Ampel</h2></div>
      <table class="tabelle"><tbody>${zeilen.map(([name, wert, gut]) => html`<tr><td>${name}</td><td>${wert}</td><td class="num"><${Zelle} gut=${gut} /></td></tr>`)}</tbody></table>
    </section>
    <section class="karte"><div class="karte-kopf"><h2>Websites</h2><button class="knopf klein rechts" onClick=${() => sende({ pruefen: true })}>Jetzt prüfen</button></div>
      <table class="tabelle"><tbody>${w.urls.map((u) => { const z = w.stand[u]; return html`<tr>
        <td><a href=${u} target="_blank" rel="noopener noreferrer">${u.replace('https://', '')}</a></td>
        <td>${!z ? 'noch nicht geprüft' : z.ok ? `erreichbar (${z.status})` : `Fehler: ${z.grund || z.status}`}${z?.ablauf ? ` · Zertifikat bis ${new Date(z.ablauf).toLocaleDateString('de-DE')}` : ''}</td>
        <td class="num">${z && html`<${Zelle} gut=${z.ok} />`} <button class="knopf klein" onClick=${() => sende({ weg: u })}>Entfernen</button></td></tr>`; })}</tbody></table>
      <form class="zeile" onSubmit=${(e) => { e.preventDefault(); if (neu) sende({ neu }); }}>
        <input type="url" placeholder="https://…" value=${neu} onInput=${(e) => setNeu(e.target.value)} /><button class="knopf">Hinzufügen</button></form>
    </section>
    <section class="karte"><div class="karte-kopf"><h2>Kalender-Abo fürs iPhone</h2></div>
      <${Tresor} titel="Kalender-Abo" hinweis="Der Link zeigt Termine ohne Anmeldung."><${Kalender} /></${Tresor}>
    </section>
    <section class="karte"><div class="karte-kopf"><h2>Claude-Zugang (MCP)</h2></div>
      <${Tresor} titel="MCP-Zugang" hinweis="Zurücksetzen erlaubt eine neue Verbindung."><${Mcp} /></${Tresor}>
    </section>`;
}

function Mcp() {
  const [m, setM] = useState();
  const fehlerToast = (e) => toast(e.message, { fehler: true });
  useEffect(() => { api('/api/mcp').then(setM).catch(fehlerToast); }, []);
  if (!m) return html`<${Skeleton} zeilen=${2} />`;
  if (!m.an) return html`<p class="muted">Ausgeschaltet.</p>`;
  return html`<p>${m.bis ? `Verbunden. Weitere Anmeldungen werden abgelehnt. Ohne Nutzung verfällt die Verbindung am ${new Date(m.bis).toLocaleDateString('de-DE')}.` : 'Noch nicht verbunden: die nächste Anmeldung wird angenommen.'}</p>
    <div class="zeile"><button class="knopf" onClick=${() => confirm('MCP-Verbindung trennen?') && api('/api/mcp/zuruecksetzen', { body: {} }).then(setM).catch(fehlerToast)}>MCP zurücksetzen</button></div>`;
}

function Kalender() {
  const [token, setToken] = useState();
  const fehlerToast = (e) => toast(e.message, { fehler: true });
  useEffect(() => { api('/api/kalender').then((r) => setToken(r.token)).catch(fehlerToast); }, []);
  const schalte = (an) => api('/api/kalender', { body: { an } }).then((r) => setToken(r.token)).catch(fehlerToast);
  if (token === undefined) return html`<${Skeleton} zeilen=${2} />`;
  const link = `${location.origin}/kalender/${token}.ics`;
  return token
    ? html`<p>Am iPhone: Einstellungen → Apps → Kalender → Kalenderaccounts → Account hinzufügen → Andere → Kalenderabo, dann den Link einfügen. Wer den Link hat, sieht Gespräche, Fristen und Aufgaben mit Datum.</p>
      <div class="zeile"><button class="knopf primaer" onClick=${() => kopieren(link)}>Link kopieren</button>
        <button class="knopf" onClick=${() => schalte(true)}>Neuen Link erzeugen</button><button class="knopf" onClick=${() => schalte(false)}>Ausschalten</button></div>`
    : html`<p class="muted">Ausgeschaltet.</p><button class="knopf primaer" onClick=${() => schalte(true)}>Link erzeugen</button>`;
}
