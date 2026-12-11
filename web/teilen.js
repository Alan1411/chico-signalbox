// Seite für Freigabe-Links (/t/<Token>): zeigt, was geteilt wurde, und bietet jede Datei im Original zum Herunterladen an.
// Alles läuft über textContent: Dateinamen aus dem Drive werden nie als HTML gelesen.
const token = location.pathname.split('/')[2];
const wurzel = document.getElementById('inhalt');
if (matchMedia('(prefers-color-scheme: light)').matches) document.documentElement.dataset.theme = 'hell';

const el = (tag, attr = {}, ...kinder) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr)) k === 'text' ? (e.textContent = v) : e.setAttribute(k, v);
  e.append(...kinder);
  return e;
};
const groesse = (n) => {
  if (n == null || n < 0) return '';
  if (n < 1024) return `${n} B`;
  const f = (x) => x.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  if (n < 1024 ** 2) return `${f(n / 1024)} KB`;
  return n < 1024 ** 3 ? `${f(n / 1024 ** 2)} MB` : `${f(n / 1024 ** 3)} GB`;
};
const ANSEHEN = /\.(pdf|png|jpe?g|gif|webp|heic|mp4|mov|mp3|m4a|wav|txt|md|json|csv|log)$/i;
const url = (rel, ansehen) => `/t/${token}/d?${ansehen ? 'ansehen=1&' : ''}datei=${encodeURIComponent(rel)}`;

function meldung(text) {
  wurzel.replaceChildren(el('p', { class: 'fehler', role: 'alert', text }));
  document.title = 'Link nicht verfügbar';
}

async function laden() {
  const r = await fetch(`/t/${token}/info`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return meldung(j.fehler || 'Der Link funktioniert nicht.');
  document.title = `${j.name} · geteilt`;
  const bis = new Date(j.bis);
  const summe = j.dateien.reduce((s, d) => s + (d.groesse || 0), 0);
  const meta = el('p', { class: 'meta' });
  meta.append(
    j.ordner ? `${j.dateien.length} ${j.dateien.length === 1 ? 'Datei' : 'Dateien'} · ` : '',
    el('b', { text: groesse(summe) }),
    ` · gültig bis ${bis.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${bis.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`,
  );
  const liste = el('ul');
  for (const d of j.dateien) {
    const teile = d.rel.split('/');
    const name = el('div', { class: 'name' }, teile.pop());
    if (teile.length) name.append(el('small', { text: teile.join(' / ') }));
    const knoepfe = el('div', { class: 'knoepfe' });
    if (ANSEHEN.test(d.name)) knoepfe.append(el('a', { class: 'knopf', href: url(d.rel, true), target: '_blank', rel: 'noopener', text: 'Ansehen' }));
    knoepfe.append(el('a', { class: 'knopf primaer', href: url(d.rel), download: d.name, text: 'Herunterladen' }));
    liste.append(el('li', {}, name, el('span', { class: 'groesse', text: groesse(d.groesse) }), knoepfe));
  }
  wurzel.replaceChildren(
    el('header', {}, el('h1', { text: j.name }), meta, el('p', { class: 'original', text: 'Originaldateien, nichts wird verkleinert oder komprimiert.' })),
    j.dateien.length ? liste : el('p', { class: 'laedt', text: 'In diesem Ordner liegt nichts.' }),
  );
}
laden().catch(() => meldung('Verbindung weg. Seite neu laden.'));
