// Draws the standings as a PNG for the group chat: prizes on top, then a row per
// participant with their two players in each category, coloured by how far they got.

const BG = '#111311', CREAM = '#efe7d2', MUTED = '#a8a291', PANEL = '#1c1f1c', LINE = '#2c302c';
const ALIVE_BG = '#fffdf7', RED = '#d42a2f', GREEN = '#1d8a4b';

function fit(ctx, text, max, weight, size, min = 14, family = 'Barlow, sans-serif') {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (s > min && ctx.measureText(text).width > max) { s -= 1; ctx.font = `${weight} ${s}px ${family}`; }
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 3 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/**
 * d = { title, pot, sub, prizes:[{amount,label,text}], cats:['PDC','PT','INT'],
 *       rows:[{name, alive, me, picks:[[p,p],[p,p],[p,p]]}], legend:[{c,l}], url, when }
 * p = null | { name, color, dark, alive, label }
 */
export async function drawStandings(d) {
  try { await Promise.all(['700 40px "Barlow Condensed"', '600 20px Barlow', '400 20px Barlow'].map((f) => document.fonts.load(f))); } catch {}
  const W = 1080, P = 40, NAMEW = 190, GAP = 10;
  const fresh = !!d.fresh; // straight after the draw: names only, no statuses
  const colW = (W - P * 2 - NAMEW - GAP * 3) / 3, CH = fresh ? 40 : 48, ROWH = CH * 2 + 4 + (fresh ? 18 : 14);
  const H = 200 + (fresh ? 70 : d.prizes.length * 78) + 70 + d.rows.length * ROWH + 150;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);

  // header
  ctx.fillStyle = CREAM; ctx.textBaseline = 'alphabetic';
  ctx.font = '700 64px "Barlow Condensed", sans-serif';
  const potTxt = d.pot; const potW = ctx.measureText(potTxt).width;
  ctx.fillText(fit(ctx, d.title, W - P * 2 - potW - 40, 700, 56, 34, '"Barlow Condensed", sans-serif'), P, 96);
  ctx.font = '700 64px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'right';
  ctx.fillText(potTxt, W - P, 100);
  ctx.font = '400 20px Barlow, sans-serif'; ctx.fillStyle = MUTED; ctx.fillText(d.sub, W - P, 132);
  ctx.textAlign = 'left'; ctx.fillText(d.when, P, 132);
  // stripe
  for (let x = 0; x < W; x += 56) { ctx.fillStyle = RED; ctx.fillRect(x, 156, 28, 8); ctx.fillStyle = GREEN; ctx.fillRect(x + 28, 156, 28, 8); }

  // prizes
  let y = 190;
  if (fresh) {
    const words = [{ t: 'Prizes  ', font: '700 26px "Barlow Condensed", sans-serif', color: '#fff' }];
    d.prizes.forEach((pr, i) => { words.push({ t: pr.amount + ' ', font: '700 22px Barlow, sans-serif', color: '#f3c816' }, { t: pr.label + (i < d.prizes.length - 1 ? '   ·   ' : ''), font: '500 20px Barlow, sans-serif', color: CREAM }); });
    wrapWords(ctx, words, W - P * 2).forEach((ln) => { drawWords(ctx, ln, P, y + 26); y += 32; });
    y += 8;
  }
  for (const pr of fresh ? [] : d.prizes) {
    ctx.fillStyle = PANEL; rrect(ctx, P, y, W - P * 2, 66, 12); ctx.fill();
    ctx.strokeStyle = LINE; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '700 36px "Barlow Condensed", sans-serif'; ctx.fillText(pr.amount, P + 20, y + 46);
    ctx.fillStyle = '#d8d0ba'; ctx.font = '600 18px Barlow, sans-serif'; ctx.fillText(pr.label, P + 150, y + 28);
    ctx.fillStyle = CREAM; ctx.fillText(fit(ctx, pr.text, W - P * 2 - 170, 400, 18, 13), P + 150, y + 52);
    y += 78;
  }

  // column heads
  y += 14;
  ctx.font = '700 22px "Barlow Condensed", sans-serif'; ctx.fillStyle = MUTED;
  d.cats.forEach((c, i) => ctx.fillText(c, P + NAMEW + GAP + i * (colW + GAP), y + 22));
  y += 40;

  // participants
  for (const r of d.rows) {
    if (r.me) { ctx.fillStyle = 'rgba(212,42,47,.18)'; rrect(ctx, P - 12, y - 8, W - P * 2 + 24, ROWH - 6, 10); ctx.fill(); }
    ctx.fillStyle = r.me ? '#fff' : CREAM;
    ctx.fillText(fit(ctx, r.name, NAMEW - 14, 700, 30, 18, '"Barlow Condensed", sans-serif'), P, y + 30);
    ctx.font = '600 16px Barlow, sans-serif'; ctx.fillStyle = r.alive ? '#5fd48a' : MUTED;
    ctx.fillText(r.alive == null || fresh ? '' : `${r.alive} still in`, P, y + 56);
    r.picks.forEach((pair, ci) => pair.forEach((p, k) => {
      const x = P + NAMEW + GAP + ci * (colW + GAP), cy = y + k * (CH + 6);
      ctx.fillStyle = !p || fresh ? PANEL : p.alive ? ALIVE_BG : p.color;
      rrect(ctx, x, cy, colW, CH, 8); ctx.fill();
      if (p && fresh) { ctx.fillStyle = [RED, GREEN, '#f3c816'][ci]; rrect(ctx, x, cy, 5, CH, 3); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(fit(ctx, p.name, colW - 24, 700, 21, 14), x + 16, cy + 27); return; }
      if (p && p.alive) { ctx.strokeStyle = GREEN; ctx.lineWidth = 2; ctx.stroke(); }
      if (!p) return;
      ctx.fillStyle = p.alive || p.dark ? '#141414' : '#fff';
      ctx.fillText(fit(ctx, p.name, colW - 20, 700, 21, 14), x + 10, cy + 22);
      ctx.font = '500 13px Barlow, sans-serif'; ctx.globalAlpha = 0.85;
      ctx.fillText(p.label, x + 10, cy + 39); ctx.globalAlpha = 1;
    }));
    y += ROWH;
  }

  // legend + link
  y += 10; let x = P;
  if (fresh) d.legend = [];
  ctx.font = '500 16px Barlow, sans-serif';
  for (const l of d.legend) {
    const w = ctx.measureText(l.l).width + 34;
    if (x + w > W - P) { x = P; y += 28; }
    ctx.fillStyle = l.c; rrect(ctx, x, y, 18, 18, 4); ctx.fill();
    if (l.c === ALIVE_BG) { ctx.strokeStyle = GREEN; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.fillStyle = CREAM; ctx.fillText(l.l, x + 24, y + 15); x += w + 10;
  }
  y += 56;
  ctx.fillStyle = MUTED; ctx.font = '500 18px Barlow, sans-serif'; ctx.fillText(d.url, P, y);
  // trim to content
  const out = document.createElement('canvas'); out.width = W; out.height = Math.min(H, y + 34);
  out.getContext('2d').drawImage(cv, 0, 0);
  return out;
}

/* ------------------------------------------------------------------ "who's still in" (4:5) */
function wrapWords(ctx, words, maxW) {
  // words: [{t, font, color}] → lines of words that fit maxW
  const lines = [[]]; let w = 0;
  for (const wd of words) {
    ctx.font = wd.font;
    const ww = ctx.measureText(wd.t).width;
    if (w + ww > maxW && lines[lines.length - 1].length) { lines.push([]); w = 0; }
    lines[lines.length - 1].push({ ...wd, w: ww }); w += ww;
  }
  return lines;
}
function drawWords(ctx, line, x, y) {
  for (const wd of line) { ctx.font = wd.font; ctx.fillStyle = wd.color; ctx.fillText(wd.t, x, y); x += wd.w; }
}

/**
 * d = { title, pot, stage, when, prizes:[{amount,label,text}],
 *       latest:[{w, l, ws, ls, wo, lo}],  ranked:[{name, me, n, players:[{name,cat}]}], outOfIt:[name], url }
 */
export async function drawSummary(d) {
  try { await Promise.all(['700 40px "Barlow Condensed"', '600 20px Barlow', '400 20px Barlow'].map((f) => document.fonts.load(f))); } catch {}
  const W = 1080, P = 48;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = 4000;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, cv.height);
  const BC = (s) => `700 ${s}px "Barlow Condensed", sans-serif`, BR = (w, s) => `${w} ${s}px Barlow, sans-serif`;

  // header
  ctx.textAlign = 'left'; ctx.fillStyle = MUTED; ctx.font = BR(600, 22);
  ctx.fillText(d.stage.toUpperCase(), P, 70);
  ctx.fillStyle = CREAM; ctx.fillText(fit(ctx, d.title, W - P * 2 - 260, 700, 54, 34, '"Barlow Condensed", sans-serif'), P, 126);
  ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.font = BC(84); ctx.fillText(d.pot, W - P, 126);
  ctx.font = BR(400, 20); ctx.fillStyle = MUTED; ctx.fillText(d.when, W - P, 160); ctx.textAlign = 'left';
  for (let x = 0; x < W; x += 56) { ctx.fillStyle = RED; ctx.fillRect(x, 184, 28, 8); ctx.fillStyle = GREEN; ctx.fillRect(x + 28, 184, 28, 8); }
  let y = 220;

  // prizes: three tiles side by side
  const tw = (W - P * 2 - 24) / 3;
  d.prizes.forEach((pr, i) => {
    const x = P + i * (tw + 12);
    ctx.fillStyle = PANEL; rrect(ctx, x, y, tw, 150, 14); ctx.fill(); ctx.strokeStyle = LINE; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = BC(40); ctx.fillText(pr.amount, x + 18, y + 46);
    if (pr.status) {
      ctx.font = BR(700, 14); const bw = ctx.measureText(pr.status).width + 18;
      ctx.fillStyle = pr.status === 'Won' ? '#2fbf4f' : '#3a3f3a'; rrect(ctx, x + tw - bw - 14, y + 18, bw, 26, 13); ctx.fill();
      ctx.fillStyle = pr.status === 'Won' ? '#0a1a0e' : CREAM; ctx.fillText(pr.status, x + tw - bw - 5, y + 36);
    }
    ctx.fillStyle = '#b9b29e'; ctx.font = BR(600, 15); ctx.fillText(fit(ctx, pr.label, tw - 36, 600, 15, 12), x + 18, y + 72);
    ctx.fillStyle = '#fff'; ctx.fillText(fit(ctx, pr.big, tw - 36, 700, 30, 18, '"Barlow Condensed", sans-serif'), x + 18, y + 106);
    ctx.fillStyle = CREAM; ctx.fillText(fit(ctx, pr.small, tw - 36, 500, 15, 11), x + 18, y + 132);
  });
  y += 178;

  // latest results
  if (d.latest.length) {
    ctx.fillStyle = CREAM; ctx.font = BC(30); ctx.fillText(d.latestTitle, P, y + 26); y += 44;
    const colW = (W - P * 2 - 20) / 2, rows = Math.ceil(d.latest.length / 2);
    d.latest.forEach((m, i) => {
      const x = P + (i % 2) * (colW + 20), yy = y + Math.floor(i / 2) * 62;
      ctx.fillStyle = PANEL; rrect(ctx, x, yy, colW, 54, 10); ctx.fill();
      ctx.fillStyle = GREEN; rrect(ctx, x, yy, 6, 54, 3); ctx.fill();
      const score = `${m.ws}–${m.ls}`;
      ctx.font = BR(700, 20); ctx.fillStyle = '#fff';
      const wn = fit(ctx, m.w, colW * 0.4, 700, 20, 14); ctx.fillText(wn, x + 18, yy + 25);
      const wnW = ctx.measureText(wn).width;
      ctx.font = BC(24); ctx.fillStyle = '#f3c816'; ctx.fillText(score, x + 26 + wnW, yy + 26);
      const sW = ctx.measureText(score).width;
      ctx.fillStyle = MUTED; ctx.fillText('', 0, 0);
      const ln = fit(ctx, m.l, colW - wnW - sW - 60, 500, 20, 13); ctx.fillStyle = '#b9b29e'; ctx.fillText(ln, x + 34 + wnW + sW, yy + 25);
      const ow = [];
      if (m.wo) ow.push({ t: `${m.wo} through`, font: BR(600, 15), color: '#7fd39b' });
      if (m.lo) ow.push({ t: (m.wo ? '  ·  ' : '') + `${m.lo} out`, font: BR(600, 15), color: '#ff8f8f' });
      if (!ow.length) ow.push({ t: 'Not in the sweepstake', font: BR(500, 15), color: MUTED });
      drawWords(ctx, wrapWords(ctx, ow, colW - 30)[0], x + 18, yy + 45);
    });
    y += rows * 62 + 18;
  }

  // still in, ranked
  ctx.fillStyle = CREAM; ctx.font = BC(30); ctx.fillText('Still in', P, y + 26);
  ctx.font = BR(500, 17); ctx.fillStyle = MUTED; ctx.textAlign = 'right'; ctx.fillText('players left', W - P, y + 24); ctx.textAlign = 'left';
  y += 40;
  const NAMEW = 200, CNT = 54;
  for (const r of d.ranked) {
    const words = [];
    r.players.forEach((p, i) => {
      const parts = (p.name + (i < r.players.length - 1 ? ' · ' : '')).split(/(?<= )/);
      parts.forEach((t) => words.push({ t, font: BR(600, 21), color: CREAM }));
    });
    const lines = wrapWords(ctx, words, W - P * 2 - NAMEW - CNT - 10);
    const h = Math.max(48, 14 + lines.length * 28);
    if (r.me) { ctx.fillStyle = 'rgba(212,42,47,.22)'; rrect(ctx, P - 12, y - 4, W - P * 2 + 24, h, 10); ctx.fill(); }
    ctx.fillStyle = r.me ? '#fff' : CREAM;
    ctx.fillText(fit(ctx, r.name, NAMEW - 16, 700, 28, 18, '"Barlow Condensed", sans-serif'), P, y + 30);
    ctx.fillStyle = r.n >= 4 ? GREEN : r.n >= 2 ? '#2f6b45' : '#3a3f3a';
    rrect(ctx, P + NAMEW, y + 6, 40, 32, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = BC(26); ctx.textAlign = 'center'; ctx.fillText(String(r.n), P + NAMEW + 20, y + 32); ctx.textAlign = 'left';
    lines.forEach((ln, k) => drawWords(ctx, ln, P + NAMEW + CNT, y + 30 + k * 28));
    y += h + 6;
    ctx.fillStyle = LINE; ctx.fillRect(P, y - 4, W - P * 2, 1);
  }

  // out of it
  if (d.outOfIt.length) {
    y += 14;
    const words = [{ t: 'Out of it: ', font: BR(700, 19), color: '#b9b29e' }, ...d.outOfIt.map((n, i) => ({ t: n + (i < d.outOfIt.length - 1 ? ', ' : ''), font: BR(500, 19), color: MUTED }))];
    wrapWords(ctx, words, W - P * 2).forEach((ln) => { drawWords(ctx, ln, P, y + 20); y += 28; });
  }
  y += 30; ctx.font = BR(500, 18); ctx.fillStyle = MUTED; ctx.fillText(d.url, P, y);
  const H = y + 36;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const o = out.getContext('2d'); o.fillStyle = BG; o.fillRect(0, 0, W, H); o.drawImage(cv, 0, 0);
  return out;
}
