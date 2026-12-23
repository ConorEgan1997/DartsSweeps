import { createStore } from './store.js';
import { randInt, randFrac } from './rng.js';
import { Wheel } from './wheel.js';
import { DRAW_2026_27 } from './draw-2026-27.js';
import { CATEGORIES_2026_27 } from './categories-2026-27.js';
import { fetchWikiHTML, parseResults, pairKey } from './wiki.js';
import { drawStandings, drawSummary } from './shareimg.js';
import { SCHEDULE_2026_27 } from './schedule-2026-27.js';

/* ================================================================ constants */
const CATS = [
  { k: 'pdc', l: 'PDC top 40', s: 'PDC' },
  { k: 'pt', l: 'Pro Tour top 40', s: 'PT' },
  { k: 'int', l: 'International qualifiers', s: 'INT' },
];
const CAT = Object.fromEntries(CATS.map((c) => [c.k, c]));
const STAGES = [
  [1, 'Round 1', '#d42a2f', 0], [2, 'Round 2', '#ee7b1c', 0], [3, 'Round 3', '#2e6fd8', 0], [4, 'Round 4', '#7d3fc6', 0],
  [5, 'Quarter-final', '#f3c816', 1], [6, 'Semi-final', '#e2489c', 0], [7, 'Runner-up', '#b3b6b8', 1], [8, 'Winner', '#2fbf4f', 1],
].map(([v, l, c, d]) => ({ v, l, c, d }));
const STAGE = Object.fromEntries(STAGES.map((s) => [s.v, s]));
const PRIZES = [
  { k: 'overall', l: 'Overall winner', cat: null },
  { k: 'pt', l: 'Best Pro Tour pick', cat: 'pt' },
  { k: 'int', l: 'Best international qualifier', cat: 'int' },
];
const RN = [['Round 1', '11–19 Dec'], ['Round 2', '20–23 Dec'], ['Round 3', '27–29 Dec'], ['Round 4', '29–30 Dec'], ['Quarter-finals', 'Fri 1 Jan'], ['Semi-finals', 'Sat 2 Jan'], ['Final', 'Sun 3 Jan']];
const TO = [3, 3, 4, 4, 5, 6, 7]; // sets needed to win, per round
const PER = 2; // players per participant per category

const blankMain = () => ({
  title: 'World Darts Championship Sweepstake', buyIn: 20, split: { overall: 50, pt: 25, int: 25 },
  participants: [], players: [], draws: { pdc: [], pt: [], int: [] },
});
const WIKI_DEFAULT = '2027 PDC World Darts Championship';
const blankFx = () => ({ draw: [], scores: {}, wiki: WIKI_DEFAULT });

/* ================================================================ state */
let S = blankMain(), F = blankFx();
let EP = [], PK = [], B = [], DI = {};
let store = null, admin = false, view = 'standings', fxRound = 0, fxAuto = false;
let dcat = 'pdc';
let ME = (() => { try { return localStorage.getItem('darts-sweepstake:me') || ''; } catch { return ''; } })();
function setMe(id) { ME = id; try { id ? localStorage.setItem('darts-sweepstake:me', id) : localStorage.removeItem('darts-sweepstake:me'); } catch {} render(); }

/* ================================================================ helpers */
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const money = (n) => '€' + (Math.round(n * 100) / 100).toLocaleString('en-IE', { maximumFractionDigits: 2 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const pot = () => S.participants.length * (+S.buyIn || 0);
const partName = (id) => S.participants.find((x) => x.id === id)?.name || '(removed)';
const rawById = (id) => S.players.find((p) => p.id === id);
const pById = (id) => EP.find((p) => p.id === id);
const playerName = (id) => rawById(id)?.name || '(removed)';
const pickOf = (pid, cat, slot) => PK.find((k) => k.pid === pid && k.cat === cat && k.slot === slot);
const ownerOf = (plid) => PK.find((k) => k.player === plid);
// How far a player has got: out in round k = k; still in and playing in round k = k + 0.5
// (so being through to a later round beats waiting to play an earlier one); winner = 8.
const val = (p) => (!p ? -1 : p.exit ? p.exit : p.reached ? p.reached + 0.5 : 1.5);
const cmp = (a, b) => val(b) - val(a) || (b?.avg || 0) - (a?.avg || 0);
const ROUND_IN = ['', 'in round 1', 'in round 2', 'in round 3', 'in round 4', 'in the quarter-finals', 'in the semi-finals', 'in the final'];
const stageTxt = (p) => (p.exit ? STAGE[p.exit].l : p.reached ? ROUND_IN[p.reached].replace(/^i/, 'I') : 'Still in');

function normalizeMain(d) {
  const o = Object.assign(blankMain(), d || {});
  o.split = Object.assign(blankMain().split, o.split || {});
  for (const k of ['participants', 'players']) if (!Array.isArray(o[k])) o[k] = [];
  o.draws = Object.assign({ pdc: [], pt: [], int: [] }, o.draws || {});
  for (const c of CATS) if (!Array.isArray(o.draws[c.k])) o.draws[c.k] = [];
  o.players.forEach((p) => { p.exit = +p.exit || 0; p.avg = p.avg === '' || p.avg == null ? null : +p.avg; });
  return o;
}
const normalizeFx = (d) => ({ draw: Array.isArray(d?.draw) ? d.draw : [], scores: d?.scores && typeof d.scores === 'object' ? d.scores : {}, wiki: d?.wiki || WIKI_DEFAULT });

/* ================================================================ fixtures bracket */
function bracket() {
  const R = []; let prev = null;
  for (let r = 0; r < 7; r++) {
    const n = 64 >> r, ms = [];
    for (let i = 0; i < n; i++) {
      const a = r ? prev[2 * i].w : F.draw[i]?.a || null;
      const b = r ? prev[2 * i + 1].w : F.draw[i]?.b || null;
      const raw = F.scores[r + '-' + i];
      const valid = !!(raw && a && b && raw.na === a.n && raw.nb === b.n);
      const sc = valid ? raw : null;
      const sa = sc?.a ?? null, sb = sc?.b ?? null;
      let w = null, l = null;
      if (sa != null && sb != null) {
        if (sa >= TO[r] && sa > sb) { w = a; l = b; } else if (sb >= TO[r] && sb > sa) { w = b; l = a; }
      }
      ms.push({ r, i, a, b, sa, sb, aa: sc?.aa ?? null, ab: sc?.ab ?? null, w, l, stale: !!raw && !valid && (raw.a != null || raw.b != null) });
    }
    R.push(ms); prev = ms;
  }
  return R;
}

/** Work out everything that follows from the stored data. */
function derive() {
  // picks, from the recorded draw
  PK = [];
  for (const c of CATS) {
    const count = {};
    for (const st of S.draws[c.k]) {
      if (!st.player) continue;
      count[st.pid] = (count[st.pid] || 0) + 1;
      PK.push({ pid: st.pid, cat: c.k, slot: count[st.pid], player: st.player });
    }
  }
  // tournament progress, from the fixtures
  B = bracket(); DI = {};
  for (const m of B[0]) for (const p of [m.a, m.b]) if (p) DI[norm(p.n)] = { exit: 0, avgs: [], reached: 1 };
  B.forEach((ms, r) => ms.forEach((m) => [m.a, m.b].forEach((p) => { if (p && DI[norm(p.n)]) DI[norm(p.n)].reached = Math.max(DI[norm(p.n)].reached, r + 1); })));
  for (const ms of B) for (const m of ms) {
    if (m.a && m.aa != null) DI[norm(m.a.n)]?.avgs.push(+m.aa);
    if (m.b && m.ab != null) DI[norm(m.b.n)]?.avgs.push(+m.ab);
    if (m.l && DI[norm(m.l.n)]) DI[norm(m.l.n)].exit = m.r === 6 ? 7 : m.r + 1;
    if (m.w && m.r === 6 && DI[norm(m.w.n)]) DI[norm(m.w.n)].exit = 8;
  }
  EP = S.players.map((p) => {
    const d = DI[norm(p.name)];
    if (!d) return p;
    const auto = d.avgs.length > 0;
    return { ...p, exit: d.exit, reached: d.reached, avg: auto ? Math.round((d.avgs.reduce((x, y) => x + y, 0) / d.avgs.length) * 100) / 100 : p.avg, linked: true, avgAuto: auto };
  });
}

/* ================================================================ prizes */
function bestFor(pid, cat) {
  const ps = PK.filter((k) => k.pid === pid && (!cat || k.cat === cat)).map((k) => pById(k.player)).filter(Boolean);
  ps.sort(cmp); return ps[0];
}
function leaders(cat) {
  const rows = S.participants.map((x) => ({ x, p: bestFor(x.id, cat) })).filter((r) => r.p);
  rows.sort((a, b) => cmp(a.p, b.p));
  return rows.length ? rows.filter((r) => cmp(r.p, rows[0].p) === 0) : [];
}
// Only players someone drew count. If an undrawn player goes furthest, the prize
// simply goes to the furthest-going player that someone does have. Ties are split equally.
function prizeState(pr) {
  const L = leaders(pr.cat);
  const inScope = (k) => !pr.cat || k.cat === pr.cat;
  const anyAlive = PK.some((k) => inScope(k) && pById(k.player) && !pById(k.player).exit);
  const amount = (pot() * (+S.split[pr.k] || 0)) / 100;
  return { L, inScope, decided: L.length > 0 && !anyAlive, amount, each: L.length ? amount / L.length : 0 };
}
function prizeInfo(pr) {
  const { L, inScope, decided, each } = prizeState(pr);
  if (!L.length) return { html: '<span style="color:#b9b29e">Draw not made yet</span>', txt: 'Draw not made yet' };
  const top = L[0].p;
  if (!decided && (!pr.cat || (L.length > 4 && !top.exit))) {
    const n = S.participants.filter((x) => PK.some((k) => k.pid === x.id && inScope(k) && pById(k.player) && !pById(k.player).exit)).length;
    return { html: `<b>${n}</b> still in with a chance`, txt: `${n} still in with a chance` };
  }
  const tag = decided ? (L.length > 1 ? `<span class="tag">Tied · ${money(each)} each</span>` : '<span class="tag won">Won</span>') : '<span class="tag">Leading</span>';
  return {
    html: L.map((r) => `<b>${esc(r.x.name)}</b> · ${esc(r.p.name)} <span style="color:#b9b29e">${esc(stageTxt(r.p))}${r.p.avg ? ' · avg ' + esc(r.p.avg) : ''}</span>`).join('<br>') + ' ' + tag,
    txt: (decided ? (L.length > 1 ? `Tied, ${money(each)} each: ` : '') : 'Leading: ') + L.map((r) => `${r.x.name} (${r.p.name}, ${stageTxt(r.p)}${r.p.avg ? ', avg ' + r.p.avg : ''})`).join('; '),
  };
}
function renderPayouts() {
  const st = PRIZES.map((pr) => ({ pr, ...prizeState(pr) }));
  const settled = st.filter((x) => x.decided);
  const totals = {};
  settled.forEach((x) => x.L.forEach((r) => { totals[r.x.id] = (totals[r.x.id] || 0) + x.each; }));
  const rows = st.map((x) => `<tr><td>${x.pr.l}</td><td>${x.decided ? x.L.map((r) => `<b>${esc(r.x.name)}</b> <span class="mute small">${esc(r.p.name)}</span>`).join('<br>') : '<span class="mute">Not settled yet</span>'}</td><td class="num">${money(x.amount)}${x.decided && x.L.length > 1 ? `<div class="small mute">${money(x.each)} each</div>` : ''}</td></tr>`).join('');
  const tot = Object.entries(totals).sort((a, b) => b[1] - a[1]).map(([pid, v]) => `<li><span>${esc(partName(pid))}${pid === ME ? ' <span class="you">You</span>' : ''}</span><b>${money(v)}</b></li>`).join('');
  let paid = '';
  if (admin && S.participants.length) {
    const unpaid = S.participants.filter((x) => !x.paid);
    paid = `<p class="small" style="margin:12px 0 0"><b>Paid in:</b> ${S.participants.length - unpaid.length} of ${S.participants.length} (${money((S.participants.length - unpaid.length) * (+S.buyIn || 0))} of ${money(pot())})${unpaid.length ? ` · <span style="color:var(--red)">still owed by ${unpaid.map((x) => esc(x.name)).join(', ')}</span>` : ' · everyone has paid'} <span class="mute">(only you see this)</span></p>`;
  }
  $('#payouts').innerHTML = S.participants.length ? `<h3 id="payH">Payouts</h3>
    <table class="res pay"><thead><tr><th>Prize</th><th>Winner</th><th style="text-align:right">Amount</th></tr></thead><tbody>${rows}</tbody></table>
    ${tot ? `<h4>Who gets what</h4><ul class="list totals">${tot}</ul>` : '<p class="small mute" style="margin:10px 0 0">Each prize is settled once every drawn player in it is out (or has won the tournament). If two people tie on round and average, they split that prize equally.</p>'}
    ${paid}` : '';
}

/* ================================================================ render */
function render() {
  derive();
  $('#title').textContent = S.title; document.title = S.title;
  $('#pot').textContent = money(pot());
  $('#potSub').textContent = `${S.participants.length} entries × ${money(+S.buyIn || 0)}`;
  $('#prizes').innerHTML = PRIZES.map((pr) => {
    const i = prizeInfo(pr);
    return `<div class="prize"><div class="amt">${money((pot() * (+S.split[pr.k] || 0)) / 100)}</div><div class="lbl">${pr.l}</div><div class="who">${i.html}</div></div>`;
  }).join('');
  renderGrid();
  renderPayouts();
  renderRemaining();
  renderFixtures();
  renderDrawInfo();
  if (admin) { renderResults(); renderParts(); renderPlayers(); renderSettings(); }
}

function cell(p) {
  if (!p) return '<td class="empty">—</td>';
  const av = p.avg ? `<span class="av">${esc(p.avg)}</span>` : '';
  if (!p.exit) return `<td class="alive" title="Still in">${esc(p.name)}${av}</td>`;
  const s = STAGE[p.exit];
  return `<td class="pk${s.d ? ' dk' : ''}" style="background:${s.c}" title="${esc(s.l)}">${esc(p.name)}${av}</td>`;
}
function chip(p) {
  if (!p) return '<div class="chip none">Not drawn yet</div>';
  const av = p.avg ? `<span class="av">${esc(p.avg)}</span>` : '';
  if (!p.exit) return `<div class="chip alive">${esc(p.name)}${av}<span class="st">Still in</span></div>`;
  const s = STAGE[p.exit];
  return `<div class="chip out${s.d ? ' dk' : ''}" style="background:${s.c}">${esc(p.name)}${av}<span class="st">${p.exit >= 7 ? s.l : 'Out in ' + s.l.toLowerCase()}</span></div>`;
}
function renderGrid() {
  if (!S.participants.length) {
    $('#grid').innerHTML = `<div class="empty-state">${admin ? 'Add participants and players, then run the draw.' : "The sweepstake hasn't been set up yet."}</div>`;
    $('#legend').innerHTML = ''; return;
  }
  const q = norm($('#sq').value), sort = $('#ssort').value;
  let rows = S.participants.map((x, i) => {
    const picks = CATS.map((c) => [1, 2].map((sl) => { const k = pickOf(x.id, c.k, sl); return k ? pById(k.player) : null; }));
    const alive = picks.flat().filter((p) => p && !p.exit).length;
    return { x, i, picks, alive, drawn: PK.some((k) => k.pid === x.id) };
  });
  if (ME && !S.participants.some((x) => x.id === ME)) ME = '';
  const meSel = $('#me');
  $('#mebar').hidden = !S.participants.length;
  meSel.innerHTML = '<option value="">Choose your name…</option>' + S.participants.map((x) => `<option value="${esc(x.id)}"${x.id === ME ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
  $('#fshow').querySelector('option[value="me"]').hidden = !ME;
  if (q) rows = rows.filter((r) => norm(r.x.name).includes(q) || r.picks.flat().some((p) => p && norm(p.name).includes(q)));
  if (sort === 'alive') rows.sort((a, b) => b.alive - a.alive || a.i - b.i);
  if (sort === 'az') rows.sort((a, b) => a.x.name.localeCompare(b.x.name));
  if (ME) rows.sort((a, b) => (b.x.id === ME) - (a.x.id === ME)); // your card first
  if (!rows.length) { $('#grid').innerHTML = '<div class="empty-state">Nobody matches that search.</div>'; return; }
  const cards = rows.map((r) => `<article class="pc${r.x.id === ME ? ' me' : ''}"><h3><span>${esc(r.x.name)}${r.x.id === ME ? ' <span class="you">You</span>' : ''}</span><span class="in">${r.drawn ? `<b>${r.alive}</b> of 6 still in` : 'Not drawn yet'}</span></h3>
    ${CATS.map((c, ci) => `<div class="cat"><span class="cl">${c.s}</span>${chip(r.picks[ci][0])}${chip(r.picks[ci][1])}</div>`).join('')}</article>`).join('');
  const heads = CATS.flatMap((c) => [c.s + ' 1', c.s + ' 2']);
  const body = rows.map((r) => `<tr${r.x.id === ME ? ' class="me"' : ''}><td class="nm">${esc(r.x.name)}${r.x.id === ME ? ' <span class="you">You</span>' : ''}</td>${r.picks.flat().map(cell).join('')}<td class="num">${r.drawn ? r.alive : '—'}</td></tr>`).join('');
  $('#grid').innerHTML = `<div class="cards">${cards}</div><div class="gridwrap scroll"><table class="grid"><thead><tr><th>Name</th>${heads.map((h) => `<th>${h}</th>`).join('')}<th>Still in</th></tr></thead><tbody>${body}</tbody></table></div>`;
  $('#legend').innerHTML = '<span><i style="background:var(--alive);border:1px solid var(--green)"></i>Still in</span>' +
    STAGES.map((s) => `<span><i style="background:${s.c}"></i>${s.v >= 7 ? s.l : s.l + ' exit'}</span>`).join('');
}

/* ================================================================ players remaining */
let remCat = '';
function nextMatch(p) {
  if (!p.reached || p.exit) return null;
  const m = B[p.reached - 1].find((x) => (x.a && norm(x.a.n) === norm(p.name)) || (x.b && norm(x.b.n) === norm(p.name)));
  if (!m) return null;
  const meA = m.a && norm(m.a.n) === norm(p.name), opp = meA ? m.b : m.a;
  return { opp: opp ? opp.n : (m.r ? tbdLabel(m.r, m.i, meA ? 1 : 0) : 'TBD'), sc: schedOf(m) };
}
function renderRemaining() {
  const alive = EP.filter((p) => !p.exit || p.exit === 8);
  const count = (k) => alive.filter((p) => !k || p.cat === k).length;
  $('#remCat').innerHTML = [['', 'All'], ...CATS.map((c) => [c.k, c.k === 'pt' ? 'Pro Tour' : c.s])]
    .map(([k, l]) => `<button role="tab" data-c="${k}" class="${k === remCat ? 'on' : ''}" aria-selected="${k === remCat}">${l} <span class="n">${count(k)}</span></button>`).join('');
  const hide = $('#remDrawn').checked;
  const rows = alive.filter((p) => (!remCat || p.cat === remCat) && (!hide || ownerOf(p.id))).sort(cmp);
  if (!S.players.length) { $('#remList').innerHTML = '<li class="empty-state">No players yet.</li>'; return; }
  if (!rows.length) { $('#remList').innerHTML = '<li class="empty-state">Nobody left here.</li>'; return; }
  let pos = 0, prev = null;
  $('#remList').innerHTML = rows.map((p, i) => {
    if (!prev || cmp(prev, p) !== 0) pos = i + 1; // equal stage and average share a position
    prev = p;
    const o = ownerOf(p.id), mine = o && o.pid === ME, nm = nextMatch(p);
    const next = p.exit === 8 ? 'World champion' : nm ? `Next: ${nm.opp}${nm.sc ? ' · ' + sessLabel(nm.sc) : ''}` : '';
    return `<li class="${mine ? 'mine' : ''}${!o ? ' undrawn' : ''}"><span class="pos">${pos}</span>
      <span class="who"><b>${esc(p.name)}</b> <span class="cat c-${p.cat}">${CAT[p.cat].s}</span><br>
      <span class="own2">${o ? esc(partName(o.pid)) + (mine ? ' <span class="you">You</span>' : '') : 'Not drawn'}</span>${next ? ` <span class="nx">· ${esc(next)}</span>` : ''}</span>
      <span class="st"><b>${esc(stageTxt(p))}</b>${p.avg ? `<br><span class="mute">avg ${esc(p.avg)}</span>` : ''}</span></li>`;
  }).join('');
}
$('#remCat').addEventListener('click', (e) => { const b = e.target.closest('button[data-c]'); if (b) { remCat = b.dataset.c; renderRemaining(); } });
$('#remDrawn').addEventListener('change', renderRemaining);

/* ================================================================ fixtures view */
function ownMap() {
  const o = {};
  for (const k of PK) { const p = rawById(k.player); if (p) { const n = norm(p.name); o[n] = (o[n] ? o[n] + ', ' : '') + partName(k.pid); } }
  return o;
}
const surname = (p) => (p ? p.n.split(' ').slice(-1)[0] : 'TBD');
function tbdLabel(r, i, side) {
  const pm = B[r - 1][2 * i + side];
  return pm.a || pm.b ? `Winner of ${surname(pm.a)} / ${surname(pm.b)}` : 'To be decided';
}
function plRow(m, side, own) {
  const p = side ? m.b : m.a, s = side ? m.sb : m.sa, av = side ? m.ab : m.aa;
  const cls = m.w && p ? (m.w === p ? 'win' : 'lose') : '';
  const o = p && own[norm(p.n)];
  const isMine = p && MYN.has(norm(p.n));
  const nm = p ? `<span class="nm">${esc(p.n)}${o ? `<span class="own${isMine ? ' mine' : ''}">${esc(o)}</span>` : ''}</span>` : `<span class="nm tbd">${esc(tbdLabel(m.r, m.i, side))}</span>`;
  const right = admin && m.a && m.b
    ? `<span class="ins"><input class="a" data-k="${side ? 'ab' : 'aa'}" type="number" step="0.01" min="0" max="180" inputmode="decimal" placeholder="avg" value="${av ?? ''}" aria-label="${esc(p.n)} average"><input class="s" data-k="${side ? 'b' : 'a'}" type="number" min="0" max="${TO[m.r]}" inputmode="numeric" value="${s ?? ''}" aria-label="${esc(p.n)} sets"></span>`
    : `<span class="sc">${av != null ? `<span class="mavg">avg ${esc(av)}</span> ` : ''}${s ?? ''}</span>`;
  return `<div class="pl ${cls}"><span class="sd">${p?.s ? esc(p.s) : ''}</span>${nm}${right}</div>`;
}
let MYN = new Set();
// order of play: matches are looked up by their two players, so it works for any round
const SCHED = new Map(SCHEDULE_2026_27.map((x, k) => [pairKey(x.p[0], x.p[1]), { ...x, k }]));
const schedOf = (m) => (m.a && m.b ? SCHED.get(pairKey(m.a.n, m.b.n)) : null);
const SESS = { A: 'Afternoon · 12:30', E: 'Evening · 19:00' };
function sessLabel(x) {
  const d = new Date(x.d + 'T12:00:00Z');
  return `${d.toLocaleDateString('en-IE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })} · ${SESS[x.s] || x.s}`;
}
function matchHTML(m, own, meta = '') {
  return `<div class="match${m.w ? ' done' : ''}${m.stale ? ' stale' : ''}" data-r="${m.r}" data-i="${m.i}">${meta ? `<div class="mmeta">${esc(meta)}</div>` : ''}${plRow(m, 0, own)}${plRow(m, 1, own)}${m.stale && admin ? '<div class="small" style="color:#ee7b1c">An earlier result changed — enter this score again.</div>' : ''}</div>`;
}
let fxStale = false, fxTyping = false;
let fxView = (() => { try { return localStorage.getItem('darts-sweepstake:fxview') || 'list'; } catch { return 'list'; } })(), fxQ = 0;
/* ---------- bracket view (read-only) ---------- */
const bName = (p) => { const w = p.n.split(' '); return w.length > 1 ? w[0][0] + '. ' + w.slice(1).join(' ') : p.n; };
function bRow(m, side, own, mine) {
  const p = side ? m.b : m.a, s = side ? m.sb : m.sa;
  if (!p) {
    const t = m.r ? tbdLabel(m.r, m.i, side) : 'TBD';
    return `<div class="brow tbd" title="${esc(t)}"><span class="bs"></span><span class="bn">${esc(m.r ? t.replace('Winner of ', '') : t)}</span><span class="bsc"></span></div>`;
  }
  const o = own[norm(p.n)], cls = [m.w ? (m.w === p ? 'win' : 'lose') : '', mine.has(norm(p.n)) ? 'mine' : ''].join(' ');
  return `<div class="brow ${cls}" title="${esc(p.n + (o ? ' · ' + o : ''))}"><span class="bs">${p.s ? esc(p.s) : ''}</span><span class="bn">${esc(bName(p))}${o ? `<span class="bo"> · ${esc(o)}</span>` : ''}</span><span class="bsc">${s ?? ''}</span></div>`;
}
function renderBracket(own, mine, q, show) {
  const quarters = [0, 1, 2, 3].map((k) => { const top = F.draw[k * 16]?.a; return `Quarter ${k + 1}${top ? ' · ' + bName(top).replace(/^\w\. /, '') : ''}`; });
  $('#bqtabs').innerHTML = [...quarters, 'Finals'].map((l, k) => `<button data-q="${k}" class="${k === fxQ ? 'on' : ''}">${esc(l)}</button>`).join('');
  const cols = fxQ < 4 ? [0, 1, 2, 3, 4].map((r) => { const per = (64 >> r) / 4; return { r, ms: B[r].slice(fxQ * per, (fxQ + 1) * per) }; })
    : [4, 5, 6].map((r) => ({ r, ms: B[r] }));
  const box = (m) => {
    const ps = [m.a, m.b].filter(Boolean);
    const hit = q && ps.some((p) => norm(p.n).includes(q));
    const keep = show === 'sweep' ? ps.some((p) => own[norm(p.n)]) : show === 'me' ? ps.some((p) => mine.has(norm(p.n))) : true;
    return `<div class="bslot"><div class="bbox${hit ? ' hl' : ''}${(q && !hit) || !keep ? ' dim' : ''}">${bRow(m, 0, own, mine)}${bRow(m, 1, own, mine)}</div></div>`;
  };
  const body = (ms) => {
    if (ms.length === 1) return `<div class="bpair single">${box(ms[0])}</div>`;
    let h = ''; for (let k = 0; k < ms.length; k += 2) h += `<div class="bpair">${box(ms[k])}${box(ms[k + 1])}</div>`; return h;
  };
  let html = cols.map((c) => `<div class="bcol"><div class="bhead">${RN[c.r][0]}<small>${RN[c.r][1]}</small></div><div class="bbody">${body(c.ms)}</div></div>`).join('');
  if (fxQ === 4) {
    const champ = B[6][0].w, o = champ && own[norm(champ.n)];
    html += `<div class="bcol bchamp"><div class="bhead">Champion<small>Sun 3 Jan</small></div><div class="bbody"><div class="bpair single"><div class="bslot"><div class="bbox champ">${champ ? `<b>${esc(champ.n)}</b>${o ? `<span>${esc(o)}</span>` : ''}` : '<span class="mute">To be decided</span>'}</div></div></div></div></div>`;
  }
  $('#fxList').innerHTML = `<p class="small mute bhint">Swipe sideways for later rounds.</p><div class="bracket scroll"><div class="bcols">${html}</div></div>`;
}

function renderFixtures() {
  // Never rebuild the list under someone typing scores: wait until they leave it.
  if (fxTyping || $('#fxList').contains(document.activeElement)) { fxStale = true; return; }
  fxStale = false;
  const isB = fxView === 'bracket';
  $$('#fxview button').forEach((b) => { b.classList.toggle('on', b.dataset.v === fxView); b.setAttribute('aria-selected', b.dataset.v === fxView); });
  $('#rtabs').hidden = isB; $('#bqtabs').hidden = !isB; $('#fxNote').hidden = isB;
  $('#rtabs').innerHTML = RN.map(([l, d], r) => {
    const done = B[r] ? B[r].filter((m) => m.w).length : 0;
    return `<button data-r="${r}" class="${r === fxRound ? 'on' : ''}">${l}<small>${d} · ${done}/${64 >> r}</small></button>`;
  }).join('');
  $('#fxNote').textContent = `${RN[fxRound][0]}: first to ${TO[fxRound]} sets.` +
    (admin ? ' Type the sets for each player. The winner moves on and the sweepstake updates by itself. Averages are optional and feed the tie-breaker.' : '');
  const own = ownMap();
  MYN = new Set(PK.filter((k) => k.pid === ME).map((k) => norm(rawById(k.player)?.name)));
  if (admin && F.draw.length === 64 && S.players.length) {
    const miss = S.players.filter((p) => !DI[norm(p.name)]).map((p) => p.name);
    $('#fxWarn').innerHTML = miss.length ? `<div class="warn"><b>${miss.length} sweepstake player${miss.length > 1 ? 's' : ''} not found in the draw</b>, so their results won't update by themselves: ${miss.map(esc).join(', ')}. Check the spelling on the Players tab.</div>` : '';
  } else $('#fxWarn').innerHTML = '';
  $('#wikiBtn').hidden = !admin || F.draw.length !== 64;
  if (wikiRows) renderWiki();
  if (F.draw.length !== 64) {
    $('#fxList').innerHTML = `<div class="empty-state">${admin ? 'Load the World Championship draw from Settings.' : 'Fixtures coming soon.'}</div>`;
    return;
  }
  const show = $('#fshow').value, n = 64 >> fxRound, q = norm($('#fq').value);
  const mine = new Set(PK.filter((k) => k.pid === ME).map((k) => norm(rawById(k.player)?.name)));
  if (isB) { renderBracket(own, mine, q, show); return; }
  // Matches still to play come first, in order of play (grouped by session), then any
  // not yet scheduled, then finished matches at the bottom in the same order.
  const list = B[fxRound].filter((m) => {
    const ps = [m.a, m.b].filter(Boolean);
    if (q && !ps.some((p) => norm(p.n).includes(q))) return false;
    if (show === 'sweep' && !ps.some((p) => own[norm(p.n)])) return false;
    if (show === 'me' && !ps.some((p) => mine.has(norm(p.n)))) return false;
    return true;
  }).map((m) => ({ m, sc: schedOf(m) }));
  const byPlay = (x, y) => (x.sc ? x.sc.k : 1e6 + x.m.i) - (y.sc ? y.sc.k : 1e6 + y.m.i);
  const todo = list.filter((x) => !x.m.w).sort(byPlay), done = list.filter((x) => x.m.w).sort(byPlay);
  const quarter = (m) => (n >= 4 ? `Quarter ${Math.floor(m.i / (n / 4)) + 1}` : '');
  let html = '', head = null;
  const open = (h, cls = '') => { if (head !== null) html += '</div>'; html += `<div class="qhead${cls}">${esc(h)}</div><div class="mlist">`; head = h; };
  for (const { m, sc } of todo) {
    const h = sc ? sessLabel(sc) : (m.a && m.b ? 'Time to be confirmed' : 'Waiting for earlier results');
    if (h !== head) open(h);
    html += matchHTML(m, own, quarter(m));
  }
  if (done.length) {
    open(`Finished (${done.length})`, ' fin');
    for (const { m, sc } of done) html += matchHTML(m, own, [sc && sessLabel(sc).replace(/ · \d\d:\d\d$/, ''), quarter(m)].filter(Boolean).join(' · '));
  }
  $('#fxList').innerHTML = list.length ? html + '</div>' : '<div class="empty-state">No matches for that search.</div>';
}
/** Update one match card in place (keeps the cursor where it is while typing scores). */
function patchCard(card, m) {
  card.classList.toggle('done', !!m.w);
  card.classList.toggle('stale', m.stale);
  const rows = card.querySelectorAll('.pl');
  [m.a, m.b].forEach((p, i) => {
    rows[i].classList.toggle('win', !!(m.w && m.w === p));
    rows[i].classList.toggle('lose', !!(m.w && m.w !== p));
  });
}
/* ---------- check results against Wikipedia ---------- */
let wikiRows = null, wikiPlan = null;
/** Work through the rounds in order (each round's winners decide the next round's matches). */
function planWiki(rows, mode) {
  const idx = new Map(rows.map((w) => [pairKey(w.p[0], w.p[1]), w]));
  const saved = F, sim = { ...F, scores: { ...F.scores } }, list = [];
  try {
    for (let r = 0; r < 7; r++) {
      F = sim;
      const Bs = bracket();
      for (const m of Bs[r]) {
        if (!m.a || !m.b) continue;
        const w = idx.get(pairKey(m.a.n, m.b.n)); if (!w) continue;
        const flip = norm(w.p[0]) !== norm(m.a.n);
        const sa = flip ? w.s[1] : w.s[0], sb = flip ? w.s[0] : w.s[1];
        const aa = flip ? w.avg[1] : w.avg[0], ab = flip ? w.avg[0] : w.avg[1];
        if (sa === sb || Math.max(sa, sb) !== TO[r]) continue; // not finished (or not this format)
        const key = r + '-' + m.i, raw = sim.scores[key];
        const cur = raw && raw.na === m.a.n && raw.nb === m.b.n && raw.a != null && raw.b != null ? raw : null;
        let kind = 'same';
        if (!cur) kind = 'new';
        else if (cur.a !== sa || cur.b !== sb) kind = 'diff';
        else if ((aa != null && cur.aa !== aa) || (ab != null && cur.ab !== ab)) kind = 'avg';
        const next = { na: m.a.n, nb: m.b.n, a: sa, b: sb, aa: aa ?? raw?.aa ?? null, ab: ab ?? raw?.ab ?? null, t: raw?.t || Date.now() };
        if (mode === 'gaps' && cur) { // keep what was typed; only fill missing averages
          next.a = cur.a; next.b = cur.b;
          next.aa = cur.aa ?? aa ?? null; next.ab = cur.ab ?? ab ?? null;
        }
        list.push({ r, key, a: m.a.n, b: m.b.n, kind, cur, wiki: { a: sa, b: sb, aa, ab }, next });
        sim.scores[key] = next;
      }
    }
  } finally { F = saved; }
  const strip = (o) => (o ? { na: o.na, nb: o.nb, a: o.a, b: o.b, aa: o.aa ?? null, ab: o.ab ?? null } : null);
  const changed = list.filter((c) => JSON.stringify(strip(c.next)) !== JSON.stringify(strip(c.cur)));
  return { list, sim, changed };
}
const fmtAvg = (x) => (x == null ? '' : ` (${x})`);
function renderWiki() {
  const el = $('#wikiPanel');
  if (!admin || !wikiRows) { el.innerHTML = ''; return; }
  const all = planWiki(wikiRows, 'all'), gaps = planWiki(wikiRows, 'gaps');
  wikiPlan = { all, gaps };
  const L = all.list, cnt = (k) => L.filter((c) => c.kind === k).length;
  const rows = L.filter((c) => c.kind !== 'same').map((c) => {
    const w = `${esc(c.a)} ${c.wiki.a}–${c.wiki.b} ${esc(c.b)}`;
    const label = { new: 'New', diff: 'Different', avg: 'Averages' }[c.kind];
    const mine = c.kind === 'diff' ? ` <span class="mute">· you have ${c.cur.a}–${c.cur.b}</span>` : '';
    return `<li><span class="wk ${c.kind}">${label}</span> <span class="mute small">${RN[c.r][0]}</span> ${w}<span class="mute small">${esc(fmtAvg(c.wiki.aa))} v${esc(fmtAvg(c.wiki.ab))}</span>${mine}</li>`;
  }).join('');
  el.innerHTML = `<div class="card" style="margin-bottom:14px">
    <div class="fxbar"><h3 style="font-size:22px">Results from Wikipedia</h3><button class="x" id="wikiClose">Close</button></div>
    <p class="small mute" style="margin:4px 0 10px">${L.length} finished matches found · ${cnt('same')} match what you entered · ${cnt('new')} new · ${cnt('diff')} different · ${cnt('avg')} with averages to add</p>
    ${rows ? `<ul class="list" style="max-height:320px;overflow:auto;margin-bottom:12px">${rows}</ul>` : '<p>Everything you entered matches Wikipedia.</p>'}
    <div class="row">
      ${all.changed.length ? `<button class="go" id="wikiAll">Use Wikipedia for all ${all.changed.length}${cnt('diff') ? ` (replaces ${cnt('diff')} of yours)` : ''}</button>` : ''}
      ${cnt('diff') && gaps.changed.length ? `<button id="wikiGaps">Only fill gaps, keep my scores (${gaps.changed.length})</button>` : ''}
    </div>
    <p class="small mute" style="margin:10px 0 0">Source: <a href="https://en.wikipedia.org/wiki/${encodeURIComponent(F.wiki.replace(/ /g, '_'))}" target="_blank" rel="noopener">Wikipedia: ${esc(F.wiki)}</a>. Volunteers edit it, so check anything that looks odd.</p>
  </div>`;
}
async function checkWiki() {
  const btn = $('#wikiBtn'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const names = F.draw.flatMap((m) => [m.a.n, m.b.n]);
    wikiRows = parseResults(await fetchWikiHTML(F.wiki), names);
    if (!wikiRows.length) toast('No finished results found on the Wikipedia page yet.');
    renderWiki();
  } catch (e) {
    toast('Could not read Wikipedia: ' + (e?.message || e) + '. Check the page name in Settings.');
  } finally { btn.disabled = false; btn.textContent = 'Check results on Wikipedia'; }
}
function applyWiki(mode) {
  const plan = wikiPlan && wikiPlan[mode]; if (!plan) return;
  F = { ...F, scores: plan.sim.scores };
  toast(`${plan.changed.length} result${plan.changed.length === 1 ? '' : 's'} updated from Wikipedia`);
  save('fixtures');
  renderWiki();
}

function autoRound() {
  if (fxAuto || F.draw.length !== 64) return;
  fxAuto = true; derive();
  const r = B.findIndex((ms) => ms.some((m) => m.a && m.b && !m.w));
  fxRound = r < 0 ? 6 : r;
}

/* ================================================================ draw (two wheels) */
const wP = new Wheel($('#wP'), { ring: ['#1d8a4b', '#d42a2f'], empty: 'Everyone has two' });
const wL = new Wheel($('#wL'), { ring: ['#d42a2f', '#1d8a4b'], empty: 'No players left' });
const cursor = { pdc: null, pt: null, int: null }; // actions already shown on screen
let animating = false, replaying = false, stopReq = false, holdWheels = false;

const steps = (cat) => S.draws[cat];
const doneCount = (cat, pid) => steps(cat).filter((s) => s.pid === pid && s.player).length;
const eligible = (cat) => S.participants.filter((x) => doneCount(cat, x.id) < PER);
function pool(cat) {
  const used = new Set(steps(cat).map((s) => s.player).filter(Boolean));
  return S.players.filter((p) => p.cat === cat && !used.has(p.id));
}
const pending = (cat) => { const st = steps(cat), l = st[st.length - 1]; return l && !l.player ? l : null; };
const totalActions = (cat) => steps(cat).reduce((n, s) => n + 1 + (s.player ? 1 : 0), 0);
function actionAt(cat, a) {
  let n = 0;
  for (const s of steps(cat)) {
    if (a === n) return { s, kind: 'p' };
    n++;
    if (s.player) { if (a === n) return { s, kind: 'l' }; n++; }
  }
  return null;
}

function renderDrawInfo() {
  $('#dcat').innerHTML = CATS.map((c) => `<button role="tab" aria-selected="${c.k === dcat}" data-c="${c.k}" class="${c.k === dcat ? 'on' : ''}">${c.s}</button>`).join('');
  const c = CAT[dcat], st = steps(dcat);
  const pend = pending(dcat);
  $('#dHint').textContent = `${c.l}: wheel 1 picks a participant, wheel 2 picks their player. A participant leaves wheel 1 once they have two; a darts player leaves wheel 2 as soon as they're drawn.`;
  // only list what has been shown on the wheels so far (matters during a replay or live animation)
  const lim = cursor[dcat] ?? totalActions(dcat);
  let a = 0, made = 0; const items = [];
  for (let i = 0; i < st.length && a < lim; i++) {
    const s = st[i]; a++;
    if (s.player && a < lim) {
      a++; made++;
      items.push(`<li><span class="n">${made}</span><span><b>${esc(partName(s.pid))}</b> · ${esc(playerName(s.player))}</span></li>`);
    } else items.push(`<li class="pend"><span class="n">${made + 1}</span><span><b>${esc(partName(s.pid))}</b> · player to come…</span></li>`);
  }
  $('#dList').innerHTML = items.join('') || '<li class="mute" style="display:block">No picks yet.</li>';
  const need = S.participants.length * PER;
  $('#dBar').style.width = need ? Math.min(100, (made / need) * 100) + '%' : '0';
  $('#dCount').textContent = need ? `${made} of ${need} ${c.s} picks made` : 'No participants yet';
  // a spin that is saved but not yet shown on the wheel counts as still spinning
  const busy = animating || (cursor[dcat] ?? totalActions(dcat)) < totalActions(dcat);
  // owner controls
  $('#dOwner').hidden = !admin;
  if (admin) {
    const pl = pool(dcat).length, el = eligible(dcat).length;
    const spin = $('#spin');
    // the result is saved before the wheel stops, so say nothing about it until the animation ends
    if (busy) spin.textContent = 'Spinning…';
    else if (pend) spin.textContent = `Spin for ${partName(pend.pid)}'s player`;
    else if (!el) spin.textContent = `${c.s} draw complete`;
    else spin.textContent = 'Spin for a participant';
    spin.disabled = animating || (!pend && (!el || !pl)) || (pend && !pl);
    $('#undo').disabled = animating || !st.length;
    $('#resetCat').disabled = animating || !st.length;
  }
  $('#replay').disabled = animating || !st.length;
  $('#stopReplay').hidden = !replaying;
  const complete = st.length > 0 && !pend && (!eligible(dcat).length || !pool(dcat).length);
  const showDone = complete && !animating && !replaying && !holdWheels;
  $('#v-draw').classList.toggle('complete', showDone);
  $('#dDone').hidden = !showDone;
  $('#dRes').hidden = showDone;
  if (showDone) $('#dDone').innerHTML = `<b>The ${c.s} draw is complete.</b> ${pool(dcat).length ? `${pool(dcat).length} ${c.s} player${pool(dcat).length > 1 ? 's were' : ' was'} left undrawn. ` : ''}Tap <b>Watch the replay</b> to see every spin.`;
  if (!busy) { // counts change only once the spin has been shown
    $('#wPcap').textContent = `${eligible(dcat).length} still to get two`;
    $('#wLcap').textContent = `${pool(dcat).length} ${c.s} players left`;
  }
  if (!animating && !holdWheels) idleWheels();
}
function idleWheels() {
  const pend = pending(dcat);
  const el = eligible(dcat);
  wP.setItems(el.map((x) => x.name), pend ? el.findIndex((x) => x.id === pend.pid) : -1);
  wL.setItems(pool(dcat).map((p) => p.name));
  const done = steps(dcat).length && !pend && (!el.length || !pool(dcat).length);
  $('#dRes').innerHTML = pend ? `<b>${esc(partName(pend.pid))}</b> is up — their player is next` : done ? `${CAT[dcat].s} draw complete · ${steps(dcat).filter((s) => s.player).length} picks` : (steps(dcat).length ? 'Ready for the next spin' : 'Waiting for the draw to start');
}

async function animateAction(act, speed) {
  const { s, kind } = act;
  if (kind === 'p') {
    wP.setItems(s.pw.map(partName));
    wL.setItems((s.lw || pool(dcat).map((p) => p.id)).map(playerName));
    $('#dRes').textContent = 'Spinning for a participant…';
    await wP.spinTo(s.pi, s.pf, speed);
    $('#dRes').innerHTML = `<b>${esc(partName(s.pid))}</b> is up — spinning for their player next`;
  } else {
    wL.setItems(s.lw.map(playerName));
    $('#dRes').innerHTML = `Spinning for <b>${esc(partName(s.pid))}</b>…`;
    await wL.spinTo(s.li, s.lf, speed);
    $('#dRes').innerHTML = `<b>${esc(partName(s.pid))}</b> draws <b>${esc(playerName(s.player))}</b>`;
  }
}

/** Show any spins that haven't been animated yet (owner's own, live ones from the database, or a replay). */
async function catchUp(speed) {
  if (animating) return;
  animating = true; let shown = 0;
  try {
    for (;;) {
      const cat = dcat, tot = totalActions(cat);
      if (cursor[cat] == null || cursor[cat] > tot) cursor[cat] = tot;
      if (stopReq || cursor[cat] >= tot) break;
      if (!replaying && tot - cursor[cat] > 6) cursor[cat] = tot - 1; // far behind (e.g. phone was asleep): just show the latest
      renderDrawInfo();
      const act = actionAt(cat, cursor[cat]);
      // live: same speed the organiser used; replay: the speed the viewer picked
      await animateAction(act, replaying ? speed : (act.kind === 'p' ? act.s.sp : act.s.sp2) || 'quick');
      cursor[cat]++; shown++;
      if (replaying && speed !== 'instant') await sleep(speed === 'full' ? 1100 : 450);
    }
  } finally {
    if (stopReq) cursor[dcat] = totalActions(dcat);
    animating = false; replaying = false; stopReq = false;
    holdWheels = shown > 0;
    renderDrawInfo();
  }
}

async function ownerSpin() {
  if (!admin || animating) return;
  const cat = dcat, c = CAT[cat], st = steps(cat), pend = pending(cat);
  holdWheels = false;
  if (pend) {
    const lw = pool(cat).map((p) => p.id);
    if (!lw.length) { toast(`No ${c.s} players left on the wheel — add more on the Players tab.`); return stopAuto(); }
    const li = randInt(lw.length);
    Object.assign(pend, { lw, li, lf: randFrac(), player: lw[li], at2: Date.now(), sp2: $('#speed').value });
  } else {
    const pw = eligible(cat).map((x) => x.id);
    if (!pw.length) { toast(`Everyone has two ${c.s} players.`); return stopAuto(); }
    if (!pool(cat).length) { toast(`No ${c.s} players left on the wheel.`); return stopAuto(); }
    const pi = randInt(pw.length);
    st.push({ pid: pw[pi], pw, pi, pf: randFrac(), player: null, at: Date.now(), sp: $('#speed').value });
  }
  save('main');
  await catchUp();
  if ($('#auto').checked && view === 'draw' && dcat === cat && (pending(cat) || (eligible(cat).length && pool(cat).length))) {
    await sleep({ full: 1200, quick: 600, instant: 200 }[$('#speed').value] || 600);
    if ($('#auto').checked) ownerSpin();
  } else stopAuto();
}
const stopAuto = () => { $('#auto').checked = false; };

/** New data arrived: animate new spins in the category on screen; jump the others to the end. */
function syncDrawCursors() {
  for (const c of CATS) {
    if (c.k === dcat && view === 'draw') continue;
    if (!replaying || c.k !== dcat) cursor[c.k] = totalActions(c.k);
  }
  if (view === 'draw' && !replaying) catchUp();
}

/* ================================================================ admin pages */
function renderResults() {
  const q = $('#rq').value.trim().toLowerCase(), cat = $('#rcat').value, only = $('#ronly').checked;
  const rows = EP.filter((p) => (!cat || p.cat === cat) && (!q || p.name.toLowerCase().includes(q)) && (!only || ownerOf(p.id)))
    .sort((a, b) => CATS.findIndex((c) => c.k === a.cat) - CATS.findIndex((c) => c.k === b.cat) || a.name.localeCompare(b.name));
  const opts = (p) => `<option value="0"${!p.exit ? ' selected' : ''}>Still in</option>` + STAGES.map((s) => `<option value="${s.v}"${p.exit === s.v ? ' selected' : ''}>${s.v >= 7 ? s.l : 'Out in ' + s.l}</option>`).join('');
  $('#rbody').innerHTML = rows.map((p) => {
    const o = ownerOf(p.id);
    return `<tr data-id="${esc(p.id)}"><td><span class="swatch" style="background:${p.exit ? STAGE[p.exit].c : 'transparent'};border:1px solid var(--line)"></span><b>${esc(p.name)}</b></td><td class="small mute">${CAT[p.cat].s}</td><td class="small">${o ? esc(partName(o.pid)) : '<span class="mute">—</span>'}</td><td><select class="stage" aria-label="Stage for ${esc(p.name)}"${p.linked ? ' disabled' : ''}>${opts(p)}</select>${p.linked ? '<div class="small mute">From fixtures</div>' : ''}</td><td style="text-align:right"><input class="avg" type="number" step="0.01" min="0" max="180" inputmode="decimal" placeholder="avg" value="${p.avg ?? ''}" aria-label="Average for ${esc(p.name)}"${p.avgAuto ? ' disabled title="Worked out from match averages"' : ''}></td></tr>`;
  }).join('') || '<tr><td colspan="5" class="mute">No players match.</td></tr>';
}
function renderParts() {
  if ($('#plist').contains(document.activeElement)) return;
  const unpaid = S.participants.filter((x) => !x.paid).length;
  $('#partSub').textContent = `${S.participants.length} participants · pot ${money(pot())}${unpaid ? ` · ${unpaid} not marked paid` : ''}`;
  $('#plist').innerHTML = S.participants.map((x) => `<li data-id="${esc(x.id)}"><input class="pname" value="${esc(x.name)}" aria-label="Name" style="flex:1"><label class="row small" style="gap:6px"><input type="checkbox" class="paid"${x.paid ? ' checked' : ''} style="min-height:0;width:20px;height:20px"> Paid</label><button class="x pdel" aria-label="Remove ${esc(x.name)}">Remove</button></li>`).join('');
}
function renderPlayers() {
  if ($('#pcols').contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') return;
  const need = S.participants.length * PER;
  const used = new Set(S.players.map((p) => norm(p.name)));
  $('#drawNames').innerHTML = F.draw.flatMap((m) => [m.a, m.b]).filter((p) => !used.has(norm(p.n))).map((p) => `<option value="${esc(p.n)}">`).join('');
  $('#pcols').innerHTML = CATS.map((c) => {
    const ps = S.players.filter((p) => p.cat === c.k), cl = need ? (ps.length >= need ? 'ok' : 'bad') : '';
    const spare = need && ps.length > need ? ` · ${ps.length - need} will be left on the wheel (they don't count for prizes)` : '';
    return `<div class="card" data-cat="${c.k}"><h3>${c.l}</h3><div class="count ${cl}">${ps.length} added${need ? ` · ${need} needed for the draw` : ''}${spare}</div>
      <div class="row" style="margin-top:10px;flex-wrap:nowrap"><input class="pone" list="drawNames" placeholder="Type a name" aria-label="Add a ${c.s} player" style="flex:1"><button class="go plone">Add</button></div>
      <details style="margin-top:8px"><summary class="small">Paste several</summary><textarea class="padd" placeholder="One player per line" style="margin-top:8px"></textarea><button class="go pladd" style="margin-top:8px">Add to ${c.s}</button></details>
      <ul class="list">${ps.map((p) => `<li data-id="${esc(p.id)}"><span>${esc(p.name)}${!DI[norm(p.name)] && F.draw.length ? ' <span class="small" style="color:#ee7b1c">not in draw</span>' : ''}${ownerOf(p.id) ? ` <span class="small mute">· ${esc(partName(ownerOf(p.id).pid))}</span>` : ''}</span><button class="x pldel" aria-label="Remove ${esc(p.name)}">×</button></li>`).join('')}</ul></div>`;
  }).join('');
}
function drawText() { return F.draw.map((m) => `${m.a.s ? '(' + m.a.s + ') ' : ''}${m.a.n} v ${m.b.s ? '(' + m.b.s + ') ' : ''}${m.b.n}`).join('\n'); }
function renderSettings() {
  if (document.activeElement !== $('#dIn')) $('#dIn').value = drawText();
  if (document.activeElement !== $('#wPage')) $('#wPage').value = F.wiki;
  if ($('#setMain').contains(document.activeElement)) return;
  $('#sTitle').value = S.title; $('#sBuy').value = S.buyIn;
  $('#sO').value = S.split.overall; $('#sP').value = S.split.pt; $('#sI').value = S.split.int;
  splitNote();
}
function splitNote() {
  const t = (+$('#sO').value || 0) + (+$('#sP').value || 0) + (+$('#sI').value || 0);
  $('#splitNote').textContent = t === 100 ? 'Splits add up to 100%.' : `Splits add up to ${t}% — they should total 100%.`;
  $('#splitNote').style.color = t === 100 ? 'var(--green)' : 'var(--red)';
}
function standingsText() {
  const L = [S.title, `Pot: ${money(pot())} (${S.participants.length} × ${money(+S.buyIn || 0)})`, ''];
  PRIZES.forEach((pr) => L.push(`${pr.l} (${money((pot() * (+S.split[pr.k] || 0)) / 100)}): ${prizeInfo(pr).txt}`));
  L.push('');
  S.participants.forEach((x) => {
    const ps = CATS.flatMap((c) => [1, 2].map((sl) => { const k = pickOf(x.id, c.k, sl), p = k && pById(k.player); return p ? `${p.name} (${p.exit ? STAGE[p.exit].l : 'in'})` : '-'; }));
    L.push(`${x.name}: ${ps.join(', ')}`);
  });
  const pay = PRIZES.map((pr) => ({ pr, ...prizeState(pr) })).filter((x) => x.decided);
  if (pay.length) { L.push('', 'Payouts:'); pay.forEach((x) => L.push(`${x.pr.l}: ${x.L.map((r) => r.x.name).join(' & ')} ${money(x.amount)}${x.L.length > 1 ? ` (${money(x.each)} each)` : ''}`)); }
  L.push('', location.href.split('#')[0]);
  return L.join('\n');
}

/* ================================================================ saving & loading */
const W = {
  main: { dirty: false, writing: false, pend: false, body: () => S },
  fixtures: { dirty: false, writing: false, pend: false, body: () => F },
};
function setStatus(t) { $('#status').textContent = t; }
function save(id) {
  render();
  if (!admin) return;
  const w = W[id]; w.dirty = true;
  if (!w.writing) flush(id);
}
async function flush(id) {
  const w = W[id]; w.writing = true; setStatus('Saving…');
  while (w.dirty) {
    w.dirty = false;
    const body = JSON.parse(JSON.stringify(w.body()));
    try { await store.save(id, body); }
    catch (e) {
      await sleep(800 + Math.random() * 800);
      try { await store.save(id, body); }
      catch (e2) { toast('Could not save — check your connection. ' + (e2?.message || '')); setStatus('Not saved'); w.writing = false; return; }
    }
  }
  w.writing = false; setStatus(store.mode === 'local' ? 'Saved in this browser only' : 'All changes saved');
  if (w.pend) { w.pend = false; refresh(id); }
}
async function refresh(id) {
  const w = W[id];
  if (w && (w.writing || w.dirty)) { w.pend = true; return; }
  try {
    const d = await store.load(id);
    if (w && (w.writing || w.dirty)) { w.pend = true; return; }
    if (id === 'main') S = normalizeMain(d);
    else if (id === 'fixtures') { F = normalizeFx(d); autoRound(); }
    render();
    if (id === 'main') syncDrawCursors();
  } catch (e) { setStatus('Could not load the latest — retrying'); setTimeout(() => refresh(id), 5000); }
}

/* ================================================================ ui helpers */
let tm;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(tm); tm = setTimeout(() => el.classList.remove('on'), 4000); }
function ask(text) {
  return new Promise((res) => {
    $('#mText').textContent = text; $('#modal').classList.add('on'); $('#mYes').focus();
    const done = (v) => { $('#modal').classList.remove('on'); $('#mYes').onclick = $('#mNo').onclick = null; res(v); };
    $('#mYes').onclick = () => done(true); $('#mNo').onclick = () => done(false);
  });
}
function show(v) {
  if (!admin && $(`#tabs button[data-v="${v}"]`)?.classList.contains('adm')) v = 'standings';
  view = v;
  $$('.view').forEach((s) => s.classList.toggle('on', s.id === 'v-' + v));
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
  const tb = $('.tabbar'); if (tb && scrollY > tb.offsetTop) scrollTo({ top: tb.offsetTop, behavior: 'instant' });
  if (v === 'draw') { requestAnimationFrame(() => { wP.draw(); wL.draw(); }); catchUp(); }
}
function setAdmin(on) {
  admin = on;
  $$('#tabs .adm').forEach((b) => (b.hidden = !on));
  document.body.classList.toggle('is-admin', on);
  if (!on && $(`#tabs button[data-v="${view}"]`)?.classList.contains('adm')) show('standings');
  render();
}

/* ================================================================ events */
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.v); });
addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v && $('#v-' + v)) show(v); });
function latestResults() {
  const done = [];
  B.forEach((ms) => ms.forEach((m) => { if (m.w) done.push({ m, t: F.scores[m.r + '-' + m.i]?.t || 0 }); }));
  if (!done.length) return { title: '', list: [] };
  const maxT = Math.max(...done.map((d) => d.t));
  let pick, title;
  if (maxT) { pick = done.filter((d) => d.t >= maxT - 18 * 3600e3); title = 'Latest results'; }
  else { const r = Math.max(...done.map((d) => d.m.r)); pick = done.filter((d) => d.m.r === r).slice(-8); title = RN[r][0] + ' results'; }
  pick.sort((a, b) => a.m.r - b.m.r || a.m.i - b.m.i);
  const own = ownMap();
  const list = pick.slice(-10).map(({ m }) => ({
    w: m.w.n, l: m.l.n, ws: m.w === m.a ? m.sa : m.sb, ls: m.w === m.a ? m.sb : m.sa,
    wo: own[norm(m.w.n)] || '', lo: own[norm(m.l.n)] || '',
  }));
  return { title: pick.length > 10 ? `${title} (last 10)` : title, list };
}
function stageLine() {
  const r = B.findIndex((ms) => ms.some((m) => m.a && m.b && !m.w));
  if (r < 0) return B[6][0].w ? 'Tournament over' : 'Before round 1';
  const started = B[r].some((m) => m.w);
  return started ? `${RN[r][0]} in progress` : r ? `After ${RN[r - 1][0].toLowerCase()}` : 'Before round 1';
}
function prizeTile(pr) {
  const { L, inScope, decided, each, amount } = prizeState(pr);
  const base = { amount: money(amount), label: pr.l };
  if (!L.length) return { ...base, status: '', big: 'Draw not made', small: '' };
  const top = L[0].p;
  if (!decided && (!pr.cat || (L.length > 4 && !top.exit))) {
    const n = S.participants.filter((x) => PK.some((k) => k.pid === x.id && inScope(k) && pById(k.player) && !pById(k.player).exit)).length;
    return { ...base, status: '', big: `${n} still in`, small: 'with a chance' };
  }
  return { ...base, status: decided ? (L.length > 1 ? `Tied · ${money(each)} each` : 'Won') : 'Leading',
    big: L.map((r) => r.x.name).join(' & '),
    small: L.map((r) => `${r.p.name} · ${stageTxt(r.p).toLowerCase()}${r.p.avg ? ' · avg ' + r.p.avg : ''}`).join(' / ') };
}
async function shareImage(kind) {
  if (!S.participants.length) { toast('Nothing to share yet'); return; }
  try {
    const when = 'Updated ' + new Date().toLocaleString('en-IE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const url = location.href.split('#')[0].replace(/^https?:\/\//, '');
    const prizes = PRIZES.map((pr) => ({ amount: money((pot() * (+S.split[pr.k] || 0)) / 100), label: pr.l, text: prizeInfo(pr).txt }));
    let canvas;
    if (kind === 'summary') {
      const ranked = S.participants.map((x, i) => {
        const players = PK.filter((k) => k.pid === x.id).map((k) => pById(k.player)).filter((p) => p && !p.exit)
          .sort((a, b) => CATS.findIndex((c) => c.k === a.cat) - CATS.findIndex((c) => c.k === b.cat));
        return { name: x.name, me: x.id === ME, n: players.length, players, i, drawn: PK.some((k) => k.pid === x.id) };
      });
      const alive = ranked.filter((r) => r.n).sort((a, b) => b.n - a.n || a.i - b.i);
      const lr = latestResults();
      canvas = await drawSummary({ title: S.title, pot: money(pot()), stage: stageLine(), when, prizes: PRIZES.map(prizeTile), url,
        latest: lr.list, latestTitle: lr.title, ranked: alive, outOfIt: ranked.filter((r) => r.drawn && !r.n).map((r) => r.name) });
    } else {
      const pk = (p) => (p ? { name: p.name, alive: !p.exit, color: p.exit ? STAGE[p.exit].c : '', dark: p.exit ? !!STAGE[p.exit].d : false,
        label: p.exit ? (p.exit >= 7 ? STAGE[p.exit].l : 'Out in ' + STAGE[p.exit].l.toLowerCase()) : 'Still in' + (p.avg ? ' · ' + p.avg : '') } : null);
      const rows = S.participants.map((x) => {
        const picks = CATS.map((c) => [1, 2].map((sl) => { const k = pickOf(x.id, c.k, sl); return pk(k ? pById(k.player) : null); }));
        const drawn = PK.some((k) => k.pid === x.id);
        return { name: x.name, me: x.id === ME, picks, alive: drawn ? picks.flat().filter((p) => p && p.alive).length : null };
      });
      const fresh = !EP.some((p) => p.exit);
      canvas = await drawStandings({ fresh, title: S.title, pot: money(pot()), sub: `${S.participants.length} entries × ${money(+S.buyIn || 0)}`, when, prizes,
        cats: CATS.map((c) => c.l), rows, legend: [{ c: '#fffdf7', l: 'Still in' }, ...STAGES.map((s) => ({ c: s.c, l: s.v >= 7 ? s.l : s.l + ' exit' }))], url });
    }
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const file = new File([blob], kind === 'summary' ? 'sweepstake-still-in.png' : 'sweepstake-full-draw.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: S.title }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Image saved — post it in the group chat');
  } catch (e) { toast('Could not make the image: ' + (e?.message || e)); }
}
$('#shareModal').addEventListener('click', (e) => {
  const opt = e.target.closest('.shareopt');
  if (opt) { $('#shareModal').classList.remove('on'); shareImage(opt.dataset.kind); }
  else if (e.target.id === 'shareCancel' || e.target.id === 'shareModal') $('#shareModal').classList.remove('on');
});
$('#shareImg').addEventListener('click', () => $('#shareModal').classList.add('on'));
$('#sq').addEventListener('input', renderGrid);
$('#ssort').addEventListener('change', renderGrid);
$('#copyTxt').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(standingsText()); toast('Standings copied — paste them into the group chat'); }
  catch { toast('Copy was blocked by the browser'); }
});

// fixtures
$('#rtabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-r]'); if (b) { fxRound = +b.dataset.r; renderFixtures(); } });
$('#fq').addEventListener('input', renderFixtures);
$('#fshow').addEventListener('change', renderFixtures);
$('#fxview').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]'); if (!b) return;
  fxView = b.dataset.v; try { localStorage.setItem('darts-sweepstake:fxview', fxView); } catch {}
  renderFixtures();
});
$('#bqtabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-q]'); if (b) { fxQ = +b.dataset.q; renderFixtures(); } });
$('#me').addEventListener('change', (e) => { setMe(e.target.value); if (e.target.value) toast('Saved on this phone — your card is now at the top'); });
$('#fxList').addEventListener('change', (e) => {
  const inp = e.target.closest('input[data-k]'), card = e.target.closest('.match');
  if (!inp || !card || !admin) return;
  const m = B[+card.dataset.r][+card.dataset.i];
  if (!m || !m.a || !m.b) return;
  const key = m.r + '-' + m.i, cur = F.scores[key];
  const base = cur && cur.na === m.a.n && cur.nb === m.b.n ? { ...cur } : { na: m.a.n, nb: m.b.n };
  const k = inp.dataset.k, v = inp.value.trim();
  if (v === '') base[k] = null;
  else if (k === 'a' || k === 'b') { base[k] = Math.max(0, Math.min(TO[m.r], Math.round(+v) || 0)); inp.value = base[k]; }
  else base[k] = Math.round(Math.max(0, Math.min(180, +v || 0)) * 100) / 100;
  const sc = { ...F.scores };
  if ((k === 'a' || k === 'b') && base.a != null && base.b != null && !base.t) base.t = Date.now(); // when the result came in (for "latest results")
  if (['a', 'b', 'aa', 'ab'].every((x) => base[x] == null)) delete sc[key]; else sc[key] = base;
  F = { ...F, scores: sc };
  fxTyping = true; // the browser may have dropped focus mid-Tab; don't rebuild the list now
  save('fixtures');
  patchCard(card, B[m.r][m.i]);
  setTimeout(() => { fxTyping = false; if (!$('#fxList').contains(document.activeElement)) renderFixtures(); }, 0);
});
$('#fxList').addEventListener('focusout', (e) => {
  if (fxStale && !$('#fxList').contains(e.relatedTarget)) setTimeout(() => { if (!$('#fxList').contains(document.activeElement)) renderFixtures(); }, 0);
});

$('#wikiBtn').addEventListener('click', checkWiki);
$('#wikiPanel').addEventListener('click', (e) => {
  if (e.target.id === 'wikiClose') { wikiRows = null; renderWiki(); }
  if (e.target.id === 'wikiAll') applyWiki('all');
  if (e.target.id === 'wikiGaps') applyWiki('gaps');
});

// draw
$('#dcat').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-c]'); if (!b || animating) return;
  dcat = b.dataset.c; cursor[dcat] = totalActions(dcat); holdWheels = false; stopAuto(); renderDrawInfo();
});
$('#spin').addEventListener('click', ownerSpin);
$('#auto').addEventListener('change', (e) => { if (e.target.checked && !animating) ownerSpin(); });
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && view === 'draw' && admin && !e.target.closest('input,textarea,select,button,a')) { e.preventDefault(); ownerSpin(); }
});
$('#undo').addEventListener('click', async () => {
  const st = steps(dcat), l = st[st.length - 1]; if (!l) return;
  const what = l.player ? `${partName(l.pid)}'s pick of ${playerName(l.player)}` : `the spin that picked ${partName(l.pid)}`;
  if (!(await ask(`Undo ${what}? It stays out of the replay.`))) return;
  if (l.player) { delete l.player; delete l.lw; delete l.li; delete l.lf; delete l.at2; } else st.pop();
  cursor[dcat] = totalActions(dcat); holdWheels = false; save('main');
});
$('#resetCat').addEventListener('click', async () => {
  if (!(await ask(`Clear every ${CAT[dcat].s} pick and start that draw again?`))) return;
  S.draws[dcat] = []; cursor[dcat] = 0; holdWheels = false; stopAuto(); save('main');
});
$('#replay').addEventListener('click', () => {
  if (animating) return;
  replaying = true; cursor[dcat] = 0; holdWheels = false;
  catchUp($('#rspeed').value);
});
$('#stopReplay').addEventListener('click', () => { stopReq = true; });

// results
$('#rcat').insertAdjacentHTML('beforeend', CATS.map((c) => `<option value="${c.k}">${c.l}</option>`).join(''));
$('#rq').addEventListener('input', renderResults);
$('#rcat').addEventListener('change', renderResults);
$('#ronly').addEventListener('change', renderResults);
$('#rbody').addEventListener('change', (e) => {
  const tr = e.target.closest('tr[data-id]'); if (!tr) return;
  const p = rawById(tr.dataset.id); if (!p) return;
  if (e.target.classList.contains('stage')) p.exit = +e.target.value;
  if (e.target.classList.contains('avg')) { const v = e.target.value.trim(); p.avg = v === '' ? null : Math.round(+v * 100) / 100; }
  tr.querySelector('.swatch').style.background = p.exit ? STAGE[p.exit].c : 'transparent';
  save('main');
});

// participants
$('#padd').addEventListener('click', () => {
  const names = $('#pnew').value.split('\n').map((s) => s.trim()).filter(Boolean);
  if (!names.length) return;
  names.forEach((n) => S.participants.push({ id: uid(), name: n.slice(0, 60), paid: false }));
  $('#pnew').value = ''; save('main');
});
$('#plist').addEventListener('change', (e) => {
  const li = e.target.closest('li[data-id]'), x = S.participants.find((p) => p.id === li?.dataset.id); if (!x) return;
  if (e.target.classList.contains('paid')) x.paid = e.target.checked;
  if (e.target.classList.contains('pname')) { const v = e.target.value.trim(); if (v) x.name = v.slice(0, 60); }
  save('main');
});
$('#plist').addEventListener('click', async (e) => {
  if (!e.target.classList.contains('pdel')) return;
  const id = e.target.closest('li').dataset.id;
  const has = CATS.some((c) => steps(c.k).some((s) => s.pid === id));
  if (has) { toast(`${partName(id)} is already in the draw — undo or reset their category's draw first.`); return; }
  if (await ask(`Remove ${partName(id)}?`)) { S.participants = S.participants.filter((x) => x.id !== id); save('main'); }
});

// players
function addPlayers(cat, names) {
  const have = new Set(S.players.map((p) => norm(p.name)));
  let dup = 0, added = 0;
  names.map((s) => s.trim()).filter(Boolean).forEach((n) => {
    if (have.has(norm(n))) { dup++; return; }
    have.add(norm(n)); added++;
    S.players.push({ id: uid(), name: n.slice(0, 60), cat, exit: 0, avg: null });
  });
  if (dup) toast(`${dup} name${dup > 1 ? 's' : ''} already added, skipped`);
  if (added) save('main');
}
$('#pcols').addEventListener('click', async (e) => {
  const card = e.target.closest('[data-cat]'); if (!card) return;
  const cat = card.dataset.cat;
  if (e.target.classList.contains('plone')) { const i = card.querySelector('.pone'); addPlayers(cat, [i.value]); i.value = ''; }
  if (e.target.classList.contains('pladd')) { addPlayers(cat, card.querySelector('textarea').value.split('\n')); }
  if (e.target.classList.contains('pldel')) {
    const id = e.target.closest('li').dataset.id, p = rawById(id);
    if (steps(cat).some((s) => s.player === id || (s.lw || []).includes(id))) { toast(`${p.name} has already been on the draw wheel — reset the ${CAT[cat].s} draw first to remove them.`); return; }
    if (await ask(`Remove ${p.name}?`)) { S.players = S.players.filter((x) => x.id !== id); save('main'); }
  }
});
$('#loadCats').addEventListener('click', async () => {
  const total = Object.values(CATEGORIES_2026_27).reduce((n, l) => n + l.length, 0);
  if (!(await ask(`Add the ${total} players from the 2026/27 category lists (40 PDC, 40 Pro Tour, 48 international)? Names already added are skipped.`))) return;
  const have = new Set(S.players.map((p) => norm(p.name)));
  let added = 0;
  for (const c of CATS) for (const n of CATEGORIES_2026_27[c.k]) {
    if (have.has(norm(n))) continue;
    have.add(norm(n)); added++;
    S.players.push({ id: uid(), name: n, cat: c.k, exit: 0, avg: null });
  }
  save('main'); toast(added ? `${added} players added` : 'All of them were already added');
});
$('#pcols').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList.contains('pone')) { e.preventDefault(); e.target.closest('.row').querySelector('.plone').click(); }
});

// settings
['#sO', '#sP', '#sI'].forEach((s) => $(s).addEventListener('input', splitNote));
$('#sSave').addEventListener('click', () => {
  S.title = $('#sTitle').value.trim() || blankMain().title;
  S.buyIn = Math.max(0, +$('#sBuy').value || 0);
  S.split = { overall: +$('#sO').value || 0, pt: +$('#sP').value || 0, int: +$('#sI').value || 0 };
  document.activeElement.blur(); save('main'); toast('Settings saved');
});
function parseSide(t) {
  t = t.trim();
  let x = t.match(/^\((\d+)\)\s*(.+)$/); if (x) return { n: x[2].trim(), s: x[1] };
  x = t.match(/^(.+?)\s*\((\d+)\)$/); if (x) return { n: x[1].trim(), s: x[2] };
  return { n: t, s: '' };
}
async function setDraw(draw) {
  if (Object.keys(F.scores).length && !(await ask('Replace the draw? A match keeps its score only if both names are unchanged.'))) return;
  F = { ...F, draw }; fxAuto = false; autoRound();
  $('#dNote').textContent = 'Draw saved.'; document.activeElement.blur(); save('fixtures');
}
$('#dSave').addEventListener('click', () => {
  const lines = $('#dIn').value.split('\n').map((l) => l.trim()).filter(Boolean), draw = [];
  for (const l of lines) {
    const parts = l.split(/\s+(?:v|vs\.?)\s+/i);
    if (parts.length !== 2) { $('#dNote').textContent = 'Could not read: ' + l; return; }
    draw.push({ a: parseSide(parts[0]), b: parseSide(parts[1]) });
  }
  if (draw.length !== 64) { $('#dNote').textContent = `Found ${draw.length} matches — the draw needs 64.`; return; }
  setDraw(draw);
});
$('#wSave').addEventListener('click', () => {
  const v = $('#wPage').value.trim() || WIKI_DEFAULT;
  F = { ...F, wiki: v }; wikiRows = null; save('fixtures'); toast('Wikipedia page saved');
});
$('#dLoad').addEventListener('click', () => setDraw(JSON.parse(JSON.stringify(DRAW_2026_27))));
$('#bCopy').addEventListener('click', async () => {
  const txt = JSON.stringify({ main: S, fixtures: F });
  try { await navigator.clipboard.writeText(txt); toast('Backup copied'); }
  catch { $('#bIn').value = txt; toast('Copy blocked — the backup is in the box below'); }
});
$('#bFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  $('#bIn').value = await f.text(); e.target.value = '';
  toast(`${f.name} loaded — click Restore backup to use it`);
});
$('#bRestore').addEventListener('click', async () => {
  let d; try { d = JSON.parse($('#bIn').value); } catch { toast('That backup could not be read'); return; }
  if (!(await ask('Replace everything with this backup?'))) return;
  S = normalizeMain(d.main || d); if (d.fixtures) F = normalizeFx(d.fixtures);
  $('#bIn').value = ''; for (const c of CATS) cursor[c.k] = totalActions(c.k);
  save('main'); if (d.fixtures) save('fixtures'); toast('Backup restored');
});
$('#wipe').addEventListener('click', async () => {
  if (!(await ask('Clear everything: participants, players, the draw and all fixture scores? The 2026/27 bracket stays loaded. Copy a backup first if you want to keep this one.'))) return;
  S = blankMain(); F = { ...F, scores: {} }; wikiRows = null; fxAuto = false; autoRound();
  for (const c of CATS) cursor[c.k] = 0;
  save('main'); save('fixtures'); toast('Cleared — ready for a new sweepstake');
});

// admin sign-in
$('#adminBtn').addEventListener('click', async () => {
  if (admin && store.mode === 'supabase') { await store.signOut(); setAdmin(false); updateWho(); toast('Signed out'); return; }
  $('#lErr').textContent = ''; $('#login').classList.add('on'); $('#lEmail').focus();
});
$('#lCancel').addEventListener('click', () => $('#login').classList.remove('on'));
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#lErr').textContent = '';
  try {
    await store.signIn($('#lEmail').value.trim(), $('#lPass').value);
    if (!(await store.isAdmin())) { await store.signOut(); $('#lErr').textContent = 'That account is not an admin of this sweepstake.'; return; }
    $('#login').classList.remove('on'); $('#lPass').value = '';
    setAdmin(true); updateWho(); toast('Signed in — admin tools are now in the tabs');
  } catch (err) { $('#lErr').textContent = err?.message || 'Sign in failed'; }
});
async function updateWho() {
  if (store.mode === 'local') { $('#who').textContent = 'Local mode: saved in this browser only'; $('#adminBtn').hidden = true; return; }
  const em = admin ? await store.email() : null;
  $('#who').textContent = em ? `Signed in as ${em}` : '';
  $('#adminBtn').textContent = admin ? 'Sign out' : 'Admin sign in';
}

// add to home screen: Android/Chrome offers a prompt; iPhone needs Share → Add to Home Screen
let installEvt = null;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#installBtn').hidden = false; $('#installHint').hidden = true; });
$('#installBtn').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#installBtn').hidden = true; });
if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) { $('#installHint').hidden = false; $('#installHint').textContent = 'Tip: tap Share, then "Add to Home Screen" to keep this as an app.'; }

/* ================================================================ boot */
(async () => {
  render();
  const v0 = location.hash.slice(1);
  try {
    store = await createStore();
  } catch (e) { setStatus('Could not connect — check your internet connection and reload'); return; }
  try {
    const all = await store.loadAll();
    S = normalizeMain(all.main); F = normalizeFx(all.fixtures);
    for (const c of CATS) cursor[c.k] = totalActions(c.k);
    autoRound();
  } catch (e) { setStatus('Could not load the sweepstake: ' + (e?.message || e)); }
  setAdmin(await store.isAdmin());
  updateWho();
  setStatus(store.mode === 'local' ? 'Saved in this browser only' : admin ? 'All changes saved' : 'Live: updates by itself');
  if (v0 && $('#v-' + v0)) show(v0);
  store.subscribe((id) => refresh(id), () => { refresh('main'); refresh('fixtures'); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && store.mode === 'supabase') { refresh('main'); refresh('fixtures'); } });
})();
