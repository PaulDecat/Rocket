'use strict';
// Tests du tableau de bord, sans réseau (fetch simulé) : node tests/dashboard.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

process.env.DASH_NO_OPEN = '1';
const CACHE = path.join(__dirname, '..', 'dashboard', '.cache.json');
try { fs.unlinkSync(CACHE); } catch (e) { /* absent */ }

// ---------- Faux Internet ----------
function yahoo(symbol) {
  const now = Math.floor(Date.now() / 1000);
  const ts = [], close = [];
  let v = 100 + (symbol.length * 37) % 900;
  for (let i = 40; i >= 0; i--) { ts.push(now - i * 86400); v *= 1 + Math.sin(i + symbol.length) * 0.01; close.push(v); }
  return { chart: { result: [{ meta: { currency: symbol.endsWith('.PA') ? 'EUR' : 'USD', regularMarketPrice: v * 1.01, regularMarketTime: now, currentTradingPeriod: { regular: { start: now - 3600, end: now + 3600 } } }, timestamp: ts, indicators: { quote: [{ close }] } }] } };
}
const hourly = Array.from({ length: 168 }, (_, i) => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(0); d.setTime(d.getTime() + i * 3600000); return d; });
const loc = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:00`;
const meteo = {
  current: { time: loc(new Date()), temperature_2m: 6.4, apparent_temperature: 3.1, relative_humidity_2m: 81, weather_code: 3, wind_speed_10m: 14, is_day: 1 },
  hourly: { time: hourly.map(loc), temperature_2m: hourly.map((_, i) => 4 + Math.sin(i / 4) * 3), weather_code: hourly.map((_, i) => [0, 2, 3, 61][i % 4]), precipitation_probability: hourly.map((_, i) => (i * 7) % 60) },
  daily: { time: [0, 1, 2, 3, 4, 5, 6].map((i) => loc(new Date(Date.now() + i * 86400000)).slice(0, 10)), weather_code: [3, 61, 0, 2, 71, 95, 1], temperature_2m_max: [8, 9, 7, 6, 3, 10, 9], temperature_2m_min: [2, 4, 1, 0, -2, 5, 3], precipitation_probability_max: [10, 80, 0, 20, 60, 90, 5], sunrise: Array(7).fill('2026-12-20T08:41'), sunset: Array(7).fill('2026-12-20T16:56') },
};
const rss = (name) => `<?xml version="1.0"?><rss><channel>${[1, 2, 3, 4, 5, 6].map((i) => `<item><title><![CDATA[${name} : titre numéro ${i} &amp; suite]]></title><link>https://exemple.fr/${name}/${i}</link><pubDate>${new Date(Date.now() - i * 2400000).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
const atom = `<feed><entry><title>Atom entry about AI chips</title><link rel="alternate" href="https://theverge.com/a"/><updated>${new Date().toISOString()}</updated></entry></feed>`;
const d = new Date(Date.now() + 2 * 86400000);
const ics = `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}T090000Z\r\nSUMMARY:Réunion\\, équipe\r\nLOCATION:Bureau\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

global.__realFetch = global.fetch;
const calls = [];
global.fetch = async (url) => {
  calls.push(url);
  const ok = (body, json) => ({ ok: true, status: 200, json: async () => body, text: async () => (json ? JSON.stringify(body) : body) });
  if (url.includes('finance.yahoo.com')) {
    const sym = decodeURIComponent(url.split('/chart/')[1].split('?')[0]);
    if (sym === '^BSESN') return { ok: false, status: 404 };
    return ok(yahoo(sym), true);
  }
  if (url.includes('geocoding-api')) return ok({ results: [{ name: 'Paris', country: 'France', latitude: 48.85, longitude: 2.35 }] }, true);
  if (url.includes('api.open-meteo.com')) return ok(meteo, true);
  if (url.includes('theverge')) return ok(atom);
  if (url.endsWith('.ics')) return ok(ics);
  if (url.includes('bbci')) throw new Error('réseau coupé');
  return ok(rss(new URL(url).hostname));
};

const dash = require('../dashboard/server');

let n = 0;
async function test(name, fn) {
  try { await fn(); n++; console.log('  ✓ ' + name); } catch (e) { console.error('  ✗ ' + name + '\n    ' + (e.stack || e.message)); process.exitCode = 1; }
}

(async () => {
  console.log('Tableau de bord');
  await test('parseFeed lit RSS et Atom', () => {
    const r = dash.parseFeed(rss('numerama.com'), 'https://www.numerama.com/feed/');
    assert.strictEqual(r.length, 6);
    assert.strictEqual(r[0].titre, 'numerama.com : titre numéro 1 & suite');
    assert.strictEqual(r[0].source, 'Numerama');
    const a = dash.parseFeed(atom, 'https://www.theverge.com/rss/index.xml');
    assert.strictEqual(a[0].lien, 'https://theverge.com/a');
    assert.strictEqual(a[0].source, 'The Verge');
  });
  await test('parseIcs lit les événements', () => {
    const e = dash.parseIcs(ics);
    assert.strictEqual(e.length, 1);
    assert.strictEqual(e[0].titre, 'Réunion, équipe');
    assert.strictEqual(e[0].lieu, 'Bureau');
  });
  await test('parseQuote calcule les variations', () => {
    const y = yahoo('MC.PA');
    const r = y.chart.result[0], c = r.indicators.quote[0].close;
    const expected = (r.meta.regularMarketPrice / c[c.length - 2] - 1) * 100; // cours en direct vs clôture de la veille
    const q = dash.parseQuote(y);
    assert.ok(q.prix > 0 && q.spark.length === 30);
    assert.ok(Math.abs(q.variationPct - expected) < 0.01, `variation du jour ${q.variationPct} ≠ ${expected}`);
    assert.strictEqual(q.etat, 'ouvert');
  });

  const cfgPath = path.join(__dirname, '..', 'dashboard', 'config.json');
  const original = fs.readFileSync(cfgPath, 'utf8');
  const cfg = JSON.parse(original);
  cfg.calendrier_ics = 'webcal://exemple.fr/agenda.ics';
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  const server = dash.createServer();
  await new Promise((r) => server.listen(3199, '127.0.0.1', r));
  try {
    await test('API /api/data renvoie toutes les sections', async () => {
      const j = await (await global.__realFetch('http://127.0.0.1:3199/api/data')).json();
      const s = j.sections;
      assert.strictEqual(s.bourse.data.indices.length, cfg.indices.length);
      assert.strictEqual(s.bourse.data.pea.length, cfg.pea.length);
      assert.ok(s.bourse.data.indices.find((q) => q.symbole === '^BSESN').erreur, 'erreur isolée par valeur');
      assert.strictEqual(s.meteo.data.lieu.nom, 'Paris');
      assert.strictEqual(s.meteo.data.jours.length, 7);
      assert.ok(s.meteo.data.heures.length === 12);
      assert.ok(s.tech.data.length > 10 && s.tech.data.some((x) => x.source === 'The Verge'));
      assert.ok(s.monde.data.length > 10, 'un flux en panne ne bloque pas les autres');
      assert.strictEqual(s.agenda.data.evenements.length, 1);
      assert.ok(!s.bourse.erreur && !s.meteo.erreur);
    });
    await test('les fichiers de la page sont servis, pas ceux hors du dossier', async () => {
      const html = await (await global.__realFetch('http://127.0.0.1:3199/')).text();
      assert.ok(html.includes('Tableau de bord'));
      const bad = await global.__realFetch('http://127.0.0.1:3199/..%2fconfig.json');
      assert.ok(bad.status === 403 || bad.status === 404);
    });
    await test('hors ligne : on garde les dernières données', async () => {
      const save = global.fetch;
      global.fetch = async () => { throw new Error('hors ligne'); };
      const j = await (await global.__realFetch('http://127.0.0.1:3199/api/refresh', { method: 'POST' })).json();
      global.fetch = save;
      assert.ok(j.sections.meteo.erreur);
      assert.strictEqual(j.sections.meteo.data.lieu.nom, 'Paris');
      assert.ok(fs.existsSync(CACHE), 'cache disque écrit');
    });
  } finally {
    fs.writeFileSync(cfgPath, original);
    server.close();
    try { fs.unlinkSync(CACHE); } catch (e) { /* */ }
  }
  console.log(`${n} tests réussis`);
})();
