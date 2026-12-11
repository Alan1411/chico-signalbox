import { html, useState, useEffect, useMemo } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import { useStore, useTokens, api, zahl, datum, tagKey, wochenStart, kw, STATUS, WER, werName, kiFarbe, farbe, projektVon } from '../util.js';
import { Leer, Fehler, Skeleton, Diagramm } from '../komponenten.js';

const WOCHEN = 12;
const FARBEN = ['#818cf8', '#34d399', '#f472b6', '#fbbf24', '#60a5fa', '#e07a5f', '#a78bfa', '#2dd4bf', '#f87171', '#94a3b8'];

// Montag der Woche als Schlüssel
const wocheVon = (tag) => tagKey(wochenStart(new Date(tag + 'T00:00:00')));
function letzteWochen(n) {
  const r = [];
  const w = wochenStart();
  for (let i = n - 1; i >= 0; i--) { const d = new Date(w); d.setDate(d.getDate() - 7 * i); r.push(tagKey(d)); }
  return r;
}

export function Statistik() {
  const s = useStore();
  const t = useTokens();
  const [st, setSt] = useState(null);
  useEffect(() => { api('/api/statistik').then(setSt).catch((e) => setSt({ fehler: e.message, commits: {} })); }, []);

  const d = useMemo(() => {
    if (!s.geladen) return null;
    const projekte = s.projekte.projekte;
    const wochen = letzteWochen(WOCHEN);
    // erledigte Aufgaben
    const erledigtTag = {};
    for (const p of projekte) for (const a of p.aufgaben || []) if (a.fertig && a.erledigt) { const k = tagKey(a.erledigt); erledigtTag[k] = (erledigtTag[k] || 0) + 1; }
    const erledigtWoche = wochen.map((w) => Object.entries(erledigtTag).filter(([k]) => wocheVon(k) === w).reduce((n, [, v]) => n + v, 0));
    // Commits
    const commitsTag = {};
    const commitsProjektWoche = {};
    for (const [pid, tage] of Object.entries(st?.commits || {})) {
      for (const [k, n] of Object.entries(tage)) {
        commitsTag[k] = (commitsTag[k] || 0) + n;
        const w = wocheVon(k);
        if (w >= wochen[0]) ((commitsProjektWoche[pid] ||= {})[w] = (commitsProjektWoche[pid][w] || 0) + n);
      }
    }
    const sitzungen = t?.sitzungen || {};
    // Aktivität pro Tag (Commits + erledigte Aufgaben + Sessions)
    const aktiv = {};
    for (const quelle of [commitsTag, erledigtTag, sitzungen]) for (const [k, n] of Object.entries(quelle)) aktiv[k] = (aktiv[k] || 0) + n;
    // Streak
    let streak = 0;
    const tag = new Date();
    if (!aktiv[tagKey(tag)]) tag.setDate(tag.getDate() - 1); // heute zählt erst, wenn etwas passiert ist
    while (aktiv[tagKey(tag)]) { streak++; tag.setDate(tag.getDate() - 1); }
    let laengste = 0, lauf = 0;
    const start = new Date(); start.setFullYear(start.getFullYear() - 1);
    for (const x = new Date(start); x <= new Date(); x.setDate(x.getDate() + 1)) { lauf = aktiv[tagKey(x)] ? lauf + 1 : 0; laengste = Math.max(laengste, lauf); }
    // Fortschritt über die Zeit aus verlauf.daten.fortschritt
    const fortschritt = {};
    for (const v of s.verlauf.eintraege) if (v.projekt && v.daten?.fortschritt != null) (fortschritt[v.projekt] ||= []).push({ x: v.zeit, y: v.daten.fortschritt });
    for (const p of projekte) if (fortschritt[p.id]) fortschritt[p.id].push({ x: new Date().toISOString(), y: p.fortschritt });
    // Wer hat was gemacht
    const wer = {};
    for (const v of s.verlauf.eintraege) wer[v.wer] = (wer[v.wer] || 0) + 1;
    return { projekte, wochen, erledigtWoche, commitsProjektWoche, aktiv, commitsTag, erledigtTag, sitzungen, streak, laengste, fortschritt, wer };
  }, [s.projekte, s.verlauf, st, t]);

  if (!d) return html`<div class="karte"><${Skeleton} zeilen=${8} /></div>`;
  const projekteMitFortschritt = Object.keys(d.fortschritt).filter((id) => projektVon(id) && !projektVon(id).archiviert)
    .sort((a, b) => d.fortschritt[b].at(-2).x.localeCompare(d.fortschritt[a].at(-2).x)).slice(0, 8);
  const commitProjekte = Object.keys(d.commitsProjektWoche);
  const aktiveTage = Object.keys(d.aktiv).filter((k) => k >= tagKey(new Date(Date.now() - 365 * 864e5))).length;

  // Jahres-Heatmap: 53 Wochen × 7 Tage, beginnt an einem Montag
  const ende = new Date(); ende.setHours(0, 0, 0, 0);
  const anfang = wochenStart(new Date(ende.getTime() - 364 * 864e5));
  const zellen = [];
  for (const x = new Date(anfang); x <= ende; x.setDate(x.getDate() + 1)) zellen.push(tagKey(x));
  const max = Math.max(1, ...zellen.map((k) => d.aktiv[k] || 0));

  return html`
    ${st?.fehler && html`<${Fehler} text=${`Git-Statistik: ${st.fehler}`} />`}
    ${st?.hinweis && html`<div class="hinweisbox">Git-Statistik: ${st.hinweis}</div>`}
    <div class="kacheln">
      <div class="kachel"><div class="titel"><${Icon} n="flamme" g=${13} /> Streak</div><div class="wert">${zahl(d.streak)} ${d.streak === 1 ? 'Tag' : 'Tage'}</div><div class="unter">am Stück aktiv</div></div>
      <div class="kachel"><div class="titel">Längster Streak</div><div class="wert">${zahl(d.laengste)} Tage</div><div class="unter">im letzten Jahr</div></div>
      <div class="kachel"><div class="titel">Aktive Tage</div><div class="wert">${zahl(aktiveTage)}</div><div class="unter">im letzten Jahr</div></div>
      <div class="kachel"><div class="titel">Commits</div><div class="wert">${st ? zahl(Object.values(d.commitsTag).reduce((a, b) => a + b, 0)) : '…'}</div><div class="unter">im letzten Jahr</div></div>
      <div class="kachel"><div class="titel">Erledigte Aufgaben</div><div class="wert">${zahl(Object.values(d.erledigtTag).reduce((a, b) => a + b, 0))}</div><div class="unter">insgesamt</div></div>
    </div>

    <section class="karte"><div class="karte-kopf"><h2>Aktivität im letzten Jahr</h2><span class="rechts klein muted">Commits + erledigte Aufgaben + KI-Sessions pro Tag</span></div>
      ${!st || !t ? html`<${Skeleton} zeilen=${3} />` : html`
      <div class="jahr-heatmap" role="img" aria-label="Aktivität pro Tag im letzten Jahr">
        ${zellen.map((k) => { const n = d.aktiv[k] || 0; return html`<div class="z" title=${`${datum(k)}: ${n ? `${d.commitsTag[k] || 0} Commits, ${d.erledigtTag[k] || 0} Aufgaben, ${d.sitzungen[k] || 0} Sessions` : 'nichts'}`}
          style=${{ background: n ? `color-mix(in srgb, var(--ok) ${Math.round(20 + 80 * Math.sqrt(n / max))}%, var(--card-2))` : undefined }}></div>`; })}
      </div>
      <div class="zeile klein muted" style="margin-top:6px;justify-content:flex-end">weniger
        ${[0, 0.25, 0.5, 0.75, 1].map((a) => html`<span style=${{ width: '12px', height: '12px', borderRadius: '2px', background: a ? `color-mix(in srgb, var(--ok) ${Math.round(20 + 80 * a)}%, var(--card-2))` : 'var(--card-2)' }}></span>`)} mehr</div>`}
    </section>

    <div class="raster raster-2">
      <section class="karte"><div class="karte-kopf"><h2>Aufgaben erledigt pro Woche</h2></div>
        ${d.erledigtWoche.some((n) => n) ? html`<${Diagramm} config=${{ type: 'bar', data: { labels: d.wochen.map((w) => `KW ${kw(w)}`),
          datasets: [{ label: 'Erledigt', data: d.erledigtWoche, backgroundColor: farbe('var(--ok)'), borderRadius: 3 }] },
          options: { plugins: { legend: { display: false } }, scales: { x: { grid: { display: false } }, y: { ticks: { precision: 0 } } } } }} />`
          : html`<${Leer} icon="checkKreis">In den letzten ${WOCHEN} Wochen wurde noch keine Aufgabe abgehakt.</${Leer}>`}
      </section>
      <section class="karte"><div class="karte-kopf"><h2>Projekte nach Status</h2></div>
        ${d.projekte.length ? html`<${Diagramm} config=${{ type: 'doughnut', data: { labels: STATUS.map((x) => x.name),
          datasets: [{ data: STATUS.map((x) => d.projekte.filter((p) => !p.archiviert && p.status === x.id).length), backgroundColor: STATUS.map((x) => farbe(x.farbe)), borderWidth: 0 }] },
          options: { cutout: '62%', plugins: { legend: { position: 'right' } } } }} />` : html`<${Leer} icon="projekte">Keine Projekte.</${Leer}>`}
      </section>
    </div>

    <div class="raster raster-2">
      <section class="karte"><div class="karte-kopf"><h2>Fortschritt über die Zeit</h2><span class="rechts klein muted">die 8 zuletzt geänderten Projekte</span></div>
        ${projekteMitFortschritt.length ? html`<${Diagramm} config=${{ type: 'line', data: { datasets: projekteMitFortschritt.map((id, i) => ({
            label: projektVon(id).name, data: d.fortschritt[id].map((p) => ({ x: new Date(p.x).getTime(), y: p.y })), borderColor: FARBEN[i % FARBEN.length],
            backgroundColor: FARBEN[i % FARBEN.length], stepped: true, pointRadius: 2 })) },
          options: { plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { title: (c) => datum(new Date(c[0].parsed.x).toISOString()), label: (c) => `${c.dataset.label}: ${c.parsed.y} %` } } },
            scales: { x: { type: 'linear', ticks: { callback: (v) => datum(new Date(v).toISOString()).slice(0, 6), maxTicksLimit: 8 } }, y: { min: 0, max: 100, ticks: { callback: (v) => `${v} %` } } } } }} />`
          : html`<${Leer} icon="aktivitaet">Noch kein Fortschritt im Verlauf.</${Leer}>`}
      </section>
      <section class="karte"><div class="karte-kopf"><h2>Wer hat was gemacht</h2><span class="rechts klein muted">Änderungen im Verlauf</span></div>
        ${Object.keys(d.wer).length ? html`<${Diagramm} config=${{ type: 'doughnut', data: { labels: WER.map((w) => w.name),
          datasets: [{ data: WER.map((w) => d.wer[w.id] || 0), backgroundColor: WER.map((w) => farbe(kiFarbe(w.id))), borderWidth: 0 }] },
          options: { cutout: '62%', plugins: { legend: { position: 'right' } } } }} />` : html`<${Leer} icon="aktivitaet">Noch keine Änderungen.</${Leer}>`}
      </section>
    </div>

    <section class="karte"><div class="karte-kopf"><h2>Commits pro Projekt und Woche</h2></div>
      ${!st ? html`<${Skeleton} zeilen=${4} />` : commitProjekte.length === 0 ? html`<${Leer} icon="git">Keine Commits in den letzten ${WOCHEN} Wochen (oder keine Projektordner mit Git).</${Leer}>`
        : html`<${Diagramm} config=${{ type: 'bar', data: { labels: d.wochen.map((w) => `KW ${kw(w)}`),
          datasets: commitProjekte.map((pid, i) => ({ label: projektVon(pid)?.name || pid, data: d.wochen.map((w) => d.commitsProjektWoche[pid][w] || 0), backgroundColor: FARBEN[i % FARBEN.length], stack: 's' })) },
          options: { plugins: { legend: { position: 'bottom' } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: { precision: 0 } } } } }} />`}
    </section>`;
}
