import { html, useEffect, useMemo, useState } from '/vendor/preact-htm.js';
import { api, datumZeit } from '../util.js';

// Wer deine Seiten öffnet (server/besucher.js): Weltkarte, Zahlen, Ranglisten und jeder Besucher mit seinem Weg.
const LISTEN = [['land', 'Länder'], ['ort', 'Städte'], ['pfad', 'Seiten'], ['von', 'Kommen von'], ['anbieter', 'Anbieter'], ['geraet', 'Geräte'], ['system', 'Systeme'], ['browser', 'Browser'], ['sprache', 'Sprachen']];
// Kartenausschnitte als SVG-viewBox: x = Länge, y = −Breite
const AUSSCHNITTE = { Welt: '-180 -84 360 144', Europa: '-12 -62 50 28', Deutschland: '5 -55.5 11 8.5' };
let namen;
try { namen = new Intl.DisplayNames(['de'], { type: 'region' }); } catch {}
const land = (k) => { try { return k && k !== 'ZZ' ? namen?.of(k) || k : 'Unbekannt'; } catch { return k; } };
const wo = (b) => [b.ort, land(b.land)].filter(Boolean).join(', ');

function Karte({ punkte, wahl, waehlen }) {
  const [umrisse, setUmrisse] = useState(''), [ausschnitt, setAusschnitt] = useState('Welt');
  useEffect(() => {
    fetch('/welt.json').then((r) => r.json()).then((g) => setUmrisse(g.features.flatMap((f) => f.geometry.coordinates)
      .map((ring) => 'M' + ring.map(([x, y]) => `${x.toFixed(2)},${(-y).toFixed(2)}`).join('L') + 'Z').join(''))).catch(() => {});
  }, []);
  const breite = Number(AUSSCHNITTE[ausschnitt].split(' ')[2]);
  return html`<div class="karte">
    <div class="karte-kopf"><h2>Weltkarte</h2><div class="rechts">${Object.keys(AUSSCHNITTE).map((n) => html`<button key=${n} class=${`knopf ${n === ausschnitt ? 'primaer' : ''}`} onClick=${() => setAusschnitt(n)}>${n}</button>`)}</div></div>
    <svg viewBox=${AUSSCHNITTE[ausschnitt]} style="width:100%;max-height:60vh;display:block" role="img" aria-label="Weltkarte der Besucher">
      <path d=${umrisse} fill="var(--bg-2)" stroke="var(--border-2)" stroke-width="1" vector-effect="non-scaling-stroke" />
      ${punkte.map((p) => html`<circle key=${`${p.lat},${p.lon}`} cx=${p.lon} cy=${-p.lat} r=${breite / 220 * Math.min(1 + Math.sqrt(p.personen) / 2, 4)}
        fill=${p.jetzt ? 'var(--accent)' : 'var(--text-2)'} stroke=${wahl === `${p.lat},${p.lon}` ? 'var(--warn)' : 'var(--card)'} stroke-width="2" vector-effect="non-scaling-stroke" style="cursor:pointer"
        onClick=${() => waehlen(wahl === `${p.lat},${p.lon}` ? '' : `${p.lat},${p.lon}`)}><title>${wo(p)}: ${p.personen} Personen${p.jetzt ? `, ${p.jetzt} gerade da` : ''}</title></circle>`)}
    </svg>
    <p><small>Orange: in den letzten 5 Minuten da. Der Ort ist aus der IP geschätzt und kann weit daneben liegen. Punkt anklicken zeigt nur diesen Ort.</small></p>
  </div>`;
}

const zeile = (name, wert) => wert && html`<tr><td>${name}</td><td style="overflow-wrap:anywhere">${wert}</td></tr>`;

function Einzeln({ b }) {
  return html`<details class="lauf-karte">
    <summary style="color:var(--text);cursor:pointer">${b.jetzt && html`<span class="abzeichen punkt" style="--f:var(--accent)">gerade da</span> `}${datumZeit(b.zeit)} · ${wo(b)} · ${b.bot ? 'Bot' : `${b.geraet}, ${b.system}, ${b.browser}`} · ${b.aufrufe} Aufrufe</summary>
    <table class="tabelle"><tbody>
      ${zeile('IP-Adresse', b.ip)}${zeile('Ort (geschätzt)', [b.ort, b.region, land(b.land)].filter(Boolean).join(', '))}${zeile('Anbieter', b.anbieter)}
      ${zeile('Gerät', b.geraet)}${zeile('System', `${b.system} ${b.systemVersion || ''}`)}${zeile('Browser', `${b.browser} ${b.version || ''}`)}
      ${zeile('Sprachen', b.sprachen)}${zeile('Kommt von', b.von)}${zeile('Verbindung', b.protokoll)}${zeile('Datenschutz-Signal', b.signale)}
      ${zeile('Erster Besuch', datumZeit(b.erste))}${zeile('Browser-Kennung', b.agent)}
    </tbody></table>
    <table class="tabelle"><tbody>${(b.weg || []).slice().reverse().map((w, i) => html`<tr key=${i}><td>${datumZeit(w.zeit)}</td><td>${w.seite}${w.pfad}</td></tr>`)}</tbody></table>
  </details>`;
}

export function Besucher() {
  const [d, setD] = useState(null), [fehler, setFehler] = useState(''), [seite, setSeite] = useState(''), [bots, setBots] = useState(false), [wahl, setWahl] = useState('');
  useEffect(() => {
    const laden = () => api(`/api/besucher?seite=${encodeURIComponent(seite)}&bots=${bots ? 1 : 0}`)
      .then((x) => { setD(x); setFehler(''); }).catch((e) => setFehler(e.message));
    laden();
    const t = setInterval(laden, 15000);
    return () => clearInterval(t);
  }, [seite, bots]);
  const liste = useMemo(() => (d?.besucher || []).filter((b) => !wahl || `${b.lat},${b.lon}` === wahl), [d, wahl]);
  const kachel = (titel, z) => html`<div class="kachel"><div class="titel">${titel}</div><div class="wert">${z.personen}</div><div class="unter">Personen · ${z.aufrufe} Aufrufe</div></div>`;
  return html`<section class="laeufe-seite">
    <p>Wer deine Seiten öffnet. „Personen“ ist geschätzt (gleiche IP und gleicher Browser zählen einmal). Alles wird nach 30 Tagen gelöscht.</p>
    <div class="zeile">
      <select value=${seite} onChange=${(e) => setSeite(e.target.value)} aria-label="Webseite" style="width:auto">
        <option value="">Alle Seiten</option>${d?.seiten.map((s) => html`<option value=${s} key=${s}>${s}</option>`)}
      </select>
      <label><input type="checkbox" checked=${bots} onChange=${(e) => setBots(e.target.checked)} /> Bots mitzählen</label>
    </div>
    ${fehler && html`<p role="alert" class="lauf-fehler">Nicht geladen: ${fehler}</p>`}
    ${!d && !fehler && html`<p role="status">Wird geladen …</p>`}
    ${d && html`<div class="raster" style="grid-template-columns:minmax(0,1fr)">
      <div class="kacheln"><div class="kachel"><div class="titel">Gerade da</div><div class="wert">${d.jetzt}</div><div class="unter">letzte 5 Minuten</div></div>${kachel('Heute', d.heute)}${kachel('7 Tage', d.woche)}${kachel('30 Tage', d.monat)}</div>
      <${Karte} punkte=${d.punkte} wahl=${wahl} waehlen=${setWahl} />
      <h2>Besucher ${wahl && html`<button class="knopf" onClick=${() => setWahl('')}>Alle Orte zeigen</button>`}</h2>
      ${!liste.length && html`<p>Noch keine Aufrufe erfasst.</p>`}
      <div class="lauf-liste">${liste.map((b) => html`<${Einzeln} key=${b.ip + b.agent} b=${b} />`)}</div>
      <div class="raster raster-3">${LISTEN.filter(([f]) => d.top[f]?.length).map(([f, titel]) => html`<div class="karte" key=${f}>
        <h2>${titel}</h2>
        <table class="tabelle"><tbody>${d.top[f].map((z) => html`<tr key=${z.name}><td>${f === 'land' ? land(z.name) : z.name}</td><td class="num">${z.n}</td></tr>`)}</tbody></table>
      </div>`)}</div>
      ${d.laender && d.staedte ? html`<p><small>Länder, Städte und Anbieter: <a href="https://db-ip.com" target="_blank" rel="noopener">IP Geolocation by DB-IP</a> (CC BY 4.0). Karte: Natural Earth.</small></p>`
        : html`<p class="lauf-fehler">Ortsdaten fehlen noch: auf dem Server scripts/geoip-laden.sh ausführen.</p>`}
    </div>`}
  </section>`;
}
