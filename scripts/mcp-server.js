// Signalbox als MCP-Server (stdio): dieselben Befehle wie kz.js, nichts Löschendes.
import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const KZ = fileURLToPath(new URL('../kz.js', import.meta.url));

// name: [Beschreibung, Befehl, Pflichtwerte (Reihenfolge = Argumente), Optionen]
const W = {
  projekte_liste: ['Alle Projekte mit Status und nächstem Schritt', ['projekt', 'liste'], [], []],
  projekt_zeigen: ['Ein Projekt mit Aufgaben', ['projekt', 'zeige'], ['id'], []],
  projekt_aendern: ['Stand eines Projekts ändern', ['projekt', 'update'], ['id'], ['status', 'fortschritt', 'naechster', 'prioritaet']],
  aufgabe_neu: ['Aufgabe in einem Projekt anlegen', ['aufgabe', 'neu'], ['projekt', 'text'], ['fuer', 'faellig']],
  aufgabe_fertig: ['Aufgabe abhaken', ['aufgabe', 'fertig'], ['id'], []],
  eingang_liste: ['Offene Punkte im Eingang', ['eingang', 'liste'], [], []],
  eingang_erledigt: ['Eingangspunkt abschließen', ['eingang', 'erledigt'], ['id'], ['projekt', 'ergebnis']],
  verlauf: ['Eintrag in den Verlauf schreiben', ['verlauf'], ['text'], ['projekt']],
  fristen_liste: ['Fristen und Abos', ['frist', 'liste'], [], []],
  bewerbungen_liste: ['Bewerbungen mit Status', ['bewerbung', 'liste'], [], ['status']],
  melden: ['Mitteilung an Alans Handy', ['melden'], ['text'], ['titel', 'projekt']],
  tokencheck: ['Tokens, Kosten und Limits im Projekt speichern', ['tokencheck'], ['projekt', 'text'], ['limit5h', 'reset5h', 'woche', 'resetwoche', 'sitzung']],
};

export const werkzeuge = () => Object.entries(W).map(([name, [description, , pflicht, optionen]]) => ({
  name, description,
  inputSchema: { type: 'object', properties: Object.fromEntries([...pflicht, ...optionen].map((k) => [k, { type: 'string' }])), required: pflicht },
}));

export function argumente(name, a = {}) {
  if (!Object.hasOwn(W, name)) throw new Error('Unbekanntes Werkzeug');
  const [, befehl, pflicht, optionen] = W[name];
  // Werte, die mit -- beginnen, würde kz.js als Option lesen
  const wert = (k) => {
    const v = String(a[k]);
    if (v.startsWith('--')) throw new Error(`${k} darf nicht mit -- beginnen`);
    return v;
  };
  for (const k of pflicht) if (!a[k]) throw new Error(`${k} fehlt`);
  return [...befehl, ...pflicht.map(wert), ...optionen.filter((k) => a[k] != null && a[k] !== '').flatMap((k) => [`--${k}`, wert(k)])];
}

const aufrufen = (argv) => new Promise((ok, nein) => execFile(process.execPath, [KZ, ...argv], { timeout: 60000, windowsHide: true, maxBuffer: 5e6 },
  (e, aus, err) => (e ? nein(new Error((err || e.message).trim())) : ok(aus.trim()))));

export async function antworten({ id, method, params }, ausfuehren = aufrufen) {
  if (id === undefined) return null; // Benachrichtigungen bekommen keine Antwort
  const gut = (result) => ({ jsonrpc: '2.0', id, result });
  if (method === 'initialize') return gut({ protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'signalbox', version: '1.0.0' } });
  if (method === 'ping') return gut({});
  if (method === 'tools/list') return gut({ tools: werkzeuge() });
  if (method === 'tools/call') {
    try { return gut({ content: [{ type: 'text', text: (await ausfuehren(argumente(params.name, params.arguments))) || 'Fertig' }] }); }
    catch (e) { return gut({ content: [{ type: 'text', text: e.message }], isError: true }); }
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Unbekannte Methode' } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createInterface({ input: process.stdin }).on('line', async (zeile) => {
    let n;
    try { n = JSON.parse(zeile); } catch { return; }
    const a = await antworten(n);
    if (a) process.stdout.write(`${JSON.stringify(a)}\n`);
  });
}
