// Login-Formular: bei Erfolg setzt der Server das Cookie, dann zurück zur App
// Nach dem Login zurück zur Seite, von der man kam (nur eigene Pfade wie /einstellungen, nie eine fremde Adresse)
const weiter = new URLSearchParams(location.search).get('weiter') || '';
// Zur Startseite mit der Stelle, an der man war (z. B. ein Auftrag vom Kurzbefehl)
const nach = sessionStorage.getItem('kz-nach') || '';
const ziel = /^\/[a-z]+$/.test(weiter) ? weiter : nach.startsWith('#/') ? '/' + nach : '/';
const $ = (id) => document.getElementById(id);
// Noch nicht eingerichtet? Dann zur Ersteinrichtung (mit dem Einmal-Code aus der Adresse)
fetch('/api/einrichtung/status').then((r) => r.json()).then((j) => { if (j.noetig) location.replace('/einrichtung.html' + location.search); }).catch(() => {});
// Lokal ohne 2FA gibt es kein Code-Feld
fetch('/api/login/art').then((r) => r.json()).then((j) => { if (j.code === false) { $('code').required = false; $('code').parentElement.hidden = true; } }).catch(() => {});

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('knopf').disabled = true;
  $('fehler').textContent = '';
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passwort: $('passwort').value, code: $('code').value }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.fehler || `Fehler ${r.status}`);
    location.replace(ziel);
  } catch (err) {
    $('fehler').textContent = err.message;
    $('code').value = '';
    $('knopf').disabled = false;
  }
});
