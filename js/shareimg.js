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
  const colW = (W - P * 2 - NAMEW - GAP * 3) / 3, CH = 46, ROWH = CH * 2 + 6 + 18;
  const H = 200 + d.prizes.length * 78 + 70 + d.rows.length * ROWH + 150;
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
  for (const pr of d.prizes) {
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
    ctx.fillText(r.alive == null ? '' : `${r.alive} still in`, P, y + 56);
    r.picks.forEach((pair, ci) => pair.forEach((p, k) => {
      const x = P + NAMEW + GAP + ci * (colW + GAP), cy = y + k * (CH + 6);
      ctx.fillStyle = !p ? PANEL : p.alive ? ALIVE_BG : p.color;
      rrect(ctx, x, cy, colW, CH, 8); ctx.fill();
      if (p && p.alive) { ctx.strokeStyle = GREEN; ctx.lineWidth = 2; ctx.stroke(); }
      if (!p) return;
      ctx.fillStyle = p.alive || p.dark ? '#141414' : '#fff';
      ctx.fillText(fit(ctx, p.name, colW - 20, 600, 19, 13), x + 10, cy + 21);
      ctx.font = '500 13px Barlow, sans-serif'; ctx.globalAlpha = 0.85;
      ctx.fillText(p.label, x + 10, cy + 39); ctx.globalAlpha = 1;
    }));
    y += ROWH;
  }

  // legend + link
  y += 10; let x = P;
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
