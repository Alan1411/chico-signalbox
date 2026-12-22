import net from 'node:net';

/**
 * n verschiedene freie Ports vom Betriebssystem. Nicht selbst würfeln: fetch sperrt einige Ports
 * („bad port“, z. B. 6566, 6665–6669, 6697), und zwei Testdateien könnten denselben erwischen.
 */
export async function freiePorts(n = 1) {
  const server = await Promise.all(Array.from({ length: n }, () => new Promise((ok, nein) => {
    const s = net.createServer().once('error', nein).listen(0, '127.0.0.1', () => ok(s));
  })));
  const ports = server.map((s) => s.address().port);
  await Promise.all(server.map((s) => new Promise((ok) => s.close(ok))));
  return ports;
}
