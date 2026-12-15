// The bot's brain (same idea as the engine game's code/core/bot.hpp): it decides only at
// junctions, never stops, never turns back. At each junction it values each exit by the coins
// still out along the next few legs (nearer coins count more) and coins you are clearly closer
// to count less. With nothing in sight it heads for the nearest coin still out.
import { Exit, Track } from './track';
import { Rider } from './rider';

export interface BotTuning {
  lookAheadLegs: number;
  falloff: number; // Metres: weight e^(-d / falloff).
  yourCoinsWeight: number; // Weight of coins you are clearly closer to.
  mistakes: number; // Chance (0..1) of taking a random exit at a junction.
}

export class BotBrain {
  private decidedFor = '';
  private decision: Exit | null = null;

  constructor(private track: Track, private tuning: BotTuning) {}

  reset(): void {
    this.decidedFor = '';
    this.decision = null;
  }

  /** Called every frame by the bot's rider; decides once per junction, a few metres before it. */
  choose(bot: Rider, alive: boolean[], player: Rider | null): Exit | null {
    const [node, arrival] = bot.ahead();
    const key = bot.mode === 'parked' ? `p${node}` : bot.mode === 'turn' ? '' : `${bot.edge}:${bot.dir}:${node}`;
    if (!key) return null;
    if (key === this.decidedFor) return this.decision;
    if (bot.mode === 'edge') {
      const L = this.track.edges[bot.edge].length;
      if (bot.t < L - this.track.radiusOn(bot.edge) - 6) return null; // Decide late: fresher info.
    }
    this.decidedFor = key;
    this.decision = this.best(node, arrival, alive, player);
    return this.decision;
  }

  best(node: number, arrival: number, alive: boolean[], player: Rider | null): Exit | null {
    const exits = this.track.exits(node, arrival);
    if (exits.length === 0) return null;
    if (Math.random() < this.tuning.mistakes) return exits[Math.floor(Math.random() * exits.length)];
    let best: Exit | null = null;
    let bestValue = -Infinity;
    for (const ex of exits) {
      const v = this.blocked(ex, player) ? -1 : this.legValue(ex.edge, ex.dir, 0, alive, player) + this.onward(ex.edge, ex.dir, 1, this.track.edges[ex.edge].length, alive, player);
      if (v > bestValue) {
        bestValue = v;
        best = ex;
      }
    }
    if (bestValue > 1e-4 || !best) return best;
    return this.towardNearestCoin(node, arrival, alive) ?? best;
  }

  /** Coins along an edge ridden in `dir`, starting `start` metres away. */
  private legValue(e: number, dir: 1 | -1, start: number, alive: boolean[], player: Rider | null): number {
    const edge = this.track.edges[e];
    let v = 0;
    for (const c of edge.coins) {
      if (!alive[c]) continue;
      const coin = this.track.coins[c];
      const d = start + (dir > 0 ? coin.t : edge.length - coin.t);
      let w = Math.exp(-d / this.tuning.falloff);
      if (player && player.pos.distanceTo(coin.pos) < d * 0.6) w *= this.tuning.yourCoinsWeight;
      v += w;
    }
    return v;
  }

  private onward(e: number, dir: 1 | -1, depth: number, dist: number, alive: boolean[], player: Rider | null): number {
    if (depth >= this.tuning.lookAheadLegs) return 0;
    const [n, p] = this.track.endOf(e, dir);
    let best = 0;
    for (const ex of this.track.exits(n, p)) {
      const v = this.legValue(ex.edge, ex.dir, dist, alive, player) + this.onward(ex.edge, ex.dir, depth + 1, dist + this.track.edges[ex.edge].length, alive, player);
      if (v > best) best = v;
    }
    return best;
  }

  /** You stand still on this leg (or parked at its end): driving in would only bounce. */
  private blocked(ex: Exit, player: Rider | null): boolean {
    if (!player || Math.abs(player.speed) > 1) return false;
    if (player.mode === 'edge' && player.edge === ex.edge) return true;
    if (player.mode === 'parked') {
      const [n] = this.track.endOf(ex.edge, ex.dir);
      return player.node === n;
    }
    return false;
  }

  /** Dijkstra to the nearest live coin; the first exit of that path. */
  private towardNearestCoin(node: number, arrival: number, alive: boolean[]): Exit | null {
    const tr = this.track;
    const seen = new Set<string>();
    const queue: { d: number; e: number; dir: 1 | -1; first: Exit }[] = tr
      .exits(node, arrival)
      .map((ex) => ({ d: 0, e: ex.edge, dir: ex.dir, first: ex }));
    while (queue.length) {
      queue.sort((a, b) => a.d - b.d);
      const q = queue.shift()!;
      const k = `${q.e}:${q.dir}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const edge = tr.edges[q.e];
      if (edge.coins.some((c) => alive[c])) return q.first;
      const [n, p] = tr.endOf(q.e, q.dir);
      for (const ex of tr.exits(n, p)) queue.push({ d: q.d + edge.length, e: ex.edge, dir: ex.dir, first: q.first });
    }
    return null;
  }
}

/** The menu's invisible roamer: random exits (mostly straight on), one choice per junction. */
export class Roamer {
  private key = '';
  private choice: Exit | null = null;
  constructor(private track: Track) {}
  choose(r: Rider): Exit | null {
    const [n, p] = r.ahead();
    const key = `${r.mode === 'parked' ? 'p' : r.edge}:${r.dir}:${n}`;
    if (r.mode === 'turn') return null;
    if (key === this.key) return this.choice;
    this.key = key;
    const exits = this.track.exits(n, p);
    const h = r.headingInto();
    const straight = exits.find((e) => this.track.classify(h, e.out) === 'straight');
    this.choice = straight && Math.random() < 0.55 ? straight : exits[Math.floor(Math.random() * exits.length)] ?? null;
    return this.choice;
  }
}
