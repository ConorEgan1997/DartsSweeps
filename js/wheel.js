// A canvas wheel styled like a dartboard. The winner is chosen BEFORE the spin
// (by rng.js); the animation simply turns the wheel so the pointer lands on it.
// Because the landing spot is recorded, a replay shows exactly the same spin.

const easeOut = (t) => 1 - Math.pow(1 - t, 4);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const SPEEDS = {
  full: { turns: 6, ms: 4600 },
  quick: { turns: 2, ms: 1500 },
  instant: { turns: 0, ms: 0 },
};

export class Wheel {
  constructor(canvas, { ring = ['#d42a2f', '#1d8a4b'], empty = 'Wheel empty' } = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.ring = ring;
    this.emptyText = empty;
    this.items = [];
    this.rot = 0;
    this.hi = -1;
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(canvas);
  }

  setItems(labels, hi = -1) {
    this.items = labels.slice();
    this.hi = hi;
    this.draw();
  }

  draw() {
    const { cv, ctx } = this;
    const size = cv.clientWidth;
    if (!size) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = size * dpr; cv.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = size / 2, R = c - 4, n = this.items.length;
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.fillStyle = '#111311'; ctx.fill();
    if (!n) {
      ctx.fillStyle = '#efe7d2'; ctx.font = '600 16px Barlow, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(this.emptyText, c, c + R * 0.45);
      this.hub(c, R); return;
    }
    const seg = (Math.PI * 2) / n;
    const ring = Math.max(7, R * 0.055);
    const fs = Math.max(8, Math.min(16, seg * R * 0.5));
    for (let i = 0; i < n; i++) {
      const a0 = this.rot + i * seg, a1 = a0 + seg, win = i === this.hi;
      ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, R, a0, a1); ctx.closePath();
      ctx.fillStyle = this.ring[i % 2]; ctx.fill();
      ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, R - ring, a0, a1); ctx.closePath();
      ctx.fillStyle = win ? '#f3c816' : (i % 2 ? '#efe7d2' : '#151715'); ctx.fill();
      if (n > 1) { ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1; ctx.stroke(); }
      ctx.save(); ctx.translate(c, c); ctx.rotate(a0 + seg / 2);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillStyle = win || i % 2 ? '#151715' : '#efe7d2';
      ctx.font = `${win ? 700 : 600} ${fs}px Barlow, sans-serif`;
      let t = this.items[i];
      const max = R * 0.64;
      while (t.length > 3 && ctx.measureText(t).width > max) t = t.slice(0, -2) + '…';
      ctx.fillText(t, R - ring - 8, 0);
      ctx.restore();
    }
    this.hub(c, R);
  }

  hub(c, R) {
    const { ctx } = this;
    ctx.beginPath(); ctx.arc(c, c, R * 0.15, 0, Math.PI * 2); ctx.fillStyle = '#1d8a4b'; ctx.fill();
    ctx.beginPath(); ctx.arc(c, c, R * 0.075, 0, Math.PI * 2); ctx.fillStyle = '#d42a2f'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#efe7d2';
    ctx.beginPath(); ctx.arc(c, c, R * 0.15, 0, Math.PI * 2); ctx.stroke();
  }

  /** Spin so the pointer (at the top) stops on item k, frac of the way through its segment. */
  spinTo(k, frac, speed = 'full') {
    const n = this.items.length;
    if (!n) return Promise.resolve();
    const seg = (Math.PI * 2) / n;
    const { turns, ms } = SPEEDS[speed] || SPEEDS.full;
    let target = -Math.PI / 2 - (k + frac) * seg;
    this.hi = -1;
    if (!ms || reduced() || document.hidden) {
      this.rot = target; this.hi = k; this.draw(); return Promise.resolve();
    }
    const TAU = Math.PI * 2;
    target += Math.ceil((this.rot - target) / TAU) * TAU + turns * TAU;
    const from = this.rot, t0 = performance.now();
    return new Promise((res) => {
      const step = (t) => {
        const p = Math.min(1, (t - t0) / ms);
        this.rot = from + (target - from) * easeOut(p);
        if (p >= 1) { this.rot %= TAU; this.hi = k; }
        this.draw();
        p < 1 ? requestAnimationFrame(step) : res();
      };
      requestAnimationFrame(step);
    });
  }
}
