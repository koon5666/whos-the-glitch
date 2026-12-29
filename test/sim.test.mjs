// Headless check of the game rules + bots: plays many full games with bots only.
// Run: node test/sim.test.mjs [games] [difficulty]
import { Game } from '../js/game.js';
import { GameMap } from '../js/map.js';

const N = +(process.argv[2] || 120);
const only = process.argv[3];
const map = new GameMap();
const DT = 1 / 30, MAX_T = 20 * 60;
const fail = [];
const summary = {};

function play(opts) {
  const g = new Game(opts, map);
  const idle = new Map(), maxIdle = new Map();
  let t = 0, events = [], ejectWrong = 0, ejectRight = 0;
  while (g.phase !== 'over' && t < MAX_T) {
    g.update(DT); t += DT;
    for (const e of g.drainEvents()) {
      events.push(e.type);
      if (e.type === 'eject' && e.id !== null) (e.wasGlitch ? ejectRight++ : ejectWrong++);
    }
    if (g.phase === 'play') {
      for (const a of g.agents) {
        if (!a.alive && !a.brain) continue;
        // walls: nobody (except free-floating human ghosts) may sit inside a wall
        if (!(a.human && !a.alive) && !map.circleFree(a.x, a.z, 0.3)) fail.push(`seed ${opts.seed}: ${a.name} inside a wall at ${a.x.toFixed(2)},${a.z.toFixed(2)}`);
        const still = a.speed < 0.05 && !a.busy && !a.inTube;
        const v = still ? (idle.get(a.id) || 0) + DT : 0;
        idle.set(a.id, v);
        maxIdle.set(a.id, Math.max(maxIdle.get(a.id) || 0, v));
      }
    } else idle.clear();
  }
  const p = g.taskProgress();
  if (p.done > p.total) fail.push(`seed ${opts.seed}: tasks ${p.done}/${p.total}`);
  if (g.phase !== 'over') fail.push(`seed ${opts.seed}: game did not end in ${MAX_T}s`);
  const worstIdle = Math.max(...maxIdle.values());
  if (worstIdle > 25) fail.push(`seed ${opts.seed} (${opts.difficulty}): a bot stood still ${worstIdle.toFixed(1)}s`);
  return { g, t, ejectRight, ejectWrong, worstIdle, events };
}

const diffs = only ? [only] : ['easy', 'normal', 'hard'];
const t0 = Date.now();
for (const difficulty of diffs) {
  const s = summary[difficulty] = { games: 0, good: 0, glitch: 0, solo: 0, reasons: {}, len: 0, meetings: 0, freezes: 0, right: 0, wrong: 0, sab: 0, shield: 0, idle: 0 };
  for (let i = 0; i < N; i++) {
    const glitches = i % 3 === 2 ? 2 : 1;
    const bots = 5 + (i % 6); // 6..11 robots in total with the bot "human"
    const opts = { seed: 1000 + i * 7919, difficulty, glitches, bots, human: i % 2 ? { name: 'Kid', color: 'Red', hat: 'crown' } : null, humanIsBot: true, myRole: ['random', 'glitch', 'detective', 'mechanic'][i % 4] };
    const r = play(opts);
    s.games++; s[r.g.winner?.team || 'none'] = (s[r.g.winner?.team] || 0) + 1;
    s.reasons[r.g.winner?.reason] = (s.reasons[r.g.winner?.reason] || 0) + 1;
    s.len += r.t; s.meetings += r.g.stats.meetings; s.freezes += r.g.stats.freezes; s.sab += r.g.stats.sabotages; s.shield += r.g.stats.shieldSaves;
    s.right += r.ejectRight; s.wrong += r.ejectWrong; s.idle = Math.max(s.idle, r.worstIdle);
  }
  console.log(`\n== ${difficulty}: ${s.games} games`);
  console.log(`wins  good ${s.good}  glitch ${s.glitch}  prankster ${s.solo || 0}`);
  console.log('reasons', s.reasons);
  console.log(`avg length ${(s.len / s.games / 60).toFixed(1)} min, meetings ${(s.meetings / s.games).toFixed(1)}, freezes ${(s.freezes / s.games).toFixed(1)}, sabotages ${(s.sab / s.games).toFixed(1)}, shield saves ${s.shield}`);
  console.log(`votes out: glitch ${s.right}, wrong robot ${s.wrong}; longest standing still ${s.idle.toFixed(1)}s`);
}
console.log(`\n${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (fail.length) { console.log('\nFAIL', fail.length); console.log([...new Set(fail)].slice(0, 20).join('\n')); process.exit(1); }
console.log('SIM PASS');
