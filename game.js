'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#90caf9', // J - pale blue
  '#ffb74d', // L - orange
  '#b0bec5', // N - tuerca (gris metálico)
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
  [[8,8,8],[8,0,8],[8,8,8]],                  // N - tuerca (hueco al centro)
];

const LINE_SCORES = [0, 100, 300, 500, 800];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');

let gridColor = '#22222e';
let highlightColor = 'rgba(255,255,255,0.12)';

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * (PIECES.length - 1)) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = startLevel + Math.floor(lines / 10);
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
  }
  trackCombo(cleared);
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  clearLines();
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlockRetro(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = highlightColor;
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  activeSkin.draw(context, x, y, colorIndex, size, alpha);
}

function drawGrid() {
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  draw();
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  overlay.classList.remove('hidden');
  showGameOverRecords();
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    hidePauseMenu();
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    showPauseMenu();
  }
}

function loop(ts) {
  if (gameOver || paused) return;
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  draw();
  if (gameOver) return; // endGame() no puede cancelar el frame en curso
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  startLevel = pendingStartLevel;
  level = startLevel;
  paused = false;
  gameOver = false;
  dropInterval = Math.max(100, 1000 - (level - 1) * 90);
  dropAccum = 0;
  combo = 0;
  runBestCombo = 0;
  hideGameOverRecords();
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  hidePauseMenu();
  heldDuringPause.clear();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  if (!started || (e.target && (e.target.tagName === 'INPUT' || e.target === skinSelect))) return;
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (!e.repeat) togglePause();
    return;
  }
  if (paused) { heldDuringPause.add(e.code); return; } // menú abierto: input bloqueado
  if (heldDuringPause.has(e.code)) return; // tecla pulsada durante la pausa: ignorar hasta soltarla
  if (gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', init);

document.addEventListener('keyup', e => { heldDuringPause.delete(e.code); });
window.addEventListener('blur', () => heldDuringPause.clear());

// ---- Menú de pausa ----
let startLevel = 1;        // nivel de la partida en curso
let pendingStartLevel = 1; // nivel elegido para la próxima partida
const heldDuringPause = new Set();
const pauseMenu = document.getElementById('pause-menu');
const resumeBtn = document.getElementById('resume-btn');
const pauseRestartBtn = document.getElementById('pause-restart-btn');
const controlsBtn = document.getElementById('controls-btn');
const controlsList = document.getElementById('controls-list');
const startLevelSelect = document.getElementById('start-level');

function showPauseMenu() {
  controlsList.classList.add('hidden');
  controlsBtn.setAttribute('aria-expanded', 'false');
  pauseMenu.classList.remove('hidden');
}

function hidePauseMenu() {
  pauseMenu.classList.add('hidden');
  if (document.activeElement && pauseMenu.contains(document.activeElement)) document.activeElement.blur();
}

resumeBtn.addEventListener('click', () => { resumeBtn.blur(); if (paused) togglePause(); });
pauseRestartBtn.addEventListener('click', () => { pauseRestartBtn.blur(); init(); });
controlsBtn.addEventListener('click', () => {
  const hidden = controlsList.classList.toggle('hidden');
  controlsBtn.setAttribute('aria-expanded', String(!hidden));
  controlsBtn.blur();
});
startLevelSelect.addEventListener('change', () => {
  pendingStartLevel = parseInt(startLevelSelect.value, 10) || 1; // aplica en la próxima partida
  startLevelSelect.blur();
});

// ---- Records ----
const RECORDS_KEY = 'tetris-records';
const NAME_KEY = 'tetris-last-name';
const MAX_TOP = 5;
const startScreen = document.getElementById('start-screen');
const startTable = document.getElementById('start-table');
const startBtn = document.getElementById('start-btn');
const resetRecordsBtn = document.getElementById('reset-records-btn');
const goRecords = document.getElementById('go-records');
const goTable = document.getElementById('go-table');
const nameForm = document.getElementById('name-form');
const nameInput = document.getElementById('name-input');
const nameSave = document.getElementById('name-save');

let started = false;
let combo = 0, runBestCombo = 0;
let records = loadRecords();
let pendingEntry = null;   // { score, lines, level } esperando nombre
let savedEntry = null;     // entrada recién guardada (para resaltar)

function emptyRecords() { return { top: [], bestCombo: 0, maxLines: 0 }; }

function loadRecords() {
  const rec = emptyRecords();
  try {
    const data = JSON.parse(localStorage.getItem(RECORDS_KEY));
    if (!data || typeof data !== 'object') return rec;
    if (Array.isArray(data.top)) {
      rec.top = data.top
        .filter(t => t && typeof t.score === 'number' && isFinite(t.score))
        .map(t => ({
          name: String(t.name == null ? '' : t.name).slice(0, 12),
          score: t.score,
          lines: Number(t.lines) || 0,
          level: Number(t.level) || 1,
          date: String(t.date || ''),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX_TOP);
    }
    rec.bestCombo = Number(data.bestCombo) || 0;
    rec.maxLines = Number(data.maxLines) || 0;
  } catch (e) {}
  return rec;
}

function saveRecords() {
  try { localStorage.setItem(RECORDS_KEY, JSON.stringify(records)); } catch (e) {}
}

function trackCombo(cleared) {
  if (cleared) {
    combo++;
    if (combo > runBestCombo) runBestCombo = combo;
  } else {
    combo = 0;
  }
}

function qualifiesForTop(s) {
  if (!(s > 0)) return false;
  return records.top.length < MAX_TOP || s > records.top[records.top.length - 1].score;
}

function renderRecords(container, highlight) {
  container.textContent = '';
  const title = document.createElement('p');
  title.className = 'records-title';
  title.textContent = 'MEJORES PUNTUACIONES';
  container.appendChild(title);
  if (!records.top.length) {
    const empty = document.createElement('p');
    empty.className = 'records-empty';
    empty.textContent = 'Aún no hay records';
    container.appendChild(empty);
  } else {
    const table = document.createElement('table');
    table.className = 'records-table';
    records.top.forEach((t, i) => {
      const tr = document.createElement('tr');
      if (t === highlight) tr.className = 'records-new';
      [String(i + 1), t.name || '---', t.score.toLocaleString(), t.lines + ' L'].forEach(txt => {
        const td = document.createElement('td');
        td.textContent = txt;
        tr.appendChild(td);
      });
      table.appendChild(tr);
    });
    container.appendChild(table);
  }
  const stats = document.createElement('p');
  stats.className = 'records-stats';
  stats.textContent = `Mejor combo: ${records.bestCombo} · Líneas máx: ${records.maxLines}`;
  container.appendChild(stats);
}

function showGameOverRecords() {
  let changed = false;
  if (runBestCombo > records.bestCombo) { records.bestCombo = runBestCombo; changed = true; }
  if (lines > records.maxLines) { records.maxLines = lines; changed = true; }
  if (changed) saveRecords();
  savedEntry = null;
  pendingEntry = qualifiesForTop(score) ? { score, lines, level } : null;
  renderRecords(goTable, null);
  goRecords.classList.remove('hidden');
  if (pendingEntry) {
    let last = '';
    try { last = localStorage.getItem(NAME_KEY) || ''; } catch (e) {}
    nameInput.value = last.slice(0, 12);
    nameForm.classList.remove('hidden');
    nameInput.focus();
    nameInput.select();
  } else {
    nameForm.classList.add('hidden');
  }
}

function hideGameOverRecords() {
  pendingEntry = null;
  nameForm.classList.add('hidden');
  goRecords.classList.add('hidden');
}

function savePendingEntry() {
  if (!pendingEntry) return;
  const name = nameInput.value.trim().slice(0, 12) || 'Anónimo';
  const entry = { name, score: pendingEntry.score, lines: pendingEntry.lines, level: pendingEntry.level, date: new Date().toISOString() };
  pendingEntry = null;
  let idx = records.top.findIndex(t => t.score < entry.score);
  if (idx < 0) idx = records.top.length;
  records.top.splice(idx, 0, entry);
  records.top.length = Math.min(records.top.length, MAX_TOP);
  saveRecords();
  try { localStorage.setItem(NAME_KEY, name); } catch (e) {}
  savedEntry = entry;
  nameForm.classList.add('hidden');
  renderRecords(goTable, savedEntry);
}

function showStartScreen() {
  started = false;
  cancelAnimationFrame(animId);
  renderRecords(startTable, null);
  startScreen.classList.remove('hidden');
}

nameSave.addEventListener('click', savePendingEntry);
nameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); savePendingEntry(); }
  // Space mantenida del hard drop no debe sobrescribir el nombre
  if (e.code === 'Space' && e.repeat) e.preventDefault();
});
// Guarda el nombre pendiente antes de que "Reiniciar" ejecute init()
overlay.addEventListener('click', e => {
  if (e.target === restartBtn) { savePendingEntry(); restartBtn.blur(); }
}, true);

startBtn.addEventListener('click', () => {
  startBtn.blur();
  startScreen.classList.add('hidden');
  started = true;
  init();
});

resetRecordsBtn.addEventListener('click', () => {
  resetRecordsBtn.blur();
  if (!confirm('¿Borrar todos los records?')) return;
  records = emptyRecords();
  saveRecords();
  renderRecords(startTable, null);
});

// ---- Skins ----
function shade(hex, amt) { // amt -1..1: oscurece/aclara un color #rrggbb
  const n = parseInt(hex.slice(1), 16);
  const f = v => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
}

function drawBlockNeon(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = SKINS.neon.colors[colorIndex];
  context.save();
  context.globalAlpha = alpha ?? 1;
  context.shadowColor = color;
  context.shadowBlur = 12;
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.strokeRect(x * size + 3, y * size + 3, size - 6, size - 6);
  context.shadowBlur = 0;
  context.fillStyle = color;
  context.globalAlpha = (alpha ?? 1) * 0.35;
  context.fillRect(x * size + 3, y * size + 3, size - 6, size - 6);
  context.restore();
  context.shadowBlur = 0;
}

function drawBlockPastel(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const px = x * size + 1, py = y * size + 1, s = size - 2, r = 7;
  context.save();
  context.globalAlpha = alpha ?? 1;
  context.beginPath();
  context.moveTo(px + r, py);
  context.arcTo(px + s, py, px + s, py + s, r);
  context.arcTo(px + s, py + s, px, py + s, r);
  context.arcTo(px, py + s, px, py, r);
  context.arcTo(px, py, px + s, py, r);
  context.closePath();
  context.fillStyle = SKINS.pastel.colors[colorIndex];
  context.fill();
  context.fillStyle = 'rgba(255,255,255,0.35)';
  context.beginPath();
  context.moveTo(px + r, py + 3);
  context.lineTo(px + s - r, py + 3);
  context.quadraticCurveTo(px + s - 3, py + 3, px + s - 3, py + 3 + 4);
  context.lineTo(px + 3, py + 3 + 4);
  context.quadraticCurveTo(px + 3, py + 3, px + r, py + 3);
  context.closePath();
  context.fill();
  context.restore();
}

function drawBlockPixel(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const base = SKINS.pixel.colors[colorIndex];
  const px = x * size, py = y * size, u = 3; // tamaño del "píxel"
  context.save();
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = '#000';
  context.fillRect(px + 1, py + 1, size - 2, size - 2);
  context.fillStyle = base;
  context.fillRect(px + 2, py + 2, size - 4, size - 4);
  const light = shade(base, 0.35), dark = shade(base, -0.3);
  for (let j = 0; j < 8; j++) {
    for (let i = 0; i < 8; i++) {
      if ((i + j) % 2) continue; // damero
      context.fillStyle = j < 4 ? light : dark;
      context.fillRect(px + 3 + i * u, py + 3 + j * u, u, u);
    }
  }
  context.restore();
}

const SKINS = {
  retro: {
    name: 'Retro',
    colors: COLORS,
    draw: drawBlockRetro
  },
  neon: {
    name: 'Neón',
    colors: [null, '#00f0ff', '#fff200', '#d400ff', '#39ff14', '#ff2079', '#2d5bff', '#ff8a00', '#c0c8d8'],
    draw: drawBlockNeon
  },
  pastel: {
    name: 'Pastel',
    colors: [null, '#a8e6ef', '#fdf0a6', '#d9b8f0', '#b5ead7', '#ffb3ba', '#b3c7f7', '#ffd6a5', '#d5d8e0'],
    draw: drawBlockPastel
  },
  pixel: {
    name: 'Pixel art',
    colors: [null, '#29adff', '#ffd400', '#a64bd6', '#3ec04a', '#e8393e', '#3b5bdb', '#f08a24', '#8a93a3'],
    draw: drawBlockPixel
  }
};

let activeSkin = SKINS.retro;
const skinSelect = document.getElementById('skin-select');
Object.keys(SKINS).forEach(key => {
  const opt = document.createElement('option');
  opt.value = key;
  opt.textContent = SKINS[key].name;
  skinSelect.appendChild(opt);
});

function applySkin(key, persist) {
  if (!Object.prototype.hasOwnProperty.call(SKINS, key)) key = 'retro';
  activeSkin = SKINS[key];
  document.documentElement.setAttribute('data-skin', key);
  skinSelect.value = key;
  // el skin puede redefinir --grid/--highlight vía CSS; releer con el tema actual
  const styles = getComputedStyle(document.documentElement);
  gridColor = styles.getPropertyValue('--grid').trim() || gridColor;
  highlightColor = styles.getPropertyValue('--highlight').trim() || highlightColor;
  if (persist) {
    try { localStorage.setItem('skin', key); } catch (e) {}
  }
  if (current && next) { draw(); drawNext(); } // redibuja también en pausa/game over
}

skinSelect.addEventListener('change', () => {
  applySkin(skinSelect.value, true);
  skinSelect.blur(); // evita que Space/flechas operen el selector
});

let savedSkin = 'retro';
try { savedSkin = localStorage.getItem('skin') || 'retro'; } catch (e) {}

// ---- Tema claro/oscuro (oscuro por defecto) ----
const themeBtn = document.getElementById('theme-toggle');

function applyTheme(theme, persist) {
  const light = theme === 'light';
  if (light) document.documentElement.setAttribute('data-theme', 'light');
  else document.documentElement.removeAttribute('data-theme');
  const styles = getComputedStyle(document.documentElement);
  gridColor = styles.getPropertyValue('--grid').trim() || gridColor;
  highlightColor = styles.getPropertyValue('--highlight').trim() || highlightColor;
  themeBtn.setAttribute('aria-pressed', String(light));
  themeBtn.setAttribute('aria-label', light ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro');
  themeBtn.textContent = light ? '🌙 Oscuro' : '☀️ Claro';
  if (persist) {
    try { localStorage.setItem('theme', theme); } catch (e) {}
  }
  if (current && next) { draw(); drawNext(); } // redibuja también en pausa/game over
}

themeBtn.addEventListener('click', () => {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  applyTheme(isLight ? 'dark' : 'light', true);
  themeBtn.blur(); // evita que Space (caída) active el botón
});

let savedTheme = 'dark';
try { savedTheme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark'; } catch (e) {}

init();
applySkin(savedSkin, false);
applyTheme(savedTheme, false);
showStartScreen();
