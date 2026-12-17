// The grid world: a tiny, deterministic environment the agent learns in.
// It knows nothing about learning; it just answers "if you do this, here is
// where you end up and the reward you get".

export const T = { EMPTY: 0, WALL: 1, LAVA: 2, COIN: 3, GOAL: 4 };

export const REWARD = {
  step: -0.1,  // every move costs a little, so shorter paths are better
  coin: 2,     // picked up once per episode
  goal: 10,    // reaching the goal (or flag) ends the episode
  death: -10,  // lava, or falling into a pit, also ends it
};

export const MAX_COINS = 6; // coins are part of the state, so keep the table small

// Top-down: four compass moves. Side-scroller: walk or jump, then gravity.
const TOPDOWN_ACTIONS = [
  { name: 'Up', short: '↑', dx: 0, dy: -1 },
  { name: 'Right', short: '→', dx: 1, dy: 0 },
  { name: 'Down', short: '↓', dx: 0, dy: 1 },
  { name: 'Left', short: '←', dx: -1, dy: 0 },
];
const SCROLLER_ACTIONS = [
  { name: 'Walk left', short: '←', dx: -1, dy: 0 },
  { name: 'Walk right', short: '→', dx: 1, dy: 0 },
  { name: 'Jump left', short: '↖', dx: -1, dy: -1, jump: true },
  { name: 'Jump right', short: '↗', dx: 1, dy: -1, jump: true },
];

// A jump rises two cells, then drifts three cells sideways, then falls.
// That is enough to clear a two-wide pit or hop onto a two-high ledge.
const JUMP_UP = 2;
const JUMP_ACROSS = 3;

export class GridWorld {
  constructor({ w, h, cells, start, gravity = false }) {
    this.w = w;
    this.h = h;
    this.cells = Uint8Array.from(cells);
    this.start = { ...start };
    this.gravity = gravity;
    this.reindexCoins();
    this.reset();
  }

  get actions() { return this.gravity ? SCROLLER_ACTIONS : TOPDOWN_ACTIONS; }
  get nActions() { return 4; }
  get nCells() { return this.w * this.h; }
  get nStates() { return this.nCells * (1 << this.nCoins); }
  get maxSteps() { return Math.min(500, Math.max(100, 3 * this.nCells)); }

  idx(x, y) { return y * this.w + x; }
  at(x, y) { return this.cells[this.idx(x, y)]; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }

  // Each coin gets a bit; which coins are already taken is part of the state,
  // otherwise the agent could not tell "coin still here" from "coin gone".
  reindexCoins() {
    this.coinBit = new Map();
    let n = 0;
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] === T.COIN) {
        if (n < MAX_COINS) this.coinBit.set(i, n++);
        else this.cells[i] = T.EMPTY;
      }
    }
    this.nCoins = n;
  }

  stateOf(x, y, mask) { return mask * this.nCells + this.idx(x, y); }
  get state() { return this.stateOf(this.x, this.y, this.mask); }

  // Decode a state number back into a cell and coin mask (used by the renderer).
  decode(s) {
    const mask = Math.floor(s / this.nCells);
    const c = s % this.nCells;
    return { x: c % this.w, y: Math.floor(c / this.w), mask };
  }

  coinTaken(cellIndex, mask = this.mask) {
    const bit = this.coinBit.get(cellIndex);
    return bit !== undefined && (mask >> bit) & 1;
  }

  reset() {
    this.x = this.start.x;
    this.y = this.start.y;
    this.mask = 0;
    this.t = 0;
    this.done = false;
    this.outcome = null;
    if (this.gravity) {
      // Drop to the floor without scoring anything on the way.
      while (this.inside(this.x, this.y + 1) && this.at(this.x, this.y + 1) !== T.WALL) this.y++;
    }
    return this.state;
  }

  blocked(x, y) {
    if (this.gravity) {
      // Sides and ceiling are solid; the bottom edge is a bottomless pit.
      if (x < 0 || x >= this.w || y < 0) return true;
      if (y >= this.h) return false;
    } else if (!this.inside(x, y)) {
      return true;
    }
    return this.at(x, y) === T.WALL;
  }

  // Move into a cell and apply whatever is there. Returns true if the episode ended.
  enter(x, y, res) {
    this.x = x;
    this.y = y;
    res.path.push({ x, y });
    if (y >= this.h) { res.reward += REWARD.death; res.outcome = 'pit'; return true; }
    const i = this.idx(x, y);
    const c = this.cells[i];
    if (c === T.LAVA) { res.reward += REWARD.death; res.outcome = 'lava'; return true; }
    if (c === T.GOAL) { res.reward += REWARD.goal; res.outcome = 'goal'; return true; }
    if (c === T.COIN && !this.coinTaken(i)) {
      this.mask |= 1 << this.coinBit.get(i);
      res.reward += REWARD.coin;
      res.coins++;
    }
    return false;
  }

  tryMove(dx, dy, res) {
    const nx = this.x + dx, ny = this.y + dy;
    if (this.blocked(nx, ny)) { res.bumped = true; return false; }
    return this.enter(nx, ny, res);
  }

  step(a) {
    const act = this.actions[a];
    const res = { reward: REWARD.step, path: [{ x: this.x, y: this.y }], outcome: null, coins: 0, bumped: false };
    let ended = false;

    if (!this.gravity) {
      ended = this.tryMove(act.dx, act.dy, res);
    } else {
      const moves = act.jump
        ? [...Array(JUMP_UP).fill([0, -1]), ...Array(JUMP_ACROSS).fill([act.dx, 0])]
        : [[act.dx, 0]];
      for (const [dx, dy] of moves) {
        if (this.tryMove(dx, dy, res)) { ended = true; break; }
      }
      // Gravity: fall until something solid is underneath.
      while (!ended && !this.blocked(this.x, this.y + 1)) {
        ended = this.enter(this.x, this.y + 1, res);
      }
    }

    this.t++;
    if (!ended && this.t >= this.maxSteps) res.outcome = 'timeout';
    this.done = res.outcome !== null;
    this.outcome = res.outcome;
    // "terminal" means the world really ended (no future reward). A timeout is
    // just us stopping the clock, so learning should still look ahead from it.
    res.terminal = this.done && res.outcome !== 'timeout';
    res.state = this.state;
    return res;
  }

  // Compact text form used for presets and shareable links.
  serialize() {
    const ch = ['.', '#', 'L', 'c', 'G'];
    let s = '';
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        s += x === this.start.x && y === this.start.y ? 'S' : ch[this.at(x, y)];
      }
      if (y < this.h - 1) s += '/';
    }
    return (this.gravity ? 'g:' : 't:') + s;
  }
}

export function parseMap(text) {
  let gravity = false;
  if (text.startsWith('g:') || text.startsWith('t:')) {
    gravity = text[0] === 'g';
    text = text.slice(2);
  }
  const rows = text.split(/[/\n]/).map((r) => r.trim()).filter(Boolean);
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  if (!h || w < 2 || w > 40 || h > 30) throw new Error('bad map size');
  const map = { '.': T.EMPTY, '#': T.WALL, L: T.LAVA, c: T.COIN, G: T.GOAL, S: T.EMPTY };
  const cells = new Uint8Array(w * h);
  let start = null;
  rows.forEach((row, y) => {
    for (let x = 0; x < w; x++) {
      const c = row[x] ?? '.';
      if (c === 'S') start = { x, y };
      cells[y * w + x] = map[c] ?? T.EMPTY;
    }
  });
  if (!start) start = { x: 0, y: 0 };
  cells[start.y * w + start.x] = T.EMPTY;
  return { w, h, cells, start, gravity };
}
