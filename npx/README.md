# Chico Signalbox

**Your projects, your AI tasks and your token usage in one place.**

A self-hosted board where you write down what your AI (Claude Code, Codex, Antigravity) should do, and see what it used. Runs on your own computer or server. No cloud account, no tracking.

![Node 22.5+](https://img.shields.io/badge/Node-22.5%2B-339933)
![Platforms](https://img.shields.io/badge/runs%20on-Linux%20%C2%B7%20Windows%20%C2%B7%20macOS-555)
![License MIT](https://img.shields.io/badge/license-MIT-green)
[![Support me on Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/signalbox)

## Install

**Windows app (no terminal):** get it from the [latest release](https://github.com/Alan1411/chico-signalbox/releases/latest).

**Or with npx:**

```
npx chico-signalbox
```

On your own Linux server with a domain:

```
npx chico-signalbox --modus domain
```

You need [Node.js](https://nodejs.org) 22.5 or newer and Git.

This package is only the installer. It downloads Signalbox from [GitHub](https://github.com/Alan1411/chico-signalbox) and starts the setup.

## What you get

| | |
|---|---|
| 📋 **Projects and inbox** | tasks, notes and history, plus an inbox your AI works through |
| 📊 **Token usage** | per day, model and project, with estimated cost |
| 🏠 **Local first** | everything is readable JSON on your machine |
| 🖥️ **Two apps** | web app and native Windows app, in English, German and Polish |
| 🔒 **Security** | password and 2FA, signed updates, risky features off by default |

## Commands

On a Linux installation:

```
signalbox help | info | health | update | restart | stop | logs | uninstall
```

## Installer options

`npx chico-signalbox [folder] [--modus lokal|domain] [--sprache de|en]`

The default folder is `~/chico-signalbox`. It is a normal Git folder: your data stays there and `signalbox update` keeps working.

---

**Deutsch:** Installieren mit `npx chico-signalbox`, du brauchst Node.js 22.5+ und Git.

**Polski:** Instalacja przez `npx chico-signalbox`, potrzebne są Node.js 22.5+ i Git.

[GitHub](https://github.com/Alan1411/chico-signalbox) · [Website](https://chico-signalbox.cc) · MIT, © 2026 Chico
