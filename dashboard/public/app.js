'use strict';
// Tableau de bord — affichage. Les données viennent de /api/data (serveur local).

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

let DATA = null;
let peaSort = localStorage.getItem('peaSort') || 'ordre';
let calOffset = 0;
const RELOAD_MS = 5 * 60 * 1000;

// ---------- Horloge ----------
function clock() {
  const now = new Date();
  $('#time').textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('#date').textContent = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
const startDay = new Date().toDateString();
setInterval(() => {
  clock();
  // Changement de jour : on recharge tout (calendrier, données du jour).
  if (new Date().toDateString() !== startDay) location.reload();
}, 1000);
clock();

// ---------- Formats ----------
function fmtNum(v, dec) {
  if (v == null || !isFinite(v)) return '—';
  if (dec == null) dec = Math.abs(v) >= 1000 ? 2 : Math.abs(v) >= 10 ? 2 : 4;
  return v.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtPct(v) {
  if (v == null || !isFinite(v)) return '—';
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %';
}
const cls = (v) => (v > 0.005 ? 'up' : v < -0.005 ? 'down' : 'flat');
const CUR = { EUR: '€', USD: '$', GBP: '£', GBp: 'p', JPY: '¥', CHF: 'CHF', HKD: 'HK$', CNY: '¥', INR: '₹', BRL: 'R$', CAD: 'C$', AUD: 'A$' };

function ago(t) {
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

function sparkline(vals, w = 70, h = 22) {
  const v = (vals || []).filter((x) => x != null && isFinite(x));
  if (v.length < 2) return '';
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - min) / span) * (h - 4)).toFixed(1)}`).join(' ');
  const color = v[v.length - 1] >= v[0] ? 'var(--up)' : 'var(--down)';
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" points="${pts}"/></svg>`;
}

function badge(id, sec) {
  const b = $(`#${id} .badge`);
  if (!b) return;
  if (!sec) { b.textContent = ''; return; }
  b.classList.toggle('err', !!sec.erreur);
  b.title = sec.erreur || '';
  b.textContent = sec.erreur ? `⚠ hors ligne${sec.maj ? ' · ' + ago(sec.maj) : ''}` : sec.maj ? `mis à jour ${ago(sec.maj)}` : '';
}

// ---------- Bourse ----------
function renderIndices(sec) {
  badge('indices', sec);
  const d = sec && sec.data;
  const body = $('#indices .body');
  if (!d) { body.innerHTML = `<div class="empty">Cours indisponibles pour le moment.</div>`; return; }
  $('#indices .chips').innerHTML = (d.marches || []).map((q) => q.erreur ? '' :
    `<span class="chip" title="${esc(q.symbole)}">${esc(q.nom)}<b>${fmtNum(q.prix)}</b><span class="${cls(q.variationPct)}">${fmtPct(q.variationPct)}</span></span>`).join('');
  body.innerHTML = (d.indices || []).map((q) => {
    if (q.erreur) return `<div class="tile err" title="${esc(q.erreur)}"><div class="name">${esc(q.pays)} ${esc(q.nom)}</div><div class="price">—</div><div class="chg flat">indisponible</div></div>`;
    return `<div class="tile" title="${esc(q.symbole)} · veille ${fmtNum(q.veille)} · 1 mois ${fmtPct(q.variation1mPct)}">
      <div class="name"><span>${esc(q.pays)} ${esc(q.nom)}</span><span class="dot ${q.etat === 'ouvert' ? 'ouvert' : ''}" title="Marché ${esc(q.etat || '')}"></span></div>
      <div class="price">${fmtNum(q.prix, 2)}</div>
      <div class="chg ${cls(q.variationPct)}">${fmtPct(q.variationPct)}</div>
      ${sparkline(q.spark, 48, 18)}
    </div>`;
  }).join('');
}

function renderPea(sec) {
  badge('pea', sec);
  const d = sec && sec.data;
  const body = $('#pea .body');
  if (!d) { body.innerHTML = `<div class="empty">Cours indisponibles pour le moment.</div>`; return; }
  let rows = (d.pea || []).map((q, i) => ({ ...q, i }));
  const key = peaSort === 'jour' ? 'variationPct' : peaSort === 'mois' ? 'variation1mPct' : null;
  if (key) rows.sort((a, b) => (b[key] ?? -1e9) - (a[key] ?? -1e9));
  const ok = rows.filter((q) => !q.erreur);
  const up = ok.filter((q) => q.variationPct > 0).length;
  body.innerHTML = `<table class="pea">
    <thead><tr><th>Valeur</th><th>Cours</th><th>Jour</th><th>1 mois</th><th>30 séances</th></tr></thead>
    <tbody>${rows.map((q) => q.erreur
      ? `<tr title="${esc(q.erreur)}"><td class="n">${esc(q.nom)}<small>${esc(q.symbole)}</small></td><td colspan="4" class="flat">indisponible</td></tr>`
      : `<tr title="${esc(q.symbole)}">
          <td class="n">${esc(q.nom)}<small>${esc(q.symbole.replace(/\.(PA|AS|DE|MI|MC|BR)$/, ''))}</small></td>
          <td>${fmtNum(q.prix, 2)} ${esc(CUR[q.devise] || q.devise)}</td>
          <td><span class="pill ${cls(q.variationPct)}">${fmtPct(q.variationPct)}</span></td>
          <td class="${cls(q.variation1mPct)}">${fmtPct(q.variation1mPct)}</td>
          <td>${sparkline(q.spark, 80, 20)}</td>
        </tr>`).join('')}</tbody>
  </table>
  ${ok.length ? `<div class="hint">${up} en hausse · ${ok.length - up} en baisse ou stables aujourd'hui. Liste modifiable dans <code>dashboard/config.json</code>.</div>` : ''}`;
}

document.querySelectorAll('#pea .sort button').forEach((b) => b.addEventListener('click', () => {
  peaSort = b.dataset.s;
  localStorage.setItem('peaSort', peaSort);
  document.querySelectorAll('#pea .sort button').forEach((x) => x.classList.toggle('on', x === b));
  if (DATA) renderPea(DATA.sections.bourse);
}));
document.querySelectorAll('#pea .sort button').forEach((x) => x.classList.toggle('on', x.dataset.s === peaSort));

// ---------- Météo ----------
const WMO = {
  0: ['☀️', 'Ciel dégagé', '🌙'], 1: ['🌤️', 'Peu nuageux', '🌙'], 2: ['⛅', 'Partiellement nuageux', '☁️'], 3: ['☁️', 'Couvert'],
  45: ['🌫️', 'Brouillard'], 48: ['🌫️', 'Brouillard givrant'],
  51: ['🌦️', 'Bruine légère'], 53: ['🌦️', 'Bruine'], 55: ['🌧️', 'Bruine dense'], 56: ['🌧️', 'Bruine verglaçante'], 57: ['🌧️', 'Bruine verglaçante'],
  61: ['🌦️', 'Pluie faible'], 63: ['🌧️', 'Pluie'], 65: ['🌧️', 'Forte pluie'], 66: ['🌧️', 'Pluie verglaçante'], 67: ['🌧️', 'Pluie verglaçante'],
  71: ['🌨️', 'Neige faible'], 73: ['🌨️', 'Neige'], 75: ['❄️', 'Forte neige'], 77: ['🌨️', 'Grains de neige'],
  80: ['🌦️', 'Averses'], 81: ['🌧️', 'Averses'], 82: ['⛈️', 'Fortes averses'], 85: ['🌨️', 'Averses de neige'], 86: ['❄️', 'Averses de neige'],
  95: ['⛈️', 'Orage'], 96: ['⛈️', 'Orage avec grêle'], 99: ['⛈️', 'Orage avec grêle'],
};
const wIco = (c, day = true) => { const w = WMO[c] || ['🌡️', '—']; return !day && w[2] ? w[2] : w[0]; };
const wLbl = (c) => (WMO[c] || ['', 'Conditions inconnues'])[1];
const t0 = (v) => (v == null ? '—' : Math.round(v) + '°');

function renderMeteo(sec) {
  badge('meteo', sec);
  const d = sec && sec.data;
  const body = $('#meteo .body');
  if (!d) { body.innerHTML = `<div class="empty">Météo indisponible pour le moment.</div>`; return; }
  $('#meteo .where').textContent = d.lieu.nom + (d.lieu.pays ? ', ' + d.lieu.pays : '');
  const a = d.actuel, today = d.jours[0] || {};
  body.innerHTML = `
    <div class="w-now">
      <div class="ico">${wIco(a.code, a.jour)}</div>
      <div><div class="t">${t0(a.temp)}</div></div>
      <div>
        <div class="lbl">${esc(wLbl(a.code))}</div>
        <div class="sub">Ressenti ${t0(a.ressenti)} · ${t0(today.min)} / ${t0(today.max)}<br>
        💧 ${a.humidite ?? '—'} % · 💨 ${a.vent == null ? '—' : Math.round(a.vent)} km/h<br>
        🌅 ${esc(today.lever || '—')} · 🌇 ${esc(today.coucher || '—')}</div>
      </div>
    </div>
    <div class="w-hours">${d.heures.map((h) => `<div>${esc(h.heure.slice(0, 2))}h<i>${wIco(h.code, +h.heure.slice(0, 2) >= 7 && +h.heure.slice(0, 2) <= 19)}</i><b>${t0(h.temp)}</b>${h.pluie ? h.pluie + '%' : ''}</div>`).join('')}</div>
    <table class="w-days">${d.jours.map((j, i) => {
      const dt = new Date(j.date + 'T12:00:00');
      const name = i === 0 ? "aujourd'hui" : i === 1 ? 'demain' : dt.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' });
      return `<tr><td>${name}</td><td title="${esc(wLbl(j.code))}">${wIco(j.code)}</td><td class="rain">${j.pluie ? '💧' + j.pluie + '%' : ''}</td><td class="r"><span class="min">${t0(j.min)}</span> / <b>${t0(j.max)}</b></td></tr>`;
    }).join('')}</table>`;
}

// ---------- News ----------
function renderNews(id, sec) {
  badge(id, sec);
  const items = sec && sec.data;
  const body = $(`#${id} .body`);
  if (!items || !items.length) { body.innerHTML = `<div class="empty">Aucune actualité pour le moment.</div>`; return; }
  const fresh = Date.now() - 3 * 3600000;
  body.innerHTML = items.map((n) => `<a href="${esc(n.lien)}" target="_blank" rel="noopener" class="${n.date && n.date > fresh ? 'fresh' : ''}">
      <div class="tt">${esc(n.titre)}</div>
      <div class="meta"><b>${esc(n.source)}</b>${n.date ? ' · ' + ago(n.date) : ''}</div>
    </a>`).join('');
}

// ---------- Calendrier ----------
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}
function holidays(y) {
  const e = easter(y);
  const plus = (n) => { const d = new Date(e); d.setDate(d.getDate() + n); return isoDay(d); };
  return {
    [`${y}-01-01`]: "Jour de l'an", [plus(1)]: 'Lundi de Pâques', [`${y}-05-01`]: 'Fête du Travail', [`${y}-05-08`]: 'Victoire 1945',
    [plus(39)]: 'Ascension', [plus(50)]: 'Lundi de Pentecôte', [`${y}-07-14`]: 'Fête nationale', [`${y}-08-15`]: 'Assomption',
    [`${y}-11-01`]: 'Toussaint', [`${y}-11-11`]: 'Armistice 1918', [`${y}-12-25`]: 'Noël',
  };
}
const localEvents = () => { try { return JSON.parse(localStorage.getItem('events') || '[]'); } catch (e) { return []; } };
const saveLocal = (list) => localStorage.setItem('events', JSON.stringify(list));

function allEvents() {
  const y = new Date().getFullYear();
  const hol = { ...holidays(y - 1), ...holidays(y), ...holidays(y + 1) };
  const ev = [];
  for (const [date, titre] of Object.entries(hol)) ev.push({ date, heure: '', titre, type: 'hol' });
  localEvents().forEach((e, idx) => ev.push({ ...e, type: 'local', idx }));
  const ics = DATA && DATA.sections.agenda && DATA.sections.agenda.data;
  if (ics && ics.evenements) ics.evenements.forEach((e) => ev.push({ ...e, type: 'ics' }));
  return ev.sort((a, b) => (a.date + (a.heure || '00:00')).localeCompare(b.date + (b.heure || '00:00')));
}

function renderAgenda() {
  const sec = DATA && DATA.sections.agenda;
  badge('agenda', sec && sec.data && sec.data.configure ? sec : null);
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + calOffset, 1);
  const today = isoDay(now);
  const events = allEvents();
  const byDay = {};
  events.forEach((e) => { (byDay[e.date] = byDay[e.date] || []).push(e); });
  const startWd = (first.getDay() + 6) % 7; // lundi = 0
  const cur = new Date(first); cur.setDate(1 - startWd);
  let cells = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((h) => `<div class="h">${h}</div>`).join('');
  for (let i = 0; i < 42; i++) {
    const k = isoDay(cur);
    const list = byDay[k] || [];
    const c = ['d', cur.getMonth() !== first.getMonth() ? 'out' : '', k === today ? 'today' : '', cur.getDay() % 6 === 0 ? 'we' : '',
      list.some((e) => e.type === 'hol') ? 'hol' : '', list.some((e) => e.type !== 'hol') ? 'has' : ''].filter(Boolean).join(' ');
    cells += `<div class="${c}" data-day="${k}" title="${esc(list.map((e) => (e.heure ? e.heure + ' ' : '') + e.titre).join('\n'))}">${cur.getDate()}</div>`;
    cur.setDate(cur.getDate() + 1);
    if (i >= 34 && cur.getMonth() !== first.getMonth()) break;
  }
  const horizon = isoDay(new Date(now.getTime() + 30 * 86400000));
  const upcoming = events.filter((e) => e.date >= today && e.date <= horizon).slice(0, 12);
  const when = (e) => {
    const d = new Date(e.date + 'T12:00:00');
    const lbl = e.date === today ? "aujourd'hui" : d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
    return lbl + (e.heure ? ' ' + e.heure : '');
  };
  $('#agenda .body').innerHTML = `
    <div class="cal-title">${first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</div>
    <div class="cal">${cells}</div>
    <div class="upcoming"><h3>À venir (30 jours)</h3>
      ${upcoming.length ? upcoming.map((e) => `<div class="ev ${e.type}"><span class="when">${esc(when(e))}</span><span class="what">${esc(e.titre)}${e.lieu ? ` <small class="flat">· ${esc(e.lieu)}</small>` : ''}</span>${e.type === 'local' ? `<button class="x" data-del="${e.idx}" title="Supprimer">✕</button>` : ''}</div>`).join('') : '<div class="empty">Rien de prévu.</div>'}
    </div>
    <div class="hint">Cliquez sur un jour pour ajouter un événement.${sec && sec.data && sec.data.configure ? '' : ' Pour afficher votre Google Agenda / Outlook, collez son adresse .ics dans <code>config.json</code>.'}</div>`;
}

$('#agenda .body').addEventListener('click', (ev) => {
  const del = ev.target.closest('[data-del]');
  if (del) {
    const list = localEvents();
    list.splice(+del.dataset.del, 1);
    saveLocal(list); renderAgenda();
    return;
  }
  const day = ev.target.closest('[data-day]');
  if (!day) return;
  const d = new Date(day.dataset.day + 'T12:00:00');
  const titre = prompt(`Nouvel événement le ${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}\n(vous pouvez commencer par une heure, ex. « 14:30 Dentiste »)`);
  if (!titre || !titre.trim()) return;
  const m = titre.trim().match(/^(\d{1,2})[:h](\d{2})\s+(.+)$/);
  const list = localEvents();
  list.push(m ? { date: day.dataset.day, heure: `${pad(m[1])}:${m[2]}`, titre: m[3] } : { date: day.dataset.day, heure: '', titre: titre.trim() });
  saveLocal(list); renderAgenda();
});
document.querySelectorAll('#agenda .cal-nav button').forEach((b) => b.addEventListener('click', () => {
  calOffset = +b.dataset.m === 0 ? 0 : calOffset + +b.dataset.m;
  renderAgenda();
}));

// ---------- Chargement ----------
function renderAll() {
  const s = DATA.sections;
  // Garde la position de défilement de chaque panneau.
  const scroll = [...document.querySelectorAll('.panel .body')].map((b) => b.scrollTop);
  requestAnimationFrame(() => document.querySelectorAll('.panel .body').forEach((b, i) => { b.scrollTop = scroll[i]; }));
  renderIndices(s.bourse);
  renderPea(s.bourse);
  renderMeteo(s.meteo);
  renderNews('tech', s.tech);
  renderNews('monde', s.monde);
  renderAgenda();
  const errs = Object.values(s).filter((x) => x && x.erreur).length;
  $('#status').textContent = errs ? `⚠ ${errs} source(s) injoignable(s) · ${new Date(DATA.genere).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : `À jour · ${new Date(DATA.genere).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
}

async function load(force) {
  const btn = $('#refresh');
  btn.disabled = true;
  if (force) $('#status').textContent = 'Mise à jour…';
  try {
    const res = await fetch(force ? '/api/refresh' : '/api/data', { method: force ? 'POST' : 'GET' });
    DATA = await res.json();
    renderAll();
  } catch (e) {
    $('#status').textContent = '⚠ Serveur arrêté : relancez « Lancer Tableau de bord.bat »';
  } finally {
    btn.disabled = false;
  }
}

$('#refresh').addEventListener('click', () => load(true));
renderAgenda();
load(false);
setInterval(() => load(false), RELOAD_MS);
// Les « il y a … » restent justes entre deux chargements.
// (on ne met à jour que les badges pour ne pas perdre la position de lecture)
setInterval(() => {
  if (!DATA) return;
  const s = DATA.sections;
  badge('indices', s.bourse); badge('pea', s.bourse); badge('meteo', s.meteo); badge('tech', s.tech); badge('monde', s.monde);
}, 60 * 1000);
