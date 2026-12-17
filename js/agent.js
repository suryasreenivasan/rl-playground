// Tabular Q-learning and SARSA. The whole "brain" is one table:
// Q[state][action] = how much total future reward the agent expects
// if it takes that action in that state and plays well afterwards.

export class TabularAgent {
  constructor(nStates, nActions, params = {}) {
    this.nStates = nStates;
    this.nActions = nActions;
    this.alpha = params.alpha ?? 0.5;     // learning rate
    this.gamma = params.gamma ?? 0.95;    // discount
    this.epsilon = params.epsilon ?? 1;   // exploration rate
    this.algo = params.algo ?? 'q';       // 'q' (off-policy) or 'sarsa' (on-policy)
    this.reset();
  }

  reset() {
    this.Q = new Float32Array(this.nStates * this.nActions);
    this.visits = new Uint32Array(this.nStates);
  }

  q(s, a) { return this.Q[s * this.nActions + a]; }

  maxQ(s) {
    let m = -Infinity;
    for (let a = 0; a < this.nActions; a++) m = Math.max(m, this.q(s, a));
    return m;
  }

  // Best action, breaking ties at random so an untrained agent does not
  // always walk the same way.
  greedy(s) {
    let best = -Infinity, choices = [];
    for (let a = 0; a < this.nActions; a++) {
      const v = this.q(s, a);
      if (v > best + 1e-9) { best = v; choices = [a]; }
      else if (Math.abs(v - best) <= 1e-9) choices.push(a);
    }
    return choices[(Math.random() * choices.length) | 0];
  }

  // ε-greedy: with probability ε try something random (explore),
  // otherwise do what currently looks best (exploit).
  act(s, explore = true) {
    if (explore && Math.random() < this.epsilon) {
      return { a: (Math.random() * this.nActions) | 0, explored: true };
    }
    return { a: this.greedy(s), explored: false };
  }

  // One learning step. Returns the numbers so the UI can show the update.
  update(s, a, r, s2, a2, terminal) {
    const i = s * this.nActions + a;
    const old = this.Q[i];
    let next = 0;
    if (!terminal) next = this.algo === 'sarsa' ? this.q(s2, a2) : this.maxQ(s2);
    const target = r + this.gamma * next;
    const tdError = target - old;
    this.Q[i] = old + this.alpha * tdError;
    this.visits[s]++;
    return { s, a, r, old, next, target, tdError, updated: this.Q[i], terminal };
  }
}

// Runs episodes: ties the world and the agent together and keeps score.
export class Trainer {
  constructor(env, agent) {
    this.env = env;
    this.agent = agent;
    this.epsDecay = 0.99;
    this.epsMin = 0.01;
    this.history = []; // { reward, steps, outcome }
    this.lastUpdate = null;
    this.startEpisode();
  }

  startEpisode() {
    this.s = this.env.reset();
    const { a, explored } = this.agent.act(this.s);
    this.a = a;
    this.explored = explored;
    this.epReward = 0;
    this.epSteps = 0;
    this.trail = [{ x: this.env.x, y: this.env.y }];
  }

  // One step of experience + one Q update. Returns what happened.
  step() {
    const { env, agent } = this;
    const s = this.s, a = this.a, explored = this.explored;
    const res = env.step(a);
    let next = { a: 0, explored: false };
    if (!res.terminal) next = agent.act(res.state);
    this.lastUpdate = agent.update(s, a, res.reward, res.state, next.a, res.terminal);
    this.epReward += res.reward;
    this.epSteps++;
    for (const p of res.path.slice(1)) this.trail.push(p);
    if (this.trail.length > 40) this.trail.splice(0, this.trail.length - 40);

    const info = { ...res, action: a, explored, episodeEnded: env.done };
    if (env.done) {
      const ep = { reward: this.epReward, steps: this.epSteps, outcome: res.outcome };
      this.history.push(ep);
      info.episode = ep;
      agent.epsilon = Math.max(this.epsMin, agent.epsilon * this.epsDecay);
      this.startEpisode();
    } else {
      this.s = res.state;
      this.a = next.a;
      this.explored = next.explored;
    }
    return info;
  }

  // Train without drawing; stops after `episodes` episodes or `budgetMs`.
  run(episodes, budgetMs = Infinity) {
    const t0 = performance.now();
    let done = 0;
    while (done < episodes) {
      if (this.step().episodeEnded) done++;
      if ((this.epSteps & 63) === 0 && performance.now() - t0 > budgetMs) break;
    }
    return done;
  }

  successRate(n = 50) {
    const recent = this.history.slice(-n);
    if (!recent.length) return 0;
    return recent.filter((e) => e.outcome === 'goal').length / recent.length;
  }
}
