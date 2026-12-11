// Wächter: erkennt falsche Passwörter/2FA-Codes, Scanner (nmap, gobuster …), Scraping und Portscans.
// Er meldet nur (Handy, Windows-Benachrichtigung, Seite „Wächter“), er sperrt nichts. Die Login-Sperre bleibt in login.js.
// Daten: data/angriffe.json (nicht in DATEIEN). Importiert absichtlich weder login.js noch pc.js (sonst Import-Kreis).
import fs from 'node:fs';
import { aendern, lesen, id, jetzt } from './store.js';
import { melden, zugriffMelden } from './meldungen.js';
import { route } from './router.js';

const MIN = 60 * 1000;
const MAX = 500;
const SCANLOG = process.env.KZ_SCANLOG || '/run/kz-scan.log'; // schreibt scripts/vps-waechter-einrichten.sh

export const ARTEN = {
  passwort: 'Falsches Passwort',
  code: 'Passwort richtig, 2FA-Code falsch',
  sperre: 'IP nach Fehlversuchen gesperrt',
  scanner: 'Hacking-Werkzeug erkannt',
  sonde: 'Suche nach Schwachstellen',
  verzeichnis: 'Verzeichnis-Scan (gobuster o. Ä.)',
  scraping: 'Automatischer Abruf (Scraping)',
  massenabruf: 'Massenabruf',
  portscan: 'Portscan (nmap o. Ä.)',
  sqli: 'SQL-Injection-Versuch',
  xss: 'Cross-Site-Scripting-Versuch (XSS)',
  traversal: 'Zugriff auf Systemdateien (Path Traversal)',
  befehl: 'Befehls- oder Code-Einschleusung',
  methode: 'Ungewöhnliche HTTP-Methode',
};
const ANMELDUNG = new Set(['passwort', 'code', 'sperre']);

// Reihenfolge zählt: erst Scraper (python-httpx), dann Scanner (httpx)
const SCRAPER = /python-requests|python-urllib|python-httpx|aiohttp|scrapy|curl\/|wget\/|httrack|go-http-client|libwww|headlesschrome|puppeteer|playwright|selenium|phantomjs/i;
const SCANNER = /sqlmap|commix|xsstrike|dalfox|dirsearch|wapiti|skipfish|w3af|arachni|joomscan|droopescan|whatweb|arjun|katana|amass|subfinder|httprobe|rustscan|metasploit|censysinspect|expanse|l9explore|l9tcpid|leakix|netsparker|appscan|openvas|burpcollaborator|nmap|gobuster|dirbuster|\bdirb\b|feroxbuster|ffuf|fuzz faster|wfuzz|nikto|sqlmap|nuclei|wpscan|masscan|zgrab|hydra|acunetix|nessus|httpx/i;
const SONDE = /\/\.(env|git|aws|ssh|svn|htpasswd)|wp-login|wp-admin|wp-content|xmlrpc|phpmyadmin|server-status|\/actuator|\/cgi-bin|phpunit|\.php$/i;

let windows = null; // (titel, text) → Benachrichtigung am PC, gesetzt von index.js
const memo = new Map(); // art|ip → { eintrag, n, geschrieben, gemeldet }
let pushes = []; // { zeit, anmeldung }

const sauber = (s) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 160);

export function erkannt(art, ip, detail = '', zeit = Date.now()) {
  const key = `${art}|${ip}`;
  let m = memo.get(key);
  if (!m || zeit - m.zuletzt > 15 * MIN) {
    if (memo.size > 2000) memo.clear();
    memo.set(key, (m = { id: id('a'), n: 0, geschrieben: 0, gemeldet: m?.gemeldet || 0 }));
  }
  m.n++;
  m.zuletzt = zeit;
  // Scanner schicken Tausende Anfragen: höchstens alle 30 s schreiben (Anmeldeversuche sind durch die Sperre begrenzt)
  if (ANMELDUNG.has(art) || zeit - m.geschrieben >= 30000) {
    m.geschrieben = zeit;
    try {
      aendern('angriffe', (d) => {
        let e = d.eintraege.find((x) => x.id === m.id);
        if (!e) d.eintraege.push((e = { id: m.id, zeit: jetzt(), art, ip: sauber(ip) }));
        Object.assign(e, { zuletzt: jetzt(), n: m.n, detail: sauber(detail) });
        if (d.eintraege.length > MAX) d.eintraege.splice(0, d.eintraege.length - MAX);
      });
    } catch (e) { console.error('Wächter:', e.message); }
  }
  benachrichtigen(art, ip, m, zeit);
}

// Im Internet wird ständig gescannt: je Art und IP eine Meldung pro halbe Stunde, Scans zusammen höchstens 4 pro Stunde
function benachrichtigen(art, ip, m, zeit) {
  if (art === 'portscan') return; // Portscans sind Dauerrauschen, sie stehen nur in der Liste
  const anmeldung = ANMELDUNG.has(art);
  if (zeit - m.gemeldet < (anmeldung ? 2 * MIN : 30 * MIN)) return;
  pushes = pushes.filter((p) => zeit - p.zeit < 60 * MIN);
  // „code“ nie deckeln: jemand kennt das Passwort, das darf nicht in vielen falschen Passwörtern untergehen
  if (art !== 'code' && pushes.filter((p) => p.anmeldung === anmeldung).length >= (anmeldung ? 20 : 4)) return;
  pushes.push({ zeit, anmeldung });
  m.gemeldet = zeit;
  const titel = ARTEN[art];
  const text = `IP ${sauber(ip)} · Details in der Kommandozentrale unter „Wächter“`;
  melden({ titel, text, art: 'angriff' });
  windows?.(titel, text);
}

// --- Angriffsmuster in Adresse und Kopfzeilen (Kategorien wie im OWASP Core Rule Set, bewusst nur die eindeutigen) ---
// Die Muster laufen über fremde Eingaben: Wiederholungen sind begrenzt und die Eingabe gekürzt, damit nichts hängen bleibt (ReDoS).
const MUSTER = [
  ['sqli', /\bunion\b.{0,40}\bselect\b|\b(or|and)\b\s{1,5}['"]?(\d{1,10})['"]?\s{0,5}=\s{0,5}['"]?\2\b|['"]\s{0,5}(or|and)\s{1,5}['"]|\b(sleep|benchmark|pg_sleep)\s{0,3}\(\s{0,3}\d|\bwaitfor\s{1,5}delay\b|information_schema|\bxp_cmdshell\b|\bdrop\s{1,5}table\b|\binsert\s{1,5}into\b.{0,80}\bvalues\b|\bselect\b.{1,80}\bfrom\b.{1,40}\bwhere\b|\border\s{1,5}by\s{1,5}\d{1,3}\s{0,5}(--|#)|['"]\s{0,5};?\s{0,5}--(\s|$)/i],
  ['xss', /<\s{0,3}\/?\s{0,3}(script|iframe|svg|object|embed)\b|javascript:|\bon(error|load|mouseover|focus)\s{0,3}=|document\.cookie|<img\b.{0,60}\bsrc\b/i],
  ['traversal', /\.\.[\/\\]|[\/\\]etc[\/\\](passwd|shadow|hosts)\b|\/proc\/self\/|win\.ini\b|boot\.ini\b|(php|file|expect|gopher|dict):\/\//i],
  ['befehl', /\$\{(jndi|\$\{|lower:|upper:|env:)|[;|&`]\s{0,5}(cat|wget|curl|bash|sh|nc|ncat|id|whoami|uname|ping|powershell|cmd)\b(\s|$|[;|&`\/])|\$\(\s{0,5}(cat|wget|curl|id|whoami|uname)\b|\{\{\s{0,5}\d{1,5}\s{0,3}\*\s{0,3}\d{1,5}|\b(system|exec|passthru|shell_exec|eval)\s{0,3}\(|\(\)\s{0,3}\{\s{0,3}:;\s{0,3}\}|oastify\.com|burpcollaborator\.net|interact\.sh|\.oast\./i],
];
// %xx bis zu zweimal auflösen (Angreifer kodieren doppelt), kaputte Kodierungen stehen lassen
const entschluesseln = (s) => {
  let t = String(s).slice(0, 2000).replace(/\+/g, ' ');
  for (let i = 0; i < 2; i++) t = t.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return t.replace(/\/\*.{0,40}?\*\//g, ' ').replace(/[\u0000-\u001f]/g, ' '); // SQL-Kommentare als Tarnung
};

// --- Web-Anfragen ohne Anmeldung ---
const verkehr = new Map(); // ip → { seit, n, fehlt:Set }
export function anfrage({ ip, pfad, agent = '', status = 200, fehlt = false, ziel = '', kopf = {}, methode = 'GET' }, zeit = Date.now()) {
  const info = `${pfad} · ${agent || 'ohne User-Agent'}`;
  // Kopfzeilen mit geprüft (Log4Shell & Co. stecken oft dort), aber nie Cookie oder Authorization
  const teile = [ziel || pfad, ...Object.entries(kopf).filter(([k]) => !['cookie', 'authorization', 'accept', 'accept-language', 'accept-encoding', 'if-none-match'].includes(k)).map(([, v]) => v)].map(entschluesseln);
  for (const [art, muster] of MUSTER) {
    const treffer = teile.find((t) => muster.test(t));
    if (treffer) erkannt(art, ip, treffer, zeit);
  }
  if (/^(TRACE|TRACK|CONNECT|PROPFIND|DEBUG)$/.test(methode)) erkannt('methode', ip, `${methode} ${info}`, zeit);
  if (SCRAPER.test(agent)) erkannt('scraping', ip, info, zeit);
  else if (SCANNER.test(agent)) erkannt('scanner', ip, info, zeit);
  if (SONDE.test(pfad)) erkannt('sonde', ip, info, zeit);
  let v = verkehr.get(ip);
  if (!v || zeit - v.seit > MIN) {
    if (verkehr.size > 5000) verkehr.clear();
    verkehr.set(ip, (v = { seit: zeit, n: 0, fehlt: new Set() }));
  }
  if (++v.n >= 200) erkannt('massenabruf', ip, `${v.n} Anfragen in einer Minute · ${info}`, zeit);
  if (fehlt || [401, 403, 404].includes(status)) {
    if (v.fehlt.size < 100) v.fehlt.add(pfad);
    if (v.fehlt.size >= 12) erkannt('verzeichnis', ip, `${v.fehlt.size}+ unbekannte Pfade in einer Minute · ${info}`, zeit);
  }
}

// --- Portscans: Zeilen der Firewall („KZSCAN … SRC=1.2.3.4 … DPT=23 …“) ---
const ports = new Map(); // ip → Map(port → ms)
export function scanZeile(zeile, zeit = Date.now()) {
  const ip = /\bSRC=([0-9a-fA-F.:]+)/.exec(zeile)?.[1];
  const port = /\bDPT=(\d+)/.exec(zeile)?.[1];
  if (!zeile.includes('KZSCAN') || !ip || !port) return;
  if (ports.size > 5000) ports.clear();
  const p = ports.get(ip) || new Map();
  ports.set(ip, p);
  p.set(port, zeit);
  for (const [k, t] of p) if (zeit - t > 5 * MIN) p.delete(k);
  if (p.size >= 8) erkannt('portscan', ip, `${p.size} verschiedene Ports in 5 Minuten, z. B. ${[...p.keys()].slice(0, 8).join(', ')}`, zeit);
}

let gelesen = null; // Position in der Datei
export function scanLogLesen(datei = SCANLOG) {
  let groesse;
  try { groesse = fs.statSync(datei).size; } catch { gelesen = 0; return; }
  if (gelesen === null) { gelesen = groesse; return; } // beim Start nichts Altes nachmelden
  if (groesse < gelesen) gelesen = 0; // neu angelegt
  if (groesse === gelesen) return;
  const von = Math.max(gelesen, groesse - 256 * 1024);
  const puffer = Buffer.alloc(groesse - von);
  const fd = fs.openSync(datei, 'r');
  try { fs.readSync(fd, puffer, 0, puffer.length, von); } finally { fs.closeSync(fd); }
  const ende = puffer.lastIndexOf(10); // nur ganze Zeilen
  if (ende < 0) return;
  gelesen = von + ende + 1;
  for (const z of puffer.subarray(0, ende).toString('utf8').split('\n')) scanZeile(z);
}

export function waechterStarten({ windowsMeldung } = {}) {
  windows = windowsMeldung || null;
  scanLogLesen();
  setInterval(() => { try { scanLogLesen(); } catch (e) { console.error('Wächter:', e.message); } }, 5000).unref();
}

// Liste und Zähler leeren (die Login-Sperre in login.js bleibt). Ältere Stände liegen noch in data/backup/.
export function zuruecksetzen() {
  aendern('angriffe', (d) => { d.eintraege = []; });
  memo.clear(); verkehr.clear(); ports.clear();
  pushes = [];
}

// Nie mit API-Schlüssel (PC-Brücke, KIs): wer Spuren löschen kann, soll angemeldet sein. Und es meldet sich aufs Handy.
route('POST', '/api/waechter/reset', ({ req, json }) => {
  if (req.sitzung?.art === 'schluessel') return json(403, { fehler: 'Das geht nur mit Browser- oder App-Anmeldung.' });
  zuruecksetzen();
  const ip = String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim();
  zugriffMelden(req, 'Wächter zurückgesetzt', { ip });
  return json(200, { ok: true });
});

route('GET', '/api/waechter', ({ json }) => json(200, {
  arten: ARTEN,
  // leere Datei zählt nicht: ein laufender Sensor sieht im Internet nach wenigen Minuten etwas
  portscan: (fs.statSync(SCANLOG, { throwIfNoEntry: false })?.size || 0) > 0,
  eintraege: lesen('angriffe').daten.eintraege.slice().sort((a, b) => b.zuletzt.localeCompare(a.zuletzt)),
}));
