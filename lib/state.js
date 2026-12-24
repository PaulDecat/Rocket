'use strict';
// Données personnelles, gardées dans le dossier utilisateur : elles survivent aux mises à jour de Rocket.
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = process.env.ROCKET_HOME || path.join(os.homedir(), '.rocket');
const file = path.join(dir, 'donnees.json');
let state;

function load() {
  if (state) return state;
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) {
    if (e.code !== 'ENOENT') { try { fs.copyFileSync(file, file + '.abime'); } catch (_) { /* rien à sauver */ } }
    state = {};
  }
  return state;
}

function save(patch) {
  state = { ...load(), ...patch };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(state, null, 1), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

module.exports = { load, save };
