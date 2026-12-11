// Fertige Befehle für die rechte Spalte im Terminal. Liegt bewusst unter server/ und kommt erst nach dem Entsperren über /api/terminal/befehle,
// weil die Liste Dienstnamen, Pfade und Ports des Servers verrät (web/ ist ohne Login abrufbar).
// Eigene Liste statt dieser: config.json → terminalBefehle (gleiches Format).
// Ein Klick fügt den Befehl nur ein; ausgeführt wird erst mit Enter. Jeder Eintrag: [Titel, Befehl, Erklärung, achtung?].
// achtung = true: der Befehl verändert etwas (stoppt, startet neu, sperrt). Die Liste enthält nichts, was Daten löscht und keinen Befehl zum Ausschalten des ganzen Servers.
// Befehle mit sudo fragen im Terminal nach dem sudo-Passwort. Einzelne eigene Befehle legt man in der Seite selbst an (data/terminalbefehle.json).
import { KONFIG } from './konfig.js';

const STANDARD = [
  { gruppe: 'Offene Ports und Sicherheit', befehle: [
    ['Alle lauschenden Ports mit Programm', 'sudo ss -tulnp', 'TCP und UDP. 127.0.0.1 = nur auf dem Server selbst erreichbar; * oder 0.0.0.0 = nach außen offen (wenn die Firewall es zulässt)'],
    ['Nur nach außen offene TCP-Ports', 'ss -tlnH | awk \'$4 !~ /^(127\\.|\\[::1\\])/ {print $4}\' | sort -u', 'Alles, was nicht nur lokal lauscht. Jeder Port hier sollte einen Grund haben'],
    ['Firewall (ufw) Regeln', 'sudo ufw status numbered', 'Was von außen erlaubt ist. Achtung: Docker-Ports umgehen ufw'],
    ['Docker: Container und Ports', 'sudo docker ps --format "table {{.Names}}\\t{{.Image}}\\t{{.Status}}\\t{{.Ports}}"', '0.0.0.0:PORT bedeutet: aus dem Internet erreichbar, auch wenn ufw den Port sperrt'],
    ['SSH-Einstellungen (wirksam)', 'sudo sshd -T | grep -E "^(port|permitrootlogin|passwordauthentication|pubkeyauthentication|maxauthtries) "', 'Sicher ist: permitrootlogin no (oder prohibit-password) und passwordauthentication no'],
    ['fail2ban: gesperrte IPs (SSH)', 'sudo fail2ban-client status sshd', 'Zeigt, wie viele Angreifer gerade gesperrt sind'],
    ['fail2ban: eine IP entsperren', 'sudo fail2ban-client set sshd unbanip DEINE-IP', 'DEINE-IP durch die Adresse ersetzen, zum Beispiel wenn du dich ausgesperrt hast', true],
    ['Fehlgeschlagene Logins (alle)', 'sudo lastb -n 20', 'Wer es mit falschem Passwort versucht hat'],
    ['Erfolgreiche Logins', 'last -n 15', 'Wer sich wann per SSH angemeldet hat'],
    ['Fehlgeschlagene SSH-Logins (Log)', 'sudo journalctl -u ssh -n 200 --no-pager | grep -i "failed" | tail -n 20'],
    ['Aktive Verbindungen von außen', 'ss -tnH state established | awk \'{print $3, $4}\' | grep -v "127.0.0.1" | head -n 30', 'Wer ist gerade verbunden (lokal : Port, Gegenstelle : Port)'],
  ] },
  { gruppe: 'Server-Zustand', befehle: [
    ['Laufzeit und Last', 'uptime'],
    ['Speicherplatz', 'df -h /', 'Wie voll die Platte ist'],
    ['Größte Ordner im Home', 'du -sh ~/* 2>/dev/null | sort -h | tail -n 10'],
    ['Arbeitsspeicher', 'free -h'],
    ['Prozesse live', 'top', 'Mit q beenden'],
    ['Größte Prozesse (RAM)', 'ps aux --sort=-%mem | head -n 10'],
    ['Wer ist angemeldet', 'who'],
    ['Uhrzeit und Zeitzone', 'timedatectl'],
    ['Server neu starten (alles!)', 'sudo reboot', 'Startet den ganzen Server neu: Alle Dienste und dieses Terminal sind einige Minuten weg. Dienste mit Autostart kommen von selbst wieder', true],
  ] },
  { gruppe: 'Kommandozentrale', befehle: [
    ['Status', 'systemctl --user status kommandozentrale --no-pager'],
    ['Log (letzte 100 Zeilen)', 'journalctl --user -u kommandozentrale -n 100 --no-pager'],
    ['Log live mitlesen', 'journalctl --user -u kommandozentrale -f', 'Mit Strg+C beenden'],
    ['Neu starten', 'systemctl --user restart kommandozentrale', 'Die Seite lädt danach kurz neu; dieses Terminal bricht ab', true],
    ['VPS-Claude: Status', 'systemctl --user status vps-claude --no-pager'],
    ['VPS-Claude: Log', 'journalctl --user -u vps-claude -n 100 --no-pager'],
    ['Datenordner: Größe', 'du -sh ~/kommandozentrale/data'],
    ['Projektordner', 'ls -la ~/kommandozentrale'],
  ] },
  { gruppe: 'Webserver (Caddy)', befehle: [
    ['Status', 'sudo systemctl status caddy --no-pager'],
    ['Konfiguration prüfen', 'sudo caddy validate --config /etc/caddy/Caddyfile', 'Immer vor „neu laden“ ausführen'],
    ['Konfiguration neu laden', 'sudo systemctl reload caddy', 'Übernimmt Änderungen an der Caddyfile ohne Unterbrechung', true],
    ['Log (letzte 100 Zeilen)', 'sudo journalctl -u caddy -n 100 --no-pager'],
  ] },
  { gruppe: 'Weitere Dienste', befehle: [
    ['Alle eigenen Dienste', 'systemctl --user list-units --type=service --no-pager'],
    ['Alle laufenden Systemdienste', 'systemctl list-units --type=service --state=running --no-pager'],
    ['Alle fehlgeschlagenen Dienste', 'systemctl --failed --no-pager', 'Leer = alles in Ordnung'],
  ] },
  { gruppe: 'Updates und System', befehle: [
    ['Verfügbare Updates', 'sudo apt update && apt list --upgradable', 'Zeigt nur an, installiert nichts'],
    ['Neustart nötig?', 'ls /var/run/reboot-required 2>/dev/null || echo "Kein Neustart nötig"'],
    ['Fehler im System-Log', 'sudo journalctl -p err -n 50 --no-pager'],
    ['Betriebssystem', 'cat /etc/os-release'],
  ] },
];

export const TERMINAL_BEFEHLE = KONFIG.terminalBefehle || STANDARD;
