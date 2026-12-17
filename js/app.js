// Wires the world, the agent, the canvas and the controls together.
import { GridWorld, parseMap, T } from './env.js';
import { TabularAgent, Trainer } from './agent.js';
import { GridView, bestAction, shownState } from './render.js';
import { RewardChart } from './chart.js';
import { PRESETS } from './presets.js';

const $ = (id) => document.getElementById(id);
const SPEEDS = [1, 2, 4, 8, 15, 30, 60, 120, 250, 500, 1000]; // steps per second
const TRAIN_EPISODES = 500;

const TOOLS = [
  { id: 'inspect', label: 'Inspect' },
  { id: 'wall', label: 'Wall', cell: T.WALL },
  { id: 'lava', label: 'Lava', cell: T.LAVA },
  { id: 'coin', label: 'Coin', cell: T.COIN },
  { id: 'goal', label: 'Goal', cell: T.GOAL },
  { id: 'start', label: 'Start' },
  { id: 'erase', label: 'Erase', cell: T.EMPTY },
];

const state = {
  mode: 'idle',       // idle | play | train | test
  tool: 'inspect',
  presetId: null,
  epsStart: 0.3,
  acc: 0,
  trainLeft: 0,
  testEnv: null,
  lastFrame: performance.now(),
  lastUi: 0,
  chartLen: -1,
};

let env, agent, trainer;
const view = new GridView($('grid'));
const chart = new RewardChart($('chart'), $('chartTip'));

// ---------- setup ----------

function params() {
  return {
    alpha: +$('rAlpha').value,
    gamma: +$('rGamma').value,
    epsilon: state.epsStart,
    algo: document.querySelector('input[name="algo"]:checked').value,
  };
}

function newAgent() {
  agent = new TabularAgent(env.nStates, env.nActions, params());
  trainer = new Trainer(env, agent);
  trainer.epsDecay = +$('rDecay').value;
  state.chartLen = -1;
  view.lastUpdate = null;
  $('update').innerHTML = '<p class="muted">Take a step to see the Q-learning update with real numbers.</p>';
  syncEpsSlider();
}

function loadWorld(mapText, presetId = null) {
  stop();
  env = new GridWorld(parseMap(mapText));
  state.presetId = presetId;
  const preset = PRESETS.find((p) => p.id === presetId);
  if (preset) applyParams({ epsilon: 0.3, decay: 0.99, ...preset.params });
  $('gravity').checked = env.gravity;
  $('blurb').textContent = preset ? preset.blurb : 'A shared world. Edit it, or pick a preset above.';
  document.querySelectorAll('#presets button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === presetId)));
  view.selected = null;
  view.setWorld(env);
  newAgent();
  updateGridLabel();
  renderInspector();
}

function applyParams(p) {
  if (p.epsilon !== undefined) { state.epsStart = p.epsilon; $('rEps').value = p.epsilon; }
  if (p.decay !== undefined) $('rDecay').value = p.decay;
  if (p.algo) document.querySelector(`input[name="algo"][value="${p.algo}"]`).checked = true;
  syncOutputs();
}

function updateGridLabel() {
  const counts = [0, 0, 0, 0, 0];
  env.cells.forEach((c) => counts[c]++);
  $('grid').setAttribute('aria-label',
    `${env.w} by ${env.h} grid, ${env.gravity ? 'side-scroller physics' : 'top-down moves'}. ` +
    `${counts[T.WALL]} walls, ${counts[T.LAVA]} lava, ${counts[T.COIN]} coins, ${counts[T.GOAL]} goal cells. ` +
    `Start at column ${env.start.x + 1}, row ${env.start.y + 1}.`);
}

// ---------- presets & tools UI ----------

for (const p of PRESETS) {
  const b = document.createElement('button');
  b.textContent = p.name;
  b.dataset.id = p.id;
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => { loadWorld(p.map, p.id); history.replaceState(null, '', location.pathname); });
  $('presets').append(b);
}

for (const t of TOOLS) {
  const b = document.createElement('button');
  b.setAttribute('role', 'radio');
  b.dataset.tool = t.id;
  b.innerHTML = `<i class="ic ${t.id}" aria-hidden="true"></i>${t.label}`;
  b.addEventListener('click', () => setTool(t.id));
  $('tools').append(b);
}
$('tools').addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  const i = TOOLS.findIndex((t) => t.id === state.tool);
  const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
  setTool(TOOLS[(i + d + TOOLS.length) % TOOLS.length].id);
  $('tools').querySelector(`[data-tool="${state.tool}"]`).focus();
});

function setTool(id) {
  state.tool = id;
  $('tools').querySelectorAll('button').forEach((b) => {
    const on = b.dataset.tool === id;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  $('grid').style.cursor = id === 'inspect' ? 'pointer' : 'crosshair';
}

// ---------- editing ----------

function applyTool(x, y) {
  if (state.tool === 'inspect') { view.selected = { x, y }; renderInspector(); return; }
  if (state.mode === 'test') stop();
  const i = env.idx(x, y);
  const isStart = x === env.start.x && y === env.start.y;
  if (state.tool === 'start') {
    if (env.cells[i] === T.WALL || env.cells[i] === T.LAVA || env.cells[i] === T.GOAL) env.cells[i] = T.EMPTY;
    env.start = { x, y };
  } else {
    const tool = TOOLS.find((t) => t.id === state.tool);
    if (isStart && tool.cell !== T.EMPTY) return; // the start square stays empty
    if (env.cells[i] === tool.cell) return;
    env.cells[i] = tool.cell;
  }
  const coinsBefore = env.nCoins;
  env.reindexCoins();
  if (env.nCoins !== coinsBefore) {
    // Coins are part of the state, so the table changes shape: start fresh.
    newAgent();
    toast('Coins changed, so the agent starts over');
  } else {
    trainer.startEpisode(); // keep what it learned and watch it adapt
  }
  state.presetId = null;
  document.querySelectorAll('#presets button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  updateGridLabel();
  renderInspector();
}

let painting = false, lastPaint = null;
const canvas = $('grid');
canvas.addEventListener('pointerdown', (e) => {
  const c = view.cellAt(e.clientX, e.clientY);
  if (!c) return;
  painting = state.tool !== 'inspect' && state.tool !== 'start';
  if (painting) canvas.setPointerCapture(e.pointerId);
  lastPaint = c;
  applyTool(c.x, c.y);
});
canvas.addEventListener('pointermove', (e) => {
  const c = view.cellAt(e.clientX, e.clientY);
  if (painting && c && (c.x !== lastPaint?.x || c.y !== lastPaint?.y)) { lastPaint = c; applyTool(c.x, c.y); }
  if (e.pointerType === 'mouse') {
    view.hover = c;
    showCellTip(c, e.clientX, e.clientY);
    if (!view.selected) renderInspector(c);
  }
});
const endPaint = () => { painting = false; };
canvas.addEventListener('pointerup', endPaint);
canvas.addEventListener('pointercancel', endPaint);
canvas.addEventListener('pointerleave', () => { view.hover = null; $('cellTip').hidden = true; if (!view.selected) renderInspector(); });
canvas.addEventListener('focus', () => { if (!view.cursor) view.cursor = { x: env.start.x, y: env.start.y }; });
canvas.addEventListener('blur', () => { view.cursor = null; });
canvas.addEventListener('keydown', (e) => {
  const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
  if (d) {
    e.preventDefault();
    const c = view.cursor || { x: 0, y: 0 };
    view.cursor = { x: Math.max(0, Math.min(env.w - 1, c.x + d[0])), y: Math.max(0, Math.min(env.h - 1, c.y + d[1])) };
    if (state.tool === 'inspect') { view.selected = { ...view.cursor }; renderInspector(); }
    announce(describeCell(view.cursor.x, view.cursor.y));
  } else if (e.key === 'Enter' && view.cursor) {
    e.preventDefault();
    applyTool(view.cursor.x, view.cursor.y);
    announce(describeCell(view.cursor.x, view.cursor.y));
  }
});

const CELL_NAMES = ['empty', 'wall', 'lava', 'coin', 'goal'];
function describeCell(x, y) {
  let s = `Column ${x + 1}, row ${y + 1}: ${CELL_NAMES[env.at(x, y)]}`;
  if (x === env.start.x && y === env.start.y) s += ', start';
  const st = shownState(agent, env, env.idx(x, y), env.mask);
  if (agent.visits[st]) s += `. Best move ${env.actions[bestAction(agent, st)].name}, value ${agent.maxQ(st).toFixed(2)}`;
  return s;
}

function showCellTip(c, cx, cy) {
  const tip = $('cellTip');
  if (!c || env.at(c.x, c.y) === T.WALL) { tip.hidden = true; return; }
  const st = shownState(agent, env, env.idx(c.x, c.y), env.mask);
  if (!agent.visits[st]) { tip.hidden = true; return; }
  const best = bestAction(agent, st);
  tip.innerHTML = env.actions.map((a, i) => `<span class="${i === best ? 'best' : ''}">${a.short} ${agent.q(st, i).toFixed(2)}</span>`).join(' &nbsp; ');
  tip.hidden = false;
  tip.style.left = Math.min(window.innerWidth - tip.offsetWidth - 8, cx + 14) + 'px';
  tip.style.top = cy + 16 + 'px';
}

function renderInspector(cell = view.selected) {
  const box = $('inspect');
  if (!cell) {
    box.innerHTML = '<p class="muted">Pick the <strong>Inspect</strong> tool and click a cell (or hover over it) to see the agent\'s Q-value for each move there.</p>';
    return;
  }
  const { x, y } = cell;
  const kind = CELL_NAMES[env.at(x, y)];
  const head = `<p><strong>Column ${x + 1}, row ${y + 1}</strong> · ${kind}${x === env.start.x && y === env.start.y ? ' · start' : ''}</p>`;
  if (env.at(x, y) === T.WALL) { box.innerHTML = head + '<p class="muted">Solid. The agent can never be here.</p>'; return; }
  if (env.at(x, y) === T.GOAL || env.at(x, y) === T.LAVA) { box.innerHTML = head + '<p class="muted">Entering this cell ends the episode, so the agent never has to choose a move here.</p>'; return; }
  const st = shownState(agent, env, env.idx(x, y), env.mask);
  if (!agent.visits[st]) {
    box.innerHTML = head + `<p class="muted">${env.gravity ? 'Not visited yet (in side-scroller mode the agent only chooses moves while standing on something).' : 'Not visited yet. All four values are still 0.'}</p>`;
    return;
  }
  let max = 0.01;
  for (let a = 0; a < 4; a++) max = Math.max(max, Math.abs(agent.q(st, a)));
  const best = bestAction(agent, st);
  const rows = env.actions.map((act, a) => {
    const v = agent.q(st, a), w = (Math.abs(v) / max) * 50;
    const style = v >= 0 ? `left:50%;width:${w}%;background:var(--val-good)` : `right:50%;width:${w}%;background:var(--val-bad)`;
    return `<span class="${a === best ? 'best' : ''}">${act.short} ${act.name}</span><span class="bar"><i style="${style}"></i><span class="zero"></span></span><span class="${a === best ? 'best' : ''}">${v.toFixed(2)}</span>`;
  }).join('');
  const coinNote = env.nCoins ? `<p class="muted">Values shown with ${popcount(env.decode(st).mask)} of ${env.nCoins} coins collected (coins are part of what the agent sees).</p>` : '';
  box.innerHTML = head + `<div class="qbars" role="table" aria-label="Q-values">${rows}</div><p class="muted">Visited ${agent.visits[st]} times. Best move: <strong>${env.actions[best].name}</strong>.</p>` + coinNote;
}
const popcount = (m) => { let n = 0; while (m) { n += m & 1; m >>= 1; } return n; };

// ---------- running ----------

const OUTCOME_TEXT = { goal: 'Reached the goal!', lava: 'Hit lava', pit: 'Fell in a pit', timeout: 'Out of time' };

function handleStep(info, animate, dur) {
  view.lastExplored = info.explored;
  if (animate) view.animateAgent(info.path, dur);
  const last = info.path[info.path.length - 1];
  if (animate && info.coins) view.burst(last.x, last.y, 'coin');
  if (info.episodeEnded) {
    if (animate && info.outcome !== 'timeout') view.burst(last.x, last.y, info.outcome === 'goal' ? 'goal' : 'bad');
    if (animate) toast(`${OUTCOME_TEXT[info.outcome]} (${info.episode.reward.toFixed(1)})`, info.outcome === 'goal' ? 'goal' : 'bad');
  }
}

function stepOnce() {
  if (state.mode === 'train' || state.mode === 'test') stop();
  const info = trainer.step();
  handleStep(info, true, 220);
  showUpdate(trainer.lastUpdate);
  refreshUi(true);
}

function play() {
  if (state.mode === 'play') return stop();
  stop();
  state.mode = 'play';
  state.acc = 1; // take the first step right away
  setButtons();
}

function train() {
  if (state.mode === 'train') return stop();
  stop();
  state.mode = 'train';
  state.trainLeft = TRAIN_EPISODES;
  setButtons();
}

function testRun() {
  if (state.mode === 'test') return stop();
  stop();
  // A separate copy of the world so the training episode is not disturbed.
  const t = new GridWorld({ w: env.w, h: env.h, cells: env.cells, start: env.start, gravity: env.gravity });
  state.testEnv = t;
  state.testTrail = [{ x: t.x, y: t.y }];
  state.testReward = 0;
  state.mode = 'test';
  state.acc = 1;
  setButtons();
}

function testStep(animate, dur) {
  const t = state.testEnv;
  const a = agent.greedy(t.state);
  state.testAction = a;
  const res = t.step(a);
  state.testReward += res.reward;
  state.testTrail.push(...res.path.slice(1));
  if (animate) view.animateAgent(res.path, dur);
  view.lastExplored = false;
  if (t.done) {
    const last = res.path[res.path.length - 1];
    const msg = res.outcome === 'goal' ? `Test run: reached the goal in ${t.t} steps` : `Test run: ${OUTCOME_TEXT[res.outcome].toLowerCase()} after ${t.t} steps`;
    if (res.outcome !== 'timeout') view.burst(last.x, last.y, res.outcome === 'goal' ? 'goal' : 'bad');
    toast(msg, res.outcome === 'goal' ? 'goal' : 'bad');
    announce(msg);
    state.endTestAt = performance.now() + 900;
  }
}

function stop() {
  state.mode = 'idle';
  state.testEnv = null;
  state.endTestAt = 0;
  setButtons();
}

function setButtons() {
  const m = state.mode;
  $('bPlay').innerHTML = m === 'play' ? '<span aria-hidden="true">⏸</span> Pause' : '<span aria-hidden="true">▶</span> Play';
  $('bTrain').innerHTML = m === 'train' ? '<span aria-hidden="true">■</span> Stop training' : `<span aria-hidden="true">⚡</span> Train ${TRAIN_EPISODES} episodes`;
  $('bTest').innerHTML = m === 'test' ? '<span aria-hidden="true">■</span> Stop test' : '<span aria-hidden="true">🏁</span> Test run';
  $('bTrain').classList.toggle('busy', m === 'train');
  $('bTest').classList.toggle('busy', m === 'test');
}

function frame(now) {
  const dt = Math.min(100, now - state.lastFrame);
  state.lastFrame = now;
  const speed = SPEEDS[+$('rSpeed').value];

  if (state.mode === 'play' || state.mode === 'test') {
    if (state.mode === 'test' && state.endTestAt) {
      if (now > state.endTestAt) stop();
    } else {
      state.acc += (dt / 1000) * (state.mode === 'test' ? Math.max(4, Math.min(speed, 30)) : speed);
      const t0 = performance.now();
      const animate = speed <= 30 || state.mode === 'test';
      const dur = (1000 / speed) * 0.9;
      while (state.acc >= 1 && performance.now() - t0 < 12) {
        state.acc -= 1;
        if (state.mode === 'test') { testStep(true, 1000 / Math.max(4, Math.min(speed, 30)) * 0.9); if (state.endTestAt) { state.acc = 0; break; } }
        else handleStep(trainer.step(), animate, dur);
      }
      if (state.acc > 50) state.acc = 0; // can't keep up: drop the backlog
      if (state.mode === 'play') showUpdate(trainer.lastUpdate);
    }
  } else if (state.mode === 'train') {
    const done = trainer.run(state.trainLeft, 14);
    state.trainLeft -= done;
    $('bTrain').innerHTML = `<span aria-hidden="true">■</span> Training… ${TRAIN_EPISODES - state.trainLeft}/${TRAIN_EPISODES}`;
    if (state.trainLeft <= 0) {
      stop();
      showUpdate(trainer.lastUpdate);
      const rate = Math.round(trainer.successRate() * 100);
      toast(`Trained ${TRAIN_EPISODES} episodes · goal rate ${rate}%`, rate > 50 ? 'goal' : '');
      announce(`Training finished. Goal reached in ${rate} percent of the last 50 episodes.`);
    }
  }

  if (state.mode === 'test' && state.testEnv) {
    const t = state.testEnv;
    const fake = { trail: state.testTrail, a: state.testAction ?? 0 };
    // Draw the test copy's agent in place of the training one.
    view.env = t;
    view.draw(agent, fake, t.mask);
    view.env = env;
  } else {
    view.draw(agent, trainer, env.mask);
  }

  if (now - state.lastUi > 120) refreshUi();
  requestAnimationFrame(frame);
}

function refreshUi(force = false) {
  state.lastUi = performance.now();
  const h = trainer.history;
  $('sEpisode').textContent = h.length + 1;
  $('sSteps').textContent = trainer.epSteps;
  $('sReward').textContent = trainer.epReward.toFixed(1);
  $('sEps').textContent = agent.epsilon.toFixed(2);
  $('sSuccess').textContent = h.length ? Math.round(trainer.successRate() * 100) + '%' : '–';
  syncEpsSlider();
  if (h.length !== state.chartLen || force) {
    state.chartLen = h.length;
    chart.setData(h);
    if (h.length) {
      const avg = chart.avg[h.length - 1];
      $('chartSummary').textContent = `${h.length} episodes so far. Average reward over the last ${Math.min(20, h.length)}: ${avg.toFixed(1)}. Goal reached in ${Math.round(trainer.successRate() * 100)}% of the last ${Math.min(50, h.length)}.`;
    }
    if (view.selected) renderInspector();
  }
}

function showUpdate(u) {
  if (!u || u === view.lastUpdate) return;
  view.lastUpdate = u;
  const { x, y } = env.decode(u.s);
  const act = env.actions[u.a];
  const sarsa = agent.algo === 'sarsa';
  const nextLabel = u.terminal ? '0 <span class="muted">(episode over)</span>' : `${f(u.next)}`;
  const delta = u.updated - u.old;
  $('update').innerHTML =
    `<div class="eq">Q(<b>${x + 1},${y + 1}</b>, <b>${act.short}</b>) ← ${f(u.old)} + ${f(agent.alpha)} × [ ${f(u.r)} + ${f(agent.gamma)} × ${nextLabel} − ${f(u.old)} ]<br>` +
    `<span class="muted">=</span> <b>${f(u.updated)}</b></div>` +
    `<p>At column ${x + 1}, row ${y + 1} the agent moved <strong>${act.name.toLowerCase()}</strong> and got <strong>${f(u.r)}</strong>. ` +
    (u.terminal ? 'The episode ended, so there is no future to add. ' : `It thinks the next spot is worth ${f(u.next)} (${sarsa ? 'the move it will actually make next' : 'its best move there'}). `) +
    `So its estimate went <span class="${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? 'up' : 'down'} by ${Math.abs(delta).toFixed(3)}</span>.</p>`;
}
const f = (v) => (Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2)).replace('-', '−');

// ---------- controls ----------

function syncOutputs() {
  $('oAlpha').textContent = (+$('rAlpha').value).toFixed(2);
  $('oGamma').textContent = (+$('rGamma').value).toFixed(3);
  $('oEps').textContent = (+$('rEps').value).toFixed(2);
  const d = +$('rDecay').value;
  $('oDecay').textContent = d >= 1 ? 'off' : '×' + d.toFixed(3);
  const sp = SPEEDS[+$('rSpeed').value];
  $('oSpeed').textContent = `${sp} step${sp > 1 ? 's' : ''}/s`;
  $('rSpeed').setAttribute('aria-valuetext', `${sp} steps per second`);
}
function syncEpsSlider() {
  if (!agent || document.activeElement === $('rEps')) return;
  $('rEps').value = agent.epsilon;
  $('oEps').textContent = agent.epsilon.toFixed(2);
}

$('rAlpha').addEventListener('input', () => { agent.alpha = +$('rAlpha').value; syncOutputs(); });
$('rGamma').addEventListener('input', () => { agent.gamma = +$('rGamma').value; syncOutputs(); });
$('rEps').addEventListener('input', () => { agent.epsilon = state.epsStart = +$('rEps').value; syncOutputs(); });
$('rDecay').addEventListener('input', () => { trainer.epsDecay = +$('rDecay').value; syncOutputs(); });
$('rSpeed').addEventListener('input', syncOutputs);
document.querySelectorAll('input[name="algo"]').forEach((r) => r.addEventListener('change', () => { agent.algo = r.value; toast(r.value === 'q' ? 'Q-learning: learns from the best next move' : 'SARSA: learns from the move it actually takes'); }));

$('gravity').addEventListener('change', () => {
  stop();
  env.gravity = $('gravity').checked;
  env.reset();
  newAgent();
  updateGridLabel();
  toast(env.gravity ? 'Gravity on: walk or jump' : 'Top-down: move in four directions');
});

$('vValues').addEventListener('change', (e) => { view.show.values = e.target.checked; });
$('vArrows').addEventListener('change', (e) => { view.show.arrows = e.target.checked; });
$('vNumbers').addEventListener('change', (e) => { view.show.numbers = e.target.checked; });

$('bStep').addEventListener('click', stepOnce);
$('bPlay').addEventListener('click', play);
$('bTrain').addEventListener('click', train);
$('bTest').addEventListener('click', testRun);
$('bReset').addEventListener('click', () => { stop(); state.epsStart = +$('rEps').value || state.epsStart; newAgent(); refreshUi(true); toast('Agent reset: it remembers nothing'); });

$('bShare').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}#map=${encodeURIComponent(env.serialize())}`;
  history.replaceState(null, '', url);
  try { await navigator.clipboard.writeText(url); toast('Link copied'); }
  catch { toast('Link is in the address bar'); }
});

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const onButton = tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A';
  switch (e.key.toLowerCase()) {
    case ' ': if (!onButton) { e.preventDefault(); play(); } break;
    case 'n': stepOnce(); break;
    case 'f': train(); break;
    case 't': testRun(); break;
    case 'r': $('bReset').click(); break;
  }
});

// ---------- small helpers ----------

let toastTimer;
function toast(msg, kind = '') {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 1600);
}
let announceTimer;
function announce(msg) {
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { $('announce').textContent = msg; }, 50);
}

new ResizeObserver(() => view.resize()).observe($('stage'));
window.addEventListener('resize', () => view.resize());

// ---------- start ----------

setTool('inspect');
syncOutputs();
const shared = new URLSearchParams(location.hash.slice(1)).get('map');
let loaded = false;
if (shared) {
  try { loadWorld(shared, null); loaded = true; } catch { /* fall back to a preset */ }
}
if (!loaded) loadWorld(PRESETS[0].map, PRESETS[0].id);
refreshUi(true);
requestAnimationFrame(frame);

// Handy for poking at it from the console.
window.rl = { get env() { return env; }, get agent() { return agent; }, get trainer() { return trainer; }, PRESETS, loadWorld };
