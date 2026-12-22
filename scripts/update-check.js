// Sucht nach Updates und meldet das Ergebnis aufs Handy. Installiert nichts. Alle 2 Tage:
// auf dem Server per update-check.timer (apt, Node, rclone), am PC per geplanter Aufgabe (winget).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lauf = (exe, args) => execFileSync(exe, args, { encoding: 'utf8', timeout: 5 * 60e3, stdio: ['ignore', 'pipe', 'pipe'] });
const kurz = (namen) => namen.slice(0, 6).join(', ') + (namen.length > 6 ? ` +${namen.length - 6}` : '');

export function aptNamen(text) { return text.split('\n').filter((z) => z.includes('/')).map((z) => z.split('/')[0]); }
// winget: Tabelle unter der ----Zeile, Spalten durch die Positionen der Kopfzeile getrennt
export function wingetNamen(text) {
  const zeilen = text.split('\n').map((z) => z.split('\r').filter(Boolean).at(-1) || '');
  const strich = zeilen.findIndex((z) => /^-{10,}/.test(z));
  if (strich < 1) return [];
  const id = zeilen[strich - 1].search(/\bI[Dd]\b/);
  const ende = zeilen.findIndex((z, i) => i > strich && (!z.trim() || /^\d+ /.test(z)));
  return zeilen.slice(strich + 1, ende < 0 ? undefined : ende).map((z) => z.slice(0, id).trim()).filter(Boolean);
}

async function server() {
  const teile = [];
  const versuch = async (name, f) => { try { const t = await f(); if (t) teile.push(t); } catch { teile.push(`${name}: Prüfung fehlgeschlagen`); } };
  await versuch('apt', () => {
    const n = aptNamen(lauf('apt', ['list', '--upgradable']));
    return n.length && `apt: ${n.length} (${kurz(n)})`;
  });
  await versuch('Node', async () => {
    const liste = await (await fetch('https://nodejs.org/dist/index.json')).json();
    const neu = liste.find((r) => r.version.split('.')[0] === process.version.split('.')[0]);
    return neu && neu.version !== process.version && `Node ${process.version} → ${neu.version}${neu.security ? ' (Sicherheit!)' : ''}`;
  });
  await versuch('rclone', () => /yours is behind|latest:\s+\S+[\s\S]*upgrade:/i.test(lauf(`${process.env.HOME}/.local/bin/rclone`, ['version', '--check'])) && 'rclone: neue Version');
  return teile;
}

function pc() {
  const n = wingetNamen(lauf('winget', ['upgrade', '--disable-interactivity']));
  return n.length ? [`${n.length} Programme (${kurz(n)})`] : [];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const amPc = process.platform === 'win32';
  let teile;
  try { teile = amPc ? pc() : await server(); } catch (e) { teile = [`Prüfung fehlgeschlagen: ${e.message.slice(0, 100)}`]; }
  const text = teile.length ? teile.join(' · ') : 'Alles aktuell.';
  console.log(text);
  if (!process.argv.includes('--nur-zeigen')) lauf(process.execPath, [path.join(ROOT, 'kz.js'), 'melden', text.slice(0, 290), '--titel', `Updates ${amPc ? 'PC' : 'Server'}`]);
}
