// Design schon vor der Anmeldung wählen. Die Wahl gilt sofort hier und wird nach dem Login auf dem Server gespeichert (login.js).
import { LOOKS, STANDARD_LOOK, designAnwenden, looksLaden } from './design.js';

const reihe = document.getElementById('designs');
const jetzt = () => document.documentElement.dataset.look || STANDARD_LOOK;
const zeigen = () => reihe.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === jetzt())));
function bauen() {
 reihe.replaceChildren();
 for (const l of LOOKS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.id = l.id;
  b.title = l.name;
  b.setAttribute('aria-label', l.name);
  const [grund, , , signal] = l.vorschau;
  b.style.setProperty('--grund', grund);
  b.style.setProperty('--signal', signal);
  b.addEventListener('click', () => {
    designAnwenden({ look: l.id });
    localStorage.setItem('kz-wahl', l.id);
    zeigen();
  });
  reihe.append(b);
 }
 zeigen();
}
bauen();
window.addEventListener('kz-looks', bauen);
looksLaden();
