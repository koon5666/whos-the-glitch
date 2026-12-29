// Real-Chrome check of the whole game flow. Needs the game served at BASE.
// Run: node test/e2e.test.mjs   (BASE defaults to http://127.0.0.1:8981/)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8981/';
const SHOTS = new URL('./shots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const errors = [];
const results = [];
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); if (!cond) process.exitCode = 1; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-first-run', '--no-default-browser-check', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});

async function open(w, h, touch = false) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  page.on('pageerror', e => errors.push(`[${w}] pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`[${w}] console: ${m.text()}`); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !document.getElementById('boot'), { timeout: 20000 });
  return page;
}
const G = (page, fn, ...a) => page.evaluate(fn, ...a);

// ---------- desktop run ----------
{
  const page = await open(1280, 800);
  await sleep(800);
  await page.screenshot({ path: SHOTS + 'menu-desktop.png' });
  ok('menu visible', await G(page, () => !document.getElementById('menu').hidden));

  // choose things in the menu with real clicks
  await page.click('#opt-colors .swatch[data-v="Blue"]');
  await page.click('#opt-hats [data-v="crown"]');
  await page.click('#more summary');
  await page.select('#opt-role', 'helper');
  await page.click('#play');
  await sleep(500);
  ok('intro shown', await G(page, () => !document.getElementById('intro').hidden));
  await page.screenshot({ path: SHOTS + 'intro.png' });
  await page.waitForFunction(() => window.__wtg.game?.phase === 'play', { timeout: 10000 });
  await sleep(300);
  ok('hud shown', await G(page, () => !document.getElementById('hud').hidden));
  ok('role is helper', await G(page, () => window.__wtg.me.role === 'helper'));
  ok('colour + hat kept', await G(page, () => window.__wtg.me.colorName === 'Blue' && window.__wtg.me.hat === 'crown'));

  // walk forward with the keyboard
  const p0 = await G(page, () => ({ x: window.__wtg.me.x, z: window.__wtg.me.z }));
  await page.keyboard.down('KeyW'); await sleep(900); await page.keyboard.up('KeyW');
  const p1 = await G(page, () => ({ x: window.__wtg.me.x, z: window.__wtg.me.z }));
  ok('W walks', Math.hypot(p1.x - p0.x, p1.z - p0.z) > 1.5, JSON.stringify([p0, p1]));
  await page.screenshot({ path: SHOTS + 'play.png' });

  // drag the camera
  const yaw0 = await G(page, () => window.__wtg.renderer.yaw);
  await page.mouse.move(640, 400); await page.mouse.down(); await page.mouse.move(760, 420, { steps: 5 }); await page.mouse.up();
  ok('drag turns camera', await G(page, (y) => window.__wtg.renderer.yaw !== y, yaw0));

  // go to a task, press E, solve the mini-game
  const task = await G(page, () => { const g = window.__wtg.game, me = window.__wtg.me; const t = me.tasks.find(t => !t.done); const s = g.map.stationById[t.id]; me.x = s.x; me.z = s.z; return t.id; });
  await sleep(250);
  await page.keyboard.press('KeyE');
  await sleep(300);
  ok('task window opens', await G(page, () => !document.getElementById('task-window').hidden), task);
  await page.screenshot({ path: SHOTS + 'task.png' });
  await G(page, () => window.__wtg.hud.mg.solve());
  await sleep(1500);
  ok('task counted', await G(page, (id) => window.__wtg.me.tasks.find(t => t.id === id).done, task));
  ok('task window closed', await G(page, () => document.getElementById('task-window').hidden));

  // close button cancels
  const task2 = await G(page, () => { const g = window.__wtg.game, me = window.__wtg.me; const t = me.tasks.find(t => !t.done); const s = g.map.stationById[t.id]; me.x = s.x; me.z = s.z; return t.id; });
  await sleep(250); await page.keyboard.press('KeyE'); await sleep(300);
  await page.click('#tw-close'); await sleep(200);
  ok('close cancels task', await G(page, (id) => !window.__wtg.me.busy && !window.__wtg.me.tasks.find(t => t.id === id).done && document.getElementById('task-window').hidden, task2));

  // ring the bell -> meeting
  await G(page, () => { const me = window.__wtg.me; me.x = 28; me.z = 18.9; window.__wtg.game.meetingCd = 0; window.__wtg.game.sabotage = null; });
  await sleep(250);
  await page.keyboard.press('KeyE');
  await sleep(400);
  ok('meeting started', await G(page, () => window.__wtg.game.phase === 'meeting'));
  await page.screenshot({ path: SHOTS + 'splash.png' });
  await sleep(2600);
  ok('meeting panel', await G(page, () => !document.getElementById('meeting').hidden));
  // quick chat + select a card + accuse
  await page.click('#m-quick .pill');
  const other = await G(page, () => window.__wtg.game.agents.find(a => !a.human && a.alive).id);
  await page.click(`#m-grid .card:nth-child(${other + 1})`);
  await sleep(200);
  await page.click('#m-pick [data-say="accuse"]');
  await sleep(1500);
  await page.screenshot({ path: SHOTS + 'meeting.png' });
  ok('chat has lines', await G(page, () => document.querySelectorAll('#m-log li').length >= 2));
  // wait for vote stage, then vote skip
  await page.waitForFunction(() => window.__wtg.game.meeting?.stage === 'vote', { timeout: 30000 });
  await sleep(300);
  await page.click('#m-skip');
  ok('my vote counted', await G(page, () => window.__wtg.game.meeting.votes[window.__wtg.me.id] === 'skip'));
  await page.waitForFunction(() => window.__wtg.game.phase === 'eject', { timeout: 45000 });
  await sleep(1800);
  await page.screenshot({ path: SHOTS + 'eject.png' });
  await page.waitForFunction(() => ['play', 'over'].includes(window.__wtg.game.phase), { timeout: 15000 });
  await sleep(500);
  const ph = await G(page, () => window.__wtg.game.phase);
  ok('back to play or game over after vote', ph === 'play' || ph === 'over', ph);
  if (ph === 'play') ok('hud back', await G(page, () => !document.getElementById('hud').hidden));

  // pause with Esc
  if (ph === 'play') {
    await page.keyboard.press('Escape'); await sleep(200);
    ok('pause opens', await G(page, () => !document.getElementById('pause').hidden && window.__wtg.game.paused));
    await page.click('#resume'); await sleep(200);
    ok('resume', await G(page, () => !window.__wtg.game.paused));
  }

  // finish the game: let the team win by tasks
  await G(page, () => { const g = window.__wtg.game; if (g.phase !== 'over') { for (const a of g.agents) for (const t of a.tasks) t.done = true; g.checkWin(); } });
  await sleep(2500);
  ok('end screen', await G(page, () => !document.getElementById('end').hidden));
  await page.screenshot({ path: SHOTS + 'end.png' });
  await page.click('#again');
  await sleep(600);
  ok('play again restarts', await G(page, () => ['intro', 'play'].includes(window.__wtg.game.phase) && document.getElementById('end').hidden));
  await page.close();
}

// ---------- glitch run: freeze, tube, sabotage ----------
{
  const page = await open(1280, 800);
  await G(page, () => { window.__wtg.settings.myRole = 'glitch'; });
  await page.click('#play');
  await page.waitForFunction(() => window.__wtg.game?.phase === 'play', { timeout: 10000 });
  ok('I am the glitch', await G(page, () => window.__wtg.me.role === 'glitch'));
  // tube (checked first: after a freeze a bot may call a meeting)
  ok('still playing before tube', await G(page, () => window.__wtg.game.phase === 'play'));
  await G(page, () => { const g = window.__wtg.game, me = window.__wtg.me, t = g.map.tubes[0]; me.x = t.wx; me.z = t.wz; });
  await sleep(150);
  await page.keyboard.press('KeyE'); await sleep(300);
  ok('tube enter', await G(page, () => !!window.__wtg.me.inTube && !document.getElementById('tube-window').hidden));
  await page.screenshot({ path: SHOTS + 'tube.png' });
  await page.click('#tube-list .pill'); await sleep(200);
  await page.keyboard.press('KeyE'); await sleep(200);
  ok('tube travel + exit', await G(page, () => !window.__wtg.me.inTube && window.__wtg.me.x > 10));
  // sabotage lights
  await G(page, () => { const g = window.__wtg.game; g.sabotageCd = 0; g.playTime = 99; g.sabotage = null; });
  await page.keyboard.press('KeyG'); await sleep(200);
  await page.click('#sabotage-menu [data-sab="lights"]'); await sleep(400);
  ok('sabotage lights', await G(page, () => window.__wtg.game.sabotage?.type === 'lights'));
  await page.screenshot({ path: SHOTS + 'lights.png' });
  // freeze the nearest robot
  const froze = await G(page, () => {
    const g = window.__wtg.game, me = window.__wtg.me;
    const v = g.agents.find(a => a !== me && a.team !== 'glitch' && a.alive);
    me.x = v.x + 1; me.z = v.z; me.freezeCd = 0; v.shielded = false;
    return v.id;
  });
  await sleep(100);
  await page.keyboard.press('KeyQ');
  await sleep(400);
  ok('Q freezes', await G(page, (id) => !window.__wtg.game.agents[id].alive, froze));
  await page.screenshot({ path: SHOTS + 'frozen.png' });
  // let the game run with bots for a while (catches errors in long play)
  await G(page, () => { const g = window.__wtg.game; for (let i = 0; i < 30 * 90 && g.phase === 'play'; i++) g.update(1 / 30); });
  await sleep(2000);
  await page.close();
}

// ---------- phone (touch) ----------
{
  const page = await open(390, 844, true);
  await sleep(600);
  await page.screenshot({ path: SHOTS + 'menu-phone.png' });
  await page.tap('#play');
  await page.waitForFunction(() => window.__wtg.game?.phase === 'play', { timeout: 10000 });
  await sleep(400);
  const p0 = await G(page, () => ({ x: window.__wtg.me.x, z: window.__wtg.me.z }));
  // joystick drag on the left side
  const cdp = await page.createCDPSession();
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await touch('touchStart', 100, 600);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', 100, 600 - i * 10); await sleep(30); }
  await sleep(900);
  await page.screenshot({ path: SHOTS + 'play-phone.png' });
  await touch('touchEnd', 0, 0);
  const p1 = await G(page, () => ({ x: window.__wtg.me.x, z: window.__wtg.me.z }));
  ok('joystick walks', Math.hypot(p1.x - p0.x, p1.z - p0.z) > 1, JSON.stringify([p0, p1]));
  // meeting layout on a phone
  await G(page, () => { const g = window.__wtg.game, me = window.__wtg.me; me.x = 28; me.z = 18.9; g.meetingCd = 0; g.ringBell(me.id); });
  await sleep(3200);
  await page.screenshot({ path: SHOTS + 'meeting-phone.png' });
  ok('phone meeting panel', await G(page, () => !document.getElementById('meeting').hidden));
  const overflow = await G(page, () => document.documentElement.scrollWidth > innerWidth + 1);
  ok('no sideways overflow', !overflow);
  await page.close();
}

await browser.close();
for (const r of results) console.log(r.join('  '));
if (errors.length) { console.log('\nERRORS:\n' + [...new Set(errors)].join('\n')); process.exitCode = 1; }
console.log(process.exitCode ? '\nE2E FAIL' : '\nE2E PASS');
