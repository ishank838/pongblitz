/* ═══════════════════════════════════════════════
   PongBlitz — game.js
   Full game engine: Canvas 2D, bot AI, Web Audio
═══════════════════════════════════════════════ */

'use strict';

// ── Canvas Setup ──────────────────────────────
const canvas  = document.getElementById('pong-canvas');
const ctx     = canvas.getContext('2d');
const W       = canvas.width;   // 800
const H       = canvas.height;  // 500

// ── DOM References ────────────────────────────
const overlay       = document.getElementById('game-overlay');
const overlayTitle  = document.getElementById('overlay-title');
const overlaySub    = document.getElementById('overlay-sub');
const startBtn      = document.getElementById('start-btn');
const diffRow       = document.getElementById('difficulty-row');
const diffDesc      = document.getElementById('diff-desc');
const playerScoreEl = document.getElementById('player-score');
const botScoreEl    = document.getElementById('bot-score');
const hintSound     = document.getElementById('hint-sound');

// ── Constants ─────────────────────────────────
const WIN_SCORE     = 7;
const PADDLE_W      = 12;
const PADDLE_H      = 90;
const BALL_R        = 8;
const PLAYER_SPEED  = 7;
const BALL_INIT_SPEED = 5.5;
const BALL_MAX_SPEED  = 12;
const BALL_SPEEDUP    = 0.25;   // added per paddle hit

// Difficulty configs
const DIFFICULTY_CONFIG = {
  easy:   { botSpeed: 2.5, reactionDelay: 8  },
  medium: { botSpeed: 4.0, reactionDelay: 4  },
  hard:   { botSpeed: 6.5, reactionDelay: 1  },
};

const DIFF_DESCRIPTIONS = {
  easy:   'Bot tracks the ball at a <strong>slow pace</strong> with an 8-frame delay — plenty of gaps to exploit.',
  medium: 'Bot tracks at <strong>moderate speed</strong> with a slight delay. Beat it with well-placed corner shots.',
  hard:   'Bot reacts <strong>almost instantly</strong> and covers the paddle fast. Corner shots are your only real option.',
};

// ── Game State ────────────────────────────────
let difficulty  = 'medium';
let gameState   = 'idle';   // 'idle' | 'playing' | 'paused' | 'gameover'
let soundOn     = true;
let animId      = null;
let lastTime    = 0;

const player = {
  x: 20,
  y: H / 2 - PADDLE_H / 2,
  score: 0,
};

const bot = {
  x: W - 20 - PADDLE_W,
  y: H / 2 - PADDLE_H / 2,
  score: 0,
  targetY: H / 2 - PADDLE_H / 2,  // delayed tracking target
  delayBuffer: [],                  // ring buffer for delay
};

const ball = {
  x: W / 2,
  y: H / 2,
  vx: 0,
  vy: 0,
  speed: BALL_INIT_SPEED,
  trail: [],   // last N positions for motion trail
};

const keys = {
  up: false,
  down: false,
};

// ── Web Audio Sound Engine ────────────────────
let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function playTone(freq, type = 'square', duration = 0.07, volume = 0.25, delay = 0) {
  if (!soundOn) return;
  try {
    const ctx_a = getAudioCtx();
    const osc   = ctx_a.createOscillator();
    const gain  = ctx_a.createGain();
    osc.connect(gain);
    gain.connect(ctx_a.destination);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx_a.currentTime + delay);
    gain.gain.setValueAtTime(volume, ctx_a.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx_a.currentTime + delay + duration);
    osc.start(ctx_a.currentTime + delay);
    osc.stop(ctx_a.currentTime + delay + duration + 0.01);
  } catch(e) {}
}

const SOUNDS = {
  paddleHit: () => {
    playTone(440, 'square', 0.055, 0.22);
  },
  wallHit: () => {
    playTone(220, 'sine', 0.045, 0.14);
  },
  playerScore: () => {
    playTone(523, 'sine', 0.1, 0.25, 0);
    playTone(659, 'sine', 0.1, 0.25, 0.1);
  },
  botScore: () => {
    playTone(330, 'sine', 0.1, 0.25, 0);
    playTone(220, 'sine', 0.1, 0.25, 0.1);
  },
  playerWins: () => {
    playTone(523, 'sine', 0.12, 0.28, 0);
    playTone(659, 'sine', 0.12, 0.28, 0.12);
    playTone(784, 'sine', 0.18, 0.28, 0.24);
  },
  botWins: () => {
    playTone(330, 'sine', 0.12, 0.28, 0);
    playTone(277, 'sine', 0.12, 0.28, 0.12);
    playTone(220, 'sine', 0.18, 0.28, 0.24);
  },
};

// ── Helpers ───────────────────────────────────
function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function randomSign() {
  return Math.random() < 0.5 ? 1 : -1;
}

// ── Ball Reset ────────────────────────────────
function resetBall(scorer) {
  ball.x     = W / 2;
  ball.y     = H / 2;
  ball.speed = BALL_INIT_SPEED;
  ball.trail = [];

  // Ball launches toward the player who just got scored on
  const angle = (Math.random() * 30 - 15) * (Math.PI / 180);
  const dirX  = scorer === 'player' ? 1 : -1;  // go toward scorer's opponent
  ball.vx = dirX * Math.cos(angle) * ball.speed;
  ball.vy = randomSign() * Math.sin(angle + Math.abs(angle)) * ball.speed || randomSign() * 1.5;
}

function launchBall() {
  ball.speed = BALL_INIT_SPEED;
  ball.trail = [];
  const angle = (Math.random() * 20 - 10) * (Math.PI / 180);
  ball.vx = randomSign() * Math.cos(angle) * ball.speed;
  ball.vy = randomSign() * Math.abs(Math.sin(angle) * ball.speed) || randomSign() * 1.5;
}

// ── Bot AI ────────────────────────────────────
function updateBot() {
  const { botSpeed, reactionDelay } = DIFFICULTY_CONFIG[difficulty];

  // Push current ball Y into delay buffer
  bot.delayBuffer.push(ball.y);
  if (bot.delayBuffer.length > reactionDelay) {
    bot.targetY = bot.delayBuffer.shift() - PADDLE_H / 2;
  }

  const diff = bot.targetY - bot.y;
  const step = Math.min(Math.abs(diff), botSpeed);
  bot.y += Math.sign(diff) * step;
  bot.y = clamp(bot.y, 0, H - PADDLE_H);
}

// ── Collision Detection ───────────────────────
function ballCollidesWithPaddle(px, py) {
  return (
    ball.x - BALL_R < px + PADDLE_W &&
    ball.x + BALL_R > px &&
    ball.y - BALL_R < py + PADDLE_H &&
    ball.y + BALL_R > py
  );
}

function applyPaddleAngle(paddleY) {
  // -1 (top edge) to +1 (bottom edge)
  const relativeHit = ((ball.y - paddleY) / PADDLE_H) * 2 - 1;
  const maxAngle = 70 * (Math.PI / 180);
  const angle = relativeHit * maxAngle;
  const speed = Math.min(ball.speed + BALL_SPEEDUP, BALL_MAX_SPEED);
  ball.speed = speed;
  ball.vy = Math.sin(angle) * speed;
  // vx direction is handled by caller
  ball.vx = Math.sign(ball.vx) * Math.abs(Math.cos(angle) * speed);
}

// ── Player Input Update ───────────────────────
function updatePlayer() {
  if (keys.up)   player.y -= PLAYER_SPEED;
  if (keys.down) player.y += PLAYER_SPEED;
  player.y = clamp(player.y, 0, H - PADDLE_H);
}

// ── Ball Physics Update ───────────────────────
function updateBall() {
  // Motion trail
  ball.trail.push({ x: ball.x, y: ball.y });
  if (ball.trail.length > 8) ball.trail.shift();

  ball.x += ball.vx;
  ball.y += ball.vy;

  // Top / bottom wall bounce
  if (ball.y - BALL_R <= 0) {
    ball.y = BALL_R;
    ball.vy = Math.abs(ball.vy);
    SOUNDS.wallHit();
  }
  if (ball.y + BALL_R >= H) {
    ball.y = H - BALL_R;
    ball.vy = -Math.abs(ball.vy);
    SOUNDS.wallHit();
  }

  // Player paddle collision (left)
  if (ball.vx < 0 && ballCollidesWithPaddle(player.x, player.y)) {
    ball.x = player.x + PADDLE_W + BALL_R;
    ball.vx = Math.abs(ball.vx);  // go right
    applyPaddleAngle(player.y);
    SOUNDS.paddleHit();
  }

  // Bot paddle collision (right)
  if (ball.vx > 0 && ballCollidesWithPaddle(bot.x, bot.y)) {
    ball.x = bot.x - BALL_R;
    ball.vx = -Math.abs(ball.vx);  // go left
    applyPaddleAngle(bot.y);
    SOUNDS.paddleHit();
  }

  // Scoring: ball exits left edge → bot scores
  if (ball.x + BALL_R < 0) {
    bot.score++;
    SOUNDS.botScore();
    updateScoreDisplay();
    if (bot.score >= WIN_SCORE) {
      endGame('bot');
    } else {
      resetBall('bot');
    }
    return;
  }

  // Scoring: ball exits right edge → player scores
  if (ball.x - BALL_R > W) {
    player.score++;
    SOUNDS.playerScore();
    updateScoreDisplay();
    if (player.score >= WIN_SCORE) {
      endGame('player');
    } else {
      resetBall('player');
    }
    return;
  }
}

// ── Score Display ─────────────────────────────
function updateScoreDisplay() {
  playerScoreEl.textContent = player.score;
  botScoreEl.textContent    = bot.score;

  // Pop animation
  const el = player.score > parseInt(playerScoreEl.dataset.prev || '0')
    ? playerScoreEl
    : botScoreEl;
  el.classList.remove('score-pop');
  void el.offsetWidth; // reflow
  el.classList.add('score-pop');
  playerScoreEl.dataset.prev = player.score;
  botScoreEl.dataset.prev    = bot.score;
}

// ── Rendering ─────────────────────────────────

// Field background
function drawField() {
  // Dark background
  ctx.fillStyle = '#07080f';
  ctx.fillRect(0, 0, W, H);

  // Subtle grid pattern
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 1;
  const gridSize = 50;
  for (let x = 0; x <= W; x += gridSize) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y <= H; y += gridSize) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // Center dashed line
  ctx.setLineDash([10, 12]);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2, 0);
  ctx.lineTo(W / 2, H);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center circle
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 50, 0, Math.PI * 2);
  ctx.stroke();
}

// Paddle with glow
function drawPaddle(x, y, color, glowColor) {
  const r = 6;

  // Glow
  ctx.shadowColor = glowColor;
  ctx.shadowBlur  = 24;

  // Paddle body
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, PADDLE_W, PADDLE_H, r);
  ctx.fill();

  // Inner highlight
  ctx.shadowBlur = 0;
  const grad = ctx.createLinearGradient(x, y, x + PADDLE_W, y);
  grad.addColorStop(0, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(x, y, PADDLE_W / 2, PADDLE_H, [r, 0, 0, r]);
  ctx.fill();

  ctx.shadowBlur = 0;
}

// Ball with trail
function drawBall() {
  // Motion trail
  for (let i = 0; i < ball.trail.length; i++) {
    const alpha  = (i / ball.trail.length) * 0.35;
    const radius = BALL_R * (i / ball.trail.length) * 0.9;
    ctx.beginPath();
    ctx.arc(ball.trail[i].x, ball.trail[i].y, radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.fill();
  }

  // Glow
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur  = 20;

  // Ball
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.shadowBlur = 0;
}

// "PAUSED" overlay drawn on canvas
function drawPauseOverlay() {
  ctx.fillStyle = 'rgba(7,8,15,0.6)';
  ctx.fillRect(0, 0, W, H);
  ctx.font = `bold 48px 'Orbitron', monospace`;
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PAUSED', W / 2, H / 2 - 20);
  ctx.font = `14px 'Inter', sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillText('Press P to resume', W / 2, H / 2 + 32);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

// Main render call
function render() {
  drawField();
  drawPaddle(player.x, player.y, '#00f5ff', 'rgba(0,245,255,0.6)');
  drawPaddle(bot.x,    bot.y,    '#ff2ef7', 'rgba(255,46,247,0.6)');
  drawBall();

  if (gameState === 'paused') {
    drawPauseOverlay();
  }
}

// ── Game Loop ─────────────────────────────────
function gameLoop(timestamp) {
  if (gameState !== 'playing') return;

  updatePlayer();
  updateBot();
  updateBall();
  render();

  animId = requestAnimationFrame(gameLoop);
}

// ── Game Control ──────────────────────────────
function startGame() {
  player.score = 0;
  bot.score    = 0;
  player.y     = H / 2 - PADDLE_H / 2;
  bot.y        = H / 2 - PADDLE_H / 2;
  bot.delayBuffer = [];
  updateScoreDisplay();
  launchBall();
  hideOverlay();
  gameState = 'playing';
  animId = requestAnimationFrame(gameLoop);
}

function pauseGame() {
  if (gameState !== 'playing' && gameState !== 'paused') return;
  if (gameState === 'playing') {
    gameState = 'paused';
    cancelAnimationFrame(animId);
    render(); // draw paused state
  } else {
    gameState = 'playing';
    animId = requestAnimationFrame(gameLoop);
  }
}

function endGame(winner) {
  gameState = 'gameover';
  cancelAnimationFrame(animId);

  if (winner === 'player') {
    SOUNDS.playerWins();
    showOverlay(
      '🏆 YOU WIN!',
      `You beat the bot ${player.score} – ${bot.score} on <strong>${difficulty.toUpperCase()}</strong>!`,
      '▶ PLAY AGAIN',
      false
    );
  } else {
    SOUNDS.botWins();
    showOverlay(
      '💀 BOT WINS',
      `Bot won ${bot.score} – ${player.score}. Try a lower difficulty or aim for the corners!`,
      '▶ TRY AGAIN',
      false
    );
  }
}

// ── Overlay Control ───────────────────────────
function showOverlay(title, sub, btnLabel, showDiff = true) {
  overlayTitle.innerHTML = title;
  overlaySub.innerHTML   = sub;
  startBtn.textContent   = btnLabel;
  diffRow.style.display  = showDiff ? 'flex' : 'none';
  diffDesc.style.display = showDiff ? 'block' : 'none';
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay.classList.add('hidden');
}

// ── Difficulty UI ─────────────────────────────
function setDifficulty(d) {
  difficulty = d;
  document.querySelectorAll('.diff-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.diff === d);
    btn.setAttribute('aria-pressed', btn.dataset.diff === d ? 'true' : 'false');
  });
  diffDesc.innerHTML = DIFF_DESCRIPTIONS[d];
}

// ── Input Handlers ────────────────────────────
document.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp'   || e.key === 'w' || e.key === 'W') {
    keys.up = true;
    if (e.key === 'ArrowUp') e.preventDefault(); // stop page scroll
  }
  if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
    keys.down = true;
    if (e.key === 'ArrowDown') e.preventDefault();
  }
  if (e.key === 'p' || e.key === 'P') {
    pauseGame();
  }
});

document.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowUp'   || e.key === 'w' || e.key === 'W') keys.up   = false;
  if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') keys.down = false;
});

// Touch controls for mobile (swipe/touch on canvas)
let touchStartY = null;
canvas.addEventListener('touchstart', (e) => {
  touchStartY = e.touches[0].clientY;
  e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
  if (touchStartY === null) return;
  const dy = e.touches[0].clientY - touchStartY;
  // Map touch delta to paddle movement
  player.y = clamp(player.y + dy * 0.6, 0, H - PADDLE_H);
  touchStartY = e.touches[0].clientY;
  e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchend', () => { touchStartY = null; });

// ── Button Handlers ───────────────────────────
startBtn.addEventListener('click', () => {
  getAudioCtx(); // unlock audio on first user gesture
  startGame();
});

diffRow.addEventListener('click', (e) => {
  const btn = e.target.closest('.diff-btn');
  if (btn) setDifficulty(btn.dataset.diff);
});

hintSound.addEventListener('click', () => {
  soundOn = !soundOn;
  hintSound.textContent = soundOn ? '🔊 Sound ON' : '🔇 Sound OFF';
});

// ── Init ──────────────────────────────────────

// Draw initial empty field so canvas isn't blank
(function init() {
  setDifficulty('medium');
  drawField();
  // Draw paddles in start positions
  drawPaddle(player.x, player.y, '#00f5ff', 'rgba(0,245,255,0.6)');
  drawPaddle(bot.x,    bot.y,    '#ff2ef7', 'rgba(255,46,247,0.6)');
})();
