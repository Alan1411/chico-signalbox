// Strg+K: Suche über alles + Befehle
import { html, useState, useMemo, useEffect, useRef } from '/vendor/preact-htm.js';
import { Icon } from './icons.js';
import { S, geh, kopieren, aktion } from './util.js';

function eintraege(seiten, oeffne) {
  const r = [];
  r.push({ titel: 'Neues Projekt', art: 'Befehl', icon: 'plus', los: () => oeffne('neuesProjekt'), halten: true });
  r.push({ titel: 'Zum Eingang', art: 'Befehl', icon: 'eingang', los: () => geh('/eingang') });
  r.push({ titel: 'Tastenkürzel anzeigen', art: 'Befehl', icon: 'tastatur', los: () => oeffne('kuerzel'), halten: true });
  r.push({ titel: 'Hell/Dunkel umschalten', art: 'Befehl', icon: 'mond', los: () => aktion('einstellungen.update', { patch: { theme: S.einstellungen?.theme === 'hell' ? 'dunkel' : 'hell' } }) });
  for (const x of seiten) r.push({ titel: `Gehe zu: ${x.name}`, art: 'Seite', icon: x.icon, los: () => geh(x.pfad) });
  for (const p of S.projekte?.projekte || []) {
    r.push({ titel: p.name, unter: [p.naechster, ...(p.tags || [])].filter(Boolean).join(' · '), art: 'Projekt', icon: 'projekte', los: () => geh(`/projekte/${encodeURIComponent(p.id)}`) });
    for (const a of p.aufgaben || []) r.push({ titel: a.text, unter: p.name, art: a.fertig ? 'Aufgabe (erledigt)' : 'Aufgabe', icon: 'checkKreis', los: () => geh(`/projekte/${encodeURIComponent(p.id)}`) });
  }
  for (const e of S.eingang?.eintraege || []) r.push({ titel: e.text.split('\n')[0], art: 'Eingang', icon: 'eingang', los: () => geh('/eingang') });
  for (const s of S.ablage?.eintraege || []) r.push({ titel: s.titel, unter: s.inhalt.slice(0, 80), art: 'Ablage', icon: 'archiv', los: () => kopieren(s.inhalt) });
  for (const z of S.zwischenablage?.eintraege || []) if (z.inhalt) r.push({ titel: z.inhalt.slice(0, 100), art: 'Zwischenablage', icon: 'zwischenablage', los: () => kopieren(z.inhalt) });
  return r;
}

export function Palette({ onClose, seiten, oeffne }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const liste = useRef();
  const alle = useMemo(() => eintraege(seiten, oeffne), []);
  const treffer = useMemo(() => {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean);
    const f = w.length ? alle.filter((e) => w.every((x) => `${e.titel} ${e.unter || ''} ${e.art}`.toLowerCase().includes(x))) : alle.filter((e) => e.art !== 'Aufgabe (erledigt)' && e.art !== 'Zwischenablage');
    return f.slice(0, 60);
  }, [q]);
  useEffect(() => setSel(0), [q]);
  useEffect(() => liste.current?.children[sel]?.scrollIntoView({ block: 'nearest' }), [sel]);
  const los = (e) => { if (!e) return; if (!e.halten) onClose(); e.los(); };
  const tasten = (ev) => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); setSel((s) => Math.min(s + 1, treffer.length - 1)); }
    if (ev.key === 'ArrowUp') { ev.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    if (ev.key === 'Enter') { ev.preventDefault(); los(treffer[sel]); }
    if (ev.key === 'Escape') onClose();
  };
  return html`<div class="schleier" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}>
    <div class="dialog palette" role="dialog" aria-modal="true" aria-label="Suche und Befehle">
      <input autofocus placeholder="Projekte, Aufgaben, Eingang, Ablage, Zwischenablage oder Befehl …" value=${q}
        onInput=${(e) => setQ(e.target.value)} onKeyDown=${tasten} aria-label="Suchbegriff" />
      <ul ref=${liste} role="listbox">
        ${treffer.length === 0 && html`<li class="muted">Nichts gefunden.</li>`}
        ${treffer.map((e, i) => html`<li role="option" aria-selected=${i === sel} class=${i === sel ? 'sel' : ''}
          onMouseMove=${() => setSel(i)} onClick=${() => los(e)}>
          <${Icon} n=${e.icon} />
          <div style="min-width:0"><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${e.titel}</div>
            ${e.unter && html`<div class="klein muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${e.unter}</div>`}</div>
          <span class="art">${e.art}</span></li>`)}
      </ul>
    </div></div>`;
}
