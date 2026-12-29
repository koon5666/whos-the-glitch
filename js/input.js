// Keyboard, mouse and touch. Movement is read every frame; actions are callbacks.

const KEYMAP = {
  KeyE: 'use', Space: 'use', Enter: 'use',
  KeyR: 'report', KeyQ: 'power', KeyF: 'power', KeyG: 'sabotage',
  KeyM: 'map', Tab: 'map', Escape: 'pause', KeyP: 'pause',
};
const MOVE = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

export class Input {
  constructor(canvas, joyEl, on) {
    this.on = on; this.keys = new Set(); this.enabled = true;
    this.joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.drag = null;
    this.joyEl = joyEl;
    // a visible text box keeps its keys (a hidden one, like a closed dropdown, does not)
    const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.offsetParent !== null;
    addEventListener('keydown', (e) => {
      if (typing(e)) return;
      if (!this.enabled) {
        // menus, meetings, pause, end screen: normal browser keys (Tab, Space, Enter); Esc still pauses or closes
        if (e.code === 'Escape' && !e.repeat) on.action('pause', e);
        return;
      }
      if (MOVE[e.code]) { this.keys.add(e.code); e.preventDefault(); return; }
      const act = KEYMAP[e.code];
      if (act && !e.repeat) {
        // stop Space, Enter and Tab from also clicking or focusing a button
        if (act === 'map' || e.code === 'Space' || e.code === 'Enter') e.preventDefault();
        on.action(act, e);
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this._joyEnd(); this.drag = null; });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.45 && this.joy.id === null) {
        this.joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
        joyEl.hidden = false;
        joyEl.style.left = e.clientX + 'px'; joyEl.style.top = e.clientY + 'px';
        joyEl.firstElementChild.style.transform = 'translate(-50%,-50%)';
      } else if (!this.drag) {
        this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }
      try { canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.joy.id) {
        let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy;
        const r = Math.hypot(dx, dy), max = 56;
        if (r > max) { dx *= max / r; dy *= max / r; }
        this.joy.x = dx / max; this.joy.y = -dy / max;
        joyEl.firstElementChild.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      } else if (this.drag && e.pointerId === this.drag.id) {
        on.rotate(e.clientX - this.drag.x, e.clientY - this.drag.y);
        this.drag.x = e.clientX; this.drag.y = e.clientY;
      }
    });
    const end = (e) => {
      if (e.pointerId === this.joy.id) this._joyEnd();
      if (this.drag && e.pointerId === this.drag.id) this.drag = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); on.zoom(Math.sign(e.deltaY) * 0.9); }, { passive: false });
  }
  _joyEnd() { this.joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 }; this.joyEl.hidden = true; }

  // {x: right, y: forward}, length <= 1
  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) { this.keys.clear(); this._joyEnd(); this.drag = null; }
  }

  move() {
    if (!this.enabled) return { x: 0, y: 0 };
    let x = this.joy.x, y = this.joy.y;
    for (const k of this.keys) { const m = MOVE[k]; if (m) { x += m[0]; y += m[1]; } }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }
  clear() { this.keys.clear(); this._joyEnd(); this.drag = null; }
}
