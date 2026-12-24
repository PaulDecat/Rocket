'use strict';
// Actualités : flux RSS publics, fusionnés, dédoublonnés, triés du plus récent au plus ancien.
const { get, cached } = require('./http');

const g = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=fr&gl=FR&ceid=FR:fr`;
const topic = (t) => `https://news.google.com/rss/headlines/section/topic/${t}?hl=fr&gl=FR&ceid=FR:fr`;

// Google mélange la politique de tous les pays francophones : on ne garde que ces médias.
const MEDIAS = /^(le monde|le figaro|lib[ée]ration|franceinfo|france info|bfm|le parisien|public s[ée]nat|lcp|europe 1|le point|l.express|l.opinion|l.humanit[ée]|mediapart|ouest-france|les echos|la croix|le nouvel obs|marianne|rtl|france inter|20 minutes|tf1|la tribune|huffpost|le huffpost|politico|sud ouest|la d[ée]p[êe]che|ladepeche|france 24|rfi|euronews|courrier international|tv5)/i;
const FILTERS = { france: (i) => MEDIAS.test(i.source) && !/r[ée]sultats de l.[ée]lection/i.test(i.title), monde: (i) => MEDIAS.test(i.source) };

const FEEDS = {
  tech: [topic('TECHNOLOGY'), g('"intelligence artificielle" OR OpenAI OR Anthropic OR Gemini OR Nvidia when:2d'), 'https://www.numerama.com/feed/', 'https://www.lemonde.fr/pixels/rss_full.xml'],
  ia: [g('"intelligence artificielle" when:2d'), g('OpenAI OR ChatGPT OR Anthropic OR Claude OR Gemini OR Mistral IA when:2d')],
  france: [g('Macron OR Matignon OR Élysée when:2d'), g('gouvernement Sénat députés when:2d'), g('présidentielle 2027 when:2d'), 'https://www.lemonde.fr/politique/rss_full.xml', 'https://www.francetvinfo.fr/politique.rss'],
  monde: [topic('WORLD'), g('diplomatie internationale when:2d'), 'https://www.lemonde.fr/international/rss_full.xml', 'https://www.france24.com/fr/rss'],
  recettes: [g('recette facile OR "recette de" cuisine when:7d')],
};

const NAMED = { quot: '"', apos: "'", nbsp: ' ', lt: '<', gt: '>', amp: '&', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', hellip: '…', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê' };
function code(n) { return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; }
function decode(s) {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, x, n) => (d ? code(+d) : x ? code(parseInt(x, 16)) : NAMED[n.toLowerCase()] ?? m));
}
function text(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  if (!m) return '';
  const raw = m[1].trim();
  const cd = raw.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return decode(cd ? cd[1] : raw).replace(/<\/?[a-z][^>]*>/gi, '').replace(/\s+/g, ' ').trim();
}

function parseRss(xml, url) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const google = host === 'news.google.com';
  const site = { 'lemonde.fr': 'Le Monde', 'numerama.com': 'Numerama', 'francetvinfo.fr': 'franceinfo', 'france24.com': 'France 24' }[host] || host;
  const items = [];
  for (const [b] of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    let title = text(b, 'title');
    const link = text(b, 'link');
    const source = (google && text(b, 'source')) || site;
    if (google && title.endsWith(' - ' + source)) title = title.slice(0, -source.length - 3);
    const time = Date.parse(text(b, 'pubDate'));
    if (title && /^https?:\/\//.test(link) && Number.isFinite(time)) items.push({ title, link, source, time });
  }
  return items;
}

const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);

function merge(items, max = 15, perSource = 3) {
  const seen = new Set(), count = {}, keep = [], rest = [];
  for (const it of [...items].sort((a, b) => b.time - a.time)) {
    const k = norm(it.title);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    count[it.source] = (count[it.source] || 0) + 1;
    (count[it.source] <= perSource ? keep : rest).push(it); // pas un seul journal qui remplit la page
  }
  return [...keep.slice(0, max), ...rest.slice(0, Math.max(0, max - keep.length))].sort((a, b) => b.time - a.time);
}

async function getNews(cat) {
  if (!Object.hasOwn(FEEDS, cat)) throw Object.assign(new Error('Rubrique inconnue'), { status: 404 });
  const { value, at, stale } = await cached('n:' + cat, 10 * 60e3, async () => {
    const got = await Promise.allSettled(FEEDS[cat].map(async (u) => parseRss(await (await get(u)).text(), u)));
    const items = merge(got.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter(FILTERS[cat] || (() => true)));
    if (!items.length) throw new Error('Aucun site d’actualité n’a répondu');
    return items;
  });
  return { items: value, at, stale };
}

module.exports = { getNews, parseRss, merge };
