'use strict';

// PongBlitz — canvas pong, delayed-tracking bot, procedural audio.
// Decisions not fixed by the spec:
// - Player paddle speed is 7px/frame (just above the hard bot).
// - Paddles sit 26px in from the side walls.
// - Outer 25% of a paddle bends the ball from 40° up to 70°.
// - Each point opens with a short 3-2-1 serve.
// - Touch maps the finger's Y onto the paddle.
// - Wins and losses persist in localStorage.

const W = 800;
const H = 500;
const PADDLE_W = 12;
const PADDLE_H = 90;
const PADDLE_INSET = 26;
const BALL_R = 8;
const WIN_SCORE = 7;
const PLAYER_SPEED = 7;
const BALL_START_SPEED = 5.5;
const BALL_MAX_SPEED = 12;
const BALL_SPEED_STEP = 0.25;
const TRAIL_LEN = 8;
const SERVE_FRAMES = 54;
const STORE_KEY = 'pongblitz.record.v1';

const DIFFICULTY = {
  easy: { botSpeed: 2.5, reactionDelay: 8 },
  medium: { botSpeed: 4.0, reactionDelay: 4 },
  hard: { botSpeed: 6.5, reactionDelay: 1 },
};

const DIFF_DESCRIPTIONS = {
  easy: 'Bot tracks the ball at a slow pace with an 8-frame delay — plenty of gaps to exploit.',
  medium: 'Bot tracks at moderate speed with a slight delay. Beat it with well-placed corner shots.',
  hard: 'Bot reacts almost instantly and covers the paddle fast. Corner shots are your only real option.',
};

const canvas = document.getElementById('pong-canvas');
const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('Canvas 2D is not available');
canvas.width = W;
canvas.height = H;

const overlay = document.getElementById('game-overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlaySub = document.getElementById('overlay-sub');
const startBtn = document.getElementById('start-btn');
const diffDesc = document.getElementById('diff-desc');
const playerScoreEl = document.getElementById('player-score');
const botScoreEl = document.getElementById('bot-score');
const hintSound = document.getElementById('hint-sound');
const rallyLine = document.getElementById('rally-line');
const recordLine = document.getElementById('record-line');
const diffButtons = Array.from(document.querySelectorAll('.diff'));

const player = { x: PADDLE_INSET, y: (H - PADDLE_H) / 2, score: 0 };
const bot = {
  x: W - PADDLE_INSET - PADDLE_W,
  y: (H - PADDLE_H) / 2,
  score: 0,
  targetY: (H - PADDLE_H) / 2,
  delayBuffer: [],
};
const ball = {
  x: W / 2,
  y: H / 2,
  vx: 0,
  vy: 0,
  speed: BALL_START_SPEED,
  trail: [],
  serve: 0,
  serveDir: 0,
};
const keys = { up: false, down: false };

let difficulty = 'medium';
let state = 'idle';
let soundOn = true;
let rally = 0;
let flash = 0;
let flashColor = '#ffffff';
let looping = false;
let audioCtx = null;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function primeAudio() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx) audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function tone(freq, type, duration, delay, volume) {
  if (!soundOn) return;
  try {
    const actx = primeAudio();
    if (!actx) return;
    const t = actx.currentTime + delay;
    const osc = actx.createOscillator();
    const gain = actx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(actx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  } catch (err) {
    /* Audio can fail before a user gesture. The match still runs. */
  }
}

const sounds = {
  paddle() { tone(440, 'square', 0.055, 0, 0.18); },
  wall() { tone(220, 'sine', 0.045, 0, 0.12); },
  playerScore() {
    tone(523, 'sine', 0.12, 0, 0.22);
    tone(659, 'sine', 0.12, 0.11, 0.22);
  },
  botScore() {
    tone(330, 'sine', 0.12, 0, 0.22);
    tone(220, 'sine', 0.12, 0.11, 0.22);
  },
  playerWins() {
    tone(523, 'sine', 0.14, 0, 0.24);
    tone(659, 'sine', 0.14, 0.13, 0.24);
    tone(784, 'sine', 0.2, 0.26, 0.24);
  },
  botWins() {
    tone(330, 'sine', 0.14, 0, 0.24);
    tone(277, 'sine', 0.14, 0.13, 0.24);
    tone(220, 'sine', 0.2, 0.26, 0.24);
  },
};

function readRecord() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { wins: 0, losses: 0 };
    const data = JSON.parse(raw);
    const wins = Number(data && data.wins);
    const losses = Number(data && data.losses);
    return {
      wins: Number.isFinite(wins) && wins >= 0 ? Math.floor(wins) : 0,
      losses: Number.isFinite(losses) && losses >= 0 ? Math.floor(losses) : 0,
    };
  } catch (err) {
    return { wins: 0, losses: 0 };
  }
}

function writeRecord(record) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(record));
  } catch (err) {
    /* Private mode can block storage. The match still finishes. */
  }
}

function showRecord(record) {
  recordLine.textContent = `Wins ${record.wins} · Losses ${record.losses}`;
}

function updateRallyLabel() {
  if (rally >= 2) {
    rallyLine.textContent = `Rally ×${rally}`;
    rallyLine.classList.add('is-hot');
    return;
  }
  rallyLine.textContent = 'First to 7';
  rallyLine.classList.remove('is-hot');
}

function paintScore(el, value, animate) {
  const next = String(value);
  if (el.textContent === next) return;
  el.textContent = next;
  if (!animate) return;
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
}

function paintScores(animate) {
  paintScore(playerScoreEl, player.score, animate);
  paintScore(botScoreEl, bot.score, animate);
}

function setDifficulty(next) {
  if (!DIFFICULTY[next]) return;
  difficulty = next;
  diffButtons.forEach((btn) => {
    const on = btn.dataset.diff === next;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  diffDesc.textContent = DIFF_DESCRIPTIONS[next];
}

function centerPaddles() {
  player.y = (H - PADDLE_H) / 2;
  bot.y = player.y;
  bot.targetY = bot.y;
  bot.delayBuffer = [];
}

function launch(dir) {
  const direction = dir === 1 || dir === -1 ? dir : (Math.random() < 0.5 ? -1 : 1);
  let angle = (Math.random() * 2 - 1) * (16 * Math.PI / 180);
  if (Math.abs(angle) < 0.08) angle = angle < 0 ? -0.16 : 0.16;
  ball.speed = BALL_START_SPEED;
  ball.vx = Math.cos(angle) * ball.speed * direction;
  ball.vy = Math.sin(angle) * ball.speed;
}

function resetBall(dir) {
  ball.x = W / 2;
  ball.y = H / 2;
  ball.vx = 0;
  ball.vy = 0;
  ball.speed = BALL_START_SPEED;
  ball.trail = [];
  ball.serve = SERVE_FRAMES;
  ball.serveDir = dir;
  rally = 0;
  updateRallyLabel();
  bot.delayBuffer = [];
  bot.targetY = (H - PADDLE_H) / 2;
}

// Middle half of the paddle maps to ±40°. The outer quarters climb to ±70°.
function deflect(paddleY, direction) {
  const along = clamp((ball.y - paddleY) / PADDLE_H, 0, 1);
  const fromCenter = (along - 0.5) * 2;
  const abs = Math.abs(fromCenter);
  const degrees = abs <= 0.5 ? (abs / 0.5) * 40 : 40 + ((abs - 0.5) / 0.5) * 30;
  const angle = (fromCenter < 0 ? -degrees : degrees) * (Math.PI / 180);
  ball.speed = Math.min(BALL_MAX_SPEED, ball.speed + BALL_SPEED_STEP);
  ball.vx = direction * Math.cos(angle) * ball.speed;
  ball.vy = Math.sin(angle) * ball.speed;
  rally += 1;
  updateRallyLabel();
  sounds.paddle();
}

function overlaps(paddle) {
  return ball.x - BALL_R < paddle.x + PADDLE_W &&
    ball.x + BALL_R > paddle.x &&
    ball.y - BALL_R < paddle.y + PADDLE_H &&
    ball.y + BALL_R > paddle.y;
}

function yHits(y, paddle) {
  return y >= paddle.y - BALL_R && y <= paddle.y + PADDLE_H + BALL_R;
}

function hitPlayer(prevX, prevY) {
  if (ball.vx >= 0) return false;
  const front = player.x + PADDLE_W;
  const start = prevX - BALL_R;
  const end = ball.x - BALL_R;
  if (start >= front && end <= front) {
    const span = start - end;
    const t = span === 0 ? 1 : (start - front) / span;
    const y = prevY + (ball.y - prevY) * t;
    if (yHits(y, player)) {
      ball.y = y;
      ball.x = front + BALL_R;
      deflect(player.y, 1);
      return true;
    }
    return false;
  }
  if (overlaps(player)) {
    ball.x = front + BALL_R;
    deflect(player.y, 1);
    return true;
  }
  return false;
}

function hitBot(prevX, prevY) {
  if (ball.vx <= 0) return false;
  const front = bot.x;
  const start = prevX + BALL_R;
  const end = ball.x + BALL_R;
  if (start <= front && end >= front) {
    const span = end - start;
    const t = span === 0 ? 1 : (front - start) / span;
    const y = prevY + (ball.y - prevY) * t;
    if (yHits(y, bot)) {
      ball.y = y;
      ball.x = front - BALL_R;
      deflect(bot.y, -1);
      return true;
    }
    return false;
  }
  if (overlaps(bot)) {
    ball.x = front - BALL_R;
    deflect(bot.y, -1);
    return true;
  }
  return false;
}

function updatePlayer() {
  if (keys.up) player.y -= PLAYER_SPEED;
  if (keys.down) player.y += PLAYER_SPEED;
  player.y = clamp(player.y, 0, H - PADDLE_H);
}

function updateBot() {
  const config = DIFFICULTY[difficulty];
  bot.delayBuffer.push(ball.y);
  if (bot.delayBuffer.length > config.reactionDelay) {
    bot.targetY = bot.delayBuffer.shift() - PADDLE_H / 2;
  }
  const diff = bot.targetY - bot.y;
  bot.y += Math.sign(diff) * Math.min(Math.abs(diff), config.botSpeed);
  bot.y = clamp(bot.y, 0, H - PADDLE_H);
}

function point(scoredBy) {
  if (scoredBy === 'player') player.score += 1;
  else bot.score += 1;
  paintScores(true);
  flash = 0.3;
  flashColor = scoredBy === 'player' ? '#00f5ff' : '#ff2ef7';

  const winner = player.score >= WIN_SCORE ? 'player' : bot.score >= WIN_SCORE ? 'bot' : null;
  if (winner) {
    if (winner === 'player') sounds.playerWins();
    else sounds.botWins();
    finish(winner);
    return;
  }
  if (scoredBy === 'player') sounds.playerScore();
  else sounds.botScore();
  // Serve toward the side that just conceded.
  resetBall(scoredBy === 'player' ? 1 : -1);
}

function updateBall() {
  if (ball.serve > 0) {
    ball.serve -= 1;
    if (ball.serve === 0) launch(ball.serveDir);
    return;
  }

  ball.trail.push({ x: ball.x, y: ball.y });
  if (ball.trail.length > TRAIL_LEN) ball.trail.shift();

  const prevX = ball.x;
  const prevY = ball.y;
  ball.x += ball.vx;
  ball.y += ball.vy;

  if (ball.y - BALL_R <= 0 && ball.vy < 0) {
    ball.y = BALL_R;
    ball.vy = Math.abs(ball.vy);
    sounds.wall();
  } else if (ball.y + BALL_R >= H && ball.vy > 0) {
    ball.y = H - BALL_R;
    ball.vy = -Math.abs(ball.vy);
    sounds.wall();
  }

  if (!hitPlayer(prevX, prevY)) hitBot(prevX, prevY);

  if (ball.x + BALL_R < 0) {
    point('bot');
    return;
  }
  if (ball.x - BALL_R > W) {
    point('player');
  }
}

function traceRoundRect(x, y, w, h, r) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawField() {
  const wash = ctx.createRadialGradient(W / 2, H / 2, 30, W / 2, H / 2, 460);
  wash.addColorStop(0, '#12131f');
  wash.addColorStop(1, '#07080f');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 40; x < W; x += 40) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = 40; y < H; y += 40) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([12, 14]);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2, 16);
  ctx.lineTo(W / 2, H - 16);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 58, 0, Math.PI * 2);
  ctx.stroke();
}

function drawPaddle(x, y, color, glow) {
  ctx.save();
  ctx.shadowColor = glow;
  ctx.shadowBlur = 22;
  ctx.fillStyle = color;
  traceRoundRect(x, y, PADDLE_W, PADDLE_H, 6);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(x + 2, y + 10, 2, PADDLE_H - 20);
  ctx.restore();
}

function drawBall() {
  for (let i = 0; i < ball.trail.length; i += 1) {
    const mark = ball.trail[i];
    const fade = (i + 1) / ball.trail.length;
    ctx.beginPath();
    ctx.fillStyle = `rgba(255,255,255,${fade * 0.28})`;
    ctx.arc(mark.x, mark.y, BALL_R * fade * 0.85, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawServe() {
  if (ball.serve <= 0 || state !== 'playing') return;
  const count = Math.ceil(ball.serve / (SERVE_FRAMES / 3));
  ctx.save();
  ctx.fillStyle = 'rgba(226,232,240,0.72)';
  ctx.font = '700 26px Orbitron, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(count), W / 2, H / 2 - 52);
  ctx.restore();
}

function drawPaused() {
  ctx.save();
  ctx.fillStyle = 'rgba(7,8,15,0.62)';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 46px Orbitron, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PAUSED', W / 2, H / 2 - 8);
  ctx.font = '500 15px Inter, sans-serif';
  ctx.fillStyle = 'rgba(226,232,240,0.55)';
  ctx.fillText('Press P to resume', W / 2, H / 2 + 34);
  ctx.restore();
}

function render() {
  drawField();
  drawPaddle(player.x, player.y, '#00f5ff', 'rgba(0,245,255,0.7)');
  drawPaddle(bot.x, bot.y, '#ff2ef7', 'rgba(255,46,247,0.7)');
  drawBall();
  drawServe();
  if (flash > 0.02) {
    ctx.save();
    ctx.globalAlpha = flash;
    ctx.fillStyle = flashColor;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    if (state === 'playing') flash *= 0.84;
  }
  if (state === 'paused') drawPaused();
}

function step() {
  updatePlayer();
  updateBot();
  updateBall();
}

function tick() {
  if (state !== 'playing') {
    looping = false;
    return;
  }
  step();
  render();
  if (state === 'playing') requestAnimationFrame(tick);
  else looping = false;
}

function startLoop() {
  if (looping) return;
  looping = true;
  requestAnimationFrame(tick);
}

function showOverlay() {
  overlay.classList.remove('is-hidden');
}

function hideOverlay() {
  overlay.classList.add('is-hidden');
}

function startMatch() {
  if (state === 'playing') return;
  player.score = 0;
  bot.score = 0;
  paintScores(false);
  centerPaddles();
  keys.up = false;
  keys.down = false;
  flash = 0;
  resetBall(0);
  state = 'playing';
  hideOverlay();
  startLoop();
}

function finish(winner) {
  state = 'gameover';
  const record = readRecord();
  if (winner === 'player') record.wins += 1;
  else record.losses += 1;
  writeRecord(record);
  showRecord(record);

  overlayTitle.textContent = winner === 'player' ? 'YOU WIN' : 'BOT WINS';
  overlayTitle.classList.toggle('win', winner === 'player');
  overlayTitle.classList.toggle('lose', winner !== 'player');
  const mine = player.score;
  const theirs = bot.score;
  const line = winner === 'player'
    ? `You took it ${mine}–${theirs} on ${difficulty.toUpperCase()}.`
    : `Bot took it ${theirs}–${mine} on ${difficulty.toUpperCase()}. Aim for the paddle edges.`;
  const wins = `${record.wins} ${record.wins === 1 ? 'win' : 'wins'}`;
  const losses = `${record.losses} ${record.losses === 1 ? 'loss' : 'losses'}`;
  overlaySub.textContent = `${line} Record: ${wins}, ${losses}.`;
  startBtn.textContent = 'Play again';
  showOverlay();
  startBtn.focus({ preventScroll: true });
}

function togglePause() {
  if (state === 'playing') {
    state = 'paused';
    keys.up = false;
    keys.down = false;
    render();
    return;
  }
  if (state === 'paused') {
    state = 'playing';
    startLoop();
  }
}

function movePlayerToClientY(clientY) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.height) return;
  const y = ((clientY - rect.top) / rect.height) * H;
  player.y = clamp(y - PADDLE_H / 2, 0, H - PADDLE_H);
}

function bind() {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') {
      keys.up = true;
      if (event.key === 'ArrowUp') event.preventDefault();
    }
    if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') {
      keys.down = true;
      if (event.key === 'ArrowDown') event.preventDefault();
    }
    if ((event.key === 'p' || event.key === 'P') && !event.repeat) togglePause();
  });

  document.addEventListener('keyup', (event) => {
    if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') keys.up = false;
    if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') keys.down = false;
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    keys.up = false;
    keys.down = false;
    if (state === 'playing') {
      state = 'paused';
      render();
    }
  });

  canvas.addEventListener('touchstart', (event) => {
    if (state !== 'playing') return;
    const touch = event.touches[0];
    if (!touch) return;
    movePlayerToClientY(touch.clientY);
    event.preventDefault();
  }, { passive: false });

  canvas.addEventListener('touchmove', (event) => {
    if (state !== 'playing') return;
    const touch = event.touches[0];
    if (!touch) return;
    movePlayerToClientY(touch.clientY);
    event.preventDefault();
  }, { passive: false });

  startBtn.addEventListener('click', () => {
    primeAudio();
    startMatch();
  });

  document.getElementById('difficulty-row').addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn || !btn.dataset.diff) return;
    setDifficulty(btn.dataset.diff);
  });

  hintSound.addEventListener('click', () => {
    soundOn = !soundOn;
    hintSound.textContent = soundOn ? '🔊 Sound ON' : '🔇 Sound OFF';
    hintSound.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    if (soundOn) {
      primeAudio();
      sounds.paddle();
    }
  });
}

function init() {
  setDifficulty('medium');
  showRecord(readRecord());
  updateRallyLabel();
  centerPaddles();
  ball.x = W / 2;
  ball.y = H / 2;
  render();
  bind();
}

init();
