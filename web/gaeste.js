// Chat auf der Login-Seite (server/gaeste.js). Erscheint nur, wenn dort eine PIN gesetzt ist. Alles Fremde kommt als reiner Text ins DOM.
const box = document.getElementById('gast');
const q = (s) => box.querySelector(s);
let token = sessionStorage.getItem('kz-gast') || '';
let stand = '';

const api = async (pfad, body) => {
  const r = await fetch(pfad, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-gast': token }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.fehler || `Fehler ${r.status}`), j);
  return j;
};
const zeigen = (offen) => { q('#gast-pin').hidden = offen; q('#gast-chat').hidden = !offen; };
const meldung = (t) => { q('.gast-fehler').textContent = t; };

async function laden() {
  if (!token || document.hidden) return;
  try {
    const { nachrichten } = await api('/api/gaeste/liste');
    zeigen(true);
    const neu = nachrichten.map((n) => n.id).join();
    if (neu === stand) return;
    stand = neu;
    const liste = q('#gast-liste');
    liste.replaceChildren(...nachrichten.map((n) => {
      const zeile = document.createElement('p'), name = document.createElement('b'), zeit = document.createElement('small'), text = document.createElement('span');
      if (n.ich) zeile.className = 'ich';
      name.textContent = n.name;
      zeit.textContent = new Date(n.zeit).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      text.textContent = n.text;
      zeile.append(name, zeit, text);
      return zeile;
    }));
    liste.scrollTop = liste.scrollHeight;
  } catch (e) {
    if (e.pin) { token = ''; sessionStorage.removeItem('kz-gast'); zeigen(false); }
  }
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

q('#gast-chat').addEventListener('submit', async (e) => {
  e.preventDefault();
  meldung('');
  try {
    await api('/api/gaeste/senden', { name: q('#gast-name').value, text: q('#gast-text').value, webseite: q('#gast-webseite').value });
    localStorage.setItem('kz-gast-name', q('#gast-name').value);
    q('#gast-text').value = '';
    await laden();
  } catch (err) { meldung(err.message); }
});

fetch('/api/gaeste/status').then((r) => r.json()).then((j) => {
  if (!j.an) return;
  box.hidden = false;
  q('#gast-name').value = localStorage.getItem('kz-gast-name') || '';
  laden();
  setInterval(laden, 5000);
}).catch(() => {});
