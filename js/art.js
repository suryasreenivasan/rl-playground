// Shared colours, small helpers, and Pip (the agent) itself.

export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

export const C = {
  ink: '#1d2b3a',
  foam: 'rgba(255,255,255,0.38)',
  fog: [190, 200, 218],      // tiles Pip has never stood on
  sand: [240, 220, 172],     // known, but neither good nor bad
  good: [104, 190, 74],      // expects reward: grass grows
  bad: [128, 82, 104],       // expects trouble: scorched
  soil: [176, 118, 78],
  stone: [232, 226, 214],
  lava: [255, 98, 52],
  lavaHi: '#ffd25e',
  coin: '#ffc52e',
  coinEdge: '#b97a00',
  flag: '#ff4f64',
  pole: '#fffaf0',
  pip: '#6c4df2',
  pipDark: '#4229b8',
};

export const mix = (a, b, t) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
export const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const shade = (c, k) => rgb(c.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))));
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const hash = (x, y, k = 0) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

export function bestAction(agent, s) {
  let best = 0;
  for (let a = 1; a < agent.nActions; a++) if (agent.q(s, a) > agent.q(s, best)) best = a;
  return best;
}

export function hasPreference(agent, s) {
  let lo = Infinity, hi = -Infinity;
  for (let a = 0; a < agent.nActions; a++) { const q = agent.q(s, a); lo = Math.min(lo, q); hi = Math.max(hi, q); }
  return hi - lo > 1e-6;
}

// Coins are part of the state, so one cell can have several rows in the table
// (one per set of coins taken). Show the one the agent has met most often.
export function shownState(agent, env, cellIndex) {
  let best = cellIndex, most = 0;
  for (let m = 0; m < 1 << env.nCoins; m++) {
    const st = m * env.nCells + cellIndex;
    if (agent.visits[st] > most) { most = agent.visits[st]; best = st; }
  }
  return best;
}

// Value of every visited cell, scaled to -1..1.
export function readValues(agent, env) {
  const v = new Float32Array(env.nCells), seen = new Uint8Array(env.nCells), states = new Int32Array(env.nCells);
  let scale = 4;
  for (let i = 0; i < env.nCells; i++) {
    const st = (states[i] = shownState(agent, env, i));
    if (agent.visits[st] > 0) { seen[i] = 1; v[i] = agent.maxQ(st); scale = Math.max(scale, Math.abs(v[i])); }
  }
  const raw = v.slice();
  for (let i = 0; i < v.length; i++) v[i] = Math.sign(v[i]) * Math.pow(Math.abs(v[i]) / scale, 0.8);
  return { v, raw, seen, states };
}

export const tileColor = (v) => mix(C.sand, v >= 0 ? C.good : C.bad, Math.min(1, Math.abs(v)));

// Where the actor is right now: slides along the cells of its last move.
export function actorAt(actor, now) {
  const p = actor.path;
  if (!p || p.length < 2 || actor.dur <= 0 || reduceMotion.matches) return { x: actor.x, y: actor.y, k: 1, from: null };
  const k = clamp((now - actor.t0) / actor.dur);
  if (k >= 1) return { x: actor.x, y: actor.y, k: 1, from: null };
  const f = k * (p.length - 1), i = Math.floor(f), t = f - i;
  const a = p[i], b = p[Math.min(i + 1, p.length - 1)];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, k, t, from: a, to: b };
}

// Pip stands with its feet at (x, y). `s` is roughly its width.
export function drawPip(ctx, x, y, s, { look = 0, mood = '', now = 0, lift = 0, alpha = 1 } = {}) {
  const still = reduceMotion.matches;
  const breathe = still ? 0 : Math.sin(now / 420) * 0.025;
  const w = s * (1 - breathe), h = s * 1.02 * (1 + breathe + (lift > 0 ? 0.06 : 0));
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = 'rgba(20,20,40,0.22)';
  ctx.beginPath();
  ctx.ellipse(x, y, w * 0.42 * (1 - Math.min(0.4, lift / (s * 3))), w * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();
  y -= lift;
  // feet
  ctx.fillStyle = C.pipDark;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + side * w * 0.2, y - s * 0.03, w * 0.13, s * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // body: a gumdrop
  const top = y - h, bot = y - s * 0.05;
  ctx.fillStyle = C.pip;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.42, bot - s * 0.12);
  ctx.bezierCurveTo(x - w * 0.46, top + s * 0.02, x + w * 0.46, top + s * 0.02, x + w * 0.42, bot - s * 0.12);
  ctx.quadraticCurveTo(x + w * 0.4, bot, x + w * 0.24, bot);
  ctx.lineTo(x - w * 0.24, bot);
  ctx.quadraticCurveTo(x - w * 0.4, bot, x - w * 0.42, bot - s * 0.12);
  ctx.fill();
  ctx.strokeStyle = C.pipDark;
  ctx.lineWidth = Math.max(1, s * 0.045);
  ctx.stroke();
  // sprout
  const sway = still ? 0 : Math.sin(now / 300) * 0.08;
  const ty = top + h * 0.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, ty);
  ctx.quadraticCurveTo(x + sway * s, ty - s * 0.12, x + sway * s * 1.5, ty - s * 0.2);
  ctx.stroke();
  ctx.fillStyle = '#8fdc5c';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + sway * s * 1.5 + side * s * 0.1, ty - s * 0.22, s * 0.11, s * 0.055, side * -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // eyes
  const ey = top + h * 0.5;
  for (const side of [-1, 1]) {
    const ex = x + side * w * 0.17 + look * w * 0.07;
    if (mood === 'happy') {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1.2, s * 0.06);
      ctx.beginPath(); ctx.arc(ex, ey + s * 0.03, s * 0.08, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else if (mood === 'hurt') {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1.2, s * 0.055);
      const r = s * 0.065;
      ctx.beginPath(); ctx.moveTo(ex - r, ey - r); ctx.lineTo(ex + r, ey + r); ctx.moveTo(ex + r, ey - r); ctx.lineTo(ex - r, ey + r); ctx.stroke();
    } else {
      const blink = !still && now % 3400 < 110 ? 0.15 : 1;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(ex, ey, s * 0.105, s * 0.125 * blink, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1b1530';
      ctx.beginPath(); ctx.ellipse(ex + look * s * 0.035, ey + s * 0.01, s * 0.055, s * 0.07 * blink, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (mood === 'explore') {
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath(); ctx.arc(x + s * 0.52, top - s * 0.04, s * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.font = `800 ${Math.round(s * 0.36)}px ui-rounded, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', x + s * 0.52, top - s * 0.02);
  }
  ctx.restore();
}

export function drawCoin(ctx, x, y, r, now) {
  const sq = reduceMotion.matches ? 1 : 0.25 + 0.75 * Math.abs(Math.cos(now / 480));
  const bob = reduceMotion.matches ? 0 : Math.sin(now / 380) * r * 0.2;
  ctx.fillStyle = 'rgba(20,20,40,0.2)';
  ctx.beginPath(); ctx.ellipse(x, y, r * 0.7, r * 0.25, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = C.coin; ctx.strokeStyle = C.coinEdge; ctx.lineWidth = Math.max(1, r * 0.2);
  ctx.beginPath(); ctx.ellipse(x, y - r * 1.5 + bob, r * sq, r, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

// `h` is the pole, `size` the scale of the cloth and pole width.
export function drawFlag(ctx, x, y, h, now, size = h) {
  const w = size * 0.55, drop = size * 0.38, t = reduceMotion.matches ? 0 : now / 260;
  const wave = (i) => Math.sin(t + i * 0.9) * size * 0.035 * (i / 6);
  ctx.fillStyle = 'rgba(20,20,40,0.2)';
  ctx.beginPath(); ctx.ellipse(x, y, size * 0.16, size * 0.06, 0, 0, Math.PI * 2); ctx.fill();
  ctx.lineCap = 'round';
  for (const [color, k] of [['#7d5a44', 0.085], [C.pole, 0.05]]) {
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, size * k);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
  }
  ctx.fillStyle = C.flag;
  ctx.beginPath(); ctx.moveTo(x, y - h);
  for (let i = 1; i <= 6; i++) ctx.lineTo(x + (w * i) / 6, y - h + wave(i) + size * 0.03);
  for (let i = 6; i >= 0; i--) ctx.lineTo(x + (w * i) / 6, y - h + drop + wave(i));
  ctx.closePath(); ctx.fill();
}
