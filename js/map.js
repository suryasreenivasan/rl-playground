// The world map: every island is drawn from its real level data. Green spreads
// out from its flag as you earn stars there.
import { GridWorld, parseMap, T } from './env.js';
import { IsoView } from './iso.js';
import { SideView } from './side.js';
import { C, drawPip, reduceMotion, hash } from './art.js';

const WIDE = [[0.15, 0.6], [0.36, 0.78], [0.49, 0.45], [0.69, 0.74], [0.84, 0.44], [0.63, 0.18]];
const TALL = [[0.32, 0], [0.68, 1], [0.32, 2], [0.68, 3], [0.34, 4], [0.66, 5]];

// A stand-in agent whose values fall off with distance from the flag.
function pretend(env, stars) {
  const dist = new Float32Array(env.nCells).fill(Infinity), queue = [];
  if (env.gravity) {
    for (let i = env.w; i < env.nCells; i++) if (env.cells[i] === T.WALL && env.cells[i - env.w] !== T.WALL) dist[i - env.w] = env.w - (i % env.w);
  } else {
    env.cells.forEach((c, i) => { if (c === T.GOAL) { dist[i] = 0; queue.push(i); } });
    while (queue.length) {
      const i = queue.shift(), x = i % env.w, y = (i / env.w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!env.inside(x + dx, y + dy)) continue;
        const j = env.idx(x + dx, y + dy);
        if (dist[j] < Infinity || env.cells[j] === T.WALL || env.cells[j] === T.LAVA) continue;
        dist[j] = dist[i] + 1; queue.push(j);
      }
    }
  }
  const far = Math.max(...dist.filter((d) => d < Infinity));
  const value = (s) => { const d = dist[s % env.nCells]; return d < Infinity ? 10 * (1 - (d / far) * 0.85) : 0; };
  return {
    nActions: 4, q: () => 0, maxQ: value,
    visits: Array.from({ length: env.nStates }, (_, s) => (s < env.nCells && dist[s] <= (far * stars) / 3 && stars > 0 ? 1 : 0)),
  };
}

export class WorldMap {
  constructor(root, levels, { starsOf, onPick, onBottle }) {
    this.root = root;
    this.levels = levels;
    this.starsOf = starsOf;
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.at = 0;
    this.trip = null;
    this.buttons = levels.map((l, i) => {
      const b = document.createElement('button');
      b.className = 'isle';
      b.innerHTML = `<span class="isle-tag"><span class="isle-name">${l.name}</span><span class="stars" aria-hidden="true"></span></span>`;
      b.addEventListener('click', () => this.travel(i, () => onPick(l.id)));
      root.querySelector('.isles').append(b);
      return b;
    });
    this.bottle = root.querySelector('.bottle');
    this.bottle.addEventListener('click', onBottle);
    addEventListener('resize', () => { if (!root.hidden) this.refresh(); });
  }

  refresh() {
    const w = this.root.clientWidth, vh = innerHeight;
    this.tall = w < 820;
    const head = this.root.querySelector('.title').offsetHeight;
    const size = (this.size = this.tall ? Math.min(w * 0.62, 280) : Math.min(w * 0.235, vh * 0.42, 380));
    const rowH = size * 0.72;
    const h = (this.h = this.tall ? head + 60 + rowH * 6 + 60 : Math.max(vh, 560));
    this.w = w;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.canvas.width = w * dpr; this.canvas.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.pts = (this.tall ? TALL : WIDE).map(([fx, fy]) => (this.tall ? [fx * w, head + 50 + rowH * (fy + 0.5)] : [fx * w, fy * h]));
    this.sprites = this.levels.map((l) => this.sprite(l, size, dpr));
    this.buttons.forEach((b, i) => {
      const [x, y] = this.pts[i], n = this.starsOf(this.levels[i].id);
      Object.assign(b.style, { left: x - size / 2 + 'px', top: y - size * 0.32 + 'px', width: size + 'px', height: size * 0.66 + 'px' });
      b.querySelector('.stars').innerHTML = [0, 1, 2].map((k) => `<i class="${k < n ? 'on' : ''}">★</i>`).join('');
      b.setAttribute('aria-label', `${this.levels[i].name}: ${n} of 3 stars`);
      b.classList.toggle('here', i === this.at);
    });
    const bot = this.tall ? [w * 0.84, this.pts[2][1] - rowH * 0.05] : [w * 0.93, h * 0.68];
    Object.assign(this.bottle.style, { left: bot[0] + 'px', top: bot[1] + 'px' });
  }

  sprite(level, size, dpr) {
    const cv = document.createElement('canvas'), H = size * 0.8;
    cv.width = size * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    const env = new GridWorld(parseMap(level.map));
    const view = env.gravity ? new SideView(g) : new IsoView(g);
    view.show.arrows = false;
    view.setWorld(env);
    view.layout({ x: size * 0.07, y: H * 0.1, w: size * 0.86, h: H * 0.78 }, 5);
    view.draw(pretend(env, this.starsOf(level.id)), null, 0, {});
    const foot = env.gravity ? view.point(env.x, env.y + 0.5) : view.point(env.x, env.y);
    return { cv, foot, unit: env.gravity ? view.s * 1.6 : view.hw * 1.6 };
  }

  travel(i, done) {
    if (this.trip) return;
    const go = () => {
      this.trip = null; this.at = i;
      const [x, y] = this.pts[i];
      this.root.style.transformOrigin = `${x}px ${y}px`;
      done();
    };
    if (i === this.at || reduceMotion.matches) return go();
    this.trip = { from: this.at, to: i, t0: performance.now(), dur: 650, go };
  }

  footOf(i) {
    const [x, y] = this.pts[i], s = this.sprites[i];
    return [x - this.size / 2 + s.foot[0], y - this.size * 0.4 + s.foot[1]];
  }

  draw(now) {
    const { ctx, w, h, size } = this;
    ctx.clearRect(0, 0, w, h);
    const t = reduceMotion.matches ? 0 : now / 1000;
    // Ripples
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    const n = Math.round((w * h) / 26000);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = ((hash(i, 1) * (w + 80) + t * 7) % (w + 80)) - 40, y = hash(i, 2) * h, r = 7 + hash(i, 3) * 9;
      ctx.moveTo(x - r, y); ctx.quadraticCurveTo(x - r / 2, y - 5, x, y); ctx.quadraticCurveTo(x + r / 2, y + 5, x + r, y);
    }
    ctx.stroke();
    // Stepping stones between islands
    for (let i = 0; i < this.pts.length - 1; i++) {
      const [a, b] = [this.pts[i], this.pts[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.floor(len / 24);
      for (let j = 1; j < k; j++) {
        const f = j / k, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f + Math.sin(f * Math.PI) * 16;
        ctx.fillStyle = 'rgba(20,80,100,0.25)'; ctx.beginPath(); ctx.ellipse(x, y + 3, 7, 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f3e6c4'; ctx.beginPath(); ctx.ellipse(x, y, 6.5, 3.6, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    this.pts.map((p, i) => i).sort((a, b) => this.pts[a][1] - this.pts[b][1]).forEach((i) => {
      const [x, y] = this.pts[i], b = this.buttons[i], hot = b.matches(':hover, :focus-visible') ? 1 : 0;
      ctx.drawImage(this.sprites[i].cv, x - size / 2, y - size * 0.4 - hot * 6, size, size * 0.8);
    });
    // Pip, travelling or waiting
    const unit = Math.max(26, this.sprites[this.at].unit);
    let [px, py] = this.footOf(this.at), lift = 0, look = 1;
    if (this.trip) {
      const k = Math.min(1, (now - this.trip.t0) / this.trip.dur), [ax, ay] = this.footOf(this.trip.from), [bx, by] = this.footOf(this.trip.to);
      const e = k * k * (3 - 2 * k);
      px = ax + (bx - ax) * e; py = ay + (by - ay) * e;
      lift = Math.abs(Math.sin(k * Math.PI * 4)) * 26; look = bx > ax ? 1 : -1;
      if (k >= 1) this.trip.go();
    } else if (!reduceMotion.matches) lift = Math.max(0, Math.sin(now / 260)) * (Math.floor(now / 1633) % 3 === 0 ? 8 : 0);
    drawPip(ctx, px, py, unit, { look, now, lift });
  }
}
