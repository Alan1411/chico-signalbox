#!/bin/bash
# Portscan-Erkennung für den Wächter. Einmal mit sudo auf dem VPS (selbst starten):
#   ssh -t benutzer@server "sudo bash ~/kommandozentrale/scripts/vps-waechter-einrichten.sh"
# Ein kleiner Dienst liest mit tcpdump nur die Verbindungsanfragen (SYN) auf andere Ports als 22/80/443/22000 mit und
# schreibt Absender-IP und Port nach /run/kz-scan.log. Er liest nur mit, ändert nichts an der Firewall.
# Kein Firewall-Log: der VPS ist ein LXC-Container, dort landen die Meldungen von iptables/ufw nirgends.
# Entfernen: sudo systemctl disable --now kz-scanlog && sudo rm /etc/systemd/system/kz-scanlog.service /usr/local/sbin/kz-scanlog
set -euo pipefail
command -v tcpdump >/dev/null || apt-get install -y tcpdump

# Erst den alten Dienst stoppen: Die erste Fassung nimmt dabei ihre (wirkungslose) Firewall-Regel selbst wieder weg
systemctl stop kz-scanlog 2>/dev/null || true

# Liegt absichtlich in /usr/local/sbin: root darf nichts ausführen, was der normale Benutzer ändern kann
cat > /usr/local/sbin/kz-scanlog <<'SKRIPT'
#!/bin/bash
set -euo pipefail
netz=$(ip route show default | awk '{print $5; exit}')
# IPv4 und IPv6: nur reine SYN-Pakete (neue Verbindungsversuche)
filter='((ip and tcp[tcpflags] & (tcp-syn|tcp-ack) == tcp-syn) or (ip6 and ip6[6] == 6 and ip6[53] & 0x12 == 0x02))
        and not (dst port 22 or dst port 80 or dst port 443 or dst port 22000)'
umask 022
tcpdump -i "$netz" -Q in -n -l -t "$filter" |
  sed -u -nE 's/^IP6? ([0-9a-fA-F.:]+)\.[0-9]+ > [0-9a-fA-F.:]+\.([0-9]+): .*/KZSCAN SRC=\1 DPT=\2/p' > /run/kz-scan.log
SKRIPT
chmod 755 /usr/local/sbin/kz-scanlog

cat > /etc/systemd/system/kz-scanlog.service <<'DIENST'
[Unit]
Description=Kommandozentrale: Portscan-Protokoll
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/local/sbin/kz-scanlog
Restart=always
RestartSec=10
# Datei einmal am Tag neu beginnen, damit /run nicht vollläuft
RuntimeMaxSec=1d

[Install]
WantedBy=multi-user.target
DIENST

systemctl daemon-reload
systemctl enable kz-scanlog
systemctl restart kz-scanlog
sleep 5
systemctl is-active kz-scanlog
echo "Bisher mitgeschrieben: $(wc -l < /run/kz-scan.log) Zeilen (im Internet kommen meist nach wenigen Minuten welche)"
echo "Fertig."
