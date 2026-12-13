import { test } from 'node:test';
import assert from 'node:assert';
import { plan } from '../scripts/bruecke-unix.js';

test('Brücken-Autostart: systemd-Dienst unter Linux, LaunchAgent unter macOS', () => {
  const l = plan('linux', '/home/a', '/usr/bin/node', '/home/a/mit leerzeichen');
  assert.equal(l.datei, '/home/a/.config/systemd/user/chico-signalbox-bruecke.service');
  assert.match(l.inhalt, /ExecStart="\/usr\/bin\/node" "\/home\/a\/mit leerzeichen\/scripts\/bruecke\.js"/);
  assert.match(l.inhalt, /Restart=always/);
  assert.deepEqual(l.neu.at(-1), ['systemctl', '--user', 'restart', 'chico-signalbox-bruecke']);
  const m = plan('darwin', '/Users/a', '/opt/homebrew/bin/node', '/Users/a/a&b');
  assert.equal(m.datei, '/Users/a/Library/LaunchAgents/cc.chico-signalbox.bruecke.plist');
  assert.match(m.inhalt, /<string>\/Users\/a\/a&amp;b\/scripts\/bruecke\.js<\/string>/);
  assert.match(m.inhalt, /KeepAlive/);
});
