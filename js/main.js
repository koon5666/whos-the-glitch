// Boot, menu, game loop and screen flow.
import { Game, COLORS, HATS, ROLES } from './game.js';
import { GameMap } from './map.js';
import { Renderer } from './render.js';
import { Hud } from './hud.js';
import { MeetingUI } from './meeting.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { avatarCanvas } from './avatar.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HAT_NAMES = { none: 'No hat', party: 'Party', crown: 'Crown', tophat: 'Top hat', propeller: 'Propeller', bow: 'Bow', chef: 'Chef' };
const MEET = { short: { talk: 10, vote: 25, name: 'Short' }, normal: { talk: 15, vote: 30, name: 'Normal' }, long: { talk: 25, vote: 45, name: 'Long' } };
const DEF = {
  name: 'Player', color: 'Red', hat: 'party', total: 8, glitches: 1, difficulty: 'easy', myRole: 'random',
  roles: { detective: true, guardian: true, mechanic: true, prankster: true }, tasks: 4, meet: 'normal', confirm: true,
};

function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('wtg.settings') || '{}') || {}; } catch { s = {}; }
  const o = { ...DEF, ...s, roles: { ...DEF.roles, ...(s.roles || {}) } };
  if (!COLORS.some(c => c.name === o.color)) o.color = DEF.color;
  if (!HATS.includes(o.hat)) o.hat = DEF.hat;
  o.total = Math.min(10, Math.max(5, o.total | 0 || 8));
  if (!['easy', 'normal', 'hard'].includes(o.difficulty)) o.difficulty = 'easy';
  if (!MEET[o.meet]) o.meet = 'normal';
  if (o.myRole !== 'random' && !ROLES[o.myRole]) o.myRole = 'random';
  return o;
}
function saveSettings() { try { localStorage.setItem('wtg.settings', JSON.stringify(S)); } catch { /* private mode */ } }

const S = loadSettings();
const map = new GameMap();
const sound = new Sound();
const canvas = $('view');
let renderer, hud, meetingUI, input;
let game = null, me = null, state = 'menu', endT = 0, last = performance.now();

async function boot() {
  // wait (a little) for the font so the floor labels use it
  try { await Promise.race([document.fonts.load('600 40px Fredoka'), new Promise(r => setTimeout(r, 1500))]); } catch { /* offline */ }
  renderer = new Renderer(canvas, map, $('labels'));
  hud = new Hud(sound);
  meetingUI = new MeetingUI(sound);
  input = new Input(canvas, $('joystick'), {
    action: onAction,
    rotate: (dx, dy) => renderer.rotate(dx, dy),
    zoom: (d) => renderer.zoom(d),
  });
  onResize();
  addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'game' && game && !game.paused && game.phase !== 'over') setPaused(true); });
  buildMenu();
  renderer.showcase(colorHex(S.color), S.hat);
  $('boot').remove();
  requestAnimationFrame(frame);
}

function onResize() {
  renderer.resize(innerWidth, innerHeight);
}
const colorHex = (name) => (COLORS.find(c => c.name === name) || COLORS[0]).hex;

// ---------------- menu ----------------
function buildMenu() {
  const name = $('opt-name');
  name.value = S.name;
  name.oninput = () => { S.name = name.value.replace(/[<>]/g, '').slice(0, 12); saveSettings(); };

  const sw = $('opt-colors');
  sw.innerHTML = '';
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.className = 'swatch'; b.style.background = c.hex; b.setAttribute('aria-label', c.name); b.title = c.name;
    b.onclick = () => { S.color = c.name; saveSettings(); refreshMenu(); renderer.showcase(c.hex, S.hat); sound.start(); sound.play('click'); };
    b.dataset.v = c.name;
    sw.appendChild(b);
  }
  const hats = $('opt-hats');
  hats.innerHTML = '';
  for (const h of HATS) {
    const b = document.createElement('button');
    b.className = 'chip'; b.textContent = HAT_NAMES[h]; b.dataset.v = h;
    b.onclick = () => { S.hat = h; saveSettings(); refreshMenu(); renderer.showcase(colorHex(S.color), h); sound.start(); sound.play('click'); };
    hats.appendChild(b);
  }
  const seg = (id, items, key) => {
    const el = $(id); el.innerHTML = '';
    for (const [v, label] of items) {
      const b = document.createElement('button'); b.textContent = label; b.dataset.v = v;
      b.onclick = () => { S[key] = typeof S[key] === 'number' ? +v : v; saveSettings(); refreshMenu(); sound.play('click'); };
      el.appendChild(b);
    }
  };
  seg('opt-glitches', [[1, 'One'], [2, 'Two']], 'glitches');
  seg('opt-diff', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Tricky']], 'difficulty');
  seg('opt-tasks', [[3, '3'], [4, '4'], [5, '5']], 'tasks');
  seg('opt-meet', Object.entries(MEET).map(([k, v]) => [k, v.name]), 'meet');
  $('bots-minus').onclick = () => { S.total = Math.max(5, S.total - 1); saveSettings(); refreshMenu(); };
  $('bots-plus').onclick = () => { S.total = Math.min(10, S.total + 1); saveSettings(); refreshMenu(); };
  const role = $('opt-role');
  role.innerHTML = '<option value="random">Surprise me!</option>' + Object.entries(ROLES).map(([k, r]) => `<option value="${k}">${r.name}</option>`).join('');
  role.onchange = () => { S.myRole = role.value; saveSettings(); };
  const roles = $('opt-roles');
  roles.innerHTML = '';
  for (const r of ['detective', 'guardian', 'mechanic', 'prankster']) {
    const b = document.createElement('button');
    b.className = 'chip'; b.textContent = ROLES[r].name; b.dataset.v = r;
    b.onclick = () => { S.roles[r] = !S.roles[r]; saveSettings(); refreshMenu(); sound.play('click'); };
    roles.appendChild(b);
  }
  const conf = $('opt-confirm');
  conf.onchange = () => { S.confirm = conf.checked; saveSettings(); };

  $('play').onclick = () => startGame();
  $('how-btn').onclick = () => { sound.start(); $('how').hidden = false; };
  $('how').querySelector('[data-close]').onclick = () => ($('how').hidden = true);
  $('again').onclick = () => startGame();
  $('to-menu').onclick = () => toMenu();
  $('resume').onclick = () => setPaused(false);
  $('pause-how').onclick = () => ($('how').hidden = false);
  $('quit').onclick = () => toMenu();
  $('fullscreen').onclick = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { /* not allowed here */ }
  };
  $('btn-pause').onclick = () => setPaused(true);
  const snd = $('btn-sound');
  const sndText = () => (snd.textContent = sound.muted ? 'Sound off' : 'Sound on');
  snd.onclick = () => { sound.setMuted(!sound.muted); sndText(); };
  sndText();
  refreshMenu();
}

function refreshMenu() {
  const mark = (id, v) => $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', String(b.dataset.v) === String(v)));
  mark('opt-colors', S.color);
  mark('opt-hats', S.hat);
  mark('opt-glitches', S.glitches);
  mark('opt-diff', S.difficulty);
  mark('opt-tasks', S.tasks);
  mark('opt-meet', S.meet);
  $('opt-bots').textContent = S.total;
  $('opt-role').value = S.myRole;
  $('opt-roles').querySelectorAll('button').forEach(b => b.classList.toggle('on', !!S.roles[b.dataset.v]));
  $('opt-confirm').checked = !!S.confirm;
  const two = $('opt-glitches').querySelector('[data-v="2"]');
  two.disabled = S.total < 7;
  if (S.total < 7 && S.glitches > 1) { S.glitches = 1; mark('opt-glitches', 1); }
  $('opt-roles').querySelector('[data-v="prankster"]').title = S.total < 7 ? 'The Prankster joins when there are 7 or more robots' : '';
  // you can only pick the Prankster role with 7 or more robots
  const pr = $('opt-role').querySelector('[value="prankster"]');
  pr.disabled = S.total < 7;
  pr.textContent = S.total < 7 ? 'Prankster (7+ robots)' : 'Prankster';
  if (S.total < 7 && S.myRole === 'prankster') { S.myRole = 'random'; $('opt-role').value = 'random'; saveSettings(); }
}

function toMenu() {
  state = 'menu';
  game = null; me = null;
  setPaused(false, true);
  for (const id of ['hud', 'intro', 'end', 'meeting', 'splash', 'eject', 'task-window', 'tube-window', 'sabotage-menu', 'bigmap']) $(id).hidden = true;
  hud.closeTask(false);
  $('labels').querySelectorAll('.tag,.mark').forEach(e => (e.style.display = 'none'));
  $('menu').hidden = false;
  renderer.showcase(colorHex(S.color), S.hat);
}

// ---------------- game ----------------
function startGame() {
  sound.start();
  saveSettings();
  const meet = MEET[S.meet];
  game = new Game({
    seed: (Math.random() * 2 ** 31) | 0,
    human: { name: (S.name || 'Player').trim() || 'Player', color: S.color, hat: S.hat },
    bots: S.total - 1, glitches: S.glitches, difficulty: S.difficulty, myRole: S.myRole, roles: { ...S.roles },
    tasksEach: S.tasks, talkTime: meet.talk, voteTime: meet.vote, confirmEjects: S.confirm,
  }, map);
  me = game.human;
  renderer.hideShowcase();
  renderer.setupGame(game);
  hud.setGame(game, me, map);
  meetingUI.setGame(game, me);
  input.clear();
  for (const id of ['menu', 'end', 'how', 'pause', 'hud']) $(id).hidden = true;
  $('confetti').innerHTML = '';
  showIntro();
  state = 'game'; endT = 0;
}

function showIntro() {
  const r = ROLES[me.role];
  const el = $('intro');
  el.className = 'screen ' + me.team;
  $('intro-small').textContent = me.team === 'glitch' ? 'Shhh... your secret role is' : 'Your role is';
  $('intro-role').textContent = (me.role === 'helper' ? 'Helper' : r.name);
  $('intro-desc').textContent = r.desc;
  const bot = $('intro-bot'); bot.innerHTML = ''; bot.appendChild(avatarCanvas(me.color, me.hat, {}, 130));
  let extra = '';
  if (me.team === 'glitch') {
    const mates = game.agents.filter(a => a !== me && a.team === 'glitch');
    extra = mates.length ? `Your Glitch buddy: ${mates.map(a => a.name).join(', ')}. Press Q to use your Petrify Ray, G to sabotage.` : 'Press Q to zap a robot with your Petrify Ray. Press G to sabotage. Use teleporters to sneak away!';
  } else if (me.role === 'detective') extra = 'Walk up to a robot and press Q to scan it.';
  else if (me.role === 'guardian') extra = 'Walk up to a robot and press Q to give it a shield.';
  else if (me.role === 'mechanic') extra = 'Stand on a teleporter and press E to beam away.';
  else if (me.role === 'prankster') extra = 'Act a little sneaky... but not too much!';
  else extra = `There ${game.opts.glitches > 1 ? 'are 2 Glitches' : 'is 1 Glitch'} hiding among ${game.agents.length} robots.`;
  $('intro-extra').textContent = extra;
  el.hidden = false;
  sound.play(me.team === 'glitch' ? 'reveal' : 'done');
}

function setPaused(on, silent) {
  if (!game) { $('pause').hidden = true; return; }
  if (on && game.phase === 'over') return;
  game.paused = on;
  $('pause').hidden = !on;
  input.clear();
  if (!silent) sound.play('click');
}

function onAction(name) {
  if (name === 'pause') {
    if (!$('how').hidden) { $('how').hidden = true; return; }
    if (state !== 'game' || !game) return;
    if (hud.mg) { hud.closeTask(true); return; }
    if (!$('bigmap').hidden) { $('bigmap').hidden = true; return; }
    if (!$('sabotage-menu').hidden) { $('sabotage-menu').hidden = true; return; }
    setPaused(!game.paused);
    return;
  }
  if (state === 'game' && game && !game.paused) hud.action(name);
}

function handle(e) {
  const ejectShowing = !$('eject').hidden; // read before the meeting screen hides it
  renderer.onEvent(e, game, me);
  hud.onEvent(e);
  meetingUI.onEvent(e);
  switch (e.type) {
    case 'play': $('intro').hidden = true; hud.show(true); break;
    case 'freeze': if (e.victim === me.id || e.killer === me.id || game.canSee(me, e.x, e.z)) sound.play('freeze'); break;
    case 'shieldBlock': { const v = game.get(e.victim); if (e.victim === me.id || game.canSee(me, v.x, v.z)) sound.play('shield'); break; }
    case 'tube': if (e.agent !== me.id && game.canSee(me, e.x, e.z)) sound.play('tube'); break;
    case 'meeting': hud.show(false); input.clear(); break;
    case 'roundStart': meetingUI.hide(); hud.show(true); break;
    case 'over': hud.show(false); endT = ejectShowing ? 0.01 : 1.6; break;
  }
}

function showEnd() {
  const w = game.winner;
  const won = w.team === 'solo' ? w.who === me.id : w.team === me.team;
  meetingUI.hide();
  $('hud').hidden = true;
  $('end-you').textContent = won ? 'You won!' : 'Nice try!';
  $('end-title').textContent = w.team === 'good' ? 'Helpers win!' : w.team === 'glitch' ? (game.opts.glitches > 1 ? 'The Glitches win!' : 'The Glitch wins!') : 'The Prankster wins!';
  $('end-title').className = w.team;
  $('end-reason').textContent = w.reason;
  const list = $('end-list'); list.innerHTML = '';
  for (const a of game.agents) {
    const row = document.createElement('div');
    row.className = 'end-bot ' + a.team + (a === me ? ' me' : '');
    row.appendChild(avatarCanvas(a.color, a.hat, { ghost: !a.alive && !!a.ejected, stone: !a.alive && !a.ejected }, 46));
    const t = document.createElement('span');
    t.innerHTML = `<b>${esc(a.name)}${a === me ? ' (you)' : ''}</b><small>${ROLES[a.role].name}${a.alive ? '' : a.ejected ? ', flew home' : ', turned to stone'}</small>`;
    row.appendChild(t);
    list.appendChild(row);
  }
  $('end').hidden = false;
  sound.play(won ? 'win' : 'lose');
  const cf = $('confetti'); cf.innerHTML = '';
  if (won && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const cols = ['#ff4d4d', '#ffd23f', '#3d7bff', '#2fbf5b', '#ff6fb5', '#9b5cff'];
    for (let i = 0; i < 60; i++) {
      const p = document.createElement('i');
      p.style.left = Math.random() * 100 + '%'; p.style.background = cols[i % cols.length];
      p.style.animationDelay = (Math.random() * 1.5).toFixed(2) + 's'; p.style.animationDuration = (2.5 + Math.random() * 2).toFixed(2) + 's';
      cf.appendChild(p);
    }
  }
}

// ---------------- loop ----------------
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  try {
    input.setEnabled(state === 'game' && !!game && game.phase === 'play' && !game.paused && $('how').hidden);
    if (state === 'game' && game) {
      const busy = !!me.busy || !!me.inTube || !!hud.mg;
      if (game.phase === 'play' && !game.paused && !busy) {
        const mv = input.move(), b = renderer.moveBasis();
        me.input.x = b.rx * mv.x + b.fx * mv.y;
        me.input.z = b.rz * mv.x + b.fz * mv.y;
      } else { me.input.x = 0; me.input.z = 0; }
      game.update(dt);
      for (const e of game.drainEvents()) handle(e);
      renderer.sync(game, me, game.paused ? 0 : dt);
      hud.update(game.paused ? 0 : dt);
      meetingUI.update(game.paused ? 0 : dt);
      if (endT > 0) { endT -= dt; if (endT <= 0) showEnd(); }
    } else renderer.menuSync(dt);
    renderer.render();
  } catch (err) {
    console.error(err);
  }
  requestAnimationFrame(frame);
}

// test hook (used by the automated browser tests)
window.__wtg = { get game() { return game; }, get me() { return me; }, get hud() { return hud; }, get renderer() { return renderer; }, startGame, toMenu, settings: S };

boot();
