import { describe, test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as claude from '../server/tokens/claude.js';
import * as codex from '../server/tokens/codex.js';
import * as agy from '../server/tokens/antigravity.js';

const ZEIT = '2026-10-19T10:15:00.000Z';
const ZEIT_MS = Date.parse(ZEIT);
const CWD = String.raw`C:\Projekte\Kommandozentrale`;

function envZurueck(name, wert) {
  if (wert === undefined) delete process.env[name];
  else process.env[name] = wert;
}

function claudeObj(id = 'msg-1', usage = {}, extra = {}) {
  return {
    type: 'assistant',
    timestamp: ZEIT,
    cwd: CWD,
    message: {
      id,
      model: 'claude-test',
      usage: {
        input_tokens: 100,
        output_tokens: 20,
        cache_creation_input_tokens: 30,
        cache_read_input_tokens: 40,
        ...usage,
      },
    },
    ...extra,
  };
}

function jsonl(...objekte) {
  return objekte.map((o) => JSON.stringify(o)).join('\n') + '\n';
}

function codexUsage(id, usage = {}, timestamp = ZEIT) {
  return {
    type: 'token_usage_record',
    timestamp,
    payload: {
      response_id: id,
      usage: {
        input_tokens: 100,
        cached_input_tokens: 40,
        cache_write_input_tokens: 5,
        output_tokens: 20,
        reasoning_output_tokens: 7,
        total_tokens: 120,
        ...usage,
      },
    },
  };
}

function tokenCount(usage, extra = {}) {
  return {
    type: 'event_msg',
    timestamp: ZEIT,
    payload: {
      type: 'token_count',
      info: { last_token_usage: usage },
      ...extra,
    },
  };
}

// Protobuf-Fixtures ohne zusätzliche Bibliothek.
function varint(n) {
  const bytes = [];
  do {
    const rest = n % 128;
    n = Math.floor(n / 128);
    bytes.push(rest + (n ? 128 : 0));
  } while (n);
  return Buffer.from(bytes);
}

function zahl(feld, wert) {
  return Buffer.concat([varint(feld * 8), varint(wert)]);
}

function block(feld, wert) {
  const bytes = Buffer.isBuffer(wert) ? wert : Buffer.from(wert);
  return Buffer.concat([
    varint(feld * 8 + 2),
    varint(bytes.length),
    bytes,
  ]);
}

describe('Token-Parser und Zusammenfassung', { concurrency: false }, () => {
  let tmp;
  let arbeitsordner;
  let projektZuordner;
  let zusammenfassen;

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-token-test-'));

    const namen = ['KZ_KEIN_SCAN', 'KZ_CACHE', 'KZ_DATA'];
    const vorher = Object.fromEntries(
      namen.map((name) => [name, process.env[name]]),
    );

    // index.js liest diese Variablen bereits bei der Modulevaluation.
    process.env.KZ_KEIN_SCAN = '1';
    process.env.KZ_CACHE = path.join(tmp, 'cache', 'tokens.json');
    process.env.KZ_DATA = path.join(tmp, 'data');

    try {
      ({ projektZuordner, zusammenfassen } =
        await import('../server/tokens/index.js'));
    } finally {
      for (const name of namen) envZurueck(name, vorher[name]);
    }
  });

  beforeEach(() => {
    arbeitsordner = fs.mkdtempSync(path.join(tmp, 'fall-'));
  });

  after(() => {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  function datei(name, inhalt) {
    const ziel = path.join(arbeitsordner, name);
    fs.mkdirSync(path.dirname(ziel), { recursive: true });
    fs.writeFileSync(ziel, inhalt);
    return ziel;
  }

  test('Claude liest alle Tokenarten getrennt', () => {
    assert.deepEqual(
      claude.zeileLesen(JSON.stringify(claudeObj())),
      ['msg-1', ZEIT_MS, 'claude-test', CWD, 100, 20, 30, 40],
    );

    assert.deepEqual(
      claude.zeileLesen(JSON.stringify(claudeObj('leer', {
        input_tokens: '100',
        output_tokens: null,
        cache_creation_input_tokens: null,
        cache_read_input_tokens: '40',
      }, { cwd: '' }))),
      ['leer', ZEIT_MS, 'claude-test', '', 0, 0, 0, 0],
    );
  });

  test('Claude ignoriert ungültige und synthetische Nachrichten', () => {
    const synthetisch = claudeObj();
    synthetisch.message.model = '<synthetic>';

    const ohneId = claudeObj();
    delete ohneId.message.id;

    const ohneUsage = claudeObj();
    delete ohneUsage.message.usage;

    for (const zeile of [
      '',
      '{kaputt',
      'null',
      JSON.stringify({ ...claudeObj(), type: 'user' }),
      JSON.stringify(claudeObj('x', {}, { timestamp: 'kein Datum' })),
      JSON.stringify(synthetisch),
      JSON.stringify(ohneId),
      JSON.stringify(ohneUsage),
    ]) {
      assert.equal(claude.zeileLesen(zeile), null);
    }
  });

  test('findet JSONL-Dateien einschließlich Unterordnern', () => {
    const a = datei('session.jsonl', '');
    const b = datei(path.join('projekt', 'subagents', 'agent.jsonl'), '');
    datei('ignorieren.json', '{}');

    const erwartet = [a, b].sort();
    assert.deepEqual(claude.dateienFinden(arbeitsordner).sort(), erwartet);
    assert.deepEqual(codex.dateienFinden(arbeitsordner).sort(), erwartet);
    assert.deepEqual(
      claude.dateienFinden(path.join(arbeitsordner, 'fehlt')),
      [],
    );
  });

  test('Claude liest inkrementell und behält unvollständiges UTF-8 zurück', async () => {
    const erste = jsonl(claudeObj('eins'));
    const zweite = Buffer.from(jsonl(
      claudeObj('zwei', {}, { cwd: String.raw`C:\Grüße\Projekt` }),
    ));
    const schnitt = zweite.indexOf(Buffer.from('ü')) + 1;
    assert.ok(schnitt > 0);

    const log = datei('claude.jsonl', Buffer.concat([
      Buffer.from(erste),
      zweite.subarray(0, schnitt),
    ]));

    const c1 = await claude.dateiLesen(log);
    assert.deepEqual(Object.keys(c1.saetze), ['eins']);
    assert.equal(c1.offset, Buffer.byteLength(erste));
    assert.equal(await claude.dateiLesen(log, c1), c1);

    fs.appendFileSync(log, zweite.subarray(schnitt));
    const c2 = await claude.dateiLesen(log, c1);

    assert.deepEqual(Object.keys(c2.saetze).sort(), ['eins', 'zwei']);
    assert.equal(c2.saetze.zwei[3], String.raw`C:\Grüße\Projekt`);
    assert.equal(c2.offset, fs.statSync(log).size);
    assert.deepEqual(Object.keys(c1.saetze), ['eins']);

    fs.appendFileSync(log, jsonl(claudeObj('eins', { output_tokens: 99 })));
    const c3 = await claude.dateiLesen(log, c2);
    assert.equal(Object.keys(c3.saetze).length, 2);
    assert.equal(c3.saetze.eins[5], 99);
    assert.equal(c2.saetze.eins[5], 20);

    fs.writeFileSync(log, '{}\n');
    const c4 = await claude.dateiLesen(log, c3);
    assert.deepEqual(c4.saetze, {});
    assert.equal(c4.offset, 3);
  });

  test('Claude toleriert kaputte Zeilen und Windows-Zeilenenden', async () => {
    const log = datei(
      'crlf.jsonl',
      '{kaputt}\r\n' + JSON.stringify(claudeObj()) + '\r\n',
    );
    const c = await claude.dateiLesen(log);
    assert.deepEqual(Object.keys(c.saetze), ['msg-1']);
    assert.equal(c.offset, fs.statSync(log).size);
  });

  test('Codex übernimmt Kontext und zieht gelesene Cache-Tokens vom Input ab', () => {
    const r = codex.textLesen(jsonl(
      { type: 'session_meta', payload: { cwd: CWD } },
      { type: 'turn_context', payload: { model: 'codex-test' } },
      codexUsage('r-1'),
      {
        type: 'turn_context',
        payload: { model: 'codex-neu', cwd: String.raw`D:\Anderes Projekt` },
      },
      codexUsage('r-2', { input_tokens: 10, cached_input_tokens: 40 }),
    ), 'rollout.jsonl');

    assert.deepEqual(
      r.saetze['r-1'],
      ['r-1', ZEIT_MS, 'codex-test', CWD, 60, 20, 5, 40],
    );
    assert.deepEqual(
      r.saetze['r-2'],
      [
        'r-2', ZEIT_MS, 'codex-neu',
        String.raw`D:\Anderes Projekt`, 0, 20, 5, 40,
      ],
    );
    assert.equal(r.limit, null);
  });

  test('Codex dedupliziert Response-IDs und bevorzugt neue Usage-Records', () => {
    const r = codex.textLesen(jsonl(
      tokenCount({ input_tokens: 999, output_tokens: 999, total_tokens: 1998 }),
      codexUsage('antwort'),
      codexUsage('antwort', { output_tokens: 25 }),
      codexUsage('null', { total_tokens: 0 }),
      codexUsage('datum', {}, 'ungültig'),
    ), 'rollout');

    assert.deepEqual(Object.keys(r.saetze), ['antwort']);
    assert.deepEqual(
      r.saetze.antwort,
      ['antwort', ZEIT_MS, 'unbekannt', '', 60, 25, 5, 40],
    );
  });

  test('Codex unterstützt alte token_count-Logs und liest Limits', () => {
    const r = codex.textLesen(jsonl(
      { type: 'session_meta', payload: { cwd: CWD } },
      tokenCount(
        {
          input_tokens: 80,
          cached_input_tokens: 30,
          output_tokens: 10,
          total_tokens: 90,
        },
        {
          rate_limits: {
            primary: {
              used_percent: 37,
              window_minutes: 300,
              resets_at: 1792400000,
            },
            plan_type: 'plus',
          },
        },
      ),
    ), 'alt.jsonl');

    assert.deepEqual(
      r.saetze['alt.jsonl:2'],
      ['alt.jsonl:2', ZEIT_MS, 'unbekannt', CWD, 50, 10, 0, 30],
    );
    assert.deepEqual(r.limit, {
      prozent: 37,
      fensterMin: 300,
      reset: 1792400000,
      plan: 'plus',
      zeit: ZEIT,
    });
  });

  test('Codex toleriert kaputte Zeilen und vergibt Ersatz-IDs', () => {
    const o = codexUsage('entfernen', {
      input_tokens: '100',
      cached_input_tokens: null,
      cache_write_input_tokens: '5',
      output_tokens: null,
    });
    delete o.payload.response_id;

    const r = codex.textLesen(
      '{kaputt}\nnull\n' + JSON.stringify(o),
      'datei',
    );
    assert.deepEqual(
      r.saetze['datei:3'],
      ['datei:3', ZEIT_MS, 'unbekannt', '', 0, 0, 0, 0],
    );
    assert.deepEqual(codex.textLesen(''), { saetze: {}, limit: null });
  });

  test('Codex verwendet unveränderten Cache und liest Änderungen neu', async () => {
    const log = datei('codex.jsonl', jsonl(codexUsage('eins')));
    const c1 = await codex.dateiLesen(log);
    assert.equal(await codex.dateiLesen(log, c1), c1);

    fs.appendFileSync(log, jsonl(codexUsage('zwei')));
    const c2 = await codex.dateiLesen(log, c1);
    assert.deepEqual(Object.keys(c2.saetze).sort(), ['eins', 'zwei']);
    assert.deepEqual(Object.keys(c1.saetze), ['eins']);

    fs.writeFileSync(log, '');
    const c3 = await codex.dateiLesen(log, c2);
    assert.deepEqual(c3.saetze, {});
    assert.equal(c3.size, 0);
  });

  test('ordnet Windows-Pfade dem längsten passenden Projektordner zu', () => {
    const zuordnen = projektZuordner([
      { id: 'basis', ordner: String.raw`C:\Repos\App` },
      { id: 'unterprojekt', ordner: String.raw`C:\Repos\App\Pakete\UI` },
      { id: 'ohne-ordner', ordner: null },
    ]);

    assert.equal(zuordnen('c:/repos/APP/'), 'basis');
    assert.equal(
      zuordnen(String.raw`C:\Repos\App\Pakete\UI\src`),
      'unterprojekt',
    );
    assert.equal(zuordnen(String.raw`C:\Repos\Application`), '~Application');
    assert.equal(zuordnen(String.raw`D:\Sonstiges\Werkzeug`), '~Werkzeug');
    assert.equal(zuordnen(''), '~ohne');
    assert.equal(zuordnen(undefined), '~ohne');
    assert.equal(
      zuordnen(String.raw`C:\scratch-workspaces\Session`),
      '~ohne',
    );
    assert.equal(zuordnen(String.raw`C:\Temp\Session`), '~ohne');
    assert.equal(zuordnen('c:/repos/APP/'), 'basis');
  });

  test('fasst lokal zusammen und dedupliziert IDs je KI über Dateien hinweg', () => {
    // Lokale Zeit statt einer festen UTC-Stunde: unabhängig von TZ.
    const zeit = new Date(2026, 9, 19, 10, 15).getTime();
    const eins = ['gleich', zeit, 'modell', CWD, 10, 20, 1, 3];
    const zwei = ['zweite', zeit, 'modell', CWD, 2, 3, 0, 1];
    const c = {
      claude: {
        'a.jsonl': { saetze: { eins, zwei } },
        'b.jsonl': { saetze: { kopie: eins } },
      },
      codex: {
        'c.jsonl': {
          saetze: {
            eins: ['gleich', zeit, 'modell', CWD, 5, 6, 0, 7],
          },
        },
      },
      antigravity: {
        'd.db': {
          saetze: {
            eins: ['gleich', zeit, 'gemini', CWD, 8, 9, 0, 0],
          },
        },
      },
    };

    const r = zusammenfassen(c, [{ id: 'kz', ordner: CWD }]);
    assert.deepEqual(r.zeilen, [
      ['2026-10-19', 10, 'claude', 'modell', 'kz', 12, 23, 1, 4, 2],
      ['2026-10-19', 10, 'codex', 'modell', 'kz', 5, 6, 0, 7, 1],
      ['2026-10-19', 10, 'antigravity', 'gemini', 'kz', 8, 9, 0, 0, 1],
    ]);
    assert.deepEqual(r.sitzungen, { '2026-10-19': 3 });
    assert.deepEqual(zusammenfassen({}, []), { zeilen: [], sitzungen: {} });
  });

  test('trennt Stunden, Modelle, Projekte und Tage', () => {
    const satz = (id, tag, stunde, modell, cwd) => [
      id, new Date(2026, 9, tag, stunde, 15).getTime(),
      modell, cwd, 1, 2, 0, 0,
    ];
    const r = zusammenfassen({
      claude: {
        'eine-session': {
          saetze: {
            a: satz('a', 19, 10, 'm1', CWD),
            b: satz('b', 19, 11, 'm1', CWD),
            c: satz('c', 19, 10, 'm2', CWD),
            d: satz('d', 19, 10, 'm1', ''),
            e: satz('e', 20, 10, 'm1', CWD),
          },
        },
      },
    }, [{ id: 'kz', ordner: CWD }]);

    assert.equal(r.zeilen.length, 5);
    assert.ok(r.zeilen.every((z) => z[9] === 1));
    assert.equal(r.zeilen.filter((z) => z[4] === '~ohne').length, 1);
    assert.deepEqual(r.sitzungen, {
      '2026-10-19': 1,
      '2026-10-20': 1,
    });
  });

  test('Protobuf liest Varints, wiederholte Felder und feste Breiten', () => {
    const feste64 = Buffer.alloc(8, 1);
    const feste32 = Buffer.alloc(4, 2);
    const r = agy.pb(Buffer.concat([
      zahl(1, 150),
      zahl(1, 2),
      block(2, 'Hallo'),
      varint(3 * 8 + 1), feste64,
      varint(4 * 8 + 5), feste32,
    ]));

    assert.deepEqual(r[1], [150, 2]);
    assert.equal(r[2][0].toString('utf8'), 'Hallo');
    assert.deepEqual(r[3][0], feste64);
    assert.deepEqual(r[4][0], feste32);
    assert.throws(() => agy.pb(Buffer.from([0x80])), /Ende/);
    assert.throws(() => agy.pb(Buffer.from([0x0b])), /Protobuf-Typ 3/);
  });

  test('Antigravity liest Ordnerkarte und findet Datenbanken', () => {
    datei('history.jsonl', [
      '{kaputt}',
      JSON.stringify({ conversationId: 's1', workspace: 'alt' }),
      JSON.stringify({ conversationId: 's1', workspace: CWD }),
      JSON.stringify({ conversationId: 's2' }),
    ].join('\n'));
    const db = datei(path.join('conversations', 's1.db'), '');
    datei(path.join('conversations', 'ignorieren.txt'), '');

    assert.deepEqual(agy.ordnerKarte(arbeitsordner), { s1: CWD });
    assert.deepEqual(agy.dateienFinden(arbeitsordner), [db]);
    assert.deepEqual(agy.ordnerKarte(path.join(arbeitsordner, 'fehlt')), {});
    assert.deepEqual(agy.dateienFinden(path.join(arbeitsordner, 'fehlt')), []);
  });

  test('Antigravity liest SQLite-Metadaten und ignoriert unbrauchbare Schritte', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const ziel = path.join(arbeitsordner, 'session.db');
    const db = new DatabaseSync(ziel);
    const sekunden = ZEIT_MS / 1000;

    const metadata = (input, output, zeit = sekunden) => Buffer.concat([
      block(1, zahl(1, zeit)),
      block(9, Buffer.concat([zahl(2, input), zahl(3, output)])),
    ]);

    try {
      db.exec(`
        CREATE TABLE gen_metadata (idx INTEGER, data BLOB);
        CREATE TABLE steps (idx INTEGER, metadata BLOB);
      `);
      db.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(
        1,
        block(3, block(28, 'gemini-test')),
      );

      const insert = db.prepare(
        'INSERT INTO steps (idx, metadata) VALUES (?, ?)',
      );
      insert.run(1, metadata(123, 45));
      insert.run(2, metadata(0, 0));
      insert.run(3, metadata(10, 20, 0));
      insert.run(4, Buffer.from([0x80]));
      insert.run(5, null);
    } finally {
      db.close();
    }

    const c = await agy.dateiLesen(ziel, undefined, { session: CWD });
    assert.deepEqual(c.saetze, {
      'session:1': [
        'session:1', ZEIT_MS, 'gemini-test', CWD, 123, 45, 0, 0,
      ],
    });
    assert.equal(await agy.dateiLesen(ziel, c, { session: CWD }), c);

    const ohneOrdner = await agy.dateiLesen(ziel, undefined, {});
    assert.equal(ohneOrdner.saetze['session:1'][3], '');
  });
});

// Ergänzt von Claude nach dem Codex-Review: wiederholte token_count-Meldung nicht doppelt zählen
test('Codex zählt wiederholte token_count-Meldungen nur einmal', async () => {
  const codex = await import('../server/tokens/codex.js');
  const meldung = (gesamt) => JSON.stringify({ timestamp: '2026-10-19T10:00:00.000Z', type: 'event_msg', payload: { type: 'token_count',
    info: { total_token_usage: { total_tokens: gesamt }, last_token_usage: { input_tokens: 100, cached_input_tokens: 0, output_tokens: 20, total_tokens: 120 } } } });
  const r = codex.textLesen([meldung(120), meldung(120), meldung(240)].join('\n'), 'x.jsonl');
  assert.equal(Object.keys(r.saetze).length, 2);
});
