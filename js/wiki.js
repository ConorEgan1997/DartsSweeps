// Read finished results (sets + three-dart averages) from the tournament's Wikipedia page.
// Wikipedia's API allows reading from any website (origin=*), so no server is needed.
// Its results tables have one match per row, e.g.
//   "102 | Luke Littler 107.09 | 4–0 | Mensur Suljović 96.21 | 3–0 | 3–0 | 3–2 | 3–1"
// We look for rows holding two known players, the set score between them,
// and the averages next to their names. Anything we can't read is simply skipped.

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

export async function fetchWikiHTML(title) {
  const url = 'https://en.wikipedia.org/w/api.php?action=parse&format=json&formatversion=2&prop=text&redirects=1&origin=*&page=' + encodeURIComponent(title.trim());
  const r = await fetch(url);
  if (!r.ok) throw new Error('Wikipedia answered ' + r.status);
  const j = await r.json();
  if (j.error) throw new Error(j.error.info || 'page not found');
  return j.parse.text;
}

/** Build a name matcher: exact name, or (if unique) first initial + surname, so "Cam Crabtree" finds "Cameron Crabtree". */
function matcher(names) {
  const full = new Map(), short = new Map(), clash = new Set();
  for (const n of names) {
    full.set(norm(n), n);
    const parts = n.trim().split(/\s+/);
    if (parts.length > 1) {
      const k = norm(parts[0])[0] + norm(parts.slice(1).join(' '));
      if (short.has(k) && short.get(k) !== n) clash.add(k); else short.set(k, n);
    }
  }
  return (text) => {
    const k = norm(text);
    if (!k) return null;
    if (full.has(k)) return full.get(k);
    const parts = String(text).trim().split(/\s+/);
    if (parts.length > 1) {
      const s = norm(parts[0])[0] + norm(parts.slice(1).join(' '));
      if (short.has(s) && !clash.has(s)) return short.get(s);
    }
    return null;
  };
}

const AVG = /(?:^|\s)(\d{2,3}[.,]\d{1,2})(?:\s|$)/;
const SCORE = /^\s*(\d{1,2})\s*[–—-]\s*(\d{1,2})\s*$/;

/**
 * Returns [{ p: [name1, name2], s: [sets1, sets2], avg: [avg1|null, avg2|null] }]
 * using the bracket's own spelling of each name.
 */
export function parseResults(html, names) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('sup, style, .reference, .mw-editsection').forEach((e) => e.remove());
  const find = matcher(names);
  const out = new Map();
  for (const tr of doc.querySelectorAll('tr')) {
    const cells = [...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim());
    const players = [];
    cells.forEach((txt, i) => {
      const stripped = txt.replace(/\([^)]*\)/g, ' ').replace(/[\d.,]+/g, ' ');
      const who = find(stripped);
      if (!who) return;
      let m = txt.match(AVG), avg = m ? +m[1].replace(',', '.') : null;
      if (avg == null && cells[i + 1] && /^\d{2,3}[.,]\d{1,2}$/.test(cells[i + 1])) avg = +cells[i + 1].replace(',', '.');
      players.push({ who, i, avg });
    });
    if (players.length !== 2 || players[0].who === players[1].who) continue;
    let score = null;
    for (let i = players[0].i + 1; i < players[1].i; i++) {
      const m = cells[i].match(SCORE);
      if (m) { score = [+m[1], +m[2]]; break; }
    }
    if (!score) continue;
    const row = { p: [players[0].who, players[1].who], s: score, avg: [players[0].avg, players[1].avg] };
    const key = [norm(row.p[0]), norm(row.p[1])].sort().join('|');
    const prev = out.get(key);
    // if a pairing appears twice (e.g. a bracket and a results table), keep the one with averages
    if (!prev || (prev.avg[0] == null && row.avg[0] != null)) out.set(key, row);
  }
  return [...out.values()];
}

export const pairKey = (a, b) => [norm(a), norm(b)].sort().join('|');
