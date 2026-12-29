// 2D robot portrait for cards, chat and the end screen.

function rr(x, cx, y, w, h, r) {
  x.beginPath();
  x.moveTo(cx + r, y); x.arcTo(cx + w, y, cx + w, y + h, r); x.arcTo(cx + w, y + h, cx, y + h, r);
  x.arcTo(cx, y + h, cx, y, r); x.arcTo(cx, y, cx + w, y, r); x.closePath();
}
function mix(hex, k) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const m = (c) => Math.round(c + (255 - c) * k);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

export function drawAvatar(canvas, color, hat, { ghost = false, stone = false, sad = false } = {}) {
  const x = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  x.clearRect(0, 0, w, h);
  x.save();
  x.scale(w / 100, h / 100);
  if (ghost) x.globalAlpha = 0.45;
  x.lineJoin = 'round';
  // antenna
  x.strokeStyle = '#2a2f45'; x.lineWidth = 3;
  x.beginPath(); x.moveTo(50, 26); x.lineTo(50, 13); x.stroke();
  x.fillStyle = mix(color, 0.35); x.beginPath(); x.arc(50, 11, 5, 0, Math.PI * 2); x.fill();
  // body
  x.fillStyle = color; rr(x, 30, 58, 40, 36, 17); x.fill();
  x.fillStyle = mix(color, 0.55); x.beginPath(); x.arc(50, 76, 7, 0, Math.PI * 2); x.fill();
  // arms
  x.fillStyle = color;
  rr(x, 20, 62, 10, 22, 5); x.fill(); rr(x, 70, 62, 10, 22, 5); x.fill();
  // head
  x.fillStyle = mix(color, 0.12); rr(x, 17, 24, 66, 40, 14); x.fill();
  x.fillStyle = '#1b2140'; rr(x, 24, 31, 52, 26, 8); x.fill();
  // eyes
  x.fillStyle = '#a8fbff';
  if (sad) { x.fillRect(35, 43, 10, 3); x.fillRect(55, 43, 10, 3); }
  else { x.beginPath(); x.ellipse(39, 44, 4.5, 7, 0, 0, Math.PI * 2); x.ellipse(61, 44, 4.5, 7, 0, 0, Math.PI * 2); x.fill(); }
  drawHat(x, hat);
  if (stone) {
    // turned to stone: the whole robot goes grey, with a few cracks
    x.restore(); x.save();
    const img = x.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const v = 78 + (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) * 0.5;
      d[i] = v + 4; d[i + 1] = v + 2; d[i + 2] = v;
    }
    x.putImageData(img, 0, 0);
    x.scale(w / 100, h / 100);
    x.strokeStyle = 'rgba(60,60,66,0.75)'; x.lineWidth = 1.6; x.lineJoin = 'round';
    x.beginPath(); x.moveTo(30, 30); x.lineTo(36, 38); x.lineTo(33, 46);
    x.moveTo(66, 62); x.lineTo(60, 72); x.lineTo(64, 80);
    x.moveTo(72, 28); x.lineTo(78, 34); x.stroke();
  }
  x.restore();
}

function drawHat(x, hat) {
  if (hat === 'party') {
    x.fillStyle = '#ff5fa2'; x.beginPath(); x.moveTo(52, 2); x.lineTo(66, 27); x.lineTo(40, 27); x.closePath(); x.fill();
    x.fillStyle = '#ffe14d'; x.beginPath(); x.arc(52, 3, 4, 0, Math.PI * 2); x.fill();
  } else if (hat === 'crown') {
    x.fillStyle = '#ffc61a'; x.beginPath();
    x.moveTo(34, 27); x.lineTo(34, 12); x.lineTo(42, 19); x.lineTo(50, 8); x.lineTo(58, 19); x.lineTo(66, 12); x.lineTo(66, 27); x.closePath(); x.fill();
    x.fillStyle = '#ff4d6d'; x.beginPath(); x.arc(50, 21, 3, 0, Math.PI * 2); x.fill();
  } else if (hat === 'tophat') {
    x.fillStyle = '#22223a'; x.fillRect(28, 23, 44, 5); x.fillRect(37, 2, 26, 22);
    x.fillStyle = '#e8463c'; x.fillRect(37, 17, 26, 5);
  } else if (hat === 'propeller') {
    x.fillStyle = '#3d7bff'; x.beginPath(); x.arc(50, 27, 17, Math.PI, 0); x.fill();
    x.fillStyle = '#ff4d4d'; x.fillRect(36, 5, 14, 4); x.fillStyle = '#2fbf5b'; x.fillRect(50, 5, 14, 4);
    x.fillStyle = '#ffd23f'; x.fillRect(48, 7, 4, 4);
  } else if (hat === 'bow') {
    x.fillStyle = '#ff6fb5'; x.beginPath(); x.moveTo(64, 20); x.lineTo(52, 12); x.lineTo(52, 28); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(64, 20); x.lineTo(76, 12); x.lineTo(76, 28); x.closePath(); x.fill();
    x.fillStyle = '#ff3d8b'; x.beginPath(); x.arc(64, 20, 4, 0, Math.PI * 2); x.fill();
  } else if (hat === 'chef') {
    x.fillStyle = '#ffffff'; x.fillRect(36, 15, 28, 12);
    [[40, 12], [50, 8], [60, 12]].forEach(([cx, cy]) => { x.beginPath(); x.arc(cx, cy, 8, 0, Math.PI * 2); x.fill(); });
  }
}

export function avatarCanvas(color, hat, opts, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size * 2; c.style.width = c.style.height = size + 'px';
  c.className = 'ava';
  drawAvatar(c, color, hat, opts);
  return c;
}
