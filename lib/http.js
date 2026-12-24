'use strict';
// Téléchargement avec délai maximal, et cache mémoire partagé.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

async function get(url, { ms = 10000, ...opts } = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(ms), headers: { 'User-Agent': UA, ...opts.headers } });
  if (!res.ok) throw new Error(`${new URL(url).hostname} a répondu ${res.status}`);
  return res;
}

const store = new Map();
// Renvoie { value, at, stale }. En cas de panne, ressert la dernière valeur connue en la signalant (stale).
async function cached(key, ttl, load) {
  let e = store.get(key);
  if (!e) store.set(key, (e = {}));
  if (e.at && Date.now() - e.at < ttl) return { value: e.value, at: e.at, stale: false };
  if (!e.pending) {
    e.pending = load().then((v) => { e.value = v; e.at = Date.now(); }).finally(() => { e.pending = null; });
  }
  try {
    await e.pending;
    return { value: e.value, at: e.at, stale: false };
  } catch (err) {
    if (e.at) return { value: e.value, at: e.at, stale: true };
    store.delete(key);
    throw err;
  }
}

module.exports = { get, cached, clearCache: () => store.clear() };
