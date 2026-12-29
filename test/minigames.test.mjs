// Automated test for js/tasks.js: plays every minigame with real pointer input in real Chrome.
//
//   PATH=~/.local/node/bin:$PATH node test/minigames.test.mjs
//
// Starts its own static server (python3 -m http.server on a free 127.0.0.1 port) and stops it at the end.
// For each minigame, at 390x700 (touch) and 1280x800 (mouse):
//   (a) plays it with real input, reading the puzzle state from the DOM,
//   (b) checks onDone fired exactly once (and the module stopped its timers / frames afterwards),
//   (c) opens it again, closes it midway, waits 1 s: host empty, no onDone, nothing of the module still running,
//   (d) no console errors / page errors.
// Also at 360x560: layout check + solve(). Screenshots: test/shots/<id>-390.png (+ -1280.png).

import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'test', 'shots');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class Fail extends Error {}
const assert = (cond, msg) => {
  if (!cond) throw new Fail(msg);
};

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function startServer() {
  const port = await freePort();
  const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${base}/test/minigames.html`);
      if (r.ok) return { child, base, port };
    } catch (_) {
      /* not up yet */
    }
    await sleep(100);
  }
  child.kill('SIGTERM');
  throw new Error('static server did not start');
}

/* Runs in the page before any script: tracks timers, frames, window/document listeners and
   ResizeObservers created by js/tasks.js so the test can prove close() stops all of them. */
function instrument() {
  const T = { raf: new Set(), to: new Set(), iv: new Set(), lis: [], ro: new Set() };
  const mine = () => (new Error().stack || '').includes('/js/tasks.js');
  const oRaf = window.requestAnimationFrame.bind(window);
  const oCaf = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    if (!mine()) return oRaf(cb);
    const id = oRaf((t) => {
      T.raf.delete(id);
      cb(t);
    });
    T.raf.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    T.raf.delete(id);
    return oCaf(id);
  };
  const oST = window.setTimeout.bind(window);
  const oCT = window.clearTimeout.bind(window);
  window.setTimeout = (fn, ms, ...a) => {
    if (!mine()) return oST(fn, ms, ...a);
    const id = oST((...x) => {
      T.to.delete(id);
      fn(...x);
    }, ms, ...a);
    T.to.add(id);
    return id;
  };
  window.clearTimeout = (id) => {
    T.to.delete(id);
    return oCT(id);
  };
  const oSI = window.setInterval.bind(window);
  const oCI = window.clearInterval.bind(window);
  window.setInterval = (fn, ms, ...a) => {
    const id = oSI(fn, ms, ...a);
    if (mine()) T.iv.add(id);
    return id;
  };
  window.clearInterval = (id) => {
    T.iv.delete(id);
    return oCI(id);
  };
  const oAdd = EventTarget.prototype.addEventListener;
  const oRem = EventTarget.prototype.removeEventListener;
  const capOf = (o) => !!(o === true || (o && o.capture));
  EventTarget.prototype.addEventListener = function (type, fn, opt) {
    if ((this === window || this === document) && mine()) T.lis.push({ target: this, type, fn, cap: capOf(opt) });
    return oAdd.call(this, type, fn, opt);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, opt) {
    const i = T.lis.findIndex((l) => l.target === this && l.type === type && l.fn === fn && l.cap === capOf(opt));
    if (i >= 0) T.lis.splice(i, 1);
    return oRem.call(this, type, fn, opt);
  };
  if (window.ResizeObserver) {
    const ORO = window.ResizeObserver;
    window.ResizeObserver = class extends ORO {
      constructor(cb) {
        super(cb);
        this.__mine = mine();
      }
      observe(t, o) {
        if (this.__mine) T.ro.add(this);
        return super.observe(t, o);
      }
      disconnect() {
        T.ro.delete(this);
        return super.disconnect();
      }
    };
  }
  window.__T = {
    pending: () => ({ raf: T.raf.size, timeouts: T.to.size, intervals: T.iv.size, listeners: T.lis.length, observers: T.ro.size }),
  };
}

function makeInput(page, touch) {
  const I = {
    touch,
    async tap(x, y) {
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    },
    async down(x, y) {
      if (touch) await page.touchscreen.touchStart(x, y);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
      }
    },
    async move(x, y) {
      if (touch) await page.touchscreen.touchMove(x, y);
      else await page.mouse.move(x, y);
    },
    async up() {
      if (touch) await page.touchscreen.touchEnd();
      else await page.mouse.up();
    },
    async drag(a, b, steps = 10) {
      await I.down(a.x, a.y);
      for (let i = 1; i <= steps; i++) await I.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
      await sleep(30);
      await I.up();
    },
  };
  return I;
}

/* centre points of every element matching sel, plus a few dataset fields */
const points = (page, sel) =>
  page.evaluate((s) => {
    return [...document.querySelectorAll(s)].map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, d: { ...e.dataset }, cls: e.className };
    });
  }, sel);
const one = async (page, sel) => (await points(page, sel))[0] || null;
const stageData = (page) => page.evaluate(() => ({ ...(document.querySelector('#host .mg-stage') || {}).dataset }));
const textOf = (page, sel) => page.evaluate((s) => (document.querySelector(s) || {}).textContent || '', sel);
const hasShake = (page) => page.evaluate(() => !!document.querySelector('#host .mg-shake'));

/* ------------------------------------------------------------------ real-input play, one per minigame */

async function startFlashRecorder(page) {
  // watch the flashes like a kid would: every animation frame, note which pad newly lit up during "Watch..."
  await page.evaluate(() => {
    window.__seq = [];
    window.__recOn = true;
    let prev = new Set();
    let prevPhase = null;
    const loop = () => {
      if (!window.__recOn) return;
      const st = document.querySelector('#host .mg-stage');
      if (st) {
        const ph = st.dataset.phase;
        if (ph === 'watch' && prevPhase !== 'watch') window.__seq = [];
        const lit = new Set([...st.querySelectorAll('.mg-pad.mg-lit')].map((e) => +e.dataset.k));
        if (ph === 'watch') for (const k of lit) if (!prev.has(k)) window.__seq.push(k);
        prev = lit;
        prevPhase = ph;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}


const PLAY = {
  async wires(page, I) {
    let ps = await points(page, '#host .mg-plug');
    const L0 = ps.find((p) => p.d.side === 'L');
    const wrong = ps.find((p) => p.d.side === 'R' && p.d.k !== L0.d.k);
    await I.drag(L0, wrong);
    assert(await hasShake(page), 'wires: a wrong match should shake');
    assert((await points(page, '#host .mg-plug.mg-on')).length === 0, 'wires: a wrong match must not connect');
    for (let n = 0; n < 10; n++) {
      ps = await points(page, '#host .mg-plug');
      const L = ps.find((p) => p.d.side === 'L' && !/mg-on/.test(p.cls));
      if (!L) return;
      const R = ps.find((p) => p.d.side === 'R' && p.d.k === L.d.k);
      if (I.touch && n % 2 === 0) {
        // tap left, then tap right
        await I.tap(L.x, L.y);
        await sleep(80);
        await I.tap(R.x, R.y);
      } else await I.drag(L, R, 12);
      await sleep(120);
      const now = await points(page, '#host .mg-plug.mg-on');
      assert(now.length >= 2, `wires: the ${I.touch && n % 2 === 0 ? 'tap-tap' : 'drag'} match did not connect`);
    }
    throw new Fail('wires: too many tries');
  },

  async rainbow(page, I) {
    const waitPlay = () => page.waitForFunction(() => (document.querySelector('#host .mg-stage') || {}).dataset?.phase === 'play', { timeout: 8000 });
    try {
      await waitPlay();
      let seq = await page.evaluate(() => window.__seq.slice());
      assert(seq.length === 4, `rainbow: watched ${seq.length} flashes, expected 4`);
      assert((await textOf(page, '#host .mg-status')) === 'Your turn!', 'rainbow: should say Your turn!');
      if (!I.touch) {
        const wrongK = [0, 1, 2, 3, 4, 5].find((k) => k !== seq[0]);
        const w = await one(page, `#host .mg-pad[data-k="${wrongK}"]`);
        await I.tap(w.x, w.y);
        assert(await hasShake(page), 'rainbow: a wrong tap should shake');
        assert((await stageData(page)).phase === 'watch', 'rainbow: a wrong tap should replay the sequence');
        await waitPlay();
        const again = await page.evaluate(() => window.__seq.slice());
        assert(JSON.stringify(again) === JSON.stringify(seq), `rainbow: replay ${again} differs from ${seq}`);
        seq = again;
      }
      for (const k of seq) {
        const p = await one(page, `#host .mg-pad[data-k="${k}"]`);
        await I.tap(p.x, p.y);
        await sleep(160);
      }
    } finally {
      await page.evaluate(() => {
        window.__recOn = false;
      });
    }
  },

  async snow(page, I) {
    // comet ice: tap each falling crystal that is fully inside the space box (one entering at the top waits)
    for (let i = 0; i < 60; i++) {
      const f = await page.evaluate(() => {
        const box = document.querySelector('#host .mg-space').getBoundingClientRect();
        for (const e of document.querySelectorAll('#host .mg-ice:not(.mg-caught)')) {
          const r = e.getBoundingClientRect();
          if (r.top >= box.top + 4 && r.bottom <= box.bottom - 12) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
        return document.querySelector('#host .mg-ice:not(.mg-caught)') ? 'wait' : null;
      });
      if (!f) break;
      if (f !== 'wait') await I.tap(f.x, f.y);
      await sleep(90);
    }
    assert((await stageData(page)).caught === '6', 'snow: should have caught 6');
  },

  async sun(page, I) {
    const b = await one(page, '#host .mg-corebtn');
    if (!I.touch) {
      await I.down(b.x, b.y);
      await sleep(250);
      await I.up();
      assert(/early/i.test(await textOf(page, '#host .mg-status')), 'sun: letting go early should say Too early');
      assert(await hasShake(page), 'sun: early release should shake');
    } else {
      await I.down(b.x, b.y);
      await page
        .waitForFunction(() => /much/i.test(document.querySelector('#host .mg-status').textContent), { timeout: 5000 })
        .catch(() => {
          throw new Fail('sun: holding past 100% should say Too much');
        });
      await I.up();
    }
    await page.waitForFunction(() => document.querySelector('#host .mg-stage').dataset.state === 'idle', { timeout: 3000 });
    assert(!(await page.evaluate(() => window.__mg.done)), 'sun: a miss must not finish');
    await I.down(b.x, b.y);
    await page.waitForFunction(() => +document.querySelector('#host .mg-meter').dataset.level >= 0.63, { polling: 'raf', timeout: 4000 });
    await I.up();
    const lvl = +(await page.evaluate(() => document.querySelector('#host .mg-meter').dataset.level));
    assert(lvl >= 0.55 && lvl <= 0.8, `sun: released at ${lvl}`);
  },

  async water(page, I) {
    const pots = await points(page, '#host .mg-pot');
    assert(pots.length === 4, 'water: 4 pots');
    await I.down(pots[0].x, pots[0].y);
    await sleep(350);
    await I.up();
    const p0 = +(await page.evaluate(() => document.querySelector('#host .mg-pot').dataset.prog));
    assert(p0 > 0.2 && p0 < 1, `water: partial hold progress ${p0}`);
    await sleep(300);
    const p1 = +(await page.evaluate(() => document.querySelector('#host .mg-pot').dataset.prog));
    assert(p1 === p0, 'water: letting go keeps the water');
    for (const p of pots) {
      await I.down(p.x, p.y);
      await sleep(1000);
      await I.up();
      await sleep(80);
    }
    assert((await points(page, '#host .mg-pot[data-bloom="1"]')).length === 4, 'water: all 4 should bloom');
  },

  async fans(page, I) {
    for (let i = 0; i < 20; i++) {
      const f = await one(page, '#host .mg-fan:not([data-rot="0"])');
      if (!f) return;
      const before = f.d.rot;
      await I.tap(f.x, f.y);
      await sleep(120);
      if (+before !== 3) {
        const after = await page.evaluate((x, y) => document.elementFromPoint(x, y)?.closest('.mg-fan')?.dataset.rot, f.x, f.y);
        assert(after === String((+before + 1) % 4), `fans: tap should turn ${before} -> ${(+before + 1) % 4}, got ${after}`);
      }
    }
    throw new Fail('fans: too many taps');
  },

  async radio(page, I) {
    const info = await page.evaluate(() => {
      const s = document.querySelector('#host .mg-slider');
      const rail = s.querySelector('.mg-rail').getBoundingClientRect();
      const knob = s.querySelector('.mg-knob').getBoundingClientRect();
      return {
        t: +s.dataset.target,
        rail: { left: rail.left, width: rail.width, y: rail.top + rail.height / 2 },
        knob: { x: knob.left + knob.width / 2, y: knob.top + knob.height / 2 },
      };
    });
    const tx = info.rail.left + info.t * info.rail.width;
    let start = info.knob;
    if (!I.touch) {
      const wv = info.t > 0.5 ? 0.1 : 0.9;
      await I.tap(info.rail.left + wv * info.rail.width, info.rail.y);
      await sleep(120);
      const v = +(await page.evaluate(() => document.querySelector('#host .mg-slider').dataset.value));
      assert(Math.abs(v - wv) < 0.03, `radio: tapping the track should jump the knob (got ${v}, want ${wv})`);
      start = { x: info.rail.left + v * info.rail.width, y: info.rail.y };
    }
    await I.down(start.x, start.y);
    for (let i = 1; i <= 12; i++) await I.move(start.x + ((tx - start.x) * i) / 12, start.y + (i % 2 ? 3 : -3));
    await sleep(900);
    await I.up();
  },

  async boxes(page, I) {
    let triedWrong = false;
    for (let n = 0; n < 8; n++) {
      await page.waitForFunction(() => document.querySelector('#host .mg-box[data-ready="1"]') || document.querySelector('#host .mg-stage[data-done]'), { timeout: 4000 });
      const box = await one(page, '#host .mg-box[data-ready="1"]');
      if (!box) return;
      const bins = await points(page, '#host .mg-bin');
      if (!triedWrong && !I.touch) {
        const w = bins.find((b) => b.d.k !== box.d.k);
        await I.tap(w.x, w.y);
        assert(await hasShake(page), 'boxes: a wrong bin should shake');
        assert((await one(page, '#host .mg-box[data-ready="1"]')) !== null, 'boxes: the box stays after a wrong bin');
        triedWrong = true;
        await sleep(100);
      }
      const right = bins.find((b) => b.d.k === box.d.k);
      await I.tap(right.x, right.y);
      await sleep(60);
    }
  },

  async window(page, I) {
    for (let g = 0; g < 20; g++) {
      const s = await one(page, '#host .mg-smudge[data-clean="0"]');
      if (!s) return;
      if (g === 0 && !I.touch) {
        // two plain taps also clean a spot
        await I.tap(s.x, s.y);
        await sleep(120);
        await I.tap(s.x, s.y);
        await sleep(120);
        const left = (await stageData(page)).left;
        assert(left === '7', `window: two taps should clean one spot (left ${left})`);
        continue;
      }
      const r = s.w / 2;
      await I.down(s.x, s.y);
      for (let i = 0; i < 10; i++) await I.move(s.x + (i % 2 ? 1 : -1) * r * 0.5, s.y + ((i % 3) - 1) * 4);
      await I.up();
      await sleep(60);
    }
    throw new Fail('window: too many rubs');
  },

  async stars(page, I) {
    for (let round = 1; round <= 2; round++) {
      await page.waitForFunction(
        (r) => {
          const s = document.querySelector('#host .mg-stage');
          return s && s.dataset.round === String(r) && s.dataset.ready === '1';
        },
        { timeout: 4000 },
        round,
      );
      const n = (await points(page, '#host .mg-star')).length;
      assert(n >= 5 && n <= 12, `stars: ${n} stars`);
      const ch = await points(page, '#host .mg-choice');
      assert(ch.length === 3 && ch.some((c) => +c.d.n === n), 'stars: 3 choices including the answer');
      if (round === 1 && !I.touch) {
        const w = ch.find((c) => +c.d.n !== n);
        await I.tap(w.x, w.y);
        assert(await hasShake(page), 'stars: a wrong number should shake');
        await sleep(100);
      }
      if (round === 1 && I.touch) {
        const st = await one(page, '#host .mg-star');
        await I.tap(st.x, st.y);
        assert((await points(page, '#host .mg-star.mg-marked')).length === 1, 'stars: tapping a star marks it');
      }
      const c = ch.find((x) => +x.d.n === n);
      await I.tap(c.x, c.y);
      await sleep(100);
    }
  },

  async lights(page, I) {
    if (!I.touch) {
      const on = await one(page, '#host .mg-switch[data-on="1"]');
      if (on) {
        await I.tap(on.x, on.y);
        await sleep(60);
        const now = await page.evaluate((x, y) => document.elementFromPoint(x, y)?.closest('.mg-switch')?.dataset.on, on.x, on.y);
        assert(now === '0', 'lights: tapping an ON switch turns it OFF');
      }
    }
    for (let i = 0; i < 10; i++) {
      const s = await one(page, '#host .mg-switch[data-on="0"]');
      if (!s) return;
      await I.tap(s.x, s.y);
      await sleep(90);
    }
    throw new Fail('lights: too many taps');
  },

  async cool(page, I) {
    const b = await one(page, '#host .mg-coolbtn');
    await I.down(b.x, b.y);
    await sleep(1200);
    await I.up();
    const t1 = +(await stageData(page)).temp;
    assert(t1 > 0.45 && t1 < 0.75, `cool: after 1.2 s the heat is ${t1}`);
    await sleep(500);
    const t2 = +(await stageData(page)).temp;
    assert(t2 === t1, 'cool: letting go pauses (no reset, no change)');
    await I.down(b.x, b.y);
    await sleep(2300);
    await I.up();
  },
};

/* ------------------------------------------------------------------ checks */

async function layoutIssues(page) {
  return page.evaluate(() => {
    const out = [];
    const host = document.getElementById('host');
    const hr = host.getBoundingClientRect();
    const root = host.firstElementChild;
    if (!root || !root.classList.contains('mg-root')) return ['no .mg-root in host'];
    const rr = root.getBoundingClientRect();
    if (rr.left < hr.left - 1 || rr.top < hr.top - 1 || rr.right > hr.right + 1 || rr.bottom > hr.bottom + 1) out.push(`root ${rr.width}x${rr.height} spills out of host ${hr.width}x${hr.height}`);
    if (root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1) out.push(`root content overflows (${root.scrollWidth}x${root.scrollHeight} > ${root.clientWidth}x${root.clientHeight})`);
    const instr = root.querySelector('.mg-instr');
    if (!instr || !instr.textContent.trim()) out.push('no instruction');
    else if (instr.getBoundingClientRect().height > 56) out.push(`instruction takes ${instr.getBoundingClientRect().height}px (more than 2 lines)`);
    const stage = root.querySelector('.mg-stage');
    const sr = stage.getBoundingClientRect();
    const targets = root.querySelectorAll('button, .mg-slider, .mg-glass');
    for (const e of targets) {
      const r = e.getBoundingClientRect();
      if (!r.width || getComputedStyle(e).visibility === 'hidden') continue;
      const name = `${e.className}`.split(' ')[0];
      const moving = e.classList.contains('mg-ice'); // falling crystals pass the edges on purpose (clipped by their box)
      if (!moving && r.left < sr.left - 2 || r.right > sr.right + 2 || r.top < sr.top - 2 || r.bottom > sr.bottom + 2) out.push(`${name} outside the stage`);
      if (Math.min(r.width, r.height) < 47.5) out.push(`${name} target only ${Math.round(r.width)}x${Math.round(r.height)}px`);
    }
    for (const e of root.querySelectorAll('.mg-chip, .mg-sw-label, .mg-btnlabel')) {
      if (e.scrollWidth > e.clientWidth + 1) out.push(`text clipped in ${e.className}`);
    }
    return out;
  });
}

const pending = (page) => page.evaluate(() => window.__T.pending());
const hostKids = (page) => page.evaluate(() => document.getElementById('host').childNodes.length);

async function runGame(page, vp, id, I, errors) {
  const errBefore = errors.length;
  if (id === 'rainbow') await startFlashRecorder(page); // must watch from the very first flash
  await page.evaluate((x) => window.__mg.open(x), id);
  await sleep(vp.shot ? 750 : 350);
  const issues = await layoutIssues(page);
  assert(!issues.length, `layout: ${issues.join('; ')}`);
  await page.screenshot({ path: path.join(SHOTS, `${id}-${vp.name}.png`) });

  // (a) play with real input
  await PLAY[id](page, I);

  // (b) onDone exactly once, after the Done! moment, and the module went quiet
  await page.waitForFunction(() => window.__mg.done >= 1, { timeout: 4000 }).catch(() => {
    throw new Fail('onDone did not fire after playing');
  });
  assert(await page.evaluate(() => !!document.querySelector('#host .mg-done')), 'no Done! overlay');
  await sleep(700);
  assert((await page.evaluate(() => window.__mg.done)) === 1, 'onDone fired more than once');
  const sfx = await page.evaluate(() => window.__mg.sfx);
  assert(sfx.filter((s) => s === 'done').length === 1, `sfx 'done' played ${sfx.filter((s) => s === 'done').length} times`);
  assert(sfx.every((s) => ['click', 'good', 'bad', 'done'].includes(s)), `unknown sfx name in ${sfx}`);
  const quiet = await pending(page);
  assert(quiet.raf === 0 && quiet.timeouts === 0 && quiet.intervals === 0, `still running after finish: ${JSON.stringify(quiet)}`);
  await page.evaluate(() => window.__mg.close());
  assert((await hostKids(page)) === 0, 'host not empty after close()');
  const p0 = await pending(page);
  assert(Object.values(p0).every((v) => v === 0), `left behind after close: ${JSON.stringify(p0)}`);

  // (c) open again, close midway (while a pointer is still down), nothing may survive
  await page.evaluate((x) => window.__mg.open(x), id);
  await sleep(400);
  const st = await one(page, '#host .mg-stage');
  const target = (await one(page, '#host button, #host .mg-slider, #host .mg-glass')) || st;
  await I.down(target.x, target.y);
  await sleep(250);
  await page.evaluate(() => window.__mg.close());
  await I.move(vp.width - 4, vp.height - 4); // let go away from the bench buttons (a tap there would open a game)
  await I.up();
  await sleep(1000);
  assert((await hostKids(page)) === 0, 'host not empty after a midway close()');
  assert((await page.evaluate(() => window.__mg.done)) === 0, 'onDone fired after close()');
  const p1 = await pending(page);
  assert(Object.values(p1).every((v) => v === 0), `still running after a midway close: ${JSON.stringify(p1)}`);

  // (d) no errors during this game
  assert(errors.length === errBefore, `console/page errors: ${errors.slice(errBefore).join(' | ')}`);
}

async function runSolve(page, id, errors) {
  const errBefore = errors.length;
  await page.evaluate((x) => window.__mg.open(x), id);
  await sleep(350);
  const issues = await layoutIssues(page);
  assert(!issues.length, `layout: ${issues.join('; ')}`);
  await page.evaluate(() => window.__mg.solve());
  await page.evaluate(() => window.__mg.solve()); // a second solve is a no-op
  await sleep(1000);
  assert((await page.evaluate(() => window.__mg.done)) === 1, 'solve() should lead to exactly one onDone');
  await page.evaluate(() => window.__mg.close());
  await page.evaluate(() => window.__mg.close()); // a second close is a no-op
  assert((await hostKids(page)) === 0, 'host not empty after close()');
  assert(errors.length === errBefore, `console/page errors: ${errors.slice(errBefore).join(' | ')}`);
}

async function apiChecks(page, errors) {
  const errBefore = errors.length;
  const r = await page.evaluate(async () => {
    const mod = await import('/js/tasks.js');
    const host = document.getElementById('host');
    const out = {};
    out.ids = Object.keys(mod.MINIGAMES);
    out.titles = Object.values(mod.MINIGAMES).every((v) => typeof v.title === 'string' && v.title);
    // a second open on the same host replaces the first one cleanly
    let doneA = 0;
    const a = mod.openMinigame('fans', host, { onDone: () => doneA++ });
    const b = mod.openMinigame('lights', host, {});
    out.replaced = host.querySelectorAll('.mg-root').length === 1 && !!host.querySelector('.mg-g-lights');
    a.solve(); // closed by the second open: must do nothing
    b.close();
    // no options at all, sfx that throws
    const c = mod.openMinigame('snow', host);
    c.solve();
    await new Promise((res) => setTimeout(res, 800));
    c.close();
    const d = mod.openMinigame('stars', host, { sfx() { throw new Error('boom'); } });
    d.solve();
    await new Promise((res) => setTimeout(res, 800));
    d.close();
    // unknown id falls back to a simple tap puzzle
    const e = mod.openMinigame('nope', host, {});
    out.fallback = !!host.querySelector('.mg-g-fallback button');
    e.close();
    out.doneA = doneA;
    out.empty = host.childNodes.length === 0;
    return out;
  });
  const want = ['wires', 'rainbow', 'snow', 'sun', 'water', 'fans', 'radio', 'boxes', 'window', 'stars', 'lights', 'cool'];
  assert(JSON.stringify(r.ids) === JSON.stringify(want), `MINIGAMES ids ${r.ids}`);
  assert(r.titles, 'every MINIGAMES entry needs a title');
  assert(r.replaced, 'a second openMinigame on the same host should replace the first');
  assert(r.doneA === 0, 'a replaced game must never call onDone');
  assert(r.fallback, 'unknown id should show the fallback puzzle');
  assert(r.empty, 'host not empty at the end of the API checks');
  await sleep(300);
  const p = await pending(page);
  assert(Object.values(p).every((v) => v === 0), `API checks left things running: ${JSON.stringify(p)}`);
  assert(errors.length === errBefore, `console/page errors: ${errors.slice(errBefore).join(' | ')}`);
}

/* ------------------------------------------------------------------ main */

const VIEWPORTS = [
  { name: '390', width: 390, height: 700, touch: true, shot: true },
  { name: '1280', width: 1280, height: 800, touch: false, shot: true },
];

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await startServer();
  console.log(`server pid ${server.child.pid} on ${server.base}`);
  let browser;
  const results = {};
  const fails = [];
  const record = (id, col, ok, msg) => {
    results[id] = results[id] || {};
    results[id][col] = ok ? 'pass' : 'FAIL';
    if (!ok) fails.push(`${id} @ ${col}: ${msg}`);
  };
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: 'new',
      args: ['--no-first-run', '--no-default-browser-check', '--use-gl=angle', '--use-angle=swiftshader'],
    });
    const allErrors = [];
    const ids = ONLY || ['wires', 'rainbow', 'snow', 'sun', 'water', 'fans', 'radio', 'boxes', 'window', 'stars', 'lights', 'cool'];

    const newPage = async (vp) => {
      const page = await browser.newPage();
      const errors = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console: ${m.text()}`);
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await page.evaluateOnNewDocument(instrument);
      await page.setViewport({ width: vp.width, height: vp.height, isMobile: !!vp.touch, hasTouch: !!vp.touch, deviceScaleFactor: 1 });
      await page.goto(`${server.base}/test/minigames.html`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__mg && document.documentElement.dataset.ready === '1');
      await page.evaluate(() => window.__mg.setAutoClose(false));
      return { page, errors };
    };

    for (const vp of VIEWPORTS) {
      const { page, errors } = await newPage(vp);
      const I = makeInput(page, vp.touch);
      for (const id of ids) {
        try {
          await runGame(page, vp, id, I, errors);
          record(id, vp.name, true);
        } catch (err) {
          record(id, vp.name, false, err.message);
          await page.evaluate(() => window.__mg.close()).catch(() => {});
          try {
            await I.up();
          } catch (_) {
            /* nothing held */
          }
        }
      }
      allErrors.push(...errors);
      await page.close();
    }

    {
      const { page, errors } = await newPage({ width: 360, height: 560, touch: true });
      for (const id of ids) {
        try {
          await runSolve(page, id, errors);
          record(id, '360 solve', true);
        } catch (err) {
          record(id, '360 solve', false, err.message);
          await page.evaluate(() => window.__mg.close()).catch(() => {});
        }
      }
      try {
        await apiChecks(page, errors);
        record('(api)', 'checks', true);
      } catch (err) {
        record('(api)', 'checks', false, err.message);
      }
      allErrors.push(...errors);
      await page.close();
    }

    const cols = ['390', '1280', '360 solve'];
    console.log('\nminigame   ' + cols.map((c) => c.padEnd(10)).join(''));
    for (const id of ids) console.log(id.padEnd(11) + cols.map((c) => (results[id]?.[c] || '-').padEnd(10)).join(''));
    console.log(`(api)      ${results['(api)']?.checks || '-'}`);
    console.log(`console/page errors overall: ${allErrors.length}`);
    for (const e of allErrors) console.log('  ' + e);
    if (fails.length) {
      console.log('\nFAILURES:');
      for (const f of fails) console.log('  ' + f);
    }
    const ok = !fails.length && !allErrors.length;
    console.log(ok ? '\nALL PASS' : '\nFAILED');
    process.exitCode = ok ? 0 : 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.child.kill('SIGTERM');
    console.log(`server pid ${server.child.pid} stopped`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
