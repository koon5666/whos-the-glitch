// The spaceship map: a grid of cells (1 cell = 1 world unit).
// Pure data + geometry helpers (collision, line of sight, path finding). No DOM.

import { clamp } from './util.js';

export const W = 56, H = 45;
export const FLOOR = 0, WALL = 1, PROP = 2;
export const WALL_H = 1.7;
export const AGENT_R = 0.35;

export const ROOMS = [
  { id: 'tower',    name: 'Star Lookout',  x: 2,  z: 2,  w: 12, h: 9,  floor: '#dde3fb', wall: '#7f8cff' },
  { id: 'rainbow',  name: 'Rainbow Lab',   x: 20, z: 2,  w: 16, h: 9,  floor: '#f8e2f1', wall: '#c08cff' },
  { id: 'snow',     name: 'Comet Lab',     x: 42, z: 2,  w: 12, h: 9,  floor: '#e0f1fb', wall: '#4fb8f0' },
  { id: 'workshop', name: 'Workshop',      x: 2,  z: 18, w: 12, h: 9,  floor: '#e6e8ee', wall: '#8f9bb3' },
  { id: 'hall',     name: 'Meeting Hall',  x: 20, z: 16, w: 16, h: 13, floor: '#fbefd0', wall: '#ff8f6a' },
  { id: 'engine',   name: 'Core Room',     x: 42, z: 18, w: 12, h: 9,  floor: '#e3f6f8', wall: '#3fd6e0' },
  { id: 'storage',  name: 'Cargo Bay',     x: 2,  z: 34, w: 12, h: 9,  floor: '#f1e6d8', wall: '#e0a060' },
  { id: 'garden',   name: 'Space Garden',  x: 20, z: 34, w: 16, h: 9,  floor: '#dcf3d4', wall: '#62cc6e' },
  { id: 'wind',     name: 'Air Room',      x: 42, z: 34, w: 12, h: 9,  floor: '#dff3f0', wall: '#4fc9b8' },
];
export const HALLWAY = { id: 'hallway', name: 'Hallway', floor: '#d5dae6', wall: '#a9b3cc' };
export { CORRIDORS };

// 4-wide corridors between rooms. Rainbow-Snow and Storage-Garden are left out on
// purpose, so Comet Lab and Cargo Bay are quiet dead ends (good hiding spots).
const CORRIDORS = [
  { x: 14, z: 4,  w: 6, h: 4 }, // tower - rainbow
  { x: 14, z: 20, w: 6, h: 4 }, // workshop - hall
  { x: 36, z: 20, w: 6, h: 4 }, // hall - engine
  { x: 36, z: 36, w: 6, h: 4 }, // garden - wind
  { x: 6,  z: 11, w: 4, h: 7 }, // tower - workshop
  { x: 6,  z: 27, w: 4, h: 7 }, // workshop - storage
  { x: 26, z: 11, w: 4, h: 5 }, // rainbow - hall
  { x: 26, z: 29, w: 4, h: 5 }, // hall - garden
  { x: 46, z: 11, w: 4, h: 7 }, // snow - engine
  { x: 46, z: 27, w: 4, h: 7 }, // engine - wind
];

// Furniture that blocks walking (but not seeing).
export const PROPS = [
  { type: 'table',     room: 'hall',     x: 26, z: 20, w: 4, h: 4 },
  { type: 'vat',       room: 'rainbow',  x: 23, z: 5,  w: 2, h: 2, color: '#ff5fa2' },
  { type: 'vat',       room: 'rainbow',  x: 31, z: 5,  w: 2, h: 2, color: '#5fb8ff' },
  { type: 'snowmaker', room: 'snow',     x: 46, z: 5,  w: 3, h: 2 },
  { type: 'sun',       room: 'engine',   x: 46, z: 21, w: 3, h: 3 },
  { type: 'tree',      room: 'garden',   x: 27, z: 37, w: 2, h: 2 },
  { type: 'planter',   room: 'garden',   x: 22, z: 39, w: 3, h: 1 },
  { type: 'planter',   room: 'garden',   x: 31, z: 39, w: 3, h: 1 },
  { type: 'fan',       room: 'wind',     x: 49, z: 38, w: 2, h: 2 },
  { type: 'crate',     room: 'storage',  x: 4,  z: 37, w: 2, h: 2 },
  { type: 'crate',     room: 'storage',  x: 9,  z: 36, w: 1, h: 1 },
  { type: 'crate',     room: 'storage',  x: 10, z: 40, w: 2, h: 1 },
  { type: 'bench',     room: 'workshop', x: 10, z: 25, w: 3, h: 1 },
  { type: 'radar',     room: 'tower',    x: 3,  z: 3,  w: 2, h: 2 },
];

// Machines built into the walls. id = minigame id.
// [id, kind, room, wall side, offset along that wall]
const STATION_DEFS = [
  ['wires',   'task', 'workshop', 'W', 2],
  ['lights',  'fix',  'workshop', 'S', 1],
  ['rainbow', 'task', 'rainbow',  'N', 8],
  ['snow',    'task', 'snow',     'N', 2],
  ['sun',     'task', 'engine',   'E', 2],
  ['cool',    'fix',  'engine',   'S', 9],
  ['water',   'task', 'garden',   'S', 4],
  ['fans',    'task', 'wind',     'E', 3],
  ['radio',   'task', 'tower',    'N', 8],
  ['stars',   'task', 'tower',    'E', 7],
  ['boxes',   'task', 'storage',  'W', 5],
  ['window',  'task', 'hall',     'N', 2],
];
export const TASK_INFO = {
  wires:   { title: 'Fix the Wires',      color: '#ffcf3f' },
  lights:  { title: 'Turn the Lights On', color: '#fff36b' },
  rainbow: { title: 'Mix the Rainbow',    color: '#ff6fb5' },
  snow:    { title: 'Catch Comet Ice',        color: '#9fe3ff' },
  sun:     { title: 'Charge the Star Core',   color: '#5ff0ff' },
  cool:    { title: 'Cool the Star Core',     color: '#6fd3ff' },
  water:   { title: 'Water the Space Plants', color: '#7be07b' },
  fans:    { title: 'Fix the Air Fans',       color: '#6fe3d3' },
  radio:   { title: 'Tune the Space Radio',   color: '#a58bff' },
  stars:   { title: 'Count the Stars',        color: '#ffe066' },
  boxes:   { title: 'Sort the Cargo',         color: '#e0a36b' },
  window:  { title: 'Clean the Space Window', color: '#bfe8ff' },
};
export const FIX_FOR = { lights: 'lights', overheat: 'cool' }; // sabotage -> station id

// Secret teleporters (called tubes in the code). Same net = connected.
export const TUBES = [
  { id: 't-tower',   room: 'tower',   x: 4,  z: 9,  net: 'A' },
  { id: 't-storage', room: 'storage', x: 12, z: 41, net: 'A' },
  { id: 't-garden',  room: 'garden',  x: 34, z: 41, net: 'A' },
  { id: 't-rainbow', room: 'rainbow', x: 34, z: 9,  net: 'B' },
  { id: 't-snow',    room: 'snow',    x: 52, z: 9,  net: 'B' },
  { id: 't-wind',    room: 'wind',    x: 52, z: 41, net: 'B' },
];

// The emergency bell sits on the hall table.
export const BELL = { x: 28, z: 22, r: 2.0 };

const SQRT2 = Math.SQRT2;
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2]];

export class GameMap {
  constructor() {
    this.W = W; this.H = H;
    this.grid = new Uint8Array(W * H).fill(WALL);
    this.roomIdx = new Int8Array(W * H).fill(-1);
    this.rooms = ROOMS;
    this.roomById = Object.fromEntries(ROOMS.map(r => [r.id, r]));
    ROOMS.forEach((r, i) => this._fill(r.x, r.z, r.w, r.h, FLOOR, i));
    CORRIDORS.forEach(c => this._fill(c.x, c.z, c.w, c.h, FLOOR, -1));
    PROPS.forEach(p => this._fill(p.x, p.z, p.w, p.h, PROP, null));

    this.nearWall = new Uint8Array(W * H);
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
      if (this.blocked(x, z)) continue;
      for (const [dx, dz] of NB) if (this.blocked(x + dx, z + dz)) { this.nearWall[z * W + x] = 1; break; }
    }

    this.stations = STATION_DEFS.map(([id, kind, room, side, off]) => {
      const r = this.roomById[room];
      let wx, wz, ux, uz, nx = 0, nz = 0;
      if (side === 'N') { wx = r.x + off; wz = r.z - 1; ux = wx; uz = r.z; nz = 1; }
      if (side === 'S') { wx = r.x + off; wz = r.z + r.h; ux = wx; uz = wz - 1; nz = -1; }
      if (side === 'W') { wx = r.x - 1; wz = r.z + off; ux = r.x; uz = wz; nx = 1; }
      if (side === 'E') { wx = r.x + r.w; wz = r.z + off; ux = wx - 1; uz = wz; nx = -1; }
      if (this.cell(wx, wz) !== WALL) throw new Error(`station ${id}: wall cell is open`);
      if (this.cell(ux, uz) !== FLOOR) throw new Error(`station ${id}: use cell is blocked`);
      return {
        id, kind, room, title: TASK_INFO[id].title, color: TASK_INFO[id].color,
        // the machine face (on the wall surface) and where a robot stands to use it
        fx: wx + 0.5 + nx * 0.5, fz: wz + 0.5 + nz * 0.5, nx, nz,
        x: ux + 0.5, z: uz + 0.5,
      };
    });
    this.stationById = Object.fromEntries(this.stations.map(s => [s.id, s]));

    this.tubes = TUBES.map(t => {
      if (this.cell(t.x, t.z) !== FLOOR) throw new Error(`tube ${t.id} is not on the floor`);
      return { ...t, wx: t.x + 0.5, wz: t.z + 0.5 };
    });
    this.tubeById = Object.fromEntries(this.tubes.map(t => [t.id, t]));
  }

  _fill(x0, z0, w, h, v, room) {
    for (let z = z0; z < z0 + h; z++) for (let x = x0; x < x0 + w; x++) {
      this.grid[z * W + x] = v;
      if (room !== null) this.roomIdx[z * W + x] = room;
    }
  }

  cell(cx, cz) {
    if (cx < 0 || cz < 0 || cx >= W || cz >= H) return WALL;
    return this.grid[cz * W + cx];
  }
  blocked(cx, cz) { return this.cell(cx, cz) !== FLOOR; }

  roomAt(x, z) {
    const cx = Math.floor(x), cz = Math.floor(z);
    if (cx < 0 || cz < 0 || cx >= W || cz >= H) return HALLWAY;
    const i = this.roomIdx[cz * W + cx];
    return i >= 0 ? ROOMS[i] : HALLWAY;
  }

  tubesLinked(tubeId) {
    const t = this.tubeById[tubeId];
    return this.tubes.filter(o => o.net === t.net && o.id !== t.id);
  }

  circleFree(x, z, r) {
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r), z0 = Math.floor(z - r), z1 = Math.floor(z + r);
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      if (!this.blocked(cx, cz)) continue;
      const nx = clamp(x, cx, cx + 1), nz = clamp(z, cz, cz + 1);
      if ((x - nx) ** 2 + (z - nz) ** 2 < r * r) return false;
    }
    return true;
  }

  // Push a circle out of walls and props.
  resolve(p, r) {
    for (let it = 0; it < 4; it++) {
      let moved = false;
      const x0 = Math.floor(p.x - r), x1 = Math.floor(p.x + r), z0 = Math.floor(p.z - r), z1 = Math.floor(p.z + r);
      for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
        if (!this.blocked(cx, cz)) continue;
        const nx = clamp(p.x, cx, cx + 1), nz = clamp(p.z, cz, cz + 1);
        const dx = p.x - nx, dz = p.z - nz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2), push = r - d;
          p.x += (dx / d) * push; p.z += (dz / d) * push;
        } else {
          const l = p.x - cx, rr = cx + 1 - p.x, t = p.z - cz, b = cz + 1 - p.z, m = Math.min(l, rr, t, b);
          if (m === l) p.x = cx - r; else if (m === rr) p.x = cx + 1 + r; else if (m === t) p.z = cz - r; else p.z = cz + 1 + r;
        }
        moved = true;
      }
      if (!moved) break;
    }
  }

  // Move a circle by (dx, dz), sliding along walls.
  move(p, dx, dz, r = AGENT_R) {
    const len = Math.hypot(dx, dz);
    if (len < 1e-9) return;
    const steps = Math.max(1, Math.ceil(len / 0.12));
    for (let i = 0; i < steps; i++) {
      p.x += dx / steps; p.z += dz / steps;
      this.resolve(p, r);
    }
  }

  // Line of sight: only walls block it (props are low).
  los(ax, az, bx, bz) {
    let x = Math.floor(ax), z = Math.floor(az);
    const tx = Math.floor(bx), tz = Math.floor(bz);
    const dx = bx - ax, dz = bz - az;
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity, tdz = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    let tmx = dx !== 0 ? (dx > 0 ? x + 1 - ax : ax - x) * tdx : Infinity;
    let tmz = dz !== 0 ? (dz > 0 ? z + 1 - az : az - z) * tdz : Infinity;
    for (let n = 0; n < 400; n++) {
      if (this.cell(x, z) === WALL) return false;
      if (x === tx && z === tz) return true;
      if (tmx < tmz) { tmx += tdx; x += sx; } else { tmz += tdz; z += sz; }
    }
    return true;
  }

  walkLine(ax, az, bx, bz, r) {
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / 0.2));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      if (!this.circleFree(ax + (bx - ax) * t, az + (bz - az) * t, r)) return false;
    }
    return true;
  }

  nearestFree(cx, cz) {
    if (!this.blocked(cx, cz)) return [cx, cz];
    for (let rad = 1; rad < 10; rad++) {
      let best = null, bd = Infinity;
      for (let z = cz - rad; z <= cz + rad; z++) for (let x = cx - rad; x <= cx + rad; x++) {
        if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) !== rad || this.blocked(x, z)) continue;
        const d = (x - cx) ** 2 + (z - cz) ** 2;
        if (d < bd) { bd = d; best = [x, z]; }
      }
      if (best) return best;
    }
    return [28, 18];
  }

  // A* over cells, then string-pulled into a short list of world waypoints.
  findPath(ax, az, bx, bz) {
    let [sx, sz] = this.nearestFree(Math.floor(ax), Math.floor(az));
    let gx = Math.floor(bx), gz = Math.floor(bz), exact = true;
    if (this.blocked(gx, gz)) { [gx, gz] = this.nearestFree(gx, gz); exact = false; }
    const goalPt = exact ? { x: bx, z: bz } : { x: gx + 0.5, z: gz + 0.5 };
    if (sx === gx && sz === gz) return [goalPt];

    const N = W * H, start = sz * W + sx, goal = gz * W + gx;
    const g = this._g || (this._g = new Float32Array(N));
    const came = this._came || (this._came = new Int32Array(N));
    const closed = this._closed || (this._closed = new Uint8Array(N));
    g.fill(Infinity); came.fill(-1); closed.fill(0);
    const heap = new Heap();
    const h = (i) => { const x = i % W, z = (i / W) | 0, ddx = Math.abs(x - gx), ddz = Math.abs(z - gz); return Math.max(ddx, ddz) + (SQRT2 - 1) * Math.min(ddx, ddz); };
    g[start] = 0; heap.push(start, h(start));
    let found = false;
    while (heap.size) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      if (cur === goal) { found = true; break; }
      closed[cur] = 1;
      const cx = cur % W, cz = (cur / W) | 0;
      for (const [dx, dz, cost] of NB) {
        const nx = cx + dx, nz = cz + dz;
        if (this.blocked(nx, nz)) continue;
        if (dx && dz && (this.blocked(cx + dx, cz) || this.blocked(cx, cz + dz))) continue;
        const ni = nz * W + nx;
        if (closed[ni]) continue;
        const ng = g[cur] + cost + (this.nearWall[ni] ? 0.6 : 0);
        if (ng < g[ni]) { g[ni] = ng; came[ni] = cur; heap.push(ni, ng + h(ni)); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let i = goal; i !== start && i !== -1; i = came[i]) cells.push({ x: (i % W) + 0.5, z: ((i / W) | 0) + 0.5 });
    cells.reverse();
    cells[cells.length - 1] = goalPt;

    // string pulling (look ahead a limited number of points to stay cheap)
    const out = [];
    let cur = { x: ax, z: az }, i = 0;
    while (i < cells.length) {
      let j = Math.min(cells.length - 1, i + 14);
      while (j > i && !this.walkLine(cur.x, cur.z, cells[j].x, cells[j].z, AGENT_R + 0.06)) j--;
      out.push(cells[j]); cur = cells[j]; i = j + 1;
    }
    return out;
  }

  randomPointIn(roomId, rng) {
    const r = this.roomById[roomId];
    for (let tries = 0; tries < 40; tries++) {
      const cx = r.x + 1 + rng.int(r.w - 2), cz = r.z + 1 + rng.int(r.h - 2);
      if (this.blocked(cx, cz)) continue;
      if (tries < 30 && this.nearWall[cz * W + cx]) continue;
      return { x: cx + 0.5 + rng.range(-0.25, 0.25), z: cz + 0.5 + rng.range(-0.25, 0.25) };
    }
    return { x: r.x + r.w / 2, z: r.z + r.h / 2 };
  }
}

class Heap {
  constructor() { this.i = []; this.p = []; }
  get size() { return this.i.length; }
  push(item, pri) {
    const I = this.i, P = this.p;
    let k = I.length; I.push(item); P.push(pri);
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (P[up] <= pri) break;
      I[k] = I[up]; P[k] = P[up]; k = up;
    }
    I[k] = item; P[k] = pri;
  }
  pop() {
    const I = this.i, P = this.p, top = I[0];
    const lastI = I.pop(), lastP = P.pop();
    if (I.length) {
      let k = 0;
      const n = I.length;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= n) break;
        if (c + 1 < n && P[c + 1] < P[c]) c++;
        if (P[c] >= lastP) break;
        I[k] = I[c]; P[k] = P[c]; k = c;
      }
      I[k] = lastI; P[k] = lastP;
    }
    return top;
  }
}
