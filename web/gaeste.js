// Chat auf der Login-Seite (server/gaeste.js). Erscheint nur, wenn dort eine PIN gesetzt ist. Alles Fremde kommt als reiner Text ins DOM.
const box = document.getElementById('gast');
const q = (s) => box.querySelector(s);
const EMOJIS = ['👍', '❤', '😂', '🎉'], GB = 1024 ** 3;
let token = sessionStorage.getItem('kz-gast') || '';
let stand = '', antwort = '', laedtHoch = false;

const api = async (pfad, body) => {
  const r = await fetch(pfad, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-gast': token }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.fehler || `Fehler ${r.status}`), j);
  return j;
};
const zeigen = (offen) => { q('#gast-pin').hidden = offen; q('#gast-chat').hidden = !offen; };
const meldung = (t) => { q('.gast-fehler').textContent = t; };
const neu = (art, text, klasse) => { const e = document.createElement(art); if (text) e.textContent = text; if (klasse) e.className = klasse; return e; };
const groesse = (n) => (n >= GB ? `${(n / GB).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
const knopf = (text, titel, klick) => { const b = neu('button', text); b.type = 'button'; b.title = titel; b.setAttribute('aria-label', titel); b.onclick = klick; return b; };
const tun = async (f) => { meldung(''); try { await f(); stand = ''; await laden(); } catch (err) { meldung(err.message); } };

function antworten(n) {
  antwort = n?.id || '';
  q('#gast-zitat').hidden = !antwort;
  q('#gast-zitat span').textContent = n ? `${n.name}: ${n.text || n.datei?.name || ''}` : '';
  if (n) q('#gast-text').focus();
}

// Der Browser lädt selbst herunter (auch 5 GB, ohne alles in den Speicher zu holen): dafür eine kurzlebige Karte statt Header
const herunterladen = (n) => tun(async () => {
  const { karte } = await api('/api/gaeste/karte', { id: n.id });
  location.href = `/api/gaeste/datei?karte=${karte}`;
});

function zeile(n) {
  const z = neu('div', '', n.ich ? 'nachricht ich' : 'nachricht');
  z.append(neu('b', n.name), neu('small', new Date(n.zeit).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
  if (n.antwort) z.append(neu('blockquote', `${n.antwort.name}: ${n.antwort.text}`));
  if (n.text) z.append(neu('span', n.text));
  if (n.datei) z.append(knopf(`📎 ${n.datei.name} · ${groesse(n.datei.groesse)}`, 'Herunterladen', () => herunterladen(n)));
  const aktionen = neu('div', '', 'aktionen');
  for (const e of EMOJIS) {
    const r = n.reaktionen.find((x) => x.emoji === e);
    const b = knopf(r ? `${e} ${r.anzahl}` : e, 'Reagieren', () => tun(() => api('/api/gaeste/reaktion', { id: n.id, emoji: e })));
    b.className = r ? (r.meins ? 'meins' : 'gesetzt') : '';
    aktionen.append(b);
  }
  aktionen.append(knopf('↩', 'Antworten', () => antworten(n)));
  if (n.meins) aktionen.append(knopf('🗑', 'Löschen', () => tun(() => api('/api/gaeste/loeschen', { id: n.id }))));
  z.append(aktionen);
  return z;
}

async function laden() {
  if (!token || document.hidden) return;
  try {
    const { nachrichten } = await api('/api/gaeste/liste');
    zeigen(true);
    const jetzt = JSON.stringify(nachrichten);
    if (jetzt === stand) return;
    stand = jetzt;
    const liste = q('#gast-liste');
    const unten = liste.scrollHeight - liste.scrollTop - liste.clientHeight < 40;
    liste.replaceChildren(...nachrichten.map(zeile));
    if (unten) liste.scrollTop = liste.scrollHeight;
  } catch (e) {
    if (e.pin) { token = ''; sessionStorage.removeItem('kz-gast'); zeigen(false); }
  }
}

// XMLHttpRequest, weil nur das den Fortschritt beim Hochladen meldet
function hochladen(datei) {
  return new Promise((ok, nein) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/gaeste/datei?${new URLSearchParams({ name: q('#gast-name').value, datei: datei.name, antwort })}`);
    x.setRequestHeader('x-gast', token);
    x.upload.onprogress = (e) => { if (e.lengthComputable) q('#gast-stand').textContent = `${datei.name}: ${Math.floor((e.loaded / e.total) * 100)} %`; };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { /* keine Antwort im JSON-Format */ } x.status === 200 ? ok() : nein(new Error(j.fehler || `Fehler ${x.status}`)); };
    x.onerror = () => nein(new Error('Hochladen abgebrochen'));
    x.send(datei);
  });
}

async function schicken(dateien) {
  if (laedtHoch || !dateien.length) return;
  if (!q('#gast-name').value.trim()) { meldung('Bitte zuerst den Namen eingeben'); q('#gast-name').focus(); return; }
  if ([...dateien].some((d) => d.size > 5 * GB)) { meldung('Datei zu groß (höchstens 5 GB)'); return; }
  laedtHoch = true;
  localStorage.setItem('kz-gast-name', q('#gast-name').value);
  await tun(async () => { for (const d of dateien) await hochladen(d); antworten(null); });
  q('#gast-stand').textContent = '';
  laedtHoch = false;
}

q('#gast-pin').addEventListener('submit', async (e) => {
  e.preventDefault();
  meldung('');
  try {
    ({ token } = await api('/api/gaeste/anmelden', { pin: q('#pin').value }));
    sessionStorage.setItem('kz-gast', token);
    stand = '';
    await laden();
    q('#gast-name').focus();
  } catch (err) { meldung(err.message); }
  q('#pin').value = '';
});

q('#gast-chat').addEventListener('submit', (e) => {
  e.preventDefault();
  tun(async () => {
    await api('/api/gaeste/senden', { name: q('#gast-name').value, text: q('#gast-text').value, webseite: q('#gast-webseite').value, antwort });
    localStorage.setItem('kz-gast-name', q('#gast-name').value);
    q('#gast-text').value = '';
    antworten(null);
  });
});
q('#gast-zitat button').onclick = () => antworten(null);
q('#gast-datei').addEventListener('change', async (e) => { await schicken([...e.target.files]); e.target.value = ''; });
box.addEventListener('dragover', (e) => e.preventDefault());
box.addEventListener('drop', (e) => { e.preventDefault(); if (token) schicken([...e.dataTransfer.files]); });
window.addEventListener('beforeunload', (e) => { if (laedtHoch) e.preventDefault(); });

fetch('/api/gaeste/status').then((r) => r.json()).then((j) => {
  if (!j.an) return;
  box.hidden = false;
  q('#gast-name').value = localStorage.getItem('kz-gast-name') || '';
  laden();
  setInterval(laden, 5000);
}).catch(() => {});
