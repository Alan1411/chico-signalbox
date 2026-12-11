// Hello-Claude-Chats: Claude Code läuft unsichtbar am PC (claude -p über die PC-Brücke), Frage und Antwort stehen in data/chats.json.
// Start nur über die Seite „Chats“ nach Anmeldung (auch der Sprachbefehl am iPhone öffnet nur diese Seite, siehe web/seiten/chats.js). Weiterschreiben setzt dieselbe Claude-Sitzung fort (--resume).
import { route } from './router.js';
import { aendern } from './store.js';
import { ausfuehren } from './aktionen.js';
import { amPc } from './pc.js';
import { melden } from './meldungen.js';
import { OEFFENTLICH } from './login.js';
import { erlaubt } from './sicherheit.js';

const LAUFZEIT = 30 * 60 * 1000; // länger rechnet Claude im Hintergrund nicht

// Chats, die beim letzten Server-Neustart noch liefen, bekommen keine Antwort mehr
try {
  aendern('chats', (d) => {
    for (const e of d.eintraege) if (e.status === 'läuft') Object.assign(e, { status: 'fehler', nachrichten: [...e.nachrichten, { wer: 'claude', text: 'Fehler: Server wurde neu gestartet, bitte nochmal schicken', zeit: new Date().toISOString(), fehler: true }] });
  });
} catch {}

// Claude mit der letzten Frage des Chats starten. Kommt sofort zurück, die Antwort trägt chat.antwort später ein.
function starten(chat) {
  const frage = chat.nachrichten.at(-1).text;
  amPc('claudeHintergrund', { text: frage, sitzung: chat.sitzung }, LAUFZEIT)
    .then((r) => {
      ausfuehren('chat.antwort', { id: chat.id, text: r.text, sitzung: r.sitzung }, 'claude');
      // ohne Inhalt: die Meldung geht auch an ntfy (externer Dienst)
      melden({ titel: 'Claude hat geantwortet', text: 'Antwort steht in der Kommandozentrale unter Chats', art: 'pc' });
    })
    .catch((e) => { try { ausfuehren('chat.antwort', { id: chat.id, fehler: e.message }, 'claude'); } catch {} });
  return chat;
}

// Claude darf am PC alles: nur angemeldet (nie mit API-Schlüssel) und nur, wenn in den Sicherheits-Einstellungen an
function abweisen(req, json) {
  if (OEFFENTLICH && (!req.sitzung || req.sitzung.art === 'schluessel')) { json(403, { fehler: 'Nur mit Browser- oder App-Anmeldung' }); return true; }
  if (!erlaubt('hello')) { json(403, { fehler: 'Chats sind ausgeschaltet. Einschalten unter Einstellungen → Sicherheit.' }); return true; }
  return false;
}
route('POST', '/api/chat/neu', async ({ req, body, json }) => abweisen(req, json) || json(200, starten(ausfuehren('chat.neu', { text: (await body()).text }, 'ich'))));
route('POST', '/api/chat/weiter', async ({ req, body, json }) => {
  if (abweisen(req, json)) return;
  const { id, text } = await body();
  return json(200, starten(ausfuehren('chat.frage', { id, text }, 'ich')));
});
