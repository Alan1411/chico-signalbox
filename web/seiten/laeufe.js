import { html, useEffect, useState } from '/vendor/preact-htm.js';
import { api, datumZeit } from '../util.js';

const dauer = s => `${Math.floor(s / 3600)} Std. ${Math.floor(s % 3600 / 60)} Min. ${s % 60} Sek.`;
export function Laeufe() {
  const [daten, setDaten] = useState(null), [fehler, setFehler] = useState(''), [pause, setPause] = useState(false);
  useEffect(() => {
    let aktiv = true, laedt = false;
    const laden = async () => {
      if (laedt || document.hidden) return;
      laedt = true;
      try { const d = await api('/api/laeufe'); if (aktiv) { setDaten(d); setFehler(''); } }
      catch (e) { if (aktiv) setFehler(e.message); }
      finally { laedt = false; }
    };
    laden();
    if (pause) return () => { aktiv = false; };
    const timer = setInterval(laden, 15000);
    document.addEventListener('visibilitychange', laden);
    return () => { aktiv = false; clearInterval(timer); document.removeEventListener('visibilitychange', laden); };
  }, [pause]);
  return html`<section class="laeufe-seite">
    <div class="laeufe-kopf"><div><h1>Läufe</h1><p>Codex, Antigravity und Claude auf PC und VPS.</p></div>
      <button class="knopf" aria-pressed=${pause} onClick=${() => setPause(!pause)}>${pause ? 'Automatisch aktualisieren' : 'Aktualisierung pausieren'}</button></div>
    ${fehler && html`<p role="alert" class="lauf-fehler">Läufe konnten nicht geladen werden: ${fehler}. Angezeigte Daten sind möglicherweise veraltet.</p>`}
    ${!daten && !fehler && html`<p role="status">Läufe werden geladen …</p>`}
    <div class="lauf-quellen">${daten?.quellen.map(q => html`<div class="lauf-quelle" key=${q.quelle}><strong>${q.quelle}: ${q.veraltet ? 'Daten fehlen oder sind veraltet' : 'Aktuell'}</strong>
      <p>Stand: ${datumZeit(q.stand)}</p>${q.hinweise.map(t => html`<p key=${t}>${t}</p>`)}</div>`)}</div>
    ${daten && !daten.laeufe.length && html`<p>Keine Läufe erfasst. Neue PC-Daten kommen nach dem Neustart der PC-Brücke.</p>`}
    <div class="lauf-liste">${daten?.laeufe.map(l => html`<article class=${`lauf-karte ${l.fehler ? 'hat-fehler' : ''}`} key=${l.quelle + l.id}>
      <div class="lauf-titel"><h2>${l.name} <small>${l.quelle} · ${l.art === 'prozess' ? 'Prozess' : l.art === 'auftrag' ? 'Auftrag' : 'Log'}</small></h2>
        <strong class=${l.fehler ? 'lauf-fehler' : ''}>${l.veraltet ? 'Veraltet · zuletzt ' : ''}${l.status}</strong></div>
      <p>Start: ${datumZeit(l.start)} · Laufzeit: ${dauer(l.laufzeit)}${l.pid ? ` · PID ${l.pid}` : ''}</p>
      ${l.datei && html`<p class="lauf-datei">${l.datei}</p>`}
      ${l.kommando && html`<code>${l.kommando}</code>`}
      ${l.hinweis && html`<p>${l.hinweis}</p>`}
      ${l.fehler && html`<p class="lauf-fehler"><strong>${l.fehler.kategorie}:</strong> ${l.fehler.zeile}</p>`}
      ${l.zeilen.length > 0 && html`<details><summary>Letzte Logzeilen (${l.zeilen.length})</summary><pre>${l.zeilen.join('\n')}</pre></details>`}
    </article>`)}</div>
    <p>Prozessende bestätigt keinen erfolgreichen Abschluss. Logs zeigen nur erkannte Diagnosen; übrige Inhalte bleiben lokal.</p>
  </section>`;
}
