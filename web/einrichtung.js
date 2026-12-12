// Ersteinrichtung: Name, Passwort, Module, 2FA. Der Server nimmt das nur an, solange es noch kein Passwort gibt.
const status = await fetch('/api/einrichtung/status').then((r) => r.json()).catch(() => ({}));
const EN = status.sprache !== 'de'; // Englisch ist der Standard
const TXT = {
  titel: ['Einrichtung', 'Setup'],
  intro: ['Willkommen! Lege hier dein Passwort fest und wähle, was du brauchst. Alles lässt sich später in den Einstellungen ändern.', 'Welcome! Set your password and pick what you need. You can change everything later in Settings.'],
  code: ['Einmal-Code (steht im Terminal bei setup.js)', 'One-time code (shown in the terminal by setup.js)'],
  konto: ['Dein Konto', 'Your account'],
  name: ['Dein Name', 'Your name'],
  pw: ['Passwort (mindestens 12 Zeichen)', 'Password (at least 12 characters)'],
  pw2: ['Passwort wiederholen', 'Repeat password'],
  zeigen: ['Passwort anzeigen', 'Show password'],
  zuKurz: ['Noch {n} Zeichen', '{n} more characters'],
  ungleich: ['Die Passwörter stimmen nicht überein.', 'The passwords do not match.'],
  passt: ['Passwort passt.', 'Password is good.'],
  ordner: ['Ordner (kannst du leer lassen)', 'Folders (optional)'],
  pfad: ['Ordner mit deinen Projekten, mehrere mit ; trennen', 'Folders with your projects, separate with ;'],
  vault: ['Obsidian-Vault', 'Obsidian vault'],
  modulkopf: ['Was brauchst du?', 'What do you need?'],
  module: ['Übersicht, Projekte, Eingang und Einstellungen sind immer dabei.', 'Overview, projects, inbox and settings are always on.'],
  zfkopf: ['Zweiter Faktor (2FA)', 'Second factor (2FA)'],
  zfan: ['2FA einrichten (empfohlen)', 'Set up 2FA (recommended)'],
  zfhilfe: ['Zusätzlich zum Passwort fragt die Anmeldung dann einen Code aus einer Authenticator-App ab. Scanne dafür den QR-Code und tippe den Code ein.', 'Signing in then also asks for a code from an authenticator app. Scan the QR code and type the code.'],
  zfcode: ['6-stelliger Code aus der Authenticator-App', '6-digit code from the authenticator app'],
  los: ['Einrichten', 'Set up'],
  key: ['oder Schlüssel eintippen', 'or type the key'],
  chats: ['Claude arbeitet dabei ohne Rückfragen auf dem PC.', 'Claude then works on the PC without asking.'],
  neustart: ['Fertig. Wächter, Besucher oder Briefing starten erst nach einem Neustart des Servers.', 'Done. Guard, visitors and briefing start after the server restarts.'],
};
const t = (k) => TXT[k][EN ? 1 : 0];
document.documentElement.lang = EN ? 'en' : 'de';
if (EN) document.title = 'Setup · Chico Signalbox';
const $ = (id) => document.getElementById(id);
document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t); });
$('titel').textContent = t('titel');
$('intro').textContent = t('intro');
const code = new URLSearchParams(location.search).get('code') || '';
let geheimnis = '';

if (!status.noetig) location.replace('/login.html');
if (status.domain) { $('l-code').hidden = false; $('code').value = code; $('code').required = true; $('zf-wahl').hidden = true; $('zf-an').checked = true; }
for (const m of status.module || []) {
  const l = document.createElement('label');
  l.className = 'modul';
  l.innerHTML = '<input type="checkbox"><span></span>';
  l.firstChild.checked = m.an;
  l.firstChild.dataset.id = m.id;
  l.lastChild.textContent = m.name[EN ? 1 : 0];
  if (m.id === 'chats') l.lastChild.append(Object.assign(document.createElement('small'), { textContent: t('chats') }));
  $('module').append(l);
}

function qrZeichnen(text) {
  const q = globalThis.KzQR.encode(text), rand = 2, z = 5, c = $('qr');
  c.width = c.height = (q.size + rand * 2) * z;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#000';
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.get(x, y)) g.fillRect((x + rand) * z, (y + rand) * z, z, z);
}
async function zweiFaktorZeigen() {
  if (!geheimnis) geheimnis = (await fetch('/api/einrichtung/2fa', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json())).geheimnis;
  qrZeichnen(`otpauth://totp/Chico%20Signalbox:${encodeURIComponent($('name').value || 'Ich')}?secret=${geheimnis}&issuer=Chico%20Signalbox`);
  $('schluessel').textContent = `${t('key')}: ${geheimnis.match(/.{1,4}/g).join(' ')}`;
  $('zf-feld').hidden = false;
  $('zfcode').required = true;
}
$('zf-an').addEventListener('change', () => { if ($('zf-an').checked) zweiFaktorZeigen(); else { $('zf-feld').hidden = true; $('zfcode').required = false; } });
if (status.domain) zweiFaktorZeigen();

function pwPruefen() {
  const a = $('pw').value, b = $('pw2').value;
  const fehlt = 12 - a.length;
  const text = !a ? '' : fehlt > 0 ? t('zuKurz').replace('{n}', fehlt) : !b ? '' : a !== b ? t('ungleich') : t('passt');
  $('pwinfo').textContent = text;
  $('pwinfo').className = 'klein' + (text === t('passt') ? ' gut' : ' schlecht');
}
$('pw').addEventListener('input', pwPruefen);
$('pw2').addEventListener('input', pwPruefen);
$('pwzeigen').addEventListener('change', () => { for (const id of ['pw', 'pw2']) $(id).type = $('pwzeigen').checked ? 'text' : 'password'; });

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('fehler').textContent = '';
  if ($('pw').value !== $('pw2').value) { $('fehler').textContent = t('ungleich'); return; }
  $('knopf').disabled = true;
  try {
    const module = Object.fromEntries([...document.querySelectorAll('#module input')].map((i) => [i.dataset.id, i.checked]));
    const zf = $('zf-an').checked;
    const r = await fetch('/api/einrichtung', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      code: $('code').value.trim(), name: $('name').value, passwort: $('pw').value, projektordner: $('pfad').value, vault: $('vault').value,
      module, sprache: EN ? 'en' : 'de', ...(zf ? { geheimnis, zweiFaktorCode: $('zfcode').value.trim() } : {}),
    }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.fehler || `Fehler ${r.status}`);
    if (j.neustart) { $('ok').hidden = false; $('ok').textContent = t('neustart'); setTimeout(() => location.replace('/'), 3000); } else location.replace('/');
  } catch (err) {
    $('fehler').textContent = err.message;
    $('knopf').disabled = false;
  }
});
