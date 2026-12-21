import { LOCALE } from '../sprache.js';
import { prognose } from '../prognose.js';
import { html, useState, useMemo, useEffect } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import {
  useStore, useTokens, ladeTokens, zahl, kurz, euro, prozent, datum, datumZeit, tagKey, KIS, werName, kiFarbe, farbe, T, summe,
  kosten, projektName, verbrauch, limitWarnungen, toast,
} from '../util.js';
import { Leer, Fehler, Skeleton, Diagramm, WerPunkt, Balken } from '../komponenten.js';

const ZEITRAUM = [['7', '7 Tage'], ['30', '30 Tage'], ['90', '90 Tage'], ['alles', 'Alles']];
const ARTEN = [['in', 'Input', '#94a3b8'], ['out', 'Output', '#818cf8'], ['cw', 'Cache schreiben', '#f59e0b'], ['cr', 'Cache lesen', '#334155']];
// Agent-Team laut ~/.claude/CLAUDE.md (Stand 19.10.2026); * = alle Modelle mit diesem Anfang
const TEAM = [
  ['claude', 'claude-opus-5-5', 'Team-Leiter: Planung, große Änderungen, Prüfen'],
  ['claude', 'claude-sonnet-5*', 'Claude Code, schnellere Arbeiten'],
  ['claude', 'claude-haiku-*', 'Claude Code, Kleinkram/Unteragenten'],
  ['codex', 'gpt-6-astra', 'schwere Bugs, große Refactorings, Architektur'],
  ['codex', 'gpt-6.1-sol', 'normales Coding, Reviews, Tests'],
  ['antigravity', 'gemini-3.8-flash-low', 'schnell und günstig: einfache Aufgaben'],
  ['antigravity', 'gemini-3.8-flash-medium', 'Webrecherche, Bilder, PDFs, UI prüfen'],
  ['antigravity', 'gemini-3.8-flash-high', 'schwierigere Recherche'],
  ['antigravity', 'claude-opus-4-6-thinking', 'zweite Claude-Meinung'],
  ['antigravity', 'claude-sonnet-4-6', 'Coding/Reviews, wenn Codex knapp ist'],
  ['antigravity', 'gpt-oss-120b-medium', 'weitere Meinung, einfache Texte'],
];
const WOCHENTAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const hole = (k, d) => { try { return JSON.parse(localStorage.getItem(`kz.${k}`)) ?? d; } catch { return d; } };
const merke = (k, v) => { try { localStorage.setItem(`kz.${k}`, JSON.stringify(v)); } catch {} };

function tageListe(von, bis) {
  const r = [];
  for (let d = new Date(von + 'T00:00:00'); tagKey(d) <= bis; d.setDate(d.getDate() + 1)) r.push(tagKey(d));
  return r;
}

// Claude-Abo: wann ist das Limit beim bisherigen Tempo voll?
function Prognose({ projekte }) {
  const wann = (ms) => new Date(ms).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const zeilen = [['5 Stunden', prognose(projekte, 'limit5h')], ['Woche', prognose(projekte, 'limitWoche')]].filter(([, p]) => p);
  return html`<section class="karte"><div class="karte-kopf"><h2>Claude-Limit Prognose</h2></div>
    ${!zeilen.length ? html`<p class="muted">Noch keine aktuellen Token-Checks (kz tokencheck).</p>`
      : html`<table class="tabelle"><tbody>${zeilen.map(([name, p]) => html`<tr><td>${name}</td><td class="num">${p.prozent} %</td>
          <td>${p.voll ? `voll etwa ${wann(p.voll)}` : 'reicht bis zum Reset'} · Reset ${wann(p.reset)}</td></tr>`)}</tbody></table>`}
  </section>`;
}

export function Tokens() {
  const s = useStore();
  const t = useTokens();
  const [f, setF] = useState(hole('tokfilter', { zeit: '30', ki: '', modell: '', projekt: '' }));
  const [laedt, setLaedt] = useState(false);
  useEffect(() => merke('tokfilter', f), [f]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const d = useMemo(() => {
    if (!t?.zeilen) return null;
    const heute = tagKey();
    let von = '0000';
    if (f.zeit !== 'alles') { const x = new Date(); x.setDate(x.getDate() - Number(f.zeit) + 1); von = tagKey(x); }
    const z = t.zeilen.filter((r) => r[T.tag] >= von && (!f.ki || r[T.ki] === f.ki) && (!f.modell || r[T.modell] === f.modell) && (!f.projekt || r[T.projekt] === f.projekt));
    const ersterTag = z.reduce((m, r) => (r[T.tag] < m ? r[T.tag] : m), heute);
    const tage = tageListe(f.zeit === 'alles' ? ersterTag : von, heute);
    const proTagKi = {}, proKi = {}, proModell = {}, proProjekt = {}, proTagArt = {}, heat = Array.from({ length: 7 }, () => Array(24).fill(0));
    const kostenKi = {}, ohnePreis = new Set();
    const tabelle = new Map();
    let gesamt = 0, eur = 0;
    const sum = { in: 0, out: 0, cw: 0, cr: 0, n: 0 };
    for (const r of z) {
      const n = summe(r);
      gesamt += n;
      for (const [k] of ARTEN) { sum[k] += r[T[k]]; (proTagArt[r[T.tag]] ||= { in: 0, out: 0, cw: 0, cr: 0 })[k] += r[T[k]]; }
      sum.n += r[T.n];
      (proTagKi[r[T.tag]] ||= {})[r[T.ki]] = (proTagKi[r[T.tag]][r[T.ki]] || 0) + n;
      proKi[r[T.ki]] = (proKi[r[T.ki]] || 0) + n;
      const mk = `${r[T.ki]}|${r[T.modell]}`;
      proModell[mk] = (proModell[mk] || 0) + n;
      proProjekt[r[T.projekt]] = (proProjekt[r[T.projekt]] || 0) + n;
      const wt = (new Date(r[T.tag] + 'T00:00:00').getDay() + 6) % 7;
      heat[wt][r[T.stunde]] += n;
      const k = kosten(r, s.einstellungen);
      if (k == null) ohnePreis.add(r[T.modell]); else { eur += k; kostenKi[r[T.ki]] = (kostenKi[r[T.ki]] || 0) + k; }
      const tk = `${r[T.tag]}|${r[T.ki]}|${r[T.modell]}|${r[T.projekt]}`;
      let row = tabelle.get(tk);
      if (!row) tabelle.set(tk, (row = { tag: r[T.tag], ki: r[T.ki], modell: r[T.modell], projekt: r[T.projekt], in: 0, out: 0, cw: 0, cr: 0, n: 0, eur: 0, preis: k != null }));
      row.in += r[T.in]; row.out += r[T.out]; row.cw += r[T.cw]; row.cr += r[T.cr]; row.n += r[T.n]; row.eur += k || 0;
    }
    return { z, tage, proTagKi, proKi, proModell, proProjekt, proTagArt, heat, gesamt, eur, sum, kostenKi, ohnePreis,
      tabelle: [...tabelle.values()].sort((a, b) => b.tag.localeCompare(a.tag) || (b.in + b.out + b.cw + b.cr) - (a.in + a.out + a.cw + a.cr)) };
  }, [t, f, s.einstellungen]);

  const neuEinlesen = async () => {
    setLaedt(true);
    try { await fetch('/api/tokens?neu=1'); await ladeTokens(); toast('Token-Daten neu eingelesen'); } finally { setLaedt(false); }
  };
  const csv = () => {
    const kopf = ['Datum', 'KI', 'Modell', 'Projekt', 'Input', 'Output', 'Cache schreiben', 'Cache lesen', 'Gesamt', 'Anfragen', 'Kosten EUR'];
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const zeilen = d.tabelle.map((r) => [datum(r.tag), werName(r.ki), r.modell, projektName(r.projekt), r.in, r.out, r.cw, r.cr, r.in + r.out + r.cw + r.cr, r.n,
      r.preis ? r.eur.toFixed(4).replace('.', ',') : ''].map(q).join(';'));
    const blob = new Blob(['﻿' + [kopf.map(q).join(';'), ...zeilen].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `tokens-${tagKey()}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (!t) return html`<div class="kacheln">${[1, 2, 3, 4, 5].map(() => html`<div class="kachel"><${Skeleton} zeilen=${2} /></div>`)}</div>
    <div class="karte"><div class="muted klein" style="margin-bottom:10px">Token-Logs werden eingelesen … beim allerersten Start dauert das ein paar Sekunden.</div><${Skeleton} zeilen=${8} /></div>`;
  if (t.fehler) return html`<${Fehler} text=${t.fehler} />`;

  const modelle = [...new Set(t.zeilen.map((r) => r[T.modell]))].sort();
  const projekte = [...new Set(t.zeilen.map((r) => r[T.projekt]))].sort((a, b) => projektName(a).localeCompare(projektName(b), 'de'));
  const kis = KIS.filter((k) => d.proKi[k.id]);
  const maxHeat = Math.max(1, ...d.heat.flat());
  const v = verbrauch(t);
  const limits = Object.entries(s.einstellungen?.limits || {}).flatMap(([ki, l]) => [['tag', 'heute'], ['woche', 'Woche']]
    .filter(([a]) => Number(l?.[a])).map(([a, n]) => ({ ki, n, wert: v.ki[ki]?.[a === 'tag' ? 'heute' : 'woche'] || 0, limit: Number(l[a]) })));
  const codexLimit = t.quellen?.codex?.limit;

  return html`
    <div class="zeile">
      <div class="gruppe" role="group" aria-label="Zeitraum">${ZEITRAUM.map(([k, n]) =>
        html`<button class=${f.zeit === k ? 'aktiv' : ''} aria-pressed=${f.zeit === k} onClick=${() => setF({ ...f, zeit: k })}>${n}</button>`)}</div>
      <select value=${f.ki} onChange=${set('ki')} style="width:auto" aria-label="KI"><option value="">Alle KIs</option>${KIS.map((k) => html`<option value=${k.id}>${k.name}</option>`)}</select>
      <select value=${f.modell} onChange=${set('modell')} style="width:auto;max-width:240px" aria-label="Modell"><option value="">Alle Modelle</option>${modelle.map((m) => html`<option value=${m}>${m}</option>`)}</select>
      <select value=${f.projekt} onChange=${set('projekt')} style="width:auto;max-width:260px" aria-label="Projekt"><option value="">Alle Projekte</option>${projekte.map((p) => html`<option value=${p}>${projektName(p)}</option>`)}</select>
      <span class="muted klein" style="margin-left:auto" title=${`Einlesen dauerte ${t.quellen?.dauerMs ?? '–'} ms`}>Stand ${datumZeit(t.stand)}</span>
      <button class="knopf klein" onClick=${neuEinlesen} disabled=${laedt}><${Icon} n="neuladen" /> Neu einlesen</button>
    </div>

    <section class="karte">
      <div class="karte-kopf"><h2>Datenquellen</h2></div>
      <div class="raster raster-3" style="gap:10px">
        ${[['claude', 'Claude Code'], ['codex', 'Codex'], ['antigravity', 'Antigravity'], ['rtk', 'rtk (gespart)']].map(([k, n]) => {
          const q = t.quellen?.[k] || { ok: false, fehler: 'keine Angabe' };
          return html`<div class="zeile" style="flex-wrap:nowrap;align-items:flex-start">
            <span class="ki-punkt" style=${{ '--f': k === 'rtk' ? 'var(--ki-rtk)' : kiFarbe(k), marginTop: '6px' }}></span>
            <div style="min-width:0"><strong>${n}</strong>
              ${q.experimentell && html` <span class="abzeichen" style="--f: var(--warn)" title="Antigravity speichert kein offizielles Token-Format. Ausgelesen aus der internen SQLite-Datenbank.">experimentell</span>`}
              <div class="klein muted">${!q.ok ? html`<span class="fehler-text">${q.fehler || 'keine Daten verfügbar'}</span>`
                : k === 'rtk' ? `${zahl(q.gesamt)} Tokens gespart` : `${zahl(q.dateien)} Dateien, ${zahl(q.datensaetze)} Anfragen`}
              ${q.ok && q.fehler ? html`<div class="fehler-text">${q.fehler}</div>` : ''}</div></div></div>`;
        })}
      </div>
      ${codexLimit && html`<div class="klein" style="margin-top:12px"><${WerPunkt} w="codex" /> Codex-Limit laut Codex selbst: <strong>${prozent(codexLimit.prozent)}</strong> verbraucht
        (${codexLimit.fensterMin ? `Fenster ${codexLimit.fensterMin >= 1440 ? `${zahl(codexLimit.fensterMin / 1440)} Tage` : `${zahl(codexLimit.fensterMin / 60)} Std.`}, ` : ''}${codexLimit.reset ? `zurückgesetzt am ${datum(new Date(codexLimit.reset * 1000).toISOString())}, ` : ''}Stand ${datumZeit(codexLimit.zeit)})</div>`}
    </section>

    ${limitWarnungen(t, s.einstellungen).map((w) => html`<div class=${w.rot ? 'fehlerbox' : 'hinweisbox'}><${Icon} n="warnung" />
      <span><strong>${werName(w.ki)}:</strong> ${w.name} zu ${prozent(w.anteil * 100)} erreicht (${zahl(w.wert)} von ${zahl(w.limit)})</span></div>`)}

    ${d.z.length === 0 ? html`<div class="karte"><${Leer} icon="tokens">Keine Token-Daten für diese Auswahl.</${Leer}></div>` : html`
    <div class="kacheln">
      <div class="kachel"><div class="titel">Tokens gesamt</div><div class="wert">${kurz(d.gesamt)}</div><div class="unter">${zahl(d.gesamt)}</div></div>
      <div class="kachel"><div class="titel">Input / Output</div><div class="wert">${kurz(d.sum.in)} / ${kurz(d.sum.out)}</div><div class="unter">ohne Cache</div></div>
      <div class="kachel"><div class="titel">Cache gelesen</div><div class="wert">${kurz(d.sum.cr)}</div><div class="unter">${prozent((d.sum.cr / Math.max(1, d.gesamt)) * 100)} aller Tokens</div></div>
      <div class="kachel"><div class="titel">Anfragen</div><div class="wert">${zahl(d.sum.n)}</div><div class="unter">Ø ${kurz(d.gesamt / Math.max(1, d.sum.n))} pro Anfrage</div></div>
      <div class="kachel"><div class="titel">Geschätzte Kosten</div><div class="wert">${euro(d.eur)}</div>
        <div class="unter" title=${[...d.ohnePreis].join(', ')}>${d.ohnePreis.size ? `${d.ohnePreis.size} Modell(e) ohne Preis` : 'API-Listenpreis'}</div></div>
    </div>

    <section class="karte"><div class="karte-kopf"><h2>Verlauf pro Tag</h2></div>
      <${Diagramm} hoehe=${280} config=${{ type: 'bar', data: { labels: d.tage.map((x) => datum(x).slice(0, 6)),
        datasets: kis.map((k) => ({ label: k.name, data: d.tage.map((x) => d.proTagKi[x]?.[k.id] || 0), backgroundColor: farbe(kiFarbe(k.id)), stack: 's', borderRadius: 2 })) },
        options: { plugins: { legend: { position: 'bottom' }, tooltip: { mode: 'index', callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y.toLocaleString(LOCALE)}` } } },
          scales: { x: { stacked: true, grid: { display: false }, ticks: { maxTicksLimit: 15 } }, y: { stacked: true, ticks: { callback: (x) => kurz(x) } } } } }} />
    </section>

    <div class="raster raster-3">
      <section class="karte"><div class="karte-kopf"><h2>Anteil pro KI</h2></div>
        <${Diagramm} config=${{ type: 'doughnut', data: { labels: kis.map((k) => k.name), datasets: [{ data: kis.map((k) => d.proKi[k.id]), backgroundColor: kis.map((k) => farbe(kiFarbe(k.id))), borderWidth: 0 }] },
          options: { cutout: '62%', plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.label}: ${c.parsed.toLocaleString(LOCALE)}` } } } } }} />
      </section>
      <section class="karte"><div class="karte-kopf"><h2>Verbrauch pro Modell</h2></div>
        ${(() => { const e = Object.entries(d.proModell).sort((a, b) => b[1] - a[1]).slice(0, 12);
          return html`<${Diagramm} config=${{ type: 'bar', data: { labels: e.map(([k]) => k.split('|')[1]),
            datasets: [{ label: 'Tokens', data: e.map(([, n]) => n), backgroundColor: e.map(([k]) => farbe(kiFarbe(k.split('|')[0]))), borderRadius: 3 }] },
            options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { ticks: { callback: (x) => kurz(x) } }, y: { grid: { display: false } } } } }} />`; })()}
      </section>
      <section class="karte"><div class="karte-kopf"><h2>Top 10 Projekte</h2></div>
        ${(() => { const e = Object.entries(d.proProjekt).sort((a, b) => b[1] - a[1]).slice(0, 10);
          return html`<${Diagramm} config=${{ type: 'bar', data: { labels: e.map(([k]) => projektName(k).slice(0, 28)),
            datasets: [{ label: 'Tokens', data: e.map(([, n]) => n), backgroundColor: farbe('var(--accent)'), borderRadius: 3 }] },
            options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { ticks: { callback: (x) => kurz(x) } }, y: { grid: { display: false } } } } }} />`; })()}
      </section>
    </div>

    <div class="raster raster-2">
      <section class="karte"><div class="karte-kopf"><h2>Input, Output und Cache</h2></div>
        <${Diagramm} config=${{ type: 'line', data: { labels: d.tage.map((x) => datum(x).slice(0, 6)),
          datasets: ARTEN.map(([k, n, c]) => ({ label: n, data: d.tage.map((x) => d.proTagArt[x]?.[k] || 0), fill: true, backgroundColor: c + 'cc', borderColor: c, pointRadius: 0, tension: 0.25 })) },
          options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y.toLocaleString(LOCALE)}` } } },
            scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } }, y: { stacked: true, ticks: { callback: (x) => kurz(x) } } } } }} />
      </section>
      <section class="karte"><div class="karte-kopf"><h2>Uhrzeit-Heatmap</h2><span class="rechts klein muted">Tokens nach Wochentag und Stunde</span></div>
        <div style="display:grid;grid-template-columns:28px repeat(24, 1fr);gap:3px;align-items:center" role="img" aria-label="Heatmap Verbrauch nach Wochentag und Stunde">
          <span></span>${Array.from({ length: 24 }, (_, h) => html`<span class="klein muted" style="text-align:center;font-size:10px">${h % 3 === 0 ? h : ''}</span>`)}
          ${d.heat.map((zeile, wt) => html`<span class="klein muted">${WOCHENTAGE[wt]}</span>${zeile.map((n, h) => html`<div class="z" title=${`${WOCHENTAGE[wt]} ${h}:00 – ${zahl(n)} Tokens`}
            style=${{ aspectRatio: '1', borderRadius: '2px', background: n ? `color-mix(in srgb, var(--accent) ${Math.round(15 + 85 * Math.sqrt(n / maxHeat))}%, var(--card-2))` : 'var(--card-2)' }}></div>`)}`)}
        </div>
      </section>
    </div>

    <section class="karte"><div class="karte-kopf"><h2>Team-Modelle</h2><span class="rechts klein muted">alle KIs aus dem Agent-Team, auch ohne Verbrauch</span></div>
      <table class="tabelle"><thead><tr><th>KI</th><th>Modell</th><th>Wofür</th><th class="num">Tokens im Zeitraum</th><th class="num">Anfragen</th></tr></thead><tbody>
        ${TEAM.map(([ki, m, rolle]) => { const z = d.z.filter((r) => r[T.ki] === ki && (m.endsWith('*') ? r[T.modell].startsWith(m.slice(0, -1)) : r[T.modell] === m));
          const n = z.reduce((a, r) => a + summe(r), 0);
          return html`<tr><td><${WerPunkt} w=${ki} /> ${werName(ki)}</td><td class="mono klein">${m}</td><td class="klein muted">${rolle}</td>
            <td class="num">${n ? zahl(n) : html`<span class="muted">–</span>`}</td><td class="num">${zahl(z.reduce((a, r) => a + r[T.n], 0))}</td></tr>`; })}
      </tbody></table>
    </section>

    <${Prognose} projekte=${s.projekte?.projekte || s.projekte} />
    <div class="raster raster-2">
      <section class="karte"><div class="karte-kopf"><h2>Geschätzte Kosten pro KI</h2><a class="rechts klein" href="#/einstellungen">Preise bearbeiten</a></div>
        <table class="tabelle"><thead><tr><th>KI</th><th class="num">Tokens</th><th class="num">Kosten</th></tr></thead><tbody>
          ${kis.map((k) => html`<tr><td><${WerPunkt} w=${k.id} /> ${k.name}</td><td class="num">${zahl(d.proKi[k.id])}</td>
            <td class="num">${d.kostenKi[k.id] != null ? euro(d.kostenKi[k.id]) : html`<span class="muted" title="Abo ohne Preis pro Token – in den Einstellungen eintragbar">kein Preis</span>`}</td></tr>`)}
        </tbody></table>
        <p class="klein muted" style="margin:10px 0 0">API-Listenpreise als Vergleichswert. Mit Abo (Claude Pro, ChatGPT Plus, Google) zahlst du tatsächlich den Abo-Preis.</p>
      </section>
      <section class="karte"><div class="karte-kopf"><h2>Limits</h2><a class="rechts klein" href="#/einstellungen">Limits einstellen</a></div>
        ${limits.length === 0 ? html`<${Leer} icon="warnung">Keine Limits eingetragen. In den Einstellungen kannst du pro KI ein Tages- oder Wochenlimit setzen.</${Leer}>`
          : limits.map((l) => { const a = l.wert / l.limit; return html`<div style="margin-bottom:12px">
            <div class="zeile klein" style="justify-content:space-between"><span><${WerPunkt} w=${l.ki} /> ${werName(l.ki)} – ${l.n}</span>
              <span class="num">${zahl(l.wert)} / ${zahl(l.limit)} (${prozent(a * 100)})</span></div>
            <${Balken} wert=${a * 100} farbe=${a >= 1 ? 'var(--danger)' : a >= 0.8 ? 'var(--warn)' : farbe(kiFarbe(l.ki))} /></div>`; })}
      </section>
    </div>

    <section class="karte" style="padding:0">
      <div class="karte-kopf" style="padding:16px 16px 0"><h2>Tabelle</h2><div class="rechts"><span class="klein muted">${zahl(d.tabelle.length)} Zeilen${d.tabelle.length > 500 ? ', die ersten 500 angezeigt' : ''}</span>
        <button class="knopf klein" onClick=${csv}><${Icon} n="download" /> CSV</button></div></div>
      <div class="tabelle-huelle"><table class="tabelle">
        <thead><tr><th>Datum</th><th>KI</th><th>Modell</th><th>Projekt</th><th class="num">Input</th><th class="num">Output</th><th class="num">Cache schr.</th><th class="num">Cache lesen</th><th class="num">Gesamt</th><th class="num">Anfragen</th><th class="num">Kosten</th></tr></thead>
        <tbody>${d.tabelle.slice(0, 500).map((r) => html`<tr>
          <td class="num" style="text-align:left">${datum(r.tag)}</td><td><${WerPunkt} w=${r.ki} /> ${werName(r.ki)}</td><td class="mono klein">${r.modell}</td>
          <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${projektName(r.projekt)}</td>
          <td class="num">${zahl(r.in)}</td><td class="num">${zahl(r.out)}</td><td class="num">${zahl(r.cw)}</td><td class="num">${zahl(r.cr)}</td>
          <td class="num" style="font-weight:600">${zahl(r.in + r.out + r.cw + r.cr)}</td><td class="num">${zahl(r.n)}</td><td class="num">${r.preis ? euro(r.eur) : '–'}</td></tr>`)}</tbody>
      </table></div>
    </section>`}`;
}
