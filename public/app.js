'use strict';
const $ = (id) => document.getElementById(id);
function el(tag, props, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null));
  return n;
}
const muted = (t) => el('p', { className: 'muted', textContent: t });
const error = (e) => el('p', { className: 'err', textContent: e.message });

async function api(path, body) {
  let res;
  try {
    res = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  } catch (e) { $('offline').hidden = false; throw new Error('Rocket est arrêté. Relancez-le avec l’icône du bureau.'); }
  $('offline').hidden = true;
  const j = await res.json();
  if (!res.ok) throw new Error(j.error || 'Erreur');
  return j;
}

let S = {};
function save(patch) { Object.assign(S, patch); return api('state', patch).catch(() => {}); }
async function busy(btn, fn) { btn.disabled = true; try { return await fn(); } finally { btn.disabled = false; } }

const num = (v, d = 2) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (v) => (v > 0 ? '+' : '') + num(v) + ' %';
const dir = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const hour = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
function money(v, cur = 'EUR', d = 0) {
  try { return v.toLocaleString('fr-FR', { style: 'currency', currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }); }
  catch (e) { return `${num(v, d)} ${cur}`; }
}
function ago(t) {
  const m = Math.max(0, Math.round((Date.now() - t) / 60e3));
  if (m < 60) return `il y a ${Math.max(1, m)} min`;
  if (m < 1440) return `il y a ${Math.round(m / 60)} h`;
  return `il y a ${Math.round(m / 1440)} j`;
}

// ---------- Panneaux ----------
const panels = [...document.querySelectorAll('.panel')];
function onToggle(p) {
  save({ open: panels.filter((x) => x.open).map((x) => x.id) });
  if (!p.open) return;
  if (p.id === 'p-tech') markSeen('tech');
  if (p.id === 'p-politics') markSeen('politics');
  if (p.id === 'p-recipes') loadNews('recettes', $('n-recettes'));
  if (p.id === 'p-dividend') drawDividend();
  if (p.id === 'p-markets' && chart.symbol) loadChart();
}

// ---------- Recherche IA ----------
let chat = [];
function inline(parent, text, sources) {
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\[\d+\]|\*[^*\s][^*]*\*)/g;
  for (const part of text.split(re)) {
    if (!part) continue;
    let m;
    if (/^\*\*.+\*\*$/.test(part)) parent.append(el('strong', { textContent: part.slice(2, -2) }));
    else if (/^`.+`$/.test(part)) parent.append(el('code', { textContent: part.slice(1, -1) }));
    else if ((m = part.match(/^\[(\d+)\]$/)) && /^https?:/.test(sources[m[1] - 1]?.url)) parent.append(el('a', { className: 'cite', href: sources[m[1] - 1].url, target: '_blank', rel: 'noopener', textContent: m[1], title: sources[m[1] - 1].title }));
    else if ((m = part.match(/^\[([^\]]+)\]\((https?:.+)\)$/))) parent.append(el('a', { href: m[2], target: '_blank', rel: 'noopener', textContent: m[1] }));
    else if (/^\*[^*]+\*$/.test(part)) parent.append(el('em', { textContent: part.slice(1, -1) }));
    else parent.append(part);
  }
}
function markdown(text, sources = []) {
  const root = el('div', { className: 'md' });
  let list = null, para = null, pre = null, rows = null;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) { if (pre) pre = null; else root.append(pre = el('pre')); list = para = rows = null; continue; }
    if (pre) { pre.append(line + '\n'); continue; }
    let m;
    if (/^\s*\|.*\|\s*$/.test(line)) {
      list = para = null;
      if (/^[\s|:-]+$/.test(line)) continue;
      const first = !rows;
      if (first) { rows = el('table'); root.append(rows); }
      const tr = el('tr'); rows.append(tr);
      for (const c of line.trim().slice(1, -1).split('|')) { const td = el(first ? 'th' : 'td'); inline(td, c.trim(), sources); tr.append(td); }
      continue;
    }
    rows = null;
    if (!line.trim()) { para = null; continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { list = para = null; continue; }
    if ((m = line.match(/^#{1,6}\s+(.*)/))) { list = para = null; const h = el('h3'); inline(h, m[1], sources); root.append(h); continue; }
    if ((m = line.match(/^\s*([-*•]|\d+[.)])\s+(.*)/))) {
      const tag = /\d/.test(m[1]) ? 'OL' : 'UL';
      if (list?.tagName !== tag) { list = el(tag); if (tag === 'OL') list.start = parseInt(m[1], 10); root.append(list); }
      const li = el('li'); inline(li, m[2], sources); list.append(li); para = null; continue;
    }
    if (para) para.append(' '); else { list = null; root.append(para = el('p')); }
    inline(para, line.trim(), sources);
  }
  return root;
}

const google = (q, ai) => window.open(`https://www.google.com/search?${ai ? 'udm=50&' : ''}q=${encodeURIComponent(q)}`, '_blank', 'noopener');
async function ask(q) {
  if (!S.hasKey) return google(q, true);
  const answer = el('div', {}, muted('Recherche en cours…'));
  $('thread').append(el('div', { className: 'turn' }, el('p', { className: 'q', textContent: q }), answer));
  $('q').value = ''; $('q').placeholder = 'Une autre question sur ce sujet…'; $('thread-clear').hidden = false;
  chat.push({ role: 'user', text: q });
  try {
    const r = await api('ask', { history: chat });
    chat.push({ role: 'model', text: r.text.replace(/\[\d+\]/g, '') });
    answer.replaceChildren(markdown(r.text, r.sources));
    if (!r.web) answer.append(muted('Réponse sans recherche web : votre offre Gemini ne l’a pas permise cette fois. Vérifiez les faits récents.'));
    const links = r.sources.filter((s) => /^https?:/.test(s.url));
    if (links.length) answer.append(el('div', { className: 'sources' }, ...links.map((s, i) => el('a', { href: s.url, target: '_blank', rel: 'noopener', textContent: `${i + 1}. ${s.title}` }))));
    if (r.suggestions) { // suggestions fournies par Google, isolées du reste de la page
      const f = el('iframe', { className: 'suggest', title: 'Recherches Google associées' });
      f.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
      f.srcdoc = '<base target="_blank">' + r.suggestions; answer.append(f);
    }
  } catch (e) { chat.pop(); answer.replaceChildren(error(e), el('button', { textContent: 'Ouvrir dans le Mode IA de Google', onclick: () => google(q, true) })); }
}
$('ask').onsubmit = (e) => { e.preventDefault(); const q = $('q').value.trim(); if (q) busy(e.submitter || $('ask').querySelector('.primary'), () => ask(q)); };
$('classic').onclick = () => { const q = $('q').value.trim(); if (q) google(q, false); };
$('thread-clear').onclick = () => { chat = []; $('thread').replaceChildren(); $('thread-clear').hidden = true; $('q').placeholder = 'Posez une question…'; };
document.addEventListener('keydown', (e) => { if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('q').focus(); } });
function showKey() {
  $('ask-hint').textContent = S.hasKey ? 'Gemini répond ici, avec ses sources. Touche / pour chercher.' : 'Le Mode IA de Google s’ouvre dans un onglet. Pour avoir les réponses ici, ajoutez une clé Gemini dans les réglages.';
  $('key-state').textContent = S.hasKey ? 'Une clé est enregistrée.' : 'Aucune clé enregistrée.';
}
const needKey = () => muted('Cette fonction utilise Gemini. Ajoutez votre clé dans les réglages.');
$('briefing-go').onclick = (e) => busy(e.target, async () => {
  if (!S.hasKey) return $('briefing').replaceChildren(needKey());
  $('briefing').replaceChildren(muted('Lecture des actualités et des marchés…'));
  try { $('briefing').replaceChildren(markdown((await api('briefing', {})).text), muted(`Résumé par Gemini à ${hour(Date.now())}, d’après les titres affichés dans Rocket.`)); $('s-briefing').textContent = `Préparé à ${hour(Date.now())}`; }
  catch (err) { $('briefing').replaceChildren(error(err)); }
});

// ---------- Bourse ----------
const chart = { symbol: '', name: '', range: '1mo' };
const price = (q) => num(q.price, /=X$/.test(q.symbol) ? 4 : 2) + (/^\^|=X$/.test(q.symbol) ? '' : ' ' + ({ EUR: '€', USD: '$' }[q.currency] || q.currency || ''));
async function loadMarkets() {
  try {
    const { items, at } = await api('markets');
    const groups = Map.groupBy ? Map.groupBy(items, (i) => i.group) : items.reduce((m, i) => m.set(i.group, [...(m.get(i.group) || []), i]), new Map());
    const box = document.createDocumentFragment();
    for (const [g, list] of [...groups].sort((a, b) => (b[0] === 'Mes valeurs') - (a[0] === 'Mes valeurs'))) {
      box.append(el('h3', { textContent: g }), el('div', { className: 'quotes' }, ...list.map((q) => {
        const b = el('button', { className: 'quote', onclick: () => { Object.assign(chart, { symbol: q.symbol, name: q.name }); loadChart(true); } },
          el('span', { textContent: q.name }), q.spark?.length > 1 ? sparkline(q.spark) : el('span'),
          el('b', { textContent: q.error ? 'Indisponible' : price(q) }),
          q.error || q.changePct == null ? el('span') : el('span', { className: 'pct ' + dir(q.changePct), textContent: pct(q.changePct) }));
        if (!q.error) b.title = `${q.open ? 'Séance en cours' : 'Dernier cours'} : ${new Date(q.time).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`;
        b.setAttribute('aria-pressed', q.symbol === chart.symbol);
        if (g !== 'Mes valeurs') return b;
        return el('div', { className: 'wq' }, b, el('button', { className: 'link rm', textContent: 'Ne plus suivre', onclick: async () => { await save({ watch: (S.watch || []).filter((w) => w.symbol !== q.symbol) }); loadMarkets(); } }));
      })));
    }
    $('markets').replaceChildren(box);
    const ok = items.filter((i) => !i.error);
    const main = ['^FCHI', '^GSPC', '^IXIC', 'BTC-EUR'].map((s) => ok.find((i) => i.symbol === s)).filter((q) => q?.changePct != null);
    $('s-markets').replaceChildren(...(main.length ? main.flatMap((q, i) => [i ? '   ·   ' : '', q.name + ' ', el('span', { className: dir(q.changePct), textContent: pct(q.changePct) })]) : ['Cours indisponibles pour le moment']));
    $('markets-at').textContent = `Actualisé à ${hour(at)}, puis chaque minute. Source : Yahoo Finance, certains cours sont différés.` + (ok.some((i) => i.stale) ? ' Certaines valeurs datent de la dernière connexion réussie.' : '');
  } catch (e) { $('s-markets').textContent = 'Cours indisponibles pour le moment'; }
}
const RANGES = [['1d', 'Jour'], ['5d', '5 jours'], ['1mo', '1 mois'], ['6mo', '6 mois'], ['1y', '1 an'], ['5y', '5 ans']];
async function loadChart(scroll) {
  const box = $('chart-box'), want = chart.symbol + chart.range;
  box.hidden = false;
  document.querySelectorAll('.quote').forEach((b) => b.setAttribute('aria-pressed', b.firstChild.textContent === chart.name));
  const area = el('div', {}, muted('Chargement du graphique…'));
  const chips = el('div', { className: 'chips' }, ...RANGES.map(([r, t]) => { const b = el('button', { textContent: t, onclick: () => { chart.range = r; loadChart(); } }); b.setAttribute('aria-pressed', r === chart.range); return b; }));
  const title = el('h3', { textContent: chart.name });
  box.replaceChildren(el('div', { className: 'chart-head' }, title, chips), area);
  if (scroll) box.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  try {
    const { points } = await api(`history?symbol=${encodeURIComponent(chart.symbol)}&range=${chart.range}`);
    if (want !== chart.symbol + chart.range) return;
    const intra = /d$/.test(chart.range), long = chart.range === '5y';
    const short = (t) => (chart.range === '1d' ? hour(t) : new Date(t).toLocaleDateString('fr-FR', long ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }));
    const full = (t) => new Date(t).toLocaleString('fr-FR', intra ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'medium' });
    const d = Math.abs(points[0][1]) < 10 ? 4 : 2;
    plot(area, { kind: 'line', label: `Cours de ${chart.name}`, fmt: (v) => num(v, d), points: points.map(([t, y]) => ({ y, label: short(t), tip: full(t) })) });
    const ys = points.map((p) => p[1]), change = (ys.at(-1) / ys[0] - 1) * 100;
    area.append(el('p', { className: 'muted' }, 'Sur la période : ', el('span', { className: dir(change), textContent: pct(change) }), `. Plus bas ${num(Math.min(...ys), d)}, plus haut ${num(Math.max(...ys), d)}.`),
      el('details', { className: 'data' }, el('summary', { textContent: 'Voir les chiffres' }), el('div', { className: 'scroll' }, table(['Date', 'Cours'], points.map(([t, y]) => [full(t), num(y, d)]).reverse()))));
  } catch (e) { area.replaceChildren(error(e)); }
}
function table(head, rows) {
  return el('table', {}, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { textContent: h })))), el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', { textContent: c }))))));
}
function picker(input, out, onPick) {
  let timer, turn = 0;
  input.oninput = () => {
    clearTimeout(timer); const me = ++turn, q = input.value.trim();
    if (q.length < 2) return out.replaceChildren();
    timer = setTimeout(async () => {
      try {
        const { items } = await api('symbols?q=' + encodeURIComponent(q));
        if (me !== turn) return;
        out.replaceChildren(...(items.length ? items.map((i) => el('button', { type: 'button', textContent: `${i.name} (${i.symbol}, ${i.exchange})`, onclick: () => { out.replaceChildren(); input.value = ''; onPick(i); } })) : [muted('Aucune valeur trouvée.')]));
      } catch (e) { if (me === turn) out.replaceChildren(error(e)); }
    }, 350);
  };
}
picker($('watch-q'), $('watch-r'), async (i) => {
  const watch = S.watch || [];
  if (!watch.some((w) => w.symbol === i.symbol)) await save({ watch: [...watch, { symbol: i.symbol, name: i.name }] });
  loadMarkets();
});

// ---------- Dividendes ----------
const DIV = { initial: 5000, monthly: 100, price: 50, dividend: 2.5, divGrowth: 3, priceGrowth: 3, years: 15, tax: 31.4, reinvest: true, currency: 'EUR' };
let divCur = 'EUR';
const form = $('div-form');
function fillDividend(v) { for (const k in v) { const f = form.elements[k]; if (f) f.type === 'checkbox' ? (f.checked = v[k]) : (f.value = v[k]); } divCur = v.currency || divCur; }
function drawDividend() {
  const v = {};
  for (const f of form.elements) if (f.name) v[f.name] = f.type === 'checkbox' ? f.checked : f.valueAsNumber;
  if (!form.checkValidity() || Object.values(v).some((x) => Number.isNaN(x))) return $('div-out').replaceChildren(muted('Complétez toutes les cases avec des nombres valides.'));
  const rows = projectDividends(v), end = rows.at(-1), cur = (x, d) => money(x, divCur, d);
  const stat = (t, x) => el('div', { className: 'stat' }, el('span', { textContent: t }), el('b', { textContent: x }));
  const box = el('div');
  $('div-out').replaceChildren(
    el('div', { className: 'stats' }, stat('Rendement brut actuel', num((v.dividend / v.price) * 100) + ' %'), stat('Dividendes nets, année 1', cur(rows[0].net)), stat(`Dividendes nets, année ${v.years}`, cur(end.net)), stat('Soit par mois', cur(end.net / 12)), stat('Total versé', cur(end.paid)), stat(v.reinvest ? 'Valeur finale' : 'Valeur finale, dividendes compris', cur(end.value))),
    el('h3', { textContent: 'Dividendes nets reçus chaque année' }), box,
    el('details', { className: 'data' }, el('summary', { textContent: 'Voir les chiffres' }), el('div', { className: 'scroll' }, table(['Année', 'Dividendes nets', 'Cumul', 'Versé', 'Valeur'], rows.map((r) => [r.year, cur(r.net), cur(r.total), cur(r.paid), cur(r.value)])))));
  plot(box, { kind: 'bar', label: 'Dividendes nets par année', fmt: (x) => cur(x), points: rows.map((r) => ({ y: r.net, label: 'An ' + r.year, tip: 'Année ' + r.year })) });
  $('s-dividend').textContent = `${cur(end.net / 12)} par mois dans ${v.years} ans`;
  return { ...v, currency: divCur };
}
let divTimer;
form.oninput = () => { const v = drawDividend(); clearTimeout(divTimer); if (v) divTimer = setTimeout(() => save({ dividend: v }), 600); };
form.onsubmit = (e) => e.preventDefault();
picker($('div-q'), $('div-r'), async (i) => {
  $('div-info').textContent = 'Recherche des dividendes…';
  try {
    const d = await api('dividends?symbol=' + encodeURIComponent(i.symbol));
    if (!d.price) throw new Error('Cours absent pour cette valeur.');
    fillDividend({ price: +d.price.toFixed(4), dividend: +d.annual.toFixed(4), currency: d.currency || 'EUR' });
    $('div-info').textContent = d.annual ? `${i.name} : ${money(d.annual, d.currency, 2)} par action versés sur 12 mois, au cours de ${money(d.price, d.currency, 2)}. Montants en ${d.currency}. Un dividende exceptionnel peut gonfler ce chiffre.` : `${i.name} : aucun dividende trouvé sur 12 mois.`;
    form.oninput();
  } catch (e) { $('div-info').textContent = e.message; }
});

// ---------- Actualités ----------
const current = { tech: 'tech', politics: 'france' };
const newest = {}, base = {};
function markSeen(slot) { if (newest[slot]) save({ seen: { ...S.seen, [slot]: Math.max(newest[slot], S.seen?.[slot] || 0) } }); }
async function loadNews(cat, box, slot) {
  if (!box.children.length) box.replaceChildren(muted('Chargement…'));
  try {
    const { items, at, stale } = await api('news?cat=' + cat);
    if (slot && current[slot] !== cat) return;
    const fresh = (i) => slot && base[slot] && i.time > base[slot];
    box.replaceChildren(el('ul', { className: 'news' }, ...items.map((i) => el('li', {}, el('span', {}, fresh(i) ? el('span', { className: 'new', textContent: 'Nouveau' }) : null, el('a', { href: i.link, target: '_blank', rel: 'noopener', textContent: i.title })), el('span', { className: 'muted', textContent: `${i.source}, ${ago(i.time)}` })))),
      muted(stale ? `Connexion impossible : titres reçus à ${hour(at)}.` : `Actualisé à ${hour(at)}, puis toutes les 10 minutes.`));
    if (!slot) return;
    if (cat === (slot === 'tech' ? 'tech' : 'france')) {
      newest[slot] = items[0].time;
      const n = items.filter(fresh).length;
      $('s-' + slot).replaceChildren(...(n ? [el('span', { className: 'new', textContent: n > 1 ? n + ' nouvelles' : '1 nouvelle' })] : []), items[0].title);
      if ($('p-' + slot).open) markSeen(slot);
    }
  } catch (e) { if (slot && current[slot] !== cat) return; box.replaceChildren(error(e)); if (slot) $('s-' + slot).textContent = 'Actualités indisponibles pour le moment'; }
}
document.querySelectorAll('[data-news]').forEach((c) => {
  const slot = c.dataset.news;
  const paint = () => c.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cat === current[slot]));
  c.onclick = (e) => { const cat = e.target.dataset.cat; if (!cat) return; current[slot] = cat; paint(); $('n-' + slot).replaceChildren(); loadNews(cat, $('n-' + slot), slot); };
  paint();
});

// ---------- Cuisine ----------
let kind = 'Toutes';
const allRecipes = () => [...(S.recipes || []), ...RECIPES];
function showRecipe(r, scroll) {
  let n = r.servings;
  const list = el('ul'), count = el('span'), info = el('p', { className: 'muted' });
  const lines = () => r.ingredients.map(([q, u, name]) => (q ? `${(+(q * n / r.servings).toFixed(q * n / r.servings < 10 ? 1 : 0)).toLocaleString('fr-FR')} ${u ? u + ' ' : ''}${name}` : name));
  const draw = () => { count.textContent = `${n} personne${n > 1 ? 's' : ''}`; list.replaceChildren(...lines().map((t) => el('li', { textContent: t }))); };
  const saved = (S.recipes || []).some((x) => x.name === r.name);
  const actions = el('div', { className: 'row' }, el('button', { textContent: 'Ajouter à ma liste', onclick: () => { addTodos(lines()); info.textContent = 'Ingrédients ajoutés à votre liste.'; } }),
    r.kind === 'IA' && !saved ? el('button', { textContent: 'Garder la recette', onclick: (e) => { save({ recipes: [r, ...(S.recipes || [])] }); e.target.remove(); drawRecipes(); } }) : null,
    saved ? el('button', { textContent: 'Oublier la recette', onclick: (e) => { save({ recipes: S.recipes.filter((x) => x.name !== r.name) }); e.target.remove(); drawRecipes(); } }) : null);
  $('recipe').replaceChildren(el('article', {}, el('header', {}, el('h2', { textContent: r.name }), muted(`${r.minutes} minutes${r.kind === 'IA' ? ', recette proposée par Gemini' : ', ' + r.kind.toLowerCase()}`)),
    el('div', {}, el('div', { className: 'stepper' }, el('button', { textContent: '−', ariaLabel: 'Moins de personnes', onclick: () => { n = Math.max(1, n - 1); draw(); } }), count, el('button', { textContent: '+', ariaLabel: 'Plus de personnes', onclick: () => { n = Math.min(30, n + 1); draw(); } })), list, actions, info),
    el('ol', {}, ...r.steps.map((s) => el('li', { textContent: s })))));
  draw();
  if (scroll) $('recipe').scrollIntoView({ block: 'nearest' });
}
function drawRecipes() {
  const kinds = ['Toutes', ...new Set(allRecipes().map((r) => r.kind))];
  if (!kinds.includes(kind)) kind = 'Toutes';
  $('kinds').replaceChildren(...kinds.map((k) => { const b = el('button', { textContent: k === 'IA' ? 'Mes recettes IA' : k, onclick: () => { kind = k; drawRecipes(); } }); b.setAttribute('aria-pressed', k === kind); return b; }));
  $('recipe-list').replaceChildren(...allRecipes().filter((r) => kind === 'Toutes' || r.kind === kind).map((r) => el('button', { onclick: () => showRecipe(r, true) }, el('span', { textContent: r.name }), el('span', { className: 'muted', textContent: r.minutes + ' min' }))));
}
function dayRecipe() {
  const now = new Date(), day = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5);
  const r = RECIPES[(day * 4) % RECIPES.length]; // 4 et 15 sont premiers entre eux : toutes les recettes passent
  $('s-recipes').textContent = `Aujourd’hui : ${r.name}, ${r.minutes} min`;
  showRecipe(r);
}
$('recipe-ai').onsubmit = (e) => { e.preventDefault(); busy(e.submitter || $('recipe-ai').querySelector('.primary'), async () => {
  if (!S.hasKey) return $('recipe').replaceChildren(needKey());
  $('recipe').replaceChildren(muted('Gemini cuisine…'));
  try { showRecipe(await api('recipe', { wish: $('wish').value })); } catch (err) { $('recipe').replaceChildren(error(err)); }
}); };
$('world').onclick = (e) => busy(e.target, async () => {
  try {
    const r = await api('world-recipe');
    $('recipe').replaceChildren(el('article', {}, el('header', {}, el('h2', { textContent: r.name }), muted(`${r.area ? `Cuisine : ${r.area}. ` : ''}Recette en anglais, source TheMealDB.`)),
      el('div', {}, /^https:/.test(r.image) ? el('img', { src: r.image, alt: '' }) : null, el('ul', {}, ...r.ingredients.map((t) => el('li', { textContent: t })))), el('ol', {}, ...r.steps.map((s) => el('li', { textContent: s })))));
  } catch (err) { $('recipe').replaceChildren(error(err)); }
});

// ---------- Ma liste ----------
function drawTodos() {
  const t = S.todos || [], left = t.filter((x) => !x.done).length;
  $('s-todos').textContent = left ? `${left} chose${left > 1 ? 's' : ''} à faire ou à acheter` : 'Rien en attente';
  $('todo-clean').hidden = left === t.length;
  $('todos').replaceChildren(...t.map((x, i) => el('li', {}, el('label', { className: x.done ? 'done' : '' }, el('input', { type: 'checkbox', checked: x.done, onchange: (e) => { save({ todos: t.map((y, k) => (k === i ? { ...y, done: e.target.checked } : y)) }); drawTodos(); } }), x.text))));
}
function addTodos(list) { save({ todos: [...(S.todos || []), ...list.map((text) => ({ text, done: false }))] }); drawTodos(); }
$('todo-form').onsubmit = (e) => { e.preventDefault(); const v = $('todo').value.trim(); if (v) addTodos([v]); $('todo').value = ''; };
$('todo-clean').onclick = () => { save({ todos: S.todos.filter((x) => !x.done) }); drawTodos(); };

// ---------- En-tête et réglages ----------
const SKY = [[0, 'ciel clair'], [2, 'peu nuageux'], [3, 'couvert'], [48, 'brouillard'], [57, 'bruine'], [67, 'pluie'], [77, 'neige'], [82, 'averses'], [86, 'averses de neige'], [99, 'orage']];
async function loadWeather() {
  try { const w = await api('weather'); $('weather').textContent = `${w.name} : ${Math.round(w.temp)} °C, ${SKY.find(([c]) => w.code <= c)?.[1] || ''}. ${Math.round(w.min)} à ${Math.round(w.max)} °C, pluie ${w.rain ?? 0} %`; }
  catch (e) { $('weather').textContent = 'Météo indisponible'; }
}
function drawDate() { $('date').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); }
const setTheme = (t) => { document.documentElement.dataset.theme = t; };
$('theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; setTheme(t); save({ theme: t }); };
$('settings-open').onclick = $('weather').onclick = () => { $('settings-msg').textContent = ''; $('settings').showModal(); };
$('settings-save').onclick = (e) => busy(e.target, async () => {
  const msg = $('settings-msg'); msg.className = '';
  try {
    if ($('key').value.trim()) { S.hasKey = (await api('key', { key: $('key').value })).hasKey; $('key').value = ''; showKey(); }
    if ($('city').value.trim()) { const c = await api('city', { name: $('city').value }); $('city').value = c.name; loadWeather(); }
    msg.textContent = 'Réglages enregistrés.';
  } catch (err) { msg.className = 'err'; msg.textContent = err.message; }
});
$('key-del').onclick = async () => { S.hasKey = (await api('key', { key: '' })).hasKey; showKey(); $('settings-msg').textContent = 'Clé supprimée.'; };

function loadAllNews() {
  loadNews(current.tech, $('n-tech'), 'tech'); loadNews(current.politics, $('n-politics'), 'politics');
  if ($('p-recipes').open) loadNews('recettes', $('n-recettes'));
}
let lastNews = 0, lastDay = '';
function tick(force) {
  if (document.hidden && !force) return api('ping').catch(() => {}); // garde Rocket en vie sans charger les sites
  const day = new Date().toDateString();
  if (day !== lastDay) { lastDay = day; drawDate(); dayRecipe(); }
  loadMarkets();
  if (force || Date.now() - lastNews > 10 * 60e3) { lastNews = Date.now(); loadAllNews(); loadWeather(); }
}
$('refresh').onclick = () => tick(true);

(async () => {
  try { S = await api('state'); } catch (e) { /* le bandeau l'indique déjà */ }
  setTheme(S.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  Object.assign(base, S.seen);
  for (const p of panels) p.open = (S.open || ['p-markets']).includes(p.id);
  fillDividend({ ...DIV, ...S.dividend });
  showKey(); drawTodos(); drawRecipes(); drawDividend();
  tick(true);
  requestAnimationFrame(() => setTimeout(() => panels.forEach((p) => p.addEventListener('toggle', () => onToggle(p))), 50));
  setInterval(tick, 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  let w = innerWidth, resizeTimer;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (innerWidth === w) return; w = innerWidth; if ($('p-dividend').open) drawDividend(); if (chart.symbol && $('p-markets').open) loadChart(); }, 250); });
})();
