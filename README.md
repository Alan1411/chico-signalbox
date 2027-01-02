<div align="center">

<img src="docs/screenshots/banner.jpg" alt="Chico Signalbox as a lamp sign with snow on it, and the overview page of the app below" width="100%" />

[Website](https://chico-signalbox.cc) · **English** · [Deutsch](README.de.md) · [Polski](README.pl.md)

![Node 22.5+](https://img.shields.io/badge/Node-22.5%2B-339933)
![Platforms](https://img.shields.io/badge/runs%20on-Linux%20%C2%B7%20Windows%20%C2%B7%20macOS-555)
![Windows app](https://img.shields.io/badge/Windows%20app-native%20(Rust)-0078D6)
![License MIT](https://img.shields.io/badge/license-MIT-green)
[![Support me on Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/signalbox)

</div>

Chico Signalbox is a self-hosted board for working with coding AIs. You write down what Claude Code, Codex or Antigravity should do, keep track of your projects and see how many tokens they used. It runs on your own computer or server, with no cloud account and no tracking.

https://github.com/user-attachments/assets/ac50123f-d5af-441d-82f4-0ba80915f00a

[Video in full quality (19 MB)](https://github.com/Alan1411/chico-signalbox/releases/download/v0.3.41/chico-signalbox-video.mp4)

## What it does

All data in the screenshots is made up.

### Overview

One page for the day, and on a computer it fits without scrolling. At the top you type a new task. Below it, every lamp stands for the same number of tokens: the colour is the AI tool, the group is the project. Then come the next step of each project, the hours you worked and the latest changes. You can hide and rearrange all of it.

<img src="docs/screenshots/overview.webp" alt="Overview with a field for a new task, token lamps per project, next steps, working hours and recent changes" width="100%" />

### Inbox

Write down a task, idea, bug or question. Your AI picks it up, marks it as read and notes what it did.

<img src="docs/screenshots/inbox.webp" alt="Inbox with a field for new tasks and a list of tasks with their results" width="100%" />

### Projects

Status, progress and the next step for every project, as cards, table or kanban, with tasks, notes and history.

<img src="docs/screenshots/projects.webp" alt="Projects with status, next step and progress" width="100%" />

### Tokens

Usage per day, model and project, with cache share and estimated cost.

<img src="docs/screenshots/tokens.webp" alt="Token usage per day for Claude, Codex and Antigravity" width="100%" />

### Statistics

Commits, finished tasks and AI sessions per day, tasks per week and progress over time.

<img src="docs/screenshots/statistics.webp" alt="Statistics with activity over the year" width="100%" />

### Applications and deadlines

Two optional modules: keep track of job applications, and of subscriptions and dates that run out.

<p>
<img src="docs/screenshots/applications.webp" alt="Job applications with status and next step" width="49%" />
<img src="docs/screenshots/deadlines.webp" alt="Deadlines and subscriptions with prices" width="49%" />
</p>

<details>
<summary><b>All modules</b></summary>

Always on: overview, projects, inbox, settings. Turn everything else on or off in the first-time setup or in `config.json` under `module`, then restart the server.

| Module | What it does | Needs |
|---|---|---|
| `laeufe`, `tokens`, `statistik` | AI runs, token usage, statistics | |
| `bewerbungen`, `fristen` | job applications, deadlines and subscriptions | |
| `zwischenablage` | clipboard history and snippets | Windows for the watcher |
| `anmeldedaten` | encrypted password list | |
| `chats` | ask Claude on your PC. **Claude works without asking for confirmation.** | Claude Code |
| `dateien` | Files from Google Drive, iCloud, OneDrive, Dropbox, Nextcloud, SFTP, SMB, S3 and more ("Connect storage" on the Files page), share links | rclone |
| `rdp`, `terminal` | remote desktop, server terminal | server, guacd, python3 |
| `waechter`, `besucher` | attack detection, visitor counts | server |
| `briefing` | morning message to your phone | server |
| `praktikumCheck` | reads replies to applications from Gmail (off by default) | server, app password |
| `driveSicherung` | daily backup of your projects (off by default) | Windows |
| `server` | server status, website monitor, calendar subscription, MCP connection for Claude (off by default) | server |
| `converter` | convert images, PDF, audio, video and Office files on your own server, no outside service | ffmpeg, LibreOffice, poppler |

Chats, terminal and remote desktop stay locked until you turn them on under **Settings → Security**.

</details>

## Designs

Ten designs, all with round cards and lamps instead of lines. The web app and the apps for Windows, Linux and macOS look the same. Put the navigation on any side and add snow if you like. You can also build your own design file in the designer. The pictures here use Workshop, the default, with snow turned on.

<img src="docs/screenshots/designs.webp" alt="The same page in all ten designs, one strip each" width="100%" />

<details>
<summary><b>All ten designs, one by one</b></summary>

Workshop, Winter, Ember, Paper, Studio, Night train, Fusion, Departure board, Gallery, Pull

<p>
<img src="docs/screenshots/design-werkstatt.webp" alt="Workshop" width="49%" />
<img src="docs/screenshots/design-winter.webp" alt="Winter" width="49%" />
<img src="docs/screenshots/design-glut.webp" alt="Ember" width="49%" />
<img src="docs/screenshots/design-papier.webp" alt="Paper" width="49%" />
<img src="docs/screenshots/design-studio.webp" alt="Studio" width="49%" />
<img src="docs/screenshots/design-nachtzug.webp" alt="Night train" width="49%" />
<img src="docs/screenshots/design-fusion.webp" alt="Fusion" width="49%" />
<img src="docs/screenshots/design-tafel.webp" alt="Departure board" width="49%" />
<img src="docs/screenshots/design-galerie.webp" alt="Gallery" width="49%" />
<img src="docs/screenshots/design-sog.webp" alt="Pull" width="49%" />
</p>

</details>

## Install

| System | Get this | Then |
|---|---|---|
| Windows | `chico-signalbox-….exe` from the [latest release](https://github.com/Alan1411/chico-signalbox/releases/latest) | Run it. It asks how you want to use Signalbox. |
| Linux | `chico-signalbox-linux-x86_64.deb` (or `.tar.gz`) from the [latest release](https://github.com/Alan1411/chico-signalbox/releases/latest) | Enter the address of your Signalbox server. |
| macOS | `chico-signalbox-macos.dmg` from the [latest release](https://github.com/Alan1411/chico-signalbox/releases/latest) | Enter your server address. Allow the app under System Settings → Privacy & Security. |
| Server and web app, any system | `npx chico-signalbox` | The setup opens in your browser. |

- On Windows, choose "Local, on this PC" and the app installs the server itself (into `%LOCALAPPDATA%\ChicoSignalbox\server`, and downloads Node.js if it is missing). No terminal needed.
- The Linux and macOS apps are new and little tested. They connect to an existing server. For token numbers they need Node.js 22.5 or newer. The macOS app is not notarised.
- For `npx` you need [Node.js](https://nodejs.org) 22.5 or newer and Git. It puts Signalbox into `~/chico-signalbox` and opens `http://localhost:4321/einrichtung.html`, where you set your name, password and modules. To run it on your own domain, see [Install on your own server](#install-on-your-own-server).
- The macOS app also has a menu bar panel with open tasks, the inbox count, transparency, dark mode and the signal colour.

## Chat on the sign-in page

Settings → "Chat on the sign-in page": set a 4-digit PIN and anyone who knows it can read and write messages there without an account. Off until you set a PIN. Wrong PINs are limited (5 per address in 15 minutes, 30 a day in total), and so are messages.

## Cloud storage

Open the Files page and press "Connect storage". For Google Drive, OneDrive and Dropbox on a server you paste the text printed by `rclone authorize "drive"` (or `onedrive`, `dropbox`) run on your own PC. One storage is active at a time. iCloud is experimental: it needs your Apple password and 2FA code, Advanced Data Protection must be off, and you have to reconnect about every 30 days.

## Supported AI tools

| Tool | Read from | What is counted |
|---|---|---|
| Claude Code | `~/.claude/projects` | input, output, cache, model, project |
| Codex CLI | `~/.codex/sessions` | the same, plus the usage limit |
| Antigravity (experimental) | `~/.gemini/antigravity-cli` | input, output, model. Unofficial format, may break with updates |
| rtk | `rtk gain` | tokens saved |

Old chats count too, as long as their log files still exist. Claude Code deletes old ones by itself (by default after about 30 days).

## How it works

```mermaid
flowchart LR
    A["AI tools on your PC<br/>Claude Code · Codex · Antigravity"] --> B[PC bridge]
    B -->|numbers, clipboard| C[(Signalbox server<br/>JSON files)]
    C --> D[Web app]
    C --> E[Windows app]
    C -.->|optional| F[Phone notifications via ntfy]
```

1. Your AI tools write log files as usual. Nothing is installed into them.
2. The bridge reads them and sends the numbers to your server.
3. Web and Windows app show the same data, live.

In a local installation the server reads the logs directly.

## Privacy and security

| | |
|---|---|
| Your data stays with you | It lives on your computer or your own server. There is no service of ours behind it. |
| No prompts, no code | For token counting only numbers, time, model and project folder name are sent. |
| Clipboard | With the clipboard module on, copied content is sent to your server. Text that looks like a password or key, password managers and entries Windows excludes are skipped. |
| Login | Password, mandatory 2FA with your own domain. The server only listens on `127.0.0.1`. |
| Passwords tab | Encrypted with AES-256-GCM. The key is on the same server, so it protects copies and backups, not against full server access. |
| Signed updates | The Windows app only installs updates with a valid Ed25519 signature. |

## Install on your own server

First point an A record of your domain at the server. On Ubuntu:

```
sudo apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
npx chico-signalbox --modus domain
```

The script asks for domain and e-mail, checks DNS and, if you want, sets up Caddy (HTTPS), the firewall (ufw, the SSH port stays open) and a systemd service. It asks before installing anything. At the end it shows `https://your-domain/einrichtung.html?code=…`. The code works once and keeps anyone else from setting up your server first. From outside you need ports 22, 80 and 443.

### Connect the Windows app

Enter your server address and sign in. On a PC without a bridge the app sets one up by itself, with autostart.

Without the app, use the script (asks for address and API key from **Settings → Access**):

```
node scripts/bruecke-einrichten.js
```

Start later with `start.bat`, stop with `stop.bat`. If port 4321 is taken, the script suggests another one (`KZ_PORT` in `.env`).

### Updating and removing

| Command on the server | Does |
|---|---|
| `signalbox help` / `info` | list commands, show the installation |
| `signalbox health` | health check |
| `signalbox update` | new version including the Windows app, then restart |
| `signalbox restart` / `stop` / `logs` | control the service |
| `signalbox uninstall` | remove everything (asks first, **also deletes the data**) |

Without your own Linux server the Windows app gets updates from the GitHub releases. On Windows remove it under "Apps"; the uninstaller asks whether the data should go too.

### Terminal, remote desktop and notifications

Both are off in a new installation and only work with your own domain on a Linux server. Turn them on at your own risk, under **Settings → Security**. In the Windows app, **Settings → Set up remote desktop** sets up "My PC" (Windows Pro) and shows the command for the server; `sudo bash scripts/vps-rdp-einrichten.sh --desktop` installs a server desktop. For phone notifications enter an [ntfy](https://ntfy.sh) address and subscribe to the same channel in the ntfy app.

## Configuration

Your personal values (name, domain, paths, programs, modules) live in `config.json`, which is not in Git. See [config.example.json](config.example.json). Your own terminal commands go into `terminalBefehle` and replace the default list.

## Development

```
npm start
npm test
```

Windows app: `cargo build --release` in `windows-app`. Setup file (needs [Inno Setup 6](https://jrsoftware.org/isinfo.php)): `powershell -ExecutionPolicy Bypass -File windows-app\installer\bauen.ps1`.

Publishing: `node scripts/app-veroeffentlichen.js github "What's new"`. For your own builds create your own signing key first: `node scripts/app-veroeffentlichen.js schluessel`.

Structure, data formats and rules for AI agents are in [CLAUDE.md](CLAUDE.md) (German).

## Troubleshooting

<details>
<summary><b>Something does not work, where are the logs?</b></summary>

From the first start, Signalbox records what happens (opened pages, requests with timing, connections, updates, errors, crashes), on your own machines only. Windows, Linux and macOS app: **Settings → Error logs → Save logs** puts one file with the app, PC bridge and server logs in your downloads. Web: **Settings → Error logs**. On Windows you can also type `signalbox logs` in any terminal, the file opens by itself (Linux: `chico-signalbox logs`). On the server: `signalbox logs`.

Passwords, tokens and email addresses are removed. File names can appear, so take a quick look before you attach the file to an [issue](https://github.com/Alan1411/chico-signalbox/issues).

</details>

<details>
<summary><b>The token page stays empty</b></summary>

With your own server the numbers come from the PC bridge. Check that it is running (Windows app → Settings), wait a minute and press "Reload". The log is in `%LOCALAPPDATA%\ChicoSignalbox\bruecke\cache\bruecke.log`.

</details>

<details>
<summary><b>Windows warns about the app</b></summary>

The app and the setup file are not code-signed, so SmartScreen shows a warning.

</details>

<details>
<summary><b>Port 4321 is already in use</b></summary>

Set another `KZ_PORT` in `.env`.

</details>

## License

[MIT](LICENSE), © 2026 Chico. The libraries and fonts under `vendor/` and `windows-app/assets/` have their own licenses ([vendor/lizenzen](vendor/lizenzen), plus `vendor/*.LICENSE.txt`).

<p align="center">
<b>⭐ If Signalbox saves you time, please <a href="https://github.com/Alan1411/chico-signalbox">star it on GitHub</a>. It helps other developers find it.</b>
</p>

<p align="center">
<a href="https://ko-fi.com/signalbox"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support me on Ko-fi" /></a>
</p>
