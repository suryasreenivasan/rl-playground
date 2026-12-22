# RL Playground

**Watch an agent learn by trial and error, live in your browser.**

[![RL Playground in 24 seconds: the agent wanders, the values spread, it heads straight for the goal, then re-learns a world you draw](docs/trailer-preview.webp)](https://suryasreenivasan.github.io/#trailer-rl-playground)

**[▶ Watch the trailer with sound](https://suryasreenivasan.github.io/#trailer-rl-playground)** (24 seconds)

*Real runs of the real app.* **[Try it live](https://suryasreenivasan.github.io/rl-playground/)**

Draw a world with walls, lava, coins and a goal, then watch a tabular Q-learning agent go from bumping around at random to finding the best route. The values it learns show up as a heatmap, its favourite move in each cell as an arrow, and its progress as a reward-per-episode chart.

![The agent learning the mini side-scroller level: it explores, the values spread back from the flag, then a test run jumps the pits and reaches the flag](docs/demo.gif)

![The full app: grid world, controls, reward chart and the live Q-learning update](docs/screenshot.jpg)

This is the small, see-through companion to [**mario-dqn**](https://github.com/suryasreenivasan/mario-dqn), where the same idea, with a neural network in place of the table, learns Super Mario Bros 1-1 from raw pixels.

**Live demo:** `https://suryasreenivasan.github.io/rl-playground/` (once GitHub Pages is on, see below)

## What you can do

- **Pick a world:** *First steps*, *Cliff edge*, *Maze*, *Coin detour*, a gravity-based *Mini side-scroller* (walk, jump, two pits, a pipe and a flag), or a *Blank canvas*.
- **Edit it:** choose a tool (wall, lava, coin, goal, start, erase) and click or drag on the grid. It works with touch and keyboard too (arrow keys move a cursor, Enter paints). The agent keeps what it has learned, so you can move a wall and watch it adapt.
- **Train it:** step one move at a time, play at 1 to 1000 steps per second, train 500 episodes in a blink, or do a **test run** that follows the learned policy with no random moves.
- **Tune it:** Q-learning or SARSA, learning rate α, discount γ, exploration ε and ε decay.
- **See inside it:**
  - value heatmap (blue = expects reward, red = expects trouble) and best-move arrows
  - a **cell inspector** with the four Q-values of any cell
  - the **last update written out with real numbers**: `Q(s,a) ← Q + α · [r + γ · max Q(s′) − Q]`
  - a reward-per-episode chart with a moving average and hover readout
- **Share it:** "Copy link to this world" puts your map in the URL.

A side panel explains each idea in plain language: reward, exploration vs exploitation, Q-values, α and γ, Q-learning vs SARSA, and how this grows into a deep Q-network.

## How it works

| File | What it does |
|---|---|
| [`js/env.js`](js/env.js) | The grid world. Deterministic rules: −0.1 per move, +2 per coin, +10 at the goal, −10 for lava or a pit. Top-down mode has four moves; side-scroller mode has walk left/right and jump left/right (rise 2, drift 3, then fall). |
| [`js/agent.js`](js/agent.js) | The learner: a `Float32Array` Q-table, ε-greedy action choice with random tie-breaks, and the Q-learning / SARSA update. `Trainer` runs episodes and decays ε. |
| [`js/render.js`](js/render.js) | Canvas drawing: tiles, heatmap, arrows, the agent with smooth movement, trail and particles. |
| [`js/chart.js`](js/chart.js) | The reward chart, no chart library. |
| [`js/app.js`](js/app.js) | UI wiring: presets, editing, playback loop, sliders, keyboard shortcuts. |

Some details that matter:

- **The state is the cell plus which coins are already taken.** Otherwise "the coin is still here" and "I already took it" would look the same to the agent, and it could not learn a coin detour. Up to 6 coins, so the table stays small.
- **Timeouts are not deaths.** When an episode is cut off at the step limit, the update still looks ahead (bootstrapping), because the world did not really end. Only the goal, lava and pits are terminal.
- **Zero-initialised Q-values plus a step penalty** means untried moves look better than tried ones, so even a greedy agent explores systematically. Try ε = 0 and see.
- **Cliff edge** shows the classic difference: with ε = 0.1, Q-learning learns the shortest path along the lava (and still falls in sometimes while exploring), while SARSA learns a safer path one row up.

Every preset is solvable, and each one is learned in a few hundred episodes. Checked in the browser: after one 500-episode training run, the greedy policy reaches the goal on all six presets, with both Q-learning and SARSA.

## Run it locally

It is plain HTML, CSS and JavaScript (ES modules), with no build step and no dependencies. Modules need to be served over HTTP, so use any static server:

```bash
cd rl-playground
python -m http.server 8000
# open http://localhost:8000
```

## Deploy to GitHub Pages

1. Create an empty public repo named `rl-playground` on GitHub.
2. Push this folder:
   ```bash
   git remote add origin https://github.com/suryasreenivasan/rl-playground.git
   git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, pick `main` and `/ (root)`, then **Save**.
4. After a minute the site is live at `https://suryasreenivasan.github.io/rl-playground/`.

The `.nojekyll` file tells Pages to serve the files as they are.

## Keyboard shortcuts

`Space` play/pause · `N` step · `F` train 500 episodes · `T` test run · `R` reset agent. On the grid, the arrow keys move the cursor and `Enter` uses the selected tool.

## Accessibility

Real buttons, radio groups and sliders with labels; a visible focus ring; the grid can be edited and inspected from the keyboard; results are announced to screen readers; the colours meet contrast in light and dark mode; animations stop when `prefers-reduced-motion` is set.

## License

[MIT](LICENSE)
