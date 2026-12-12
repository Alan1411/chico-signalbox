// „Entsperren“: Passwort + frischer 2FA-Code, bevor es an Terminal, Remote-Desktop, Anmeldedaten, Zugang oder Sicherungen geht.
// Ein gestohlenes Cookie allein reicht damit nicht. Jeder 2FA-Code gilt nur einmal, gleiche IP-Sperre wie beim Login.
// Der Zustand liegt in tresor.js, hier sind die Routen und die Aufsicht (Leerlauf, abgemeldete Sitzungen).
import { route } from './router.js';
import { protokoll } from './store.js';
import { OEFFENTLICH, passwortHash, clientIp, sperreFuer, falscheAnmeldung, passwortOk, totpPruefen, zugangAendern, zugangLesen } from './login.js';
import { IDLE, istEntsperrt, istDauerhaft, entsperren, dauerhaftEntsperren, sperren, abgelaufene, entsperrteIds, braucheEntsperrt } from './tresor.js';
import { sicherheit, speichern, abgelaufen, erlaubt, STUNDEN } from './sicherheit.js';
import { zugriffMelden, pushen } from './meldungen.js';
import { bus } from './router.js';

const ohneSchluessel = (req) => req.sitzung && req.sitzung.art !== 'schluessel';
const nurBrowser = (json) => json(403, { fehler: 'Das gibt es nur mit Browser- oder App-Anmeldung, nicht mit API-Schlüsseln.' });

// Nach einem Neustart: App-Sitzungen, die dauerhaft entsperrt wurden, bleiben es (das Merkmal steht in zugang.json)
try {
  for (const s of zugangLesen().sitzungen) {
    if (s.dauerhaft === true && s.art === 'app' && !abgelaufen(s)) dauerhaftEntsperren(s.id);
  }
} catch { /* kaputte oder fehlende Datei: dann bleibt alles gesperrt */ }

route('GET', '/api/entsperren/status', ({ req, json }) => {
  if (!OEFFENTLICH) return json(200, { verfuegbar: false, entsperrt: true });
  if (!ohneSchluessel(req)) return nurBrowser(json);
  return json(200, { verfuegbar: true, entsperrt: istEntsperrt(req.sitzung.id), dauerhaft: istDauerhaft(req.sitzung.id), leerlaufMin: Math.round(IDLE / 60000) });
});

route('POST', '/api/entsperren', async ({ req, body, json }) => {
  if (!OEFFENTLICH) return json(404, { fehler: 'Ohne Login gibt es nichts zu entsperren.' });
  if (!ohneSchluessel(req)) return nurBrowser(json);
  const ip = clientIp(req);
  const zuViele = () => json(429, { fehler: 'Zu viele Fehlversuche. Bitte 15 Minuten warten.' });
  if (sperreFuer(ip)) return zuViele();
  const { passwort, code, dauerhaft } = await body(4096);
  if (sperreFuer(ip)) return zuViele(); // nach dem Einlesen noch einmal, wie beim Login
  // „dauerhaft“ gilt nur für App-Sitzungen (die Windows-App): einmal Passwort + 2FA, danach nie wieder, bis „Sperren“ oder Abmelden
  const dauerhaftBitte = dauerhaft === true && req.sitzung.art === 'app' && erlaubt('dauerhaft');
  let pwOk = false;
  const ergebnis = zugangAendern((z) => {
    if (!z.passwort || !z.totp) return 'fehlt';
    pwOk = passwortOk(passwort, z.passwort);
    const schritt = pwOk ? totpPruefen(z.totp.geheimnis, code) : null;
    if (schritt === null || schritt <= (z.totp.letzterSchritt ?? -1)) return null; // derselbe Code nie zweimal
    z.totp.letzterSchritt = schritt;
    if (dauerhaftBitte) { const s = z.sitzungen.find((x) => x.id === req.sitzung.id); if (s) s.dauerhaft = true; }
    return 'ok';
  });
  if (ergebnis === 'fehlt') return json(503, { fehler: 'Login ist noch nicht eingerichtet (scripts/login-einrichten.js)' });
  if (!ergebnis) {
    falscheAnmeldung(ip, pwOk, 'Entsperren', String(req.headers['user-agent'] || ''));
    protokoll({ wer: 'ich', text: `Entsperren fehlgeschlagen (${ip})`, art: 'system' });
    // 403 statt 401: Die Oberfläche leitet bei 401 zur Login-Seite um, hier ist die Sitzung aber in Ordnung
    return json(403, { fehler: 'Passwort oder Code falsch. Jeder Code gilt nur einmal: nach dem Login den nächsten abwarten.' });
  }
  if (dauerhaftBitte) dauerhaftEntsperren(req.sitzung.id); else entsperren(req.sitzung.id);
  protokoll({ wer: 'ich', text: dauerhaftBitte ? `Dauerhaft entsperrt für ${req.sitzung.name || 'die App'} (${ip})` : `Entsperrt (${ip})`, art: 'system' });
  return json(200, { ok: true, dauerhaft: dauerhaftBitte, leerlaufMin: Math.round(IDLE / 60000) });
});

route('POST', '/api/sperren', ({ req, json }) => {
  if (!OEFFENTLICH) return json(200, { ok: true });
  if (!ohneSchluessel(req)) return nurBrowser(json);
  if (istDauerhaft(req.sitzung.id)) {
    // „Sperren“ nimmt auch die Dauer-Entsperrung zurück; danach braucht es wieder Passwort + 2FA
    try { zugangAendern((z) => { const s = z.sitzungen.find((x) => x.id === req.sitzung.id); if (s) delete s.dauerhaft; }); } catch {}
    protokoll({ wer: 'ich', text: `Dauer-Entsperrung zurückgenommen für ${req.sitzung.name || 'die App'}`, art: 'system' });
  }
  sperren(req.sitzung.id, 'Manuell gesperrt');
  return json(200, { ok: true });
});

function sitzungVorhanden(sid) {
  try { return zugangLesen().sitzungen.some((s) => s.id === sid && !abgelaufen(s)); } catch { return false; }
}

// Sicherheits-Schalter (sicherheit.js): lesen und ändern nur entsperrt, nie mit API-Schlüssel
const sicht = () => sicherheit();
const mitSchluessel = (req, json) => req.sitzung?.art === 'schluessel' && (json(403, { fehler: 'Nicht mit einem API-Schlüssel' }), true);
route('GET', '/api/sicherheit', ({ req, json }) => braucheEntsperrt(req, json) || json(200, sicht()));
route('POST', '/api/sicherheit', async ({ req, body, json }) => {
  if (mitSchluessel(req, json) || braucheEntsperrt(req, json)) return;
  const neu = await body(4096);
  const s = sicherheit();
  for (const k of ['hello', 'fern', 'dauerhaft']) if (typeof neu[k] === 'boolean') s[k] = neu[k];
  if (neu.appStunden !== undefined) {
    if (!STUNDEN.includes(neu.appStunden)) return json(400, { fehler: 'Diese Dauer gibt es nicht' });
    s.appStunden = neu.appStunden;
  }
  if (typeof neu.ntfy === 'string') {
    const z = neu.ntfy.trim();
    if (z && !/^https:\/\/[^\/\s?#]+\/[A-Za-z0-9_-]{1,64}$/.test(z)) return json(400, { fehler: 'Die ntfy-Adresse muss so aussehen: https://ntfy.sh/dein-geheimer-kanal' });
    s.ntfy = z;
  }
  speichern(s);
  // Terminal und Remote-Desktop abgeschaltet: offene Verbindungen sofort schließen
  if (neu.fern === false) bus.dispatchEvent(Object.assign(new Event('gesperrt'), { ids: entsperrteIds(), grund: 'Ausgeschaltet' }));
  protokoll({ wer: 'ich', text: `Sicherheits-Einstellung geändert: ${Object.keys(neu).join(', ')}`, art: 'system' });
  if (OEFFENTLICH) zugriffMelden(req, 'Sicherheits-Einstellung geändert', { schluessel: 'sicherheit', ip: clientIp(req) });
  return json(200, sicht());
});

route('POST', '/api/sicherheit/ntfy-test', async ({ req, json }) => {
  if (mitSchluessel(req, json) || braucheEntsperrt(req, json)) return;
  const fehler = await pushen({ titel: 'Testmeldung', text: 'Die Kommandozentrale erreicht dein Handy.', art: 'info' });
  return fehler ? json(400, { fehler }) : json(200, { ok: true });
});

// Aufsicht: Leerlauf lässt die Sperre zufallen, abgemeldete oder widerrufene Sitzungen verlieren sie sofort
setInterval(() => {
  for (const sid of abgelaufene()) sperren(sid, 'Wegen Inaktivität gesperrt');
  for (const sid of entsperrteIds()) if (!sitzungVorhanden(sid)) sperren(sid, 'Abgemeldet');
}, Math.min(5000, Math.max(100, IDLE / 2))).unref();
