# Chico Signalbox

A web app for projects, tasks and an inbox where you write what your AI (Claude Code, Codex, Antigravity) should do. Plus token usage, statistics, deadlines, clipboard history and more if you want it. All data is stored as readable JSON on your own computer or server. No tracking.

The web app, the Windows app and the setup are available in English (default), German and Polish.

## Install

By Chico. Runs on Linux (Ubuntu), Windows and macOS. You need [Node.js](https://nodejs.org) 22.5 or newer and Git. There are no npm packages.

Ubuntu:

```
sudo apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
git clone https://github.com/Alan1411/chico-signalbox
cd chico-signalbox
node setup.js
```

The script only handles the technical part (port, and with a domain also the service, HTTPS and firewall) and asks before installing anything. At the end it shows a link to the **first-time setup**. There you set your name, password, 2FA (QR code) and modules in the browser. You can run the script again at any time, your data stays.

### Local (your computer only)

```
node setup.js --modus lokal
npm start
```

Then open the link from the terminal (`http://localhost:4321/einrichtung.html`). 2FA is optional, server modules are hidden.

### With your own domain (Linux server)

First point an A record at your server. Then on the server:

```
node setup.js --modus domain
```

The script asks for domain and e-mail, checks DNS and, if you want, sets up Caddy (HTTPS), the firewall (ufw, the SSH port stays open) and a systemd service. At the end it shows `https://your-domain/einrichtung.html?code=…`. The code works once and keeps anyone else from setting up your server first. With a domain, 2FA is mandatory. The server itself only listens on `127.0.0.1`; from outside you need ports 22, 80 and 443.

### Windows app

On first start the app asks how you want to use Chico Signalbox:

- **Local, on this PC:** the app installs the server itself (into `%LOCALAPPDATA%\ChicoSignalbox\server`, downloads Node.js if missing), starts it and opens the first-time setup in your browser. No Git or terminal needed.
- **Local, on another computer:** instructions in the app.
- **With your own domain:** instructions in the app.

If you already have a server, enter its address and sign in with your password. On a PC without a bridge the app then sets one up by itself, with autostart.

Build the setup file (with [Inno Setup 6](https://jrsoftware.org/isinfo.php)): first `cargo build --release` in `windows-app`, then `powershell -ExecutionPolicy Bypass -File windows-app\installer\bauen.ps1`.

## Updating and removing

- **Commands on the server:** `signalbox help | info | health | update | restart | stop | logs | uninstall`.
- **Update:** on the server run `signalbox update`. It fetches the new version including the Windows app and restarts; the app then tells you about the update. Without your own Linux server the app gets updates from the GitHub releases.
- **Remove:** on the server `signalbox uninstall` (asks first, also deletes the data). On Windows use "Apps"; the uninstaller stops everything and asks whether the data should go too.

Publishing: `node scripts/app-veroeffentlichen.js github "What's new"`. If you distribute your own builds, create your own signing key with `node scripts/app-veroeffentlichen.js schluessel`.

## Terminal, remote desktop and phone notifications

Under **Settings → Security** (web and Windows app). Terminal and remote desktop are off in a new installation and only work with your own domain on a Linux server. Turn them on at your own risk. To set up: in the Windows app **Settings → Set up remote desktop**. The app sets up "My PC" itself (Windows Pro) and shows you a command for the server; `sudo bash scripts/vps-rdp-einrichten.sh --desktop` installs the server desktop. For notifications on your phone, enter an [ntfy](https://ntfy.sh) address there and subscribe to the same channel in the ntfy app.

## Modules

Always on: overview, projects, inbox, settings. Turn everything else on or off in the first-time setup or in `config.json` under `module`, then restart the server.

| Module | What it does | Needs |
|---|---|---|
| `laeufe`, `tokens`, `statistik` | AI runs, token usage, statistics | |
| `bewerbungen`, `fristen` | job applications, deadlines and subscriptions | |
| `zwischenablage` | clipboard history and snippets | Windows for the watcher |
| `anmeldedaten` | encrypted password list | |
| `chats` | ask Claude on your PC. **Claude works without asking for confirmation.** | Claude Code |
| `dateien` | Google Drive, share links | server, rclone |
| `rdp`, `terminal` | remote desktop, server terminal | server, guacd, python3 |
| `waechter`, `besucher` | attack detection, visitor counts | server |
| `briefing` | morning message to your phone | server |
| `praktikumCheck` | reads replies to applications from Gmail (off by default) | server, app password |
| `driveSicherung` | daily backup of your projects (off by default) | Windows |

Chats, terminal and remote desktop additionally stay locked until you turn them on under Settings → Security.

## config.json

Your personal values (name, domain, paths, programs, modules) live in `config.json`. The file is not in Git. There is an example in [config.example.json](config.example.json). Your own terminal commands go into a list under `terminalBefehle` and replace the default list.

## Connecting a Windows PC by hand

The PC bridge sends token counts and the clipboard and, if you want, opens folders and programs on your PC. The Windows app sets it up by itself. Without the app, use the script (asks for address and API key, checks both, writes `.env`, sets up autostart if you want and starts the bridge):

```
node scripts/bruecke-einrichten.js
```

Create the key in the browser under Settings → Access. Start later with `start.bat`, stop with `stop.bat`. If something already uses port 4321 on the PC, the script suggests another one (`KZ_PORT` in `.env`).

## Development

```
npm start
npm test
```

Structure, data formats and rules for AI agents are in [CLAUDE.md](CLAUDE.md) (German).

## License

[MIT](LICENSE), © 2026 Chico. The libraries and fonts under `vendor/` and `windows-app/assets/` have their own licenses ([vendor/lizenzen](vendor/lizenzen), plus `vendor/*.LICENSE.txt`).
