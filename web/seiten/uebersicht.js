import { LOCALE } from '../sprache.js';
import { html, useMemo, useState } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import {
  useStore, useTokens, geh, relativ, datumZeit, zahl, kurz, prozent, werName, kiFarbe, farbe, KIS, T, summe, tagKey,
  verbrauch, limitWarnungen, datum, aktion,
} from '../util.js';
import { startseite, STANDARD, NAMEN, ausgeblendet, verschieben, spalteWechseln, ausblenden, einblenden } from '../startseite-modell.js';
import { Balken, Leer, Fehler, Skeleton, WerPunkt, StatusAbzeichen, Diagramm } from '../komponenten.js';
import { aktivitaeten } from './projekte.js';
import { EingangEingabe } from './eingang.js';

function Kachel({ titel, icon, wert, unter, klasse, laedt, href }) {
  const inhalt = html`<div class="titel"><${Icon} n=${icon} g=${13} /> ${titel}</div>
    ${laedt ? html`<div class="skeleton" style="height:28px;width:60%;margin:4px 0"></div>` : html`<div class="wert">${wert}</div>`}
    <div class="unter">${unter || ' '}</div>`;
  return href ? html`<a class=${`kachel ${klasse || ''}`} href=${href} style="color:inherit;text-decoration:none">${inhalt}</a>`
    : html`<div class=${`kachel ${klasse || ''}`}>${inhalt}</div>`;
}

export function Uebersicht() {
  const s = useStore();
  const t = useTokens();
  const akt = useMemo(() => aktivitaeten(s), [s.verlauf, s.projekte]);
  const [anpassen, setAnpassen] = useState(false);
  const lay = startseite(s.einstellungen?.startseite);
  if (!s.geladen) return html`<div class="kacheln">${[1, 2, 3, 4, 5, 6].map(() => html`<div class="kachel"><${Skeleton} zeilen=${2} /></div>`)}</div>`;

  const projekte = s.projekte.projekte.filter((p) => !p.archiviert);
  const offen = projekte.reduce((n, p) => n + (p.aufgaben || []).filter((a) => !a.fertig).length, 0);
  const aktiv = projekte.filter((p) => p.status === 'läuft').length;
  const neu = s.eingang.eintraege.filter((e) => e.status === 'neu').length;
  const tOk = t && !t.fehler;
  const mitTokens = !t?.aus;
  const v = tOk ? verbrauch(t) : null;
  const diff = v && v.vorwoche ? ((v.woche - v.vorwoche) / v.vorwoche) * 100 : null;
  const rtkHeute = t?.rtk?.find((r) => r.tag === tagKey())?.gespart || 0;
  const rtkGesamt = (t?.rtk || []).reduce((n, r) => n + r.gespart, 0);
  const warnungen = tOk ? limitWarnungen(t, s.einstellungen) : [];
  const gelb = warnungen.some((w) => !w.rot), rot = warnungen.some((w) => w.rot);

  const geradeDran = projekte.filter((p) => p.status !== 'fertig').sort((a, b) => String(akt[b.id]).localeCompare(String(akt[a.id]))).slice(0, 8); // so viele, wie in die Karte passen
  const letzte = s.verlauf.eintraege.slice(-40).reverse(); // so viele, wie in die Karte passen; der Rest wird abgeschnitten

  // Mini-Diagramm: letzte 7 Tage gestapelt nach KI
  const tage = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return tagKey(d); });
  const proTag = {};
  for (const z of t?.zeilen || []) if (z[T.tag] >= tage[0]) ((proTag[z[T.tag]] ||= {})[z[T.ki]] = (proTag[z[T.tag]]?.[z[T.ki]] || 0) + summe(z));

  // Bausteine der Startseite; welche erscheinen und wo, steht in der Einstellung `startseite` (startseite-modell.js)
  const kacheln = {
    'tokens-heute': mitTokens && html`<${Kachel} titel="Tokens heute" icon="tokens" laedt=${!t} wert=${tOk ? kurz(v.heute) : '–'} unter=${tOk ? `${zahl(v.heute)} Tokens` : t?.fehler ? 'keine Daten' : ''}
      klasse=${rot ? 'rot' : gelb ? 'warn' : ''} href="#/tokens" />`,
    'tokens-woche': mitTokens && html`<${Kachel} titel="Tokens diese Woche" icon="aktivitaet" laedt=${!t} wert=${tOk ? kurz(v.woche) : '–'} href="#/tokens"
      unter=${diff == null ? 'kein Vergleich zur Vorwoche' : html`<span class=${diff > 0 ? 'minus' : 'plus'}>${diff > 0 ? '+' : ''}${prozent(diff)}</span> zur Vorwoche`} />`,
    aufgaben: html`<${Kachel} titel="Offene Aufgaben" icon="checkKreis" wert=${zahl(offen)} unter=${`in ${projekte.filter((p) => (p.aufgaben || []).some((a) => !a.fertig)).length} Projekten`} href="#/projekte" />`,
    projekte: html`<${Kachel} titel="Aktive Projekte" icon="projekte" wert=${zahl(aktiv)} unter=${`${projekte.length} insgesamt`} href="#/projekte" />`,
    eingang: html`<${Kachel} titel="Neu im Eingang" icon="eingang" wert=${zahl(neu)} unter=${neu ? 'noch nicht von Claude gelesen' : 'alles gelesen'} klasse=${neu ? 'warn' : ''} href="#/eingang" />`,
    rtk: mitTokens && html`<${Kachel} titel="Von rtk gespart" icon="blitz" laedt=${!t} wert=${t?.quellen?.rtk?.ok ? kurz(rtkGesamt) : '–'}
      unter=${t?.quellen?.rtk?.ok ? `heute ${zahl(rtkHeute)}` : t?.quellen?.rtk?.fehler || ''} href="#/tokens" />`,
  };
  const karten = {
    gerade: html`<section class="karte ue-fuellt">
      <div class="karte-kopf"><h2>Gerade dran</h2><a class="rechts klein" href="#/projekte">Alle Projekte</a></div>
      ${geradeDran.length === 0 ? html`<${Leer} icon="projekte">Noch keine aktiven Projekte.</${Leer}>`
        : html`<div class="ue-liste">${geradeDran.map((p) => html`<div class="ue-projekt" onClick=${() => geh(`/projekte/${encodeURIComponent(p.id)}`)}>
          <div class="zeile" style="justify-content:space-between"><strong>${p.name}</strong>
            <span class="zeile klein muted"><${StatusAbzeichen} s=${p.status} /> ${relativ(akt[p.id])}</span></div>
          <div class="muted klein ue-naechster">${p.naechster || 'Kein nächster Schritt eingetragen'}</div>
          <div class="zeile" style="flex-wrap:nowrap"><div style="flex:1"><${Balken} wert=${p.fortschritt} /></div><span class="num klein muted" style="width:40px">${p.fortschritt} %</span></div>
        </div>`)}</div>`}
    </section>`,
    eingabe: html`<section class="karte">
      <div class="karte-kopf"><h2>Was soll Claude machen?</h2><a class="rechts klein" href="#/eingang">Zum Eingang</a></div>
      <${EingangEingabe} gross=${false} platzhalter="Kurz reinschreiben, Enter speichert …" />
    </section>`,
    tokens7: mitTokens && html`<section class="karte">
      <div class="karte-kopf"><h2>Tokens, letzte 7 Tage</h2><a class="rechts klein" href="#/tokens">Details</a></div>
      ${!t ? html`<${Skeleton} zeilen=${5} />` : !tOk ? html`<${Leer} icon="tokens">Keine Token-Daten.</${Leer}>`
        : html`<${Diagramm} hoehe=${170} config=${{ type: 'bar', data: { labels: tage.map((d) => datum(d).slice(0, 6)),
            datasets: KIS.map((k) => ({ label: k.name, data: tage.map((d) => proTag[d]?.[k.id] || 0), backgroundColor: farbe(kiFarbe(k.id)), borderRadius: 3, stack: 's' })) },
            options: { plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y.toLocaleString(LOCALE)}` } } },
              scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: { callback: (x) => kurz(x) } } } } }} />`}
    </section>`,
    aenderungen: html`<section class="karte ue-fuellt">
      <div class="karte-kopf"><h2>Letzte Änderungen</h2></div>
      ${letzte.length === 0 ? html`<${Leer} icon="aktivitaet">Noch keine Änderungen.</${Leer}>`
        : html`<ul class="ue-aenderungen ue-liste">${letzte.map((e) => html`<li key=${e.id}>
          <span class="zeit" title=${datumZeit(e.zeit)}>${relativ(e.zeit)}</span><${WerPunkt} w=${e.wer} />
          <span class="ue-text" title=${e.text}>${e.text}</span>
          <span class="klein muted ue-wer">${e.projekt ? html`<a href=${`#/projekte/${encodeURIComponent(e.projekt)}`}>${s.projekte.projekte.find((p) => p.id === e.projekt)?.name || e.projekt}</a>` : werName(e.wer)}</span></li>`)}</ul>`}
    </section>`,
  };
  const FUELLT = ['gerade', 'aenderungen'];

  // Im Anpassen-Modus bekommt jeder Baustein eine Leiste: verschieben, Spalte wechseln, ausblenden
  const speichern = (neu) => aktion('einstellungen.update', { patch: { startseite: neu } });
  const block = (id, inhalt, quer) => {
    if (!anpassen) return inhalt;
    const liste = quer ? lay.kacheln : lay.links.includes(id) ? lay.links : lay.rechts;
    const i = liste.indexOf(id);
    return html`<div class=${`ue-block${FUELLT.includes(id) ? ' ue-fuellt' : ''}`} key=${id} data-id=${id}>
      <div class="ue-werkzeug" role="group" aria-label=${`${NAMEN[id]} anordnen`}>
        <button class="knopf klein" title=${quer ? 'Nach links' : 'Nach oben'} disabled=${i === 0} onClick=${() => speichern(verschieben(lay, id, -1))}>${quer ? '←' : '↑'}</button>
        <button class="knopf klein" title=${quer ? 'Nach rechts' : 'Nach unten'} disabled=${i === liste.length - 1} onClick=${() => speichern(verschieben(lay, id, 1))}>${quer ? '→' : '↓'}</button>
        ${!quer && html`<button class="knopf klein" title="In die andere Spalte" onClick=${() => speichern(spalteWechseln(lay, id))}>${lay.links.includes(id) ? 'Spalte →' : '← Spalte'}</button>`}
        <button class="knopf klein" title="Ausblenden" aria-label=${`${NAMEN[id]} ausblenden`} onClick=${() => speichern(ausblenden(lay, id))}><${Icon} n="x" g=${12} /></button>
      </div>
      ${inhalt || html`<div class="kachel muted klein">${NAMEN[id]} (Tokens sind ausgeschaltet)</div>`}
    </div>`;
  };
  const spalte = (ids) => ids.filter((id) => anpassen || karten[id]).map((id) => block(id, karten[id], false));
  const links = spalte(lay.links), rechts = spalte(lay.rechts);
  const kachelReihe = lay.kacheln.filter((id) => anpassen || kacheln[id]).map((id) => block(id, kacheln[id], true));
  const versteckt = ausgeblendet(lay);

  // Die Übersicht passt ohne Scrollen ins Fenster: Anzeigezellen oben, darunter zwei Spalten; „Letzte Änderungen“ füllt den Rest
  return html`<div class=${`ue${anpassen ? ' ue-anpassen' : ''}`}>
    ${['projekte', 'eingang', 'verlauf', 'einstellungen'].map((n) => html`<${Fehler} text=${s.fehler[n]} />`)}
    ${t?.fehler && html`<${Fehler} text=${t.fehler} />`}
    ${warnungen.map((w) => html`<div class=${w.rot ? 'fehlerbox' : 'hinweisbox'}><${Icon} n="warnung" />
      <span><strong>${werName(w.ki)}:</strong> ${w.name} zu ${prozent(w.anteil * 100)} erreicht (${zahl(w.wert)} von ${zahl(w.limit)} Tokens)</span></div>`)}
    ${anpassen ? html`<div class="ue-leiste karte">
        <strong>Startseite anpassen</strong>
        <span class="muted klein">Pfeile verschieben, × blendet aus. Wird sofort gespeichert.</span>
        ${versteckt.length > 0 && html`<span class="ue-versteckt">${versteckt.map((id) => html`<button class="knopf klein" key=${id} onClick=${() => speichern(einblenden(lay, id))}><${Icon} n="plus" g=${12} /> ${NAMEN[id]}</button>`)}</span>`}
        <span class="rechts zeile">
          <button class="knopf klein" onClick=${() => speichern(structuredClone(STANDARD))}>Zurücksetzen</button>
          <button class="knopf primaer klein" onClick=${() => setAnpassen(false)}>Fertig</button>
        </span>
      </div>` : null}
    ${kachelReihe.length > 0 && html`<div class="kacheln">${kachelReihe}</div>`}

    ${(links.length > 0 || rechts.length > 0) && html`<div class=${`ue-haupt${!links.length || !rechts.length ? ' ue-eine' : ''}`}>
      ${links.length > 0 && html`<div class="ue-spalte">${links}</div>`}
      ${rechts.length > 0 && html`<div class="ue-spalte">${rechts}</div>`}
    </div>`}
    ${!anpassen && !kachelReihe.length && !links.length && !rechts.length && html`<${Leer} icon="uebersicht">Alles ausgeblendet. Über „Startseite anpassen“ holst du Bausteine zurück.</${Leer}>`}
    ${!anpassen && html`<div class="ue-fuss"><button class="knopf klein" onClick=${() => setAnpassen(true)} title="Bausteine ein- und ausblenden und verschieben"><${Icon} n="stift" g=${13} /> Startseite anpassen</button></div>`}
  </div>`;
}
