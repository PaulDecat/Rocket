'use strict';
// Remplace internet par des réponses factices (valeurs manifestement fausses), pour les tests.
const real = globalThis.fetch;
const down = new Set();
const calls = [];
const json = (b, status = 200) => new Response(JSON.stringify(b), { status });

function yahoo(url) {
  const symbol = decodeURIComponent(url.pathname.split('/').pop());
  const n = 80, end = Math.floor(Date.now() / 1000), step = url.searchParams.get('range') === '1d' ? 300 : 86400;
  const close = Array.from({ length: n }, (_, i) => (i === 5 ? null : 1000 + i + 12 * Math.sin(i / 5)));
  return json({ chart: { result: [{
    meta: { regularMarketPrice: 1100, chartPreviousClose: 1000, currency: symbol.endsWith('.L') ? 'GBp' : 'EUR', shortName: 'Test ' + symbol, regularMarketTime: end, currentTradingPeriod: { regular: { start: end - 100, end: end + 100 } } },
    timestamp: close.map((_, i) => end - (n - 1 - i) * step), indicators: { quote: [{ close }] },
    events: { dividends: { a: { date: end - 30 * 86400, amount: 20 }, b: { date: end - 200 * 86400, amount: 24 }, c: { date: end - 500 * 86400, amount: 99 } } },
  }] } });
}
function rss(url) {
  const google = url.hostname === 'news.google.com';
  const source = (i) => (i % 9 === 8 ? 'Vietnam.vn' : 'Le Monde ' + (i % 9));
  return new Response('<rss><channel>' + Array.from({ length: 20 }, (_, i) => `<item><title><![CDATA[${url.hostname} titre factice ${i} &amp; l’essai <b>x</b>${google ? ` - ${source(i)}` : ''}]]></title><link>https://exemple.test/${i}?a=1&amp;b=2</link>${google ? `<source url="https://exemple.test">${source(i)}</source>` : ''}<pubDate>${new Date(Date.now() - i * 1.7e6).toUTCString()}</pubDate></item>`).join('') + '</channel></rss>');
}
function gemini(url, opts) {
  const body = JSON.parse(opts.body);
  if (opts.headers['x-goog-api-key'] === 'mauvaise') return json({ error: { message: 'API key not valid.' } }, 400);
  if (body.tools && down.has('grounding')) return json({ error: { message: 'quota' } }, 429);
  if (body.generationConfig) return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ name: 'Plat factice', minutes: 12, servings: 2, ingredients: [{ qty: 3, unit: 'g', name: 'essai' }], steps: ['Tester.'] }) }] } }] });
  const text = 'Réponse **factice** été.\n\n- point un\n- <img src=x onerror=alert(1)>\n\n| A | B |\n|---|---|\n| 1 | 2 |';
  return json({ candidates: [{ content: { parts: [{ text }] }, groundingMetadata: body.tools && { groundingChunks: [{ web: { title: 'exemple.test', uri: 'https://exemple.test/s' } }], groundingSupports: [{ segment: { endIndex: Buffer.byteLength('Réponse **factice** été.') }, groundingChunkIndices: [0] }], searchEntryPoint: { renderedContent: '<a href="https://exemple.test">recherche factice</a>' } } }] });
}

globalThis.fetch = async (input, opts = {}) => {
  const url = new URL(input);
  if (/^(localhost|127\.0\.0\.1)$/.test(url.hostname)) return real(input, opts);
  calls.push(url.href);
  if (down.has('all')) throw new TypeError('fetch failed');
  if (url.hostname.endsWith('finance.yahoo.com')) return url.pathname.includes('/search') ? json({ quotes: [{ symbol: 'TST.PA', shortname: 'Société Test', exchDisp: 'Paris' }] }) : yahoo(url);
  if (url.hostname === 'generativelanguage.googleapis.com') return gemini(url, opts);
  if (url.hostname === 'geocoding-api.open-meteo.com') return json({ results: [{ name: 'Lyon', latitude: 45.7, longitude: 4.8 }] });
  if (url.hostname === 'api.open-meteo.com') return json({ current: { temperature_2m: 11.4, weather_code: 3 }, daily: { temperature_2m_max: [14], temperature_2m_min: [6], precipitation_probability_max: [20] } });
  if (url.hostname === 'www.themealdb.com') return json({ meals: [{ strMeal: 'Fake Pie', strArea: 'Testland', strMealThumb: 'https://exemple.test/i.jpg', strIngredient1: 'Flour', strMeasure1: '1 cup', strInstructions: 'Mix everything well.\r\nBake until golden.' }] });
  return rss(url);
};
module.exports = { down, calls };
