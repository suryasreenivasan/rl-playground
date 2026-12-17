// Draws the world, the learned values and the agent on a <canvas>.
import { T } from './env.js';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
}
const rgb = (c, alpha = 1) => `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;

export class GridView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.show = { values: true, arrows: true, numbers: false };
    this.cursor = null;   // keyboard cursor {x,y}
    this.hover = null;    // pointer hover {x,y}
    this.selected = null; // inspected cell
    this.anim = null;
    this.particles = [];
    this.flash = null;
    this.readTheme();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.readTheme());
  }

  readTheme() {
    this.c = {
      surface: hexToRgb(cssVar('--grid-surface')),
      line: cssVar('--grid-line'),
      wall: cssVar('--wall'),
      wallTop: cssVar('--wall-top'),
      lava: cssVar('--lava'),
      lavaHi: cssVar('--lava-hi'),
      coin: cssVar('--coin'),
      coinEdge: cssVar('--coin-edge'),
      flag: cssVar('--flag'),
      pole: cssVar('--pole'),
      ink: cssVar('--ink'),
      inkSoft: cssVar('--ink-soft'),
      agent: cssVar('--agent'),
      agentDark: cssVar('--agent-dark'),
      good: hexToRgb(cssVar('--val-good')),
      bad: hexToRgb(cssVar('--val-bad')),
      mid: hexToRgb(cssVar('--val-mid')),
      focus: cssVar('--focus'),
    };
  }

  setWorld(env) {
    this.env = env;
    this.resize();
  }

  resize() {
    const env = this.env;
    if (!env) return;
    const wrap = this.canvas.parentElement;
    const cs = getComputedStyle(wrap);
    const maxW = wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const maxH = Math.max(220, window.innerHeight * 0.62);
    this.cell = Math.max(14, Math.min(64, Math.floor(Math.min(maxW / env.w, maxH / env.h))));
    const cssW = this.cell * env.w, cssH = this.cell * env.h;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  cellAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor((clientX - r.left) / this.cell);
    const y = Math.floor((clientY - r.top) / this.cell);
    return this.env.inside(x, y) ? { x, y } : null;
  }

  // Slide the agent along the cells it passed through this step.
  animateAgent(path, duration) {
    if (reduceMotion.matches || duration < 16 || path.length < 2) { this.anim = null; return; }
    this.anim = { path, t0: performance.now(), dur: duration };
  }

  burst(x, y, kind) {
    if (reduceMotion.matches) return;
    const color = kind === 'goal' ? this.c.coin : kind === 'coin' ? this.c.coin : this.c.lava;
    const n = kind === 'coin' ? 8 : 18;
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 2.2;
      this.particles.push({ x: x + 0.5, y: Math.min(y, this.env.h - 1) + 0.5, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 1, life: 1, color });
    }
    if (kind !== 'coin') this.flash = { kind, t0: performance.now() };
  }

  agentPos(trainer) {
    const env = this.env;
    if (this.anim) {
      const { path, t0, dur } = this.anim;
      const k = Math.min(1, (performance.now() - t0) / dur);
      if (k < 1) {
        const f = k * (path.length - 1), i = Math.floor(f), t = f - i;
        const a = path[i], b = path[Math.min(i + 1, path.length - 1)];
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, moving: true, dx: b.x - a.x };
      }
      this.anim = null;
    }
    return { x: env.x, y: env.y, moving: false, dx: 0 };
  }

  draw(agent, trainer, mask) {
    const { ctx, env, cell: s, c } = this;
    if (!env) return;
    const W = env.w * s, H = env.h * s;
    const now = performance.now();
    ctx.fillStyle = rgb(c.surface);
    ctx.fillRect(0, 0, W, H);

    // Values: V(s) = max over actions of Q(s, a), for the coins the agent holds now.
    const V = new Float32Array(env.nCells);
    const seen = new Uint8Array(env.nCells);
    let scale = 1;
    const states = new Int32Array(env.nCells);
    for (let i = 0; i < env.nCells; i++) {
      const st = shownState(agent, env, i);
      states[i] = st;
      if (agent.visits[st] > 0) {
        seen[i] = 1;
        V[i] = agent.maxQ(st);
        scale = Math.max(scale, Math.abs(V[i]));
      }
    }

    for (let y = 0; y < env.h; y++) {
      for (let x = 0; x < env.w; x++) {
        const i = env.idx(x, y), t = env.cells[i];
        const px = x * s, py = y * s;
        if (t === T.WALL) { this.drawWall(px, py, s, x, y); continue; }
        if (this.show.values && seen[i]) {
          const v = V[i] / scale;
          const col = mix(c.mid, v >= 0 ? c.good : c.bad, Math.min(1, Math.sqrt(Math.abs(v))));
          ctx.fillStyle = rgb(col, 0.85);
          ctx.fillRect(px, py, s, s);
        }
        if (t === T.LAVA) this.drawLava(px, py, s, now);
        else if (t === T.COIN && !env.coinTaken(i, mask)) this.drawCoin(px, py, s, now);
        else if (t === T.GOAL) this.drawGoal(px, py, s, x, y);
      }
    }

    // Grid lines
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < env.w; x++) { ctx.moveTo(x * s + 0.5, 0); ctx.lineTo(x * s + 0.5, H); }
    for (let y = 1; y < env.h; y++) { ctx.moveTo(0, y * s + 0.5); ctx.lineTo(W, y * s + 0.5); }
    ctx.stroke();

    // Start marker
    ctx.strokeStyle = c.inkSoft;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(env.start.x * s + 3, env.start.y * s + 3, s - 6, s - 6);
    ctx.setLineDash([]);

    // Best action per cell, and optional numbers
    for (let i = 0; i < env.nCells; i++) {
      if (!seen[i] || env.cells[i] === T.WALL || env.cells[i] === T.GOAL || env.cells[i] === T.LAVA) continue;
      const x = i % env.w, y = (i / env.w) | 0;
      const st = states[i];
      if (this.show.arrows && hasPreference(agent, st)) this.drawArrow(x, y, bestAction(agent, st));
      if (this.show.numbers && s >= 34) {
        ctx.fillStyle = c.ink;
        ctx.font = `600 ${Math.round(s * 0.24)}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(V[i].toFixed(1), (x + 0.5) * s, (y + 1) * s - 4);
      }
    }

    // Trail of the current episode
    if (trainer?.trail) {
      const tr = trainer.trail;
      for (let k = 0; k < tr.length - 1; k++) {
        const p = tr[k];
        if (p.y >= env.h) continue;
        ctx.fillStyle = rgb(hexToRgb(c.agent), 0.12 + 0.5 * (k / tr.length));
        ctx.beginPath();
        ctx.arc((p.x + 0.5) * s, (p.y + 0.5) * s, Math.max(2, s * 0.08), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Agent
    const pos = this.agentPos(trainer);
    this.drawAgent(pos, trainer);

    // Particles
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const p of this.particles) {
      p.x += p.vx * 0.03; p.y += p.vy * 0.03; p.vy += 0.08; p.life -= 0.025;
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillRect(p.x * s - 2, p.y * s - 2, 4, 4);
    }
    ctx.globalAlpha = 1;

    if (this.flash) {
      const k = (now - this.flash.t0) / 400;
      if (k >= 1) this.flash = null;
      else {
        ctx.fillStyle = this.flash.kind === 'goal' ? `rgba(255,215,90,${0.25 * (1 - k)})` : `rgba(230,70,50,${0.25 * (1 - k)})`;
        ctx.fillRect(0, 0, W, H);
      }
    }

    // Selection, hover and keyboard cursor
    const ring = (p, color, width, dash) => {
      if (!p) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash || []);
      ctx.strokeRect(p.x * s + width / 2, p.y * s + width / 2, s - width, s - width);
      ctx.setLineDash([]);
    };
    ring(this.hover, c.inkSoft, 2);
    ring(this.selected, c.ink, 2, [4, 3]);
    ring(this.cursor, c.focus, 3);
  }

  drawWall(px, py, s, x, y) {
    const { ctx, c, env } = this;
    ctx.fillStyle = c.wall;
    ctx.fillRect(px, py, s, s);
    const open = y === 0 || env.at(x, y - 1) !== T.WALL;
    if (open) { ctx.fillStyle = c.wallTop; ctx.fillRect(px, py, s, Math.max(3, s * 0.16)); }
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, py + s * 0.55 + 0.5); ctx.lineTo(px + s, py + s * 0.55 + 0.5);
    const off = (y % 2) * s * 0.5;
    ctx.moveTo(px + ((off + s * 0.25) % s) + 0.5, py + (open ? s * 0.16 : 0));
    ctx.lineTo(px + ((off + s * 0.25) % s) + 0.5, py + s * 0.55);
    ctx.moveTo(px + ((off + s * 0.75) % s) + 0.5, py + s * 0.55);
    ctx.lineTo(px + ((off + s * 0.75) % s) + 0.5, py + s);
    ctx.stroke();
  }

  drawLava(px, py, s, now) {
    const { ctx, c } = this;
    ctx.fillStyle = c.lava;
    ctx.fillRect(px + 1, py + 1, s - 2, s - 2);
    ctx.strokeStyle = c.lavaHi;
    ctx.lineWidth = Math.max(1.5, s * 0.06);
    const ph = reduceMotion.matches ? 0 : now / 400;
    for (let row = 0; row < 2; row++) {
      ctx.beginPath();
      const yy = py + s * (0.38 + row * 0.3);
      for (let k = 0; k <= 8; k++) {
        const xx = px + 3 + (k / 8) * (s - 6);
        const dy = Math.sin(k * 1.4 + ph + row * 2) * s * 0.05;
        k ? ctx.lineTo(xx, yy + dy) : ctx.moveTo(xx, yy + dy);
      }
      ctx.stroke();
    }
  }

  drawCoin(px, py, s, now) {
    const { ctx, c } = this;
    const squish = reduceMotion.matches ? 1 : 0.65 + 0.35 * Math.abs(Math.cos(now / 500));
    ctx.fillStyle = c.coin;
    ctx.strokeStyle = c.coinEdge;
    ctx.lineWidth = Math.max(1.5, s * 0.06);
    ctx.beginPath();
    ctx.ellipse(px + s / 2, py + s / 2, s * 0.26 * squish, s * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  drawGoal(px, py, s, x, y) {
    const { ctx, c, env } = this;
    const poleX = px + s * 0.35;
    const topOfColumn = y === 0 || env.at(x, y - 1) !== T.GOAL;
    const bottomOfColumn = y === env.h - 1 || env.at(x, y + 1) !== T.GOAL;
    ctx.fillStyle = 'rgba(255,215,90,0.14)';
    ctx.fillRect(px, py, s, s);
    ctx.strokeStyle = c.pole;
    ctx.lineWidth = Math.max(2, s * 0.07);
    ctx.beginPath();
    ctx.moveTo(poleX, py + (topOfColumn ? s * 0.15 : 0));
    ctx.lineTo(poleX, py + (bottomOfColumn ? s * 0.88 : s));
    ctx.stroke();
    if (topOfColumn) {
      ctx.fillStyle = c.flag;
      ctx.beginPath();
      ctx.moveTo(poleX, py + s * 0.15);
      ctx.lineTo(px + s * 0.85, py + s * 0.3);
      ctx.lineTo(poleX, py + s * 0.47);
      ctx.closePath();
      ctx.fill();
    }
  }

  drawArrow(x, y, a) {
    const { ctx, c, cell: s, env } = this;
    const act = env.actions[a];
    let dx = act.dx, dy = act.dy;
    const len = Math.hypot(dx, dy);
    dx /= len; dy /= len;
    const cx = (x + 0.5) * s, cy = (y + 0.5) * s, L = s * 0.28;
    const tx = cx + dx * L, ty = cy + dy * L;
    ctx.strokeStyle = c.ink;
    ctx.fillStyle = c.ink;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = Math.max(1.5, s * 0.06);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - dx * L * 0.6, cy - dy * L * 0.6);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    const h = s * 0.14, px = -dy, py = dx;
    ctx.beginPath();
    ctx.moveTo(tx + dx * h * 0.6, ty + dy * h * 0.6);
    ctx.lineTo(tx - dx * h * 0.5 + px * h * 0.7, ty - dy * h * 0.5 + py * h * 0.7);
    ctx.lineTo(tx - dx * h * 0.5 - px * h * 0.7, ty - dy * h * 0.5 - py * h * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';
  }

  drawAgent(pos, trainer) {
    const { ctx, c, cell: s, env } = this;
    if (pos.y >= env.h + 0.5) return;
    const cx = (pos.x + 0.5) * s, cy = (pos.y + 0.5) * s;
    const r = s * 0.34;
    const bob = pos.moving && !reduceMotion.matches ? Math.sin(performance.now() / 60) * s * 0.03 : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.95, r * 0.8, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c.agent;
    ctx.strokeStyle = c.agentDark;
    ctx.lineWidth = Math.max(1.5, s * 0.05);
    roundRect(ctx, cx - r, cy - r + bob, r * 2, r * 2, r * 0.55);
    ctx.fill();
    ctx.stroke();
    // Eyes look where the agent is heading
    const act = trainer ? env.actions[trainer.a] : null;
    const lx = act ? Math.sign(act.dx) * r * 0.18 : 0;
    const ly = act ? Math.sign(act.dy) * r * 0.15 : 0;
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(cx + side * r * 0.38 + lx * 0.5, cy - r * 0.12 + bob + ly * 0.5, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1b1530';
      ctx.beginPath();
      ctx.arc(cx + side * r * 0.38 + lx, cy - r * 0.12 + bob + ly, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }
    // "?" bubble when this move was a random exploration
    if (this.lastExplored && s >= 26) {
      ctx.fillStyle = c.ink;
      ctx.font = `700 ${Math.round(s * 0.3)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', cx + r * 1.05, cy - r * 1.05);
    }
  }
}

// Which state to show for a cell. Coins are part of the state, so one cell can
// have several rows in the table (one per set of coins taken). Showing the one
// the agent has met most often keeps the map steady as it picks coins up.
export function shownState(agent, env, cellIndex) {
  let best = cellIndex, most = 0;
  for (let m = 0; m < 1 << env.nCoins; m++) {
    const st = m * env.nCells + cellIndex;
    if (agent.visits[st] > most) { most = agent.visits[st]; best = st; }
  }
  return best;
}

function hasPreference(agent, s) {
  let lo = Infinity, hi = -Infinity;
  for (let a = 0; a < agent.nActions; a++) { lo = Math.min(lo, agent.q(s, a)); hi = Math.max(hi, agent.q(s, a)); }
  return hi - lo > 1e-6;
}

export function bestAction(agent, s) {
  let best = 0;
  for (let a = 1; a < agent.nActions; a++) if (agent.q(s, a) > agent.q(s, best)) best = a;
  return best;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
