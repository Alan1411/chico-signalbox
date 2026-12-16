// Wiederverwendbare Bausteine
import { t } from './sprache.js';
import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import { Icon } from './icons.js';
import { STATUS, PRIO, werName, kiFarbe, cssVar } from './util.js';

export const StatusAbzeichen = ({ s }) => {
  const x = STATUS.find((q) => q.id === s) || { name: s || '–' };
  return html`<span class="abzeichen punkt" style=${{ '--f': x.farbe }}>${x.name}</span>`;
};
export const PrioAbzeichen = ({ p }) => {
  const x = PRIO.find((q) => q.id === p);
  return x ? html`<span class="abzeichen" style=${{ '--f': x.farbe }}>${x.name}</span>` : null;
};
export const WerAbzeichen = ({ w }) =>
  w ? html`<span class="abzeichen" style=${{ '--f': kiFarbe(w) }}>${werName(w)}</span>` : null;
export const WerPunkt = ({ w }) => html`<span class="ki-punkt" style=${{ '--f': kiFarbe(w) }} title=${werName(w)}></span>`;

export const Balken = ({ wert, farbe }) =>
  html`<div class="balken" role="progressbar" aria-valuenow=${wert} aria-valuemin="0" aria-valuemax="100">
    <div style=${{ width: `${Math.max(0, Math.min(100, wert || 0))}%`, background: farbe }}></div></div>`;

export const Leer = ({ icon = 'archiv', children }) =>
  html`<div class="leer"><${Icon} n=${icon} g=${28} /><div>${children}</div></div>`;

export const Fehler = ({ text }) =>
  text ? html`<div class="fehlerbox"><${Icon} n="warnung" /><div>${text}</div></div>` : null;

export const Skeleton = ({ zeilen = 3, hoehe = 14 }) =>
  html`<div style="display:grid;gap:10px">${Array.from({ length: zeilen }, (_, i) =>
    html`<div class="skeleton" style=${{ height: `${hoehe}px`, width: `${90 - (i % 3) * 15}%` }}></div>`)}</div>`;

export function Dialog({ titel, onClose, children, fuss, breit }) {
  useEffect(() => {
    const f = (e) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [onClose]);
  return html`<div class="schleier" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}>
    <div class="dialog" role="dialog" aria-modal="true" aria-label=${titel} style=${breit ? { width: 'min(860px, calc(100vw - 32px))' } : null}>
      <div class="dialog-kopf"><h2>${titel}</h2><button class="icon-knopf" aria-label="Schließen" onClick=${onClose}><${Icon} n="x" /></button></div>
      <div class="dialog-inhalt">${children}</div>
      ${fuss && html`<div class="dialog-fuss">${fuss}</div>`}
    </div></div>`;
}

// Text, der sich per Klick bearbeiten lässt (Enter speichert, Esc bricht ab)
export function Bearbeitbar({ wert, onSpeichern, platzhalter = 'leer – klicken zum Bearbeiten', mehrzeilig, typ = 'text', optionen, anzeige }) {
  const [an, setAn] = useState(false);
  const [v, setV] = useState(wert ?? '');
  useEffect(() => setV(wert ?? ''), [wert]);
  const fertig = () => { setAn(false); if (String(v) !== String(wert ?? '')) onSpeichern(v); };
  if (!an) {
    const leer = wert == null || wert === '' || (Array.isArray(wert) && !wert.length);
    return html`<span class=${`bearbeitbar ${leer ? 'leer-wert' : ''}`} tabindex="0" role="button"
      onClick=${() => setAn(true)} onKeyDown=${(e) => e.key === 'Enter' && setAn(true)}>${leer ? platzhalter : anzeige ? anzeige(wert) : String(wert)}</span>`;
  }
  const tasten = (e) => {
    if (e.key === 'Escape') { setV(wert ?? ''); setAn(false); }
    if (e.key === 'Enter' && (!mehrzeilig || e.ctrlKey)) { e.preventDefault(); fertig(); }
  };
  if (optionen) return html`<select autofocus value=${v} onChange=${(e) => { setAn(false); if (e.target.value !== wert) onSpeichern(e.target.value); }} onBlur=${() => setAn(false)}>
    ${optionen.map((o) => html`<option value=${o.id}>${o.name}</option>`)}</select>`;
  if (mehrzeilig) return html`<textarea autofocus rows="8" value=${v} onInput=${(e) => setV(e.target.value)} onBlur=${fertig} onKeyDown=${tasten} />`;
  return html`<input autofocus type=${typ} value=${v} onInput=${(e) => setV(e.target.value)} onBlur=${fertig} onKeyDown=${tasten} />`;
}

// Chart.js-Hülle. config wird bei Änderung neu gezeichnet.
let chartDefaults = false;
export function Diagramm({ config, klein, hoehe }) {
  const ref = useRef();
  useEffect(() => {
    const C = window.Chart;
    if (!C || !ref.current) return;
    if (!chartDefaults) {
      C.defaults.font.family = cssVar('--font');
      C.defaults.font.size = 12;
      C.defaults.plugins.legend.labels.boxWidth = 10;
      C.defaults.plugins.legend.labels.boxHeight = 10;
      C.defaults.maintainAspectRatio = false;
      // Säulen und Linien wachsen beim Öffnen gestaffelt von unten herauf, Säulen schießen dabei ein Stück über das Ziel und federn zurück
      const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
      C.defaults.animation.duration = ruhig ? 0 : 900;
      C.defaults.animation.easing = 'easeOutQuart';
      C.defaults.animation.delay = (c) => (c.type === 'data' && c.mode === 'default' && !ruhig ? Math.min(c.dataIndex * 18 + c.datasetIndex * 60, 700) : 0);
      if (C.overrides.bar) C.overrides.bar.animation = { easing: 'easeOutBack' };
      chartDefaults = true;
    }
    C.defaults.color = cssVar('--text-2');
    C.defaults.borderColor = cssVar('--border');
    // Beschriftungen im Canvas sieht die Übersetzung im DOM nicht
    const data = { ...config.data, labels: config.data.labels?.map(t), datasets: config.data.datasets.map((d) => ({ ...d, label: t(d.label) })) };
    const c = new C(ref.current, { ...config, data });
    return () => c.destroy();
  }, [JSON.stringify(config, (k, v) => (typeof v === 'function' ? String(v) : v))]);
  return html`<div class=${`chart-box ${klein ? 'klein' : ''}`} style=${hoehe ? { height: `${hoehe}px` } : null}><canvas ref=${ref}></canvas></div>`;
}
