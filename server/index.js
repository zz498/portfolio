import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { Server } from 'socket.io';
import { createWeeklyLeaderboard, isValidPlayerProfile } from './leaderboard.js';

const WIDTH = 1000;
const HEIGHT = 500;
const MATCH_DURATION_MS = 60_000;
const FINAL_ROUND_SERVE_DELAY_MS = 2500;
const TICK_MS = 1000 / 60;
const BROADCAST_EVERY_TICKS = 2;
const PADDLE_X = { left: 40, right: WIDTH - 40 };
const PADDLE_WIDTH = 14;
const PADDLE_HALF_HEIGHT = 43;
const BALL_RADIUS = 8;

const httpServer = http.createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok' }));
    return;
  }
  response.writeHead(404);
  response.end('Not found');
});

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim())
  : '*';
const io = new Server(httpServer, {
  cors: { origin: allowedOrigins, methods: ['GET', 'POST'] }
});

const waitingPlayers = [];
const activeMatches = new Map();
const weeklyLeaderboard = createWeeklyLeaderboard();

function createGuestProfile(playerId = randomUUID()) {
  return {
    playerId,
    name: `RALLY-${playerId.slice(0, 6).toUpperCase()}`
  };
}

function broadcastLeaderboard() {
  for (const socket of io.sockets.sockets.values()) sendLeaderboard(socket);
}

function sendLeaderboard(socket) {
  const { weekStart, entries } = weeklyLeaderboard.getSnapshot();
  socket.emit('leaderboard', {
    weekStart,
    entries: entries.map(({ playerId, ...entry }) => ({
      ...entry,
      isSelf: playerId === socket.data.playerProfile.playerId
    }))
  });
}

setInterval(broadcastLeaderboard, 60_000).unref();

function createMatch(leftSocket, rightSocket) {
  const match = {
    id: randomUUID(),
    players: { left: leftSocket, right: rightSocket },
    playerProfiles: {
      left: leftSocket.data.playerProfile,
      right: rightSocket.data.playerProfile
    },
    paddleY: { left: HEIGHT / 2, right: HEIGHT / 2 },
    score: { left: 0, right: 0 },
    ball: { x: WIDTH / 2, y: HEIGHT / 2, vx: 350, vy: 115 },
    startedAt: Date.now(),
    suddenDeath: false,
    finalRoundStartedAt: 0,
    tick: 0,
    interval: null,
    ended: false
  };
  activeMatches.set(leftSocket.id, match);
  activeMatches.set(rightSocket.id, match);
  leftSocket.data.side = 'left';
  rightSocket.data.side = 'right';
  leftSocket.emit('matchStart', { side: 'left', durationMs: MATCH_DURATION_MS });
  rightSocket.emit('matchStart', { side: 'right', durationMs: MATCH_DURATION_MS });
  match.interval = setInterval(() => tickMatch(match), TICK_MS);
  broadcastState(match);
}

function joinQueue(socket) {
  if (activeMatches.has(socket.id) || waitingPlayers.includes(socket)) return;
  let opponent;
  while (waitingPlayers.length > 0 && !opponent) {
    const candidate = waitingPlayers.shift();
    if (candidate.connected && candidate.id !== socket.id) opponent = candidate;
  }
  if (!opponent) {
    waitingPlayers.push(socket);
    socket.emit('waiting');
    return;
  }
  createMatch(opponent, socket);
}

function tickMatch(match) {
  if (match.ended) return;
  const now = Date.now();
  if (!match.suddenDeath && now - match.startedAt >= MATCH_DURATION_MS) {
    if (match.score.left === match.score.right) {
      startFinalRound(match);
    } else {
      finishMatch(match, 'time');
    }
    return;
  }
  if (match.suddenDeath && now - match.finalRoundStartedAt < FINAL_ROUND_SERVE_DELAY_MS) {
    return;
  }

  const ball = match.ball;
  const dt = TICK_MS / 1000;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  if (ball.y - BALL_RADIUS <= 0) {
    ball.y = BALL_RADIUS;
    ball.vy = Math.abs(ball.vy);
  } else if (ball.y + BALL_RADIUS >= HEIGHT) {
    ball.y = HEIGHT - BALL_RADIUS;
    ball.vy = -Math.abs(ball.vy);
  }

  for (const side of ['left', 'right']) {
    const direction = side === 'left' ? -1 : 1;
    const paddleFace = PADDLE_X[side] - direction * (PADDLE_WIDTH / 2);
    const crossedPaddle = side === 'left'
      ? ball.vx < 0 && ball.x - BALL_RADIUS <= paddleFace && ball.x + BALL_RADIUS >= paddleFace
      : ball.vx > 0 && ball.x + BALL_RADIUS >= paddleFace && ball.x - BALL_RADIUS <= paddleFace;
    if (!crossedPaddle) continue;

    const offset = (ball.y - match.paddleY[side]) / PADDLE_HALF_HEIGHT;
    if (Math.abs(offset) <= 1) {
      ball.x = side === 'left'
        ? paddleFace + BALL_RADIUS
        : paddleFace - BALL_RADIUS;
      ball.vx = (side === 'left' ? 1 : -1) * Math.min(Math.abs(ball.vx) * 1.035, 760);
      ball.vy = Math.max(-480, Math.min(480, ball.vy * 0.35 + offset * 350));
    }
  }

  if (ball.x < -BALL_RADIUS) {
    match.score.right += 1;
    weeklyLeaderboard.recordGoal(match.playerProfiles.right);
    broadcastLeaderboard();
    if (match.suddenDeath) {
      finishMatch(match, 'sudden-death');
      return;
    }
    resetBall(match, -1);
  } else if (ball.x > WIDTH + BALL_RADIUS) {
    match.score.left += 1;
    weeklyLeaderboard.recordGoal(match.playerProfiles.left);
    broadcastLeaderboard();
    if (match.suddenDeath) {
      finishMatch(match, 'sudden-death');
      return;
    }
    resetBall(match, 1);
  }

  match.tick += 1;
  if (match.tick % BROADCAST_EVERY_TICKS === 0) broadcastState(match);
}

function startFinalRound(match) {
  match.suddenDeath = true;
  match.finalRoundStartedAt = Date.now();
  resetBall(match, Math.random() < 0.5 ? -1 : 1);
  for (const socket of Object.values(match.players)) {
    socket.emit('finalRound', { serveDelayMs: FINAL_ROUND_SERVE_DELAY_MS });
  }
  broadcastState(match);
}

function resetBall(match, direction) {
  match.ball = {
    x: WIDTH / 2,
    y: HEIGHT / 2,
    vx: 350 * direction,
    vy: (Math.random() * 2 - 1) * 160
  };
}

function broadcastState(match) {
  if (match.ended) return;
  const state = {
    leftY: match.paddleY.left,
    rightY: match.paddleY.right,
    ball: { x: match.ball.x, y: match.ball.y },
    leftScore: match.score.left,
    rightScore: match.score.right,
    remainingMs: match.suddenDeath
      ? 0
      : Math.max(0, MATCH_DURATION_MS - (Date.now() - match.startedAt)),
    suddenDeath: match.suddenDeath
  };
  for (const socket of Object.values(match.players)) socket.emit('state', state);
}

function finishMatch(match, reason, disconnectedSide) {
  if (match.ended) return;
  match.ended = true;
  clearInterval(match.interval);
  for (const side of ['left', 'right']) {
    const socket = match.players[side];
    activeMatches.delete(socket.id);
    const otherScore = match.score[side === 'left' ? 'right' : 'left'];
    const ownScore = match.score[side];
    const result = disconnectedSide
      ? (side === disconnectedSide ? 'loss' : 'win')
      : ownScore > otherScore ? 'win' : ownScore < otherScore ? 'loss' : 'draw';
    socket.emit('matchEnd', {
      result,
      reason: disconnectedSide ? 'opponent-disconnected' : reason,
      leftScore: match.score.left,
      rightScore: match.score.right
    });
  }
}

io.on('connection', (socket) => {
  socket.data.playerProfile = createGuestProfile();
  broadcastLeaderboard();
  socket.on('playerProfile', (profile) => {
    if (activeMatches.has(socket.id)) {
      socket.emit('playerProfileError', { message: 'Player identity cannot change during a match.' });
      return;
    }
    if (!isValidPlayerProfile(profile)) {
      socket.emit('playerProfileError', { message: 'Invalid guest player profile.' });
      return;
    }
    socket.data.playerProfile = profile;
    sendLeaderboard(socket);
  });
  socket.on('joinQueue', () => joinQueue(socket));
  socket.on('cancelQueue', () => {
    const index = waitingPlayers.indexOf(socket);
    if (index >= 0) waitingPlayers.splice(index, 1);
  });
  socket.on('paddle', (position) => {
    const match = activeMatches.get(socket.id);
    const side = socket.data.side;
    if (!match || match.ended || (side !== 'left' && side !== 'right')) return;
    if (typeof position !== 'number' || !Number.isFinite(position)) return;
    match.paddleY[side] = Math.max(
      PADDLE_HALF_HEIGHT,
      Math.min(HEIGHT - PADDLE_HALF_HEIGHT, position * HEIGHT)
    );
  });
  socket.on('disconnect', () => {
    const queueIndex = waitingPlayers.indexOf(socket);
    if (queueIndex >= 0) waitingPlayers.splice(queueIndex, 1);
    const match = activeMatches.get(socket.id);
    if (match) finishMatch(match, 'disconnect', socket.data.side);
  });
});

const port = Number(process.env.PORT) || 3001;
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Arcade Pong match server listening on port ${port}`);
});
