// Bot brains. A bot only steers through agent.input and calls the same Game
// actions a human player uses, so later a network player can replace any bot.

import { dist, clamp } from './util.js';
import { BELL, FIX_FOR } from './map.js';
import { FREEZE_RANGE, REPORT_RANGE, POWER_RANGE, USE_RANGE, TUBE_RANGE, BELL_RANGE } from './constants.js';

// Spots next to the meeting table where a bot can reach the bell.
const BELL_SPOTS = [{ x: BELL.x, z: BELL.z - 2.7 }, { x: BELL.x, z: BELL.z + 2.7 }, { x: BELL.x - 2.7, z: BELL.z }, { x: BELL.x + 2.7, z: BELL.z }];
const FRAME_CHANCE = { easy: 0.25, normal: 0.5, hard: 0.8 };

export class Brain {
  constructor(game, agent, rng) {
    this.g = game; this.a = agent; this.rng = rng;
    this.sus = {}; this.claims = {}; this.known = {};
    for (const b of game.agents) this.sus[b.id] = 0;
    if (agent.team === 'glitch') for (const b of game.agents) if (b.team === 'glitch') this.known[b.id] = 'glitch';
    this.think = rng.range(0, 0.3);
    this.bellUsed = false;
    this.ignoredBodies = new Set();
    this.lastRoomName = 'Meeting Hall';
    this.resetRound();
  }

  resetRound() {
    const a = this.a;
    this.goal = null; this.path = null; this.pi = 0; this.pauseT = 0; this.taskT = 0;
    this.stuckT = 0; this.lastX = a.x; this.lastZ = a.z; this.repathT = 0; this.failCount = 0;
    this.seen = {}; this.trail = []; this.lastLog = {}; this.together = {};
    this.sawFreeze = []; this.sawTube = []; this.sawBlock = []; this.newScans = [];
    this.huntCool = 0; this.allowWitness = 0; this.sloppyNow = false; this.sloppyT = 0;
    this.tubeT = 0; this.tubeStage = 0; this.tubeDest = null; this.tubeWait = 0;
    this.powerCool = 0; this.shielded = null; this.replied = 0;
    this.spareHuman = this.rng.chance(this.g.cfg.avoidHuman);
    this.ignoreHumanWitness = this.rng.chance(this.g.cfg.humanWitnessIgnore);
  }

  onRoundStart() {
    for (const id in this.sus) {
      if (this.known[id]) continue;
      this.sus[id] *= 0.6;
    }
    this.resetRound();
  }

  // ---------------- per frame ----------------
  update(dt) {
    const a = this.a, g = this.g;
    if (g.phase !== 'play') { a.input.x = a.input.z = 0; return; }
    if (this.huntCool > 0) this.huntCool -= dt;
    if (a.inTube) {
      a.input.x = a.input.z = 0;
      this.tubeT -= dt;
      if (this.tubeT <= 0) this.tubeStep();
      return;
    }
    if (a.busy) {
      a.input.x = a.input.z = 0;
      this.taskT -= dt;
      if (this.taskT <= 0) { g.finishBusy(a.id); this.goal = null; this.path = null; }
    }
    this.think -= dt;
    if (this.think <= 0) {
      this.think = 0.18 + this.rng.range(0, 0.08);
      this.perceive(0.22);
      if (!a.busy && !a.inTube) this.decide();
      if (g.phase !== 'play') return;
    }
    if (!a.busy && !a.inTube) this.steer(dt);
  }

  setGoal(goal) {
    this.goal = goal; this.path = null; this.pi = 0;
    this.repathT = 0; this.stuckT = 0; this.failCount = 0; this.pauseT = 0;
    this.lastX = this.a.x; this.lastZ = this.a.z;
  }
  arrived() {
    if (!this.goal) return true;
    if (dist(this.a.x, this.a.z, this.goal.x, this.goal.z) < 0.5) return true;
    return !!(this.path && this.pi >= this.path.length);
  }

  steer(dt) {
    const a = this.a, g = this.g;
    if (this.pauseT > 0) { this.pauseT -= dt; a.input.x = a.input.z = 0; return; }
    const goal = this.goal;
    if (!goal) { a.input.x = a.input.z = 0; return; }
    if (goal.follow != null) {
      this.repathT -= dt;
      const t = g.agents[goal.follow];
      if (this.repathT <= 0 && g.canSeeAgent(a, t)) {
        goal.x = t.x; goal.z = t.z;
        this.path = g.map.findPath(a.x, a.z, goal.x, goal.z) || []; this.pi = 0;
        this.repathT = 0.35;
      }
    }
    if (!this.path) { this.path = g.map.findPath(a.x, a.z, goal.x, goal.z) || []; this.pi = 0; }
    const P = this.path;
    while (this.pi < P.length) {
      const w = P[this.pi], last = this.pi === P.length - 1;
      if (dist(a.x, a.z, w.x, w.z) < (last ? 0.15 : 0.4)) this.pi++; else break;
    }
    if (this.pi >= P.length) { a.input.x = a.input.z = 0; return; }
    const w = P[this.pi];
    const dx = w.x - a.x, dz = w.z - a.z, d = Math.hypot(dx, dz) || 1e-6;
    const s = this.pi === P.length - 1 && d < 0.6 ? Math.max(0.25, d / 0.6) : 1;
    a.input.x = (dx / d) * s; a.input.z = (dz / d) * s;
    // stuck? (something pushed us off the path) -> re-plan, then give up on the goal
    this.stuckT += dt;
    if (this.stuckT >= 1) {
      if (dist(a.x, a.z, this.lastX, this.lastZ) < 0.3) {
        this.path = g.map.findPath(a.x, a.z, goal.x, goal.z) || []; this.pi = 0;
        if (++this.failCount > 3) { this.goal = null; this.path = null; this.failCount = 0; }
      } else this.failCount = 0;
      this.stuckT = 0; this.lastX = a.x; this.lastZ = a.z;
    }
  }

  // ---------------- senses ----------------
  perceive(dt) {
    const a = this.a, g = this.g, now = g.time;
    if (!a.alive) return;
    const here = g.map.roomAt(a.x, a.z);
    if (here.id !== 'hallway') this.lastRoomName = here.name;
    for (const b of g.agents) {
      if (b === a || !b.alive || !g.canSeeAgent(a, b)) continue;
      const room = g.roomName(b.x, b.z);
      this.seen[b.id] = { t: now, x: b.x, z: b.z, room };
      if (dist(a.x, a.z, b.x, b.z) < 6) this.together[b.id] = (this.together[b.id] || 0) + dt;
      if (!(now - (this.lastLog[b.id] ?? -99) < 3)) {
        this.lastLog[b.id] = now;
        this.trail.push({ t: now, id: b.id, room });
        if (this.trail.length > 150) this.trail.shift();
      }
    }
    if (a.team === 'glitch' || (this.goal && this.goal.type === 'report')) return;
    for (const body of g.bodies) {
      if (this.ignoredBodies.has(body.id)) continue;
      if (dist(a.x, a.z, body.x, body.z) > g.vision(a) || !g.map.los(a.x, a.z, body.x, body.z)) continue;
      if (a.role === 'prankster' && this.rng.chance(0.4)) { this.ignoredBodies.add(body.id); continue; }
      if (a.busy) g.cancelBusy(a.id);
      this.setGoal({ type: 'report', body: body.id, x: body.x, z: body.z, at: now + this.rng.range(0.3, 1.0) });
      break;
    }
  }

  onSawFreeze(killer, victim) {
    const a = this.a, g = this.g;
    if (a.team === 'glitch' || !a.alive) return;
    this.sus[killer] = 100;
    const v = g.agents[victim];
    this.sawFreeze.push({ killer, victim, room: g.roomName(v.x, v.z) });
    if (a.busy) g.cancelBusy(a.id);
    this.setGoal({ type: 'report', body: victim, x: v.x, z: v.z, at: g.time + this.rng.range(0.4, 1.0) });
  }
  onSawTube(who) {
    const a = this.a, g = this.g;
    if (a.team === 'glitch' || !a.alive) return;
    const w = g.agents[who];
    this.addSus(who, this.claims[who] === 'mechanic' ? 8 : 55);
    if (!this.sawTube.some(t => t.who === who)) this.sawTube.push({ who, room: g.roomName(w.x, w.z) });
  }
  onSawShieldBlock(killer, victim) {
    if (this.a.team === 'glitch') return;
    this.sus[killer] = 100;
    this.sawBlock.push({ killer, victim });
  }

  // ---------------- decisions ----------------
  decide() {
    const a = this.a;
    if (!a.alive) return this.decideGhost();
    if (a.team === 'glitch') return this.decideGlitch();
    return this.decideGood();
  }

  decideGhost() {
    const a = this.a, g = this.g;
    if (a.team === 'good' && this.decideTask()) return;
    if (a.team === 'glitch' && g.canSabotage(a) && this.rng.chance(g.cfg.sabotageRate)) g.sabotageStart(a.id, this.rng.chance(0.5) ? 'lights' : 'overheat');
    this.decideWander();
  }

  decideGood() {
    const a = this.a, g = this.g, now = g.time;
    // 1. report a frozen robot
    if (this.goal && this.goal.type === 'report') {
      const body = g.bodies.find(b => b.id === this.goal.body);
      if (!body) this.goal = null;
      else {
        if (now >= this.goal.at && dist(a.x, a.z, body.x, body.z) <= REPORT_RANGE - 0.2 && g.reportable(a)) g.report(a.id);
        return;
      }
    }
    // 2. sabotage duty
    const fixSt = g.sabotage ? g.map.stationById[FIX_FOR[g.sabotage.type]] : null;
    if (fixSt && a.role !== 'prankster' && this.isFixer(fixSt)) {
      if (!this.goal || this.goal.type !== 'fix') this.setGoal({ type: 'fix', x: fixSt.x, z: fixSt.z });
      if (dist(a.x, a.z, fixSt.x, fixSt.z) <= USE_RANGE - 0.3 && g.beginUse(a.id, 'fix')) {
        this.taskT = this.rng.range(2.5, 4); this.goal = null;
      }
      return;
    }
    if (this.goal && this.goal.type === 'fix') this.goal = null;
    // 3. ring the bell when sure about someone
    if (this.goal && this.goal.type === 'bell') {
      if (g.canRing(a)) { g.ringBell(a.id); return; }
      if (dist(a.x, a.z, BELL.x, BELL.z) <= BELL_RANGE || this.arrived()) this.goal = null; else return;
    }
    if (!this.bellUsed && a.bellUses > 0 && g.meetingCd <= 0 && !(g.sabotage && g.sabotage.type === 'overheat') && a.role !== 'prankster') {
      const ts = this.topSuspect();
      if (ts && ts.score >= 70) {
        this.bellUsed = true;
        let spot = BELL_SPOTS[0];
        for (const s of BELL_SPOTS) if (dist(a.x, a.z, s.x, s.z) < dist(a.x, a.z, spot.x, spot.z)) spot = s;
        this.setGoal({ type: 'bell', x: spot.x, z: spot.z });
        return;
      }
    }
    // 4. role powers
    if (this.decidePower()) return;
    // 5. tasks, then wander
    if (a.role === 'prankster') return this.decideFake();
    if (this.decideTask()) return;
    this.decideWander();
  }

  isFixer(st) {
    const g = this.g, n = g.sabotage.type === 'overheat' ? 2 : 1;
    const keep = this.goal && this.goal.type === 'fix' ? 1 : 0;
    const cands = g.agents.filter(b => b.alive && b.brain && b.team === 'good' && b.role !== 'prankster');
    cands.sort((p, q) => dist(p.x, p.z, st.x, st.z) - dist(q.x, q.z, st.x, st.z));
    return cands.slice(0, n + keep).includes(this.a);
  }

  topSuspect() {
    let best = null;
    for (const b of this.g.agents) {
      if (b === this.a || !b.alive || this.known[b.id] === 'good') continue;
      if (this.a.team === 'glitch' && b.team === 'glitch') continue;
      const s = this.sus[b.id] + (this.known[b.id] === 'glitch' ? 100 : 0);
      if (!best || s > best.score) best = { id: b.id, score: s };
    }
    return best;
  }

  decidePower() {
    const a = this.a, g = this.g;
    if (a.powerUsed || (a.role !== 'detective' && a.role !== 'guardian') || g.roundTime < 6) return false;
    if (this.goal && this.goal.type === 'power') {
      const t = g.agents[this.goal.target];
      const lost = !g.canSeeAgent(a, t) && g.time - (this.seen[t.id]?.t ?? 0) > 2;
      if (!t.alive || t.inTube || g.time - this.goal.since > 10 || lost) { this.goal = null; this.powerCool = g.time + 5; return false; }
      if (dist(a.x, a.z, t.x, t.z) <= POWER_RANGE - 0.4 && g.canSeeAgent(a, t)) {
        if (a.role === 'detective') {
          const r = g.scan(a.id, t.id);
          if (r) {
            this.known[t.id] = r;
            this.newScans.push({ id: t.id, result: r });
            this.sus[t.id] = r === 'glitch' ? 100 : -50;
          }
        } else if (g.shield(a.id, t.id)) this.shielded = t.id;
        this.goal = null;
        return false;
      }
      return true;
    }
    if (g.time < this.powerCool) return false;
    const cands = this.rng.shuffle(g.agents.filter(b => b !== a && b.alive && !b.inTube && g.canSeeAgent(a, b)
      && dist(a.x, a.z, b.x, b.z) < 8 && !(a.role === 'detective' && a.scans[b.id])));
    if (!cands.length) return false;
    let t = cands[0];
    if (a.role === 'detective') for (const b of cands) if (this.sus[b.id] > this.sus[t.id]) t = b;
    this.setGoal({ type: 'power', target: t.id, x: t.x, z: t.z, follow: t.id, since: g.time });
    return true;
  }

  decideTask() {
    const a = this.a, g = this.g;
    if (a.team !== 'good') return false;
    const todo = a.tasks.filter(t => !t.done);
    if (!todo.length) return false;
    if (this.goal && this.goal.type === 'task') {
      const st = g.map.stationById[this.goal.id];
      if (!todo.some(t => t.id === this.goal.id)) this.goal = null;
      else if (dist(a.x, a.z, st.x, st.z) <= 0.6) {
        if (g.beginUse(a.id, 'task')) { this.taskT = this.rng.range(...g.cfg.botTaskTime); this.goal = null; this.path = null; return true; }
        this.goal = null;
      } else if (this.arrived()) this.goal = null; // path ended somewhere else: plan again
      else return true;
    }
    let best = null, bd = Infinity;
    for (const t of todo) {
      const st = g.map.stationById[t.id], d = dist(a.x, a.z, st.x, st.z);
      if (d < bd) { bd = d; best = st; }
    }
    this.setGoal({ type: 'task', id: best.id, x: best.x, z: best.z });
    return true;
  }

  decideFake() {
    const a = this.a, g = this.g;
    if (this.goal && this.goal.type === 'fake') {
      if (this.pauseT > 0) return;
      if (this.goal.waited) this.goal = null;
      else if (this.arrived()) { this.pauseT = this.rng.range(3, 6); this.goal.waited = true; return; }
      else return;
    }
    const mine = a.tasks.map(t => g.map.stationById[t.id]).filter(s => s.id !== this.lastFake);
    const all = g.map.stations.filter(s => s.kind === 'task' && s.id !== this.lastFake);
    const st = mine.length && this.rng.chance(0.7) ? this.rng.pick(mine) : this.rng.pick(all);
    this.lastFake = st.id;
    this.setGoal({ type: 'fake', x: st.x, z: st.z, room: st.room });
  }

  decideWander() {
    const a = this.a, g = this.g;
    if (this.goal && this.goal.type === 'wander') {
      if (this.pauseT > 0) return;
      if (this.goal.waited) this.goal = null;
      else if (this.arrived()) { this.pauseT = this.rng.range(1.5, 5); this.goal.waited = true; return; }
      else return;
    }
    const rooms = g.map.rooms.filter(r => r.id !== a.room);
    const p = g.map.randomPointIn(this.rng.pick(rooms).id, this.rng);
    this.setGoal({ type: 'wander', x: p.x, z: p.z });
  }

  // ---------------- the Glitch ----------------
  decideGlitch() {
    const a = this.a, g = this.g, cfg = g.cfg, now = g.time;
    if (now >= this.sloppyT) { this.sloppyT = now + 4; this.sloppyNow = this.rng.chance(cfg.sloppy); }
    const goal = this.goal;
    if (goal && goal.type === 'selfReport') {
      if (now >= goal.at && !g.report(a.id)) this.goal = null;
      return;
    }
    if (goal && goal.type === 'escape') { if (this.arrived()) this.goal = null; else return; }
    if (goal && goal.type === 'tubeEscape') {
      const t = g.map.tubeById[goal.tube];
      if (dist(a.x, a.z, t.wx, t.wz) <= TUBE_RANGE - 0.2) {
        if (this.witnessCount(null) === 0 && g.enterTube(a.id)) {
          this.tubeDest = this.rng.pick(g.map.tubesLinked(t.id)).id;
          this.tubeT = this.rng.range(0.5, 1); this.tubeStage = 0; this.tubeWait = 0;
          this.goal = null;
          return;
        }
        this.goal = null;
      } else if (this.arrived()) this.goal = null;
      else return;
    }
    if (g.canSabotage(a) && this.rng.chance(cfg.sabotageRate)) g.sabotageStart(a.id, this.rng.chance(0.55) ? 'lights' : 'overheat');

    if (a.freezeCd <= 0) {
      if (this.goal && this.goal.type === 'hunt') { this.continueHunt(); return; }
      if (this.huntCool <= 0) {
        const t = this.pickVictim();
        if (t) {
          this.allowWitness = this.sloppyNow ? 1 : 0;
          this.setGoal({ type: 'hunt', target: t.id, x: t.x, z: t.z, follow: t.id, since: now });
          return;
        }
        if (this.goal && this.goal.type === 'stalk') { this.continueStalk(); return; }
        if (this.rng.chance(cfg.stalk)) {
          const lone = this.loneTarget();
          if (lone) { this.setGoal({ type: 'stalk', target: lone.id, x: lone.x, z: lone.z, since: now, next: now + 2 }); return; }
        }
      }
    } else if (this.goal && (this.goal.type === 'hunt' || this.goal.type === 'stalk')) this.goal = null;
    this.decideFake();
  }

  // The robot with the fewest friends around it (the Glitch "guesses" well).
  loneTarget() {
    const a = this.a, g = this.g;
    let best = null, bn = Infinity;
    for (const b of g.agents) {
      if (b === a || !b.alive || b.team === 'glitch' || b.inTube || (b.human && this.spareHuman)) continue;
      let n = 0;
      for (const c of g.agents) if (c !== b && c !== a && c.alive && c.team !== 'glitch' && dist(b.x, b.z, c.x, c.z) < 7) n++;
      n += this.rng.range(0, 0.9);
      if (n < bn) { bn = n; best = b; }
    }
    return best;
  }
  continueStalk() {
    const g = this.g, goal = this.goal, t = g.agents[goal.target];
    if (!t.alive || t.inTube || g.time - goal.since > 14 || this.arrived()) { this.goal = null; return; }
    if (g.time >= goal.next) { goal.x = t.x; goal.z = t.z; goal.next = g.time + 2; this.path = null; }
  }

  witnessCount(target) {
    const a = this.a, g = this.g;
    let n = 0;
    for (const w of g.agents) {
      if (w === a || w === target || !w.alive || w.team === 'glitch' || w.inTube) continue;
      if (w.human && this.ignoreHumanWitness) continue;
      if (g.canSee(w, a.x, a.z) || (target && g.canSee(w, target.x, target.z))) n++;
    }
    return n;
  }

  pickVictim() {
    const a = this.a, g = this.g;
    const allowed = this.sloppyNow ? 1 : 0;
    let best = null, bd = Infinity;
    for (const b of g.agents) {
      if (b === a || !b.alive || b.team === 'glitch' || b.inTube) continue;
      if (b.human && this.spareHuman) continue;
      if (!g.canSeeAgent(a, b)) continue;
      const d = dist(a.x, a.z, b.x, b.z);
      if (d > 9 || d >= bd) continue;
      if (this.witnessCount(b) > allowed) continue;
      best = b; bd = d;
    }
    return best;
  }

  continueHunt() {
    const a = this.a, g = this.g, t = g.agents[this.goal.target];
    if (!t.alive || t.inTube || g.time - this.goal.since > 8) { this.goal = null; this.huntCool = 2; return; }
    const sees = g.canSeeAgent(a, t);
    if (!sees && g.time - (this.seen[t.id]?.t ?? 0) > 2.5) { this.goal = null; this.huntCool = 1.5; return; }
    if (this.witnessCount(t) > this.allowWitness) { this.goal = null; this.huntCool = 2.5; return; }
    if (sees && dist(a.x, a.z, t.x, t.z) <= FREEZE_RANGE - 0.25) {
      const r = g.freeze(a.id, t.id);
      this.goal = null;
      if (r === 'frozen') this.afterFreeze();
      else this.huntCool = 3;
    }
  }

  afterFreeze() {
    const a = this.a, g = this.g;
    if (this.rng.chance(g.cfg.selfReport)) {
      this.setGoal({ type: 'selfReport', x: a.x, z: a.z, at: g.time + this.rng.range(1.2, 2.5) });
      return;
    }
    let tube = null, td = 7;
    for (const t of g.map.tubes) { const d = dist(a.x, a.z, t.wx, t.wz); if (d < td) { td = d; tube = t; } }
    if (tube && this.witnessCount(null) === 0 && this.rng.chance(0.7)) {
      this.setGoal({ type: 'tubeEscape', tube: tube.id, x: tube.wx, z: tube.wz });
      return;
    }
    const here = g.map.roomAt(a.x, a.z).id;
    const p = g.map.randomPointIn(this.rng.pick(g.map.rooms.filter(r => r.id !== here)).id, this.rng);
    this.setGoal({ type: 'escape', x: p.x, z: p.z });
  }

  tubeStep() {
    const a = this.a, g = this.g;
    if (this.tubeStage === 0) {
      g.moveTube(a.id, this.tubeDest);
      this.tubeStage = 1; this.tubeT = this.rng.range(0.4, 0.8);
    } else {
      if (this.witnessCount(null) > 0 && this.tubeWait < 3) { this.tubeWait += 0.5; this.tubeT = 0.5; return; }
      g.exitTube(a.id);
      this.tubeStage = 0; this.goal = null; this.path = null;
    }
  }

  // ---------------- meetings ----------------
  myRoom() { return this.lastRoomName; }

  meetingStatements(m) {
    const a = this.a, g = this.g, rng = this.rng, out = [];
    this.replied = 0;
    const S = (kind, f = {}) => out.push({ kind, ...f });
    const alive = id => g.agents[id].alive;
    if (a.team === 'glitch') {
      if (m.caller === a.id && m.victim != null) S('found', { victim: m.victim, room: m.room });
      let room = this.goal && this.goal.room ? g.map.roomById[this.goal.room].name : this.lastRoomName;
      if (room === m.room) room = rng.pick(g.map.rooms.filter(r => r.name !== m.room)).name;
      S('where', { room });
      if (rng.chance(FRAME_CHANCE[g.opts.difficulty] ?? 0.5)) {
        const near = m.room ? this.trail.filter(e => e.room === m.room && alive(e.id) && g.agents[e.id].team !== 'glitch' && e.id !== m.victim).pop() : null;
        const cands = g.agents.filter(b => b.alive && b.team !== 'glitch');
        const target = near ? near.id : cands.length ? rng.pick(cands).id : null;
        if (target != null) S('accuse', { target });
      }
    } else if (a.role === 'prankster') {
      if (m.caller === a.id && m.victim != null) S('found', { victim: m.victim, room: m.room });
      S(rng.chance(0.6) ? 'joke' : 'where', { room: this.lastRoomName });
      const others = g.agents.filter(b => b.alive && b !== a);
      if (rng.chance(0.4) && others.length) S('accuse', { target: rng.pick(others).id });
    } else {
      if (m.caller === a.id) {
        if (m.victim != null) S('found', { victim: m.victim, room: m.room });
        else { const ts = this.topSuspect(); if (ts && ts.score >= 40) S('bell', { target: ts.id }); else S('bellNone'); }
      }
      for (const f of this.sawFreeze) if (alive(f.killer)) S('saw', { target: f.killer, victim: f.victim, room: f.room });
      for (const f of this.sawBlock) if (alive(f.killer)) S(f.victim === a.id ? 'shieldSaw' : 'sawAny', { target: f.killer });
      for (const s of this.newScans) if (alive(s.id)) S(s.result === 'glitch' ? 'scanGlitch' : 'scanGood', { target: s.id });
      for (const t of this.sawTube) if (alive(t.who)) S('tube', { target: t.who, room: t.room });
      const strong = out.length > (m.caller === a.id ? 1 : 0);
      if (!strong) {
        if (m.victim != null && m.room) {
          const near = this.trail.filter(e => e.room === m.room && e.id !== m.victim && alive(e.id) && g.time - e.t < 40).pop();
          if (near && rng.chance(0.75)) S('near', { target: near.id, room: m.room });
        }
        if (rng.chance(0.6)) S('where', { room: this.lastRoomName });
        const ts = this.topSuspect();
        if (ts && ts.score >= 40) S('accuse', { target: ts.id });
      }
      let buddy = null, bt = 12;
      for (const id in this.together) if (this.together[id] > bt && alive(+id) && this.sus[id] < 30) { bt = this.together[id]; buddy = +id; }
      if (buddy != null && rng.chance(0.45)) S('vouch', { target: buddy });
      if (a.role === 'guardian' && this.shielded != null && alive(this.shielded) && rng.chance(0.3)) S('shieldTold', { target: this.shielded });
      if (!out.length) S('skip');
    }
    let t = rng.range(1, Math.max(1.5, m.talk * 0.55));
    return out.slice(0, 3).map(msg => { const at = t; t += rng.range(2.2, 4); return { at, msg }; });
  }

  trust(id) {
    if (id === this.a.id) return 1;
    if (this.known[id] === 'glitch') return 0.05;
    if (this.known[id] === 'good' || this.a.team === 'glitch') return 1;
    let t = 1 - Math.max(0, this.sus[id]) / 100;
    if (this.g.agents[id].human) t *= this.g.cfg.humanTrust;
    return clamp(t, 0.1, 1);
  }
  addSus(id, v) {
    if (id === this.a.id || id == null || this.sus[id] === undefined) return;
    if (this.known[id] === 'good' && v > 0) v *= 0.2;
    if (this.known[id] === 'glitch' && v < 0) v = 0;
    this.sus[id] = clamp(this.sus[id] + v, -60, 100);
  }
  noteClaim(from, role, out) {
    if (!role || role === 'helper') { this.claims[from] = role; return; }
    const prev = Object.keys(this.claims).find(id => this.claims[id] === role && +id !== from);
    this.claims[from] = role;
    if (this.a.role === role && this.a.team === 'good') {
      this.addSus(from, 60);
      if (this.replied < 2) { this.replied++; out.push({ delay: this.rng.range(1, 2), msg: { kind: 'realClaim', role } }); }
    } else if (prev !== undefined) { this.addSus(from, 20); this.addSus(+prev, 20); }
  }

  // Hear a chat line; returns replies to schedule.
  hear(msg) {
    const a = this.a, g = this.g, rng = this.rng, out = [];
    if (!a.alive || msg.from === a.id) return out;
    const from = msg.from, tr = this.trust(from), me = a.id, isGlitch = a.team === 'glitch';
    const reply = (kind, f = {}) => {
      if (this.replied >= 2) return;
      this.replied++;
      out.push({ delay: rng.range(1.2, 2.6), msg: { kind, ...f } });
    };
    const defend = () => {
      if (!isGlitch) this.addSus(from, 25);
      if (rng.chance(0.75)) reply(rng.chance(0.5) ? 'denyWhere' : 'deny', { room: this.lastRoomName });
      if (isGlitch && g.opts.difficulty !== 'easy' && rng.chance(0.4)) reply('accuse', { target: from });
    };
    switch (msg.kind) {
      case 'found': this.addSus(from, -5); break;
      case 'saw': case 'sawAny': case 'shieldSaw':
        if (msg.target === me) { if (!isGlitch) this.addSus(from, 60); reply(rng.chance(0.5) ? 'denyWhere' : 'deny', { room: this.lastRoomName }); }
        else this.addSus(msg.target, 70 * tr);
        break;
      case 'tube':
        if (msg.target === me) reply(a.role === 'mechanic' ? 'claim' : 'deny', { role: 'mechanic' });
        else this.addSus(msg.target, (this.claims[msg.target] === 'mechanic' ? 10 : 45) * tr);
        break;
      case 'scanGlitch':
        if (msg.target === me) defend(); else this.addSus(msg.target, 85 * tr);
        this.noteClaim(from, 'detective', out);
        break;
      case 'scanGood':
        if (msg.target !== me) this.addSus(msg.target, -35 * tr);
        this.noteClaim(from, 'detective', out);
        break;
      case 'near':
        if (msg.target === me) { if (rng.chance(0.6)) reply('denyWhere', { room: this.lastRoomName }); }
        else this.addSus(msg.target, 10 * tr);
        break;
      case 'accuse': case 'bell':
        if (msg.target === me) defend(); else if (msg.target != null) this.addSus(msg.target, 16 * tr);
        break;
      case 'vouch':
        if (msg.target === me) this.addSus(from, -8); else this.addSus(msg.target, -12 * tr);
        break;
      case 'deny': case 'denyWhere': this.addSus(from, -3); break;
      case 'claim': this.noteClaim(from, msg.role, out); break;
      case 'shieldTold': this.noteClaim(from, 'guardian', out); this.addSus(msg.target, -5 * tr); break;
      case 'joke': this.addSus(from, g.opts.difficulty === 'easy' ? 14 : 8); break;
    }
    return out;
  }

  voteTime(m) {
    if (this.sawFreeze.length) return m.talk + this.rng.range(1, 4);
    return m.talk + this.rng.range(3, Math.max(4, m.vote * 0.7));
  }

  chooseVote(m) {
    const a = this.a, g = this.g, rng = this.rng;
    const others = g.agents.filter(b => b.alive && b !== a);
    if (!others.length) return 'skip';
    const counts = {};
    for (const v of Object.values(m.votes)) if (v !== 'skip') counts[v] = (counts[v] || 0) + 1;
    if (a.team === 'glitch') {
      let best = null, bs = -Infinity;
      for (const b of others) {
        if (b.team === 'glitch') continue;
        const s = this.sus[b.id] + (counts[b.id] || 0) * 12 + rng.range(0, 8);
        if (s > bs) { bs = s; best = b; }
      }
      return best && bs >= 22 ? best.id : 'skip';
    }
    if (a.role === 'prankster') return rng.chance(0.6) ? 'skip' : rng.pick(others).id;
    for (const f of this.sawFreeze) if (g.agents[f.killer].alive) return f.killer;
    for (const f of this.sawBlock) if (g.agents[f.killer].alive) return f.killer;
    let best = null, bs = -Infinity;
    for (const b of others) {
      let s = this.sus[b.id] + (counts[b.id] || 0) * 6 + rng.range(-1, 1) * g.cfg.voteNoise;
      if (this.known[b.id] === 'glitch') s += 200;
      if (this.known[b.id] === 'good') s -= 200;
      if (s > bs) { bs = s; best = b; }
    }
    return best && bs >= 35 ? best.id : 'skip';
  }
}
