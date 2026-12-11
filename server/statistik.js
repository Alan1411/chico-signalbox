// Git-Commits pro Projekt und Tag (letztes Jahr) für die Statistik-Seite, 10 Minuten gecacht.
// Die Commits liest der PC (lokal direkt, auf dem VPS über die PC-Brücke).
import { route } from './router.js';
import { lesen } from './store.js';
import { amPc } from './pc.js';

let cache = { zeit: 0, schluessel: '', daten: null };

route('GET', '/api/statistik', async ({ json }) => {
  const projekte = lesen('projekte').daten.projekte;
  const schluessel = projekte.map((p) => `${p.id}=${p.ordner}`).join(';');
  if (!cache.daten || cache.schluessel !== schluessel || Date.now() - cache.zeit > 10 * 60 * 1000) {
    try {
      const { commits } = await amPc('commits', { projekte: projekte.map(({ id, ordner }) => ({ id, ordner })) }, 60000);
      cache = { zeit: Date.now(), schluessel, daten: { commits } };
    } catch (e) {
      // PC aus: alte Zahlen zeigen, sonst leer mit Hinweis
      return json(200, cache.daten ? { ...cache.daten, hinweis: `Commits vom ${new Date(cache.zeit).toLocaleString('de-DE')} (${e.message})` } : { commits: {}, hinweis: e.message });
    }
  }
  return json(200, cache.daten);
});
