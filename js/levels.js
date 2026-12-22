// The islands, what there is to do on each, and the field notes.
// Map legend: . empty   # wall / ground   L lava   c coin   G goal / flag   S start
// Maps starting with "g:" use side-scroller physics (gravity and jumps).

const solo = (e) => e.type === 'solo' && e.outcome === 'goal';

export const LEVELS = [
  {
    id: 'starter',
    name: 'First Steps',
    intro: 'Pip has never seen a flag before.',
    hello: 'Where am I? I don’t know what any of this does. Let me try things.',
    map: ['.........', '.S...#...', '.....#.G.', '..L..#...', '.....L...', '.........'],
    quests: [
      { text: 'Let Pip bump into the flag by luck', check: (e) => e.type === 'episode' && e.outcome === 'goal' },
      { text: 'Practise until hills lead to the flag', check: (e) => e.type === 'practised' && e.rate >= 0.8 },
      { text: 'Send Pip solo to the flag', check: solo },
    ],
  },
  {
    id: 'cliff',
    name: 'Lava Ledge',
    intro: 'The quickest way is also the hottest.',
    hello: 'The flag is right over there. So is a lot of lava.',
    map: ['............', '............', '............', 'SLLLLLLLLLLG'],
    params: { epsilon: 0.1, decay: 1 },
    quests: [
      { text: 'Send Pip solo to the flag', check: solo },
      { text: 'In Dials, make Pip careful', check: (e) => e.type === 'dial' && e.key === 'algo' && e.value === 'sarsa' },
      { text: 'Get a careful Pip to take a longer, safer route', check: (e) => solo(e) && e.algo === 'sarsa' && e.steps >= 15 },
    ],
  },
  {
    id: 'maze',
    name: 'The Maze',
    intro: 'The flag is 18 steps away, if you know the way.',
    hello: 'So many corners. I’ll remember which ones were a waste of time.',
    map: ['S.#........', '.##.#####.#', '....#...#..', '.####.#.##.', '......#....', '#####.####.', '...#......#', '.#.#.####..', '.#...#....G'],
    quests: [
      { text: 'Send Pip solo through in 18 steps', check: (e) => solo(e) && e.steps <= 18 },
      { text: 'Tap a tile to see what Pip thinks of it', check: (e) => e.type === 'peek' && e.known },
      { text: 'Turn foresight to 0, practise, and watch Pip get lost', check: (e) => e.type === 'solo' && e.outcome !== 'goal' && e.gamma <= 0.05 && e.tries >= 50 },
    ],
  },
  {
    id: 'coins',
    name: 'Two Coins',
    intro: 'Both coins are out of the way. Are they worth it?',
    hello: 'Something shiny! Is it worth the walk?',
    map: ['..........', '.c.####...', '...#..#...', 'S..#G.#..c', '...#..#...', '...##.#...', '..........'],
    quests: [
      { text: 'Let Pip pick up a coin', check: (e) => e.type === 'coin' },
      { text: 'Send Pip solo: one coin and the flag', check: (e) => solo(e) && e.coins >= 1 },
      { text: 'Send Pip solo: both coins and the flag', check: (e) => solo(e) && e.coins >= 2 },
    ],
  },
  {
    id: 'jump',
    name: 'Long Jump',
    intro: 'Now there’s gravity, and holes to fall in.',
    hello: 'I can walk or jump here. Falling looks bad.',
    map: 'g:' + ['....................', '...................G', '...................G', '......c........c...G', '.....###...#.......G', '.S.........#.....L.G', '#######..#####..####', '#######..#####..####'].join('/'),
    quests: [
      { text: 'Get across the first gap', check: (e) => e.type === 'step' && e.x >= 9 },
      { text: 'Send Pip solo to the flag', check: solo },
      { text: 'Send Pip solo in 6 moves or fewer', check: (e) => solo(e) && e.steps <= 6 },
    ],
  },
  {
    id: 'blank',
    name: 'Your Island',
    intro: 'Nothing here yet. That’s your job.',
    hello: 'It’s very empty. Build me something difficult.',
    build: true,
    map: ['............', '............', '............', '.S........G.', '............', '............', '............'],
    quests: [
      { text: 'Build at least five things', check: (e) => e.type === 'build' && e.count >= 5 },
      { text: 'Train Pip to beat your island solo', check: (e) => solo(e) && e.count >= 5 },
      { text: 'Copy the link to share it', check: (e) => e.type === 'share' },
    ],
  },
].map((l) => ({ ...l, map: Array.isArray(l.map) ? l.map.join('/') : l.map }));

export const NOTES = [
  { id: 'reward', title: 'Rewards', hint: 'Let an attempt end, well or badly.',
    body: '<p>Nobody tells Pip the rules. After each move it gets one number, and that is all it ever gets.</p><ul class="scores"><li><b>+10</b> the flag</li><li><b>+2</b> a coin</li><li><b>−0.1</b> every step</li><li><b>−10</b> lava or a fall</li></ul><p>Learning from rewards like this is called <strong>reinforcement learning</strong>.</p>' },
  { id: 'explore', title: 'Curiosity', hint: 'Watch Pip until a “?” pops up.',
    body: '<p>The <strong>?</strong> means Pip ignored what it knows and tried a random move. If it only repeated its best idea so far, it might never find a better one.</p><p>How often it does this is called <strong>epsilon (ε)</strong>. It shrinks after every try, so Pip starts out curious and settles down.</p>' },
  { id: 'hills', title: 'Why the ground grows', hint: 'Practise until the island turns green.',
    body: '<p>Each tile’s height is how much reward Pip expects from there. The flag’s value leaks back one tile at a time, so hills grow outward from it.</p><p>Once they are in place, finding the flag is easy: <strong>always walk uphill</strong>. Scorched tiles are places Pip expects to regret.</p>' },
  { id: 'qvalue', title: 'Inside a tile', hint: 'Tap a tile Pip has visited.',
    body: '<p>For every tile, Pip keeps one number per move: “if I go this way, how much will I get in total?” These are <strong>Q-values</strong>. After each step it corrects one of them a little:</p><p class="formula">new = old + α × (reward + γ × best next − old)</p><p>That one line is the whole algorithm.</p>' },
  { id: 'gamma', title: 'Foresight', hint: 'Move the Foresight dial.',
    body: '<p><strong>Gamma (γ)</strong> sets how much Pip cares about later. Near 1 it plans far ahead. At 0 it only cares about the very next step, so a flag 18 steps away might as well not exist.</p>' },
  { id: 'alpha', title: 'Learning speed', hint: 'Move the Learning speed dial.',
    body: '<p><strong>Alpha (α)</strong> is how far each correction goes. At 1 Pip believes only the latest result. Low values average over many tries. Nothing here is random, so high values work well.</p>' },
  { id: 'sarsa', title: 'Bold or careful', hint: 'Change Pip’s style in Dials.',
    body: '<p>A <strong>bold</strong> Pip (Q-learning) plans as if it will never slip, so it learns the quickest route, right beside the lava.</p><p>A <strong>careful</strong> Pip (SARSA) remembers that it sometimes does random things, so it learns to keep its distance.</p>' },
  { id: 'coins', title: 'Remembering coins', hint: 'Pick up a coin.',
    body: '<p>A coin can only be taken once, so “at this tile with the coin” and “at this tile without it” are different situations. Pip keeps separate numbers for each. Two coins mean four times as much to learn.</p>' },
  { id: 'adapt', title: 'Changing the world', hint: 'Build something on an island Pip has practised.',
    body: '<p>Pip doesn’t know you moved a wall. It keeps following old hills until they stop paying off, then slowly reshapes them. Block its favourite route and watch.</p>' },
  { id: 'mario', title: 'From here to Mario', hint: 'There’s something floating in the sea on the map.',
    body: '<p>Pip can keep a number for every tile because its islands are tiny. A real game has far too many possible screens for that.</p><p>So the big version replaces the table with a neural network that looks at the pixels and predicts the numbers. The learning rule is the same.</p><p><a href="https://github.com/suryasreenivasan/mario-dqn" target="_blank" rel="noopener">See Mario DQN, which learns level 1-1</a></p>' },
];
