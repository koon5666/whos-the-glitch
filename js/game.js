// The game rules. Authoritative and render-free: the browser draws it, the Node tests
// run it headless, and a future multiplayer server can run this same class.

import { GameMap, BELL, FIX_FOR, W, H } from './map.js';
import { RNG, dist, clamp } from './util.js';
import { Brain } from './bots.js';
import { line } from './talk.js';
import { SPEED, GHOST_SPEED, FREEZE_RANGE, REPORT_RANGE, POWER_RANGE, USE_RANGE, TUBE_RANGE, BELL_RANGE } from './constants.js';

export const COLORS = [
  { name: 'Red',    hex: '#ff4d4d' }, { name: 'Blue',   hex: '#3d7bff' },
  { name: 'Green',  hex: '#2fbf5b' }, { name: 'Yellow', hex: '#ffd23f' },
  { name: 'Orange', hex: '#ff922b' }, { name: 'Purple', hex: '#9b5cff' },
  { name: 'Pink',   hex: '#ff6fb5' }, { name: 'Cyan',   hex: '#2fd4e6' },
  { name: 'Lime',   hex: '#a3e635' }, { name: 'White',  hex: '#f2f2f2' },
  { name: 'Brown',  hex: '#9c6b46' }, { name: 'Black',  hex: '#4a4a58' },
];
export const HATS = ['none', 'party', 'crown', 'tophat', 'propeller', 'bow', 'chef'];
const BOT_NAMES = ['Pixel', 'Bolt', 'Gizmo', 'Sprocket', 'Nova', 'Ziggy', 'Beep', 'Widget', 'Echo', 'Fizz', 'Chip', 'Dot', 'Rusty', 'Buzz', 'Luna', 'Tinker'];

export const ROLES = {
  helper:    { name: 'Helper',    team: 'good',   power: null,     desc: 'Do your tasks and find the Glitch!' },
  detective: { name: 'Detective', team: 'good',   power: 'scan',   desc: 'Scan one robot each round to see if it is the Glitch.' },
  guardian:  { name: 'Guardian',  team: 'good',   power: 'shield', desc: 'Give one robot a shield each round. A shield blocks one Petrify Ray.' },
  mechanic:  { name: 'Mechanic',  team: 'good',   power: 'tubes',  desc: 'Do your tasks. You can use the secret teleporters too!' },
  prankster: { name: 'Prankster', team: 'solo',   power: null,     desc: 'Trick everyone into voting YOU out. Then you win!' },
  glitch:    { name: 'Glitch',    team: 'glitch', power: 'freeze', desc: 'Zap robots with your Petrify Ray when nobody is looking. Use teleporters and sabotage!' },
};
const UNIQUE_SPECIALS = ['detective', 'guardian', 'mechanic', 'prankster'];

export const DIFFICULTY = {
  easy:   { freezeCd: 30, firstFreeze: 22, visionGood: 8.5, visionGlitch: 9,   lightsVision: 3.8, overheat: 60, sloppy: 0.4,  humanWitnessIgnore: 0.5,  selfReport: 0,    avoidHuman: 0.6,  voteNoise: 20, humanTrust: 1.0,  botTaskTime: [8, 13], sabotageRate: 0.008, stalk: 0.02 },
  normal: { freezeCd: 25, firstFreeze: 18, visionGood: 8,   visionGlitch: 9.5, lightsVision: 3.3, overheat: 50, sloppy: 0.15, humanWitnessIgnore: 0.15, selfReport: 0.1,  avoidHuman: 0.25, voteNoise: 15, humanTrust: 0.85, botTaskTime: [8, 13], sabotageRate: 0.014, stalk: 0.05 },
  hard:   { freezeCd: 19, firstFreeze: 14, visionGood: 7.5, visionGlitch: 10,  lightsVision: 2.9, overheat: 42, sloppy: 0,    humanWitnessIgnore: 0,    selfReport: 0.25, avoidHuman: 0,    voteNoise: 10, humanTrust: 0.7,  botTaskTime: [8, 13], sabotageRate: 0.02, stalk: 0.14 },
};

export { SPEED, GHOST_SPEED, FREEZE_RANGE, REPORT_RANGE, POWER_RANGE, USE_RANGE, TUBE_RANGE, BELL_RANGE };
const RESULT_TIME = 4, EJECT_TIME = 6, INTRO_TIME = 4.5;

export const DEFAULT_OPTIONS = {
  seed: 0, human: { name: 'You', color: 'Red', hat: 'party' }, humanIsBot: false,
  bots: 7, glitches: 1, roles: { detective: true, guardian: true, mechanic: true, prankster: true },
  myRole: 'random', difficulty: 'easy', tasksEach: 4, talkTime: 15, voteTime: 30, confirmEjects: true,
};

export class Game {
  constructor(options = {}, map = null) {
    const o = this.opts = { ...DEFAULT_OPTIONS, ...options, roles: { ...DEFAULT_OPTIONS.roles, ...(options.roles || {}) } };
    this.rng = new RNG(o.seed || (Math.random() * 2 ** 31) | 0);
    this.map = map || new GameMap();
    this.cfg = DIFFICULTY[o.difficulty] || DIFFICULTY.easy;
    this.time = 0; this.playTime = 0; this.roundTime = 0; this.round = 1;
    this.phase = 'intro'; this.phaseT = INTRO_TIME;
    this.paused = false;
    this.events = [];
    this.bodies = [];
    this.sabotage = null; this.sabotageCd = 25; this.meetingCd = 12;
    this.meeting = null; this.eject = null; this.winner = null;
    this.stats = { freezes: 0, meetings: 0, ejects: 0, sabotages: 0, shieldSaves: 0 };
    this._makeAgents();
  }

  // ---------- setup ----------
  _makeAgents() {
    const o = this.opts, rng = this.rng;
    const nBots = clamp(o.bots | 0, 3, 11);
    const agents = [];
    const usedColors = new Set();
    if (o.human) {
      const c = COLORS.find(c => c.name === o.human.color) || COLORS[0];
      usedColors.add(c.name);
      agents.push(this._agent(0, (o.human.name || 'You').slice(0, 12), c, o.human.hat || 'none', true));
    }
    // never give a bot the same name as the player
    const humanName = o.human ? (o.human.name || 'You').trim().toLowerCase() : '';
    const names = rng.shuffle(BOT_NAMES.filter(n => n.toLowerCase() !== humanName));
    const colors = rng.shuffle(COLORS.filter(c => !usedColors.has(c.name)));
    for (let i = 0; i < nBots; i++) {
      agents.push(this._agent(agents.length, names[i], colors[i % colors.length], rng.pick(HATS), false));
    }
    this.agents = agents;
    this.human = o.human ? agents[0] : null;

    // roles
    const total = agents.length;
    let nGlitch = clamp(o.glitches | 0, 1, total >= 7 ? 2 : 1);
    const pool = [];
    for (let i = 0; i < nGlitch; i++) pool.push('glitch');
    for (const r of UNIQUE_SPECIALS) {
      if (!o.roles[r]) continue;
      if (r === 'prankster' && total < 7) continue;
      pool.push(r);
    }
    let fixed = null;
    if (this.human && o.myRole && o.myRole !== 'random' && ROLES[o.myRole] && !(o.myRole === 'prankster' && total < 7)) {
      fixed = o.myRole;
      const k = pool.indexOf(fixed);
      if (k >= 0) pool.splice(k, 1);
      else if (fixed === 'glitch' && nGlitch > 0) pool.splice(pool.indexOf('glitch'), 1);
    }
    // keep at least two plain-or-special good robots
    const others = this.human && fixed ? agents.slice(1) : agents.slice();
    while (pool.length > others.length - 1) {
      const k = pool.findIndex(r => r !== 'glitch');
      if (k < 0) break;
      pool.splice(k, 1);
    }
    const order = rng.shuffle(others);
    if (fixed) this._setRole(this.human, fixed);
    order.forEach((a, i) => this._setRole(a, pool[i] || 'helper'));

    // tasks
    const taskIds = this.map.stations.filter(s => s.kind === 'task').map(s => s.id);
    const n = clamp(o.tasksEach | 0, 1, taskIds.length);
    for (const a of agents) a.tasks = rng.shuffle(taskIds).slice(0, n).map(id => ({ id, done: false }));

    // seats around the meeting table
    this.seats = agents.map((_, i) => {
      const ang = (i / agents.length) * Math.PI * 2 - Math.PI / 2;
      return { x: BELL.x + Math.cos(ang) * 3.7, z: BELL.z + Math.sin(ang) * 3.7, facing: Math.atan2(-Math.cos(ang), -Math.sin(ang)) };
    });
    this._toSeats();
    for (const a of agents) {
      a.freezeCd = this.cfg.firstFreeze;
      if (!a.human || o.humanIsBot) a.brain = new Brain(this, a, new RNG(rng.int(2 ** 31)));
    }
  }

  _agent(id, name, color, hat, human) {
    return {
      id, name, color: color.hex, colorName: color.name, hat, human,
      role: 'helper', team: 'good', alive: true, ejected: false,
      x: 0, z: 0, facing: 0, speed: 0, input: { x: 0, z: 0 }, room: 'hall',
      tasks: [], busy: null, inTube: null, freezeCd: 0, powerUsed: false, shielded: false, scans: {},
      bellUses: 1, roomLog: [], brain: null,
    };
  }
  _setRole(a, role) { a.role = role; a.team = ROLES[role].team; }
  _toSeats() {
    this.agents.forEach((a, i) => { const s = this.seats[i]; a.x = s.x; a.z = s.z; a.facing = s.facing; a.input.x = a.input.z = 0; });
  }

  // ---------- helpers ----------
  get(id) { return this.agents[id]; }
  nameOf(id) { return id == null ? '' : this.agents[id]?.name ?? ''; }
  emit(e) { e.t = this.time; this.events.push(e); }
  drainEvents() { const e = this.events; this.events = []; return e; }
  bots() { return this.agents.filter(a => a.brain); }
  roomName(x, z) { return this.map.roomAt(x, z).name; }

  vision(a) {
    if (!a.alive) return 999;
    if (a.team === 'glitch') return this.cfg.visionGlitch;
    if (this.sabotage && this.sabotage.type === 'lights') return this.cfg.lightsVision;
    return this.cfg.visionGood;
  }
  canSee(a, x, z) {
    if (!a.alive) return true;
    if (dist(a.x, a.z, x, z) > this.vision(a)) return false;
    return this.map.los(a.x, a.z, x, z);
  }
  // Can observer `a` see robot `b` right now?
  canSeeAgent(a, b) {
    if (a === b) return true;
    if (b.inTube) return false;
    if (!b.alive) return !a.alive; // only ghosts see ghosts
    return this.canSee(a, b.x, b.z);
  }

  taskProgress() {
    let done = 0, total = 0;
    for (const a of this.agents) {
      if (a.team !== 'good') continue;
      for (const t of a.tasks) { total++; if (t.done) done++; }
    }
    return { done, total };
  }
  aliveCount() {
    let g = 0, o = 0;
    for (const a of this.agents) if (a.alive) { if (a.team === 'glitch') g++; else o++; }
    return { glitch: g, other: o };
  }

  // ---------- main loop ----------
  update(dt) {
    if (this.paused || this.phase === 'over') return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    if (this.phase === 'intro') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) { this.phase = 'play'; this.emit({ type: 'play' }); }
    } else if (this.phase === 'play') this._updatePlay(dt);
    else if (this.phase === 'meeting') this._updateMeeting(dt);
    else if (this.phase === 'eject') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this._finishEject();
    }
  }

  _updatePlay(dt) {
    this.playTime += dt; this.roundTime += dt;
    for (const a of this.agents) if (a.brain) a.brain.update(dt);
    if (this.phase !== 'play') return; // a bot may have started a meeting
    for (const a of this.agents) {
      this._move(a, dt);
      if (a.alive && a.freezeCd > 0) a.freezeCd -= dt;
    }
    if (this.meetingCd > 0) this.meetingCd -= dt;
    if (this.sabotage) {
      if (this.sabotage.type === 'overheat') {
        this.sabotage.t -= dt;
        if (this.sabotage.t <= 0) { this.sabotage.t = 0; this.endGame('glitch', 'The Star Core got too hot!'); }
      }
    } else if (this.sabotageCd > 0) this.sabotageCd -= dt;
  }

  _trackRoom(a) {
    const room = this.map.roomAt(a.x, a.z).id;
    if (room !== a.room) {
      a.room = room;
      a.roomLog.push({ room, t: this.time });
      if (a.roomLog.length > 40) a.roomLog.shift();
    }
  }

  _move(a, dt) {
    this._trackRoom(a); // also after a tube ride or a teleport, not only when walking
    if (a.inTube || a.busy) { a.speed = 0; return; }
    let ix = a.input.x, iz = a.input.z;
    const l = Math.hypot(ix, iz);
    if (l < 0.05) { a.speed = 0; return; }
    if (l > 1) { ix /= l; iz /= l; }
    const sp = a.alive ? SPEED : GHOST_SPEED;
    const ox = a.x, oz = a.z;
    if (!a.alive && a.human) { // human ghosts float through walls
      a.x = clamp(a.x + ix * sp * dt, 1, W - 1);
      a.z = clamp(a.z + iz * sp * dt, 1, H - 1);
    } else this.map.move(a, ix * sp * dt, iz * sp * dt);
    a.speed = Math.hypot(a.x - ox, a.z - oz) / dt;
    a.facing = Math.atan2(ix, iz);
    this._trackRoom(a);
  }

  // ---------- what can a robot do right now ----------
  useTarget(a) {
    if (this.phase !== 'play' || a.busy || a.inTube) return null;
    for (const s of this.map.stations) {
      if (dist(a.x, a.z, s.x, s.z) > USE_RANGE) continue;
      if (s.kind === 'task' && a.team === 'good' && a.tasks.some(t => t.id === s.id && !t.done)) return { kind: 'task', id: s.id, label: s.title };
      if (s.kind === 'fix' && a.alive && this.sabotage && FIX_FOR[this.sabotage.type] === s.id) return { kind: 'fix', id: s.id, label: s.title };
    }
    const tube = this.tubeNear(a);
    if (tube) return { kind: 'tube', id: tube.id, label: 'Teleport' };
    if (this.canRing(a)) return { kind: 'bell', id: 'bell', label: 'Ring Bell' };
    return null;
  }
  tubeNear(a) {
    if (!a.alive || a.busy || a.inTube || this.phase !== 'play') return null;
    if (a.role !== 'glitch' && a.role !== 'mechanic') return null;
    return this.map.tubes.find(t => dist(a.x, a.z, t.wx, t.wz) <= TUBE_RANGE) || null;
  }
  canRing(a) {
    return this.phase === 'play' && a.alive && !a.busy && !a.inTube && a.bellUses > 0 && this.meetingCd <= 0
      && !(this.sabotage && this.sabotage.type === 'overheat')
      && dist(a.x, a.z, BELL.x, BELL.z) <= BELL_RANGE;
  }
  reportable(a) {
    if (this.phase !== 'play' || !a.alive || a.inTube) return null;
    let best = null, bd = REPORT_RANGE;
    for (const b of this.bodies) {
      const d = dist(a.x, a.z, b.x, b.z);
      if (d <= bd && this.map.los(a.x, a.z, b.x, b.z)) { best = b; bd = d; }
    }
    return best;
  }
  freezeTarget(a) {
    if (this.phase !== 'play' || a.role !== 'glitch' || !a.alive || a.inTube || a.busy) return null;
    let best = null, bd = FREEZE_RANGE;
    for (const b of this.agents) {
      if (b === a || !b.alive || b.team === 'glitch' || b.inTube) continue;
      const d = dist(a.x, a.z, b.x, b.z);
      if (d <= bd && this.map.los(a.x, a.z, b.x, b.z)) { best = b; bd = d; }
    }
    return best;
  }
  powerTarget(a) {
    if (this.phase !== 'play' || !a.alive || a.inTube || a.busy || a.powerUsed) return null;
    if (a.role !== 'detective' && a.role !== 'guardian') return null;
    let best = null, bd = POWER_RANGE;
    for (const b of this.agents) {
      if (b === a || !b.alive || b.inTube) continue;
      if (a.role === 'detective' && a.scans[b.id]) continue;
      if (a.role === 'guardian' && b.shielded) continue;
      const d = dist(a.x, a.z, b.x, b.z);
      if (d <= bd && this.map.los(a.x, a.z, b.x, b.z)) { best = b; bd = d; }
    }
    return best;
  }
  canSabotage(a) {
    return this.phase === 'play' && a.team === 'glitch' && !this.sabotage && this.sabotageCd <= 0 && this.playTime > 15;
  }

  // ---------- actions ----------
  beginUse(id, kindWanted) {
    const a = this.agents[id], u = this.useTarget(a);
    if (!u || (kindWanted && u.kind !== kindWanted)) return null;
    if (u.kind === 'task' || u.kind === 'fix') { a.busy = { kind: u.kind, id: u.id }; a.input.x = a.input.z = 0; return u; }
    if (u.kind === 'tube') { this.enterTube(id); return u; }
    if (u.kind === 'bell') { this.ringBell(id); return u; }
    return null;
  }
  finishBusy(id) {
    const a = this.agents[id];
    if (!a.busy || this.phase !== 'play') { a.busy = null; return false; }
    const b = a.busy; a.busy = null;
    if (b.kind === 'task') return this.completeTask(id, b.id);
    if (b.kind === 'fix') {
      if (this.sabotage && FIX_FOR[this.sabotage.type] === b.id) { this.fixSabotage(id); return true; }
      return false;
    }
    return false;
  }
  cancelBusy(id) { this.agents[id].busy = null; }

  completeTask(id, taskId) {
    const a = this.agents[id];
    const t = a.tasks.find(t => t.id === taskId && !t.done);
    if (!t || a.team !== 'good') return false;
    t.done = true;
    this.emit({ type: 'taskDone', agent: id, task: taskId });
    this.checkWin();
    return true;
  }

  freeze(killerId, targetId) {
    const k = this.agents[killerId], v = this.agents[targetId];
    if (!k || !v || this.freezeTarget(k) == null) return false;
    if (k.freezeCd > 0 || !v.alive || v.team === 'glitch' || v.inTube) return false;
    if (dist(k.x, k.z, v.x, v.z) > FREEZE_RANGE || !this.map.los(k.x, k.z, v.x, v.z)) return false;
    const witnesses = this.agents.filter(w => w !== k && w !== v && w.alive && this.canSeeAgent(w, k)).map(w => w.id);
    if (v.shielded) {
      v.shielded = false;
      k.freezeCd = this.cfg.freezeCd * 0.5;
      this.stats.shieldSaves++;
      this.emit({ type: 'shieldBlock', killer: k.id, victim: v.id, witnesses });
      for (const w of [...witnesses, v.id]) this.agents[w].brain?.onSawShieldBlock(k.id, v.id);
      return 'shield';
    }
    v.alive = false; v.busy = null; v.input.x = v.input.z = 0; v.shielded = false;
    k.freezeCd = this.cfg.freezeCd;
    const room = this.map.roomAt(v.x, v.z);
    this.bodies.push({ id: v.id, x: v.x, z: v.z, room: room.id, roomName: room.name, t: this.time, by: k.id });
    this.stats.freezes++;
    this.emit({ type: 'freeze', killer: k.id, victim: v.id, x: v.x, z: v.z, witnesses });
    for (const w of witnesses) this.agents[w].brain?.onSawFreeze(k.id, v.id);
    this.checkWin();
    return 'frozen';
  }

  report(id) {
    const a = this.agents[id], b = this.reportable(a);
    if (!b) return false;
    this.emit({ type: 'report', reporter: id, victim: b.id });
    this._startMeeting(a, b);
    return true;
  }
  ringBell(id) {
    const a = this.agents[id];
    if (!this.canRing(a)) return false;
    a.bellUses--;
    this._startMeeting(a, null);
    return true;
  }

  enterTube(id) {
    const a = this.agents[id], t = this.tubeNear(a);
    if (!t) return false;
    a.inTube = t.id; a.x = t.wx; a.z = t.wz; a.input.x = a.input.z = 0;
    this._tubeSeen(a, 'in');
    return true;
  }
  moveTube(id, toId) {
    const a = this.agents[id];
    if (!a.inTube || this.phase !== 'play') return false;
    if (!this.map.tubesLinked(a.inTube).some(t => t.id === toId)) return false;
    const t = this.map.tubeById[toId];
    a.inTube = t.id; a.x = t.wx; a.z = t.wz;
    this.emit({ type: 'tubeMove', agent: id, to: toId });
    return true;
  }
  exitTube(id) {
    const a = this.agents[id];
    if (!a.inTube) return false;
    a.inTube = null;
    if (this.phase === 'play') this._tubeSeen(a, 'out');
    return true;
  }
  _tubeSeen(a, phase) {
    const witnesses = this.agents.filter(w => w !== a && w.alive && this.canSee(w, a.x, a.z)).map(w => w.id);
    this.emit({ type: 'tube', agent: a.id, phase, x: a.x, z: a.z, witnesses });
    for (const w of witnesses) this.agents[w].brain?.onSawTube(a.id);
  }

  sabotageStart(id, type) {
    const a = this.agents[id];
    if (!this.canSabotage(a) || (type !== 'lights' && type !== 'overheat')) return false;
    this.sabotage = { type, t: type === 'overheat' ? this.cfg.overheat : 0, max: this.cfg.overheat, by: id };
    this.stats.sabotages++;
    this.emit({ type: 'sabotage', kind: type, by: id });
    return true;
  }
  fixSabotage(id) {
    if (!this.sabotage) return false;
    const kind = this.sabotage.type;
    this.sabotage = null; this.sabotageCd = 30;
    for (const a of this.agents) if (a.busy && a.busy.kind === 'fix') a.busy = null;
    this.emit({ type: 'fixed', kind, by: id });
    return true;
  }

  scan(id, targetId) {
    const a = this.agents[id], t = this.agents[targetId];
    if (a.role !== 'detective' || a.powerUsed || !a.alive || !t || !t.alive || t === a) return null;
    if (dist(a.x, a.z, t.x, t.z) > POWER_RANGE || !this.map.los(a.x, a.z, t.x, t.z) || t.inTube) return null;
    a.powerUsed = true;
    const result = t.team === 'glitch' ? 'glitch' : 'good';
    a.scans[t.id] = { result, round: this.round };
    this.emit({ type: 'scan', by: id, target: targetId, result });
    return result;
  }
  shield(id, targetId) {
    const a = this.agents[id], t = this.agents[targetId];
    if (a.role !== 'guardian' || a.powerUsed || !a.alive || !t || !t.alive || t === a) return false;
    if (dist(a.x, a.z, t.x, t.z) > POWER_RANGE || !this.map.los(a.x, a.z, t.x, t.z) || t.inTube) return false;
    a.powerUsed = true; t.shielded = true; a.shieldedId = t.id;
    this.emit({ type: 'shield', by: id, target: targetId });
    return true;
  }

  // ---------- meetings ----------
  _startMeeting(caller, body) {
    this.phase = 'meeting';
    this.stats.meetings++;
    const m = this.meeting = {
      caller: caller.id, victim: body ? body.id : null, room: body ? body.roomName : null, killer: body ? body.by : null,
      t: 0, stage: 'talk', talk: this.opts.talkTime, vote: this.opts.voteTime, votes: {}, voteAt: {},
      chat: [], plan: [], said: {}, result: null,
    };
    this.sabotage = null;
    for (const a of this.agents) {
      if (a.inTube) a.inTube = null;
      a.busy = null; a.input.x = a.input.z = 0; a.speed = 0;
    }
    this._toSeats();
    this.emit({ type: 'meeting', caller: caller.id, victim: m.victim, reason: body ? 'report' : 'bell' });
    for (const a of this.agents) {
      if (!a.brain || !a.alive) continue;
      for (const s of a.brain.meetingStatements(m)) this._plan(a.id, s.at, s.msg);
    }
  }
  _plan(from, at, msg) {
    const m = this.meeting;
    m.plan.push({ at, msg: { ...msg, from } });
    m.plan.sort((p, q) => p.at - q.at);
  }

  _updateMeeting(dt) {
    const m = this.meeting;
    m.t += dt;
    while (m.plan.length && m.plan[0].at <= m.t && m.stage !== 'result') {
      const p = m.plan.shift();
      if (this.agents[p.msg.from].alive) this._post(p.msg);
    }
    if (m.stage === 'talk' && m.t >= m.talk) {
      m.stage = 'vote';
      this.emit({ type: 'voteStage' });
      for (const a of this.agents) if (a.brain && a.alive) m.voteAt[a.id] = a.brain.voteTime(m);
    }
    if (m.stage === 'vote') {
      for (const a of this.agents) {
        if (!a.brain || !a.alive || m.votes[a.id] !== undefined) continue;
        if (m.t >= m.voteAt[a.id]) this.castVote(a.id, a.brain.chooseVote(m));
      }
      const voters = this.agents.filter(a => a.alive);
      if (voters.every(a => m.votes[a.id] !== undefined) || m.t >= m.talk + m.vote) this._tally();
    } else if (m.stage === 'result') {
      if (m.t >= m.resultAt + RESULT_TIME) {
        this.phase = 'eject'; this.phaseT = EJECT_TIME;
        this.emit({ type: 'eject', ...this.eject });
      }
    }
  }

  // A chat message from anyone (bots or the human's quick chat buttons).
  _post(msg) {
    const m = this.meeting;
    if (!msg.text) msg.text = this.textFor(msg);
    msg.t = m.t;
    m.chat.push(msg);
    this.emit({ type: 'chat', msg });
    for (const a of this.agents) {
      if (!a.brain || !a.alive || a.id === msg.from) continue;
      for (const r of a.brain.hear(msg)) this._plan(a.id, m.t + r.delay, r.msg);
    }
  }
  textFor(msg) {
    const vars = {
      t: this.nameOf(msg.target), v: msg.victim != null ? this.nameOf(msg.victim) : 'someone',
      room: msg.room || 'the Hallway', role: msg.role ? ROLES[msg.role].name : '',
    };
    return line(msg.kind, vars, this.rng);
  }
  say(id, msg) { // the human's quick chat
    const m = this.meeting, a = this.agents[id];
    if (this.phase !== 'meeting' || !a.alive || m.stage === 'result') return false;
    m.said[id] = (m.said[id] || 0) + 1;
    if (m.said[id] > 5) return false;
    this._post({ ...msg, from: id });
    return true;
  }

  castVote(id, target) {
    const m = this.meeting, a = this.agents[id];
    if (this.phase !== 'meeting' || m.stage !== 'vote' || !a.alive || m.votes[id] !== undefined) return false;
    if (target !== 'skip') {
      const t = this.agents[target];
      if (!t || !t.alive) return false;
    }
    m.votes[id] = target;
    this.emit({ type: 'vote', voter: id });
    return true;
  }

  _tally() {
    const m = this.meeting;
    const count = {}; let skip = 0;
    for (const a of this.agents) {
      if (!a.alive) continue;
      const v = m.votes[a.id];
      if (v === undefined || v === 'skip') { skip++; continue; }
      count[v] = (count[v] || 0) + 1;
    }
    let best = null, bestN = 0, tie = false;
    for (const [id, n] of Object.entries(count)) {
      if (n > bestN) { best = +id; bestN = n; tie = false; } else if (n === bestN) tie = true;
    }
    let out = null;
    if (best !== null && !tie && bestN > skip) out = best;
    const t = out !== null ? this.agents[out] : null;
    const glitchesLeft = this.agents.filter(a => a.alive && a.team === 'glitch' && a.id !== out).length;
    const skipped = out === null && (best === null || skip > bestN);
    this.eject = {
      id: out, tie: out === null && !skipped, skipped,
      role: t ? t.role : null, wasGlitch: t ? t.team === 'glitch' : false, glitchesLeft,
      confirm: this.opts.confirmEjects,
    };
    m.stage = 'result'; m.resultAt = m.t; m.result = { count, skip, out };
    this.emit({ type: 'voteResult', votes: { ...m.votes }, count, skip, out, tie: this.eject.tie });
  }

  _finishEject() {
    const e = this.eject;
    if (e && e.id !== null) {
      const a = this.agents[e.id];
      a.alive = false; a.ejected = true;
      this.stats.ejects++;
      if (a.role === 'prankster') { this.endGame('solo', `${a.name} the Prankster tricked everyone!`, a.id); return; }
    }
    this.bodies = [];
    this.meeting = null; this.eject = null;
    if (this.checkWin()) return;
    this.phase = 'play'; this.round++; this.roundTime = 0;
    this.meetingCd = 12;
    this.sabotageCd = Math.max(this.sabotageCd, 15);
    for (const a of this.agents) {
      a.powerUsed = false; a.shielded = false; a.busy = null;
      if (a.team === 'glitch') a.freezeCd = Math.max(a.freezeCd, this.cfg.freezeCd * 0.6);
    }
    for (const a of this.agents) a.brain?.onRoundStart();
    this.emit({ type: 'roundStart', round: this.round });
  }

  checkWin() {
    if (this.phase === 'over') return true;
    const c = this.aliveCount();
    if (c.glitch === 0) return this.endGame('good', this.opts.glitches > 1 ? 'All the Glitches were found!' : 'The Glitch was found!');
    if (c.glitch >= c.other) return this.endGame('glitch', 'The Glitch turned too many robots to stone!');
    const p = this.taskProgress();
    if (p.total > 0 && p.done >= p.total) return this.endGame('good', 'All the tasks are done!');
    return false;
  }
  endGame(team, reason, who = null) {
    if (this.phase === 'over') return true;
    this.phase = 'over';
    this.winner = { team, reason, who };
    for (const a of this.agents) { a.busy = null; a.input.x = a.input.z = 0; }
    this.emit({ type: 'over', winner: this.winner });
    return true;
  }
}
