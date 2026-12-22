// Top-down worlds as a little 3D island. The height and colour of each tile is
// what the agent expects from it: good places grow into green hills, bad ones
// sink and scorch, and places it has never been stay under grey mist.
import { T } from './env.js';
import { C, rgb, shade, mix, clamp, hash, tileColor, readValues, bestAction, hasPreference, actorAt, drawPip, drawCoin, drawFlag, reduceMotion } from './art.js';

const HILL = 1.6; // tallest hill, in half-tiles

export class IsoView {
  constructor(ctx) {
    this.ctx = ctx;
    this.show = { arrows: true, numbers: false };
  }

  setWorld(env) {
    this.env = env;
    this.z = new Float32Array(env.nCells);
    this.know = new Float32Array(env.nCells); // 0 = misty, 1 = visited
    this.tone = new Float32Array(env.nCells);
    this.fresh = true;
  }

  // Fit the island into a free rectangle of the screen.
  layout(box) {
    const { env } = this;
    const n = env.w + env.h;
    this.hw = clamp(Math.min(box.w / n, (box.h * 2) / (n + 3)), 8, 58);
    this.hh = this.hw / 2;
    this.thick = this.hh * 1.5;
    this.ox = box.x + box.w / 2 - ((env.w - env.h) * this.hw) / 2;
    this.oy = box.y + box.h / 2 - (n * this.hh) / 2 + this.hh * 0.2;
  }

  at(x, y, z = 0) { return [this.ox + (x - y) * this.hw, this.oy + (x + y) * this.hh - z]; }

  poly(pts, fill) {
    const { ctx } = this;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  top(x, y, z, grow = 0) {
    const g = grow;
    return [this.at(x - g, y - g, z), this.at(x + 1 + g, y - g, z), this.at(x + 1 + g, y + 1 + g, z), this.at(x - g, y + 1 + g, z)];
  }

  // Draw in the plane of a tile: (0,0)-(1,1) covers the tile top.
  onTile(x, y, z, fn) {
    const { ctx } = this;
    const [X, Y] = this.at(x, y, z);
    ctx.save();
    ctx.transform(this.hw, this.hh, -this.hw, this.hh, X, Y);
    fn(ctx);
    ctx.restore();
  }

  draw(agent, actor, now, ui = {}) {
    const { ctx, env, hh, hw } = this;
    const { v, raw, seen, states } = readValues(agent, env);
    this.raw = raw;
    const ease = this.fresh || reduceMotion.matches ? 1 : 0.14;
    this.fresh = false;

    // Foam around the island
    const pulse = reduceMotion.matches ? 0 : Math.sin(now / 900) * 0.07;
    for (const g of [0.75 + pulse, 0.38 + pulse * 0.6]) {
      ctx.lineJoin = 'round';
      const b = -this.thick;
      this.poly([this.at(-g, -g, b), this.at(env.w + g, -g, b), this.at(env.w + g, env.h + g, b), this.at(-g, env.h + g, b)], C.foam);
    }

    const pos = actor ? actorAt(actor, now) : null;
    let actorCell = -1;
    if (pos) {
      const cx = pos.from ? Math.max(pos.from.x, pos.to.x) : pos.x, cy = pos.from ? Math.max(pos.from.y, pos.to.y) : pos.y;
      actorCell = env.idx(cx, cy);
    }
    const trail = new Map();
    actor?.trail?.forEach((p, i) => { if (env.inside(p.x, p.y)) trail.set(env.idx(p.x, p.y), (i + 1) / actor.trail.length); });

    for (let y = 0; y < env.h; y++) {
      for (let x = 0; x < env.w; x++) {
        const i = env.idx(x, y), t = env.cells[i];
        const goalTile = t === T.GOAL;
        const wantZ = t === T.WALL ? hh * 0.95 : t === T.LAVA ? -hh * 0.22 : goalTile ? this.maxZ(v) + hh * 0.05 : seen[i] ? (v[i] > 0 ? v[i] * hh * HILL : v[i] * hh * 0.18) : 0;
        this.z[i] += (wantZ - this.z[i]) * ease;
        this.know[i] += ((seen[i] || goalTile ? 1 : 0) - this.know[i]) * ease;
        this.tone[i] += ((goalTile ? 1 : v[i]) - this.tone[i]) * ease;
        const z = this.z[i];

        let col = mix(C.fog, tileColor(this.tone[i]), this.know[i]);
        if (t === T.WALL) col = C.stone;
        if (t === T.LAVA) col = C.lava;
        else if ((x + y) % 2) col = mix(col, [255, 255, 255], 0.07);

        // Sides: a coloured lip over soil
        const lip = t === T.WALL ? hh * 0.95 : hh * 0.3;
        const side = (a, b, k) => {
          const [A, B] = [this.at(...a, z), this.at(...b, z)], [A2, B2] = [this.at(...a, -this.thick), this.at(...b, -this.thick)];
          this.poly([A, B, B2, A2], shade(C.soil, k * 1.05));
          this.poly([A, B, [B[0], B[1] + lip], [A[0], A[1] + lip]], shade(col, k));
        };
        side([x, y + 1], [x + 1, y + 1], 0.84);
        side([x + 1, y + 1], [x + 1, y], 0.7);
        this.poly(this.top(x, y, z), rgb(col));

        if (t === T.WALL) {
          this.poly(this.top(x, y, z, -0.16), 'rgba(255,255,255,0.35)');
        } else if (t === T.LAVA) {
          this.lava(x, y, z, now);
        } else {
          if (this.tone[i] > 0.4 && this.know[i] > 0.6 && !goalTile) this.grass(x, y, z, this.tone[i], now);
          if (x === env.start.x && y === env.start.y) {
            this.onTile(x, y, z, (g) => { g.strokeStyle = 'rgba(29,43,58,0.5)'; g.lineWidth = 0.05; g.setLineDash([0.12, 0.09]); g.beginPath(); g.arc(0.5, 0.5, 0.36, 0, Math.PI * 2); g.stroke(); });
          }
          if (trail.has(i)) {
            this.onTile(x, y, z, (g) => { g.fillStyle = `rgba(66,41,184,${0.15 + 0.45 * trail.get(i)})`; g.beginPath(); g.arc(0.5, 0.5, 0.11, 0, Math.PI * 2); g.fill(); });
          } else if (this.show.arrows && seen[i] && !goalTile && !this.show.numbers && hasPreference(agent, states[i])) {
            const act = env.actions[bestAction(agent, states[i])];
            this.arrow(x, y, z, act.dx, act.dy);
          }
          if (this.show.numbers && seen[i] && !goalTile && hw > 20) {
            const [X, Y] = this.at(x + 0.5, y + 0.5, z);
            ctx.fillStyle = this.tone[i] < -0.5 ? '#fff' : C.ink;
            ctx.font = `700 ${Math.round(Math.max(10, hh * 0.6))}px ui-rounded, system-ui, sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(raw[i].toFixed(1), X, Y);
          }
        }

        for (const [p, color, w] of [[ui.hover, 'rgba(255,255,255,0.95)', 0.07], [ui.selected, C.pip, 0.09], [ui.cursor, C.ink, 0.1]]) {
          if (p && p.x === x && p.y === y) this.onTile(x, y, z, (g) => { g.strokeStyle = color; g.lineWidth = w; g.strokeRect(w / 2, w / 2, 1 - w, 1 - w); });
        }

        const [mx, my] = this.at(x + 0.5, y + 0.5, z);
        if (t === T.COIN && !((ui.mask >> env.coinBit.get(i)) & 1)) drawCoin(ctx, mx, my, hh * 0.42, now + i * 90);
        if (goalTile) drawFlag(ctx, mx, my, hh * 2.4, now);
        if (i === actorCell) this.actor(actor, pos, now);
      }
    }
  }

  maxZ(v) { let m = 0; for (const a of v) if (a > m) m = a; return m * this.hh * HILL; }

  actor(actor, pos, now) {
    const { env } = this;
    const zAt = (p) => this.z[env.idx(clamp(p.x, 0, env.w - 1), clamp(p.y, 0, env.h - 1))];
    const z = pos.from ? zAt(pos.from) + (zAt(pos.to) - zAt(pos.from)) * pos.t : zAt(pos);
    const lift = pos.from ? Math.sin(pos.t * Math.PI) * this.hh * 0.7 : 0;
    const [X, Y] = this.at(pos.x + 0.5, pos.y + 0.62, z);
    const act = env.actions[actor.a ?? 1];
    drawPip(this.ctx, X, Y, this.hw * 0.92, { look: act.dx - act.dy > 0 ? 1 : -1, mood: actor.mood, now, lift });
    this.pip = [X, Y - this.hw];
  }

  lava(x, y, z, now) {
    const k = reduceMotion.matches ? 0 : now / 700;
    this.onTile(x, y, z, (g) => {
      g.fillStyle = C.lavaHi;
      for (let j = 0; j < 3; j++) {
        const r = 0.07 + 0.07 * Math.abs(Math.sin(k + j * 2 + hash(x, y) * 6));
        g.beginPath(); g.arc(0.22 + hash(x, y, j) * 0.56, 0.22 + hash(y, x, j + 5) * 0.56, r, 0, Math.PI * 2); g.fill();
      }
    });
  }

  grass(x, y, z, tone, now) {
    const { ctx, hh } = this;
    const n = Math.round(2 + tone * 4), sway = reduceMotion.matches ? 0 : Math.sin(now / 600 + x + y) * hh * 0.05;
    ctx.strokeStyle = 'rgba(48,120,44,0.75)';
    ctx.lineWidth = Math.max(1, hh * 0.07);
    ctx.beginPath();
    for (let j = 0; j < n; j++) {
      const edge = j % 2 ? [0.08 + hash(x, y, j) * 0.84, 0.1] : [0.1, 0.08 + hash(x, y, j) * 0.84];
      const [X, Y] = this.at(x + edge[0], y + edge[1], z);
      ctx.moveTo(X, Y); ctx.lineTo(X + sway, Y - hh * (0.16 + 0.22 * tone));
    }
    ctx.stroke();
    if (tone > 0.7 && hash(x, y, 9) > 0.45) {
      const [X, Y] = this.at(x + 0.86, y + 0.2, z);
      ctx.fillStyle = hash(x, y, 3) > 0.5 ? '#fff' : '#ffd25e';
      ctx.beginPath(); ctx.arc(X, Y - hh * 0.12, Math.max(1.3, hh * 0.1), 0, Math.PI * 2); ctx.fill();
    }
  }

  arrow(x, y, z, dx, dy) {
    this.onTile(x, y, z, (g) => {
      g.translate(0.5, 0.5);
      g.rotate(Math.atan2(dy, dx));
      g.strokeStyle = g.fillStyle = 'rgba(29,43,58,0.5)';
      g.lineWidth = 0.075; g.lineCap = 'butt';
      g.beginPath(); g.moveTo(-0.25, 0); g.lineTo(0.05, 0); g.stroke();
      g.beginPath(); g.moveTo(0.27, 0); g.lineTo(0.04, -0.15); g.lineTo(0.04, 0.15); g.fill();
    });
  }

  point(x, y) { return this.at(x + 0.5, y + 0.5, this.z[this.env.idx(x, y)]); }

  cellAt(px, py) {
    const { env } = this;
    for (let y = env.h - 1; y >= 0; y--) {
      for (let x = env.w - 1; x >= 0; x--) {
        const [cx, cy] = this.at(x + 0.5, y + 0.5, this.z[env.idx(x, y)]);
        if (Math.abs(px - cx) / this.hw + Math.abs(py - cy) / this.hh <= 1) return { x, y };
      }
    }
    return null;
  }
}
