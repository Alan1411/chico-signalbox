<div align="center">

# Chico Signalbox

**English** · [Deutsch](README.de.md) · [Polski](README.pl.md)

### Your projects, your AI tasks and your token usage in one place

A self-hosted board where you write down what your AI (Claude Code, Codex, Antigravity) should do, and see what it used. Runs on your own computer or server. No cloud account, no tracking.

![Node 22.5+](https://img.shields.io/badge/Node-22.5%2B-339933)
![Platforms](https://img.shields.io/badge/runs%20on-Linux%20%C2%B7%20Windows%20%C2%B7%20macOS-555)
![Windows app](https://img.shields.io/badge/Windows%20app-native%20(Rust)-0078D6)
![License MIT](https://img.shields.io/badge/license-MIT-green)
[![Support me on Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/signalbox)

<img src="docs/screenshots/overview.png" alt="Overview page of the Windows app" width="820" />

<sub>The screenshots show the German interface. English is the default.</sub>

</div>

---

## ⚡ Quick start

**Windows app (no terminal):** download `chico-signalbox-….exe` (x86_64) from the [latest release](https://github.com/Alan1411/chico-signalbox/releases/latest) and run it. On first start it asks how you want to use Signalbox. For "Local, on this PC" it installs the server itself (into `%LOCALAPPDATA%\ChicoSignalbox\server`, downloads Node.js if missing) and opens the first-time setup in your browser.

**Linux and macOS app (new, little tested):** `chico-signalbox-linux-x86_64.deb` or `chico-signalbox-macos.dmg` from the [latest release](https://github.com/Alan1411/chico-signalbox/releases/latest). It connects to an existing Signalbox server. The PC bridge for token numbers needs Node.js 22.5 or newer. The macOS app is not notarised, so allow it under System Settings → Privacy & Security.

**Or with npx** (Windows, Linux, macOS; needs [Node.js](https://nodejs.org) 22.5 or newer and Git):

```
npx chico-signalbox
```

This downloads Signalbox with Git into `~/chico-signalbox` and starts the setup.

The setup starts the server and opens your browser (`http://localhost:4321/einrichtung.html`). There you set your name, password and modules, done.

**What you get**

- 📋 Projects with tasks, notes and history, plus an inbox your AI works through
- 📊 Token usage per day, model and project, with estimated cost
- 🏠 Local first: everything is readable JSON on your machine
- 🖥️ Web app and a native Windows app, in English, German and Polish

---

## ✨ Features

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

Chats, terminal and remote desktop stay locked until you turn them on under **Settings → Security**.

---

## 🖼️ Preview

**Tokens**: totals, cache share, estimated cost and the history per day

<img src="docs/screenshots/tokens.png" alt="Token page with totals and a chart per day" width="820" />

---

## 🔌 Supported AI tools

| Tool | Read from | What is counted |
|---|---|---|
| **Claude Code** | `~/.claude/projects` | input, output, cache, model, project |
| **Codex CLI** | `~/.codex/sessions` | the same, plus the usage limit |
| **Antigravity** (experimental) | `~/.gemini/antigravity-cli` | input, output, model. Unofficial format, may break with updates |
| **rtk** | `rtk gain` | tokens saved |

Old chats count too, as long as their log files still exist. Claude Code deletes old ones by itself (by default after about 30 days).

---

## 🏗️ How it works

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

---

## 🛡️ Privacy and security

| | |
|---|---|
| **Your data stays with you** | It lives on your computer or your own server. There is no service of ours behind it. |
| **No prompts, no code** | For token counting only numbers, time, model and project folder name are sent. |
| **Clipboard** | With the clipboard module on, copied content is sent to your server. Text that looks like a password or key, password managers and entries Windows excludes are skipped. |
| **Login** | Password, mandatory 2FA with your own domain. The server only listens on `127.0.0.1`. |
| **Passwords tab** | Encrypted with AES-256-GCM. The key is on the same server, so it protects copies and backups, not against full server access. |
| **Signed updates** | The Windows app only installs updates with a valid Ed25519 signature. |

---

## 📦 Install on your own server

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

---

## ⚙️ Configuration

Your personal values (name, domain, paths, programs, modules) live in `config.json`, which is not in Git. See [config.example.json](config.example.json). Your own terminal commands go into `terminalBefehle` and replace the default list.

---

## 🛠️ Development

```
npm start
npm test
```

Windows app: `cargo build --release` in `windows-app`. Setup file (needs [Inno Setup 6](https://jrsoftware.org/isinfo.php)): `powershell -ExecutionPolicy Bypass -File windows-app\installer\bauen.ps1`.

Publishing: `node scripts/app-veroeffentlichen.js github "What's new"`. For your own builds create your own signing key first: `node scripts/app-veroeffentlichen.js schluessel`.

Structure, data formats and rules for AI agents are in [CLAUDE.md](CLAUDE.md) (German).

---

## 🔧 Troubleshooting

<details>
<summary><b>The token page stays empty</b></summary>

With your own server the numbers come from the PC bridge. Check that it is running (Windows app → Settings), wait a minute and press "Reload". The log is in `%LOCALAPPDATA%\ChicoSignalbox\bruecke\cache\bruecke.log`.

</details>

<details>
<summary><b>Windows warns about the setup file</b></summary>

The setup file is not code-signed, so SmartScreen shows a warning.

</details>

<details>
<summary><b>Port 4321 is already in use</b></summary>

Set another `KZ_PORT` in `.env`.

</details>

---

## License

[MIT](LICENSE), © 2026 Chico. The libraries and fonts under `vendor/` and `windows-app/assets/` have their own licenses ([vendor/lizenzen](vendor/lizenzen), plus `vendor/*.LICENSE.txt`).
