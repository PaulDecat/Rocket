'use strict';
// Parcours complet de la page dans Chromium, avec un internet factice : node tests/page.js [dossier de captures]
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROCKET_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'rocket-'));
require('./fake');
const { createServer } = require('../server');
const { chromium } = require('playwright');
const shots = process.argv[2];

(async () => {
  const server = createServer(); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/exemple\.test|ERR_/.test(m.text())) errors.push(m.text()); });
  const shot = async (n, fullPage = true) => shots && page.screenshot({ path: path.join(shots, n + '.png'), fullPage });
  const open = async (id) => { if (!(await page.locator('#' + id).evaluate((d) => d.open))) await page.click(`#${id} > summary`); };
  try {
    await page.goto(url);
    await page.waitForSelector('.quote');
    assert.equal(await page.locator('.quote').count(), 13);
    await shot('1-accueil', false);
    await page.click('.quote >> nth=0');
    await page.waitForSelector('#chart-box .plot svg');
    await page.hover('#chart-box .plot svg');
    assert.match(await page.textContent('#chart-box .tip'), /\d/);
    await shot('2-bourse');
    await page.fill('#watch-q', 'test'); await page.click('#watch-r button');
    await page.waitForSelector('.wq');
    await page.click('#p-markets > summary');

    await open('p-dividend');
    await page.fill('#div-q', 'test'); await page.click('#div-r button');
    await page.waitForFunction(() => /44/.test(document.getElementById('div-info').textContent));
    assert.equal(await page.inputValue('[name=dividend]'), '44');
    assert.equal(await page.locator('#div-out .plot path').count(), 15);
    await shot('3-dividendes');
    await page.click('#p-dividend > summary');

    for (const [id, n] of [['p-tech', 'n-tech'], ['p-politics', 'n-politics']]) { await open(id); assert.equal(await page.locator(`#${n} li`).count(), 15); }
    await page.click('[data-cat=monde]');
    await page.waitForFunction(() => document.querySelectorAll('#n-politics li').length === 15);
    await shot('4-actus');
    await page.click('#p-tech > summary'); await page.click('#p-politics > summary');

    await open('p-recipes');
    await page.click('#recipe-list button >> nth=1');
    await page.click('text="+"');
    assert.match(await page.textContent('#recipe'), /500 g spaghettis/);
    await page.click('text=Ajouter à ma liste');
    assert.match(await page.textContent('#s-todos'), /6 choses/);
    await shot('5-cuisine');
    await page.click('#world'); await page.waitForSelector('text=Fake Pie');

    await page.click('#settings-open'); await page.fill('#key', 'bonne'); await page.fill('#city', 'Lyon'); await page.click('#settings-save');
    await page.waitForSelector('text=Réglages enregistrés.'); await page.click('text=Fermer');
    await page.click('#p-recipes > summary');
    await page.fill('#q', 'Une question'); await page.press('#q', 'Enter');
    await page.waitForSelector('#thread .md table');
    assert.equal(await page.locator('#thread img').count(), 0, 'le HTML reçu ne doit pas être exécuté');
    assert.equal(await page.locator('#thread .cite').count(), 1);
    await open('p-briefing'); await page.click('#briefing-go'); await page.waitForSelector('#briefing .md');
    await open('p-recipes'); await page.click('#recipe-ai .primary'); await page.waitForSelector('text=Plat factice'); await page.click('text=Garder la recette');
    await page.click('#p-recipes > summary'); await page.click('#theme');
    await shot('6-ia-sombre');

    await page.reload(); await page.waitForSelector('.quote', { state: 'attached' });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    assert.equal(await page.locator('.wq').count(), 1);
    assert.match(await page.textContent('#weather'), /Lyon/);
    assert.equal(await page.locator('#p-briefing').evaluate((d) => d.open), true);
    await page.setViewportSize({ width: 390, height: 844 });
    await open('p-markets'); await open('p-dividend');
    assert.equal(await page.inputValue('[name=dividend]'), '44', 'le calcul est conservé');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'pas de débordement sur petit écran');
    await shot('7-telephone', false);
    assert.deepEqual(errors, []);
    console.log('Page : tout fonctionne.');
  } catch (e) { console.error(e, errors); process.exitCode = 1; }
  await browser.close(); server.closeAllConnections(); server.close();
  fs.rmSync(process.env.ROCKET_HOME, { recursive: true });
})();
