// The game around the learner: the map, the islands, quests, field notes and tools.
import { GridWorld, parseMap, T } from './env.js';
import { TabularAgent, Trainer } from './agent.js';
import { IsoView } from './iso.js';
import { SideView } from './side.js';
import { WorldMap } from './map.js';
import { RewardChart } from './chart.js?v=2';
import { LEVELS, NOTES } from './levels.js';
import { bestAction, shownState, drawPip, reduceMotion, C } from './art.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage'), ctx = canvas.getContext('2d');
const SPEEDS = [{ n: '1×', sps: 4 }, { n: '4×', sps: 14 }, { n: '20×', sps: 80 }];
const PRACTISE = 100;
const DEFAULTS = { alpha: 0.5, gamma: 0.95, epsilon: 0.3, decay: 0.99, algo: 'q' };

// ---------- saved progress ----------

const KEY = 'rl-playground-v2';
const save = { stars: {}, notes: [], last: 'starter' };
try { Object.assign(save, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* private mode: play without saving */ }
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* same */ } };
const starsOf = (id) => (save.stars[id] || []).filter(Boolean).length;

// ---------- state ----------

let level = null;   // entry of LEVELS (or a shared world)
let s = null;       // this island's session: { env, agent, trainer, params, ... }
let view = null;
const sessions = {};
const ui = { hover: null, selected: null, cursor: null, mask: 0 };
let mode = 'idle';  // idle | try | practise | solo
let tool = null;    // building piece, or null
let speed = 0, acc = 0, holdUntil = 0, left = 0, solo = null;
let actor = null;
let box = null;

const views = { iso: new IsoView(ctx), side: new SideView(ctx) };
const chart = new RewardChart($('chart'), $('chartTip'));
const map = new WorldMap($('map'), LEVELS, { starsOf, onPick: (id) => { location.hash = `level=${id}`; }, onBottle: () => { findNote('mario', true); } });

// ---------- moving between map and islands ----------

function route() {
  const q = new URLSearchParams(location.hash.slice(1));
  if (q.get('map')) {
    try {
      const text = q.get('map');
      parseMap(text);
      return enter({ ...LEVELS.find((l) => l.id === 'blank'), id: 'shared', build: false, name: 'A shared island', intro: 'Somebody built this for Pip.', hello: 'Somebody made this for me? Let’s see how bad it is.', map: text,
        quests: [{ text: 'Send Pip solo to the flag', check: (e) => e.type === 'solo' && e.outcome === 'goal' }] });
    } catch { /* broken link: show the map */ }
  }
  const l = LEVELS.find((x) => x.id === q.get('level'));
  if (l) enter(l); else showMap();
}
addEventListener('hashchange', route);

function showMap() {
  stop(); closeDrawer();
  level = null;
  $('level').hidden = true;
  $('map').hidden = false;
  $('map').classList.remove('zoom');
  document.title = 'RL Playground: teach Pip by letting it fail';
  const total = LEVELS.reduce((n, l) => n + starsOf(l.id), 0);
  $('tally').textContent = total ? `${total} of ${LEVELS.length * 3} stars` : '';
  map.at = Math.max(0, LEVELS.findIndex((l) => l.id === save.last));
  map.refresh();
  if (map.tall) scrollTo(0, Math.max(0, map.pts[map.at][1] - innerHeight * 0.6)); else scrollTo(0, 0);
}

function enter(l) {
  const go = () => {
    stop(); closeDrawer();
    level = l;
    if (l.id !== 'shared') { save.last = l.id; persist(); }
    $('map').hidden = true;
    $('level').hidden = false;
    scrollTo(0, 0);
    $('levelName').textContent = l.name;
    $('levelIntro').textContent = l.intro;
    document.title = `${l.name} · RL Playground`;
    if (l.id === 'shared' && sessions.shared?.from !== l.map) delete sessions.shared;
    if (!sessions[l.id]) {
      const mine = l.build && save.mine; // your own island survives a reload
      sessions[l.id] = newSession(mine ? mine.map : l.map, l.params);
      sessions[l.id].from = l.map;
      if (mine) sessions[l.id].count = mine.count;
    }
    s = sessions[l.id];
    useSession();
    renderQuests();
    $('cheer').hidden = true;
    setTool(null);
    say(s.trainer.history.length ? 'Back again. I remember this one.' : l.hello, true);
    resize();
    if (l.build && !s.count) openDrawer('build');
    buttons();
    $('levelName').focus({ preventScroll: true });
  };
  if ($('map').hidden || reduceMotion.matches) return go();
  $('map').classList.add('zoom');
  setTimeout(go, 380);
}

function newSession(mapText, params = {}) {
  const x = { env: new GridWorld(parseMap(mapText)), params: { ...DEFAULTS, ...params }, count: 0, solos: 0, dialTries: 0 };
  freshAgent(x);
  return x;
}
function freshAgent(x) {
  x.env.reset();
  x.agent = new TabularAgent(x.env.nStates, 4, x.params);
  x.trainer = new Trainer(x.env, x.agent);
  x.trainer.epsDecay = x.params.decay;
  x.green = false;
  x.dialTries = 0;
}
function useSession() {
  view = s.env.gravity ? views.side : views.iso;
  view.setWorld(s.env);
  Object.assign(ui, { hover: null, selected: null, cursor: null });
  placeAtStart();
  syncDials();
  chart.avg = null;
  label();
  refresh();
}
function placeAtStart() {
  const { env, trainer } = s;
  actor = { x: env.x, y: env.y, path: null, t0: 0, dur: 0, a: trainer.a, mood: '', trail: trainer.trail };
}
function label() {
  const n = [0, 0, 0, 0, 0];
  s.env.cells.forEach((c) => n[c]++);
  canvas.setAttribute('aria-label', `Island, ${s.env.w} by ${s.env.h} tiles: ${n[T.WALL]} walls, ${n[T.LAVA]} lava, ${n[T.COIN]} coins, ${n[T.GOAL]} flag tiles.`);
}

// ---------- what Pip says ----------

let quietUntil = 0;
function say(text, important = false) {
  const now = performance.now();
  if (!important && now < quietUntil) return;
  if ($('sayText').textContent === text) return;
  $('sayText').textContent = text;
  quietUntil = now + (important ? 3200 : 2200);
}
const pick = (a) => a[(Math.random() * a.length) | 0];

// ---------- quests and notes ----------

function renderQuests(just = -1) {
  const got = save.stars[level.id] || [];
  const next = level.quests.findIndex((q, i) => !got[i]);
  $('quests').innerHTML = level.quests.map((q, i) =>
    `<li class="${got[i] ? 'done' : i === next ? 'now' : ''} ${i === just ? 'just' : ''}"><i aria-hidden="true">★</i><span>${q.text}${got[i] ? '<span class="sr-only"> (done)</span>' : ''}</span></li>`).join('');
}

function event(e) {
  if (!level) return;
  const got = (save.stars[level.id] ||= []);
  level.quests.forEach((q, i) => {
    if (got[i] || !q.check(e)) return;
    got[i] = true;
    persist();
    renderQuests(i);
    confetti(view.pip || [innerWidth / 2, innerHeight / 2]);
    const all = level.quests.every((_, k) => got[k]);
    const at = LEVELS.findIndex((l) => l.id === level.id), nxt = LEVELS.slice(at + 1).concat(LEVELS.slice(0, at)).find((l) => starsOf(l.id) < 3 && l.id !== level.id);
    if (all) {
      $('cheerText').textContent = nxt ? 'All three stars!' : 'Every star on the map!';
      $('bNext').textContent = nxt ? `On to ${nxt.name}` : 'Back to the map';
      $('bNext').onclick = () => { location.hash = nxt ? `level=${nxt.id}` : ''; };
      $('cheer').hidden = false;
    }
  });
}

let foundTimer;
function findNote(id, open = false) {
  const fresh = !save.notes.includes(id);
  if (fresh) {
    save.notes.push(id); persist(); renderNotes();
    $('bNotes').classList.remove('pop'); void $('bNotes').offsetWidth; $('bNotes').classList.add('pop');
    if (!open) {
      const f = $('found');
      f.textContent = `New note: ${NOTES.find((n) => n.id === id).title}`;
      f.hidden = drawerOpen() !== null;
      f.onclick = () => { f.hidden = true; openDrawer('notes', id); };
      clearTimeout(foundTimer);
      foundTimer = setTimeout(() => { f.hidden = true; }, 6000);
    }
  }
  if (open) openDrawer('notes', id);
}

function renderNotes(openId) {
  const have = NOTES.filter((n) => save.notes.includes(n.id)).length;
  $('noteCount').textContent = `${have}/${NOTES.length}`;
  $('notesLead').textContent = have === NOTES.length ? 'You found everything there is to know about Pip.' : 'Things you notice about how Pip learns end up here.';
  $('bReveal').hidden = have === NOTES.length;
  $('notesList').innerHTML = NOTES.map((n) => save.notes.includes(n.id)
    ? `<details name="note" ${n.id === openId ? 'open' : ''}><summary>${n.title}</summary><div>${n.body}</div></details>`
    : `<div class="locked"><b aria-label="Not found yet">? ? ?</b>${n.hint}</div>`).join('');
}
$('bReveal').addEventListener('click', () => { save.notes = NOTES.map((n) => n.id); persist(); renderNotes(); });

// ---------- drawer ----------

const drawerOpen = () => ($('drawer').hidden ? null : $('drawer').dataset.open);
let opener = null;
function openDrawer(name, noteId) {
  const d = $('drawer');
  if (drawerOpen() === 'build' && name !== 'build') setTool(null);
  if (name !== 'peek') { ui.selected = null; opener = document.activeElement; }
  d.dataset.open = name;
  d.hidden = false;
  d.scrollTop = 0;
  d.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== name; });
  document.querySelectorAll('[data-open]').forEach((b) => { if (b.tagName === 'BUTTON') b.setAttribute('aria-expanded', String(b.dataset.open === name)); });
  $('found').hidden = true;
  if (name === 'notes') renderNotes(noteId);
  if (name === 'build' && !tool) setTool('wall');
  if (name === 'progress') { chart.resize(); refresh(); }
  if (name !== 'peek') d.querySelector(`[data-pane="${name}"] h2`).focus({ preventScroll: true });
}
function closeDrawer() {
  const had = drawerOpen();
  if (!had) return;
  $('drawer').hidden = true;
  document.querySelectorAll('button[data-open]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  if (had === 'build') setTool(null);
  ui.selected = null;
  if (had !== 'peek' && opener?.isConnected) opener.focus({ preventScroll: true });
}
document.querySelectorAll('button[data-open]').forEach((b) => b.addEventListener('click', () => (drawerOpen() === b.dataset.open ? closeDrawer() : openDrawer(b.dataset.open))));
$('bClose').addEventListener('click', closeDrawer);

// ---------- building ----------

const svg = (inner) => `<svg viewBox="0 0 40 34" aria-hidden="true">${inner}</svg>`;
const tile = (c, dark) => `<path d="M20 9l17 9-17 9L3 18z" fill="${c}"/><path d="M3 18l17 9v5L3 23zM37 18l-17 9v5l17-9z" fill="${dark}"/>`;
const PIECES = [
  { id: 'wall', name: 'Wall', cell: T.WALL, icon: '<path d="M20 2l17 9-17 9L3 11z" fill="#f7f2e8"/><path d="M3 11l17 9v12L3 23z" fill="#cbc3b2"/><path d="M37 11l-17 9v12l17-9z" fill="#b0a897"/>' },
  { id: 'lava', name: 'Lava', cell: T.LAVA, icon: tile('#ff6234', '#b8431f') + '<circle cx="15" cy="17" r="2.500" fill="#ffd25e"/><circle cx="24" cy="19" r="2" fill="#ffd25e"/>' },
  { id: 'coin', name: 'Coin', cell: T.COIN, icon: '<circle cx="20" cy="17" r="11" fill="#ffc52e" stroke="#b97a00" stroke-width="3"/>' },
  { id: 'goal', name: 'Flag', cell: T.GOAL, icon: '<path d="M13 32V3" stroke="#7d5a44" stroke-width="3" stroke-linecap="round"/><path d="M14 4l17 3-17 9z" fill="#ff4f64"/>' },
  { id: 'start', name: 'Start', icon: tile('#f0dcac', '#b0764e') + '<ellipse cx="20" cy="18" rx="8" ry="4.500" fill="none" stroke="#1d2b3a" stroke-width="2" stroke-dasharray="3 2.500"/>' },
  { id: 'erase', name: 'Clear', cell: T.EMPTY, icon: tile('#f0dcac', '#b0764e') },
];
$('pieces').innerHTML = PIECES.map((p) => `<button role="radio" data-id="${p.id}" aria-checked="false">${svg(p.icon)}${p.name}</button>`).join('');
$('pieces').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTool(b.dataset.id); });
$('pieces').addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!d) return;
  e.preventDefault();
  setTool(PIECES[(PIECES.findIndex((p) => p.id === tool) + d + PIECES.length) % PIECES.length].id);
  $('pieces').querySelector('[aria-checked="true"]').focus();
});
function setTool(id) {
  tool = id;
  $('pieces').querySelectorAll('button').forEach((b) => { const on = b.dataset.id === id; b.setAttribute('aria-checked', String(on)); b.tabIndex = on || (!id && b.dataset.id === 'wall') ? 0 : -1; });
  canvas.style.cursor = id ? 'crosshair' : 'pointer';
}

function build(x, y) {
  const { env } = s, i = env.idx(x, y), p = PIECES.find((q) => q.id === tool);
  const isStart = x === env.start.x && y === env.start.y;
  if (tool === 'start') {
    if (isStart) return;
    env.cells[i] = T.EMPTY;
    env.start = { x, y };
  } else {
    if (isStart || env.cells[i] === p.cell) return;
    env.cells[i] = p.cell;
  }
  stop();
  const knew = s.trainer.history.length > 20, coins = env.nCoins;
  env.reindexCoins();
  if (tool !== 'erase') s.count++;
  if (env.nCoins !== coins) {
    freshAgent(s);
    if (knew) say('Coins change everything. I’m starting over.', true);
  } else {
    s.trainer.startEpisode();
    s.green = false;
    if (knew) { findNote('adapt'); say('Hey! That wasn’t there before.', true); }
  }
  keepMine();
  placeAtStart(); label(); refresh();
  if (!knew && tool !== 'erase') say(pick(['Ooh, what’s that?', 'Is that for me?', 'I’m sure that’s perfectly safe.']));
  event({ type: 'build', count: s.count });
}

function keepMine() {
  if (level.build) { save.mine = { map: s.env.serialize(), count: s.count }; persist(); }
}

$('gravity').addEventListener('change', () => {
  stop();
  const { env } = s;
  env.gravity = $('gravity').checked;
  keepMine();
  freshAgent(s); useSession(); resize();
  say(env.gravity ? 'Whoa. Now there’s a down.' : 'I can go any way I like again.', true);
});
$('bRestore').addEventListener('click', () => {
  stop();
  s = sessions[level.id] = newSession(level.map, level.params);
  s.from = level.map;
  if (level.build) { delete save.mine; persist(); }
  useSession(); resize();
  say('Good as new. I’ve forgotten everything.', true);
});
$('bShare').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}#map=${encodeURIComponent(s.env.serialize())}`;
  try { await navigator.clipboard.writeText(url); say('Link copied. Send it to someone mean.', true); }
  catch { prompt('Copy this link:', url); }
  event({ type: 'share' });
});

// ---------- pointer and keyboard on the island ----------

let painting = false, lastCell = null;
const cellFrom = (e) => view?.cellAt(e.offsetX, e.offsetY);
canvas.addEventListener('pointerdown', (e) => {
  const c = cellFrom(e);
  if (!c) { if (drawerOpen() === 'peek') closeDrawer(); return; }
  if (!tool) return peek(c);
  painting = true; lastCell = c;
  canvas.setPointerCapture(e.pointerId);
  build(c.x, c.y);
});
canvas.addEventListener('pointermove', (e) => {
  const c = cellFrom(e);
  if (e.pointerType === 'mouse') ui.hover = c;
  if (painting && c && (c.x !== lastCell.x || c.y !== lastCell.y)) { lastCell = c; build(c.x, c.y); }
});
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { painting = false; });
canvas.addEventListener('pointerleave', () => { ui.hover = null; });
canvas.addEventListener('focus', () => { if (canvas.matches(':focus-visible')) ui.cursor ||= { x: s.env.start.x, y: s.env.start.y }; });
canvas.addEventListener('blur', () => { ui.cursor = null; });
canvas.addEventListener('keydown', (e) => {
  const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
  if (d) {
    e.preventDefault();
    const c = ui.cursor || s.env.start;
    ui.cursor = { x: Math.max(0, Math.min(s.env.w - 1, c.x + d[0])), y: Math.max(0, Math.min(s.env.h - 1, c.y + d[1])) };
    $('sayText').textContent = `${['Open ground', 'Wall', 'Lava', 'Coin', 'Flag'][s.env.at(ui.cursor.x, ui.cursor.y)]}, column ${ui.cursor.x + 1}, row ${ui.cursor.y + 1}.`;
  } else if (e.key === 'Enter' && ui.cursor) {
    e.preventDefault();
    if (tool) build(ui.cursor.x, ui.cursor.y); else peek(ui.cursor);
  }
});

const ISO_GLYPH = { Up: '↗', Right: '↘', Down: '↙', Left: '↖' };
const moveName = (a) => (s.env.gravity ? `${a.short} ${a.name}` : `${ISO_GLYPH[a.name]} ${{ Up: 'Up', Right: 'Right', Down: 'Down', Left: 'Left' }[a.name]}`);
const f = (v) => (Math.abs(v) < 0.005 ? '0.0' : v.toFixed(Math.abs(v) < 1 ? 2 : 1)).replace('-', '−');

function peek(c) {
  ui.selected = { ...c };
  const st = shownState(s.agent, s.env, s.env.idx(c.x, c.y)), known = s.agent.visits[st] > 0;
  if (drawerOpen() !== 'peek') openDrawer('peek');
  renderPeek();
  if (known) findNote('qvalue');
  event({ type: 'peek', known });
}
function renderPeek() {
  const { env, agent } = s, c = ui.selected;
  if (!c) return;
  const t = env.at(c.x, c.y), st = shownState(agent, env, env.idx(c.x, c.y));
  const plain = t === T.WALL ? 'A wall. Pip bounces off.' : t === T.LAVA ? 'Lava. Stepping here costs 10 and ends the try.' : t === T.GOAL ? 'The flag. Worth 10, and the try ends happily.' : !agent.visits[st] ? 'Pip has never stood here, so it expects nothing at all.' : '';
  if (plain) { $('peek').innerHTML = `<p>${plain}</p>`; return; }
  const best = bestAction(agent, st);
  let max = 0.01;
  for (let a = 0; a < 4; a++) max = Math.max(max, Math.abs(agent.q(st, a)));
  const rows = env.actions.map((act, a) => {
    const v = agent.q(st, a), w = (Math.abs(v) / max) * 50, k = a === best ? ' class="best"' : '';
    return `<span${k}>${moveName(act)}</span><span class="bar"><i style="${v >= 0 ? 'left' : 'right'}:50%;width:${w}%;background:var(--${v >= 0 ? 'good' : 'bad'})"></i></span><span${k}>${f(v)}</span>`;
  }).join('');
  const u = s.trainer.lastUpdate;
  const lesson = u ? `<h3>Pip’s latest lesson</h3><p class="lesson">${f(u.old)} + ${f(agent.alpha)} × (${f(u.r)} + ${f(agent.gamma)} × ${f(u.next)} − ${f(u.old)}) = ${f(u.updated)}</p>` : '';
  $('peek').innerHTML = `<p>If Pip leaves this tile, how much reward does it expect in total?</p><div class="qbars">${rows}</div><p>Been here ${agent.visits[st].toLocaleString()} times.</p>${lesson}`;
}

// ---------- letting Pip loose ----------

const REACT = {
  goal: ['I found something! It gave me 10!', 'The flag again. I like the flag.', 'Ten points. Now how did I get here?'],
  lava: ['Ow. Lava is minus ten.', 'Hot! Remember that one.', 'Not that tile. Never that tile.'],
  pit: ['Aaaah. Minus ten.', 'The ground stopped. Noted.'],
  timeout: ['I ran out of time and found nothing.', 'That got me nowhere.'],
};

function observe(info, watching) {
  const last = info.path[info.path.length - 1];
  event({ type: 'step', x: last.x });
  if (info.coins) { findNote('coins'); event({ type: 'coin' }); if (watching) say('Shiny! Two points!', true); }
  if (info.explored && watching) { findNote('explore'); if (!info.outcome) say(pick(['What if I go this way?', 'Just checking something.'])); }
  if (info.episodeEnded) {
    s.dialTries++;
    if (info.outcome !== 'timeout') findNote('reward');
    event({ type: 'episode', outcome: info.outcome });
  }
}

function stop() {
  if (mode === 'solo' || mode === 'practise' || mode === 'try') { mode = 'idle'; if (s) placeAtStart(); }
  mode = 'idle'; solo = null; holdUntil = 0; acc = 0;
  buttons();
}

function start(m) {
  const same = mode === m;
  stop();
  if (same) return;
  $('cheer').hidden = true;
  if (innerWidth < 820 && drawerOpen() !== null) closeDrawer();
  mode = m; acc = 1;
  if (m === 'practise') { left = PRACTISE; s.batch = performance.now(); say('Again, again, again…', true); }
  if (m === 'try') say(s.trainer.history.length < 3 ? 'Here goes. I’m mostly guessing.' : 'Watch this.', true);
  if (m === 'solo') {
    const { env } = s;
    solo = { env: new GridWorld({ w: env.w, h: env.h, cells: env.cells, start: env.start, gravity: env.gravity }), seen: new Map(), end: 0 };
    solo.trail = [{ x: solo.env.x, y: solo.env.y }];
    actor = { x: solo.env.x, y: solo.env.y, path: null, t0: 0, dur: 0, a: 1, mood: '', trail: solo.trail };
    s.solos++;
    say('On my own. No guessing, just uphill.', true);
  }
  buttons();
}

function buttons() {
  const set = (id, on, name, sub) => { $(id).innerHTML = on ? '<b>Stop</b><span>that’s enough</span>' : `<b>${name}</b><span>${sub}</span>`; };
  set('bTry', mode === 'try', 'Try', 'watch one go');
  set('bPractise', mode === 'practise', 'Practise', `${PRACTISE} quick tries`);
  set('bSolo', mode === 'solo', 'Go solo', 'no guessing');
  // Point at the button that makes sense next.
  let next = '';
  if (s && level && mode === 'idle' && !(level.build && !s.count)) {
    const n = s.trainer.history.length;
    next = !n ? 'bTry' : n < 30 || s.trainer.successRate(20) < 0.7 ? 'bPractise' : 'bSolo';
  }
  for (const id of ['bTry', 'bPractise', 'bSolo']) $(id).classList.toggle('next', id === next);
}

function tryStep(now) {
  const { trainer } = s, sps = SPEEDS[speed].sps;
  const info = trainer.step(), last = info.path[info.path.length - 1];
  const dur = Math.min(700, (0.86 * 1000 * (s.env.gravity ? 1 + info.path.length * 0.12 : 1)) / sps);
  Object.assign(actor, { x: last.x, y: last.y, path: info.path, t0: now, dur: sps > 40 ? 0 : dur, a: info.action, mood: info.explored ? 'explore' : '' });
  if (s.env.gravity && sps < 10) holdUntil = now + dur;
  observe(info, true);
  if (info.episodeEnded) {
    actor.trail = [];
    actor.endMood = info.outcome === 'goal' ? 'happy' : 'hurt';
    if (info.outcome === 'goal') confetti(view.pip, 14);
    say(pick(REACT[info.outcome]), true);
    holdUntil = now + dur + (speed === 2 ? 350 : 1100);
    s.oneDone = true;
  } else actor.trail = trainer.trail;
}

function practise(now) {
  const { trainer } = s;
  const want = Math.min(PRACTISE, Math.ceil(((now - s.batch) / 2400) * PRACTISE)), t0 = performance.now();
  while (PRACTISE - left < want && performance.now() - t0 < 12) {
    const info = trainer.step();
    observe(info, false);
    if (info.episodeEnded) left--;
  }
  Object.assign(actor, { x: s.env.x, y: s.env.y, path: null, a: trainer.a, mood: '', trail: trainer.trail });
  $('bPractise').innerHTML = `<b>${PRACTISE - left}</b><span>of ${PRACTISE}</span>`;
  if (left > 0) return;
  const rate = trainer.successRate(20);
  stop();
  event({ type: 'practised', rate });
  if (rate >= 0.8) findNote('hills');
  say(rate >= 0.95 ? 'I know this place now. Let me go solo.' : rate >= 0.6 ? `I made it ${Math.round(rate * 20)} times out of the last 20.` : rate > 0 ? 'I’m getting somewhere. Slowly.' : 'A hundred tries and I still don’t get it.', true);
}

function soloStep(now) {
  const { env, seen } = solo, st = env.state;
  const visits = (seen.get(st) || 0) + 1;
  seen.set(st, visits);
  const a = s.agent.greedy(st), res = env.step(a), last = res.path[res.path.length - 1];
  const dur = Math.min(620, (0.86 * 1000 * (env.gravity ? 1 + res.path.length * 0.12 : 1)) / soloSpeed());
  solo.trail.push(...res.path.slice(1));
  Object.assign(actor, { x: last.x, y: last.y, path: res.path, t0: now, dur, a, mood: '', trail: solo.trail.slice(-40) });
  if (env.gravity) holdUntil = now + dur;
  const outcome = res.outcome || (visits >= 3 || env.t > 90 ? 'lost' : null);
  if (!outcome) return;
  const coins = [0, 1, 2, 3, 4, 5].filter((b) => (env.mask >> b) & 1).length;
  actor.endMood = outcome === 'goal' ? 'happy' : 'hurt';
  solo.end = now + dur + 1500;
  solo.result = { type: 'solo', outcome, steps: env.t, coins, algo: s.agent.algo, gamma: s.agent.gamma, tries: s.dialTries, count: s.count };
  solo.announceAt = now + dur;
}
const soloSpeed = () => Math.max(7, Math.min(20, SPEEDS[speed].sps));

function announceSolo() {
  const r = solo.result;
  solo.announceAt = 0;
  if (r.outcome === 'goal') {
    confetti(view.pip, 40);
    say(`${r.steps} moves, all by myself${r.coins ? `, with ${r.coins} coin${r.coins > 1 ? 's' : ''}` : ''}!`, true);
  } else say(r.outcome === 'lost' ? (r.gamma <= 0.05 ? 'I can’t see past my own feet. Where was that flag?' : 'I’m going in circles. I need more practice.') : 'That was not uphill. More practice, please.', true);
  event(r);
}

function frame(now) {
  if (!level) { if (!$('map').hidden && map.pts) map.draw(now); drawConfetti(); return requestAnimationFrame(frame); }
  const dt = Math.min(100, now - (frame.last || now));
  frame.last = now;

  if (actor.endMood && now >= actor.t0 + actor.dur) { actor.mood = actor.endMood; }
  if (mode === 'practise') practise(now);
  else if ((mode === 'try' || mode === 'solo') && now >= holdUntil) {
    if (mode === 'try' && s.oneDone) { s.oneDone = false; stop(); }
    else if (solo?.result) {
      if (solo.announceAt && now >= solo.announceAt) announceSolo();
      if (solo && now >= solo.end) stop();
    } else {
      acc = Math.min(40, acc + (dt / 1000) * (mode === 'solo' ? soloSpeed() : SPEEDS[speed].sps));
      const t0 = performance.now();
      while (acc >= 1 && mode !== 'idle' && now >= holdUntil && !solo?.result && performance.now() - t0 < 10) { acc -= 1; if (mode === 'solo') soloStep(now); else tryStep(now); }
    }
  }

  // Slide the scene over when a drawer takes up space.
  const want = freeBox();
  if (!box || reduceMotion.matches) box = want; else for (const k in want) box[k] += (want[k] - box[k]) * 0.16;
  view.layout(box);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ui.mask = solo ? solo.env.mask : s.env.mask;
  view.draw(s.agent, actor, now, ui);
  drawFace(now);
  drawConfetti();
  if (now - (frame.ui || 0) > 200) { frame.ui = now; refresh(); }
  requestAnimationFrame(frame);
}

function freeBox() {
  const W = innerWidth, H = innerHeight, open = drawerOpen();
  if (W < 820) {
    const bottom = open ? Math.max(170, $('drawer').offsetHeight + 16) : 236;
    return { x: 10, y: 178, w: W - 20, h: Math.max(120, H - 178 - bottom) };
  }
  const leftPad = W > 1100 ? 290 : 40, right = open ? 384 : W > 1100 ? 60 : 40, top = W > 1100 ? 90 : 120;
  return { x: leftPad, y: top, w: W - leftPad - right, h: Math.max(160, H - top - (W >= 1180 ? 130 : 180)) };
}

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  box = null;
}
addEventListener('resize', () => { if (level) resize(); });

const face = $('face').getContext('2d');
function drawFace(now) {
  face.clearRect(0, 0, 112, 112);
  drawPip(face, 56, 104, 72, { look: 1, mood: actor.mood === 'explore' ? '' : actor.mood, now });
}

function refresh() {
  if (!level) return;
  const open = drawerOpen(), h = s.trainer.history;
  if (open === 'peek' && !painting) renderPeek();
  if (open === 'dials' && document.activeElement !== $('rEps')) { $('rEps').value = s.agent.epsilon; $('oEps').textContent = `${Math.round(s.agent.epsilon * 100)}%`; }
  if (open === 'progress') {
    let floor = 0, seen = 0;
    s.env.cells.forEach((c, i) => {
      if (c !== T.EMPTY && c !== T.COIN) return;
      if (s.env.gravity && s.env.cells[i + s.env.w] !== T.WALL) return;
      floor++; if (s.agent.visits[shownState(s.agent, s.env, i)]) seen++;
    });
    $('sTries').textContent = h.length.toLocaleString();
    $('sRate').textContent = h.length ? `${Math.round(s.trainer.successRate(50) * 100)}%` : '–';
    $('sSeen').textContent = `${Math.round((seen / Math.max(1, floor)) * 100)}%`;
    chart.setData(h);
    $('chartSummary').textContent = h.length ? `Average over the last ${Math.min(20, h.length)} tries: ${chart.avg[h.length - 1].toFixed(1).replace('-', '−')}. The flag alone is worth 10, minus 0.1 for every step.` : '';
  }
}

// ---------- dials ----------

function syncDials() {
  const p = s.params;
  $('rAlpha').value = p.alpha; $('oAlpha').textContent = (+p.alpha).toFixed(2);
  $('rGamma').value = p.gamma; $('oGamma').textContent = (+p.gamma).toFixed(2);
  $('rEps').value = s.agent.epsilon; $('oEps').textContent = `${Math.round(s.agent.epsilon * 100)}%`;
  $('settle').checked = p.decay < 1;
  $('gravity').checked = s.env.gravity;
  document.querySelector(`input[name="algo"][value="${p.algo}"]`).checked = true;
}
function dial(key, value, note, line) {
  s.params[key] = value;
  if (key === 'decay') s.trainer.epsDecay = value; else s.agent[key] = value;
  s.dialTries = 0;
  if (note) findNote(note);
  if (line) say(line, true);
  event({ type: 'dial', key, value });
}
$('rAlpha').addEventListener('input', (e) => { const v = +e.target.value; $('oAlpha').textContent = v.toFixed(2); dial('alpha', v, 'alpha', v < 0.15 ? 'I’ll take my time believing things.' : v > 0.85 ? 'I’ll believe whatever just happened.' : ''); });
$('rGamma').addEventListener('input', (e) => { const v = +e.target.value; $('oGamma').textContent = v.toFixed(2); dial('gamma', v, 'gamma', v <= 0.05 ? 'The future? Never heard of it.' : v > 0.9 ? 'I’m thinking a long way ahead.' : ''); });
$('rEps').addEventListener('input', (e) => { const v = +e.target.value; $('oEps').textContent = `${Math.round(v * 100)}%`; dial('epsilon', v, '', v === 0 ? 'No more guessing for me.' : v > 0.9 ? 'I’ll do anything!' : ''); });
$('settle').addEventListener('change', (e) => dial('decay', e.target.checked ? 0.99 : 1));
document.querySelectorAll('input[name="algo"]').forEach((r) => r.addEventListener('change', () => dial('algo', r.value, 'sarsa', r.value === 'q' ? 'Fastest route. What could go wrong?' : 'I trip sometimes. I should allow for that.')));
$('vArrows').addEventListener('change', (e) => { views.iso.show.arrows = views.side.show.arrows = e.target.checked; });
$('vNumbers').addEventListener('change', (e) => { views.iso.show.numbers = views.side.show.numbers = e.target.checked; });
$('bForget').addEventListener('click', () => { stop(); freshAgent(s); placeAtStart(); refresh(); buttons(); syncDials(); say('Who am I? What’s a flag?', true); });

// ---------- buttons and shortcuts ----------

$('bTry').addEventListener('click', () => start('try'));
$('bPractise').addEventListener('click', () => start('practise'));
$('bSolo').addEventListener('click', () => start('solo'));
$('bSpeed').addEventListener('click', () => { speed = (speed + 1) % SPEEDS.length; $('bSpeed').textContent = SPEEDS[speed].n; $('bSpeed').setAttribute('aria-label', `Speed ${SPEEDS[speed].n}`); });
$('bMap').addEventListener('click', () => { location.hash = ''; });
$('bStay').addEventListener('click', () => { $('cheer').hidden = true; });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return closeDrawer();
  if (!level || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 't') start('try'); else if (k === 'p') start('practise'); else if (k === 's') start('solo');
});

// ---------- confetti ----------

const cf = $('confetti'), cg = cf.getContext('2d');
let bits = [];
function confetti(from, n = 46) {
  if (reduceMotion.matches || !from) return;
  cf.width = innerWidth; cf.height = innerHeight;
  const colors = ['#ff4f64', C.coin, '#6c4df2', '#4fbf5a', '#fffaf0'];
  for (let i = 0; i < n; i++) bits.push({ x: from[0], y: from[1], vx: (Math.random() - 0.5) * 11, vy: -4 - Math.random() * 8, r: Math.random() * 6, life: 1, c: colors[i % 5] });
}
function drawConfetti() {
  if (!bits.length) return;
  cg.clearRect(0, 0, cf.width, cf.height);
  for (const b of bits) {
    b.x += b.vx; b.y += b.vy; b.vy += 0.35; b.vx *= 0.98; b.r += 0.2; b.life -= 0.014;
    cg.save(); cg.translate(b.x, b.y); cg.rotate(b.r); cg.globalAlpha = Math.min(1, Math.max(0, b.life) * 2); cg.fillStyle = b.c; cg.fillRect(-4, -3, 8, 6 * Math.abs(Math.cos(b.r))); cg.restore();
  }
  bits = bits.filter((b) => b.life > 0);
  if (!bits.length) cg.clearRect(0, 0, cf.width, cf.height);
}

renderNotes();
setTool(null);
route();
requestAnimationFrame(frame);

// Take the loading sign down once the map or an island has been drawn.
requestAnimationFrame(function ready() {
  if (!level && !map.pts) return requestAnimationFrame(ready);
  const sign = $('loading');
  if (sign && !('stuck' in sign.dataset)) sign.remove();
});

// Handy for poking at it from the console.
window.rl = { get session() { return s; }, get level() { return level; }, get mode() { return mode; }, LEVELS, save };
