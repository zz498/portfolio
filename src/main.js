import { io } from 'socket.io-client';
import { advanceTrainingState, createTrainingState, startTrainingFinalRound, TRAINING_DURATION_MS } from './training.js';
import './style.css';

const WIDTH = 1000;
const HEIGHT = 500;
const canvas = document.querySelector('#court');
const context = canvas.getContext('2d');
const overlay = document.querySelector('#court-overlay');
const playButton = document.querySelector('#play-button');
const trainingButton = document.querySelector('#training-button');
const overlayIcon = document.querySelector('#overlay-icon');
const overlayTitle = document.querySelector('#overlay-title');
const overlayCopy = document.querySelector('#overlay-copy');
const finalRoundBanner = document.querySelector('#final-round-banner');
const clock = document.querySelector('#clock');
const clockLabel = document.querySelector('#clock-label');
const youScore = document.querySelector('#you-score');
const opponentScore = document.querySelector('#opponent-score');
const youLabel = document.querySelector('#you-label');
const opponentLabel = document.querySelector('#opponent-label');
const matchTagText = document.querySelector('#match-tag-text');
const arenaCard = document.querySelector('.arena-card');
const fullscreenButton = document.querySelector('#fullscreen-button');
const fullscreenStatus = document.querySelector('#fullscreen-status');
const paddleSlider = document.querySelector('#paddle-slider');
const sliderStart = document.querySelector('#slider-start');
const sliderEnd = document.querySelector('#slider-end');
const pauseButton = document.querySelector('#pause-button');
const connectionLabel = document.querySelector('#connection-label');
const connectionIndicator = document.querySelector('.online-indicator');
const leaderboardList = document.querySelector('#leaderboard-list');
const leaderboardWeek = document.querySelector('#leaderboard-week');
const nicknameDialog = document.querySelector('#nickname-dialog');
const nicknameForm = document.querySelector('#nickname-form');
const nicknameInput = document.querySelector('#nickname-input');
const nicknameError = document.querySelector('#nickname-error');
const socketUrl = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';
let guestProfile = getGuestProfile();

const socket = io(socketUrl, { autoConnect: true, reconnection: true });
let matchActive = false;
let activeMode = 'online';
let playerSide = null;
let latestState = null;
let paddleValue = 0.5;
let lastPaddleSentAt = 0;
let keyboardInterval = null;
let trainingState = null;
let trainingStartedAt = 0;
let trainingPreviousFrame = null;
let trainingFrameId = null;
let trainingPaused = false;
let trainingPausedAt = 0;
let trainingSuddenDeath = false;
let trainingFinalServeAt = 0;
let finalRoundBannerTimeout = null;
let queueAfterConnect = false;

function getGuestProfile() {
  const storageKey = 'arcade-pong-guest-profile';
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (isValidGuestProfile(stored)) {
      return stored;
    }
    const playerId = createGuestId();
    const profile = { playerId, name: `RALLY-${playerId.slice(0, 6).toUpperCase()}` };
    localStorage.setItem(storageKey, JSON.stringify(profile));
    return profile;
  } catch (error) {
    console.warn('Could not save the guest profile in this browser; using a temporary name.', error);
    const playerId = createGuestId();
    return { playerId, name: `RALLY-${playerId.slice(0, 6).toUpperCase()}` };
  }
}

function isValidGuestProfile(profile) {
  return profile !== null
    && typeof profile === 'object'
    && typeof profile.playerId === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(profile.playerId)
    && isValidNickname(profile.name);
}

function isValidNickname(name) {
  return typeof name === 'string'
    && [...name].length >= 2
    && [...name].length <= 16
    && name.trim() === name
    && /^[\p{L}\p{N} _.'-]+$/u.test(name);
}

function createGuestId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function renderLeaderboard(snapshot) {
  leaderboardWeek.textContent = `WEEK OF ${snapshot.weekStart}`;
  leaderboardList.replaceChildren();

  if (snapshot.entries.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'leaderboard-empty';
    empty.textContent = 'No online goals yet. Play a match to get on the board.';
    leaderboardList.append(empty);
    return;
  }

  for (const [index, entry] of snapshot.entries.entries()) {
    const row = document.createElement('li');
    row.className = 'leaderboard-row';
    if (entry.isSelf) row.classList.add('current-player');

    const rank = document.createElement('span');
    rank.className = 'leaderboard-rank';
    rank.textContent = String(index + 1).padStart(2, '0');

    const name = document.createElement('span');
    name.className = 'leaderboard-name';
    name.textContent = entry.isSelf ? `${entry.name} · YOU` : entry.name;

    const goals = document.createElement('span');
    goals.className = 'leaderboard-goals';
    goals.textContent = `${entry.goals} ${entry.goals === 1 ? 'GOAL' : 'GOALS'}`;

    row.append(rank, name, goals);
    leaderboardList.append(row);
  }
}

nicknameForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = nicknameInput.value.trim().replace(/\s+/gu, ' ');
  if (!isValidNickname(name)) {
    nicknameError.textContent = 'Use 2–16 letters or numbers. Spaces, dots, apostrophes, hyphens, and underscores are allowed.';
    nicknameInput.setAttribute('aria-invalid', 'true');
    nicknameInput.focus();
    return;
  }

  guestProfile = { ...guestProfile, name };
  try {
    localStorage.setItem('arcade-pong-guest-profile', JSON.stringify(guestProfile));
  } catch (error) {
    console.warn('Could not save the selected nickname in this browser; it will last for this visit.', error);
  }
  if (socket.connected) socket.emit('playerProfile', guestProfile);
  if (nicknameDialog.close) nicknameDialog.close();
  else nicknameDialog.removeAttribute('open');
});

nicknameInput.addEventListener('input', () => {
  nicknameError.textContent = '';
  nicknameInput.removeAttribute('aria-invalid');
});
nicknameDialog.addEventListener('cancel', (event) => event.preventDefault());

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(bounds.width * pixelRatio);
  canvas.height = Math.round(bounds.height * pixelRatio);
  draw();
}

function draw() {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#0b1115';
  context.fillRect(0, 0, canvas.width, canvas.height);

  if (arenaCard.classList.contains('portrait-fullscreen')) {
    const { scale, offsetX, offsetY } = getPortraitCourtMetrics();
    context.translate(offsetX, offsetY + WIDTH * scale);
    context.rotate(-Math.PI / 2);
    context.scale(scale, scale);
  } else {
    context.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  }

  context.setLineDash([8, 13]);
  context.strokeStyle = '#263138';
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(WIDTH / 2, 20);
  context.lineTo(WIDTH / 2, HEIGHT - 20);
  context.stroke();
  context.setLineDash([]);

  const leftY = latestState?.leftY ?? HEIGHT / 2;
  const rightY = latestState?.rightY ?? HEIGHT / 2;
  const leftColor = playerSide === 'left' ? '#c5f46b' : '#7b8b92';
  const rightColor = playerSide === 'right' ? '#c5f46b' : '#7b8b92';
  roundedRect(28, leftY - 43, 13, 86, 6, leftColor);
  roundedRect(WIDTH - 41, rightY - 43, 13, 86, 6, rightColor);

  const ball = latestState?.ball ?? { x: WIDTH / 2, y: HEIGHT / 2 };
  context.shadowColor = '#c5f46b';
  context.shadowBlur = 18;
  context.fillStyle = '#e4ffb2';
  context.beginPath();
  context.arc(ball.x, ball.y, 8, 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;

  if (!matchActive) {
    context.fillStyle = 'rgba(255,255,255,.025)';
    context.fillRect(WIDTH / 2 - 1, 0, 2, HEIGHT);
  }
}

function roundedRect(x, y, width, height, radius, color) {
  context.fillStyle = color;
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
  context.fill();
}

function getPortraitCourtMetrics() {
  const scale = Math.min(canvas.width / HEIGHT, canvas.height / WIDTH);
  return {
    scale,
    offsetX: (canvas.width - HEIGHT * scale) / 2,
    offsetY: (canvas.height - WIDTH * scale) / 2
  };
}

function showOverlay(icon, title, copy, buttonText, disabled = false, trainingText = 'TRAIN SOLO') {
  overlayIcon.textContent = icon;
  overlayTitle.textContent = title;
  overlayCopy.textContent = copy;
  playButton.innerHTML = `${buttonText} <span aria-hidden="true">→</span>`;
  playButton.disabled = disabled;
  trainingButton.textContent = trainingText;
  trainingButton.disabled = disabled;
  overlay.classList.remove('hidden');
}

function setMatchActive(active) {
  matchActive = active;
  arenaCard.classList.toggle('match-active', active);
}

function formatTime(milliseconds) {
  const seconds = Math.ceil(Math.max(0, milliseconds) / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function showFinalRoundBanner(durationMs) {
  if (finalRoundBannerTimeout !== null) clearTimeout(finalRoundBannerTimeout);
  finalRoundBanner.hidden = false;
  finalRoundBanner.classList.remove('visible');
  window.requestAnimationFrame(() => finalRoundBanner.classList.add('visible'));
  finalRoundBannerTimeout = window.setTimeout(() => {
    finalRoundBanner.classList.remove('visible');
    finalRoundBanner.hidden = true;
    finalRoundBannerTimeout = null;
  }, durationMs);
}

function sendPaddle(value) {
  paddleValue = Math.min(1, Math.max(0, value));
  paddleSlider.value = String(paddleValue);
  if (matchActive && activeMode === 'training') {
    trainingState.leftY = Math.max(43, Math.min(HEIGHT - 43, paddleValue * HEIGHT));
    latestState.leftY = trainingState.leftY;
    draw();
    return;
  }
  const now = performance.now();
  if (matchActive && activeMode === 'online' && now - lastPaddleSentAt > 25) {
    socket.emit('paddle', paddleValue);
    lastPaddleSentAt = now;
  }
}

function setPaddleFromPointer(event) {
  const bounds = canvas.getBoundingClientRect();
  if (arenaCard.classList.contains('portrait-fullscreen')) {
    const pixelRatio = canvas.width / bounds.width;
    const { scale, offsetX } = getPortraitCourtMetrics();
    const courtPosition = (event.clientX - bounds.left) * pixelRatio - offsetX;
    sendPaddle(courtPosition / (HEIGHT * scale));
    return;
  }
  sendPaddle((event.clientY - bounds.top) / bounds.height);
}

paddleSlider.addEventListener('input', () => {
  const value = Number(paddleSlider.value);
  sendPaddle(value);
});

canvas.addEventListener('pointerdown', (event) => {
  canvas.setPointerCapture(event.pointerId);
  setPaddleFromPointer(event);
});
canvas.addEventListener('pointermove', (event) => {
  if (event.buttons || event.pointerType === 'touch') setPaddleFromPointer(event);
});

window.addEventListener('keydown', (event) => {
  if (!['ArrowUp', 'ArrowDown', 'w', 's'].includes(event.key)) return;
  event.preventDefault();
  if (keyboardInterval) return;
  keyboardInterval = window.setInterval(() => {
    const direction = event.key === 'ArrowUp' || event.key.toLowerCase() === 'w' ? -1 : 1;
    sendPaddle(paddleValue + direction * 0.035);
  }, 30);
});
window.addEventListener('keyup', () => {
  window.clearInterval(keyboardInterval);
  keyboardInterval = null;
});

function updateFullscreenState() {
  const isFullscreen = document.fullscreenElement === arenaCard
    || document.webkitFullscreenElement === arenaCard
    || arenaCard.classList.contains('fullscreen-fallback');
  arenaCard.classList.toggle('fullscreen-active', isFullscreen);
  const portraitGame = isFullscreen
    && window.innerWidth <= 600
    && window.matchMedia('(orientation: portrait)').matches;
  arenaCard.classList.toggle('portrait-fullscreen', portraitGame);
  sliderStart.textContent = portraitGame ? '←' : '↑';
  sliderEnd.textContent = portraitGame ? '→' : '↓';
  paddleSlider.setAttribute(
    'aria-label',
    portraitGame
      ? 'Paddle position. Slide left or right to move the bottom paddle.'
      : 'Paddle position. Slide left for up and right for down.'
  );
  fullscreenButton.setAttribute('aria-label', isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen');
  fullscreenButton.title = isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  fullscreenButton.querySelector('.fullscreen-button-label').textContent = isFullscreen ? 'EXIT' : 'FULLSCREEN';
  fullscreenStatus.textContent = '';
  window.requestAnimationFrame(resizeCanvas);
}

fullscreenButton.addEventListener('click', async () => {
  fullscreenStatus.textContent = '';
  if (arenaCard.classList.contains('fullscreen-fallback')) {
    arenaCard.classList.remove('fullscreen-fallback');
    document.body.classList.remove('immersive-active');
    updateFullscreenState();
    return;
  }

  try {
    if (document.fullscreenElement === arenaCard || document.webkitFullscreenElement === arenaCard) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      return;
    }

    if (arenaCard.requestFullscreen) await arenaCard.requestFullscreen();
    else if (arenaCard.webkitRequestFullscreen) arenaCard.webkitRequestFullscreen();
    else {
      enterImmersiveFallback();
    }
  } catch {
    enterImmersiveFallback();
  }
});

function enterImmersiveFallback() {
  arenaCard.classList.add('fullscreen-fallback');
  document.body.classList.add('immersive-active');
  fullscreenStatus.textContent = 'Immersive view enabled. Browser controls may remain visible.';
  updateFullscreenState();
}

document.addEventListener('fullscreenchange', updateFullscreenState);
document.addEventListener('webkitfullscreenchange', updateFullscreenState);
window.addEventListener('orientationchange', updateFullscreenState);

playButton.addEventListener('click', () => {
  activeMode = 'online';
  if (!socket.connected) {
    queueAfterConnect = true;
    socket.connect();
    showOverlay('↗', 'Connecting to the match server', 'The free server may take a moment to wake up.', 'CONNECTING', true);
    return;
  }
  joinOnlineQueue();
});

trainingButton.addEventListener('click', () => {
  if (trainingPaused) resumeTraining();
  else startTraining();
});
pauseButton.addEventListener('click', toggleTrainingPause);

function joinOnlineQueue() {
  queueAfterConnect = false;
  socket.emit('joinQueue');
  showOverlay('···', 'Finding your opponent', 'You’ll be on the court in a moment.', 'SEARCHING', true);
}

function startTraining() {
  queueAfterConnect = false;
  activeMode = 'training';
  playerSide = 'left';
  setMatchActive(true);
  paddleValue = 0.5;
  paddleSlider.value = '0.5';
  trainingState = createTrainingState();
  latestState = {
    ...trainingState,
    ball: { ...trainingState.ball },
    remainingMs: TRAINING_DURATION_MS
  };
  trainingStartedAt = performance.now();
  trainingPreviousFrame = null;
  trainingPaused = false;
  trainingPausedAt = 0;
  trainingSuddenDeath = false;
  trainingFinalServeAt = 0;
  finalRoundBanner.hidden = true;
  finalRoundBanner.classList.remove('visible');
  youLabel.innerHTML = 'YOU <span class="player-side">— PLAYER</span>';
  opponentLabel.textContent = 'CPU';
  youScore.textContent = '00';
  opponentScore.textContent = '00';
  clock.textContent = formatTime(TRAINING_DURATION_MS);
  clockLabel.textContent = 'TRAINING';
  clock.classList.remove('urgent');
  matchTagText.textContent = 'SOLO TRAINING';
  pauseButton.hidden = false;
  pauseButton.setAttribute('aria-label', 'Pause training');
  pauseButton.querySelector('.pause-button-label').textContent = 'PAUSE';
  overlay.classList.add('hidden');
  draw();
  trainingFrameId = requestAnimationFrame(runTrainingFrame);
}

function toggleTrainingPause() {
  if (!matchActive || activeMode !== 'training') return;
  if (trainingPaused) {
    resumeTraining();
    return;
  }

  trainingPaused = true;
  trainingPausedAt = performance.now();
  if (trainingFrameId !== null) cancelAnimationFrame(trainingFrameId);
  trainingFrameId = null;
  pauseButton.setAttribute('aria-label', 'Resume training');
  pauseButton.querySelector('.pause-button-label').textContent = 'RESUME';
  showOverlay('Ⅱ', 'Training paused', 'The ball and clock are paused. Resume when you’re ready.', 'ONLINE', false, 'RESUME');
  playButton.hidden = true;
}

function resumeTraining() {
  if (!trainingPaused || !matchActive || activeMode !== 'training') return;
  trainingStartedAt += performance.now() - trainingPausedAt;
  trainingPausedAt = 0;
  trainingPaused = false;
  trainingPreviousFrame = null;
  overlay.classList.add('hidden');
  playButton.hidden = false;
  trainingButton.textContent = 'TRAIN SOLO';
  pauseButton.setAttribute('aria-label', 'Pause training');
  pauseButton.querySelector('.pause-button-label').textContent = 'PAUSE';
  trainingFrameId = requestAnimationFrame(runTrainingFrame);
}

function runTrainingFrame(timestamp) {
  if (!matchActive || activeMode !== 'training') return;
  const previousLeftScore = trainingState.leftScore;
  const previousRightScore = trainingState.rightScore;
  const waitingForFinalServe = trainingSuddenDeath && timestamp < trainingFinalServeAt;
  const deltaSeconds = trainingPreviousFrame === null || waitingForFinalServe
    ? 0
    : (timestamp - trainingPreviousFrame) / 1000;
  trainingPreviousFrame = timestamp;

  if (!waitingForFinalServe) {
    advanceTrainingState(trainingState, deltaSeconds, paddleValue * HEIGHT);
    if (trainingSuddenDeath) pauseButton.disabled = false;
  }
  const remainingMs = trainingSuddenDeath
    ? 0
    : Math.max(0, TRAINING_DURATION_MS - (timestamp - trainingStartedAt));
  latestState = {
    ...trainingState,
    ball: { ...trainingState.ball },
    remainingMs
  };
  youScore.textContent = String(trainingState.leftScore).padStart(2, '0');
  opponentScore.textContent = String(trainingState.rightScore).padStart(2, '0');
  clock.textContent = formatTime(remainingMs);
  clockLabel.textContent = trainingSuddenDeath ? 'FINAL ROUND' : 'TRAINING';
  clock.classList.toggle('urgent', !trainingSuddenDeath && remainingMs <= 15000);
  draw();

  if (!trainingSuddenDeath && remainingMs === 0) {
    if (trainingState.leftScore === trainingState.rightScore) {
      startTrainingSuddenDeath(timestamp);
    } else {
      finishTraining();
    }
    return;
  }
  if (
    trainingSuddenDeath
    && !waitingForFinalServe
    && (trainingState.leftScore !== previousLeftScore || trainingState.rightScore !== previousRightScore)
  ) {
    finishTraining();
    return;
  }
  trainingFrameId = requestAnimationFrame(runTrainingFrame);
}

function startTrainingSuddenDeath(timestamp) {
  trainingSuddenDeath = true;
  trainingFinalServeAt = timestamp + 2500;
  trainingPreviousFrame = timestamp;
  clockLabel.textContent = 'FINAL ROUND';
  clock.textContent = '00:00';
  pauseButton.disabled = true;
  startTrainingFinalRound(trainingState);
  latestState = {
    ...trainingState,
    ball: { ...trainingState.ball },
    remainingMs: 0
  };
  showFinalRoundBanner(2500);
  trainingFrameId = requestAnimationFrame(runTrainingFrame);
}

function finishTraining() {
  setMatchActive(false);
  trainingFrameId = null;
  trainingPaused = false;
  pauseButton.hidden = true;
  pauseButton.disabled = false;
  const result = trainingState.leftScore > trainingState.rightScore
    ? 'Ahead on points.'
    : trainingState.leftScore < trainingState.rightScore
      ? 'The CPU edged you out.'
      : 'A level finish.';
  clock.textContent = '00:00';
  const finalRoundResult = trainingSuddenDeath ? `Final round over. ${result}` : result;
  const title = trainingSuddenDeath ? 'Final round complete.' : 'Training complete.';
  showOverlay('✦', title, `${finalRoundResult} Play online or run another solo session.`, 'FIND AN OPPONENT', false, 'TRAIN AGAIN');
  draw();
}

socket.on('connect', () => {
  socket.emit('playerProfile', guestProfile);
  connectionLabel.textContent = 'ONLINE';
  connectionIndicator.classList.add('connected');
  if (queueAfterConnect) {
    joinOnlineQueue();
  } else {
    playButton.disabled = false;
    trainingButton.disabled = false;
  }
});

socket.on('leaderboard', renderLeaderboard);

socket.on('playerProfileError', ({ message }) => {
  console.error(`Guest profile rejected by the match server: ${message}`);
});

socket.on('connect_error', () => {
  connectionLabel.textContent = 'RETRYING';
  connectionIndicator.classList.remove('connected');
});

socket.on('disconnect', () => {
  connectionLabel.textContent = 'OFFLINE';
  connectionIndicator.classList.remove('connected');
  if (matchActive && activeMode === 'training') return;
  setMatchActive(false);
  showOverlay('!', 'Connection lost', 'Check your connection, then try again.', 'RECONNECT');
  draw();
});

socket.on('waiting', () => {
  showOverlay('···', 'Finding your opponent', 'You’ll be on the court in a moment.', 'SEARCHING', true);
});

socket.on('matchStart', ({ side, durationMs }) => {
  activeMode = 'online';
  playerSide = side;
  setMatchActive(true);
  trainingPaused = false;
  pauseButton.hidden = true;
  trainingSuddenDeath = false;
  finalRoundBanner.hidden = true;
  finalRoundBanner.classList.remove('visible');
  if (finalRoundBannerTimeout !== null) clearTimeout(finalRoundBannerTimeout);
  finalRoundBannerTimeout = null;
  trainingFrameId = null;
  paddleValue = 0.5;
  paddleSlider.value = '0.5';
  latestState = null;
  youLabel.innerHTML = `YOU <span class="player-side">— ${side.toUpperCase()}</span>`;
  opponentLabel.textContent = 'OPPONENT';
  youScore.textContent = '00';
  opponentScore.textContent = '00';
  clock.textContent = formatTime(durationMs);
  clockLabel.textContent = 'MATCH TIME';
  clock.classList.remove('urgent');
  matchTagText.textContent = 'LIVE MULTIPLAYER';
  overlay.classList.add('hidden');
  draw();
});

socket.on('state', (state) => {
  if (!matchActive || activeMode !== 'online') return;
  latestState = state;
  const ownScore = playerSide === 'left' ? state.leftScore : state.rightScore;
  const otherScore = playerSide === 'left' ? state.rightScore : state.leftScore;
  paddleSlider.value = String((playerSide === 'left' ? state.leftY : state.rightY) / HEIGHT);
  youScore.textContent = String(ownScore).padStart(2, '0');
  opponentScore.textContent = String(otherScore).padStart(2, '0');
  clock.textContent = formatTime(state.remainingMs);
  clockLabel.textContent = state.suddenDeath ? 'FINAL ROUND' : 'MATCH TIME';
  clock.classList.toggle('urgent', !state.suddenDeath && state.remainingMs <= 15000);
  draw();
});

socket.on('finalRound', ({ serveDelayMs }) => {
  if (!matchActive || activeMode !== 'online') return;
  clock.textContent = '00:00';
  clockLabel.textContent = 'FINAL ROUND';
  showFinalRoundBanner(serveDelayMs);
});

socket.on('matchEnd', ({ result, reason }) => {
  if (activeMode !== 'online') return;
  setMatchActive(false);
  pauseButton.hidden = true;
  matchTagText.textContent = 'LIVE MULTIPLAYER';
  const title = result === 'win' ? 'Rally well played.' : result === 'loss' ? 'So close.' : 'Match complete.';
  const copy = reason === 'opponent-disconnected'
    ? 'Your opponent disconnected. Find someone new for another one-minute match.'
    : result === 'draw'
      ? 'A level finish. Want a rematch?'
      : `The one-minute match is over. ${result === 'win' ? 'You take the win.' : 'Ready for another rally?'}`;
  clock.textContent = '00:00';
  if (finalRoundBannerTimeout !== null) clearTimeout(finalRoundBannerTimeout);
  finalRoundBannerTimeout = null;
  finalRoundBanner.hidden = true;
  finalRoundBanner.classList.remove('visible');
  showOverlay(result === 'win' ? '✦' : '↻', title, copy, 'PLAY ONLINE AGAIN', false, 'TRAIN SOLO');
  draw();
});

window.addEventListener('resize', () => {
  updateFullscreenState();
  resizeCanvas();
});
resizeCanvas();
nicknameInput.value = guestProfile.name;
if (nicknameDialog.showModal) nicknameDialog.showModal();
else nicknameDialog.setAttribute('open', '');
window.setInterval(() => {
  if (!matchActive || !latestState) draw();
}, 1000);
