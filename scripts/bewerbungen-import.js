#!/usr/bin/env node
// XLSX nur lesen (Python-Standardbibliothek); alle Schreibzugriffe laufen über kz.js im Netz-Modus.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BEWERBUNG_SPALTEN, BEWERBUNG_STATUS } from '../web/bewerbungen-modell.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function xlsxLesen(datei) {
  const python = String.raw`
import zipfile, xml.etree.ElementTree as E, json, sys, datetime, posixpath
n={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
with zipfile.ZipFile(sys.argv[1]) as z:
    ss=[]
    if 'xl/sharedStrings.xml' in z.namelist():
        ss=[''.join(x.itertext()) for x in E.fromstring(z.read('xl/sharedStrings.xml')).findall('s:si',n)]
    wb=E.fromstring(z.read('xl/workbook.xml'))
    sheet=next(x for x in wb.findall('s:sheets/s:sheet',n) if x.get('name')=='Bewerbungen')
    rid=sheet.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')
    rel=next(x for x in E.fromstring(z.read('xl/_rels/workbook.xml.rels')) if x.get('Id')==rid)
    target=rel.get('Target')
    target=target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/'+target)
    rows=[]
    for r in E.fromstring(z.read(target)).findall('s:sheetData/s:row',n):
        cells={}
        for c in r.findall('s:c',n):
            v=c.find('s:v',n); inline=c.find('s:is',n)
            text=''.join(inline.itertext()) if inline is not None else (v.text or '' if v is not None else '')
            if c.get('t')=='s': text=ss[int(text)]
            cells[''.join(x for x in c.get('r') if x.isalpha())]=text
        row=[cells.get(chr(65+i),'') for i in range(10)]
        if r.get('r')=='3': headers=row
        elif int(r.get('r'))>=4 and row[0] and row[1]:
            if row[7]:
                try: row[7]=datetime.datetime.strptime(row[7],'%d.%m.%Y').date().isoformat()
                except ValueError:
                    try: row[7]=datetime.date.fromisoformat(row[7]).isoformat()
                    except ValueError:
                        epoch=datetime.date(1904,1,1) if wb.find('s:workbookPr',n) is not None and wb.find('s:workbookPr',n).get('date1904') in ('1','true') else datetime.date(1899,12,30)
                        row[7]=(epoch+datetime.timedelta(days=float(row[7]))).isoformat()
            rows.append(row)
    print(json.dumps({'headers':headers,'rows':rows},ensure_ascii=False))
`;
  const r = spawnSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', python, datei], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, maxBuffer: 10 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(r.error?.message || r.stderr);
  const d = JSON.parse(r.stdout);
  if (JSON.stringify(d.headers) !== JSON.stringify(BEWERBUNG_SPALTEN.map(([, n]) => n))) throw new Error('Excel-Spalten entsprechen nicht der Vorlage');
  const nummern = new Set();
  return d.rows.map((row) => {
    const e = Object.fromEntries(BEWERBUNG_SPALTEN.map(([k], i) => [k, row[i]]));
    e.nr = Number(e.nr);
    if (!Number.isSafeInteger(e.nr) || e.nr < 1 || nummern.has(e.nr) || !BEWERBUNG_STATUS.includes(e.status)) throw new Error(`Ungültige Excel-Zeile: ${e.firma}`);
    nummern.add(e.nr);
    return e;
  });
}

function cli(args) {
  const r = spawnSync(process.execPath, [path.join(root, 'kz.js'), 'bewerbung', ...args, '--wer', 'codex', '--json'], { cwd: root, encoding: 'utf8' });
  if (r.error || r.status !== 0) throw new Error(r.error?.message || r.stderr);
  return JSON.parse(r.stdout);
}

export function importieren(eintraege, befehl = cli) {
  if (befehl(['liste']).length) throw new Error('Import abgebrochen: Bewerbungsliste auf dem VPS ist nicht leer. Keine Daten verändert.');
  for (const e of eintraege) {
    befehl(['neu', e.firma, ...Object.entries(e).filter(([k]) => k !== 'firma').flatMap(([k, v]) => [`--${k}=${v}`])]);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    try { process.loadEnvFile(path.join(root, '.env')); } catch {}
    if (!process.env.KZ_SERVER || !process.env.KZ_SCHLUESSEL || process.env.KZ_DATA) throw new Error('Import erfordert den Netz-Modus (KZ_SERVER + KZ_SCHLUESSEL, kein KZ_DATA)');
    const eintraege = xlsxLesen(process.argv[2] || path.join(process.env.USERPROFILE || process.env.HOME, 'Documents', 'Bewerbung', 'Praktikumsbewerbungen.xlsx'));
    importieren(eintraege);
    console.log(`${eintraege.length} Bewerbungen über kz.js importiert.`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
