import { LOCALE } from '../sprache.js';
import { html, useMemo, useState } from '/vendor/preact-htm.js';
import { Icon } from '../icons.js';
import {
  useStore, useTokens, relativ, datumZeit, zahl, kurz, euro, prozent, werName, KIS, T, summe, kosten, tagKey,
  verbrauch, limitWarnungen, datum, projektName, aktion,
} from '../util.js';
import { startseite, STANDARD, BREIT, NAMEN, ausgeblendet, reihe, verschieben, ausblenden, einblenden } from '../startseite-modell.js';
import { Leer, Fehler, Skeleton, WerPunkt, StatusAbzeichen } from '../komponenten.js';
import { aktivitaeten } from './projekte.js';
import { EingangEingabe } from './eingang.js';

function Kachel({ titel, icon, wert, unter, klasse, laedt, href }) {
  const inhalt = html`<div class="titel"><${Icon} n=${icon} g=${13} /> ${titel}</div>
    ${laedt ? html`<div class="skeleton" style="height:28px;width:60%;margin:4px 0"></div>` : html`<div class="wert">${wert}</div>`}
    <div class="unter">${unter || ' '}</div>`;
  return href ? html`<a class=${`kachel ${klasse || ''}`} href=${href} style="color:inherit;text-decoration:none">${inhalt}</a>`
    : html`<div class=${`kachel ${klasse || ''}`}>${inhalt}</div>`;
}

const ZEIT = [['1', 'Heute'], ['7', 'Woche'], ['30', 'Monat'], ['9999', 'Alles']];
const vorTagen = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d; };

// Lampenfeld: jede Lampe steht für gleich viele Tokens, Farbe = KI, Gruppe = Projekt
function Feld({ zeilen, einst }) {
  const von = {}, nach = {};
  for (const z of zeilen) { const n = summe(z), k = z[T.ki], p = z[T.projekt]; (von[k] ||= { n: 0, eur: 0 }).n += n; von[k].eur += kosten(z, einst) || 0; (nach[p] ||= { n: 0, ki: {} }).n += n; nach[p].ki[k] = (nach[p].ki[k] || 0) + n; }
  const ges = Object.values(von).reduce((a, k) => a + k.n, 0) || 1, roh = ges / 200, zehn = 10 ** Math.floor(Math.log10(roh)), eins = [1, 2, 5, 10].map((x) => x * zehn).find((x) => x >= roh);
  return html`<div class="lp-reihe"><div class="lp-feld">${Object.entries(nach).sort((a, b) => b[1].n - a[1].n).slice(0, 5).map(([p, e]) => html`<a href=${`#/projekte/${encodeURIComponent(p)}`} key=${p}>
      <div class="lp-gruppe" role="img" aria-label=${`${projektName(p)}: ${kurz(e.n)} Tokens`}>${KIS.filter((k) => e.ki[k.id]).flatMap((k) => Array.from({ length: Math.max(1, Math.round(e.ki[k.id] / eins)) }, () => html`<i style=${{ background: `var(--ki-${k.id})` }} title=${`${k.name}: ${kurz(e.ki[k.id])}`}></i>`))}</div>
      <strong>${projektName(p)}</strong><span>${kurz(e.n)}</span></a>`)}</div>
    <div class="lp-legende">${KIS.filter((k) => von[k.id]).map((k) => html`<span><i style=${{ background: `var(--ki-${k.id})` }}></i><b>${k.name}</b> ${kurz(von[k.id].n)}, ${euro(von[k.id].eur)}</span>`)}<span class="lp-eins">${`1 Lampe = ${kurz(eins)} Tokens`}</span></div></div>`;
}

// Projekt: zehn Lampen, jede steht für 10 Prozent; die angefangene leuchtet halb
function Projekt({ p }) {
  const f = Math.min(100, p.fortschritt || 0), offen = (p.aufgaben || []).filter((a) => !a.fertig).length;
  return html`<a class="lp-projekt" href=${`#/projekte/${encodeURIComponent(p.id)}`}><div><strong>${p.name}</strong><span>${p.naechster || 'Kein nächster Schritt eingetragen'}</span></div>
    <div class="lp-zehn" role="img" aria-label=${`${f} Prozent`} style=${{ '--f': `var(--st-${{ läuft: 'laeuft', pausiert: 'pausiert', wartet: 'wartet', fertig: 'fertig' }[p.status] || 'idee'})` }}>${Array.from({ length: 10 }, (_, i) => html`<i style=${{ '--an': `${Math.max(0, Math.min(1, f / 10 - i)) * 100}%` }}></i>`)}</div>
    <b>${f} %</b><${StatusAbzeichen} s=${p.status} /><small>${offen ? `${offen} ${offen === 1 ? 'Aufgabe' : 'Aufgaben'} offen` : ''}</small></a>`;
}

function Lampen({ zeilen }) {
  const tage = Array.from({ length: 10 }, (_, i) => vorTagen(9 - i)), w = {};
  for (const z of zeilen) w[`${z[T.tag]}|${z[T.stunde]}`] = (w[`${z[T.tag]}|${z[T.stunde]}`] || 0) + summe(z);
  const max = Math.max(1, ...tage.flatMap((t) => Array.from({ length: 24 }, (_, h) => w[`${tagKey(t)}|${h}`] || 0)));
  return html`<div class="gp-lampen">${tage.map((t, i) => html`<span class=${i === 9 ? 'heute' : ''}>${i === 9 ? 'Heute' : `${t.toLocaleDateString(LOCALE, { weekday: 'short' })} ${t.getDate()}.`}</span>${Array.from({ length: 24 }, (_, h) => { const n = w[`${tagKey(t)}|${h}`] || 0; return html`<i title=${`${datum(tagKey(t))}, ${h} Uhr: ${kurz(n)} Tokens`} style=${{ '--g': n ? 0.34 + 0.66 * Math.sqrt(n / max) : 0.16 }} class=${n ? 'an' : ''}></i>`; })}`)}
    <span></span>${Array.from({ length: 24 }, (_, h) => html`<small>${h % 6 ? '' : h}</small>`)}</div>`;
}

// Große Zahl, Zeitraum und Lampenfeld
function TokenKarte({ t, einst }) {
  const [zeit, setZeit] = useState('7');
  const wahl = useMemo(() => { const ab = tagKey(vorTagen(Number(zeit) - 1)); return t.zeilen.filter((z) => z[T.tag] >= ab); }, [t, zeit]);
  const eur = wahl.reduce((n, z) => n + (kosten(z, einst) || 0), 0);
  return html`<div class="gp-kopf"><a class="gp-zahl" href="#/tokens">${kurz(wahl.reduce((n, z) => n + summe(z), 0))}</a>
      <p><span>Tokens sind in deine Projekte geflossen.</span>${eur > 0 && html` <span>${`Das wären ${euro(eur)} nach Listenpreis.`}</span>`}</p>
      <div class="gp-zeit" role="group" aria-label="Zeitraum">${ZEIT.map(([k, n]) => html`<button key=${k} aria-pressed=${zeit === k} onClick=${() => setZeit(k)}>${n}</button>`)}</div></div>
    ${wahl.length ? html`<${Feld} zeilen=${wahl} einst=${einst} />` : html`<p class="muted">In diesem Zeitraum leuchtet noch nichts.</p>`}`;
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
  const ohneTokens = !t ? html`<${Skeleton} zeilen=${4} />` : !tOk ? html`<${Leer} icon="tokens">Keine Token-Daten.</${Leer}>` : null;
  const karten = {
    eingabe: html`<section class="karte gp-eingabe"><${EingangEingabe} gross=${false} platzhalter="Was soll Claude machen?" /></section>`,
    tokens7: mitTokens && html`<section class="karte gp-breit">${ohneTokens || html`<${TokenKarte} t=${t} einst=${s.einstellungen} />`}</section>`,
    gerade: html`<section class="karte">
      <div class="karte-kopf"><h2>Gerade dran</h2><a class="rechts klein" href="#/projekte">Alle Projekte</a></div>
      ${geradeDran.length === 0 ? html`<${Leer} icon="projekte">Noch keine aktiven Projekte.</${Leer}>`
        : html`<div class="gp-liste">${geradeDran.map((p) => html`<${Projekt} p=${p} key=${p.id} />`)}</div>`}
    </section>`,
    stunden: mitTokens && html`<section class="karte">
      <div class="karte-kopf"><h2>Wann gearbeitet wurde</h2></div>${ohneTokens || html`<${Lampen} zeilen=${t.zeilen} />`}
    </section>`,
    aenderungen: html`<section class="karte">
      <div class="karte-kopf"><h2>Letzte Änderungen</h2></div>
      ${letzte.length === 0 ? html`<${Leer} icon="aktivitaet">Noch keine Änderungen.</${Leer}>`
        : html`<ul class="ue-aenderungen">${letzte.map((e) => html`<li key=${e.id}>
          <span class="zeit" title=${datumZeit(e.zeit)}>${relativ(e.zeit)}</span><${WerPunkt} w=${e.wer} />
          <span class="ue-text" title=${e.text}>${e.text}</span>
          <span class="klein muted ue-wer">${e.projekt ? html`<a href=${`#/projekte/${encodeURIComponent(e.projekt)}`}>${projektName(e.projekt)}</a>` : werName(e.wer)}</span></li>`)}</ul>`}
    </section>`,
  };

  // Im Anpassen-Modus bekommt jeder Baustein eine Leiste: verschieben, ausblenden
  const speichern = (neu) => aktion('einstellungen.update', { patch: { startseite: neu } });
  const block = (id, inhalt, quer) => {
    if (!anpassen) return inhalt;
    const liste = reihe(lay, id);
    const i = liste.indexOf(id);
    return html`<div class="ue-block" key=${id} data-id=${id}>
      <div class="ue-werkzeug" role="group" aria-label=${`${NAMEN[id]} anordnen`}>
        <button class="knopf klein" title=${quer ? 'Nach links' : 'Nach oben'} disabled=${i === 0} onClick=${() => speichern(verschieben(lay, id, -1))}>${quer ? '←' : '↑'}</button>
        <button class="knopf klein" title=${quer ? 'Nach rechts' : 'Nach unten'} disabled=${i === liste.length - 1} onClick=${() => speichern(verschieben(lay, id, 1))}>${quer ? '→' : '↓'}</button>
        <button class="knopf klein" title="Ausblenden" aria-label=${`${NAMEN[id]} ausblenden`} onClick=${() => speichern(ausblenden(lay, id))}><${Icon} n="x" g=${12} /></button>
      </div>
      ${inhalt || html`<div class="kachel muted klein">${NAMEN[id]} (Tokens sind ausgeschaltet)</div>`}
    </div>`;
  };
  const alle = [...lay.links, ...lay.rechts].filter((id) => anpassen || karten[id]);
  const breit = alle.filter((id) => BREIT.includes(id)).map((id) => block(id, karten[id], false));
  const unten = alle.filter((id) => !BREIT.includes(id)).map((id) => block(id, karten[id], true));
  const kachelReihe = lay.kacheln.filter((id) => anpassen || kacheln[id]).map((id) => block(id, kacheln[id], true));
  const versteckt = ausgeblendet(lay);

  // Die Übersicht passt ohne Scrollen ins Fenster (lampen.css): breite Karten oben, darunter die übrigen nebeneinander; sie füllen den Rest und zeigen nur ganze Zeilen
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

    ${breit}
    ${unten.length > 0 && html`<div class="gp-unten">${unten}</div>`}
    ${!anpassen && !kachelReihe.length && !alle.length && html`<${Leer} icon="uebersicht">Alles ausgeblendet. Über „Startseite anpassen“ holst du Bausteine zurück.</${Leer}>`}
    ${!anpassen && html`<div class="ue-fuss"><button class="knopf klein" onClick=${() => setAnpassen(true)} title="Bausteine ein- und ausblenden und verschieben"><${Icon} n="stift" g=${13} /> Startseite anpassen</button></div>`}
  </div>`;
}
