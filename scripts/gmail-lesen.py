#!/usr/bin/env python3
# Liest Mails aus Gmail per IMAP, nur lesend: EXAMINE (read-only) und BODY.PEEK, nichts wird markiert, verschoben oder gesendet.
# Aufruf (von scripts/praktikum-check.js): GMAIL_BENUTZER=… GMAIL_APP_PASSWORT=… python3 gmail-lesen.py "<Gmail-Suche>"
# Ausgabe: JSON-Liste [{id, von, betreff, datum, text}] auf stdout. Nur Python-Standardbibliothek.
import email, email.policy, html, imaplib, json, os, re, sys


def text_von(m):
    teil = m.get_body(preferencelist=('plain', 'html'))
    if teil is None:
        return ''
    try:
        t = teil.get_content()
    except Exception:  # unbekannter Zeichensatz
        t = (teil.get_payload(decode=True) or b'').decode('utf-8', 'replace')
    if teil.get_content_type() == 'text/html':
        t = re.sub(r'(?is)<(style|script)\b.*?</\1>', ' ', t)
        t = html.unescape(re.sub(r'(?i)<br\s*/?>|</p>|</div>', '\n', t))
        t = re.sub(r'<[^>]+>', ' ', t)
    return t


imap = imaplib.IMAP4_SSL('imap.gmail.com', timeout=60)
imap.login(os.environ['GMAIL_BENUTZER'], os.environ['GMAIL_APP_PASSWORT'])
# „Alle Nachrichten“ hat je nach Sprache einen anderen Namen, erkennbar am Merkmal \All
zeile = next(z.decode() for z in imap.list()[1] if b'\\All' in z)
imap.select('"%s"' % re.search(r'"([^"]+)"\s*$', zeile).group(1), readonly=True)
suche = sys.argv[1].replace('\\', '\\\\').replace('"', '\\"')
uids = imap.uid('SEARCH', 'X-GM-RAW', '"%s"' % suche)[1][0].split()

mails = []
for uid in uids[-100:]:
    roh = imap.uid('FETCH', uid, '(BODY.PEEK[])')[1][0][1]
    m = email.message_from_bytes(roh, policy=email.policy.default)
    mails.append({
        'id': str(m['Message-ID'] or uid.decode()).strip(),
        'von': str(m['From'] or ''),
        'betreff': str(m['Subject'] or ''),
        'datum': str(m['Date'] or ''),
        'text': text_von(m)[:8000],
    })
imap.logout()
print(json.dumps(mails))
