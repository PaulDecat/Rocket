'use strict';
// TABLEAU DE BORD — serveur local sans dépendance (Node 18+).
// Bourse (indices mondiaux + actions PEA), météo, news tech, news monde, calendrier.
// Lancement : node dashboard/server.js  (ou double-clic sur « Lancer Tableau de bord.bat »)

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const CONFIG_FILE = path.join(ROOT, 'config.json');
const CACHE_FILE = path.join(ROOT, '.cache.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// ---------- Configuration (relue à chaque mise à jour : modifiable sans redémarrer) ----------
function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (e) {
    console.error('⚠ config.json illisible (' + e.message + ') : réglages par défaut.');
    return { port: 3001, ville: 'Paris', indices: [], marches: [], pea: [], flux_tech: [], flux_monde: [], calendrier_ics: '', rafraichissement_minutes: {} };
  }
}

async function get(url, ms = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: '*/*' } });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

// Limite le nombre de requêtes simultanées (Yahoo n'aime pas les rafales).
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

const round = (v, d = 4) => (v == null || !isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

// ---------- Bourse (Yahoo Finance, sans clé) ----------
async function fetchQuote(item) {
  const base = { symbole: item.symbole, nom: item.nom || item.symbole, pays: item.pays || '' };
  const qs = `?range=3mo&interval=1d&includePrePost=false`;
  let json, lastErr;
  for (const host of ['query1', 'query2']) {
    try {
      const res = await get(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(item.symbole)}${qs}`);
      json = await res.json();
      break;
    } catch (e) { lastErr = e; }
  }
  try {
    if (!json) throw lastErr || new Error('pas de réponse');
    return { ...base, ...parseQuote(json) };
  } catch (e) {
    return { ...base, erreur: String(e.message || e).slice(0, 120) };
  }
}

function parseQuote(json) {
  const r = json && json.chart && json.chart.result && json.chart.result[0];
  if (!r || !r.timestamp) throw new Error('réponse vide');
  const meta = r.meta || {};
  const closes = (r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || [];
  const pts = [];
  r.timestamp.forEach((t, i) => { if (closes[i] != null && isFinite(closes[i])) pts.push({ t: t * 1000, v: closes[i] }); });
  if (!pts.length) throw new Error('aucun cours');
  // Le dernier cours en direct remplace (ou complète) la clôture du jour.
  const live = meta.regularMarketPrice;
  const mt = (meta.regularMarketTime || 0) * 1000;
  if (live != null && isFinite(live)) {
    const last = pts[pts.length - 1];
    const day = (x) => new Date(x).toISOString().slice(0, 10);
    if (mt && mt > last.t && day(mt) !== day(last.t)) pts.push({ t: mt, v: live });
    else last.v = live;
  }
  const n = pts.length;
  const prix = pts[n - 1].v;
  const veille = n > 1 ? pts[n - 2].v : (meta.chartPreviousClose || prix);
  const ref1m = pts[Math.max(0, n - 22)].v;
  return {
    prix: round(prix),
    veille: round(veille),
    variation: round(prix - veille),
    variationPct: round(veille ? ((prix - veille) / veille) * 100 : 0, 3),
    variation1mPct: round(ref1m ? ((prix - ref1m) / ref1m) * 100 : 0, 3),
    devise: meta.currency || '',
    heure: mt || pts[n - 1].t,
    etat: meta.currentTradingPeriod && mt ? marketState(meta) : '',
    spark: pts.slice(-30).map((p) => round(p.v)),
  };
}

function marketState(meta) {
  const now = Date.now() / 1000;
  const reg = meta.currentTradingPeriod && meta.currentTradingPeriod.regular;
  if (!reg) return '';
  return now >= reg.start && now < reg.end ? 'ouvert' : 'fermé';
}

async function getBourse(cfg) {
  const [indices, marches, pea] = await Promise.all([
    mapLimit(cfg.indices || [], 6, fetchQuote),
    mapLimit(cfg.marches || [], 4, fetchQuote),
    mapLimit(cfg.pea || [], 6, fetchQuote),
  ]);
  const all = [...indices, ...marches, ...pea];
  if (all.length && all.every((q) => q.erreur)) throw new Error('Yahoo Finance injoignable');
  return { indices, marches, pea };
}

// ---------- Météo (Open-Meteo, sans clé) ----------
const geoCache = {};
async function geocode(ville) {
  if (geoCache[ville]) return geoCache[ville];
  const res = await get(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&format=json&name=${encodeURIComponent(ville)}`);
  const j = await res.json();
  const g = j.results && j.results[0];
  if (!g) throw new Error(`Ville introuvable : ${ville}`);
  return (geoCache[ville] = { nom: g.name, pays: g.country || '', lat: g.latitude, lon: g.longitude });
}

async function getMeteo(cfg) {
  const lieu = await geocode(cfg.ville || 'Paris');
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lieu.lat + '&longitude=' + lieu.lon +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
    '&hourly=temperature_2m,weather_code,precipitation_probability' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset' +
    '&timezone=auto&forecast_days=7';
  const j = await (await get(url)).json();
  const c = j.current || {};
  const h = j.hourly || {};
  const d = j.daily || {};
  // Prochaines 12 heures à partir de l'heure courante (heure locale de la ville).
  const nowLocal = (c.time || '').slice(0, 13);
  let start = Math.max(0, (h.time || []).findIndex((t) => t.slice(0, 13) === nowLocal));
  const heures = (h.time || []).slice(start, start + 12).map((t, i) => ({
    heure: t.slice(11, 16), temp: h.temperature_2m[start + i], code: h.weather_code[start + i], pluie: h.precipitation_probability ? h.precipitation_probability[start + i] : null,
  }));
  const jours = (d.time || []).map((t, i) => ({
    date: t, code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i],
    pluie: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null,
    lever: (d.sunrise[i] || '').slice(11, 16), coucher: (d.sunset[i] || '').slice(11, 16),
  }));
  return {
    lieu,
    actuel: { temp: c.temperature_2m, ressenti: c.apparent_temperature, humidite: c.relative_humidity_2m, vent: c.wind_speed_10m, code: c.weather_code, jour: c.is_day !== 0 },
    heures, jours,
  };
}

// ---------- Flux RSS / Atom ----------
function decode(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : '';
}
function hostOf(url) { try { return new URL(url).hostname.replace(/^(www|feeds|rss)\./, ''); } catch (e) { return ''; } }
const SOURCES = { 'lemonde.fr': 'Le Monde', 'france24.com': 'France 24', 'francetvinfo.fr': 'franceinfo', 'bbci.co.uk': 'BBC', 'numerama.com': 'Numerama',
  'frandroid.com': 'Frandroid', '01net.com': '01net', 'journaldugeek.com': 'Journal du Geek', 'theverge.com': 'The Verge', 'hnrss.org': 'Hacker News' };

function parseFeed(xml, feedUrl) {
  const items = [];
  const isGoogle = /news\.google\./.test(feedUrl);
  const feedSource = SOURCES[hostOf(feedUrl)] || '';
  const re = /<(item|entry)[\s>][\s\S]*?<\/\1>/gi;
  let m;
  while ((m = re.exec(xml))) {
    const b = m[0];
    let title = tag(b, 'title');
    let link = tag(b, 'link');
    if (!link) { const lm = b.match(/<link[^>]*href="([^"]+)"/i); if (lm) link = decode(lm[1]); }
    let source = tag(b, 'source') || feedSource;
    if (isGoogle) {
      const i = title.lastIndexOf(' - ');
      if (i > 15) { if (!tag(b, 'source')) source = title.slice(i + 3).trim(); title = title.slice(0, i).trim(); }
    }
    const t = Date.parse(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'));
    if (title) items.push({ titre: title, lien: link, source: source || hostOf(link), date: isFinite(t) ? t : null });
  }
  return items;
}

const normTitle = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);

async function getFeeds(urls, max = 40) {
  const results = await Promise.allSettled((urls || []).map(async (u) => parseFeed(await (await get(u)).text(), u)));
  const all = [];
  for (const r of results) if (r.status === 'fulfilled') all.push(...r.value.slice(0, 15));
  if (!all.length && (urls || []).length) throw new Error('aucun flux joignable');
  const seen = new Set();
  const week = Date.now() - 7 * 86400000;
  return all
    .filter((it) => !it.date || it.date > week)
    .sort((a, b) => (b.date || 0) - (a.date || 0))
    .filter((it) => { const k = normTitle(it.titre); if (!k || seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, max);
}

// ---------- Calendrier .ics (facultatif : Google Agenda, Outlook…) ----------
function icsDate(v) {
  const m = String(v).match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
  if (!m) return null;
  if (!m[4]) return { jour: `${m[1]}-${m[2]}-${m[3]}`, heure: '' };
  const d = m[7] ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])) : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  const p = (x) => String(x).padStart(2, '0');
  return { jour: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, heure: `${p(d.getHours())}:${p(d.getMinutes())}` };
}

function parseIcs(txt) {
  const lines = txt.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events = [];
  let ev = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') ev = {};
    else if (line === 'END:VEVENT') { if (ev && ev.debut) events.push(ev); ev = null; }
    else if (ev) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const key = line.slice(0, i).split(';')[0].toUpperCase();
      const val = line.slice(i + 1);
      if (key === 'SUMMARY') ev.titre = val.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ');
      else if (key === 'DTSTART') ev.debut = icsDate(val);
      else if (key === 'LOCATION') ev.lieu = val.replace(/\\,/g, ',');
    }
  }
  const p = (x) => String(x).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const from = iso(new Date(Date.now() - 62 * 86400000)), to = iso(new Date(Date.now() + 365 * 86400000));
  return events
    .filter((e) => e.debut && e.debut.jour >= from && e.debut.jour <= to)
    .map((e) => ({ date: e.debut.jour, heure: e.debut.heure, titre: e.titre || '(sans titre)', lieu: e.lieu || '' }))
    .sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));
}

async function getAgenda(cfg) {
  const url = String(cfg.calendrier_ics || '').trim().replace(/^webcal:\/\//i, 'https://');
  if (!url) return { evenements: [], configure: false };
  return { evenements: parseIcs(await (await get(url, 15000)).text()), configure: true };
}

// ---------- Cache + mises à jour automatiques ----------
const SECTIONS = {
  bourse: { fn: getBourse, every: 'bourse', def: 15 },
  meteo: { fn: getMeteo, every: 'meteo', def: 60 },
  tech: { fn: (c) => getFeeds(c.flux_tech), every: 'news', def: 30 },
  monde: { fn: (c) => getFeeds(c.flux_monde), every: 'news', def: 30 },
  agenda: { fn: getAgenda, every: 'calendrier', def: 60 },
};

let state = {};
try { state = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch (e) { /* premier lancement */ }
const inflight = {};

function saveCache() {
  fs.writeFile(CACHE_FILE, JSON.stringify(state), () => {});
}

function refresh(name) {
  if (inflight[name]) return inflight[name];
  const cfg = loadConfig();
  inflight[name] = (async () => {
    const prev = state[name] || {};
    try {
      const data = await SECTIONS[name].fn(cfg);
      state[name] = { data, maj: Date.now(), erreur: null };
    } catch (e) {
      // On garde les dernières données connues et on signale l'erreur.
      state[name] = { data: prev.data || null, maj: prev.maj || null, erreur: String(e.message || e).slice(0, 200) };
      console.warn(`⚠ ${name} : ${state[name].erreur}`);
    } finally {
      delete inflight[name];
      saveCache();
    }
    return state[name];
  })();
  return inflight[name];
}

const refreshAll = () => Promise.all(Object.keys(SECTIONS).map(refresh));

function isStale(name) {
  const cfg = loadConfig();
  const s = SECTIONS[name];
  const minutes = Number((cfg.rafraichissement_minutes || {})[s.every]) || s.def;
  const st = state[name];
  if (!st || !st.maj) return true;
  // Toujours périmé si les données datent d'un autre jour : mise à jour quotidienne garantie.
  if (new Date(st.maj).toDateString() !== new Date().toDateString()) return true;
  return Date.now() - st.maj > minutes * 60000;
}

function tick() {
  for (const name of Object.keys(SECTIONS)) if (isStale(name)) refresh(name);
}

function snapshot() {
  const cfg = loadConfig();
  return { genere: Date.now(), ville: cfg.ville, sections: state };
}

// ---------- Serveur HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.png': 'image/png' };

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/data') {
        // Au premier appel sans données, on attend la première récupération.
        const missing = Object.keys(SECTIONS).filter((n) => !state[n]);
        if (missing.length) await Promise.all(missing.map(refresh));
        tick();
        return send(res, 200, snapshot());
      }
      if (url.pathname === '/api/refresh' && req.method === 'POST') {
        const only = url.searchParams.get('section');
        if (only && SECTIONS[only]) await refresh(only); else await refreshAll();
        return send(res, 200, snapshot());
      }
      let file = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
      const full = path.normalize(path.join(PUBLIC, file));
      if (!full.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Interdit', 'text/plain');
      fs.readFile(full, (err, buf) => {
        if (err) return send(res, 404, 'Introuvable', 'text/plain; charset=utf-8');
        send(res, 200, buf, MIME[path.extname(full)] || 'application/octet-stream');
      });
    } catch (e) {
      send(res, 500, { erreur: String(e.message || e) });
    }
  });
}

function openBrowser(url) {
  if (process.env.DASH_NO_OPEN === '1') return;
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

function start() {
  const cfg = loadConfig();
  const port = Number(process.env.DASH_PORT || cfg.port) || 3001;
  const url = `http://localhost:${port}`;
  const server = createServer();
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      // Déjà lancé (par exemple au démarrage de Windows) : on ouvre simplement la page.
      console.log(`Le tableau de bord tourne déjà : ${url}`);
      openBrowser(url);
      setTimeout(() => process.exit(0), 500);
    } else { console.error(e); process.exit(1); }
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('');
    console.log('  📊 Tableau de bord prêt : ' + url);
    console.log('  Laissez cette fenêtre ouverte (réduisez-la). Fermez-la pour arrêter.');
    console.log('');
    tick();
    setInterval(tick, 60 * 1000);
    openBrowser(url);
  });
  return server;
}

if (require.main === module) start();

module.exports = { parseQuote, parseFeed, parseIcs, getFeeds, createServer, refreshAll, snapshot, start };
