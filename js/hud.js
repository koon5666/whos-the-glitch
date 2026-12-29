// In-game screen: buttons, task list, minimap, task window, teleporters, sabotage menu.
import { openMinigame } from './tasks.js';
import { ROLES } from './game.js';
import { W, H, WALL, PROP, ROOMS } from './map.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(sound) {
    this.sound = sound;
    this.el = {
      hud: $('hud'), bar: $('taskbar-fill'), barText: $('taskbar-text'), list: $('tasklist'), role: $('role-chip'),
      room: $('room-name'), alert: $('alert'), vignette: $('vignette'), toast: $('toast'), ghost: $('ghost-note'),
      use: $('act-use'), report: $('act-report'), power: $('act-power'), sab: $('act-sabotage'),
      mini: $('minimap'), big: $('bigmap'), bigCanvas: $('bigmap-canvas'),
      tw: $('task-window'), twTitle: $('tw-title'), twHost: $('tw-host'), twClose: $('tw-close'),
      tube: $('tube-window'), tubeList: $('tube-list'), tubeOut: $('tube-out'),
      sabMenu: $('sabotage-menu'),
    };
    this.toasts = []; this.toastT = 0;
    this.mg = null; this.lastRoom = null; this.roomT = 0; this.listSig = ''; this.miniT = 0;
    this._baseMap = null;
    const e = this.el;
    e.use.onclick = () => this.action('use');
    e.report.onclick = () => this.action('report');
    e.power.onclick = () => this.action('power');
    e.sab.onclick = () => this.action('sabotage');
    e.twClose.onclick = () => this.closeTask(true);
    e.tubeOut.onclick = () => { if (this.me?.inTube) { this.game.exitTube(this.me.id); this.sound.play('tube'); } };
    e.mini.onclick = () => this.action('map');
    e.big.onclick = () => this.action('map');
    e.sabMenu.querySelectorAll('[data-sab]').forEach(b => (b.onclick = () => {
      if (this.game.sabotageStart(this.me.id, b.dataset.sab)) this.sound.play('sabotage');
      e.sabMenu.hidden = true;
    }));
    $('sab-cancel').onclick = () => (e.sabMenu.hidden = true);
  }

  setGame(game, me, map) {
    this.game = game; this.me = me; this.map = map;
    this.closeTask(false);
    this.el.tube.hidden = true; this.el.sabMenu.hidden = true; this.el.big.hidden = true;
    this.toasts = []; this.el.toast.classList.remove('show');
    this.lastRoom = null; this.listSig = '';
    const role = ROLES[me.role];
    this.el.role.textContent = `You are ${me.role === 'glitch' ? 'the' : me.role === 'helper' ? 'a' : 'the'} ${role.name}`;
    this.el.role.className = 'role-chip ' + me.team;
    this.el.sab.hidden = me.team !== 'glitch';
    this.el.power.dataset.kind = me.role;
    this._baseMap = this._drawBase(4);
  }

  show(on) { this.el.hud.hidden = !on; if (!on) { this.el.alert.hidden = true; this.el.vignette.className = ''; } }

  // ---------- actions ----------
  action(name) {
    const g = this.game, me = this.me;
    if (!g || g.phase !== 'play' || g.paused) return;
    if (name === 'map') { this.el.big.hidden = !this.el.big.hidden; if (!this.el.big.hidden) this._drawBig(); this.sound.play('click'); return; }
    if (this.mg) return; // busy with a task window
    if (name === 'use') {
      if (me.inTube) { g.exitTube(me.id); this.sound.play('tube'); return; }
      const u = g.useTarget(me);
      if (!u) return;
      if (u.kind === 'task' || u.kind === 'fix') this.openTask(u);
      else if (u.kind === 'tube') { if (g.enterTube(me.id)) this.sound.play('tube'); }
      else if (u.kind === 'bell') g.ringBell(me.id);
    } else if (name === 'report') {
      g.report(me.id);
    } else if (name === 'power') {
      if (me.role === 'glitch') {
        const t = g.freezeTarget(me);
        if (t && me.freezeCd <= 0) {
          const r = g.freeze(me.id, t.id);
          if (r === 'shield') this.toast(`${t.name} had a shield! Your Petrify Ray bounced off.`, 'warn');
        }
      } else if (me.role === 'detective') {
        const t = g.powerTarget(me);
        if (t) {
          const r = g.scan(me.id, t.id);
          this.sound.play('scan');
          if (r) this.toast(r === 'glitch' ? `${t.name} is the GLITCH!` : `${t.name} is good.`, r === 'glitch' ? 'bad' : 'good');
        }
      } else if (me.role === 'guardian') {
        const t = g.powerTarget(me);
        if (t && g.shield(me.id, t.id)) { this.sound.play('shield'); this.toast(`${t.name} has your shield.`, 'good'); }
      }
    } else if (name === 'sabotage') {
      if (g.canSabotage(me)) { this.el.sabMenu.hidden = !this.el.sabMenu.hidden; this.sound.play('click'); }
    }
  }

  openTask(u) {
    const g = this.game, me = this.me;
    if (!g.beginUse(me.id, u.kind)) return;
    this.mgKind = u.kind;
    this.el.twTitle.textContent = u.label;
    this.el.tw.hidden = false;
    this.el.tw.classList.toggle('fix', u.kind === 'fix');
    this.sound.play('click');
    this.mg = openMinigame(u.id, this.el.twHost, {
      sfx: (n) => this.sound.play(n),
      onDone: () => {
        const ok = this.game.finishBusy(this.me.id);
        this.closeTask(false);
        if (ok && u.kind === 'task') this.toast('Task done! Nice work!', 'good');
      },
    });
  }
  closeTask(cancel) {
    // closing during the "Done!" moment still counts the task
    const solved = cancel && !!this.el.twHost.querySelector('.mg-finished');
    if (this.mg) { const m = this.mg; this.mg = null; try { m.close(); } catch { /* already closed */ } }
    this.el.twHost.innerHTML = '';
    this.el.tw.hidden = true;
    if (cancel && this.game && this.me) {
      if (!solved) this.game.cancelBusy(this.me.id);
      else if (this.game.finishBusy(this.me.id) && this.mgKind === 'task') this.toast('Task done! Nice work!', 'good');
    }
  }

  toast(text, kind = '') { this.toasts.push({ text, kind }); }

  // ---------- events ----------
  onEvent(e) {
    const g = this.game, me = this.me;
    switch (e.type) {
      case 'taskDone': if (e.agent === me.id) this.sound.play('task'); break;
      case 'freeze':
        if (e.victim === me.id) { this.closeTask(false); this.toast(me.team === 'good' ? "You got turned to stone! You're a ghost now. Keep doing tasks!" : 'You got turned to stone!', 'bad'); }
        else if (e.killer === me.id) this.toast(`You turned ${g.nameOf(e.victim)} to stone!`, 'warn');
        else if (e.witnesses.includes(me.id)) this.toast(me.team === 'glitch' ? `Your buddy ${g.nameOf(e.killer)} turned ${g.nameOf(e.victim)} to stone!` : `You saw ${g.nameOf(e.killer)} turn ${g.nameOf(e.victim)} to stone! Report it!`, me.team === 'glitch' ? 'warn' : 'bad');
        break;
      case 'shieldBlock':
        if (e.victim === me.id) this.toast(`${g.nameOf(e.killer)} tried to turn you to stone! Your shield saved you!`, 'bad');
        else if (g.get(e.killer) && me.role === 'guardian' && me.shieldedId === e.victim) this.toast(`Your shield saved ${g.nameOf(e.victim)}!`, 'good');
        break;
      case 'tube':
        if (e.agent !== me.id && e.witnesses.includes(me.id)) this.toast(`You saw ${g.nameOf(e.agent)} use a secret teleporter!`, 'warn');
        break;
      case 'sabotage':
        this.sound.play('sabotage');
        this.el.sabMenu.hidden = true;
        if (me.team === 'glitch') this.toast(e.kind === 'lights' ? 'You turned the lights off!' : 'The Star Core is heating up!', 'warn');
        break;
      case 'fixed': this.sound.play('fixed'); this.toast(e.kind === 'lights' ? 'The lights are back on!' : 'The Star Core cooled down!', 'good'); break;
      case 'meeting': this.closeTask(false); this.el.sabMenu.hidden = true; this.el.big.hidden = true; break;
    }
  }

  // ---------- every frame ----------
  update(dt) {
    const g = this.game, me = this.me, e = this.el;
    if (!g) return;
    if (this.mg && !me.busy) this.closeTask(false);

    const p = g.taskProgress();
    e.bar.style.width = (p.total ? (p.done / p.total) * 100 : 0) + '%';
    e.barText.textContent = `${p.done} / ${p.total}`;

    const sig = me.tasks.map(t => t.id + (t.done ? 1 : 0)).join() + me.team + me.alive;
    if (sig !== this.listSig) {
      this.listSig = sig;
      const head = me.team === 'good' ? 'Your tasks' : me.team === 'glitch' ? 'Pretend tasks (fake!)' : 'Pretend tasks';
      e.list.innerHTML = `<li class="head">${head}</li>` + me.tasks.map(t => {
        const s = this.map.stationById[t.id];
        return `<li class="${t.done ? 'done' : ''}"><span class="tick"></span>${s.title}<small>${this.map.roomById[s.room].name}</small></li>`;
      }).join('');
    }

    // room name
    if (me.room !== this.lastRoom && g.phase === 'play') {
      this.lastRoom = me.room;
      const r = this.map.roomById[me.room];
      if (r) { e.room.textContent = r.name; e.room.classList.remove('show'); void e.room.offsetWidth; e.room.classList.add('show'); }
    }

    e.ghost.hidden = me.alive || g.phase !== 'play';
    if (!me.alive) e.ghost.textContent = me.team === 'good' ? "You're a ghost. You can fly through walls and still finish tasks!" : me.team === 'glitch' ? "You're a ghost. You can still sabotage!" : "You're a ghost. Watch the others!";

    // buttons
    const play = g.phase === 'play' && !g.paused;
    const u = play && !this.mg ? g.useTarget(me) : null;
    const inTube = !!me.inTube;
    this._btn(e.use, !!u || inTube, inTube ? 'Step out' : u ? u.label : 'Use');
    e.report.hidden = !me.alive;
    this._btn(e.report, play && !!g.reportable(me), 'Report');
    e.power.hidden = !(me.alive && (me.role === 'glitch' || me.role === 'detective' || me.role === 'guardian'));
    if (!e.power.hidden) {
      let on = false, cd = '';
      const label = { glitch: 'Petrify', detective: 'Scan', guardian: 'Shield' }[me.role];
      if (me.role === 'glitch') { on = play && me.freezeCd <= 0 && !!g.freezeTarget(me); if (me.freezeCd > 0) cd = Math.ceil(me.freezeCd); }
      else { on = play && !!g.powerTarget(me); if (me.powerUsed) cd = 'used'; }
      this._btn(e.power, on, label, cd);
    }
    if (!e.sab.hidden) {
      const cd = g.sabotage ? '' : g.sabotageCd > 0 ? Math.ceil(g.sabotageCd) : '';
      this._btn(e.sab, play && g.canSabotage(me), 'Sabotage', cd);
    }

    // tube window
    e.tube.hidden = !inTube || !play;
    if (inTube) e.sabMenu.hidden = true;
    if (inTube && play) {
      const key = me.inTube;
      if (e.tube.dataset.at !== key) {
        e.tube.dataset.at = key;
        e.tubeList.innerHTML = '';
        for (const t of this.map.tubesLinked(key)) {
          const b = document.createElement('button');
          b.className = 'pill'; b.textContent = this.map.roomById[t.room].name;
          b.onclick = () => { this.game.moveTube(this.me.id, t.id); this.sound.play('tube'); };
          e.tubeList.appendChild(b);
        }
        $('tube-here').textContent = this.map.roomById[this.map.tubeById[key].room].name;
      }
    } else e.tube.dataset.at = '';

    // sabotage alert
    const s = g.sabotage;
    if (s && g.phase === 'play') {
      e.alert.hidden = false;
      if (s.type === 'lights') e.alert.textContent = me.team === 'glitch' ? 'Lights are out! Helpers can barely see.' : 'Lights out! Turn them on in the Workshop.';
      else e.alert.textContent = `The Star Core is overheating! Cool it down: ${Math.ceil(s.t)}s`;
      e.alert.className = s.type === 'overheat' ? 'hot' : 'dark';
      e.vignette.className = s.type === 'overheat' ? 'hot' : '';
      if (s.type === 'overheat') {
        this.beepT = (this.beepT || 0) - dt;
        if (this.beepT <= 0) { this.sound.play('beep'); this.beepT = s.t < 15 ? 0.5 : 1; }
      }
    } else { e.alert.hidden = true; e.vignette.className = ''; }

    // toasts
    this.toastT -= dt;
    if (this.toastT <= 0) {
      e.toast.classList.remove('show');
      if (this.toasts.length) {
        const t = this.toasts.shift();
        e.toast.textContent = t.text; e.toast.className = 'show ' + t.kind;
        this.toastT = 2.8;
      }
    }

    this.miniT -= dt;
    if (this.miniT <= 0) { this.miniT = 0.1; this._drawMini(); if (!e.big.hidden) this._drawBig(); }
  }

  _btn(b, on, label, cd = '') {
    b.disabled = !on;
    const lb = b.querySelector('b');
    if (lb.textContent !== label) lb.textContent = label;
    const c = b.querySelector('.cd');
    const cdText = cd === '' ? '' : String(cd);
    if (c.textContent !== cdText) c.textContent = cdText;
  }

  // ---------- maps ----------
  _drawBase(s) {
    const c = document.createElement('canvas'); c.width = W * s; c.height = H * s;
    const x = c.getContext('2d'), map = this.map;
    for (let z = 0; z < H; z++) for (let cx = 0; cx < W; cx++) {
      const v = map.cell(cx, z);
      if (v === WALL) continue;
      x.fillStyle = v === PROP ? '#b9aed6' : map.roomAt(cx + 0.5, z + 0.5).floor;
      x.fillRect(cx * s, z * s, s, s);
    }
    return c;
  }
  _markers(x, s, big) {
    const g = this.game, me = this.me, map = this.map;
    if (me.team === 'glitch' || me.role === 'mechanic') {
      x.fillStyle = '#2aa89a';
      for (const t of map.tubes) { x.beginPath(); x.arc(t.wx * s, t.wz * s, s * (big ? 0.7 : 0.9), 0, 7); x.fill(); }
    }
    if (me.team === 'good') {
      for (const t of me.tasks) {
        if (t.done) continue;
        const st = map.stationById[t.id];
        x.fillStyle = '#ffc400'; x.strokeStyle = '#1d2333'; x.lineWidth = big ? 2 : 1;
        x.beginPath(); x.arc(st.x * s, st.z * s, s * (big ? 0.8 : 1.1), 0, 7); x.fill(); x.stroke();
      }
    }
    if (g.sabotage && me.alive) {
      const st = map.stationById[g.sabotage.type === 'lights' ? 'lights' : 'cool'];
      x.fillStyle = '#ff3b3b';
      x.beginPath(); x.arc(st.x * s, st.z * s, s * (big ? 1 : 1.4) * (1 + 0.25 * Math.sin(performance.now() / 120)), 0, 7); x.fill();
    }
    if (!me.alive) {
      for (const a of g.agents) {
        if (a === me || a.inTube) continue;
        x.fillStyle = a.color; x.globalAlpha = a.alive ? 1 : 0.4;
        x.beginPath(); x.arc(a.x * s, a.z * s, s * 0.7, 0, 7); x.fill();
      }
      x.globalAlpha = 1;
    }
    // me
    x.fillStyle = me.color; x.strokeStyle = '#ffffff'; x.lineWidth = big ? 3 : 2;
    x.beginPath(); x.arc(me.x * s, me.z * s, s * (big ? 1 : 1.3), 0, 7); x.fill(); x.stroke();
  }
  _drawMini() {
    const c = this.el.mini, x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    x.drawImage(this._baseMap, 0, 0, c.width, c.height);
    this._markers(x, c.width / W, false);
  }
  _drawBig() {
    const c = this.el.bigCanvas, x = c.getContext('2d'), s = c.width / W;
    x.clearRect(0, 0, c.width, c.height);
    x.imageSmoothingEnabled = false;
    x.drawImage(this._baseMap, 0, 0, c.width, c.height);
    x.fillStyle = 'rgba(29,35,51,0.75)'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `600 ${Math.round(s * 1.25)}px Fredoka, system-ui, sans-serif`;
    for (const r of ROOMS) x.fillText(r.name, (r.x + r.w / 2) * s, (r.z + (r.id === 'hall' ? 1.6 : r.h / 2)) * s);
    this._markers(x, s, true);
  }
}
