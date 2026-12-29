// Meeting screen (chat + voting), the alarm splash, and the "voted out" screen.
import { avatarCanvas } from './avatar.js';
import { ROLES } from './game.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// darken light robot colours (white, yellow) so names stay readable on the light chat bubble
function readable(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
  if (lum < 0.62) return hex;
  const k = lum > 0.85 ? 0.55 : 0.4, m = (c) => Math.round(c * (1 - k) + 29 * k);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

export class MeetingUI {
  constructor(sound) {
    this.sound = sound;
    this.el = {
      root: $('meeting'), title: $('m-title'), sub: $('m-sub'), timer: $('m-timer'), stage: $('m-stage'),
      grid: $('m-grid'), log: $('m-log'), quick: $('m-quick'), pick: $('m-pick'), pickName: $('m-pick-name'),
      skip: $('m-skip'), ghost: $('m-ghost'), skipVotes: $('m-skip-votes'),
      splash: $('splash'), eject: $('eject'), ejectText: $('eject-text'), ejectSub: $('eject-sub'), ejectBot: $('eject-bot'),
    };
    this.sel = null; this.splashT = 0; this.typing = null;
    this.el.skip.onclick = () => this.vote('skip');
    this.el.pick.querySelectorAll('[data-say]').forEach(b => (b.onclick = () => this.sayAbout(b.dataset.say)));
    $('m-vote').onclick = () => { if (this.sel != null) this.vote(this.sel); };
  }

  setGame(game, me) { this.game = game; this.me = me; this.hide(); }
  hide() {
    this.el.root.hidden = true; this.el.splash.hidden = true; this.el.eject.hidden = true;
    this.splashT = 0; this.typing = null;
  }

  onEvent(e) {
    const g = this.game;
    if (e.type === 'meeting') this._start(e);
    else if (e.type === 'chat') { this._chat(e.msg); this.sound.play('chat'); }
    else if (e.type === 'vote') { this._mark(e.voter); this.sound.play('vote'); }
    else if (e.type === 'voteStage') { this._refresh(); this.sound.play('click'); }
    else if (e.type === 'voteResult') this._result(e);
    else if (e.type === 'eject') this._eject(e);
    else if (e.type === 'roundStart' || e.type === 'over') { if (g.phase !== 'eject') this.hide(); }
  }

  _start(e) {
    const g = this.game, el = this.el;
    this.sel = null;
    // splash first
    const caller = g.get(e.caller);
    el.splash.innerHTML = '';
    el.splash.className = e.reason === 'report' ? 'report' : 'bell';
    const h = document.createElement('h1');
    h.textContent = e.reason === 'report' ? 'Stone robot found!' : 'Emergency meeting!';
    const row = document.createElement('div'); row.className = 'splash-row';
    row.appendChild(avatarCanvas(caller.color, caller.hat, {}, 110));
    if (e.victim != null) { const v = g.get(e.victim); row.appendChild(avatarCanvas(v.color, v.hat, { stone: true, sad: true }, 110)); }
    const p = document.createElement('p');
    p.textContent = e.reason === 'report' ? `${caller.name} found ${g.nameOf(e.victim)} turned to stone!` : `${caller.name} rang the bell!`;
    el.splash.append(h, row, p);
    el.splash.hidden = false;
    this.splashT = 2.4;
    this.sound.play(e.reason === 'report' ? 'alarm' : 'bell');

    el.title.textContent = e.reason === 'report' ? `${g.nameOf(e.victim)} was turned to stone!` : 'Emergency meeting';
    el.sub.textContent = e.reason === 'report' ? `Found by ${caller.name}. Who did it?` : `${caller.name} rang the bell. Who is the Glitch?`;
    el.log.innerHTML = '';
    this._buildGrid();
    this._buildQuick();
    this._refresh();
  }

  _buildGrid() {
    const g = this.game, me = this.me, m = g.meeting;
    this.el.grid.innerHTML = '';
    this.cards = {};
    for (const a of g.agents) {
      const b = document.createElement('button');
      b.className = 'card' + (a.alive ? '' : ' out') + (a === me ? ' me' : '');
      b.style.setProperty('--c', a.color);
      b.appendChild(avatarCanvas(a.color, a.hat, { ghost: !a.alive && !!a.ejected, stone: !a.alive && !a.ejected }, 52));
      const info = document.createElement('span'); info.className = 'who';
      info.innerHTML = `<b>${esc(a.name)}${a === me ? ' (you)' : ''}</b><small>${a.alive ? (a.id === m.caller ? 'called the meeting' : '&nbsp;') : a.ejected ? 'flew home' : 'stone'}</small>`;
      b.appendChild(info);
      const st = document.createElement('span'); st.className = 'sticker'; st.textContent = 'Voted'; b.appendChild(st);
      const dots = document.createElement('span'); dots.className = 'dots'; b.appendChild(dots);
      b.onclick = () => this._select(a.id);
      b.disabled = !a.alive;
      this.el.grid.appendChild(b);
      this.cards[a.id] = b;
    }
    this.el.skipVotes.innerHTML = '';
  }

  _buildQuick() {
    const me = this.me, q = this.el.quick;
    q.innerHTML = '';
    const add = (label, msg) => {
      const b = document.createElement('button'); b.className = 'pill'; b.textContent = label;
      b.onclick = () => { if (this.game.say(me.id, msg)) this.sound.play('click'); else this._flash(b); };
      q.appendChild(b);
    };
    const room = this.lastRoomName();
    add(`I was in ${room}`, { kind: 'where', room });
    add("I don't know", { kind: 'skip' });
    // role claims (anyone can claim anything, even the Glitch)
    const claim = document.createElement('select'); claim.className = 'pill'; claim.setAttribute('aria-label', 'Say your role');
    claim.innerHTML = '<option value="">Say my role...</option>' + ['helper', 'detective', 'guardian', 'mechanic'].map(r => `<option value="${r}">I'm the ${ROLES[r].name}</option>`).join('');
    claim.onchange = () => { if (claim.value) { this.game.say(me.id, { kind: 'claim', role: claim.value }); this.sound.play('click'); } claim.value = ''; };
    q.appendChild(claim);
    // a detective can share scans
    for (const [id, s] of Object.entries(me.scans || {})) {
      const t = this.game.get(+id);
      if (!t.alive) continue;
      add(`I scanned ${t.name}: ${s.result === 'glitch' ? 'Glitch!' : 'good'}`, { kind: s.result === 'glitch' ? 'scanGlitch' : 'scanGood', target: +id });
    }
  }
  lastRoomName() {
    const me = this.me, map = this.game.map;
    for (let i = me.roomLog.length - 1; i >= 0; i--) { const r = map.roomById[me.roomLog[i].room]; if (r && r.id !== 'hall') return r.name; }
    return 'the Meeting Hall';
  }
  _flash(b) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); }

  _select(id) {
    const g = this.game, me = this.me, m = g.meeting;
    if (!m || m.stage === 'result' || !me.alive || id === me.id) return;
    this.sel = this.sel === id ? null : id;
    for (const [k, c] of Object.entries(this.cards)) c.classList.toggle('sel', +k === this.sel);
    this.sound.play('click');
    this._refresh();
  }
  sayAbout(kind) {
    if (this.sel == null) return;
    const g = this.game, m = g.meeting;
    const msg = kind === 'saw' ? { kind: m.victim != null ? 'saw' : 'sawAny', target: this.sel, victim: m.victim, room: m.room } : { kind, target: this.sel };
    if (g.say(this.me.id, msg)) this.sound.play('click');
  }
  vote(target) {
    const g = this.game;
    if (g.castVote(this.me.id, target)) { this.sel = null; for (const c of Object.values(this.cards)) c.classList.remove('sel'); this._refresh(); }
  }

  _chat(msg) {
    const a = this.game.get(msg.from);
    const li = document.createElement('li');
    if (a === this.me) li.className = 'mine';
    li.appendChild(avatarCanvas(a.color, a.hat, {}, 30));
    const t = document.createElement('div');
    t.innerHTML = `<b style="color:${readable(a.color)}">${esc(a.name)}</b>${esc(msg.text)}`;
    li.appendChild(t);
    this.el.log.appendChild(li);
    this.el.log.scrollTop = this.el.log.scrollHeight;
  }
  _mark(voter) { const c = this.cards?.[voter]; if (c) c.classList.add('voted'); this._refresh(); }

  _refresh() {
    const g = this.game, me = this.me, m = g.meeting, el = this.el;
    if (!m) return;
    const canAct = me.alive && m.stage !== 'result';
    const voted = m.votes[me.id] !== undefined;
    el.ghost.hidden = me.alive;
    el.quick.hidden = !canAct;
    el.pick.hidden = !canAct || this.sel == null;
    if (this.sel != null) el.pickName.textContent = g.nameOf(this.sel);
    $('m-vote').hidden = !me.alive || m.stage !== 'vote' || voted;
    $('m-vote').textContent = this.sel != null ? `Vote ${g.nameOf(this.sel)}` : 'Vote';
    el.skip.hidden = !me.alive || m.stage !== 'vote' || voted;
    el.skipVotes.parentElement.hidden = m.stage !== 'result';
    el.stage.textContent = m.stage === 'talk' ? 'Talk time: read the clues!' : m.stage === 'vote' ? (voted || !me.alive ? 'Waiting for votes...' : 'Vote time! Pick a robot or skip.') : 'The votes are in!';
  }

  _result(e) {
    const g = this.game;
    for (const [voter, target] of Object.entries(e.votes)) {
      const a = g.get(+voter);
      const dot = document.createElement('i'); dot.style.background = a.color; dot.title = a.name;
      (target === 'skip' ? this.el.skipVotes : this.cards[target]?.querySelector('.dots'))?.appendChild(dot);
    }
    for (const a of g.agents) if (a.alive && e.votes[a.id] === undefined) {
      const dot = document.createElement('i'); dot.style.background = a.color; this.el.skipVotes.appendChild(dot);
    }
    if (e.out != null) this.cards[e.out]?.classList.add('picked');
    this.sel = null;
    this._refresh();
    this.sound.play('reveal');
  }

  _eject(e) {
    const g = this.game, el = this.el;
    this.el.root.hidden = true;
    el.eject.hidden = false;
    el.ejectBot.innerHTML = '';
    let line1, line2 = '';
    if (e.id != null) {
      const a = g.get(e.id);
      // the voted-out robot flies home in a little rescue pod
      const pod = document.createElement('div'); pod.className = 'pod';
      pod.innerHTML = '<span class="pod-flame"></span><span class="pod-body"></span><span class="pod-win"></span>';
      pod.style.setProperty('--c', a.color);
      pod.querySelector('.pod-win').appendChild(avatarCanvas(a.color, a.hat, { sad: !e.wasGlitch }, 120));
      el.ejectBot.appendChild(pod);
      if (!e.confirm) line1 = `${a.name} flew home in a rescue pod.`;
      else if (e.role === 'prankster') line1 = `${a.name} was the Prankster!`;
      else line1 = e.wasGlitch ? `${a.name} was the Glitch!` : `${a.name} was not the Glitch.`;
      if (e.confirm && e.role !== 'prankster') line2 = e.glitchesLeft === 0 ? 'No Glitches left!' : `${e.glitchesLeft} Glitch${e.glitchesLeft > 1 ? 'es' : ''} still hiding...`;
      if (e.role === 'prankster') line2 = 'That was the plan all along...';
    } else {
      line1 = e.tie ? "It's a tie! Nobody flies home." : 'Nobody was voted out.';
      line2 = e.confirm ? `${e.glitchesLeft} Glitch${e.glitchesLeft > 1 ? 'es' : ''} still hiding...` : '';
    }
    el.ejectText.textContent = ''; el.ejectSub.textContent = '';
    this.typing = { text: line1, sub: line2, i: 0, t: 0 };
    this.sound.play('whoosh');
  }

  update(dt) {
    const g = this.game, m = g?.meeting;
    if (this.splashT > 0) {
      this.splashT -= dt;
      if (this.splashT <= 0) { this.el.splash.hidden = true; if (g.phase === 'meeting') this.el.root.hidden = false; }
    }
    if (m && g.phase === 'meeting') {
      const left = m.stage === 'talk' ? m.talk - m.t : m.stage === 'vote' ? m.talk + m.vote - m.t : 0;
      const txt = m.stage === 'result' ? '' : `${Math.max(0, Math.ceil(left))}s`;
      if (this.el.timer.textContent !== txt) this.el.timer.textContent = txt;
    }
    if (this.typing) {
      const ty = this.typing;
      ty.t += dt;
      const n = Math.min(ty.text.length, Math.floor(ty.t * 24));
      if (n !== ty.i) { ty.i = n; this.el.ejectText.textContent = ty.text.slice(0, n); }
      if (n >= ty.text.length && ty.t > ty.text.length / 24 + 0.6 && this.el.ejectSub.textContent !== ty.sub) this.el.ejectSub.textContent = ty.sub;
    }
  }
}
