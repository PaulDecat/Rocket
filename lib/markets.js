'use strict';
// Cours, graphiques et dividendes (Yahoo Finance). Aucune valeur n'est jamais inventée : sans réponse, on le dit.
const { get, cached } = require('./http');

const INDICES = [
  ['^FCHI', 'CAC 40', 'Europe'], ['^STOXX50E', 'Euro Stoxx 50', 'Europe'], ['^GDAXI', 'DAX', 'Europe'], ['^FTSE', 'FTSE 100', 'Europe'],
  ['^GSPC', 'S&P 500', 'Amérique'], ['^IXIC', 'Nasdaq', 'Amérique'], ['^DJI', 'Dow Jones', 'Amérique'],
  ['^N225', 'Nikkei 225', 'Asie'], ['^HSI', 'Hang Seng', 'Asie'],
  ['EURUSD=X', 'Euro / Dollar', 'Devises et matières'], ['GC=F', 'Or (once)', 'Devises et matières'],
  ['BZ=F', 'Pétrole Brent', 'Devises et matières'], ['BTC-EUR', 'Bitcoin', 'Devises et matières'],
].map(([symbol, name, group]) => ({ symbol, name, group }));

const RANGES = { '1d': '5m', '5d': '30m', '1mo': '1d', '6mo': '1d', '1y': '1d', '5y': '1wk' };
const SYMBOL = /^[A-Za-z0-9^=.\-]{1,20}$/;

function checkSymbol(s) {
  if (!SYMBOL.test(String(s || ''))) throw Object.assign(new Error('Symbole invalide'), { status: 400 });
  return s;
}

async function chart(symbol, range, interval, extra = '') {
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}${extra}`;
  let res;
  try { res = await get('https://query1.finance.yahoo.com' + path); }
  catch (e) { res = await get('https://query2.finance.yahoo.com' + path); }
  const r = (await res.json())?.chart?.result?.[0];
  if (!r) throw new Error('Yahoo Finance n’a rien renvoyé pour ' + symbol);
  const closes = r.indicators?.quote?.[0]?.close || [];
  const points = (r.timestamp || []).map((t, i) => [t * 1000, closes[i]]).filter((p) => Number.isFinite(p[1]));
  return { meta: r.meta || {}, points, events: r.events || {} };
}

function quote(symbol) {
  return cached('q:' + symbol, 60e3, async () => {
    const { meta, points } = await chart(symbol, '1d', '5m');
    const price = meta.regularMarketPrice ?? points.at(-1)?.[1];
    const prev = meta.chartPreviousClose ?? meta.previousClose;
    if (!Number.isFinite(price)) throw new Error('Cours absent pour ' + symbol);
    const s = meta.currentTradingPeriod?.regular;
    const now = Date.now() / 1000;
    return {
      symbol, price, name: meta.shortName || meta.longName || symbol, currency: meta.currency || '',
      changePct: prev ? ((price - prev) / prev) * 100 : null,
      time: (meta.regularMarketTime || 0) * 1000,
      open: s ? now >= s.start && now < s.end : null,
      spark: points.map((p) => p[1]),
    };
  });
}

async function quotes(list) {
  // Quatre demandes à la fois au plus, pour rester discret auprès de Yahoo.
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < list.length) {
      const i = next++;
      try {
        const { value, stale } = await quote(list[i].symbol);
        out[i] = { ...value, ...list[i], stale };
      } catch (e) { out[i] = { ...list[i], error: true }; }
    }
  }));
  return out;
}

function getMarkets(watch = []) {
  const extra = watch.filter((w) => SYMBOL.test(w.symbol)).slice(0, 30).map((w) => ({ symbol: w.symbol, name: w.name, group: 'Mes valeurs' }));
  return quotes([...INDICES, ...extra]);
}

async function history(symbol, range) {
  checkSymbol(symbol);
  if (!Object.hasOwn(RANGES, range)) range = '1mo';
  const { value, stale } = await cached(`h:${symbol}:${range}`, range === '1d' ? 60e3 : 300e3, async () => {
    const { meta, points } = await chart(symbol, range, RANGES[range]);
    if (points.length < 2) throw new Error('Pas assez de données');
    return { points, currency: meta.currency || '' };
  });
  return { symbol, range, stale, ...value };
}

async function search(q) {
  q = String(q || '').trim().slice(0, 60);
  if (!q) return [];
  const j = await (await get(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&lang=fr-FR&region=FR`)).json();
  return (j.quotes || []).filter((x) => x.symbol && SYMBOL.test(x.symbol))
    .map((x) => ({ symbol: x.symbol, name: x.shortname || x.longname || x.symbol, exchange: x.exchDisp || x.exchange || '' }));
}

async function dividends(symbol) {
  checkSymbol(symbol);
  const { value } = await cached('d:' + symbol, 3600e3, async () => {
    const { meta, events } = await chart(symbol, '5y', '1mo', '&events=div');
    const list = Object.values(events.dividends || {}).map((d) => ({ t: d.date * 1000, amount: d.amount })).sort((a, b) => a.t - b.t);
    // Londres cote en pence : on ramène en livres.
    const pence = meta.currency === 'GBp' ? 100 : 1;
    list.forEach((d) => { d.amount /= pence; });
    const year = Date.now() - 365 * 864e5;
    return {
      symbol, name: meta.shortName || meta.longName || symbol, currency: pence > 1 ? 'GBP' : meta.currency || '', price: meta.regularMarketPrice / pence,
      annual: list.filter((d) => d.t > year).reduce((s, d) => s + d.amount, 0), last: list.at(-1) || null,
    };
  });
  return value;
}

module.exports = { INDICES, getMarkets, history, search, dividends };
