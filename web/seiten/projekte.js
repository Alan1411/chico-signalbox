import { html, useState, useMemo, useEffect, useRef } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import {
  useStore, useTokens, aktion, api, toast, geh, relativ, datum, datumZeit, zahl, kurz, prozent, STATUS, PRIO, WER, KIS,
  werName, kiFarbe, farbe, Markdown, T, summe, tagKey, groesse,
} from '../util.js';
import { LOCALE } from '../sprache.js';
import { StatusAbzeichen, PrioAbzeichen, WerAbzeichen, WerPunkt, Balken, Leer, Fehler, Skeleton, Dialog, Bearbeitbar, Diagramm } from '../komponenten.js';

const STATUS_FARBE = Object.fromEntries(STATUS.map((s) => [s.id, s.farbe]));
const PRIO_RANG = { hoch: 0, mittel: 1, niedrig: 2 };

// letzte Aktivität pro Projekt: neuester Verlaufseintrag oder „aktualisiert“
export function aktivitaeten(s) {
  const m = {};
  for (const v of s.verlauf?.eintraege || []) if (v.projekt && (!m[v.projekt] || v.zeit > m[v.projekt])) m[v.projekt] = v.zeit;
  for (const p of s.projekte?.projekte || []) if (!m[p.id] || p.aktualisiert > m[p.id]) m[p.id] = p.aktualisiert;
  return m;
}

// Tokens pro Projekt (aus der Token-Zusammenfassung des Servers)
function tokensProProjekt(t) {
  const m = {};
  for (const z of t?.zeilen || []) m[z[T.projekt]] = (m[z[T.projekt]] || 0) + summe(z);
  return m;
}

const offen = (p) => (p.aufgaben || []).filter((a) => !a.fertig).length;
const merke = (k, v) => { try { localStorage.setItem(`kz.${k}`, JSON.stringify(v)); } catch {} };
const hole = (k, d) => { try { return JSON.parse(localStorage.getItem(`kz.${k}`)) ?? d; } catch { return d; } };

export function Projekte() {
  const s = useStore();
  const tok = useTokens();
  const [ansicht, setAnsicht] = useState(hole('ansicht', 'karten'));
  const [f, setF] = useState(hole('filter', { status: '', tag: '', prio: '', sort: 'aktivitaet', archiv: false, q: '' }));
  useEffect(() => merke('ansicht', ansicht), [ansicht]);
  useEffect(() => merke('filter', f), [f]);
  const akt = useMemo(() => aktivitaeten(s), [s.verlauf, s.projekte]);
  const tpp = useMemo(() => tokensProProjekt(tok), [tok]);

  if (!s.geladen) return html`<div class="karte"><${Skeleton} zeilen=${6} /></div>`;
  const alle = s.projekte.projekte;
  const tags = [...new Set(alle.flatMap((p) => p.tags || []))].sort();
  let liste = alle.filter((p) => (f.archiv || !p.archiviert)
    && (!f.status || p.status === f.status) && (!f.prio || p.prioritaet === f.prio) && (!f.tag || (p.tags || []).includes(f.tag))
    && (!f.q || `${p.name} ${p.beschreibung} ${p.naechster} ${(p.tags || []).join(' ')}`.toLowerCase().includes(f.q.toLowerCase())));
  const sortierer = {
    aktivitaet: (a, b) => String(akt[b.id]).localeCompare(String(akt[a.id])),
    name: (a, b) => a.name.localeCompare(b.name, 'de'),
    fortschritt: (a, b) => b.fortschritt - a.fortschritt,
    prioritaet: (a, b) => PRIO_RANG[a.prioritaet] - PRIO_RANG[b.prioritaet],
  };
  liste = [...liste].sort(sortierer[f.sort] || sortierer.aktivitaet);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  return html`
    <${Fehler} text=${s.fehler.projekte} />
    <div class="zeile">
      <div class="gruppe" role="group" aria-label="Ansicht">
        ${[['karten', 'Karten'], ['tabelle', 'Tabelle'], ['kanban', 'Kanban']].map(([k, n]) =>
          html`<button class=${ansicht === k ? 'aktiv' : ''} onClick=${() => setAnsicht(k)} title=${n} aria-pressed=${ansicht === k}><${Icon} n=${k} /> ${n}</button>`)}
      </div>
      <input type="search" class="wachsen" placeholder="Projekte filtern …" value=${f.q} onInput=${set('q')} aria-label="Projekte filtern" style="max-width:260px" />
      ${ansicht !== 'kanban' && html`<select value=${f.status} onChange=${set('status')} style="width:auto" aria-label="Status">
        <option value="">Alle Status</option>${STATUS.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select>`}
      <select value=${f.prio} onChange=${set('prio')} style="width:auto" aria-label="Priorität">
        <option value="">Alle Prioritäten</option>${PRIO.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select>
      <select value=${f.tag} onChange=${set('tag')} style="width:auto" aria-label="Tag">
        <option value="">Alle Tags</option>${tags.map((t) => html`<option value=${t}>${t}</option>`)}</select>
      <select value=${f.sort} onChange=${set('sort')} style="width:auto" aria-label="Sortierung">
        <option value="aktivitaet">Letzte Aktivität</option><option value="name">Name</option>
        <option value="fortschritt">Fortschritt</option><option value="prioritaet">Priorität</option></select>
      <label class="zeile klein muted"><input type="checkbox" checked=${f.archiv} onChange=${set('archiv')} /> Archivierte</label>
      <span class="muted klein" style="margin-left:auto">${liste.length} von ${alle.length}</span>
    </div>
    ${alle.length === 0 ? html`<div class="karte"><${Leer} icon="projekte">Noch keine Projekte. Lege eins mit <kbd>Strg</kbd> + <kbd>N</kbd> an oder lass Claude <code>node kz.js projekt neu "Name"</code> ausführen.</${Leer}></div>`
      : liste.length === 0 ? html`<div class="karte"><${Leer} icon="suche">Kein Projekt passt zu den Filtern.</${Leer}></div>`
      : ansicht === 'tabelle' ? html`<${Tabelle} liste=${liste} akt=${akt} tpp=${tpp} tok=${tok} />`
      : ansicht === 'kanban' ? html`<${Kanban} liste=${liste} akt=${akt} />`
      : html`<div class="projekt-karten">${liste.map((p) => html`<${Karte} p=${p} akt=${akt[p.id]} tokens=${tok && !tok.fehler ? tpp[p.id] || 0 : null} key=${p.id} />`)}</div>`}`;
}

function Karte({ p, akt, tokens, ziehbar }) {
  return html`<article class="karte projekt-karte" tabindex="0" draggable=${ziehbar}
    onDragStart=${ziehbar ? (e) => { e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'move'; } : undefined}
    onClick=${() => geh(`/projekte/${encodeURIComponent(p.id)}`)} onKeyDown=${(e) => e.key === 'Enter' && geh(`/projekte/${encodeURIComponent(p.id)}`)}>
    <div class="zeile" style="justify-content:space-between;flex-wrap:nowrap"><h3>${p.name}</h3>${!ziehbar && html`<${StatusAbzeichen} s=${p.status} />`}</div>
    <div class="naechster">${p.naechster || html`<span class="muted">Kein nächster Schritt eingetragen</span>`}</div>
    <div class="zeile" style="flex-wrap:nowrap"><div style="flex:1"><${Balken} wert=${p.fortschritt} farbe=${STATUS_FARBE[p.status]} /></div>
      <span class="num klein muted" style="width:40px">${p.fortschritt} %</span></div>
    <div class="zeile klein muted">
      <${PrioAbzeichen} p=${p.prioritaet} />
      ${(p.tags || []).slice(0, 3).map((t) => html`<span class="tag">${t}</span>`)}
      <span style="margin-left:auto" title=${datumZeit(akt)}>${relativ(akt)}</span>
    </div>
    ${!ziehbar && html`<div class="zeile klein muted">
      <span title="offene Aufgaben"><${Icon} n="checkKreis" g=${12} /> ${offen(p)} offen</span>
      ${tokens != null && html`<span title="Tokens gesamt"><${Icon} n="tokens" g=${12} /> ${kurz(tokens)}</span>`}
      ${p.ordner && html`<span style="margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:55%" title=${p.ordner}><${Icon} n="projekte" g=${12} /> ${p.ordner.split(/[\\/]/).pop()}</span>`}
    </div>`}
  </article>`;
}

function Tabelle({ liste, akt, tpp, tok }) {
  return html`<div class="karte" style="padding:0"><div class="tabelle-huelle" style="max-height:none"><table class="tabelle">
    <thead><tr><th>Name</th><th>Status</th><th class="num">Fortschritt</th><th>Nächster Schritt</th><th>Priorität</th><th>Tags</th>
      <th>Letzte Aktivität</th><th class="num">Offen</th><th class="num">Tokens</th><th>Ordner</th><th>Obsidian</th></tr></thead>
    <tbody>${liste.map((p) => html`<tr class="klickbar" key=${p.id} onClick=${() => geh(`/projekte/${encodeURIComponent(p.id)}`)}>
      <td style="font-weight:500">${p.name}</td><td><${StatusAbzeichen} s=${p.status} /></td>
      <td class="num">${p.fortschritt} %</td>
      <td style="max-width:320px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title=${p.naechster}>${p.naechster || '–'}</td>
      <td><${PrioAbzeichen} p=${p.prioritaet} /></td>
      <td>${(p.tags || []).map((t) => html`<span class="tag">${t}</span> `)}</td>
      <td class="num" title=${datumZeit(akt[p.id])}>${datum(akt[p.id])}</td>
      <td class="num">${offen(p)}</td>
      <td class="num">${tok && !tok.fehler ? zahl(tpp[p.id] || 0) : "–"}</td>
      <td class="mono klein muted" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title=${p.ordner || ''}>${p.ordner || '–'}</td>
      <td>${p.obsidian ? html`<a href="#" onClick=${(e) => { e.preventDefault(); e.stopPropagation(); oeffnen(p, 'obsidian'); }}>Notiz</a>` : '–'}</td>
    </tr>`)}</tbody></table></div></div>`;
}

function Kanban({ liste, akt }) {
  const [ueber, setUeber] = useState(null);
  const ablegen = (status) => (e) => {
    e.preventDefault();
    setUeber(null);
    const pid = e.dataTransfer.getData('text/plain');
    const p = liste.find((x) => x.id === pid);
    if (p && p.status !== status) aktion('projekt.update', { id: pid, status }).then(() => toast(`„${p.name}“ → ${STATUS.find((x) => x.id === status).name}`));
  };
  return html`<div class="kanban">${STATUS.map((st) => {
    const karten = liste.filter((p) => p.status === st.id);
    return html`<section class=${`spalte ${ueber === st.id ? 'drueber' : ''}`} aria-label=${st.name}
      onDragOver=${(e) => { e.preventDefault(); setUeber(st.id); }} onDragLeave=${() => setUeber(null)} onDrop=${ablegen(st.id)}>
      <h3><span class="ki-punkt" style=${{ '--f': st.farbe }}></span>${st.name}<span class="muted" style="margin-left:auto">${karten.length}</span></h3>
      ${karten.map((p) => html`<${Karte} p=${p} akt=${akt[p.id]} ziehbar=${true} key=${p.id} />`)}
      ${karten.length === 0 && html`<div class="klein muted" style="padding:16px 6px;text-align:center">Hierher ziehen</div>`}
    </section>`;
  })}</div>`;
}

export async function oeffnen(p, wie) {
  try { await api('/api/oeffnen', { body: { projekt: p.id, wie } }); } catch (e) { toast(e.message, { fehler: true }); }
}

// ---------- Detailseite ----------
export function ProjektDetail({ id }) {
  const s = useStore();
  const [reiter, setReiter] = useState(hole('reiter', 'aufgaben'));
  useEffect(() => merke('reiter', reiter), [reiter]);
  if (!s.geladen) return html`<div class="karte"><${Skeleton} zeilen=${8} /></div>`;
  const p = s.projekte.projekte.find((x) => x.id === id);
  if (!p) return html`<div class="karte"><${Leer} icon="suche">Projekt „${id}“ gibt es nicht (mehr). <a href="#/projekte">Zur Projektliste</a></${Leer}></div>`;
  const upd = (feld) => (wert) => aktion('projekt.update', { id: p.id, [feld]: wert });
  const akt = aktivitaeten(s)[p.id];
  const pcAus = s.bruecke && !s.bruecke.verbunden;

  return html`
    <div class="zeile"><a href="#/projekte" class="knopf klein"><${Icon} n="zurueck" /> Projekte</a>
      <span class="muted klein">Letzte Aktivität ${relativ(akt)} · angelegt ${datum(p.erstellt)}</span></div>
    <section class="karte">
      <div class="zeile" style="margin-bottom:12px;align-items:flex-start">
        <h2 style="font-size:20px;margin:0;flex:1;min-width:200px"><${Bearbeitbar} wert=${p.name} onSpeichern=${upd('name')} /></h2>
        <div class="zeile" title=${pcAus ? 'Der PC ist nicht verbunden (PC-Brücke läuft nicht)' : 'Öffnet am PC'}>
          ${pcAus && html`<span class="abzeichen" style="--f: var(--text-3)">PC aus</span>`}
          <button class="knopf klein" onClick=${() => oeffnen(p, 'ordner')} disabled=${!p.ordner || pcAus}><${Icon} n="ordner" /> Ordner</button>
          <button class="knopf klein" onClick=${() => oeffnen(p, 'vscode')} disabled=${!p.ordner || pcAus}><${Icon} n="code" /> VS Code</button>
          <button class="knopf klein" onClick=${() => oeffnen(p, 'terminal')} disabled=${!p.ordner || pcAus}><${Icon} n="terminal" /> Terminal</button>
          <button class="knopf klein" onClick=${() => oeffnen(p, 'claude')} disabled=${!p.ordner || pcAus} style=${{ color: 'var(--ki-claude)' }}><${Icon} n="funken" /> Claude Code hier</button>
          <button class="knopf klein" onClick=${() => oeffnen(p, 'obsidian')} disabled=${!p.obsidian || pcAus}><${Icon} n="notiz" /> Obsidian</button>
        </div>
      </div>
      <p style="margin:0 0 16px" class="muted"><${Bearbeitbar} wert=${p.beschreibung} onSpeichern=${upd('beschreibung')} platzhalter="Beschreibung hinzufügen" /></p>
      <div class="detail-kopf">
        <div><div class="feld-label">Status</div><${Bearbeitbar} wert=${p.status} optionen=${STATUS} onSpeichern=${upd('status')} anzeige=${(v) => html`<${StatusAbzeichen} s=${v} />`} /></div>
        <div><div class="feld-label">Priorität</div><${Bearbeitbar} wert=${p.prioritaet} optionen=${PRIO} onSpeichern=${upd('prioritaet')} anzeige=${(v) => html`<${PrioAbzeichen} p=${v} />`} /></div>
        <div><div class="feld-label">Fortschritt</div>
          <div class="zeile" style="flex-wrap:nowrap"><div style="flex:1"><${Balken} wert=${p.fortschritt} farbe=${STATUS_FARBE[p.status]} /></div>
          <${Bearbeitbar} wert=${p.fortschritt} typ="number" onSpeichern=${upd('fortschritt')} anzeige=${(v) => `${v} %`} /></div></div>
        <div><div class="feld-label">Tags</div><${Bearbeitbar} wert=${(p.tags || []).join(', ')} onSpeichern=${upd('tags')} platzhalter="keine" /></div>
        <div style="grid-column: span 2"><div class="feld-label">Nächster Schritt</div><${Bearbeitbar} wert=${p.naechster} onSpeichern=${upd('naechster')} platzhalter="Was kommt als Nächstes?" /></div>
        <div style="grid-column: span 2"><div class="feld-label">Ordner</div><span class="mono"><${Bearbeitbar} wert=${p.ordner} onSpeichern=${upd('ordner')} platzhalter="kein Ordner" /></span></div>
        <div style="grid-column: span 2"><div class="feld-label">Obsidian-Notiz (relativ zum Vault)</div><span class="mono"><${Bearbeitbar} wert=${p.obsidian} onSpeichern=${upd('obsidian')} platzhalter="keine Notiz" /></span></div>
        <div style="grid-column: span 2"><div class="feld-label">Dateien-Ordner im Drive (Reiter „Dateien“)</div><span class="mono"><${Bearbeitbar} wert=${p.dateien} onSpeichern=${upd('dateien')} platzhalter="z. B. Claude/3D-Druck/Projektname" /></span></div>
        <div><div class="feld-label">Archiv</div><label class="zeile klein"><input type="checkbox" checked=${p.archiviert} onChange=${(e) => upd('archiviert')(e.target.checked)} /> archiviert</label></div>
      </div>
    </section>
    <div class="reiter" role="tablist">
      ${[['aufgaben', `Aufgaben (${offen(p)} offen)`], ['dateien', 'Dateien'], ['notizen', 'Notizen'], ['verlauf', 'Verlauf'], ['tokens', 'Tokens'], ['git', 'Git']].map(([k, n]) =>
        html`<button role="tab" aria-selected=${reiter === k} class=${reiter === k ? 'aktiv' : ''} onClick=${() => setReiter(k)}>${n}</button>`)}
    </div>
    <section class="karte">
      ${reiter === 'aufgaben' && html`<${Aufgaben} p=${p} key=${p.id} />`}
      ${reiter === 'dateien' && html`<${ProjektDateien} p=${p} key=${p.id} />`}
      ${reiter === 'notizen' && html`<${Notizen} p=${p} key=${p.id} />`}
      ${reiter === 'verlauf' && html`<${ProjektVerlauf} p=${p} verlauf=${s.verlauf.eintraege} />`}
      ${reiter === 'tokens' && html`<${ProjektTokens} p=${p} />`}
      ${reiter === 'git' && html`<${Git} p=${p} />`}
    </section>`;
}

// Dateien zum Herunterladen: der Drive-Ordner des Projekts (Feld „dateien“), Unterordner zum Durchklicken
function ProjektDateien({ p }) {
  const [unter, setUnter] = useState('');
  const [d, setD] = useState(null);
  const pfad = [p.dateien, unter].filter(Boolean).join('/');
  useEffect(() => {
    if (!p.dateien) return;
    setD(null);
    api(`/api/dateien?pfad=${encodeURIComponent(pfad)}`).then(setD).catch((e) => setD({ fehler: e.message, eintraege: [] }));
  }, [pfad]);
  if (!p.dateien) return html`<${Leer} icon="ordner">Noch kein Dateien-Ordner. Oben bei „Dateien-Ordner im Drive“ eintragen, z. B. Claude/3D-Druck/${p.name}.</${Leer}>`;
  const teile = unter ? unter.split('/') : [];
  return html`<div class="karte-kopf"><h2>Dateien</h2><div class="rechts">
      <button class="knopf klein" onClick=${() => geh(`/dateien/${pfad.split('/').map(encodeURIComponent).join('/')}`)}><${Icon} n="ordner" /> In Dateien öffnen</button></div></div>
    <p class="muted klein mono" style="margin:0 0 8px">
      <a href="#" onClick=${(e) => { e.preventDefault(); setUnter(''); }}>${p.dateien}</a>${teile.map((t, i) => html` / <a href="#" onClick=${(e) => { e.preventDefault(); setUnter(teile.slice(0, i + 1).join('/')); }}>${t}</a>`)}</p>
    ${!d ? html`<${Skeleton} />` : d.fehler ? html`<p role="alert" class="lauf-fehler">${d.fehler}</p>`
      : !d.eintraege.length ? html`<${Leer} icon="ordner">Der Ordner ist leer.</${Leer}>`
      : html`<table class="tabelle"><tbody>${d.eintraege.map((e) => html`<tr key=${e.name}>
        <td>${e.ordner
          ? html`<a href="#" onClick=${(ev) => { ev.preventDefault(); setUnter([unter, e.name].filter(Boolean).join('/')); }}><${Icon} n="ordner" /> ${e.name}</a>`
          : html`<a href=${`/api/dateien/laden?pfad=${encodeURIComponent(`${pfad}/${e.name}`)}`} download=${e.name}>${e.name}</a>`}</td>
        <td class="num muted">${e.ordner ? '' : groesse(e.groesse)}</td>
        <td class="muted">${e.geaendert ? datumZeit(e.geaendert) : ''}</td></tr>`)}</tbody></table>`}`;
}

function Aufgaben({ p }) {
  const [text, setText] = useState('');
  const [wer, setWer] = useState('');
  const [faellig, setFaellig] = useState('');
  const [zeigeFertige, setZeige] = useState(true);
  const [zieh, setZieh] = useState(null);
  const neu = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    await aktion('aufgabe.neu', { projekt: p.id, text, wer_macht: wer || null, faellig: faellig || null });
    setText(''); setFaellig('');
  };
  const liste = (p.aufgaben || []).filter((a) => zeigeFertige || !a.fertig);
  const ablegen = (ziel) => {
    if (!zieh || zieh === ziel) return;
    const ids = (p.aufgaben || []).map((a) => a.id).filter((x) => x !== zieh);
    ids.splice(ids.indexOf(ziel), 0, zieh);
    aktion('aufgabe.sortieren', { projekt: p.id, ids });
  };
  const heute = tagKey();
  return html`
    <form class="zeile" onSubmit=${neu} style="margin-bottom:12px">
      <input class="wachsen" placeholder="Neue Aufgabe …" value=${text} onInput=${(e) => setText(e.target.value)} aria-label="Neue Aufgabe" />
      <select value=${wer} onChange=${(e) => setWer(e.target.value)} style="width:auto" aria-label="Wer macht es">
        <option value="">Wer?</option>${WER.map((w) => html`<option value=${w.id}>${w.name}</option>`)}</select>
      <input type="date" value=${faellig} onInput=${(e) => setFaellig(e.target.value)} style="width:auto" aria-label="Fällig am" />
      <button class="knopf primaer" type="submit"><${Icon} n="plus" /> Hinzufügen</button>
      <label class="zeile klein muted"><input type="checkbox" checked=${zeigeFertige} onChange=${(e) => setZeige(e.target.checked)} /> Erledigte zeigen</label>
    </form>
    ${liste.length === 0 ? html`<${Leer} icon="checkKreis">Keine Aufgaben. Oben eine eintragen.</${Leer}>` : liste.map((a) => html`
      <div key=${a.id} class=${`aufgabe ${a.fertig ? 'fertig' : ''} ${zieh === a.id ? 'ziehen' : ''}`} draggable="true"
        onDragStart=${() => setZieh(a.id)} onDragEnd=${() => setZieh(null)} onDragOver=${(e) => e.preventDefault()} onDrop=${() => ablegen(a.id)}>
        <span class="griff" title="Ziehen zum Umsortieren"><${Icon} n="griff" /></span>
        <input type="checkbox" checked=${a.fertig} onChange=${(e) => aktion('aufgabe.update', { id: a.id, fertig: e.target.checked })} aria-label="erledigt" />
        <span class="text"><${Bearbeitbar} wert=${a.text} onSpeichern=${(v) => aktion('aufgabe.update', { id: a.id, text: v })} /></span>
        ${a.faellig && html`<span class=${`klein num ${!a.fertig && a.faellig < heute ? 'fehler-text' : 'muted'}`} title="fällig">${datum(a.faellig)}</span>`}
        <select value=${a.wer || ''} onChange=${(e) => aktion('aufgabe.update', { id: a.id, wer_macht: e.target.value || null })}
          style=${{ width: 'auto', minHeight: '26px', padding: '2px 6px', color: a.wer ? farbe(kiFarbe(a.wer)) : undefined }} aria-label="Wer macht es">
          <option value="">–</option>${WER.map((w) => html`<option value=${w.id}>${w.name}</option>`)}</select>
        <input type="date" value=${a.faellig || ''} onChange=${(e) => aktion('aufgabe.update', { id: a.id, faellig: e.target.value || null })}
          style="width:auto;min-height:26px;padding:2px 6px" aria-label="Fällig am" />
        <button class="icon-knopf" title="Löschen" aria-label="Aufgabe löschen" onClick=${() => confirm(`Aufgabe „${a.text}“ löschen?`) && aktion('aufgabe.loeschen', { id: a.id })}><${Icon} n="loeschen" /></button>
      </div>`)}`;
}

function Notizen({ p }) {
  const [bearbeiten, setB] = useState(false);
  const [text, setText] = useState(p.notizen || '');
  useEffect(() => { if (!bearbeiten) setText(p.notizen || ''); }, [p.notizen]);
  const speichern = async () => { await aktion('projekt.update', { id: p.id, notizen: text }); setB(false); };
  return html`<div class="karte-kopf"><h2>Notizen (Markdown)</h2><div class="rechts">
      ${bearbeiten ? html`<button class="knopf klein" onClick=${() => { setText(p.notizen || ''); setB(false); }}>Abbrechen</button>
        <button class="knopf klein primaer" onClick=${speichern}>Speichern <kbd>Strg+Enter</kbd></button>`
      : html`<button class="knopf klein" onClick=${() => setB(true)}><${Icon} n="stift" /> Bearbeiten</button>`}</div></div>
    ${bearbeiten ? html`<textarea autofocus rows="16" value=${text} onInput=${(e) => setText(e.target.value)}
        onKeyDown=${(e) => { if (e.key === 'Enter' && e.ctrlKey) speichern(); if (e.key === 'Escape') setB(false); }} class="mono" />`
      : p.notizen ? html`<${Markdown} text=${p.notizen} />` : html`<${Leer} icon="notiz">Noch keine Notizen.</${Leer}>`}`;
}

function ProjektVerlauf({ p, verlauf }) {
  const l = verlauf.filter((v) => v.projekt === p.id).slice().reverse();
  if (!l.length) return html`<${Leer} icon="aktivitaet">Noch keine Änderungen an diesem Projekt.</${Leer}>`;
  return html`<ul class="zeitleiste">${l.map((v) => html`<li key=${v.id} style=${{ '--f': kiFarbe(v.wer) }}>
    <div>${v.text}</div><div class="klein muted">${werName(v.wer)} · ${datumZeit(v.zeit)}</div></li>`)}</ul>`;
}

// Token-Checks nach jeder Änderung (kz tokencheck): API-Kosten nach Listenpreis und Abo-Limits zum Zeitpunkt
const dollar = (x) => `$${(x || 0).toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const limitFarbe = (v) => (v >= 90 ? 'var(--danger)' : v >= 70 ? 'var(--warn)' : 'var(--ok)');
function TokenChecks({ p }) {
  const l = (p.tokenchecks || []).slice().reverse();
  if (!l.length) return html`<p class="klein muted" style="margin:0 0 16px">Noch keine Token-Checks. Claude trägt nach jeder Änderung einen ein: <code>node kz.js tokencheck ${p.id} "Was geändert"</code></p>`;
  const neu = l[0];
  const api = l.reduce((s, c) => s + (c.plusUsd || 0), 0);
  // „verbraucht“ = Summe der Zuwächse aller Checks im Projekt (ungefähr, das Limit gilt fürs ganze Konto)
  const summe = (f) => (l.some((c) => c[f] != null) ? l.reduce((s, c) => s + (c[f] || 0), 0) : null);
  const plus = (v) => (v == null ? '–' : `+${v} %`);
  const limit = (titel, wert, reset, letzter, gesamt) => html`<div class="kachel"><div class="titel">${titel}</div>
    ${wert == null ? html`<div class="wert muted">–</div>` : html`<div class="wert">${wert} %</div><${Balken} wert=${wert} farbe=${limitFarbe(wert)} />`}
    <div class="unter">Verbraucht: ${plus(letzter)} letzter Check · ca. ${plus(gesamt)} im Projekt</div>
    <div class="unter">${reset ? `Reset ${datumZeit(reset)}` : 'kein Reset bekannt'}</div></div>`;
  return html`<div class="kacheln" style="margin-bottom:16px">
      <div class="kachel"><div class="titel">API-Kosten im Projekt</div><div class="wert">${dollar(api)}</div><div class="unter">Summe aller Checks (Listenpreis)</div></div>
      <div class="kachel"><div class="titel">Letzter Check</div><div class="wert">${kurz(neu.tokens)}</div><div class="unter">${dollar(neu.usd)} Sitzung · ${relativ(neu.zeit)}</div></div>
      ${limit('5-Stunden-Limit', neu.limit5h, neu.reset5h, neu.plus5h, summe('plus5h'))}
      ${limit('Wochenlimit', neu.limitWoche, neu.resetWoche, neu.plusWoche, summe('plusWoche'))}
    </div>
    <div class="tabelle-huelle" style="margin-bottom:20px"><table class="tabelle">
      <thead><tr><th>Zeit</th><th>Änderung</th><th class="num">Tokens</th><th class="num">+ Tokens</th><th class="num">API</th><th class="num">+ API</th><th class="num">5 h</th><th class="num">+ 5 h</th><th class="num">Woche</th><th class="num">+ Woche</th></tr></thead>
      <tbody>${l.map((c) => html`<tr key=${c.id}>
        <td class="num" title=${c.sitzung || ''}>${datumZeit(c.zeit)}</td><td>${c.text || '–'}</td>
        <td class="num">${zahl(c.tokens)}</td><td class="num">${zahl(c.plusTokens)}</td>
        <td class="num">${dollar(c.usd)}</td><td class="num">${dollar(c.plusUsd)}</td>
        <td class="num">${c.limit5h == null ? '–' : `${c.limit5h} %`}</td><td class="num">${plus(c.plus5h)}</td>
        <td class="num">${c.limitWoche == null ? '–' : `${c.limitWoche} %`}</td><td class="num">${plus(c.plusWoche)}</td></tr>`)}</tbody>
    </table></div>`;
}

function ProjektTokens({ p }) {
  return html`<h2 class="klein muted" style="text-transform:uppercase;letter-spacing:.6px;margin-top:0">Token-Checks nach Änderungen</h2>
    <${TokenChecks} p=${p} />
    <h2 class="klein muted" style="text-transform:uppercase;letter-spacing:.6px">Tokens aus den Logs (Projektordner)</h2>
    <${ProjektLogTokens} p=${p} />`;
}

function ProjektLogTokens({ p }) {
  const t = useTokens();
  if (!t) return html`<${Skeleton} zeilen=${4} />`;
  const z = (t.zeilen || []).filter((r) => r[T.projekt] === p.id);
  if (!z.length) return html`<${Leer} icon="tokens">Keine Token-Daten für dieses Projekt.${!p.ordner ? ' Trag einen Ordner ein, dann werden Sessions aus diesem Ordner zugeordnet.' : ''}</${Leer}>`;
  const proKi = {};
  const tage = {};
  for (const r of z) {
    proKi[r[T.ki]] ||= { in: 0, out: 0, cw: 0, cr: 0, n: 0 };
    const k = proKi[r[T.ki]];
    k.in += r[T.in]; k.out += r[T.out]; k.cw += r[T.cw]; k.cr += r[T.cr]; k.n += r[T.n];
    tage[r[T.tag]] ||= {};
    tage[r[T.tag]][r[T.ki]] = (tage[r[T.tag]][r[T.ki]] || 0) + summe(r);
  }
  const labels = Object.keys(tage).sort().slice(-60);
  return html`<div class="raster raster-2">
    <table class="tabelle"><thead><tr><th>KI</th><th class="num">Input</th><th class="num">Output</th><th class="num">Cache schreiben</th><th class="num">Cache lesen</th><th class="num">Gesamt</th></tr></thead>
      <tbody>${Object.entries(proKi).map(([k, v]) => html`<tr><td><${WerPunkt} w=${k} /> ${werName(k)}</td>
        <td class="num">${zahl(v.in)}</td><td class="num">${zahl(v.out)}</td><td class="num">${zahl(v.cw)}</td><td class="num">${zahl(v.cr)}</td>
        <td class="num" style="font-weight:600">${zahl(v.in + v.out + v.cw + v.cr)}</td></tr>`)}</tbody></table>
    <${Diagramm} config=${{ type: 'bar', data: { labels: labels.map(datum), datasets: KIS.filter((k) => proKi[k.id]).map((k) => ({
      label: k.name, data: labels.map((l) => tage[l][k.id] || 0), backgroundColor: farbe(kiFarbe(k.id)), stack: 's' })) },
      options: { scales: { x: { stacked: true, ticks: { maxTicksLimit: 8 } }, y: { stacked: true, ticks: { callback: (v) => kurz(v) } } } } }} />
  </div>`;
}

function Git({ p }) {
  const [g, setG] = useState(undefined);
  useEffect(() => { setG(undefined); api(`/api/git/${encodeURIComponent(p.id)}`).then((r) => setG(r.git)).catch(() => setG(null)); }, [p.id, p.ordner]);
  if (g === undefined) return html`<${Skeleton} zeilen=${4} />`;
  if (!g) return html`<${Leer} icon="git">${p.ordner ? 'Kein Git-Repo in diesem Ordner.' : 'Kein Ordner eingetragen.'}</${Leer}>`;
  return html`<div class="kacheln" style="margin-bottom:16px">
      <div class="kachel"><div class="titel"><${Icon} n="git" g=${12} /> Branch</div><div class="wert mono" style="font-size:18px">${g.branch}</div></div>
      <div class="kachel"><div class="titel">Geänderte Dateien</div><div class="wert">${zahl(g.geaendert)}</div></div></div>
    <h2 class="klein muted" style="text-transform:uppercase;letter-spacing:.6px">Letzte Commits</h2>
    ${g.commits.length ? html`<ul class="liste">${g.commits.map((c) => html`<li><code class="muted">${c.hash}</code><span style="flex:1">${c.text}</span>
      <span class="zeit">${c.autor} · ${datumZeit(c.zeit)}</span></li>`)}</ul>` : html`<${Leer}>Noch keine Commits.</${Leer}>`}`;
}

// ---------- Neues Projekt ----------
export function NeuesProjekt({ onClose }) {
  const [f, setF] = useState({ name: '', beschreibung: '', ordner: '', status: 'idee', prioritaet: 'mittel', tags: '', obsidian: '', naechster: '' });
  const [obs, setObs] = useState(false);
  const [git, setGit] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const waehlen = async () => {
    try { const r = await api('/api/ordner-waehlen', { body: {} }); if (r.pfad) setF((x) => ({ ...x, ordner: r.pfad })); } catch (e) { toast(e.message, { fehler: true }); }
  };
  const speichern = async (e) => {
    e?.preventDefault();
    if (!f.name.trim()) return toast('Name fehlt', { fehler: true });
    setLaeuft(true);
    try {
      const r = await api('/api/projekt-anlegen', { body: { felder: { ...f, ordner: f.ordner || null, obsidian: f.obsidian || null }, obsidianAnlegen: obs, gitAnlegen: git } });
      for (const h of r.hinweise) toast(h);
      toast(`Projekt „${r.projekt.name}“ angelegt`);
      onClose();
      geh(`/projekte/${encodeURIComponent(r.projekt.id)}`);
    } catch (err) { toast(err.message, { fehler: true }); setLaeuft(false); }
  };
  return html`<${Dialog} titel="Neues Projekt" onClose=${onClose} fuss=${html`
      <button class="knopf" onClick=${onClose}>Abbrechen</button>
      <button class="knopf primaer" onClick=${speichern} disabled=${laeuft}><${Icon} n="check" /> Anlegen</button>`}>
    <form class="formular" onSubmit=${speichern}>
      <label class="feld breit">Name *<input autofocus value=${f.name} onInput=${set('name')} required /></label>
      <label class="feld breit">Beschreibung<textarea rows="2" value=${f.beschreibung} onInput=${set('beschreibung')} /></label>
      <label class="feld breit">Ordner
        <div class="zeile" style="flex-wrap:nowrap"><input class="mono" placeholder="C:\\Users\\Name\\Documents\\GitHub\\…" value=${f.ordner} onInput=${set('ordner')} />
        <button type="button" class="knopf" onClick=${waehlen}><${Icon} n="ordner" /> Auswählen</button></div></label>
      <label class="feld">Status<select value=${f.status} onChange=${set('status')}>${STATUS.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select></label>
      <label class="feld">Priorität<select value=${f.prioritaet} onChange=${set('prioritaet')}>${PRIO.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select></label>
      <label class="feld">Tags (mit Komma)<input value=${f.tags} onInput=${set('tags')} placeholder="web, node" /></label>
      <label class="feld">Obsidian-Notiz<input class="mono" value=${f.obsidian} onInput=${set('obsidian')} placeholder=${`Projekte/${f.name || 'Name'}.md`} /></label>
      <label class="feld breit">Nächster Schritt<input value=${f.naechster} onInput=${set('naechster')} /></label>
      <label class="zeile klein breit"><input type="checkbox" checked=${obs} onChange=${(e) => setObs(e.target.checked)} /> Obsidian-Notiz anlegen (falls es sie noch nicht gibt)</label>
      <label class="zeile klein breit"><input type="checkbox" checked=${git} onChange=${(e) => setGit(e.target.checked)} /> Git-Repo im Ordner anlegen (<code>git init -b main</code>)</label>
      <button type="submit" hidden></button>
    </form></${Dialog}>`;
}
