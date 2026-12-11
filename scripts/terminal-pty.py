#!/usr/bin/env python3
# PTY-Helfer für das Server-Terminal (server/terminal.js). Nur Python-Standardbibliothek, Linux.
# Aufruf: terminal-pty.py <shell> <spalten> <zeilen>
# stdin  (vom Server): Frames [typ:1][länge:2 BE][daten]; typ 0 = Eingabe, typ 1 = Größe (spalten:2 BE, zeilen:2 BE)
# stdout (zum Server): rohe Ausgabe des Terminals
# Endet die Verbindung (stdin zu) oder die Shell, wird die Shell beendet und der Helfer endet mit.
import fcntl
import os
import pty
import select
import signal
import struct
import sys
import termios
import time


def groesse(fd, spalten, zeilen):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', max(zeilen, 1), max(spalten, 1), 0, 0))


def beenden(pid):
    for sig in (signal.SIGHUP, signal.SIGKILL):
        try:
            os.kill(pid, sig)
        except ProcessLookupError:
            return
        time.sleep(0.2)
        try:
            if os.waitpid(pid, os.WNOHANG)[0]:
                return
        except ChildProcessError:
            return


def ausliefern(fd, daten):
    while daten:
        n = os.write(fd, daten)
        daten = daten[n:]


def main():
    shell, spalten, zeilen = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    pid, fd = pty.fork()
    if pid == 0:
        os.execv(shell, [shell, '-l'])
    groesse(fd, spalten, zeilen)
    os.set_blocking(fd, False)
    eingabe = sys.stdin.fileno()
    ausgabe = sys.stdout.fileno()
    zum_shell = bytearray()  # noch nicht in das PTY geschriebene Eingabe (kein Blockieren, sonst Verklemmung)
    puffer = b''
    try:
        while True:
            # Zeitlimit: ein Hintergrundprozess (z. B. „sleep 300 &“) hält das PTY offen, auch wenn die Shell längst beendet ist
            lesbar, schreibbar, _ = select.select([eingabe, fd], [fd] if zum_shell else [], [], 0.5)
            try:
                shell_beendet = os.waitpid(pid, os.WNOHANG)[0] != 0
            except ChildProcessError:
                shell_beendet = True
            if shell_beendet:
                pid = None  # schon eingesammelt: nie mehr anfassen (die Nummer könnte neu vergeben werden)
                try:
                    while True:  # restliche Ausgabe noch ausliefern
                        daten = os.read(fd, 65536)
                        if not daten:
                            break
                        ausliefern(ausgabe, daten)
                except OSError:
                    pass
                break
            if fd in lesbar:
                try:
                    daten = os.read(fd, 65536)
                except (BlockingIOError, InterruptedError):
                    daten = None
                except OSError:  # Shell beendet (EIO)
                    break
                if daten == b'':
                    break
                if daten:
                    ausliefern(ausgabe, daten)
            if fd in schreibbar:
                try:
                    n = os.write(fd, zum_shell)
                    del zum_shell[:n]
                except (BlockingIOError, InterruptedError):
                    pass
                except OSError:
                    break
            if eingabe in lesbar:
                daten = os.read(eingabe, 65536)
                if not daten:
                    break
                puffer += daten
                while len(puffer) >= 3:
                    typ, laenge = puffer[0], struct.unpack('>H', puffer[1:3])[0]
                    if len(puffer) < 3 + laenge:
                        break
                    inhalt, puffer = puffer[3:3 + laenge], puffer[3 + laenge:]
                    if typ == 0:
                        zum_shell += inhalt
                    elif typ == 1 and laenge == 4:
                        groesse(fd, *struct.unpack('>HH', inhalt))
    finally:
        try:
            os.close(fd)  # Hangup an die Shell und ihre Vordergrundprozesse
        except OSError:
            pass
        if pid:
            beenden(pid)


if __name__ == '__main__':
    signal.signal(signal.SIGPIPE, signal.SIG_DFL)
    main()
