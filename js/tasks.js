/* Who's the Glitch? : task minigames.
 *
 * Plain ES module, no imports, no build step. Styles live in css/tasks.css (every class starts with "mg-").
 *
 *   import { MINIGAMES, openMinigame } from './js/tasks.js';
 *   const game = openMinigame('wires', hostDiv, { onDone() {...}, sfx(name) {...} });
 *   game.close();   // removes everything this module added, stops every timer, frame and listener
 *   game.solve();   // finishes the puzzle like a real win (onDone fires after the "Done!" moment)
 *
 * The game draws the task window (frame, title, close X). This module draws only the inside of `host`:
 * a one-line instruction, then the puzzle. Give `host` a definite size (about min(92vw,560px) x min(62vh,440px)).
 *
 * sfx names: 'click' (a tap), 'good' (a right step), 'bad' (a wrong step), 'done' (finished).
 */

const INK = '#1d2333';
const ORANGE = '#ff7a1a';
const GREEN = '#2fbf5b';
const DONE_MS = 650;
const SVG_NS = 'http://www.w3.org/2000/svg';

export const MINIGAMES = {
  wires: { title: 'Fix the Wires' },
  rainbow: { title: 'Mix the Rainbow' },
  snow: { title: 'Catch Comet Ice' },
  sun: { title: 'Charge the Star Core' },
  water: { title: 'Water the Space Plants' },
  fans: { title: 'Fix the Air Fans' },
  radio: { title: 'Tune the Space Radio' },
  boxes: { title: 'Sort the Cargo' },
  window: { title: 'Clean the Space Window' },
  stars: { title: 'Count the Stars' },
  lights: { title: 'Turn the Lights On' },
  cool: { title: 'Cool the Star Core' },
};

/* Colour + shape pairs. Colour never carries meaning alone: every kind also has its own shape. */
const KINDS = [
  { key: 'red', color: '#ff5b5b', shape: 'heart', name: 'red heart' },
  { key: 'orange', color: '#ff9f1c', shape: 'circle', name: 'orange circle' },
  { key: 'yellow', color: '#ffd23f', shape: 'star', name: 'yellow star' },
  { key: 'green', color: '#3cc46b', shape: 'triangle', name: 'green triangle' },
  { key: 'blue', color: '#3d8bff', shape: 'diamond', name: 'blue diamond' },
  { key: 'purple', color: '#a066ff', shape: 'square', name: 'purple square' },
];

/* ------------------------------------------------------------------ helpers */

const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}
const pick = (list, n) => shuffle(list).slice(0, n);

function el(tag, cls, parent, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (tag === 'button') e.type = 'button';
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}

function svgNode(tag, attrs, parent) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function inRect(r, x, y, pad = 0) {
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
}

function mixColor(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
}

function starPath(cx, cy, ro, ri) {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? ri : ro;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    d += (i ? 'L' : 'M') + (cx + r * Math.cos(a)).toFixed(1) + ' ' + (cy + r * Math.sin(a)).toFixed(1);
  }
  return d + 'Z';
}

const SHAPES = {
  circle: '<circle cx="50" cy="50" r="29"/>',
  triangle: '<path d="M50 15 L86 80 L14 80 Z"/>',
  square: '<rect x="21" y="21" width="58" height="58" rx="7"/>',
  star: `<path d="${starPath(50, 54, 38, 16)}"/>`,
  diamond: '<path d="M50 11 L87 50 L50 89 L13 50 Z"/>',
  heart:
    '<path d="M50 84 C24 66 13 52 15 38 C17 24 31 17 41 21 C46 23 48.5 27 50 31 C51.5 27 54 23 59 21 C69 17 83 24 85 38 C87 52 76 66 50 84 Z"/>',
};

function shapeG(shape, fill = '#fff', sw = 7) {
  return `<g fill="${fill}" stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round">${SHAPES[shape]}</g>`;
}

const CHECK = `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="43" fill="${GREEN}" stroke="${INK}" stroke-width="8"/><path d="M29 52 L44 67 L72 36" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function iceSVG(cls = '') {
  return (
    `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true">` +
    `<path d="M50 4 L50 96 L20 74 L20 26 Z" fill="#d6f8ff"/><path d="M50 4 L80 26 L80 74 L50 96 Z" fill="#8fdcf6"/>` +
    `<path d="M20 26 L50 40 L80 26 M50 40 V96" fill="none" stroke="${INK}" stroke-width="3" stroke-linejoin="round" opacity=".5"/>` +
    `<path d="M50 4 L80 26 L80 74 L50 96 L20 74 L20 26 Z" fill="none" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>` +
    `<path d="M28 36 L37 40 L37 64 L28 60 Z" fill="#fff" opacity=".9"/></svg>`
  );
}

/* ------------------------------------------------------------------ context: tracks everything so close() can undo it */

function makeCtx(host, id, onDone, sfx) {
  const root = el('div', `mg-root mg-g-${id}`);
  const instr = el('div', 'mg-instr', root);
  const stage = el('div', `mg-stage mg-${id}`, root);
  host.appendChild(root);

  const timers = new Set();
  const ticks = new Set();
  const offs = [];
  const observers = [];
  const shakeTimers = new WeakMap();
  let raf = 0;
  let last = 0;

  const stopMotion = () => {
    for (const t of timers) clearTimeout(t);
    timers.clear();
    ticks.clear();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  const frame = (now) => {
    raf = 0;
    if (ctx.closed || !ticks.size) return;
    const dt = last ? clamp((now - last) / 1000, 0, 0.05) : 0;
    last = now;
    for (const fn of Array.from(ticks)) {
      if (ctx.closed || !ticks.has(fn)) continue;
      try {
        fn(dt, now);
      } catch (err) {
        (window.reportError || console.error)(err);
      }
    }
    if (!ctx.closed && ticks.size && !raf) raf = requestAnimationFrame(frame);
  };

  const ctx = {
    id,
    root,
    stage,
    closed: false,
    finished: false,
    doneSent: false,
    live: () => !ctx.closed && !ctx.finished,
    instr(text) {
      instr.textContent = text;
    },
    sfx(name) {
      if (ctx.closed || typeof sfx !== 'function') return;
      try {
        sfx(name);
      } catch (_) {
        /* sound is optional: a broken sound never breaks the puzzle */
      }
    },
    timeout(fn, ms) {
      const t = setTimeout(() => {
        timers.delete(t);
        if (!ctx.closed) fn();
      }, ms);
      timers.add(t);
      return t;
    },
    clear(t) {
      if (t == null) return;
      clearTimeout(t);
      timers.delete(t);
    },
    on(target, type, fn, opt) {
      target.addEventListener(type, fn, opt);
      offs.push(() => target.removeEventListener(type, fn, opt));
    },
    tick(fn) {
      if (ctx.closed) return () => {};
      ticks.add(fn);
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
      return () => ticks.delete(fn);
    },
    observe(elm, fn) {
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => {
        if (!ctx.closed) fn();
      });
      ro.observe(elm);
      observers.push(ro);
    },
    shake(...els) {
      for (const e of els) {
        if (!e) continue;
        e.classList.remove('mg-shake');
        void e.offsetWidth; // restart the animation
        e.classList.add('mg-shake');
        ctx.clear(shakeTimers.get(e));
        shakeTimers.set(
          e,
          ctx.timeout(() => e.classList.remove('mg-shake'), 450),
        );
      }
    },
    finish() {
      if (!ctx.live()) return;
      ctx.finished = true;
      stopMotion();
      root.classList.add('mg-finished');
      stage.dataset.done = '1';
      const d = el(
        'div',
        'mg-done',
        stage,
        `<div class="mg-done-badge"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" fill="${GREEN}" stroke="${INK}" stroke-width="5"/><path class="mg-done-check" d="M28 52 L44 67 L73 35" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" pathLength="100"/></svg></div><div class="mg-done-text">Done!</div>`,
      );
      d.setAttribute('role', 'status');
      ctx.sfx('done');
      ctx.timeout(() => {
        if (ctx.doneSent) return;
        ctx.doneSent = true;
        if (typeof onDone === 'function') onDone();
      }, DONE_MS);
    },
    destroy() {
      if (ctx.closed) return;
      ctx.closed = true;
      stopMotion();
      for (const off of offs.splice(0)) {
        try {
          off();
        } catch (_) {
          /* element already gone */
        }
      }
      for (const ro of observers.splice(0)) ro.disconnect();
      root.remove();
    },
  };

  ctx.on(root, 'contextmenu', (e) => e.preventDefault());
  ctx.on(root, 'dragstart', (e) => e.preventDefault());
  ctx.on(root, 'selectstart', (e) => e.preventDefault());
  return ctx;
}

/* A tap (mouse click, touch tap, or Enter/Space on the focused button). */
function onTap(ctx, elm, fn) {
  ctx.on(elm, 'click', (e) => {
    if (!ctx.live()) return;
    fn(e);
  });
}

/* Press-and-hold with mouse, touch, pen, or Space/Enter. Pointer capture keeps the release even off the button. */
function onHold(ctx, elm, start, end) {
  let pid = null;
  let key = false;
  const stop = () => {
    if (pid === null && !key) return;
    pid = null;
    key = false;
    end();
  };
  ctx.on(elm, 'pointerdown', (e) => {
    if (!ctx.live() || pid !== null || key) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    pid = e.pointerId;
    try {
      elm.setPointerCapture(pid);
    } catch (_) {
      /* capture is a nice-to-have */
    }
    start();
  });
  const up = (e) => {
    if (pid !== null && e.pointerId === pid) stop();
  };
  ctx.on(elm, 'pointerup', up);
  ctx.on(elm, 'pointercancel', up);
  ctx.on(elm, 'lostpointercapture', up);
  ctx.on(elm, 'keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (e.repeat || !ctx.live() || pid !== null || key) return;
    key = true;
    start();
  });
  ctx.on(elm, 'keyup', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (key) stop();
  });
  ctx.on(elm, 'blur', () => {
    if (key) stop();
  });
}

/* ------------------------------------------------------------------ public API */

const ACTIVE = new WeakMap();

export function openMinigame(id, host, opts = {}) {
  if (!host || typeof host.appendChild !== 'function') {
    throw new TypeError('openMinigame(id, host): host must be a DOM element');
  }
  const { onDone, sfx } = opts || {};
  const prev = ACTIVE.get(host);
  if (prev) prev.close();
  host.replaceChildren();

  const known = Object.prototype.hasOwnProperty.call(BUILDERS, id);
  if (!known) console.warn(`openMinigame: unknown minigame "${id}", showing a simple tap puzzle instead`);
  const build = known ? BUILDERS[id] : gameFallback;
  const ctx = makeCtx(host, known ? id : 'fallback', onDone, sfx);
  let game;
  try {
    game = build(ctx) || {};
  } catch (err) {
    ctx.destroy();
    throw err;
  }

  const api = {
    close() {
      if (ctx.closed) return;
      ctx.destroy();
      if (ACTIVE.get(host) === api) ACTIVE.delete(host);
    },
    solve() {
      if (!ctx.live()) return;
      if (typeof game.solve === 'function') game.solve();
      if (ctx.live()) ctx.finish();
    },
  };
  ACTIVE.set(host, api);
  return api;
}

/* ------------------------------------------------------------------ 1. wires */

function plugSVG(kind, side) {
  const inner =
    `<rect x="80" y="29" width="32" height="13" rx="5" fill="#c9d3e6" stroke="${INK}" stroke-width="5"/>` +
    `<rect x="80" y="58" width="32" height="13" rx="5" fill="#c9d3e6" stroke="${INK}" stroke-width="5"/>` +
    `<rect x="6" y="8" width="78" height="84" rx="20" fill="${kind.color}" stroke="${INK}" stroke-width="7"/>` +
    `<svg x="14" y="19" width="62" height="62" viewBox="0 0 100 100">${shapeG(kind.shape, '#fff', 8)}</svg>`;
  const g = side === 'L' ? inner : `<g transform="translate(120 0) scale(-1 1)">${inner}</g>`;
  return `<svg class="mg-plugart" viewBox="0 0 120 100" aria-hidden="true">${g}</svg>`;
}

function makeWire(layer, color, loose) {
  const g = svgNode('g', { class: loose ? 'mg-wire mg-wire-loose' : 'mg-wire' }, layer);
  const o = svgNode('path', { class: 'mg-wire-o' }, g);
  const c = svgNode('path', { class: 'mg-wire-c', stroke: color }, g);
  const tip = loose ? svgNode('circle', { class: 'mg-wire-tip', r: 9, fill: color }, g) : null;
  return {
    g,
    set(d, end) {
      o.setAttribute('d', d);
      c.setAttribute('d', d);
      if (tip && end) {
        tip.setAttribute('cx', end.x);
        tip.setAttribute('cy', end.y);
      }
    },
  };
}

function gameWires(ctx) {
  const { stage } = ctx;
  ctx.instr('Drag each plug to its match!');
  const kinds = pick(KINDS, 4);
  let rightKinds = shuffle(kinds);
  while (rightKinds.every((k, i) => k === kinds[i])) rightKinds = shuffle(kinds);

  const colL = el('div', 'mg-wcol mg-wcol-l', stage);
  el('div', 'mg-wmid', stage);
  const colR = el('div', 'mg-wcol mg-wcol-r', stage);
  const layer = svgNode('svg', { class: 'mg-wirelayer', 'aria-hidden': 'true' }, stage);

  const plugs = [];
  const byEl = new Map();
  const addPlug = (kind, side, col) => {
    const b = el('button', `mg-plug mg-plug-${side}`, col, plugSVG(kind, side) + `<span class="mg-plug-ok">${CHECK}</span>`);
    b.dataset.k = kind.key;
    b.dataset.side = side;
    b.setAttribute('aria-label', `${kind.name} plug on the ${side === 'L' ? 'left' : 'right'}`);
    const p = { el: b, kind, side, on: false };
    plugs.push(p);
    byEl.set(b, p);
  };
  kinds.forEach((k) => addPlug(k, 'L', colL));
  rightKinds.forEach((k) => addPlug(k, 'R', colR));

  const pairs = kinds.length;
  const wires = [];
  let temp = null;
  let drag = null;
  let sel = null;
  let hover = null;
  let connected = 0;

  // wire coordinates are relative to the wire layer (it sits inside the stage border)
  const anchor = (p) => {
    const r = p.el.getBoundingClientRect();
    const s = layer.getBoundingClientRect();
    const f = p.side === 'L' ? 112 / 120 : 8 / 120;
    return { x: r.left + r.width * f - s.left, y: r.top + r.height / 2 - s.top };
  };
  const local = (cx, cy) => {
    const s = layer.getBoundingClientRect();
    return { x: cx - s.left, y: cy - s.top };
  };
  const path = (a, b, dir) => {
    const dx = Math.max(24, Math.abs(b.x - a.x) * 0.45) * dir;
    return `M${a.x.toFixed(1)} ${a.y.toFixed(1)} C${(a.x + dx).toFixed(1)} ${a.y.toFixed(1)} ${(b.x - dx).toFixed(1)} ${b.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  };
  const redraw = () => {
    for (const w of wires) w.w.set(path(anchor(w.a), anchor(w.b), 1));
  };
  ctx.observe(stage, redraw);

  const setSel = (p) => {
    if (sel) sel.el.classList.remove('mg-sel');
    sel = p;
    if (p) p.el.classList.add('mg-sel');
  };
  const setHover = (p) => {
    if (hover === p) return;
    if (hover) hover.el.classList.remove('mg-hover');
    hover = p;
    if (p) p.el.classList.add('mg-hover');
  };
  const hit = (cx, cy, side) => plugs.find((p) => p.side === side && !p.on && inRect(p.el.getBoundingClientRect(), cx, cy, 14));

  const connect = (L, R, quiet) => {
    L.on = R.on = true;
    for (const p of [L, R]) {
      p.el.classList.add('mg-on');
      p.el.setAttribute('aria-disabled', 'true');
    }
    const w = makeWire(layer, L.kind.color, false);
    w.set(path(anchor(L), anchor(R), 1));
    wires.push({ a: L, b: R, w });
    connected++;
    stage.dataset.connected = String(connected);
    if (connected === pairs) ctx.finish();
    else if (!quiet) ctx.sfx('good');
  };
  const tryMatch = (a, b) => {
    const L = a.side === 'L' ? a : b;
    const R = a.side === 'L' ? b : a;
    if (L.kind === R.kind) connect(L, R);
    else {
      ctx.sfx('bad');
      ctx.shake(a.el, b.el);
    }
  };
  const endDrag = () => {
    if (!drag) return;
    drag.p.el.classList.remove('mg-grab');
    if (temp) temp.g.remove();
    temp = null;
    drag = null;
    setHover(null);
  };

  ctx.on(stage, 'pointerdown', (e) => {
    if (!ctx.live() || drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const btn = e.target.closest && e.target.closest('.mg-plug');
    const p = btn && byEl.get(btn);
    if (!p || p.on) return;
    e.preventDefault();
    if (sel && sel !== p && sel.side !== p.side) {
      const a = sel;
      setSel(null);
      tryMatch(a, p);
      return;
    }
    const wasSel = sel === p;
    setSel(null);
    drag = { p, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, wasSel };
    try {
      stage.setPointerCapture(e.pointerId);
    } catch (_) {
      /* events still bubble to the stage */
    }
    p.el.classList.add('mg-grab');
    ctx.sfx('click');
  });
  ctx.on(stage, 'pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 8) drag.moved = true;
    if (!drag.moved) return;
    if (!temp) temp = makeWire(layer, drag.p.kind.color, true);
    const a = anchor(drag.p);
    const b = local(e.clientX, e.clientY);
    temp.set(path(a, b, drag.p.side === 'L' ? 1 : -1), b);
    setHover(hit(e.clientX, e.clientY, drag.p.side === 'L' ? 'R' : 'L') || null);
  });
  ctx.on(stage, 'pointerup', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    endDrag();
    if (!ctx.live()) return;
    const target = hit(e.clientX, e.clientY, d.p.side === 'L' ? 'R' : 'L');
    if (target) tryMatch(d.p, target);
    else if (!d.moved && !d.wasSel) setSel(d.p);
  });
  ctx.on(stage, 'pointercancel', (e) => {
    if (drag && e.pointerId === drag.id) endDrag();
  });
  // keyboard: Enter/Space on a plug selects it, then on a plug on the other side tries the match
  ctx.on(stage, 'click', (e) => {
    if (e.detail !== 0 || !ctx.live()) return;
    const btn = e.target.closest && e.target.closest('.mg-plug');
    const p = btn && byEl.get(btn);
    if (!p || p.on) return;
    if (sel && sel.side !== p.side) {
      const a = sel;
      setSel(null);
      tryMatch(a, p);
    } else setSel(sel === p ? null : p);
  });

  return {
    solve() {
      endDrag();
      setSel(null);
      for (const L of plugs.filter((p) => p.side === 'L' && !p.on)) {
        connect(L, plugs.find((p) => p.side === 'R' && p.kind === L.kind), true);
      }
    },
  };
}

/* ------------------------------------------------------------------ 2. rainbow */

function gameRainbow(ctx) {
  const { stage } = ctx;
  ctx.instr('Watch, then tap the same order!');
  const head = el('div', 'mg-rbhead', stage);
  const status = el('div', 'mg-chip mg-status', head);
  status.setAttribute('aria-live', 'polite');
  const dotsBox = el('div', 'mg-dots', head);
  const STEPS = 4;
  const dots = Array.from({ length: STEPS }, () => el('span', 'mg-dot', dotsBox));
  const grid = el('div', 'mg-pads', stage);
  const pads = KINDS.map((k, i) => {
    const b = el('button', 'mg-pad', grid, `<svg viewBox="0 0 100 100" aria-hidden="true">${shapeG(k.shape, '#fff', 7)}</svg>`);
    b.style.setProperty('--c', k.color);
    b.dataset.k = String(i);
    b.setAttribute('aria-label', `${k.name} paint`);
    return b;
  });

  const seq = [];
  while (seq.length < STEPS) {
    const k = randInt(0, pads.length - 1);
    if (!seq.length || seq[seq.length - 1] !== k) seq.push(k);
  }
  let phase = 'watch';
  let pos = 0;

  const setPhase = (p, text) => {
    phase = p;
    stage.dataset.phase = p;
    status.textContent = text || (p === 'watch' ? 'Watch...' : 'Your turn!');
    status.classList.toggle('mg-chip-go', p === 'play');
  };
  const showDots = () => dots.forEach((d, i) => d.classList.toggle('mg-dot-on', i < pos));
  const litTimers = new Map();
  const light = (i, ms) => {
    const p = pads[i];
    if (p.classList.contains('mg-lit')) {
      p.classList.remove('mg-lit');
      void p.offsetWidth; // restart the glow
    }
    p.classList.add('mg-lit');
    ctx.clear(litTimers.get(p));
    litTimers.set(
      p,
      ctx.timeout(() => p.classList.remove('mg-lit'), ms),
    );
  };
  const playSeq = (delay, text) => {
    setPhase('watch', text);
    pos = 0;
    showDots();
    let t = delay;
    seq.forEach((k, i) => {
      ctx.timeout(() => {
        if (i === 0) setPhase('watch');
        light(k, 470);
        ctx.sfx('click');
      }, t);
      t += 720;
    });
    ctx.timeout(() => setPhase('play'), t - 120);
  };

  pads.forEach((b, i) =>
    onTap(ctx, b, () => {
      if (phase !== 'play') return;
      if (i === seq[pos]) {
        light(i, 260);
        pos++;
        showDots();
        if (pos === STEPS) ctx.finish();
        else ctx.sfx('good');
      } else {
        ctx.sfx('bad');
        ctx.shake(b);
        playSeq(1000, 'Oops! Watch again...');
      }
    }),
  );

  playSeq(700);
  return {
    solve() {
      pos = STEPS;
      showDots();
    },
  };
}

/* ------------------------------------------------------------------ 3. snow: catch comet ice (Comet Lab) */

function gameCometIce(ctx) {
  const { stage } = ctx;
  ctx.instr('Tap every ice crystal to catch it!');
  const space = el('div', 'mg-space', stage, '<span class="mg-planet"></span>');
  const counter = el('div', 'mg-chip mg-icecount', space);
  const N = 6;
  let caught = 0;
  const showCount = () => {
    counter.innerHTML = `${iceSVG('mg-chip-ico')}<span><b>${caught}</b> / ${N}</span>`;
    stage.dataset.caught = String(caught);
  };
  showCount();

  // ice crystals fall slowly with a little sway; one that falls out of the bottom comes back in at the top
  const cells = shuffle([0, 1, 2, 3, 4, 5]);
  const ice = cells.map((c) => {
    const b = el('button', 'mg-ice', space, `<span class="mg-ice-tail"></span>${iceSVG('mg-ice-art')}`);
    b.setAttribute('aria-label', 'ice crystal');
    return {
      el: b,
      art: b.querySelector('.mg-ice-art'),
      tail: b.querySelector('.mg-ice-tail'),
      u: ((c % 3) + rand(0.2, 0.8)) / 3,
      v: (Math.floor(c / 3) + rand(0.15, 0.7)) / 2,
      fall: rand(0.45, 0.7), // crystal-heights per second
      drift: rand(0.06, 0.18) * (Math.random() < 0.5 ? -1 : 1),
      ph: rand(0, Math.PI * 2),
      wob: rand(0, Math.PI * 2),
      caught: false,
    };
  });

  let W = 0;
  let H = 0;
  let S = 0;
  const measure = () => {
    W = space.clientWidth;
    H = space.clientHeight;
    S = ice[0].el.offsetWidth || 56;
  };
  measure();
  ctx.observe(space, measure);

  const place = (f, vx, vy, t) => {
    const x = f.u * Math.max(0, W - S);
    const y = f.v * Math.max(0, H - S);
    f.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    f.art.style.rotate = `${(Math.sin(t * 1.6 + f.wob) * 12).toFixed(1)}deg`;
    f.tail.style.rotate = `${((-Math.atan2(vx, vy) * 180) / Math.PI).toFixed(1)}deg`;
  };
  ice.forEach((f) => place(f, 0, 1, 0));

  let t = 0;
  ctx.tick((dt) => {
    t += dt;
    const fw = W - S;
    const fh = H - S;
    if (fw <= 0 || fh <= 0) return;
    const live = ice.filter((f) => !f.caught);
    const vel = new Map();
    for (const f of live) {
      const vx = (f.drift + Math.sin(t * 1.3 + f.ph) * 0.28) * S;
      const vy = f.fall * S;
      f.u += (vx * dt) / fw;
      f.v += (vy * dt) / fh;
      if (f.u < 0 || f.u > 1) {
        f.u = clamp(f.u, 0, 1);
        f.drift = -f.drift;
      }
      if (f.v * fh > H) {
        // fell out of the bottom: come back in at the top, away from the others
        f.v = -S / fh;
        let best = rand(0, 1);
        let bestGap = -1;
        for (let k = 0; k < 6; k++) {
          const u = rand(0, 1);
          const g = Math.min(...live.filter((o) => o !== f && o.v * fh < S * 2).map((o) => Math.abs(o.u - u) * fw), 1e9);
          if (g > bestGap) {
            bestGap = g;
            best = u;
          }
        }
        f.u = best;
      }
      vel.set(f, [vx, vy]);
    }
    // crystals push apart so two never hide in one spot
    const gap = S * 0.92;
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i];
        const b = live[j];
        const dx = (b.u - a.u) * fw;
        const dy = (b.v - a.v) * fh;
        const d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        const nx = d > 0.01 ? dx / d : 1;
        const ny = d > 0.01 ? dy / d : 0;
        const push = (gap - d) / 2;
        a.u = clamp(a.u - (nx * push) / fw, 0, 1);
        a.v -= (ny * push) / fh;
        b.u = clamp(b.u + (nx * push) / fw, 0, 1);
        b.v += (ny * push) / fh;
      }
    }
    for (const f of live) {
      const [vx, vy] = vel.get(f);
      place(f, vx, vy, t);
    }
  });

  const grab = (f, quiet) => {
    if (!ctx.live() || f.caught) return;
    f.caught = true;
    f.el.classList.add('mg-caught');
    f.el.setAttribute('tabindex', '-1');
    f.el.setAttribute('aria-hidden', 'true');
    caught++;
    showCount();
    if (caught === N) ctx.finish();
    else if (!quiet) ctx.sfx('good');
  };
  for (const f of ice) {
    ctx.on(f.el, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      grab(f);
    });
    ctx.on(f.el, 'click', (e) => {
      if (e.detail === 0) grab(f);
    });
  }
  return {
    solve() {
      for (const f of ice) grab(f, true);
    },
  };
}

/* ------------------------------------------------------------------ 4. sun: charge the star core (Power Core) */

function coreArtSVG(cls) {
  const sparkle = 'M50 33 Q53 47 67 50 Q53 53 50 67 Q47 53 33 50 Q47 47 50 33 Z';
  return (
    `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true">` +
    `<circle class="mg-corehalo" cx="50" cy="50" r="49" fill="#fff3b0"/>` +
    `<circle cx="50" cy="50" r="40" fill="#46557a" stroke="${INK}" stroke-width="4.5"/>` +
    [45, 135, 225, 315].map((a) => `<circle cx="${(50 + 34 * Math.cos((a * Math.PI) / 180)).toFixed(1)}" cy="${(50 + 34 * Math.sin((a * Math.PI) / 180)).toFixed(1)}" r="3.2" fill="#c9d3e6" stroke="${INK}" stroke-width="2"/>`).join('') +
    `<circle cx="50" cy="50" r="27" fill="#ff9f1c" stroke="${INK}" stroke-width="4"/>` +
    `<circle cx="50" cy="50" r="20" fill="#ffd23f"/><circle cx="50" cy="50" r="12" fill="#fff6c8"/>` +
    `<g class="mg-orbits" fill="none" stroke="#fff" stroke-width="2.5" stroke-dasharray="6 5" opacity=".9"><ellipse cx="50" cy="50" rx="25" ry="9" transform="rotate(30 50 50)"/><ellipse cx="50" cy="50" rx="25" ry="9" transform="rotate(-30 50 50)"/></g>` +
    `<path d="${sparkle}" fill="#fff" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/></svg>`
  );
}

const SMALL_STAR = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${starPath(50, 54, 44, 19)}" fill="#ffd23f" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/></svg>`;

function gameCore(ctx) {
  const { stage } = ctx;
  ctx.instr('Hold, then let go in the green!');
  const status = el('div', 'mg-chip mg-status', stage);
  status.setAttribute('aria-live', 'polite');
  const row = el('div', 'mg-corerow', stage);
  const btn = el('button', 'mg-bigbtn mg-corebtn', row, `${coreArtSVG('mg-coreart')}<span class="mg-btnlabel">HOLD</span>`);
  btn.setAttribute('aria-label', 'Hold to charge the star core');
  const wrap = el('div', 'mg-meterwrap', row);
  const meter = el('div', 'mg-meter', wrap);
  const fill = el('div', 'mg-fill', meter);
  el('div', 'mg-zone', meter);
  const tag = el('div', 'mg-ztag', wrap, `<span class="mg-ztag-star">${SMALL_STAR}</span><span class="mg-ztag-now">NOW!</span>`);
  tag.setAttribute('aria-hidden', 'true');

  const LO = 0.55;
  const HI = 0.8;
  const FILL_S = 2.0;
  let level = 0;
  let mode = 'idle'; // idle | hold | drain | win

  const say = (txt) => {
    status.textContent = txt;
  };
  const render = () => {
    fill.style.height = `${(level * 100).toFixed(2)}%`;
    meter.dataset.level = level.toFixed(3);
    stage.dataset.state = mode;
    btn.style.setProperty('--p', level.toFixed(3));
    wrap.classList.toggle('mg-inzone', level >= LO && level <= HI && (mode === 'hold' || mode === 'win'));
  };
  const miss = (txt) => {
    mode = 'drain';
    say(txt);
    ctx.sfx('bad');
    ctx.shake(meter);
  };
  say('Hold the button!');
  render();

  ctx.tick((dt) => {
    if (mode === 'hold') {
      level += dt / FILL_S;
      if (level >= 1) {
        level = 1;
        btn.classList.remove('mg-down');
        miss('Too much! Try again.');
      }
    } else if (mode === 'drain') {
      level -= dt * 2.2;
      if (level <= 0) {
        level = 0;
        mode = 'idle';
        say('Hold the button!');
      }
    }
    render();
  });

  onHold(
    ctx,
    btn,
    () => {
      mode = 'hold';
      level = 0;
      btn.classList.add('mg-down');
      say('Keep holding...');
      ctx.sfx('click');
      render();
    },
    () => {
      btn.classList.remove('mg-down');
      if (mode !== 'hold' || !ctx.live()) return;
      if (level >= LO && level <= HI) {
        mode = 'win';
        wrap.classList.add('mg-win');
        say('Core charged!');
        render();
        ctx.finish();
      } else if (level < LO) miss('Too early! Try again.');
      else miss('Too much! Try again.');
    },
  );

  return {
    solve() {
      level = (LO + HI) / 2;
      mode = 'win';
      btn.classList.remove('mg-down');
      wrap.classList.add('mg-win');
      say('Core charged!');
      render();
    },
  };
}

/* ------------------------------------------------------------------ 5. water the space plants (Space Garden) */

function potSVG(petal) {
  // viewBox 120 x 130: watering can (top left), flower space, pot (bottom)
  const petals = [0, 60, 120, 180, 240, 300].map((a) => `<ellipse cx="66" cy="27" rx="8" ry="12" transform="rotate(${a} 66 39)"/>`).join('');
  const drops = [0, 1, 2].map((i) => `<path class="mg-drop mg-drop-${i}" d="M${49 + i * 5} 44 q5 9 0 12 q-5 -3 0 -12 Z"/>`).join('');
  return (
    `<svg class="mg-potart" viewBox="0 0 120 130" aria-hidden="true">` +
    `<g class="mg-ghost" fill="none" stroke="${INK}" stroke-width="2.5" stroke-dasharray="5 5" opacity=".28"><circle cx="66" cy="39" r="21"/><path d="M66 60 V84"/></g>` +
    `<g class="mg-flower"><path d="M66 92 V44" stroke="#2f9e44" stroke-width="6" stroke-linecap="round"/>` +
    `<path d="M66 80 Q50 66 43 75 Q53 86 66 82 Z" fill="#3cc46b" stroke="${INK}" stroke-width="3"/>` +
    `<path d="M66 70 Q82 56 89 65 Q79 76 66 72 Z" fill="#3cc46b" stroke="${INK}" stroke-width="3"/>` +
    `<g fill="${petal}" stroke="${INK}" stroke-width="3">${petals}</g>` +
    `<circle cx="66" cy="39" r="8.5" fill="#ffd23f" stroke="${INK}" stroke-width="3"/></g>` +
    `<g class="mg-sprout"><path d="M66 92 V78" stroke="#2f9e44" stroke-width="5" stroke-linecap="round"/>` +
    `<path d="M66 81 Q56 71 51 77 Q57 85 66 82 Z" fill="#3cc46b" stroke="${INK}" stroke-width="2.5"/>` +
    `<path d="M66 81 Q76 71 81 77 Q75 85 66 82 Z" fill="#3cc46b" stroke="${INK}" stroke-width="2.5"/></g>` +
    `<g class="mg-drops" fill="#5aa9ff" stroke="${INK}" stroke-width="2">${drops}</g>` +
    `<g class="mg-can"><path d="M30 26 L52 14 L55 19 L36 33 Z" fill="#7cc4ff" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>` +
    `<rect x="6" y="20" width="30" height="24" rx="6" fill="#3d8bff" stroke="${INK}" stroke-width="4"/>` +
    `<path d="M10 20 Q21 6 32 20" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/></g>` +
    `<path d="M33 96 H99 L92 127 H40 Z" fill="#e0703a" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>` +
    `<rect x="27" y="87" width="78" height="13" rx="5" fill="#f08a52" stroke="${INK}" stroke-width="4.5"/></svg>`
  );
}

function gameWater(ctx) {
  const { stage } = ctx;
  ctx.instr('Hold each pot to water it!');
  const petals = shuffle(['#ff6fae', '#ffd23f', '#a066ff', '#ff7a1a']);
  const HOLD_S = 0.8;
  let bloomed = 0;
  const pots = petals.map((c, i) => {
    const b = el('button', 'mg-pot', stage, `${potSVG(c)}<span class="mg-bar"><i></i></span>`);
    b.setAttribute('aria-label', `plant pot ${i + 1}`);
    b.dataset.bloom = '0';
    return { el: b, bar: b.querySelector('.mg-bar i'), prog: 0, bloom: false, holding: false };
  });

  const showProg = (p) => {
    p.bar.style.width = `${(p.prog * 100).toFixed(1)}%`;
    p.el.dataset.prog = p.prog.toFixed(2);
  };
  const bloom = (p, quiet) => {
    if (p.bloom) return;
    p.bloom = true;
    p.prog = 1;
    p.holding = false;
    showProg(p);
    p.el.classList.remove('mg-watering');
    p.el.classList.add('mg-bloom');
    p.el.dataset.bloom = '1';
    bloomed++;
    if (bloomed === pots.length) ctx.finish();
    else if (!quiet) ctx.sfx('good');
  };

  ctx.tick((dt) => {
    for (const p of pots) {
      if (!p.holding || p.bloom) continue;
      p.prog = Math.min(1, p.prog + dt / HOLD_S);
      showProg(p);
      if (p.prog >= 1) bloom(p);
      if (!ctx.live()) return;
    }
  });

  for (const p of pots) {
    onHold(
      ctx,
      p.el,
      () => {
        if (p.bloom) return;
        p.holding = true;
        p.el.classList.add('mg-watering');
        ctx.sfx('click');
      },
      () => {
        p.holding = false;
        p.el.classList.remove('mg-watering');
      },
    );
  }
  return {
    solve() {
      for (const p of pots) bloom(p, true);
    },
  };
}

/* ------------------------------------------------------------------ 6. fix the air fans (Air Room) */

const BLADES = `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="#c8d6ea" stroke="${INK}" stroke-width="4" stroke-linejoin="round">${[0, 90, 180, 270]
  .map((a) => `<path transform="rotate(${a} 50 50)" d="M50 50 C43 34 44 12 57 7 C69 3 75 16 66 29 C61 37 56 44 50 50 Z"/>`)
  .join('')}</g><circle cx="50" cy="50" r="10" fill="#7d8aa3" stroke="${INK}" stroke-width="4"/></svg>`;

const ARROW = `<svg viewBox="0 0 100 100" aria-hidden="true"><path class="mg-arrowpath" d="M50 7 L88 47 H64 V92 H36 V47 H12 Z" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/></svg>`;

function gameFans(ctx) {
  const { stage } = ctx;
  ctx.instr('Turn every arrow to point up!');
  let fixed = 0;
  const fans = [0, 1, 2, 3].map((i) => {
    const cell = el('div', 'mg-fancell', stage);
    const b = el(
      'button',
      'mg-fan',
      cell,
      `<span class="mg-fan-notch"></span><span class="mg-fan-blades">${BLADES}</span><span class="mg-fan-arrow">${ARROW}</span><span class="mg-fan-ok">${CHECK}</span>`,
    );
    const rot = randInt(1, 3);
    const f = { el: b, arrow: b.querySelector('.mg-fan-arrow'), rot, deg: rot * 90 };
    b.setAttribute('aria-label', `fan ${i + 1}`);
    return f;
  });
  const show = (f) => {
    f.arrow.style.transform = `rotate(${f.deg}deg)`;
    f.el.dataset.rot = String(f.rot);
    f.el.classList.toggle('mg-ok', f.rot === 0);
    f.el.setAttribute('aria-pressed', f.rot === 0 ? 'true' : 'false');
  };
  fans.forEach(show);

  for (const f of fans) {
    onTap(ctx, f.el, () => {
      const wasOk = f.rot === 0;
      f.rot = (f.rot + 1) % 4;
      f.deg += 90;
      show(f);
      if (wasOk) fixed--;
      if (f.rot === 0) {
        fixed++;
        if (fixed === fans.length) {
          ctx.finish();
          return;
        }
        ctx.sfx('good');
      } else ctx.sfx('click');
    });
  }
  return {
    solve() {
      for (const f of fans) {
        if (f.rot !== 0) {
          f.deg += ((4 - f.rot) % 4) * 90;
          f.rot = 0;
          show(f);
        }
      }
      fixed = fans.length;
    },
  };
}

/* ------------------------------------------------------------------ 7. tune the space radio (Star Lookout) */

function gameRadio(ctx) {
  const { stage } = ctx;
  ctx.instr('Slide to match the dotted wave!');
  const screen = el('div', 'mg-screen', stage);
  const svg = svgNode('svg', { class: 'mg-waves', viewBox: '0 0 300 120', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, screen);
  svgNode('path', { class: 'mg-wave-mid', d: 'M0 60 H300' }, svg);
  const tPath = svgNode('path', { class: 'mg-wave-target' }, svg);
  const yPath = svgNode('path', { class: 'mg-wave-you' }, svg);
  const sig = el('div', 'mg-sig', screen);
  const bars = [1, 2, 3, 4, 5].map((n) => {
    const b = el('span', 'mg-sigbar', sig);
    b.style.height = `${20 + n * 16}%`;
    return b;
  });
  const lock = el('div', 'mg-lock', screen, `<span class="mg-lock-ico">${CHECK}</span><span>Signal!</span>`);
  lock.setAttribute('aria-hidden', 'true');
  const status = el('div', 'mg-chip mg-status', stage);
  status.setAttribute('aria-live', 'polite');

  const slider = el('div', 'mg-slider', stage);
  slider.setAttribute('role', 'slider');
  slider.setAttribute('tabindex', '0');
  slider.setAttribute('aria-label', 'radio tuner');
  slider.setAttribute('aria-valuemin', '0');
  slider.setAttribute('aria-valuemax', '100');
  const rail = el('div', 'mg-rail', slider);
  const knob = el('div', 'mg-knob', rail, '<span></span><span></span><span></span>');

  const TOL = 0.05;
  const target = rand(0.15, 0.85);
  let v = target;
  while (Math.abs(v - target) < 0.3) v = rand(0.03, 0.97);
  slider.dataset.target = target.toFixed(3);
  let matchT = 0;
  let wasMatch = false;
  let lastGood = -1e9;
  let dragId = null;

  const wave = (f, ph) => {
    let d = '';
    for (let i = 0; i <= 60; i++) {
      const x = i * 5;
      const y = 60 + 40 * Math.sin((x / 300) * f * 2 * Math.PI + ph);
      d += (i ? 'L' : 'M') + x + ' ' + y.toFixed(1);
    }
    return d;
  };
  const freq = (val) => 1 + 4 * val;
  const setV = (val) => {
    v = clamp(val, 0, 1);
    knob.style.left = `${(v * 100).toFixed(2)}%`;
    slider.dataset.value = v.toFixed(3);
    slider.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  };
  const say = (txt) => {
    if (status.textContent !== txt) status.textContent = txt;
  };
  setV(v);
  say('Slide the knob!');

  let ph = 0;
  const draw = () => {
    tPath.setAttribute('d', wave(freq(target), ph));
    yPath.setAttribute('d', wave(freq(v), ph));
    const d = Math.abs(v - target);
    const n = d <= TOL ? 5 : d < 0.12 ? 4 : d < 0.22 ? 3 : d < 0.35 ? 2 : 1;
    bars.forEach((b, i) => b.classList.toggle('mg-sig-on', i < n));
  };
  draw();

  ctx.tick((dt, now) => {
    ph += dt * 2.6;
    const match = Math.abs(v - target) <= TOL;
    stage.classList.toggle('mg-match', match);
    if (match) {
      if (!wasMatch && now - lastGood > 600) {
        ctx.sfx('good');
        lastGood = now;
      }
      say('Hold it there...');
      matchT += dt;
    } else {
      if (wasMatch || matchT > 0) say('Keep sliding...');
      matchT = 0;
    }
    wasMatch = match;
    draw();
    if (matchT >= 0.6) {
      say('Tuned in!');
      ctx.finish();
    }
  });

  const fromX = (x) => {
    const r = rail.getBoundingClientRect();
    if (r.width > 0) setV((x - r.left) / r.width);
  };
  ctx.on(slider, 'pointerdown', (e) => {
    if (!ctx.live() || dragId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    dragId = e.pointerId;
    try {
      slider.setPointerCapture(dragId);
    } catch (_) {
      /* still works while over the slider */
    }
    slider.classList.add('mg-dragging');
    fromX(e.clientX);
    ctx.sfx('click');
  });
  ctx.on(slider, 'pointermove', (e) => {
    if (dragId === null || e.pointerId !== dragId || !ctx.live()) return;
    fromX(e.clientX);
  });
  const up = (e) => {
    if (dragId === null || e.pointerId !== dragId) return;
    dragId = null;
    slider.classList.remove('mg-dragging');
  };
  ctx.on(slider, 'pointerup', up);
  ctx.on(slider, 'pointercancel', up);
  ctx.on(slider, 'lostpointercapture', up);
  ctx.on(slider, 'keydown', (e) => {
    if (!ctx.live()) return;
    const step = { ArrowLeft: -0.02, ArrowDown: -0.02, ArrowRight: 0.02, ArrowUp: 0.02 }[e.key];
    if (step) setV(v + step);
    else if (e.key === 'Home') setV(0);
    else if (e.key === 'End') setV(1);
    else return;
    e.preventDefault();
  });

  return {
    solve() {
      setV(target);
      stage.classList.add('mg-match');
      say('Tuned in!');
      draw();
    },
  };
}

/* ------------------------------------------------------------------ 8. sort the cargo (Cargo Bay) */

function boxSVG(kind) {
  return (
    `<svg viewBox="0 0 100 100" aria-hidden="true"><rect x="6" y="12" width="88" height="82" rx="10" fill="${kind.color}" stroke="${INK}" stroke-width="6"/>` +
    `<path d="M6 32 H94" stroke="${INK}" stroke-width="5"/><rect x="40" y="12" width="20" height="20" fill="#fff3cf" stroke="${INK}" stroke-width="4"/>` +
    `<svg x="24" y="37" width="52" height="52" viewBox="0 0 100 100">${shapeG(kind.shape, '#fff', 9)}</svg></svg>`
  );
}

function binSVG(kind) {
  return (
    `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M8 24 H92 L84 95 H16 Z" fill="#e9eef7" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>` +
    `<rect x="3" y="14" width="94" height="14" rx="5" fill="${kind.color}" stroke="${INK}" stroke-width="6"/>` +
    `<circle cx="50" cy="61" r="25" fill="${kind.color}" stroke="${INK}" stroke-width="5"/>` +
    `<svg x="31" y="42" width="38" height="38" viewBox="0 0 100 100">${shapeG(kind.shape, '#fff', 10)}</svg></svg>`
  );
}

function gameBoxes(ctx) {
  const { stage } = ctx;
  ctx.instr('Tap the bin that matches the box!');
  const kinds = pick(KINDS, 3);
  let order = shuffle([...kinds, ...kinds]);
  for (let tries = 0; tries < 20 && order.some((k, i) => i && k === order[i - 1]); tries++) order = shuffle(order);
  const N = order.length;

  const top = el('div', 'mg-belt-area', stage);
  const counter = el('div', 'mg-chip mg-boxcount', top);
  const slot = el('div', 'mg-boxslot', top);
  el('div', 'mg-belt', top);
  const binRow = el('div', 'mg-bins', stage);
  const bins = kinds.map((k) => {
    const b = el('button', 'mg-bin', binRow, `<span class="mg-binart">${binSVG(k)}</span>`);
    b.dataset.k = k.key;
    b.setAttribute('aria-label', `${k.name} bin`);
    return { el: b, kind: k };
  });

  let i = 0;
  let box = null;
  let ready = false;
  const showCount = () => {
    counter.textContent = `${Math.min(i + 1, N)} / ${N}`;
  };
  const nextBox = () => {
    const k = order[i];
    box = el('div', 'mg-box', slot, boxSVG(k));
    box.dataset.k = k.key;
    box.dataset.ready = '0';
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', `${k.name} box`);
    ready = false;
    showCount();
    const b = box;
    ctx.timeout(() => {
      b.classList.add('mg-arrived');
      b.dataset.ready = '1';
      ready = true;
    }, 460);
  };

  for (const bin of bins) {
    onTap(ctx, bin.el, () => {
      if (!ready || !box) return;
      if (bin.kind.key === box.dataset.k) {
        ready = false;
        const b = box;
        b.dataset.ready = '0';
        const br = b.getBoundingClientRect();
        const tr = bin.el.getBoundingClientRect();
        const dx = tr.left + tr.width / 2 - (br.left + br.width / 2);
        const dy = tr.top + tr.height * 0.45 - (br.top + br.height / 2);
        b.classList.add('mg-fly');
        b.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(0.3)`;
        b.style.opacity = '0.15';
        const art = bin.el.querySelector('.mg-binart');
        art.classList.remove('mg-gulp');
        void art.offsetWidth;
        art.classList.add('mg-gulp');
        i++;
        if (i === N) {
          counter.textContent = `${N} / ${N}`;
          ctx.timeout(() => ctx.finish(), 360);
          ctx.sfx('good');
          return;
        }
        ctx.sfx('good');
        ctx.timeout(() => {
          b.remove();
          nextBox();
        }, 380);
      } else {
        ctx.sfx('bad');
        ctx.shake(bin.el, box);
      }
    });
  }
  nextBox();
  return {
    solve() {
      i = N;
      counter.textContent = `${N} / ${N}`;
    },
  };
}

/* ------------------------------------------------------------------ 9. clean the space window */

function blobSVG() {
  const n = 9;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = rand(31, 45);
    pts.push([50 + r * Math.cos(a), 50 + r * Math.sin(a)]);
  }
  const mid = (p, q) => `${((p[0] + q[0]) / 2).toFixed(1)} ${((p[1] + q[1]) / 2).toFixed(1)}`;
  let d = `M${mid(pts[n - 1], pts[0])}`;
  for (let i = 0; i < n; i++) d += ` Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${mid(pts[i], pts[(i + 1) % n])}`;
  let spots = '';
  for (let i = 0; i < 3; i++) spots += `<circle cx="${rand(32, 68).toFixed(1)}" cy="${rand(32, 68).toFixed(1)}" r="${rand(5, 10).toFixed(1)}"/>`;
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${d} Z" fill="#b8915f" fill-opacity=".95" stroke="#f3e2c2" stroke-width="4"/><g fill="#6e5232" fill-opacity=".75">${spots}</g></svg>`;
}

function gameWindow(ctx) {
  const { stage } = ctx;
  ctx.instr('Rub the dirty spots away!');
  const counter = el('div', 'mg-chip mg-wincount', stage);
  const frame = el('div', 'mg-winframe', stage);
  const glass = el(
    'div',
    'mg-glass',
    frame,
    '<span class="mg-winplanet"></span><span class="mg-shine mg-shine-a"></span><span class="mg-shine mg-shine-b"></span><span class="mg-wbar mg-wbar-v"></span><span class="mg-wbar mg-wbar-h"></span>',
  );
  glass.setAttribute('role', 'application');
  glass.setAttribute('aria-label', 'dirty space window: rub the spots');

  const N = 8;
  let left = N;
  const showCount = () => {
    counter.textContent = left ? `Spots left: ${left}` : 'Sparkly clean!';
    stage.dataset.left = String(left);
  };
  showCount();

  const smudges = [];
  for (let c = 0; c < N; c++) {
    const col = c % 4;
    const row = Math.floor(c / 4);
    const x = ((col + 0.5) / 4) * 100 + rand(-5, 5);
    const y = ((row + 0.5) / 2) * 100 + rand(-9, 9);
    const s = el('div', 'mg-smudge', glass, blobSVG() + '<span class="mg-sparkle"></span>');
    s.style.left = `${x.toFixed(1)}%`;
    s.style.top = `${y.toFixed(1)}%`;
    s.dataset.clean = '0';
    smudges.push({ el: s, rub: 0, taps: 0, clean: false });
  }

  const geo = (m) => {
    const r = m.el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, rad: r.width / 2, w: r.width };
  };
  const progress = (m) => {
    const g = geo(m);
    const need = Math.max(40, g.w * 1.1);
    return Math.max(m.rub / need, m.taps / 2);
  };
  const clean = (m, quiet) => {
    if (m.clean) return;
    m.clean = true;
    m.el.classList.add('mg-clean');
    m.el.dataset.clean = '1';
    m.el.style.opacity = '';
    left--;
    showCount();
    if (!left) ctx.finish();
    else if (!quiet) ctx.sfx('good');
  };
  const update = (m) => {
    const p = progress(m);
    if (p >= 1) clean(m);
    else m.el.style.opacity = (1 - 0.7 * p).toFixed(2);
  };
  const under = (x, y) =>
    smudges.filter((m) => {
      if (m.clean) return false;
      const g = geo(m);
      return Math.hypot(x - g.x, y - g.y) <= g.rad * 1.05;
    });

  const pointers = new Map();
  ctx.on(glass, 'pointerdown', (e) => {
    if (!ctx.live()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      glass.setPointerCapture(e.pointerId);
    } catch (_) {
      /* still rubs while over the glass */
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    glass.classList.add('mg-rubbing');
    const hits = under(e.clientX, e.clientY);
    if (hits.length) ctx.sfx('click');
    for (const m of hits) {
      m.taps++;
      update(m);
      if (!ctx.live()) return;
    }
  });
  ctx.on(glass, 'pointermove', (e) => {
    const lastPt = pointers.get(e.pointerId);
    if (!lastPt || !ctx.live()) return;
    const seg = Math.hypot(e.clientX - lastPt.x, e.clientY - lastPt.y);
    lastPt.x = e.clientX;
    lastPt.y = e.clientY;
    if (seg < 0.5) return;
    for (const m of under(e.clientX, e.clientY)) {
      m.rub += Math.min(seg, 60);
      update(m);
      if (!ctx.live()) return;
    }
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (!pointers.size) glass.classList.remove('mg-rubbing');
  };
  ctx.on(glass, 'pointerup', up);
  ctx.on(glass, 'pointercancel', up);
  ctx.on(glass, 'lostpointercapture', up);

  return {
    solve() {
      for (const m of smudges) clean(m, true);
    },
  };
}

/* ------------------------------------------------------------------ 10. stars */

const STAR_SVG = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${starPath(50, 54, 46, 20)}" fill="#ffd23f" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/></svg>`;

function gameStars(ctx) {
  const { stage } = ctx;
  ctx.instr('How many stars? Tap the number!');
  const ROUNDS = 2;
  const status = el('div', 'mg-chip mg-status', stage);
  const field = el('div', 'mg-starfield', stage);
  field.setAttribute('role', 'img');
  const choiceRow = el('div', 'mg-choices', stage);
  let round = 0;
  let n = 0;
  let busy = true;

  const newRound = () => {
    round++;
    let next = randInt(5, 12);
    while (next === n) next = randInt(5, 12);
    n = next;
    stage.dataset.round = String(round);
    status.textContent = `Round ${round} of ${ROUNDS}`;
    field.replaceChildren();
    field.setAttribute('aria-label', `${n} stars`);
    const cells = pick([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], n);
    for (const c of cells) {
      const s = el('span', 'mg-star', field, STAR_SVG);
      s.style.left = `${(((c % 4) + 0.5) / 4) * 100 + rand(-7, 7)}%`;
      s.style.top = `${((Math.floor(c / 4) + 0.5) / 3) * 100 + rand(-8, 8)}%`;
      s.style.setProperty('--k', rand(0.85, 1.1).toFixed(2));
      s.style.setProperty('--rot', `${rand(-20, 20).toFixed(0)}deg`);
      s.style.setProperty('--d', `${rand(0, 1.6).toFixed(2)}s`);
      ctx.on(s, 'pointerdown', (e) => {
        if (!ctx.live()) return;
        e.preventDefault();
        s.classList.toggle('mg-marked');
        ctx.sfx('click');
      });
    }
    const opts = pick([n - 2, n - 1, n + 1, n + 2].filter((x) => x >= 3 && x <= 14), 2);
    choiceRow.replaceChildren();
    for (const val of shuffle([n, ...opts])) {
      const b = el('button', 'mg-choice', choiceRow, `<span>${val}</span>`);
      b.dataset.n = String(val);
      onTap(ctx, b, () => {
        if (busy || b.classList.contains('mg-nope')) return;
        if (val === n) {
          busy = true;
          stage.dataset.ready = '0';
          b.classList.add('mg-right');
          if (round >= ROUNDS) {
            ctx.finish();
            return;
          }
          ctx.sfx('good');
          ctx.timeout(newRound, 800);
        } else {
          ctx.sfx('bad');
          ctx.shake(b);
          b.classList.add('mg-nope');
          b.setAttribute('aria-disabled', 'true');
        }
      });
    }
    busy = false;
    stage.dataset.ready = '1';
  };
  newRound();
  return {
    solve() {
      busy = true;
    },
  };
}

/* ------------------------------------------------------------------ 11. lights */

function bulbSVG() {
  let rays = '';
  for (let i = 0; i < 8; i++) {
    const a = (-90 + (i - 3.5) * 30) * (Math.PI / 180);
    const x1 = 50 + Math.cos(a) * 52;
    const y1 = 46 + Math.sin(a) * 52;
    const x2 = 50 + Math.cos(a) * 64;
    const y2 = 46 + Math.sin(a) * 64;
    rays += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}"/>`;
  }
  return (
    `<svg class="mg-bulbart" viewBox="-18 -22 136 152" aria-hidden="true">` +
    `<g class="mg-bulbrays" stroke="#ffb800" stroke-width="7" stroke-linecap="round">${rays}</g>` +
    `<circle class="mg-bulbglow" cx="50" cy="46" r="46"/>` +
    `<path class="mg-bulbglass" d="M50 8 C24 8 12 28 12 46 C12 62 22 72 30 82 C34 87 35 92 35 96 H65 C65 92 66 87 70 82 C78 72 88 62 88 46 C88 28 76 8 50 8 Z" stroke="${INK}" stroke-width="6"/>` +
    `<path class="mg-filament" d="M40 96 V74 L45 63 L50 74 L55 63 L60 74 V96" fill="none" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<rect x="33" y="96" width="34" height="10" rx="3" fill="#c9d3e6" stroke="${INK}" stroke-width="5"/>` +
    `<rect x="35" y="106" width="30" height="10" rx="3" fill="#c9d3e6" stroke="${INK}" stroke-width="5"/>` +
    `<path d="M42 116 H58 L54 124 H46 Z" fill="${INK}"/></svg>`
  );
}

function gameLights(ctx) {
  const { stage } = ctx;
  ctx.instr('Flip every switch to ON!');
  const top = el('div', 'mg-bulb-area', stage);
  const bulb = el('div', 'mg-bulb', top, bulbSVG());
  const glassPath = bulb.querySelector('.mg-bulbglass');
  const fil = bulb.querySelector('.mg-filament');
  const glow = bulb.querySelector('.mg-bulbglow');
  const label = el('div', 'mg-chip mg-bulbchip', top);
  const row = el('div', 'mg-switches', stage);

  const COUNT = 5;
  const states = Array.from({ length: COUNT }, () => Math.random() < 0.5);
  for (const i of pick([0, 1, 2, 3, 4], 2)) states[i] = false;
  const sw = states.map((on, i) => {
    const b = el(
      'button',
      'mg-switch',
      row,
      `<span class="mg-led"></span><span class="mg-sw-track"><span class="mg-lever"></span></span><span class="mg-sw-label"></span>`,
    );
    b.setAttribute('aria-label', `switch ${i + 1}`);
    return { el: b, label: b.querySelector('.mg-sw-label'), on };
  });

  const show = () => {
    let count = 0;
    for (const s of sw) {
      s.el.dataset.on = s.on ? '1' : '0';
      s.el.setAttribute('aria-pressed', s.on ? 'true' : 'false');
      s.label.textContent = s.on ? 'ON' : 'OFF';
      if (s.on) count++;
    }
    const f = count / COUNT;
    const all = count === COUNT;
    glassPath.setAttribute('fill', all ? '#ffd23f' : mixColor('#e3e8f1', '#ffe98a', f * 0.8));
    fil.setAttribute('stroke', all ? '#ff7a1a' : mixColor('#7d8aa3', '#ff9f1c', f));
    glow.style.opacity = all ? '1' : (f * 0.35).toFixed(2);
    top.classList.toggle('mg-lit', all);
    label.textContent = all ? 'Lights ON!' : `${count} of ${COUNT} on`;
    stage.dataset.on = String(count);
    return all;
  };
  show();

  for (const s of sw) {
    onTap(ctx, s.el, () => {
      s.on = !s.on;
      if (show()) ctx.finish();
      else ctx.sfx(s.on ? 'good' : 'click');
    });
  }
  return {
    solve() {
      for (const s of sw) s.on = true;
      show();
    },
  };
}

/* ------------------------------------------------------------------ 12. cool: cool the star core (fixes an overheat) */

const FLAME = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 6 C62 26 82 38 80 62 C78 82 64 94 50 94 C36 94 22 82 20 62 C19 46 30 38 34 24 C42 34 44 40 46 44 C50 30 50 18 50 6 Z" fill="#ff5b5b" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/><path d="M50 52 C58 62 64 68 62 78 C60 86 55 88 50 88 C45 88 40 86 38 78 C37 70 44 64 50 52 Z" fill="#ffd23f"/></svg>`;

function corePodSVG() {
  const sparkle = 'M70 35 Q72.5 45.5 83 48 Q72.5 50.5 70 61 Q67.5 50.5 57 48 Q67.5 45.5 70 35 Z';
  return (
    `<svg class="mg-pod" viewBox="0 0 140 96" aria-hidden="true">` +
    `<g class="mg-steamg" fill="#fff" stroke="${INK}" stroke-width="3"><circle class="mg-steam mg-steam-a" cx="23" cy="28" r="9"/><circle class="mg-steam mg-steam-b" cx="117" cy="28" r="9"/><circle class="mg-steam mg-steam-c" cx="106" cy="11" r="6"/></g>` +
    `<rect x="15" y="38" width="16" height="16" rx="3" fill="#7d8aa3" stroke="${INK}" stroke-width="4"/><rect x="109" y="38" width="16" height="16" rx="3" fill="#7d8aa3" stroke="${INK}" stroke-width="4"/>` +
    `<rect x="8" y="52" width="124" height="40" rx="14" fill="#c9d3e6" stroke="${INK}" stroke-width="5"/>` +
    `<circle cx="24" cy="74" r="5" fill="${INK}"/><circle cx="116" cy="74" r="5" fill="${INK}"/>` +
    `<circle class="mg-coreorb" cx="70" cy="48" r="30" stroke="${INK}" stroke-width="5"/>` +
    `<circle cx="70" cy="48" r="18" fill="#fff" opacity=".35"/>` +
    `<path d="${sparkle}" fill="#fff" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/></svg>`
  );
}

function gameCool(ctx) {
  const { stage } = ctx;
  ctx.instr('Hold the ice button to cool the core!');
  const status = el('div', 'mg-chip mg-status', stage);
  status.setAttribute('aria-live', 'polite');
  const row = el('div', 'mg-coolrow', stage);
  const thermo = el(
    'div',
    'mg-thermo',
    row,
    `<span class="mg-th-ico">${FLAME}</span><span class="mg-th-tube"><span class="mg-th-fill"></span></span><span class="mg-th-ico">${iceSVG()}</span>`,
  );
  thermo.setAttribute('role', 'meter');
  thermo.setAttribute('aria-label', 'star core heat');
  thermo.setAttribute('aria-valuemin', '0');
  thermo.setAttribute('aria-valuemax', '100');
  const fillEl = thermo.querySelector('.mg-th-fill');
  const side = el('div', 'mg-coolside', row);
  const pod = el('div', 'mg-podbox', side, corePodSVG());
  const orb = pod.querySelector('.mg-coreorb');
  const steam = pod.querySelector('.mg-steamg');
  const btn = el('button', 'mg-bigbtn mg-coolbtn', side, `${iceSVG('mg-coolart')}<span class="mg-btnlabel">HOLD</span>`);
  btn.setAttribute('aria-label', 'Hold to cool the star core');

  const COOL_S = 3;
  let temp = 1;
  let holding = false;
  const render = () => {
    fillEl.style.height = `${(8 + temp * 92).toFixed(1)}%`;
    fillEl.style.background = mixColor('#3d8bff', '#ff4d4d', temp);
    orb.setAttribute('fill', mixColor('#7cc4ff', '#ff6b4a', temp));
    steam.style.opacity = (temp * 0.95).toFixed(2);
    thermo.setAttribute('aria-valuenow', String(Math.round(temp * 100)));
    stage.dataset.temp = temp.toFixed(3);
    stage.classList.toggle('mg-cold', temp <= 0);
  };
  const say = (txt) => {
    if (status.textContent !== txt) status.textContent = txt;
  };
  say('Too hot!');
  render();

  ctx.tick((dt) => {
    if (!holding) return;
    temp = Math.max(0, temp - dt / COOL_S);
    render();
    if (temp <= 0) {
      say('Cool!');
      ctx.finish();
      return;
    }
    say(temp > 0.6 ? 'Cooling...' : temp > 0.25 ? 'Getting cooler...' : 'Almost cool!');
  });

  onHold(
    ctx,
    btn,
    () => {
      holding = true;
      btn.classList.add('mg-down');
      ctx.sfx('click');
    },
    () => {
      holding = false;
      btn.classList.remove('mg-down');
      if (ctx.live() && temp > 0) say('Keep holding!');
    },
  );
  return {
    solve() {
      holding = false;
      temp = 0;
      btn.classList.remove('mg-down');
      say('Cool!');
      render();
    },
  };
}

/* ------------------------------------------------------------------ fallback for an unknown id */

function gameFallback(ctx) {
  const { stage } = ctx;
  ctx.instr('Tap the big button 3 times!');
  let n = 0;
  const btn = el('button', 'mg-bigbtn mg-fallbtn', stage, '<span class="mg-btnlabel">TAP</span>');
  onTap(ctx, btn, () => {
    n++;
    btn.querySelector('.mg-btnlabel').textContent = n >= 3 ? 'YES!' : `${3 - n} more`;
    if (n >= 3) ctx.finish();
    else ctx.sfx('good');
  });
  return {};
}

const BUILDERS = {
  wires: gameWires,
  rainbow: gameRainbow,
  snow: gameCometIce,
  sun: gameCore,
  water: gameWater,
  fans: gameFans,
  radio: gameRadio,
  boxes: gameBoxes,
  window: gameWindow,
  stars: gameStars,
  lights: gameLights,
  cool: gameCool,
};
