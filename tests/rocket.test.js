'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
process.env.ROCKET_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'rocket-'));
const fake = require('./fake');
const { createServer } = require('../server');
const { merge, parseRss } = require('../lib/news');
const { clearCache } = require('../lib/http');
const { projectDividends } = require('../public/dividend');

let server, base;
before(async () => { server = createServer(); await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); fs.rmSync(process.env.ROCKET_HOME, { recursive: true }); });
beforeEach(() => { fake.down.clear(); clearCache(); });
const get = async (p) => { const r = await fetch(base + '/api/' + p); return { status: r.status, ...(await r.json()) }; };
const post = async (p, b, headers = {}) => { const r = await fetch(base + '/api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };

test('bourse : variation par rapport à la clôture, valeurs suivies incluses', async () => {
  await post('state', { watch: [{ symbol: 'TST.PA', name: 'Société Test' }] });
  const { items } = await get('markets');
  assert.equal(items.length, 14);
  assert.equal(items[0].name, 'CAC 40');
  assert.equal(items[0].changePct, 10);
  assert.equal(items.at(-1).group, 'Mes valeurs');
});
test('bourse : une panne est signalée, jamais remplacée par des chiffres inventés', async () => {
  fake.down.add('all');
  const { items } = await get('markets');
  assert.ok(items.every((i) => i.error && i.price === undefined));
});
test('graphique et symbole invalide', async () => {
  assert.equal((await get('history?symbol=%5EFCHI&range=1y')).points.length, 79);
  assert.equal((await get('history?symbol=../x&range=1y')).status, 400);
});
test('dividendes : somme des 12 derniers mois, pence convertis en livres', async () => {
  assert.equal((await get('dividends?symbol=TST.PA')).annual, 44);
  const gb = await get('dividends?symbol=TST.L');
  assert.deepEqual([+gb.annual.toFixed(2), gb.price, gb.currency], [0.44, 11, 'GBP']);
});
test('projection de dividendes', () => {
  const p = { initial: 1000, monthly: 0, price: 100, dividend: 5, divGrowth: 0, priceGrowth: 0, years: 2, tax: 0 };
  const a = projectDividends({ ...p, reinvest: false });
  assert.deepEqual([a[0].net, a[1].total, a[1].value], [50, 100, 1100]);
  const b = projectDividends({ ...p, reinvest: true });
  assert.ok(Math.abs(b[1].net - 52.5) < 1e-9);
  assert.ok(Math.abs(b[1].value - 1102.5) < 1e-9);
  assert.equal(projectDividends({ ...p, tax: 30, reinvest: false })[0].net, 35);
});
for (const cat of ['tech', 'ia', 'france', 'monde']) test('actualités : 15 titres triés, ' + cat, async () => {
  const { items } = await get('news?cat=' + cat);
  assert.equal(items.length, 15);
  assert.deepEqual(items, [...items].sort((a, b) => b.time - a.time));
  assert.ok(items.every((i) => !/ - Le Monde|&amp;|<b>/.test(i.title + i.link)));
});
test('actualités : politique limitée aux médias retenus', async () => {
  assert.ok((await get('news?cat=france')).items.every((i) => i.source !== 'Vietnam.vn'));
  assert.ok((await get('news?cat=monde')).items.every((i) => i.source !== 'Vietnam.vn'));
});
test('actualités : doublons retirés, liens dangereux refusés, pas de source unique', () => {
  const mk = (title, source, time) => ({ title, source, time, link: 'https://a.test' });
  assert.equal(merge([mk('Même titre', 'A', 1), mk('même  titre !', 'B', 2)]).length, 1);
  const many = [...Array(20)].map((_, i) => mk('a' + i, 'A', 100 + i)).concat([mk('b', 'B', 1)]);
  assert.ok(merge(many).some((i) => i.source === 'B'));
  assert.equal(parseRss('<item><title>x</title><link>javascript:alert(1)</link><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item>', 'https://a.test').length, 0);
});
test('actualités : panne après un premier chargement, les anciens titres sont marqués', async () => {
  await get('news?cat=tech');
  const now = Date.now; Date.now = () => now() + 11 * 60e3;
  try { fake.down.add('all'); const r = await get('news?cat=tech'); assert.equal(r.items.length, 15); assert.equal(r.stale, true); } finally { Date.now = now; }
});
test('IA : clé absente, refusée, valable, puis sans recherche web', async () => {
  const q = { history: [{ role: 'user', text: 'Bonjour' }] };
  assert.equal((await post('ask', q)).status, 428);
  await post('key', { key: 'mauvaise' });
  assert.equal((await post('ask', q)).status, 401);
  await post('key', { key: 'bonne' });
  const r = await post('ask', q);
  assert.match(r.text, /été\.\[1\]/);
  assert.equal(r.web, true);
  fake.down.add('grounding');
  assert.equal((await post('ask', q)).web, false);
  assert.equal((await post('recipe', { wish: 'œufs' })).ingredients[0][0], 3);
  assert.ok((await post('briefing', {})).text);
  const s = await get('state');
  assert.equal(s.hasKey, true);
  assert.ok(!JSON.stringify(s).includes('bonne'));
  assert.ok(fake.calls.every((u) => !u.includes('bonne')));
});
test('sécurité : autre site, autre nom d’hôte et chemins refusés', async () => {
  assert.equal((await post('key', { key: 'x' }, { Origin: 'https://mechant.test' })).status, 403);
  const raw = (p, headers) => new Promise((ok) => http.get({ port: server.address().port, host: '127.0.0.1', path: p, headers }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(await raw('/api/state', { Host: 'mechant.test' }), 403);
  assert.equal(await raw('/..%2fserver.js', {}), 404);
  assert.equal(await raw('/', {}), 200);
});
