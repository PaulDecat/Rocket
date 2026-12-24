'use strict';
// Ouvre Rocket : démarre le serveur en arrière-plan s'il ne tourne pas déjà, puis affiche la page.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { version } = require('./package.json');

const PORTS = [4321, 4322, 4323, 4324, 4325];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function ping(port) {
  try {
    const j = await (await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1500) })).json();
    return j.app === 'rocket' ? j : null;
  } catch (e) { return null; }
}

async function start(port) {
  spawn(process.execPath, [path.join(__dirname, 'server.js')], { cwd: __dirname, detached: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, PORT: String(port) } }).unref();
  for (let i = 0; i < 25; i++) { await wait(200); if (await ping(port)) return true; }
  return false;
}

function show(url) {
  if (process.env.ROCKET_NO_BROWSER) return console.log(url);
  let cmd, args;
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    const exe = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe']
      .flatMap((p) => roots.map((r) => path.join(r, p))).find((p) => fs.existsSync(p));
    [cmd, args] = exe ? [exe, ['--app=' + url, '--start-maximized']] : ['cmd', ['/c', 'start', '', url]];
  } else [cmd, args] = [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => console.log('Ouvrez ' + url)).unref();
}

(async () => {
  for (const port of PORTS) {
    const running = await ping(port);
    if (running && running.version === version && running.dir === __dirname) return show(`http://localhost:${port}`);
    if (running) { // une ancienne version tourne encore : on la remplace
      await fetch(`http://127.0.0.1:${port}/api/quit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
      await wait(500);
    }
    if (await start(port)) return show(`http://localhost:${port}`);
  }
  console.error('Rocket n’a pas pu démarrer.');
  process.exitCode = 1;
})();
