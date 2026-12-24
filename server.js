'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const markets = require('./lib/markets');
const news = require('./lib/news');
const daily = require('./lib/daily');
const ai = require('./lib/ai');
const state = require('./lib/state');
const { version } = require('./package.json');

const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };
const PARIS = { name: 'Paris', lat: 48.8534, lon: 2.3488 };
const KEPT = ['watch', 'todos', 'seen', 'open', 'theme', 'recipes', 'dividend'];

const publicState = () => {
  const s = state.load();
  return { ...Object.fromEntries(KEPT.map((k) => [k, s[k]])), hasKey: !!s.geminiKey };
};
const key = () => state.load().geminiKey;

const routes = {
  'GET /api/ping': () => ({ app: 'rocket', version, dir: __dirname }),
  'GET /api/state': publicState,
  'POST /api/state': (q, b) => { state.save(Object.fromEntries(KEPT.filter((k) => k in b).map((k) => [k, b[k]]))); return { ok: true }; },
  'POST /api/key': (q, b) => { state.save({ geminiKey: String(b.key || '').trim() }); return { hasKey: !!key() }; },
  'GET /api/markets': async () => ({ items: await markets.getMarkets(state.load().watch), at: Date.now() }),
  'GET /api/history': (q) => markets.history(q.get('symbol'), q.get('range')),
  'GET /api/symbols': async (q) => ({ items: await markets.search(q.get('q')) }),
  'GET /api/dividends': (q) => markets.dividends(q.get('symbol')),
  'GET /api/news': (q) => news.getNews(q.get('cat')),
  'GET /api/weather': () => daily.weather(state.load().city || PARIS),
  'POST /api/city': async (q, b) => { const city = await daily.geocode(b.name); state.save({ city }); return city; },
  'GET /api/world-recipe': daily.worldRecipe,
  'POST /api/ask': (q, b) => ai.ask(key(), b.history),
  'POST /api/briefing': async () => {
    const [m, t, p] = await Promise.allSettled([markets.getMarkets(), news.getNews('tech'), news.getNews('france')]);
    const lines = [];
    if (m.status === 'fulfilled') lines.push('MARCHÉS', ...m.value.filter((x) => !x.error && x.changePct != null).map((x) => `${x.name} : ${x.price} (${x.changePct.toFixed(2)} % sur la séance)`));
    if (t.status === 'fulfilled') lines.push('TECH', ...t.value.items.map((x) => x.title));
    if (p.status === 'fulfilled') lines.push('POLITIQUE', ...p.value.items.map((x) => x.title));
    return ai.briefing(key(), lines.join('\n'));
  },
  'POST /api/recipe': (q, b) => ai.recipe(key(), b.wish),
};

async function readBody(req) {
  let s = '';
  for await (const c of req.setEncoding('utf8')) {
    s += c;
    if (s.length > 500e3) throw Object.assign(new Error('Trop long'), { status: 413 });
  }
  try { const b = JSON.parse(s || '{}'); return b && typeof b === 'object' ? b : {}; }
  catch (e) { throw Object.assign(new Error('Demande illisible'), { status: 400 }); }
}

function createServer({ onQuit = () => {}, onRequest = () => {} } = {}) {
  return http.createServer(async (req, res) => {
    const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
    try {
      // Seule la page Rocket, sur cet ordinateur, a le droit de parler au serveur.
      const host = req.headers.host || '';
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return send(403, { error: 'Accès refusé' });
      if (req.method !== 'GET' && ((req.headers.origin && req.headers.origin !== 'http://' + host) || !/^application\/json/.test(req.headers['content-type'] || ''))) return send(403, { error: 'Accès refusé' });
      onRequest();
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        const name = `${req.method} ${url.pathname}`;
        if (name === 'POST /api/quit') { send(200, { ok: true }); return onQuit(); }
        if (!Object.hasOwn(routes, name)) return send(404, { error: 'Introuvable' });
        return send(200, await routes[name](url.searchParams, req.method === 'POST' ? await readBody(req) : null));
      }
      const file = path.join(PUBLIC, path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
      if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, { error: 'Introuvable' });
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
      });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      if (!res.headersSent) send(e.status || 502, { error: e.message || 'Erreur' });
      else res.destroy();
    }
  });
}

module.exports = { createServer };

if (require.main === module) {
  let idle = 0;
  const server = createServer({ onQuit: () => setTimeout(() => process.exit(0), 100), onRequest: () => { idle = 0; } });
  // Page fermée depuis une demi-heure : Rocket s'arrête tout seul (compté en minutes éveillées, la veille ne compte pas).
  setInterval(() => { if (++idle >= 30) process.exit(0); }, 60e3);
  server.on('error', () => process.exit(1));
  server.listen(+process.env.PORT || 4321, '127.0.0.1');
}
