# RL Playground

**Watch an agent learn by trial and error, live in your browser.**

[![RL Playground in 24 seconds: the agent wanders, the values spread, it heads straight for the goal, then re-learns a world you draw](docs/trailer-preview.webp)](https://suryasreenivasan.github.io/#trailer-rl-playground)

**[▶ Watch the trailer with sound](https://suryasreenivasan.github.io/#trailer-rl-playground)** (24 seconds; it shows the first version of the app, before the islands)

## **[Play it](https://suryasreenivasan.github.io/rl-playground/)**

This is Pip. Pip has never seen a flag, a coin or lava. You pick an island, let Pip bump around, and watch it work out what to do.

![Pip practises in the maze: the ground rises along the good route, then Pip walks uphill to the flag on its own](docs/demo.gif)

**The ground is what Pip has learned.** Tiles it expects good things from grow into green hills, tiles it regrets sink, and tiles it has never visited stay grey. Once a hill leads all the way to the flag, Pip can just walk uphill.

![The map: six islands joined by stepping stones, each with three stars to earn](docs/screenshot.jpg)

This is the small, see-through companion to [**mario-dqn**](https://github.com/suryasreenivasan/mario-dqn), where the same idea, with a neural network in place of the table, learns Super Mario Bros 1-1 from raw pixels.

## What's there to find

- **Six islands**, all open from the start: *First Steps*, *Lava Ledge*, *The Maze*, *Two Coins*, *Long Jump* (a side-scroller with gravity) and *Your Island*, which you build yourself. Each has three stars.
- **Three buttons:** *Try* watches one go, *Practise* runs 100 quick ones, *Go solo* follows what Pip has learned with no guessing.
- **Ten field notes** that turn up when you notice something: what a reward is, why Pip explores, Q-values, foresight (γ), Q-learning vs SARSA, and how this grows into a deep Q-network.
- **Tap any tile** to see the four Q-values behind it and the last update written out with real numbers.
- **Build** walls, lava, coins and flags on any island and see whether Pip copes. *Copy link* puts your island in the URL.
- **Dials** for Q-learning or SARSA, γ, ε and α, and a **Progress** chart of the reward per try.

Your stars, notes and own island are saved in your browser. Nothing is sent anywhere.

## How it works

| File | What it does |
|---|---|
| [`js/env.js`](js/env.js) | The grid world. Deterministic rules: −0.1 per move, +2 per coin, +10 at the goal, −10 for lava or a pit. Top-down mode has four moves; side-scroller mode has walk left/right and jump left/right (rise 2, drift 3, then fall). |
| [`js/agent.js`](js/agent.js) | The learner: a `Float32Array` Q-table, ε-greedy action choice with random tie-breaks, and the Q-learning / SARSA update. `Trainer` runs episodes and decays ε. |
| [`js/iso.js`](js/iso.js), [`js/side.js`](js/side.js) | The two ways to draw an island: from above with hills, and from the side. |
| [`js/art.js`](js/art.js) | Pip, coins, flags and the colours of the ground. |
| [`js/map.js`](js/map.js) | The map of islands. |
| [`js/levels.js`](js/levels.js) | The islands, their quests and the field notes. |
| [`js/chart.js`](js/chart.js) | The reward chart, no chart library. |
| [`js/app.js`](js/app.js) | The game around it: quests, notes, building, the drawer and the main loop. |

Some details that matter:

- **The state is the cell plus which coins are already taken.** Otherwise "the coin is still here" and "I already took it" would look the same to the agent, and it could not learn a coin detour. Up to 6 coins, so the table stays small.
- **Timeouts are not deaths.** When an episode is cut off at the step limit, the update still looks ahead (bootstrapping), because the world did not really end. Only the goal, lava and pits are terminal.
- **Zero-initialised Q-values plus a step penalty** means untried moves look better than tried ones, so even a greedy agent explores systematically. Try ε = 0 and see.
- **Lava Ledge** shows the classic difference: with ε = 0.1, Q-learning learns the shortest path along the lava (and still falls in sometimes while exploring), while SARSA learns a safer path one row up.

All 18 stars have been earned in a real playthrough. Learning is random, so a quest that asks for the very best route sometimes takes a few rounds of practice.

## Run it locally

It is plain HTML, CSS and JavaScript (ES modules), with no build step and no dependencies. Modules need to be served over HTTP, so use any static server:

```bash
cd rl-playground
python -m http.server 8000
# open http://localhost:8000
```

The live site is served by GitHub Pages from `main`; the `.nojekyll` file tells Pages to serve the files as they are.

## Keyboard

`T` try · `P` practise · `S` go solo · `Esc` close a panel. On the island, the arrow keys move a cursor and `Enter` looks at a tile, or builds on it when a piece is picked. Animations are cut back when `prefers-reduced-motion` is set.

## License

[MIT](LICENSE)
