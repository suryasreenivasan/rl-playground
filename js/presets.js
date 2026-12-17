// Legend: . empty   # wall / ground   L lava   c coin   G goal / flag   S start
// Maps starting with "g:" use side-scroller physics (gravity and jumps).

export const PRESETS = [
  {
    id: 'starter',
    name: 'First steps',
    blurb: 'A small room with a wall in the way and two lava tiles. Good first watch.',
    map: [
      '.........',
      '.S...#...',
      '.....#.G.',
      '..L..#...',
      '.....L...',
      '.........',
    ].join('/'),
  },
  {
    id: 'cliff',
    name: 'Cliff edge',
    blurb: 'The short path hugs the lava. Compare Q-learning (risky, shortest) with SARSA (plays it safe while exploring). ε is fixed at 0.1 here.',
    params: { epsilon: 0.1, decay: 1 },
    map: [
      '............',
      '............',
      '............',
      'SLLLLLLLLLLG',
    ].join('/'),
  },
  {
    id: 'maze',
    name: 'Maze',
    blurb: 'Long corridors and dead ends. The value of the goal has to spread back step by step.',
    map: [
      'S.#........',
      '.##.#####.#',
      '....#...#..',
      '.####.#.##.',
      '......#....',
      '#####.####.',
      '...#......#',
      '.#.#.####..',
      '.#...#....G',
    ].join('/'),
  },
  {
    id: 'coins',
    name: 'Coin detour',
    blurb: 'The goal is close, but two coins are worth a detour. Does the agent figure that out?',
    map: [
      '..........',
      '.c.####...',
      '...#..#...',
      'S..#G.#..c',
      '...#..#...',
      '...##.#...',
      '..........',
    ].join('/'),
  },
  {
    id: 'mario',
    name: 'Mini side-scroller',
    blurb: 'Gravity is on: walk or jump. Two pits, a pipe, a fire block and a flag. A tiny cousin of the Mario agent.',
    map: 'g:' + [
      '....................',
      '...................G',
      '...................G',
      '......c........c...G',
      '.....###...#.......G',
      '.S.........#.....L.G',
      '#######..#####..####',
      '#######..#####..####',
    ].join('/'),
  },
  {
    id: 'blank',
    name: 'Blank canvas',
    blurb: 'Draw your own world. Pick a tool, then click or drag on the grid.',
    map: [
      '............',
      '............',
      '............',
      '.S........G.',
      '............',
      '............',
      '............',
    ].join('/'),
  },
];
