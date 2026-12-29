// Draws the game with three.js. Reads game state, never changes it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from '../vendor/RoundedBoxGeometry.js';
import { W, H, WALL, FLOOR, WALL_H, ROOMS, HALLWAY, PROPS, BELL, CORRIDORS } from './map.js';
import { angleLerp, clamp } from './util.js';

const PX = 32; // floor texture pixels per cell
const SPACE_TOP = '#060920', SPACE_LOW = '#1b1447', FOG = '#131737', DARK = '#05060f';

// ---------- shared bits ----------
const geo = {
  foot: new THREE.CapsuleGeometry(0.075, 0.1, 4, 8),
  body: new THREE.CapsuleGeometry(0.3, 0.28, 6, 16),
  belly: new THREE.CircleGeometry(0.12, 20),
  head: new RoundedBoxGeometry(0.66, 0.5, 0.52, 4, 0.14),
  screen: new RoundedBoxGeometry(0.5, 0.32, 0.06, 3, 0.05),
  eye: new THREE.SphereGeometry(0.055, 12, 10),
  stick: new THREE.CylinderGeometry(0.018, 0.018, 0.2, 6),
  ball: new THREE.SphereGeometry(0.065, 12, 10),
  arm: new THREE.CapsuleGeometry(0.065, 0.16, 4, 8),
  shadow: new THREE.CircleGeometry(0.5, 24),
};
geo.shadow.rotateX(-Math.PI / 2);
geo.belly.translate(0, 0, 0);

function shadowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(20,20,40,0.45)'); gr.addColorStop(1, 'rgba(20,20,40,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let SHADOW_TEX = null;

let STONE_TEX = null;
function stoneTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 420; i++) {
    const v = (150 + Math.random() * 105) | 0;
    x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.random() * 64, Math.random() * 64, 1 + Math.random() * 2.5, 1 + Math.random() * 2.5);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const SHARED_GEO = new Set(Object.values(geo));
const BURST_GEO = new THREE.OctahedronGeometry(1); // scaled per particle
SHARED_GEO.add(BURST_GEO);
// Free GPU memory of a removed object. Shared geometries and textures stay.
function disposeTree(obj) {
  obj.traverse(o => {
    if (o.geometry && !SHARED_GEO.has(o.geometry)) o.geometry.dispose();
    const m = o.material;
    if (m) (Array.isArray(m) ? m : [m]).forEach(x => x.dispose());
  });
}

function lighten(hex, k) { const c = new THREE.Color(hex); c.lerp(new THREE.Color('#ffffff'), k); return c; }

// ---------- robot ----------
export function makeRobot(color, hat) {
  SHADOW_TEX ||= shadowTexture();
  const mats = [];
  const M = (m) => { mats.push(m); return m; };
  const bodyMat = M(new THREE.MeshLambertMaterial({ color }));
  const headMat = M(new THREE.MeshLambertMaterial({ color: lighten(color, 0.12) }));
  const darkMat = M(new THREE.MeshLambertMaterial({ color: '#2a2f45' }));
  const screenMat = M(new THREE.MeshBasicMaterial({ color: '#1b2140' }));
  const eyeMat = M(new THREE.MeshBasicMaterial({ color: '#a8fbff' }));
  const bellyMat = M(new THREE.MeshLambertMaterial({ color: lighten(color, 0.55) }));
  const glowMat = M(new THREE.MeshBasicMaterial({ color: lighten(color, 0.35) }));
  const shadowMat = M(new THREE.MeshBasicMaterial({ map: SHADOW_TEX, transparent: true, depthWrite: false }));

  const root = new THREE.Group();
  const rig = new THREE.Group(); root.add(rig); // bobs + turns

  const shadow = new THREE.Mesh(geo.shadow, shadowMat); shadow.position.y = 0.02; shadow.renderOrder = 1; root.add(shadow);
  const feet = [-0.14, 0.14].map(x => { const f = new THREE.Mesh(geo.foot, darkMat); f.rotation.x = Math.PI / 2; f.position.set(x, 0.08, 0.03); rig.add(f); return f; });
  const body = new THREE.Mesh(geo.body, bodyMat); body.position.y = 0.56; rig.add(body);
  const belly = new THREE.Mesh(geo.belly, bellyMat); belly.position.set(0, 0.55, 0.305); rig.add(belly);
  const headPivot = new THREE.Group(); headPivot.position.y = 1.2; rig.add(headPivot);
  const head = new THREE.Mesh(geo.head, headMat); headPivot.add(head);
  const screen = new THREE.Mesh(geo.screen, screenMat); screen.position.set(0, 0.01, 0.25); headPivot.add(screen);
  const eyes = [-0.11, 0.11].map(x => { const e = new THREE.Mesh(geo.eye, eyeMat); e.scale.set(1, 1.45, 0.5); e.position.set(x, 0.02, 0.285); headPivot.add(e); return e; });
  const stick = new THREE.Mesh(geo.stick, darkMat); stick.position.y = 0.34; headPivot.add(stick);
  const ball = new THREE.Mesh(geo.ball, glowMat); ball.position.y = 0.46; headPivot.add(ball);
  const arms = [-1, 1].map(s => {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.34, 0.8, 0);
    const arm = new THREE.Mesh(geo.arm, bodyMat); arm.position.y = -0.13; pivot.add(arm);
    rig.add(pivot); return pivot;
  });
  const hatObj = makeHat(hat, M);
  if (hatObj) { hatObj.position.y = 0.25; headPivot.add(hatObj); }

  return { root, rig, headPivot, feet, arms, eyes, ball, mats, shadowMat, hatObj, shadow, blink: Math.random() * 4, phase: Math.random() * 10, ghost: false };
}

function makeHat(type, M) {
  const g = new THREE.Group();
  const L = (c) => M(new THREE.MeshLambertMaterial({ color: c }));
  if (type === 'party') {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.38, 16), L('#ff5fa2')); cone.position.y = 0.19; g.add(cone);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), L('#ffe14d')); pom.position.y = 0.4; g.add(pom);
    g.rotation.z = 0.18; g.position.x = 0.05;
  } else if (type === 'crown') {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 16, 1, true), M(new THREE.MeshLambertMaterial({ color: '#ffc61a', side: THREE.DoubleSide }))); band.position.y = 0.06; g.add(band);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2, spike = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 6), L('#ffc61a'));
      spike.position.set(Math.cos(a) * 0.19, 0.17, Math.sin(a) * 0.19); g.add(spike);
    }
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), L('#ff4d6d')); gem.position.set(0, 0.07, 0.2); g.add(gem);
  } else if (type === 'tophat') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 20), L('#22223a')); g.add(brim);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 20), L('#22223a')); top.position.y = 0.16; g.add(top);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.06, 20), L('#e8463c')); band.position.y = 0.05; g.add(band);
  } else if (type === 'propeller') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), L('#3d7bff')); g.add(cap);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 6), L('#ffd23f')); pin.position.y = 0.28; g.add(pin);
    const prop = new THREE.Group(); prop.position.y = 0.34; g.add(prop);
    [0, Math.PI].forEach((r, i) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.015, 0.07), L(i ? '#ff4d4d' : '#2fbf5b')); b.position.x = 0.13; const p = new THREE.Group(); p.rotation.y = r; p.add(b); prop.add(p); });
    g.userData.spin = prop; g.position.y = -0.02;
  } else if (type === 'bow') {
    [-1, 1].forEach(s => { const w = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 12), L('#ff6fb5')); w.rotation.z = s * Math.PI / 2; w.position.set(s * 0.09, 0.04, 0); g.add(w); });
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), L('#ff3d8b')); knot.position.y = 0.04; g.add(knot);
    g.position.x = 0.14; g.rotation.z = -0.3;
  } else if (type === 'chef') {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.14, 18), L('#ffffff')); band.position.y = 0.07; g.add(band);
    [[0, 0.24, 0], [-0.1, 0.2, 0.05], [0.1, 0.2, -0.04], [0.02, 0.21, 0.11]].forEach(([x, y, z]) => { const p = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), L('#ffffff')); p.position.set(x, y, z); g.add(p); });
  } else return null;
  return g;
}

// ---------- the renderer ----------
export class Renderer {
  constructor(canvas, map, labelLayer) {
    this.map = map;
    this.labelLayer = labelLayer;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 300);
    this.yaw = 0; this.pitch = 0.95; this.dist = 10.5; this.curDist = 10.5;
    this.focus = new THREE.Vector3(BELL.x, 0, BELL.z + 4);
    this.time = 0;
    this.dark = 0; // 0 = normal light, 1 = lights out
    this.robots = new Map(); this.bodies = new Map(); this.fx = [];
    this.stationFx = [];
    this._v = new THREE.Vector3();
    this._buildSky();
    this._buildLights();
    this._buildWorld();
  }

  resize(w, h) {
    this.gl.setSize(w, h, false);
    const aspect = w / Math.max(1, h);
    this.camera.aspect = aspect;
    // portrait phones: widen the view so the sides are not cut off
    this.camera.fov = aspect >= 1 ? 48 : Math.min(72, 2 * Math.atan(Math.tan(24 * Math.PI / 180) / Math.sqrt(aspect)) * 180 / Math.PI);
    this.camera.updateProjectionMatrix();
  }

  _buildSky() {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, SPACE_TOP); gr.addColorStop(1, SPACE_LOW);
    x.fillStyle = gr; x.fillRect(0, 0, 4, 256);
    this.skyTex = new THREE.CanvasTexture(c); this.skyTex.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = this.skyTex;
    this.fogColor = new THREE.Color(FOG);
    this.scene.fog = new THREE.Fog(this.fogColor, 30, 70);
    this._buildSpace();
  }

  // stars all around the ship and a few planets far away (never fogged)
  _buildSpace() {
    const n = 1800, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const tints = [[1, 1, 1], [0.8, 0.88, 1], [1, 0.95, 0.75], [1, 0.82, 0.95]];
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 150, s = Math.sqrt(1 - u * u);
      pos.set([Math.cos(a) * s * r, u * r, Math.sin(a) * s * r], i * 3);
      const t = tints[i % 4], k = 0.55 + Math.random() * 0.45;
      col.set([t[0] * k, t[1] * k, t[2] * k], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, fog: false }));
    this.stars.position.set(W / 2, 0, H / 2);
    this.scene.add(this.stars);
    const planet = (r, color, x, y, z, ring) => {
      const p = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 24), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.25, fog: false }));
      p.position.set(x, y, z); this.scene.add(p);
      if (ring) {
        const rg = new THREE.Mesh(new THREE.RingGeometry(r * 1.35, r * 1.8, 64), new THREE.MeshBasicMaterial({ color: ring, transparent: true, opacity: 0.55, side: THREE.DoubleSide, fog: false }));
        rg.position.copy(p.position); rg.rotation.set(-Math.PI / 2 + 0.35, 0.2, 0); this.scene.add(rg);
      }
    };
    planet(26, '#6f7dff', W / 2 + 75, -55, H / 2 + 45, '#ffd38a');
    planet(9, '#ff8fb8', W / 2 - 70, -18, -55);
    planet(4, '#9ff7c4', W / 2 - 40, -40, H + 60);
  }

  _buildLights() {
    this.hemi = new THREE.HemisphereLight('#ffffff', '#b9a7d6', 1.9);
    this.sun = new THREE.DirectionalLight('#fff6e0', 1.6);
    this.sun.position.set(-20, 40, 15);
    this.lamp = new THREE.PointLight('#ffe9a8', 0, 9, 1.4); // the player's lantern when the lights go out
    this.scene.add(this.hemi, this.sun, this.lamp);
  }

  _buildWorld() {
    const map = this.map, S = this.scene;
    // floor: metal panels painted on a canvas
    const c = document.createElement('canvas'); c.width = W * PX; c.height = H * PX;
    const x = c.getContext('2d');
    x.fillStyle = '#5a6286'; x.fillRect(0, 0, c.width, c.height);
    const rivet = (X, Z) => { x.beginPath(); x.arc(X, Z, 1.6, 0, Math.PI * 2); x.fill(); };
    for (let z = 0; z < H; z++) for (let cx = 0; cx < W; cx++) {
      if (map.cell(cx, z) === WALL) continue;
      const r = map.roomAt(cx + 0.5, z + 0.5);
      const X = cx * PX, Z = z * PX;
      x.fillStyle = r.floor; x.fillRect(X, Z, PX, PX);
      // panel edges: light top-left, dark bottom-right
      x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(X, Z, PX, 2); x.fillRect(X, Z, 2, PX);
      x.fillStyle = 'rgba(30,35,70,0.13)'; x.fillRect(X, Z + PX - 2, PX, 2); x.fillRect(X + PX - 2, Z, 2, PX);
      if ((cx + z) % 2 === 0) { x.fillStyle = 'rgba(30,35,70,0.2)'; rivet(X + 6, Z + 6); rivet(X + PX - 6, Z + 6); rivet(X + 6, Z + PX - 6); rivet(X + PX - 6, Z + PX - 6); }
      // a coloured trim along the walls of each room
      if (r !== HALLWAY) {
        x.fillStyle = r.wall; x.globalAlpha = 0.5;
        if (map.cell(cx, z - 1) === WALL) x.fillRect(X, Z, PX, 5);
        if (map.cell(cx, z + 1) === WALL) x.fillRect(X, Z + PX - 5, PX, 5);
        if (map.cell(cx - 1, z) === WALL) x.fillRect(X, Z, 5, PX);
        if (map.cell(cx + 1, z) === WALL) x.fillRect(X + PX - 5, Z, 5, PX);
        x.globalAlpha = 1;
      }
    }
    // glowing guide lines down the middle of each hallway
    x.strokeStyle = 'rgba(40,170,255,0.6)'; x.lineWidth = 4; x.setLineDash([14, 10]);
    for (const k of CORRIDORS) {
      x.beginPath();
      if (k.w >= k.h) { x.moveTo(k.x * PX, (k.z + k.h / 2) * PX); x.lineTo((k.x + k.w) * PX, (k.z + k.h / 2) * PX); }
      else { x.moveTo((k.x + k.w / 2) * PX, k.z * PX); x.lineTo((k.x + k.w / 2) * PX, (k.z + k.h) * PX); }
      x.stroke();
    }
    x.setLineDash([]);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    for (const r of ROOMS) {
      x.font = `600 ${r.w >= 14 ? 44 : 38}px Fredoka, 'Arial Rounded MT Bold', system-ui, sans-serif`;
      x.fillStyle = 'rgba(40,30,80,0.09)';
      const ty = r.id === 'hall' ? r.z + 1.6 : r.z + r.h - 1.5;
      x.fillText(r.name, (r.x + r.w / 2) * PX, ty * PX);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.gl.capabilities.getMaxAnisotropy();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({ map: tex }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, 0, H / 2);
    S.add(floor);

    this._buildShip();

    // walls: light metal sides tinted by the room, flat tops with a coloured rim next to each room
    const cells = [];
    for (let z = 0; z < H; z++) for (let cx = 0; cx < W; cx++) if (map.cell(cx, z) === WALL) cells.push([cx, z]);
    const wallGeo = new THREE.BoxGeometry(1, WALL_H, 1);
    const cols = [], pos = wallGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) { const v = pos.getY(i) > 0 ? 1 : 0.78; cols.push(v, v, v); }
    wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const walls = new THREE.InstancedMesh(wallGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), cells.length);
    const capGeo = new THREE.PlaneGeometry(1, 1); capGeo.rotateX(-Math.PI / 2);
    const caps = new THREE.InstancedMesh(capGeo, new THREE.MeshLambertMaterial(), cells.length);
    const m4 = new THREE.Matrix4(), col = new THREE.Color(), metal = new THREE.Color('#eef1f8'), slate = new THREE.Color('#6b759e');
    cells.forEach(([cx, z], i) => {
      const room = this._wallRoom(cx, z);
      m4.makeTranslation(cx + 0.5, WALL_H / 2, z + 0.5); walls.setMatrixAt(i, m4);
      col.set(room ? room.wall : '#a9b3cc').lerp(metal, 0.55); walls.setColorAt(i, col);
      m4.makeTranslation(cx + 0.5, WALL_H + 0.002, z + 0.5); caps.setMatrixAt(i, m4);
      if (room) col.set(room.wall).lerp(metal, 0.15); else col.copy(slate);
      caps.setColorAt(i, col);
    });
    S.add(walls, caps);

    PROPS.forEach(p => S.add(this._prop(p)));
    this._buildStations();
    this._buildPortholes();
    this._buildTubes();
  }

  // the room (or hallway) next to a wall cell, or null for walls deep inside
  _wallRoom(cx, z) {
    const map = this.map;
    for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      if (map.cell(cx + dx, z + dz) === WALL) continue;
      return map.roomAt(cx + dx + 0.5, z + dz + 0.5);
    }
    return null;
  }

  // the spaceship around the rooms: hull, nose, wings and engines
  _buildShip() {
    const S = this.scene;
    const L = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
    const hull = new THREE.Mesh(new RoundedBoxGeometry(W + 2, 3.2, H + 2, 4, 1.2), L('#dfe5f2'));
    hull.position.set(W / 2, -1.62, H / 2); S.add(hull);
    const stripe = new THREE.Mesh(new RoundedBoxGeometry(W + 2.4, 0.55, H + 2.4, 3, 0.27), L('#4d6dff'));
    stripe.position.set(W / 2, -1.1, H / 2); S.add(stripe);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), L('#b9c2d8'));
    belly.scale.set(W * 0.5, 2.6, H * 0.52); belly.position.set(W / 2, -3, H / 2); S.add(belly);
    // nose (kept below the floor) with a glass cockpit bubble in front
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), L('#dfe5f2'));
    nose.scale.set(W * 0.4, 1.7, 14); nose.position.set(W / 2, -1.8, 0); S.add(nose);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), L('#3554c9', { emissive: '#1b2f8a', emissiveIntensity: 0.6 }));
    glass.scale.set(9, 2.2, 6); glass.position.set(W / 2, -0.9, -6.5); S.add(glass);
    // wings with blinking tip lights
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(13, 8); shape.lineTo(14, 18); shape.lineTo(0, 26); shape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.7, bevelEnabled: false }); wingGeo.rotateX(Math.PI / 2);
    this.tipLights = [];
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, L('#c7cfe3', { side: THREE.DoubleSide }));
      wing.scale.x = side; wing.position.set(side < 0 ? 0 : W, -1.0, H / 2 - 13); S.add(wing);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 10), new THREE.MeshBasicMaterial({ color: side < 0 ? '#ff4d4d' : '#3dff7a' }));
      tip.position.set(side < 0 ? -13.5 : W + 13.5, -1.3, H / 2); S.add(tip); this.tipLights.push(tip);
    }
    // three engines with flickering flames at the back
    this.flames = [];
    for (const ex of [-15, 0, 15]) {
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, 7, 28), L('#bcc5da'));
      eng.rotation.x = Math.PI / 2; eng.position.set(W / 2 + ex, -1.7, H + 2.5); S.add(eng);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.35, 10, 32), L('#3a4160'));
      ring.position.set(W / 2 + ex, -1.7, H + 6); S.add(ring);
      const glow = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide };
      const flame = new THREE.Mesh(new THREE.ConeGeometry(2.4, 7, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#5ff0ff', opacity: 0.75, ...glow }));
      flame.rotation.x = Math.PI / 2; flame.position.set(W / 2 + ex, -1.7, H + 9.5); S.add(flame);
      const core = new THREE.Mesh(new THREE.ConeGeometry(1.2, 4, 18, 1, true), new THREE.MeshBasicMaterial({ color: '#ffffff', opacity: 0.8, ...glow }));
      core.rotation.x = Math.PI / 2; core.position.set(W / 2 + ex, -1.7, H + 8); S.add(core);
      this.flames.push(flame, core);
    }
  }

  // round windows on the outer walls, so you can see space from inside
  _buildPortholes() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(24, 22, 4, 32, 32, 34); gr.addColorStop(0, '#2b3a8f'); gr.addColorStop(1, '#0b1030');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 26; i++) { x.fillStyle = i % 5 ? '#ffffff' : '#ffe9a8'; x.globalAlpha = 0.5 + Math.random() * 0.5; x.fillRect(Math.random() * 64, Math.random() * 64, 1.6, 1.6); }
    x.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const glassGeo = new THREE.CircleGeometry(0.34, 28), frameGeo = new THREE.TorusGeometry(0.36, 0.07, 8, 28);
    const glassMat = new THREE.MeshBasicMaterial({ map: tex }), frameMat = new THREE.MeshLambertMaterial({ color: '#c9d1e6' });
    const map = this.map;
    const busy = (px, pz) => map.stations.some(s => Math.hypot(s.fx - px, s.fz - pz) < 1.5) ||
      PROPS.some(p => px > p.x - 0.8 && px < p.x + p.w + 0.8 && pz > p.z - 0.8 && pz < p.z + p.h + 0.8);
    const add = (px, pz, nx, nz) => {
      if (busy(px, pz)) return;
      const g = new THREE.Group(); g.position.set(px + nx * 0.02, 1.05, pz + nz * 0.02); g.rotation.y = Math.atan2(nx, nz);
      g.add(new THREE.Mesh(glassGeo, glassMat), new THREE.Mesh(frameGeo, frameMat));
      this.scene.add(g);
    };
    for (const r of ROOMS) {
      const along = (len, f) => { for (let o = 1.5; o < len - 1; o += 3) f(o); };
      if (r.z === 2) along(r.w, o => add(r.x + o, r.z, 0, 1));
      if (r.z + r.h === H - 2) along(r.w, o => add(r.x + o, r.z + r.h, 0, -1));
      if (r.x === 2) along(r.h, o => add(r.x, r.z + o, 1, 0));
      if (r.x + r.w === W - 2) along(r.h, o => add(r.x + r.w, r.z + o, -1, 0));
    }
  }

  _prop(p) {
    const g = new THREE.Group();
    g.position.set(p.x + p.w / 2, 0, p.z + p.h / 2);
    const L = (c) => new THREE.MeshLambertMaterial({ color: c });
    const add = (geom, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geom, mat); m.position.set(x, y, z); g.add(m); return m; };
    switch (p.type) {
      case 'table': {
        add(new THREE.CylinderGeometry(1.95, 1.95, 0.16, 40), L('#ffd38a'), 0, 0.78);
        add(new THREE.CylinderGeometry(2.0, 2.0, 0.05, 40), L('#ff9f7a'), 0, 0.69);
        add(new THREE.CylinderGeometry(0.5, 0.8, 0.7, 20), L('#e98b6a'), 0, 0.35);
        // the emergency bell
        const pts = [];
        for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(0.06 + 0.42 * Math.pow(t, 1.6) + (t > 0.92 ? 0.06 : 0), 0.62 - t * 0.6)); }
        const bell = add(new THREE.LatheGeometry(pts, 28), new THREE.MeshLambertMaterial({ color: '#ffcf33', emissive: '#7a4b00', emissiveIntensity: 0.25, side: THREE.DoubleSide }), 0, 0.88);
        add(new THREE.SphereGeometry(0.08, 10, 8), L('#ffcf33'), 0, 1.55);
        add(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 24), L('#e8463c'), 0, 0.88);
        this.bellMesh = bell;
        break;
      }
      case 'vat': {
        add(new THREE.CylinderGeometry(0.85, 0.75, 1.1, 24), L('#ffffff'), 0, 0.55);
        const liquid = add(new THREE.CylinderGeometry(0.78, 0.78, 0.05, 24), new THREE.MeshBasicMaterial({ color: p.color }), 0, 1.08);
        add(new THREE.TorusGeometry(0.85, 0.06, 8, 24), L('#c69cff'), 0, 1.1).rotation.x = Math.PI / 2;
        this.stationFx.push({ obj: liquid, kind: 'bob' });
        break;
      }
      case 'snowmaker': {
        add(new RoundedBoxGeometry(2.6, 1.2, 1.6, 3, 0.2), L('#e9f6ff'), 0, 0.6);
        add(new THREE.CylinderGeometry(0.35, 0.5, 0.6, 16), L('#7cc8f2'), 0.6, 1.45);
        const flakes = new THREE.Group(); flakes.position.set(0.6, 1.9, 0); g.add(flakes);
        for (let i = 0; i < 6; i++) { const f = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), new THREE.MeshBasicMaterial({ color: '#ffffff' })); f.position.set(Math.cos(i) * 0.3, i * 0.12, Math.sin(i) * 0.3); flakes.add(f); }
        this.stationFx.push({ obj: flakes, kind: 'spin' });
        add(new RoundedBoxGeometry(0.7, 0.4, 0.06, 2, 0.05), new THREE.MeshBasicMaterial({ color: '#6fd3ff' }), -0.6, 0.85, 0.81);
        break;
      }
      case 'sun': { // the Star Core
        add(new THREE.CylinderGeometry(1.2, 1.4, 0.5, 24), L('#8f9bb3'), 0, 0.25);
        add(new THREE.CylinderGeometry(0.25, 0.45, 0.9, 12), L('#5a6488'), 0, 0.9);
        const core = add(new THREE.SphereGeometry(0.75, 24, 18), new THREE.MeshBasicMaterial({ color: '#5ff0ff' }), 0, 1.75);
        const rings = new THREE.Group(); rings.position.y = 1.75; g.add(rings);
        for (let i = 0; i < 2; i++) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(1.08 + i * 0.14, 0.05, 8, 40), new THREE.MeshBasicMaterial({ color: i ? '#c08cff' : '#ffffff' }));
          ring.rotation.x = i ? 1.1 : -0.9; rings.add(ring);
        }
        this.sunCore = core; this.stationFx.push({ obj: rings, kind: 'spin' }, { obj: core, kind: 'pulse' });
        break;
      }
      case 'tree': {
        add(new THREE.CylinderGeometry(0.18, 0.28, 1.4, 10), L('#9c6b46'), 0, 0.7);
        [[0, 1.9, 0, 0.8], [0.5, 1.6, 0.2, 0.55], [-0.45, 1.65, -0.1, 0.6], [0.1, 1.5, -0.5, 0.5]].forEach(([x, y, z, r]) => add(new THREE.SphereGeometry(r, 14, 10), L('#6fd46b'), x, y, z));
        add(new THREE.CylinderGeometry(0.9, 0.9, 0.3, 20), L('#c79a6b'), 0, 0.15);
        break;
      }
      case 'planter': {
        add(new RoundedBoxGeometry(p.w - 0.1, 0.6, 0.9, 2, 0.1), L('#c98a5b'), 0, 0.3);
        const cols = ['#ff6fb5', '#ffd23f', '#9b5cff'];
        for (let i = 0; i < 3; i++) {
          const fx = -1 + i;
          add(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6), L('#3c9a3c'), fx, 0.8);
          add(new THREE.SphereGeometry(0.15, 10, 8), L(cols[i]), fx, 1.02);
        }
        break;
      }
      case 'fan': {
        add(new THREE.CylinderGeometry(0.15, 0.25, 1.4, 10), L('#7c8aa5'), 0, 0.7);
        add(new THREE.TorusGeometry(0.95, 0.09, 10, 32), L('#5fcfc0'), 0, 1.6);
        const blades = new THREE.Group(); blades.position.y = 1.6; g.add(blades);
        for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.25, 0.04), L('#e9fffb')); b.position.x = 0.4; const pv = new THREE.Group(); pv.rotation.z = (i / 4) * Math.PI * 2; pv.add(b); blades.add(pv); }
        g.rotation.y = Math.PI / 2;
        this.stationFx.push({ obj: blades, kind: 'spinZfast' });
        break;
      }
      case 'crate': {
        const sx = p.w - 0.1, sz = p.h - 0.1, sy = p.w > 1 || p.h > 1 ? 1.0 : 0.8;
        add(new THREE.BoxGeometry(sx, sy, sz), L('#d9a066'), 0, sy / 2);
        add(new THREE.BoxGeometry(sx + 0.02, 0.08, sz + 0.02), L('#a8743f'), 0, sy * 0.85);
        add(new THREE.BoxGeometry(sx + 0.02, 0.08, sz + 0.02), L('#a8743f'), 0, sy * 0.2);
        if (p.w === 2 && p.h === 2) add(new THREE.BoxGeometry(0.8, 0.7, 0.8), L('#e8b47a'), 0.3, sy + 0.35, -0.2);
        break;
      }
      case 'bench': {
        add(new THREE.BoxGeometry(p.w - 0.1, 0.12, 0.9), L('#9aa7b8'), 0, 0.85);
        [-1.2, 1.2].forEach(xx => add(new THREE.BoxGeometry(0.12, 0.85, 0.8), L('#6b7891'), xx, 0.42));
        add(new THREE.BoxGeometry(0.5, 0.3, 0.35), L('#ff922b'), -0.6, 1.06);
        add(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8), L('#e8463c'), 0.5, 0.95).rotation.z = Math.PI / 2;
        break;
      }
      case 'radar': {
        add(new THREE.CylinderGeometry(0.3, 0.5, 1.0, 12), L('#8f9cff'), 0, 0.5);
        const dish = new THREE.Group(); dish.position.y = 1.2; g.add(dish);
        const d = new THREE.Mesh(new THREE.SphereGeometry(0.8, 20, 10, 0, Math.PI * 2, 0, Math.PI / 3), new THREE.MeshLambertMaterial({ color: '#eef0ff', side: THREE.DoubleSide }));
        d.rotation.x = Math.PI * 0.75; dish.add(d);
        this.stationFx.push({ obj: dish, kind: 'spin' });
        break;
      }
    }
    return g;
  }

  _buildStations() {
    this.stationMarks = {};
    for (const s of this.map.stations) {
      const g = new THREE.Group();
      g.position.set(s.fx, 0, s.fz);
      g.rotation.y = Math.atan2(s.nx, s.nz);
      const box = new THREE.Mesh(new RoundedBoxGeometry(0.95, 1.05, 0.22, 2, 0.06), new THREE.MeshLambertMaterial({ color: '#f6f3ff' }));
      box.position.set(0, 1.0, 0.08); g.add(box);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.5), new THREE.MeshBasicMaterial({ color: s.color }));
      scr.position.set(0, 1.08, 0.195); g.add(scr);
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10), new THREE.MeshLambertMaterial({ color: '#ff7a1a' }));
      knob.rotation.x = Math.PI / 2; knob.position.set(-0.25, 0.68, 0.2); g.add(knob);
      const knob2 = knob.clone(); knob2.position.x = 0.25; knob2.material = new THREE.MeshLambertMaterial({ color: '#2fbf5b' }); g.add(knob2);
      this.scene.add(g);
      // glowing ring on the floor where you stand
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 32), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.9, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(s.x, 0.03, s.z); ring.visible = false; ring.renderOrder = 2;
      this.scene.add(ring);
      this.stationMarks[s.id] = { ring, screen: scr, base: new THREE.Color(s.color) };
    }
  }

  // teleport pads (called tubes in the code): a beam of light flashes when someone uses one
  _buildTubes() {
    this.tubeLids = {};
    const padGeo = new THREE.CylinderGeometry(0.58, 0.64, 0.1, 28), ringGeo = new THREE.TorusGeometry(0.5, 0.05, 8, 32);
    const glowGeo = new THREE.CircleGeometry(0.45, 28), beamGeo = new THREE.CylinderGeometry(0.5, 0.5, 2.6, 24, 1, true);
    for (const t of this.map.tubes) {
      const g = new THREE.Group(); g.position.set(t.wx, 0, t.wz);
      const pad = new THREE.Mesh(padGeo, new THREE.MeshLambertMaterial({ color: '#8f9bb3' })); pad.position.y = 0.05; g.add(pad);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#5ff0ff' })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.11; g.add(ring);
      const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ color: '#2a6cff', transparent: true, opacity: 0.6 })); glow.rotation.x = -Math.PI / 2; glow.position.y = 0.106; g.add(glow);
      const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: '#7ff6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = 1.3; beam.visible = false; g.add(beam);
      this.scene.add(g);
      this.tubeLids[t.id] = { glow, beam, open: 0 };
    }
  }

  // ---------- per game ----------
  setupGame(game) {
    for (const r of this.robots.values()) { this.scene.remove(r.root); disposeTree(r.root); r.label.remove(); }
    for (const b of this.bodies.values()) { this.scene.remove(b); disposeTree(b); }
    for (const f of this.fx) { this.scene.remove(f.obj); disposeTree(f.obj); }
    this.robots.clear(); this.bodies.clear(); this.fx = [];
    for (const m of Object.values(this.stationMarks)) m.label?.remove();
    this.labelLayer.querySelectorAll('.tag,.mark').forEach(e => e.remove());
    for (const a of game.agents) {
      const r = makeRobot(a.color, a.hat);
      r.root.position.set(a.x, 0, a.z); r.rig.rotation.y = a.facing;
      this.scene.add(r.root);
      const label = document.createElement('div');
      label.className = 'tag' + (a.human ? ' me' : '');
      label.textContent = a.name;
      label.style.setProperty('--c', a.color);
      this.labelLayer.appendChild(label);
      r.label = label;
      this.robots.set(a.id, r);
    }
    for (const s of this.map.stations) {
      const mk = document.createElement('div');
      mk.className = 'mark'; mk.textContent = '!';
      this.labelLayer.appendChild(mk);
      this.stationMarks[s.id].label = mk;
    }
    const me = game.human || game.agents[0];
    this.focus.set(me.x, 0, me.z);
    this.yaw = 0; this.curDist = this.dist;
  }

  rotate(dx, dy) {
    this.yaw -= dx * 0.0065;
    this.pitch = clamp(this.pitch + dy * 0.0045, 0.62, 1.3);
  }
  zoom(d) { this.dist = clamp(this.dist + d, 6, 17); }

  // Movement directions relative to the camera.
  moveBasis() {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return { fx: -s, fz: -c, rx: c, rz: -s };
  }

  onEvent(e, game, viewer) {
    if (e.type === 'freeze') { // the Petrify Ray: a zap, then a grey stone statue
      this._addBody(game, e.victim);
      if (viewer && game.canSee(viewer, e.x, e.z)) {
        this._burst(e.x, 1.0, e.z, '#b9bdc6', 28);
        const k = game.agents[e.killer];
        if (k) this._zap(k.x, k.z, e.x, e.z);
      }
    } else if (e.type === 'shieldBlock') {
      const v = game.agents[e.victim];
      if (viewer && game.canSee(viewer, v.x, v.z)) this._ringFlash(v.x, v.z, '#7fe0ff');
    } else if (e.type === 'tube') {
      const lid = this.tubeLids[game.agents[e.agent].inTube || this._tubeAt(e.x, e.z)];
      if (lid && (!viewer || e.agent === viewer.id || game.canSee(viewer, e.x, e.z))) lid.open = 1;
      if (viewer && game.canSee(viewer, e.x, e.z)) this._burst(e.x, 0.3, e.z, '#9fe8de', 12);
    } else if (e.type === 'taskDone' && viewer && e.agent === viewer.id) {
      this._burst(viewer.x, 1.6, viewer.z, '#ffd23f', 18);
    } else if (e.type === 'meeting' || e.type === 'roundStart') {
      if (e.type === 'roundStart') this._clearBodies();
    }
  }
  _tubeAt(x, z) { const t = this.map.tubes.find(t => Math.hypot(t.wx - x, t.wz - z) < 0.2); return t && t.id; }

  _addBody(game, id) {
    if (this.bodies.has(id)) return;
    const a = game.agents[id];
    STONE_TEX ||= stoneTexture();
    const r = makeRobot(a.color, a.hat);
    r.arms[0].rotation.z = -2.4; r.arms[1].rotation.z = 2.4; // hands up, surprised
    r.eyes.forEach(e => e.scale.set(1.3, 1.3, 0.5));
    r.rig.rotation.y = a.facing;
    r.rig.rotation.z = 0.06;
    // the whole robot (hat too) turns to grey stone
    for (const m of r.mats) {
      if (m === r.shadowMat) continue;
      const l = m.color.r * 0.3 + m.color.g * 0.59 + m.color.b * 0.11; // keep a bit of light and dark
      const v = m.isMeshBasicMaterial ? 0.12 + l * 0.3 : 0.42 + l * 0.32;
      m.color.setRGB(v * 1.02, v, v * 0.96);
      m.map = STONE_TEX;
      if (m.isMeshLambertMaterial) m.flatShading = true;
      m.needsUpdate = true;
    }
    const g = new THREE.Group(); g.add(r.root);
    const pebMat = new THREE.MeshLambertMaterial({ color: '#8e9299', flatShading: true });
    for (let i = 0; i < 6; i++) { // a few pebbles around the feet
      const p = new THREE.Mesh(new THREE.DodecahedronGeometry(0.06 + Math.random() * 0.06), pebMat);
      const ang = i * 1.1 + Math.random(), d = 0.38 + Math.random() * 0.2;
      p.position.set(Math.cos(ang) * d, 0.05, Math.sin(ang) * d); g.add(p);
    }
    g.position.set(a.x, 0, a.z);
    g.userData.id = id;
    this.scene.add(g);
    this.bodies.set(id, g);
  }
  _clearBodies() { for (const b of this.bodies.values()) { this.scene.remove(b); disposeTree(b); } this.bodies.clear(); }

  _burst(x, y, z, color, n) {
    const g = new THREE.Group(); g.position.set(x, y, z);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
    const parts = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(BURST_GEO, mat); m.scale.setScalar(0.07 + Math.random() * 0.06);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 2.5);
      parts.push({ m, v }); g.add(m);
    }
    this.scene.add(g);
    this.fx.push({ obj: g, t: 0, life: 0.9, update: (f, dt) => {
      for (const p of parts) { p.m.position.addScaledVector(p.v, dt); p.v.y -= 6 * dt; p.m.rotation.x += dt * 6; }
      mat.opacity = 1 - f.t / f.life;
    } });
  }
  _zap(x1, z1, x2, z2) {
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
    if (len < 0.1) return;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, len, 8, 1, true), new THREE.MeshBasicMaterial({ color: '#d68bff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set((x1 + x2) / 2, 1.05, (z1 + z2) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, 0, dz / len));
    this.scene.add(m);
    this.fx.push({ obj: m, t: 0, life: 0.45, update: (f) => { const k = f.t / f.life; m.material.opacity = 1 - k; m.scale.set(1 + k * 2, 1, 1 + k * 2); } });
  }
  _ringFlash(x, z, color) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.08, 8, 32), new THREE.MeshBasicMaterial({ color, transparent: true }));
    m.rotation.x = Math.PI / 2; m.position.set(x, 0.8, z);
    this.scene.add(m);
    this.fx.push({ obj: m, t: 0, life: 0.8, update: (f) => { const k = f.t / f.life; m.scale.setScalar(1 + k * 2.5); m.material.opacity = 1 - k; } });
  }

  // ---------- every frame ----------
  sync(game, viewer, dt) {
    this.time += dt;
    const t = this.time;
    const everyone = game.phase !== 'play';
    // robots
    for (const a of game.agents) {
      const r = this.robots.get(a.id);
      if (!r) continue;
      let show;
      if (game.phase === 'over') show = a.alive || (viewer && !viewer.alive);
      else if (!viewer) show = !a.inTube;
      else if (a === viewer) show = !a.inTube;
      else if (everyone) show = a.alive || !viewer.alive;
      else show = game.canSeeAgent(viewer, a);
      r.root.visible = show;
      r.label.style.display = 'none';
      if (!show) continue;
      if (!a.alive !== r.ghost) this._setGhost(r, !a.alive);
      r.root.position.x = a.x; r.root.position.z = a.z;
      let facing = a.facing;
      if (a.busy) { const s = this.map.stationById[a.busy.id]; if (s) facing = Math.atan2(-s.nx, -s.nz); }
      r.rig.rotation.y = angleLerp(r.rig.rotation.y, facing, Math.min(1, dt * 12));
      const moving = a.speed > 0.4;
      r.phase += dt * (moving ? 13 : 2);
      const bob = moving ? Math.abs(Math.sin(r.phase)) * 0.07 : Math.sin(r.phase) * 0.012;
      const ghostLift = r.ghost ? 0.35 + Math.sin(t * 2 + a.id) * 0.12 : 0;
      r.rig.position.y = bob + ghostLift;
      r.shadow.visible = !r.ghost;
      const swing = moving ? Math.sin(r.phase) * 0.7 : 0;
      if (a.busy) {
        r.arms[0].rotation.x = -1.2 + Math.sin(t * 14) * 0.25; r.arms[1].rotation.x = -1.2 - Math.sin(t * 14) * 0.25;
      } else {
        r.arms[0].rotation.x = swing; r.arms[1].rotation.x = -swing;
      }
      r.arms[0].rotation.z = 0; r.arms[1].rotation.z = 0;
      r.feet[0].position.z = 0.03 + (moving ? Math.sin(r.phase) * 0.08 : 0);
      r.feet[1].position.z = 0.03 - (moving ? Math.sin(r.phase) * 0.08 : 0);
      r.headPivot.rotation.z = moving ? Math.sin(r.phase * 0.5) * 0.05 : Math.sin(t * 1.3 + a.id) * 0.03;
      r.ball.position.y = 0.46 + Math.sin(t * 3 + a.id) * 0.02;
      r.blink -= dt;
      const closed = r.blink < 0.12;
      r.eyes.forEach(e => (e.scale.y = closed ? 0.2 : 1.45));
      if (r.blink < 0) r.blink = 2.5 + Math.random() * 3;
      if (r.hatObj && r.hatObj.userData.spin) r.hatObj.userData.spin.rotation.y += dt * (moving ? 18 : 4);
      // name tag
      if (game.phase === 'play' || game.phase === 'over' || game.phase === 'intro') this._place(r.label, a.x, 2.05 + ghostLift, a.z);
    }
    // robots turned to stone
    for (const [id, b] of this.bodies) {
      const body = game.bodies.find(x => x.id === id);
      if (!body) { this.scene.remove(b); disposeTree(b); this.bodies.delete(id); continue; }
      b.visible = !viewer || game.phase !== 'play' || game.canSee(viewer, body.x, body.z);
    }
    // station rings + "!" marks
    const fixId = game.sabotage ? (game.sabotage.type === 'lights' ? 'lights' : 'cool') : null;
    for (const s of this.map.stations) {
      const mk = this.stationMarks[s.id];
      let want = null;
      if (viewer && game.phase === 'play') {
        if (s.kind === 'task' && viewer.team === 'good' && viewer.tasks.some(x => x.id === s.id && !x.done)) want = 'task';
        if (s.kind === 'fix' && fixId === s.id && viewer.alive) want = 'fix';
        if (s.kind === 'task' && viewer.team !== 'good' && viewer.tasks.some(x => x.id === s.id)) want = 'fake';
      }
      mk.ring.visible = !!want && want !== 'fake';
      if (want) {
        const pulse = 1 + Math.sin(t * 5) * 0.08;
        mk.ring.scale.setScalar(pulse);
        mk.ring.material.color.set(want === 'fix' ? '#ff4d4d' : '#ffd23f');
        mk.label.classList.toggle('fix', want === 'fix');
        mk.label.classList.toggle('fake', want === 'fake');
        this._place(mk.label, s.fx + s.nx * 0.2, 2.35 + Math.sin(t * 3 + s.x) * 0.08, s.fz + s.nz * 0.2);
      } else mk.label.style.display = 'none';
      mk.screen.material.color.copy(mk.base).multiplyScalar(0.85 + Math.sin(t * 3 + s.x) * 0.15);
    }
    this._animProps(game, dt);
    if (this.bellMesh) this.bellMesh.rotation.z = game.phase === 'meeting' && game.meeting && game.meeting.t < 2 ? Math.sin(t * 30) * 0.25 : 0;
    for (const pad of Object.values(this.tubeLids)) {
      if (pad.open > 0) pad.open -= dt * 1.4;
      const k = Math.max(0, pad.open);
      pad.beam.visible = k > 0; pad.beam.material.opacity = k * 0.8;
      pad.beam.scale.set(0.7 + k * 0.3, 1, 0.7 + k * 0.3);
      pad.glow.material.opacity = 0.45 + Math.sin(t * 3) * 0.2 + k * 0.3;
    }
    // effects
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t += dt; f.update(f, dt);
      if (f.t >= f.life) { this.scene.remove(f.obj); disposeTree(f.obj); this.fx.splice(i, 1); }
    }
    this._light(game, viewer, dt);
    this._camera(viewer, dt);
  }

  _animProps(game, dt) {
    const t = this.time;
    for (let i = 0; i < this.flames.length; i++) {
      const k = 1 + Math.sin(t * 23 + i * 1.7) * 0.08 + Math.sin(t * 37 + i) * 0.05;
      this.flames[i].scale.set(1, k, 1);
    }
    this.tipLights.forEach((m, i) => (m.visible = Math.sin(t * 3 + i * Math.PI) > 0.2));
    this.stars.rotation.y = t * 0.004;
    for (const f of this.stationFx) {
      if (f.kind === 'spin') f.obj.rotation.y += dt * 0.8;
      else if (f.kind === 'spinZ') f.obj.rotation.z += dt * 0.5;
      else if (f.kind === 'spinZfast') f.obj.rotation.z += dt * 6;
      else if (f.kind === 'bob') f.obj.position.y = 1.08 + Math.sin(t * 2 + f.obj.id) * 0.03;
      else if (f.kind === 'pulse') {
        const hot = game.sabotage && game.sabotage.type === 'overheat';
        f.obj.scale.setScalar(1 + Math.sin(t * (hot ? 10 : 2)) * (hot ? 0.08 : 0.03));
        f.obj.material.color.set(hot ? (Math.sin(t * 10) > 0 ? '#ff4d1a' : '#ffb02e') : '#5ff0ff');
      }
    }
  }

  // ---------- start menu: your robot in the hall, camera slowly circling ----------
  showcase(color, hat) {
    this.hideShowcase();
    for (const r of this.robots.values()) r.root.visible = false;
    for (const b of this.bodies.values()) b.visible = false;
    this.show = makeRobot(color, hat);
    this.show.root.position.set(BELL.x, 0, BELL.z + 4.4);
    this.scene.add(this.show.root);
    this.dark = 0;
    this.hemi.intensity = 1.9; this.sun.intensity = 1.6; this.lamp.intensity = 0;
    this.scene.fog.near = 30; this.scene.fog.far = 70; this.scene.fog.color.set(FOG); this.scene.background = this.skyTex;
  }
  hideShowcase() {
    if (this.show) { this.scene.remove(this.show.root); disposeTree(this.show.root); this.show = null; }
  }
  menuSync(dt) {
    this.time += dt;
    const t = this.time;
    this._animProps({ sabotage: null }, dt);
    const r = this.show;
    if (!r) return;
    const p = r.root.position;
    r.rig.rotation.y = Math.sin(t * 0.6) * 0.35;
    r.rig.position.y = Math.sin(t * 2) * 0.03;
    r.arms[1].rotation.z = 2.3 + Math.sin(t * 7) * 0.35; // waving
    r.arms[0].rotation.x = 0;
    r.headPivot.rotation.z = Math.sin(t * 1.3) * 0.06;
    r.blink -= dt;
    r.eyes.forEach(e => (e.scale.y = r.blink < 0.12 ? 0.2 : 1.45));
    if (r.blink < 0) r.blink = 2.5 + Math.random() * 3;
    if (r.hatObj && r.hatObj.userData.spin) r.hatObj.userData.spin.rotation.y += dt * 5;
    const wide = this.camera.aspect > 1.15;
    const yaw = Math.sin(t * 0.12) * 0.7, d = wide ? 5.4 : 6.6, h = 1.7;
    const c = this.camera;
    c.position.set(p.x + Math.sin(yaw) * d, h, p.z + Math.cos(yaw) * d);
    // keep the robot left of the menu card on wide screens, near the top on phones
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    if (wide) c.lookAt(p.x + rx * 1.5, 0.95, p.z + rz * 1.5);
    else c.lookAt(p.x, 0.15, p.z);
  }

  _setGhost(r, on) {
    r.ghost = on;
    for (const m of r.mats) {
      if (m === r.shadowMat) continue; // shadow keeps its own look
      m.transparent = on; m.opacity = on ? 0.42 : 1; m.depthWrite = !on; m.needsUpdate = true;
    }
  }

  _light(game, viewer, dt) {
    const out = game.phase === 'play' && game.sabotage && game.sabotage.type === 'lights' && viewer && viewer.alive && viewer.team !== 'glitch';
    this.dark += ((out ? 1 : 0) - this.dark) * Math.min(1, dt * 3);
    const d = this.dark;
    this.hemi.intensity = 1.9 * (1 - d * 0.85);
    this.sun.intensity = 1.6 * (1 - d * 0.9);
    this.lamp.intensity = d * 26;
    if (viewer) this.lamp.position.set(viewer.x, 2.2, viewer.z);
    this.scene.fog.near = 30 - d * 22; this.scene.fog.far = 70 - d * 52;
    this.scene.fog.color.set(FOG).lerp(this._dark ||= new THREE.Color(DARK), d);
    this.scene.background = d > 0.02 ? this.scene.fog.color : this.skyTex;
  }

  _camera(viewer, dt) {
    if (viewer) {
      const k = Math.min(1, dt * 10);
      this.focus.x += (viewer.x - this.focus.x) * k;
      this.focus.z += (viewer.z - this.focus.z) * k;
    }
    // pull the camera in when a wall would hide the player
    const fy = 1.0;
    const hd = Math.cos(this.pitch), vd = Math.sin(this.pitch);
    const dx = Math.sin(this.yaw) * hd, dz = Math.cos(this.yaw) * hd;
    let want = this.dist;
    for (let s = 0.3; s < this.dist; s += 0.15) {
      const x = this.focus.x + dx * s, z = this.focus.z + dz * s, y = fy + vd * s;
      if (y > WALL_H + 0.3) break;
      if (this.map.cell(Math.floor(x), Math.floor(z)) === WALL) { want = Math.max(2.2, s - 0.4); break; }
    }
    this.curDist += (want - this.curDist) * Math.min(1, dt * (want < this.curDist ? 14 : 4));
    const c = this.camera;
    c.position.set(this.focus.x + dx * this.curDist, fy + vd * this.curDist, this.focus.z + dz * this.curDist);
    c.lookAt(this.focus.x, fy, this.focus.z);
  }

  _place(el, x, y, z) {
    const v = this._v.set(x, y, z).project(this.camera);
    if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) { el.style.display = 'none'; return; }
    el.style.display = '';
    const w = this.gl.domElement.clientWidth, h = this.gl.domElement.clientHeight;
    el.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
  }

  render() { this.gl.render(this.scene, this.camera); }
}
