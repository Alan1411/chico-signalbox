#!/usr/bin/env node
// npx chico-signalbox [folder] [setup options]: only downloads with Git and starts setup.js.
// The installation stays a normal Git folder, so data survives and "signalbox update" keeps working.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repo = process.env.KZ_REPO || 'https://github.com/Alan1411/chico-signalbox';
const args = process.argv.slice(2);
const folder = path.resolve(args[0] && !args[0].startsWith('-') ? args.shift() : path.join(os.homedir(), 'chico-signalbox'));
const stop = (text) => { console.error(text); process.exit(1); };
const run = (cmd, a, cwd) => spawnSync(cmd, a, { cwd, stdio: 'inherit' });

if (+process.versions.node.split('.')[0] < 22) stop('Chico Signalbox needs Node.js 22.5 or newer: https://nodejs.org');
if (!fs.existsSync(path.join(folder, 'setup.js'))) {
  if (fs.existsSync(folder) && fs.readdirSync(folder).length) stop(`${folder} is not empty. Choose another folder: npx chico-signalbox <folder>`);
  const r = run('git', ['clone', repo, folder]);
  if (r.error) stop('Git is missing. Install it first: https://git-scm.com');
  if (r.status !== 0) stop('Download failed. The repository is private: sign in to GitHub with an account that has access.');
} else console.log(`Already installed in ${folder}, running the setup again. Update with: signalbox update`);
process.exit(run(process.execPath, ['setup.js', ...args], folder).status ?? 1);
