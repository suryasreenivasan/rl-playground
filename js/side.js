// Side-scroller worlds, seen from the side. Same rules as the island view:
// ground where the agent expects good things grows tall grass.
import { T } from './env.js';
import { C, rgb, shade, mix, clamp, hash, tileColor, readValues, bestAction, hasPreference, actorAt, drawPip, drawCoin, drawFlag, reduceMotion } from './art.js';

export class SideView {
  constructor(ctx) {
    this.ctx = ctx;
    this.show = { arrows: true, numbers: false };
  }

  setWorld(env) {
    this.env = env;
    this.tone = new Float32Array(env.nCells);
    this.know = new Float32Array(env.nCells);
    this.camX = null;
    this.fresh = true;
  }

  layout(box, minCell = 30) {
    this.box = box;
    this.s = clamp(Math.min(box.w / this.env.w, box.h / (this.env.h + 0.5)), minCell, 72);
    this.oy = box.y + (box.h - this.s * this.env.h) / 2;
  }

  get ox() {
    const { box, s, env } = this, w = env.w * s;
    if (w <= box.w + 1) return box.x + (box.w - w) / 2;
    return box.x + box.w / 2 - clamp(this.camX ?? 0, box.w / 2 - s / 2, w - box.w / 2 + s / 2);
  }

  draw(agent, actor, now, ui = {}) {
    const { ctx, env, s, oy } = this;
    const { v, raw, seen, states } = readValues(agent, env);
    this.raw = raw;
    const ease = this.fresh || reduceMotion.matches ? 1 : 0.14;
    const pos = actor ? actorAt(actor, now) : { x: 0, y: 0 };
    const focus = (pos.x + 0.5) * s;
    this.camX = this.camX === null ? focus : this.camX + (focus - this.camX) * 0.1;
    this.fresh = false;
    const ox = this.ox;
    this.drawn = { ox, oy };

    // Water line in the pits
    const wy = oy + env.h * s - s * 0.35;
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.ellipse(ox + (env.w * s) / 2, wy + s * 0.3, env.w * s * 0.53, s * 0.55, 0, 0, Math.PI * 2); ctx.fill();

    // Depth first: the tops and right-hand sides of blocks, behind everything.
    const d = s * 0.42, quad = (pts, c) => { ctx.fillStyle = c; ctx.beginPath(); pts.forEach((p) => ctx.lineTo(p[0], p[1])); ctx.fill(); };
    env.cells.forEach((t, i) => {
      if (t !== T.WALL) return;
      const x = i % env.w, y = (i / env.w) | 0, px = ox + x * s, py = oy + y * s;
      if (x === env.w - 1 || env.cells[i + 1] !== T.WALL) quad([[px + s, py], [px + s + d, py - d * 0.6], [px + s + d, py + s - d * 0.6], [px + s, py + s]], shade(C.soil, 0.7));
      if (y === 0 || env.cells[i - env.w] !== T.WALL) {
        const col = y ? mix(C.fog, tileColor(this.tone[i - env.w]), this.know[i - env.w]) : C.fog;
        quad([[px, py + 1], [px + s + 0.6, py + 1], [px + s + d + 0.6, py - d * 0.6], [px + d, py - d * 0.6]], shade(col, 1.08));
      }
    });

    for (let y = 0; y < env.h; y++) {
      for (let x = 0; x < env.w; x++) {
        const i = env.idx(x, y), t = env.cells[i], px = ox + x * s, py = oy + y * s;
        this.tone[i] += (v[i] - this.tone[i]) * ease;
        this.know[i] += (seen[i] - this.know[i]) * ease;
        if (t === T.WALL) {
          const above = y > 0 ? env.cells[i - env.w] : T.WALL;
          ctx.fillStyle = shade(C.soil, (x + y) % 2 ? 1 : 0.95);
          ctx.fillRect(px, py, s + 0.6, s + 0.6);
          ctx.fillStyle = 'rgba(255,255,255,0.13)';
          ctx.beginPath(); ctx.arc(px + s * (0.25 + hash(x, y) * 0.5), py + s * (0.5 + hash(y, x) * 0.3), s * 0.07, 0, Math.PI * 2); ctx.fill();
          if (above !== T.WALL) {
            const up = i - env.w, k = y > 0 ? this.know[up] : 0, tone = y > 0 ? this.tone[up] : 0;
            const col = mix(C.fog, tileColor(tone), k);
            const cap = s * (0.26 + 0.1 * Math.max(0, tone));
            ctx.fillStyle = rgb(col);
            ctx.fillRect(px, py, s + 0.6, cap);
            ctx.fillStyle = shade(col, 0.82);
            ctx.fillRect(px, py + cap - s * 0.06, s + 0.6, s * 0.06);
            if (tone > 0.25) {
              ctx.strokeStyle = rgb(mix(col, [40, 110, 40], 0.35)); ctx.lineWidth = Math.max(1.2, s * 0.045); ctx.lineCap = 'round';
              const sway = reduceMotion.matches ? 0 : Math.sin(now / 600 + x) * s * 0.03;
              ctx.beginPath();
              for (let j = 0; j < 5; j++) { const gx = px + s * (0.1 + j * 0.2); ctx.moveTo(gx, py + 1); ctx.lineTo(gx + sway, py - s * (0.08 + tone * 0.22) * (0.7 + hash(x, j) * 0.5)); }
              ctx.stroke();
            }
          }
        } else if (t === T.LAVA) {
          const k = reduceMotion.matches ? 0 : now / 130;
          for (const [w, h, c] of [[0.42, 0.85, rgb(C.lava)], [0.24, 0.5, C.lavaHi]]) {
            ctx.fillStyle = c;
            ctx.beginPath(); ctx.moveTo(px + s * (0.5 - w), py + s);
            ctx.quadraticCurveTo(px + s * (0.5 - w), py + s * (1 - h * 0.6), px + s * (0.5 + Math.sin(k) * 0.06), py + s * (1 - h));
            ctx.quadraticCurveTo(px + s * (0.5 + w), py + s * (1 - h * 0.6), px + s * (0.5 + w), py + s);
            ctx.fill();
          }
        }
        for (const [p, color, w] of [[ui.hover, 'rgba(255,255,255,0.9)', 2], [ui.selected, C.pip, 3], [ui.cursor, C.ink, 3]]) {
          if (p && p.x === x && p.y === y) { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.strokeRect(px + w / 2, py + w / 2, s - w, s - w); }
        }
        if (t === T.COIN && !((ui.mask >> env.coinBit.get(i)) & 1)) drawCoin(ctx, px + s / 2, py + s * 0.92, s * 0.24, now + i * 90);
        if (t === T.GOAL && (y === env.h - 1 || env.at(x, y + 1) !== T.GOAL)) {
          let top = y; while (top > 0 && env.at(x, top - 1) === T.GOAL) top--;
          drawFlag(ctx, px + s * 0.4, py + s, s * (y - top + 0.9), now, s * 1.7);
        }
        if (seen[i] && t === T.EMPTY && !(x === pos.x && y === pos.y)) {
          if (this.show.numbers) {
            ctx.fillStyle = C.ink; ctx.font = `700 ${Math.round(s * 0.3)}px ui-rounded, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(raw[i].toFixed(1), px + s / 2, py + s * 0.6);
          } else if (this.show.arrows && hasPreference(agent, states[i])) this.arrow(px + s / 2, py + s * 0.55, env.actions[bestAction(agent, states[i])]);
        }
      }
    }
    if (!actor) return;
    actor.trail?.forEach((p, k) => {
      if (p.y >= env.h) return;
      ctx.fillStyle = `rgba(66,41,184,${0.08 + 0.35 * (k / actor.trail.length)})`;
      ctx.beginPath(); ctx.arc(ox + (p.x + 0.5) * s, oy + (p.y + 0.6) * s, s * 0.07, 0, Math.PI * 2); ctx.fill();
    });
    const X = ox + (pos.x + 0.5) * s, Y = oy + (pos.y + 1) * s;
    if (pos.y < env.h) drawPip(ctx, X, Y, s * 0.85, { look: env.actions[actor.a ?? 1].dx, mood: actor.mood, now });
    this.pip = [X, Math.min(Y, oy + env.h * s) - s];
  }

  arrow(cx, cy, act) {
    const { ctx, s } = this;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(29,43,58,0.5)'; ctx.lineWidth = Math.max(1.6, s * 0.06); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.scale(act.dx, 1);
    ctx.beginPath();
    if (act.jump) { ctx.moveTo(-s * 0.22, s * 0.16); ctx.quadraticCurveTo(-s * 0.02, -s * 0.34, s * 0.2, s * 0.02); ctx.moveTo(s * 0.21, -s * 0.13); ctx.lineTo(s * 0.21, s * 0.04); ctx.lineTo(s * 0.05, s * 0.02); }
    else { ctx.moveTo(-s * 0.16, 0); ctx.lineTo(s * 0.16, 0); ctx.moveTo(s * 0.06, -s * 0.1); ctx.lineTo(s * 0.17, 0); ctx.lineTo(s * 0.06, s * 0.1); }
    ctx.stroke();
    ctx.restore();
  }

  point(x, y) { return [this.drawn.ox + (x + 0.5) * this.s, this.drawn.oy + (y + 0.5) * this.s]; }

  cellAt(px, py) {
    if (!this.drawn) return null;
    const x = Math.floor((px - this.drawn.ox) / this.s), y = Math.floor((py - this.drawn.oy) / this.s);
    return this.env.inside(x, y) ? { x, y } : null;
  }
}
