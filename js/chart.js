// Reward-per-episode chart: thin raw line + a moving average, with a hover readout.

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const OUTCOME = { goal: 'reached the goal', lava: 'hit lava', pit: 'fell in a pit', timeout: 'ran out of time' };

export class RewardChart {
  constructor(canvas, tooltip) {
    this.canvas = canvas;
    this.tip = tooltip;
    this.ctx = canvas.getContext('2d');
    this.data = [];
    this.window = 20;
    this.hoverX = null;
    canvas.addEventListener('pointermove', (e) => { this.hoverX = e.offsetX; this.draw(); });
    canvas.addEventListener('pointerleave', () => { this.hoverX = null; this.tip.hidden = true; this.draw(); });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.draw());
  }

  resize() {
    const w = this.canvas.parentElement.clientWidth;
    if (!w) return; // the drawer is closed
    const h = 180;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = w; this.h = h;
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  setData(history) {
    this.data = history;
    // Moving average, computed incrementally where possible
    if (!this.avg || this.avg.length > history.length) this.avg = [];
    let sum = 0;
    const n = this.window;
    for (let i = Math.max(0, this.avg.length - n); i < this.avg.length; i++) sum += history[i].reward;
    for (let i = this.avg.length; i < history.length; i++) {
      sum += history[i].reward;
      if (i >= n) sum -= history[i - n].reward;
      this.avg.push(sum / Math.min(i + 1, n));
    }
    this.draw();
  }

  draw() {
    const { ctx, w, h } = this;
    const data = this.data.slice(0, this.avg ? this.avg.length : 0);
    if (!w) return;
    const ink = cssVar('--ink'), soft = cssVar('--ink-soft'), line = cssVar('--grid-line');
    const raw = cssVar('--chart-raw'), main = cssVar('--chart-line');
    ctx.clearRect(0, 0, w, h);
    const pad = { l: 40, r: 10, t: 10, b: 24 };
    const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';

    if (!data.length) {
      ctx.fillStyle = soft;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Nothing yet. Press Try or Practise.', w / 2, h / 2);
      return;
    }

    let lo = Infinity, hi = -Infinity;
    for (const d of data) { lo = Math.min(lo, d.reward); hi = Math.max(hi, d.reward); }
    lo = Math.min(lo, 0); hi = Math.max(hi, 1);
    const span = hi - lo || 1;
    lo -= span * 0.05; hi += span * 0.05;
    const n = data.length;
    const X = (i) => pad.l + (n === 1 ? pw / 2 : (i / (n - 1)) * pw);
    const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * ph;

    // Recessive grid: zero line + a few ticks
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    ctx.fillStyle = soft;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of niceTicks(lo, hi, 4)) {
      const y = Math.round(Y(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.fillText(String(v), pad.l - 6, y);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('try 1', pad.l, h - 6);
    ctx.textAlign = 'right';
    ctx.fillText(`try ${n}`, w - pad.r, h - 6);

    // Raw rewards, bucketed so thousands of episodes stay fast
    const step = Math.max(1, Math.floor(n / pw));
    ctx.strokeStyle = raw;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < n; i += step) {
      let mn = Infinity, mx = -Infinity;
      for (let j = i; j < Math.min(n, i + step); j++) { mn = Math.min(mn, data[j].reward); mx = Math.max(mx, data[j].reward); }
      const x = X(i);
      if (i === 0) ctx.moveTo(x, Y(mx));
      ctx.lineTo(x, Y(mx));
      if (step > 1) ctx.lineTo(x, Y(mn));
    }
    ctx.stroke();

    // Moving average
    ctx.strokeStyle = main;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i += step) {
      const x = X(i), y = Y(this.avg[i]);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.lineTo(X(n - 1), Y(this.avg[n - 1]));
    ctx.stroke();

    // Direct label at the end of the average line
    ctx.fillStyle = ink;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`last ${this.window}: ${this.avg[n - 1].toFixed(1)}`, w - pad.r, Y(this.avg[n - 1]) < h / 2 ? Y(this.avg[n - 1]) + 30 : Y(this.avg[n - 1]) - 12);

    // Hover crosshair + tooltip
    if (this.hoverX !== null && this.hoverX >= pad.l - 4) {
      const i = Math.max(0, Math.min(n - 1, Math.round(((this.hoverX - pad.l) / pw) * (n - 1))));
      const x = X(i);
      ctx.strokeStyle = soft;
      ctx.beginPath(); ctx.moveTo(x + 0.5, pad.t); ctx.lineTo(x + 0.5, pad.t + ph); ctx.stroke();
      ctx.fillStyle = main;
      ctx.beginPath(); ctx.arc(x, Y(this.avg[i]), 4, 0, Math.PI * 2); ctx.fill();
      const d = data[i];
      this.tip.hidden = false;
      this.tip.innerHTML = `<strong>Try ${i + 1}</strong><br>reward ${d.reward.toFixed(1)} · ${d.steps} steps<br>${OUTCOME[d.outcome] || ''}<br><span class="muted">avg ${this.avg[i].toFixed(1)}</span>`;
      const tw = this.tip.offsetWidth;
      this.tip.style.left = Math.min(w - tw, Math.max(0, x + 12 - (x > w * 0.6 ? tw + 24 : 0))) + 'px';
      this.tip.style.top = '8px';
    }
  }
}

function niceTicks(lo, hi, count) {
  const raw = (hi - lo) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}
